import { formatPaise } from '@cleartrail/core';
import Box from '@mui/material/Box';
import { useId, useState } from 'react';
import type { RingDetail, RingMember, RingPayment } from '../api/rings';

const WIDTH = 680;
const CARD_WIDTH = 184;
const LINE_HEIGHT = 18;
/** Room for an arrow and its amount, between two rows of cards and between two cards in a row. */
const ROW_GAP = 64;
const COLUMN_GAP = 110;

interface Point {
  x: number;
  y: number;
}
/** A box, by its middle. */
interface Rect extends Point {
  width: number;
  height: number;
}

/** Places on a rough circle, clockwise from the top. Each row has one card, or two well apart. */
export function placeCards(count: number, height: number): Rect[] {
  const rowHeight = Math.max(height + ROW_GAP, 210 / Math.floor(count / 2));
  return Array.from({ length: count }, (_, i) => {
    const row = Math.min(i, count - i);
    const alone = row === 0 || row === count / 2;
    const side = Math.sin((2 * Math.PI * row) / count) * (WIDTH / 2 - CARD_WIDTH / 2 - 1);
    const away = alone ? 0 : Math.max(side, (CARD_WIDTH + COLUMN_GAP) / 2);
    return {
      x: WIDTH / 2 + (i === row ? away : -away),
      y: 1 + height / 2 + row * rowHeight,
      width: CARD_WIDTH,
      height,
    };
  });
}

const lowest = ({ y, height }: Rect) => y + height / 2;
/** How much of one box lies over another. */
const covers = (a: Rect, b: Rect) =>
  Math.max(0, (a.width + b.width) / 2 - Math.abs(a.x - b.x)) *
  Math.max(0, (a.height + b.height) / 2 - Math.abs(a.y - b.y));

/** The first of the choices with the lowest cost. */
function best<T>(choices: T[], cost: (choice: T) => number): T {
  const costs = choices.map(cost);
  return choices[costs.indexOf(Math.min(...costs))]!;
}

/** Where a line from the middle of a card towards a point leaves the card, plus a small gap. */
function edge(card: Rect, towards: Point, gap: number): Point {
  const [dx, dy] = [towards.x - card.x, towards.y - card.y];
  const share = Math.min(card.width / 2 / Math.abs(dx), card.height / 2 / Math.abs(dy));
  const reach = share + gap / Math.hypot(dx, dy);
  return { x: card.x + dx * reach, y: card.y + dy * reach };
}

/** An arrow between two cards that bends to its left, or to its right if the bend is negative. */
function curve(from: Rect, to: Rect, bend: number) {
  const middle = {
    x: (from.x + to.x) / 2 + (to.y - from.y) * bend,
    y: (from.y + to.y) / 2 - (to.x - from.x) * bend,
  };
  const [start, end] = [edge(from, middle, 2), edge(to, middle, 10)];
  return {
    path: `M${start.x},${start.y}Q${middle.x},${middle.y} ${end.x},${end.y}`,
    /** Points along the arrow, starting from the middle, with some room around each. */
    points: [8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14].map((step) => {
      const t = step / 16;
      return {
        x: (1 - t) ** 2 * start.x + 2 * t * (1 - t) * middle.x + t ** 2 * end.x,
        y: (1 - t) ** 2 * start.y + 2 * t * (1 - t) * middle.y + t ** 2 * end.y,
        width: 14,
        height: 14,
      };
    }),
  };
}

export interface Link {
  from: string;
  to: string;
  paise: number;
  payments: number;
}

/** Payments between the same two customers in the same direction, added up. */
function linksOf(payments: RingPayment[]): Link[] {
  const links = new Map<string, Link>();
  for (const { fromId: from, toId: to, amountPaise } of payments) {
    if (!from || !to) continue;
    const link = links.get(`${from} ${to}`) ?? { from, to, paise: 0, payments: 0 };
    link.paise += amountPaise;
    link.payments += 1;
    links.set(`${from} ${to}`, link);
  }
  return [...links.values()];
}

/**
 * Decides who stands where. The first customer stays at the top, and the others swap places until
 * no swap makes the arrows shorter. A chain then goes round in order, and someone who collects from
 * many people stands near the bottom.
 */
