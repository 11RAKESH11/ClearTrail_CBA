import {
  Box,
  Button,
  Link as MuiLink,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Link } from 'react-router';
import { addUp, type DayFigures, type Period } from '../api/overview';
import { digits } from '../theme';
import { amountSteps, counted, darkLabel, number, rupeesInWords, wholeRupees } from './figures';

const HEIGHT = 240;
/** The dark label and the gap below it. It stands on its bar, so it needs room above that. */
const LABEL_HEIGHT = 64;
const MARK_ROOM = 15;
/** The dark label stays this far away from both ends, which is half of its width. */
const HALF_LABEL = 112;
const ALERT_RED = '#d92d20';

const shortDate = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

type Stretch = ReturnType<typeof addUp>[number];

const dates = ({ from, to }: Period) => shortDate.formatRange(new Date(from), new Date(to));
const counts = ({ transactions, alerts }: Stretch) =>
  [counted(transactions, 'transaction'), ...(alerts ? [counted(alerts, 'alert')] : [])].join(', ');

function Key({ children, mark }: { children: string; mark: object }) {
  return (
    <Stack direction="row" alignItems="center" gap={1}>
      <Box aria-hidden sx={mark} />
      <Typography variant="body2">{children}</Typography>
    </Stack>
  );
}

function Plot({ bars, average, unit }: { bars: Stretch[]; average: number; unit: string }) {
  const [pointed, setPointed] = useState<number | null>(null);
  const [focused, setFocused] = useState<number | null>(null);
  const highest = bars.reduce(
    (best, bar, index) => (bar.valuePaise > bars[best]!.valuePaise ? index : best),
    0,
  );
  const steps = amountSteps(bars[highest]!.valuePaise);
  const top = steps.at(-1)!;
  const free = HEIGHT * (1 - bars[highest]!.valuePaise / top);
  const room = Math.max(12, LABEL_HEIGHT - free);
  // While nobody points at anything, the chart tells about the highest bar.
  const shown = pointed ?? focused ?? highest;
  const told = bars[shown]!;
  const centre = (index: number) => `${((index + 0.5) / bars.length) * 100}%`;
  const down = (valuePaise: number) => room + HEIGHT * (1 - valuePaise / top);
  const last = bars.length - 1;
  const every = Math.ceil(bars.length / 6);

  function point({ clientX, currentTarget }: PointerEvent<HTMLElement>) {
    const { left, width } = currentTarget.getBoundingClientRect();
    const index = Math.floor(((clientX - left) / width) * bars.length);
    setPointed(Math.min(Math.max(index, 0), last));
  }

  function walk(event: KeyboardEvent<HTMLElement>) {
    const from = focused ?? highest;
    const to = { ArrowLeft: from - 1, ArrowRight: from + 1, Home: 0, End: last }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    const column = event.currentTarget.children[Math.min(Math.max(to, 0), last)];
    if (column instanceof HTMLElement) column.focus();
  }

  return (
    <Box sx={{ position: 'relative', ml: 8.5, mt: 1 }} style={{ paddingTop: room }}>
      {steps.map((value) => (
        <Box
          key={value}
          aria-hidden
          sx={{ position: 'absolute', left: 0, right: 0, borderTop: '1px solid #eceef2' }}
          style={{ top: down(value), ...(value === 0 && { borderColor: '#b9c0cc' }) }}
        >
          <Typography
            variant="caption"
            sx={{
              ...digits,
              position: 'absolute',
              right: '100%',
              mr: 1.25,
              whiteSpace: 'nowrap',
              transform: 'translateY(-50%)',
            }}
          >
            {value ? rupeesInWords(value) : '0'}
          </Typography>
        </Box>
      ))}
      <Box
        role="group"
        aria-label={`Money moved each ${unit}. The left and right arrow keys go through the ${unit}s.`}
        onKeyDown={walk}
        onPointerDown={point}
        onPointerMove={point}
        // A finger that lifts leaves too, but what it chose has to stay.
        onPointerLeave={({ pointerType }) => pointerType === 'mouse' && setPointed(null)}
        sx={{
          position: 'relative',
          display: 'grid',
          gridAutoFlow: 'column',
          gridAutoColumns: 'minmax(0, 1fr)',
          touchAction: 'pan-y',
          '& > div': {
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'flex-end',
            height: HEIGHT + MARK_ROOM,
            px: bars.length > 45 ? '1px' : { xs: '1px', sm: '2px' },
            borderRadius: '5px',
          },
          '& i': {
            width: '100%',
            maxWidth: 30,
            borderRadius: bars.length > 45 ? '2px 2px 0 0' : '4px 4px 0 0',
            bgcolor: '#c4b2f8',
            transition: 'background-color 120ms',
          },
          '& .told i': { bgcolor: 'primary.main' },
          '& b': {
            width: '100%',
            maxWidth: 30,
            height: 6,
            mt: '5px',
            mb: '4px',
            borderRadius: '2px',
          },
          '@media (prefers-reduced-motion: no-preference)': {
            '@keyframes cleartrail-grow': { from: { transform: 'scaleY(0)' } },
            '& i': { transformOrigin: 'bottom', animation: 'cleartrail-grow 420ms ease-out' },
          },
        }}
      >
        {bars.map((bar, index) => (
          <div
            key={bar.from}
            role="img"
            aria-label={`${dates(bar)}: ${wholeRupees(bar.valuePaise)}, ${counts(bar)}`}
            tabIndex={index === (focused ?? highest) ? 0 : -1}
            className={index === shown ? 'told' : undefined}
            onFocus={() => setFocused(index)}
            onBlur={() => setFocused(null)}
          >
            <i
              style={{
                height: (bar.valuePaise / top) * HEIGHT,
                minHeight: bar.valuePaise ? 3 : 0,
              }}
            />
            <b style={{ background: bar.alerts ? ALERT_RED : undefined }} />
          </div>
        ))}
      </Box>
      <Box
        aria-hidden
        sx={{
          position: 'absolute',
          left: 0,
          right: 0,
          borderTop: '1.5px dashed #000',
          pointerEvents: 'none',
        }}
        style={{ top: down(average) }}
      />
      <Box
        aria-hidden
        sx={{
          ...darkLabel,
          position: 'absolute',
          width: 'max-content',
          maxWidth: HALF_LABEL * 2,
          textAlign: 'center',
          pointerEvents: 'none',
          transform: 'translate(-50%, -100%)',
          '@media (prefers-reduced-motion: no-preference)': {
            transition: 'left 160ms ease-out, top 160ms ease-out',
          },
        }}
        style={{
          left: `clamp(${HALF_LABEL}px, ${centre(shown)}, calc(100% - ${HALF_LABEL}px))`,
          top: down(told.valuePaise) - 8,
        }}
      >
        <Box sx={{ ...digits, fontSize: '0.9375rem', fontWeight: 600 }}>
          {dates(told)}: {wholeRupees(told.valuePaise)}
        </Box>
        {counts(told)}
      </Box>
      <Box aria-hidden sx={{ position: 'relative', height: 20 }}>
        {bars.map(({ from }, index) => {
          const back = last - index;
          if (back % every) return null;
          return (
            <Typography
              key={from}
              variant="caption"
              sx={{
                position: 'absolute',
                whiteSpace: 'nowrap',
                transform: 'translateX(-50%)',
                display: back % (every * 2) ? { xs: 'none', sm: 'block' } : 'block',
              }}
              // On narrow screens the last date would stick out of the card.
              style={{ left: `min(${centre(index)}, 100% - 12px)` }}
            >
              {shortDate.format(new Date(from))}
            </Typography>
          );
        })}
      </Box>
    </Box>
  );
}

