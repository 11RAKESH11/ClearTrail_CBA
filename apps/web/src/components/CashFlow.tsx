import { Box, Stack, Tooltip, Typography } from '@mui/material';
import type { MoneyFlow } from '../api/moneyFlow';
import { digits } from '../theme';
import { EmptyState } from './Page';

/** These two stay apart for colour-blind readers too. */
export const MONEY_IN = '#01a889';
export const MONEY_OUT = '#6a39f5';

const HEIGHT = 226;
const FEWEST_MONTHS = 4;
const LOWEST_TOP_PAISE = 40_000;

const rupees = { style: 'currency', currency: 'INR' } as const;
const whole = new Intl.NumberFormat('en-IN', { ...rupees, maximumFractionDigits: 0 });
const short = new Intl.NumberFormat('en-IN', {
  ...rupees,
  notation: 'compact',
  minimumFractionDigits: 0,
  maximumFractionDigits: 1,
});
const monthName = new Intl.DateTimeFormat('en-IN', { month: 'short', timeZone: 'UTC' });
const monthAndYear = new Intl.DateTimeFormat('en-IN', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

export const wholeRupees = (paise: number) => whole.format(Math.round(paise / 100));

/** Round amounts from zero to just above the highest bar, at most four steps apart. */
function scale(highest: number) {
  const top = Math.max(highest, LOWEST_TOP_PAISE);
  const unit = 10 ** Math.floor(Math.log10(top / 4));
  const step = unit * ([1, 2, 2.5, 5].find((size) => size * unit >= top / 4) ?? 10);
  return Array.from({ length: Math.ceil(top / step) + 1 }, (_, index) => index * step);
}

function Bar({ share, colour }: { share: number; colour: string }) {
  return (
    <Box
      sx={{
        width: 'min(34px, 26%)',
        height: `${share * 100}%`,
        minHeight: share ? 2 : 0,
        borderRadius: '6px 6px 0 0',
        bgcolor: colour,
      }}
    />
  );
}

export function CashFlowLegend() {
  return (
    <Stack direction="row" flexWrap="wrap" justifyContent="end" columnGap={2.5}>
      {[
        ['Money in', MONEY_IN],
        ['Money out', MONEY_OUT],
      ].map(([label, colour]) => (
        <Stack key={label} direction="row" alignItems="center" gap={0.9}>
          <Box sx={{ width: 9, height: 9, borderRadius: '50%', bgcolor: colour }} />
          <Typography variant="body2">{label}</Typography>
        </Stack>
      ))}
    </Stack>
  );
}

/** Two bars a month: what came in and what went out. The exact amounts show on hover and focus. */
export function CashFlow({ months }: { months: MoneyFlow['months'] }) {
  const first = months.findIndex(({ inPaise, outPaise }) => inPaise + outPaise > 0);
  if (first < 0) return <EmptyState>Money that comes in or goes out will show here.</EmptyState>;

  const shown = months.slice(Math.min(first, months.length - FEWEST_MONTHS));
  const lines = scale(Math.max(...shown.flatMap(({ inPaise, outPaise }) => [inPaise, outPaise])));
  const top = lines.at(-1) ?? 1;
  return (
    <Box role="group" aria-label="Cash flow by month" sx={{ position: 'relative', ml: 7, mt: 1.5 }}>
      {lines.map((value) => (
        <Box
          key={value}
          aria-hidden
          sx={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: HEIGHT * (1 - value / top),
            borderTop: value ? '1px dashed #dfe3ea' : '1px solid #c9cfda',
          }}
        >
          <Typography
            variant="caption"
            sx={{
              ...digits,
              position: 'absolute',
              right: '100%',
              mr: 1.5,
              whiteSpace: 'nowrap',
              transform: 'translateY(-50%)',
            }}
          >
            {short.format(value / 100)}
          </Typography>
        </Box>
      ))}
      <Box
        sx={{
          position: 'relative',
          display: 'grid',
          gridAutoFlow: 'column',
          gridAutoColumns: '1fr',
        }}
      >
        {shown.map(({ month, inPaise, outPaise }) => {
          const date = new Date(`${month}-01`);
          const present = month === shown.at(-1)?.month;
          return (
            <Tooltip
              key={month}
              placement="top"
              enterTouchDelay={0}
              leaveTouchDelay={5_000}
              slotProps={{ tooltip: { sx: { whiteSpace: 'pre-line' } } }}
              title={`${monthAndYear.format(date)}${present ? ' so far' : ''}\nMoney in ${wholeRupees(inPaise)}\nMoney out ${wholeRupees(outPaise)}`}
            >
              <Box
                role="img"
                tabIndex={0}
                sx={{
                  borderRadius: '12px',
                  textAlign: 'center',
                  '&:hover': { bgcolor: 'rgba(106,57,245,0.05)' },
                }}
              >
                <Stack
                  direction="row"
                  gap="2px"
                  justifyContent="center"
                  alignItems="end"
                  sx={{ height: HEIGHT }}
                >
                  <Bar share={inPaise / top} colour={MONEY_IN} />
                  <Bar share={outPaise / top} colour={MONEY_OUT} />
                </Stack>
                <Typography variant="body2" sx={{ py: 0.75, fontWeight: present ? 600 : 400 }}>
                  {monthName.format(date)}
                </Typography>
              </Box>
            </Tooltip>
          );
        })}
      </Box>
    </Box>
  );
}