export function arrange(ids: string[], links: Link[], spots: Rect[]): Map<string, Rect> {
  const order = [...ids];
  const lengths = () =>
    links.reduce((sum, { from, to }) => {
      const [a, b] = [spots[order.indexOf(from)]!, spots[order.indexOf(to)]!];
      return sum + (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
    }, 0);
  const swap = (i: number, j: number) => {
    [order[i], order[j]] = [order[j]!, order[i]!];
  };
  let least = lengths();
  for (let improved = true; improved;) {
    improved = false;
    for (let i = 1; i < order.length; i += 1) {
      for (let j = i + 1; j < order.length; j += 1) {
        swap(i, j);
        if (lengths() < least - 1) {
          least = lengths();
          improved = true;
        } else swap(i, j);
      }
    }
  }
  return new Map(order.map((id, i) => [id, spots[i]!]));
}

/**
 * Draws each link as an arrow with its amount. An arrow that ran behind a card would seem to come
 * from that customer, so it bends until it is clear of the others.
 */
export function drawLinks(links: Link[], cards: Map<string, Rect>) {
  const taken = [...cards.values()];
  return links.map((link) => {
    const [from, to] = [cards.get(link.from)!, cards.get(link.to)!];
    const others = [...cards.values()].filter((card) => card !== from && card !== to);
    // Money going both ways needs two arrows apart from each other, so both keep to their left.
    const bothWays = links.some((other) => other.from === link.to && other.to === link.from);
    const bends = [0.16, 0.08, 0.24, 0.32, 0.42, 0.55, 0.7].flatMap((bend) =>
      bothWays ? bend : [bend, -bend],
    );
    const { path, points } = best(
      bends.map((bend) => curve(from, to, bend)),
      (choice) =>
        choice.points.filter(
          (point) =>
            point.x < 7 ||
            point.x > WIDTH - 7 ||
            point.y < 7 ||
            others.some((card) => covers(point, card)),
        ).length,
    );
    const text = rupees(link.paise);
    const label = best(
      points.map((point) => ({ ...point, width: text.length * 7.4 + 8, height: 18 })),
      (place) => taken.reduce((sum, other) => sum + covers(place, other), 0),
    );
    taken.push(label);
    return { ...link, path, points, label, text };
  });
}

/** Money that came in as cash, or left the group. */
const OUTSIDE = {
  DEPOSIT: 'Cash in',
  WITHDRAWAL: 'Cash out',
  PAYMENT: 'Other bank',
} as const;

function outsideLines({ customerId }: RingMember, payments: RingPayment[]) {
  return Object.entries(OUTSIDE).flatMap(([type, label]) => {
    const own = payments.filter(
      (payment) => payment.type === type && (payment.fromId ?? payment.toId) === customerId,
    );
    const paise = own.reduce((sum, { amountPaise }) => sum + amountPaise, 0);
    return own.length ? [{ label, paise }] : [];
  });
}

const whole = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});
/** Amounts in the picture leave out paise. The list of steps has them. */
const rupees = (paise: number) => whole.format(paise / 100);
const shorten = (name: string) => (name.length > 22 ? `${name.slice(0, 20).trimEnd()}…` : name);
const alertLabel = ({ latestAlert }: RingMember) =>
  latestAlert
    ? `${latestAlert.level[0]}${latestAlert.level.slice(1).toLowerCase()} alert`
    : 'No alert yet';

/** Leaves the content readable for screen readers only. */
const hidden = {
  position: 'absolute',
  width: '1px',
  height: '1px',
  p: 0,
  overflow: 'hidden',
  clipPath: 'inset(50%)',
  whiteSpace: 'nowrap',
};

/**
 * Who paid whom. The picture is for wide screens. Phones and screen readers get the same facts as
 * a list.
 */