/** The same figures in words, with the way to the transactions and the alerts behind them. */
function AsTable({
  bars,
  unit,
  transactionsOf,
  alertsOf,
}: {
  bars: Stretch[];
  unit: string;
  transactionsOf(period: Period): string;
  alertsOf(period: Period): string;
}) {
  const link = (to: string, count: number, what: string, when: string) =>
    count ? (
      <MuiLink component={Link} to={to} aria-label={`${counted(count, what)}, ${when}`}>
        {number.format(count)}
      </MuiLink>
    ) : (
      0
    );
  return (
    <TableContainer
      sx={{
        position: 'absolute',
        inset: 0,
        border: 1,
        borderColor: 'divider',
        borderRadius: '10px',
        // All four columns fit on a phone.
        '& th, & td': { px: { xs: 0.75, sm: 2 } },
        '& tr > :first-of-type': { pl: { xs: 1.5, sm: 2 } },
      }}
    >
      <Table size="small" stickyHeader aria-label={`Money moved each ${unit}`}>
        <TableHead>
          <TableRow>
            <TableCell>{unit === 'day' ? 'Day' : 'Week'}</TableCell>
            <TableCell align="right">Money moved</TableCell>
            <TableCell align="right">Transactions</TableCell>
            <TableCell align="right">Alerts</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {bars.map((bar) => {
            const period = { from: bar.from, to: bar.to };
            const when = dates(bar);
            return (
              <TableRow key={bar.from}>
                <TableCell component="th" scope="row" sx={{ whiteSpace: { sm: 'nowrap' } }}>
                  {when}
                </TableCell>
                <TableCell align="right">{wholeRupees(bar.valuePaise)}</TableCell>
                <TableCell align="right">
                  {link(transactionsOf(period), bar.transactions, 'transaction', when)}
                </TableCell>
                <TableCell align="right">
                  {link(alertsOf(period), bar.alerts, 'alert', when)}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

/** How much money moved on each day, or in each week, and when that raised an alert. */
export function MoneyByDay({
  daily,
  byWeek,
  ...links
}: {
  daily: DayFigures[];
  byWeek: boolean;
  transactionsOf(period: Period): string;
  alertsOf(period: Period): string;
}) {
  const [asTable, setAsTable] = useState(false);
  const unit = byWeek ? 'week' : 'day';
  const bars = addUp(daily, byWeek ? 7 : 1);
  const total = daily.reduce((sum, { valuePaise }) => sum + valuePaise, 0);
  const average = (total / daily.length) * (byWeek ? 7 : 1);
  return (
    <>
      <Box sx={{ position: 'relative' }}>
        {/* The chart keeps its room while the table lies on top of it, so nothing on the page moves. */}
        <Box sx={{ visibility: asTable ? 'hidden' : 'visible' }}>
          <Stack direction="row" flexWrap="wrap" columnGap={3} rowGap={0.5}>
            <Key mark={{ width: 20, borderTop: '1.5px dashed #000' }}>
              {`Average a ${unit}: ${rupeesInWords(average)}`}
            </Key>
            <Key mark={{ width: 16, height: 6, borderRadius: '2px', bgcolor: ALERT_RED }}>
              Alert raised
            </Key>
          </Stack>
          <Plot bars={bars} average={average} unit={unit} />
        </Box>
        {asTable && <AsTable bars={bars} unit={unit} {...links} />}
      </Box>
      <Button size="small" onClick={() => setAsTable(!asTable)} sx={{ mt: 1, ml: -1 }}>
        {asTable ? 'Show as a chart' : 'Show as a table'}
      </Button>
    </>
  );
}
