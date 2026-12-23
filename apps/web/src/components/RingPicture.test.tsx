import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { arrange, drawLinks, placeCards, RingPicture, type Link } from './RingPicture';

const WIDTH = 680;
const CARD_HEIGHT = 72;
const sizes = [3, 4, 5, 6, 7, 8, 9, 10];

const link = (from: number, to: number): Link => ({
  from: `c${from}`,
  to: `c${to}`,
  paise: 12_345_600,
  payments: 1,
});
/** The ways money can move through a group of customers, numbered from 0. */
const shapes: [string, (count: number) => Link[]][] = [
  ['a circle', (count) => Array.from({ length: count }, (_, i) => link(i, (i + 1) % count))],
  ['a chain', (count) => Array.from({ length: count - 1 }, (_, i) => link(i, i + 1))],
  ['one paying everyone', (count) => Array.from({ length: count - 1 }, (_, i) => link(0, i + 1))],
  [
    'everyone paying one',
    (count) => Array.from({ length: count - 1 }, (_, i) => link(i, count - 1)),
  ],
  [
    'money split up and gathered again',
    (count) =>
      Array.from({ length: count - 2 }, (_, i) => [link(0, i + 1), link(i + 1, count - 1)]).flat(),
  ],
  [
    'a chain with money going back',
    (count) => Array.from({ length: count - 1 }, (_, i) => [link(i, i + 1), link(i + 1, i)]).flat(),
  ],
];

function draw(count: number, links: Link[]) {
  const spots = placeCards(count, CARD_HEIGHT);
  const ids = Array.from({ length: count }, (_, i) => `c${i}`);
  const cards = arrange(ids, links, spots);
  return { spots, ids, cards, arrows: drawLinks(links, cards) };
}

/** Points along an arrow, worked out from what is drawn. */
function along(path: string) {
  const [x0, y0, x1, y1, x2, y2] = path.match(/-?[\d.]+(?:e-?\d+)?/g)!.map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  return Array.from({ length: 101 }, (_, i) => {
    const t = i / 100;
    return {
      x: (1 - t) ** 2 * x0 + 2 * t * (1 - t) * x1 + t ** 2 * x2,
      y: (1 - t) ** 2 * y0 + 2 * t * (1 - t) * y1 + t ** 2 * y2,
    };
  });
}

describe('the layout of the picture', () => {
  it.each(sizes)('keeps %i customers inside it and apart from each other', (count) => {
    const cards = placeCards(count, CARD_HEIGHT);
    expect(cards).toHaveLength(count);
    for (const [i, a] of cards.entries()) {
      expect(a.x - a.width / 2).toBeGreaterThanOrEqual(0);
      expect(a.x + a.width / 2).toBeLessThanOrEqual(WIDTH);
      expect(a.y - a.height / 2).toBeGreaterThanOrEqual(0);
      for (const b of cards.slice(i + 1)) {
        const across = Math.abs(a.x - b.x) - (a.width + b.width) / 2;
        const down = Math.abs(a.y - b.y) - (a.height + b.height) / 2;
        // Room for an arrow with its amount, whichever way it goes.
        expect(across >= 100 || down >= 60).toBe(true);
      }
    }
  });

  it.each(sizes)('gives each of %i customers a place, the first one at the top', (count) => {
    for (const [, links] of shapes) {
      const { cards, ids, spots } = draw(count, links(count));
      expect([...cards.keys()].sort()).toEqual([...ids].sort());
      expect(new Set(cards.values())).toEqual(new Set(spots));
      expect(cards.get('c0')).toBe(spots[0]);
    }
  });

  it('goes round in order when the money does', () => {
    for (const count of sizes) {
      const { cards, ids, spots } = draw(count, shapes[0]![1](count));
      expect(ids.map((id) => cards.get(id))).toEqual(spots);
    }
  });

  it('puts someone who gathers the money near the bottom', () => {
    for (const count of sizes.slice(1)) {
      const { cards, spots } = draw(count, shapes[4]![1](count));
      const rows = [...new Set(spots.map(({ y }) => y))].sort((a, b) => a - b);
      expect(rows.slice(-2)).toContain(cards.get(`c${count - 1}`)!.y);
    }
  });

  it.each(shapes)('never draws an arrow behind another customer: %s', (_, links) => {
    for (const count of sizes) {
      const { cards, arrows } = draw(count, links(count));
      for (const { from, to, path } of arrows) {
        for (const { x, y } of along(path)) {
          expect(x).toBeGreaterThanOrEqual(0);
          expect(x).toBeLessThanOrEqual(WIDTH);
          for (const [id, card] of cards) {
            const inside =
              Math.abs(x - card.x) < card.width / 2 && Math.abs(y - card.y) < card.height / 2;
            expect(inside, `${count} customers: ${from} to ${to} behind ${id}`).toBe(false);
          }
        }
      }
    }
  });

  it('keeps two arrows apart when two customers paid each other', () => {
    const { arrows } = draw(3, [link(0, 1), link(1, 0), link(1, 2)]);
    const [there, back] = arrows.map(({ path }) => along(path)[50]!);
    expect(Math.hypot(there!.x - back!.x, there!.y - back!.y)).toBeGreaterThan(20);
  });
});

it('gives phones and screen readers the same facts as a list', () => {
  const member = (id: string, name: string, level?: 'HIGH') => ({
    customerId: id,
    name,
    hasAlert: Boolean(level),
    latestAlert: level ? { id: `alert-${id}`, level, status: 'NEW' as const } : null,
    openCases: [],
  });
  const payment = (
    id: string,
    type: 'DEPOSIT' | 'TRANSFER' | 'WITHDRAWAL',
    fromId: string | null,
    toId: string | null,
    amountPaise: number,
  ) => ({ id, type, fromId, toId, amountPaise, postedAt: '2026-12-20T05:00:00.000Z' });

  const { container } = render(
    <RingPicture
      members={[
        member('a', 'Rohan Malhotra'),
        member('b', 'Priya Deshmukh', 'HIGH'),
        member('c', 'Venkatanarasimha Subramaniam'),
      ]}
      payments={[
        payment('1', 'DEPOSIT', null, 'a', 65_000_000),
        payment('2', 'TRANSFER', 'a', 'b', 55_000_000),
        payment('3', 'TRANSFER', 'a', 'b', 5_000_050),
        payment('4', 'TRANSFER', 'b', 'c', 53_000_000),
        payment('5', 'WITHDRAWAL', 'c', null, 50_000_000),
      ]}
    />,
  );

  const list = screen.getByRole('list', { name: 'Money moved' });
  expect(
    within(list)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toEqual([
    'Rohan Malhotra: cash in ₹6,50,000.00',
    'Venkatanarasimha Subramaniam: cash out ₹5,00,000.00',
    'Rohan Malhotra paid Priya Deshmukh ₹6,00,000.50 in 2 payments',
    'Priya Deshmukh paid Venkatanarasimha Subramaniam ₹5,30,000.00',
  ]);

  const picture = container.querySelector('svg')!;
  expect(picture).toHaveAttribute('aria-hidden', 'true');
  const words = [...picture.querySelectorAll('text')].map(({ textContent }) => textContent);
  expect(words).toEqual(
    expect.arrayContaining(['No alert yet', 'High alert', 'Cash in ₹6,50,000', '₹6,00,001']),
  );
  // A long name is cut so that it stays inside its card.
  expect(words).toContain('Venkatanarasimha Sub…');
});