export function RingPicture({ members, payments }: Pick<RingDetail, 'members' | 'payments'>) {
  const arrow = useId();
  const [picked, setPicked] = useState<string | null>(null);
  const people = members.map((member) => ({ ...member, outside: outsideLines(member, payments) }));
  const height = 18 + LINE_HEIGHT * (2 + Math.max(...people.map(({ outside }) => outside.length)));
  const spots = placeCards(members.length, height);
  const sums = linksOf(payments);
  const cards = arrange(
    members.map(({ customerId }) => customerId),
    sums,
    spots,
  );
  const links = drawLinks(sums, cards);
  const boxes = [...spots, ...links.flatMap(({ points, label }) => [...points, label])];
  const nameOf = (id: string) => members.find(({ customerId }) => customerId === id)?.name;
  const dimmed = (...ids: string[]) => (picked && !ids.includes(picked) ? 0.15 : 1);

  return (
    <>
      <Box
        component="ul"
        aria-label="Money moved"
        sx={(theme) => ({
          m: 0,
          pl: 2.5,
          '& li + li': { mt: 0.75 },
          [theme.breakpoints.up('sm')]: theme.unstable_sx(hidden),
        })}
      >
        {people.flatMap(({ customerId, name, outside }) =>
          outside.map(({ label, paise }) => (
            <li key={`${customerId} ${label}`}>
              {name}: {label.toLowerCase()} {formatPaise(paise)}
            </li>
          )),
        )}
        {links.map(({ from, to, paise, payments }) => (
          <li key={`${from} ${to}`}>
            {nameOf(from)} paid {nameOf(to)} {formatPaise(paise)}
            {payments > 1 && ` in ${payments} payments`}
          </li>
        ))}
      </Box>
      <Box
        component="svg"
        aria-hidden
        viewBox={`0 0 ${WIDTH} ${Math.ceil(Math.max(...boxes.map(lowest))) + 1}`}
        sx={{
          display: { xs: 'none', sm: 'block' },
          width: '100%',
          maxWidth: 760,
          mx: 'auto',
          fontSize: 13,
          textAnchor: 'middle',
          '& path, & text': { transition: 'opacity 120ms' },
        }}
      >
        <defs>
          <marker
            id={arrow}
            viewBox="0 0 10 10"
            refX="2"
            refY="5"
            markerWidth="10"
            markerHeight="10"
            markerUnits="userSpaceOnUse"
            orient="auto"
          >
            <path d="M0 0 10 5 0 10z" fill="#3550dc" />
          </marker>
        </defs>
        {links.map(({ from, to, path }) => (
          <path
            key={`${from} ${to}`}
            d={path}
            fill="none"
            stroke="#3550dc"
            strokeWidth="2"
            markerEnd={`url(#${arrow})`}
            opacity={dimmed(from, to)}
          />
        ))}
        {people.map((member) => {
          const { x, y } = cards.get(member.customerId)!;
          const lines = [
            alertLabel(member),
            ...member.outside.map(({ label, paise }) => `${label} ${rupees(paise)}`),
          ];
          const top = y - (LINE_HEIGHT * lines.length) / 2 + 4;
          return (
            <g
              key={member.customerId}
              onMouseEnter={() => setPicked(member.customerId)}
              onMouseLeave={() => setPicked(null)}
            >
              <rect
                x={x - CARD_WIDTH / 2}
                y={y - height / 2}
                width={CARD_WIDTH}
                height={height}
                rx="10"
                fill={member.hasAlert ? '#ffffff' : '#fffbeb'}
                stroke={member.hasAlert ? '#c5cad3' : '#d9a21b'}
              />
              <text x={x} y={top} fontSize="14" fontWeight="600">
                {shorten(member.name)}
              </text>
              {lines.map((line, n) => (
                <text key={line} x={x} y={top + LINE_HEIGHT * (n + 1)}>
                  {line}
                </text>
              ))}
            </g>
          );
        })}
        {links.map(({ from, to, label, text }) => (
          <text
            key={`${from} ${to}`}
            x={label.x}
            y={label.y + 5}
            fontWeight="600"
            stroke="#ffffff"
            strokeWidth="5"
            strokeLinejoin="round"
            paintOrder="stroke"
            opacity={dimmed(from, to)}
            style={{ pointerEvents: 'none' }}
          >
            {text}
          </text>
        ))}
      </Box>
    </>
  );
}
