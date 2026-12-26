import { Box, Stack, Tooltip, Typography } from '@mui/material';
import { useState, type KeyboardEvent } from 'react';
import type { BusyTime } from '../api/overview';
import { counted, darkLabel, rupeesInWords, wholeRupees } from './figures';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const PARTS = ['12–4 am', '4–8 am', '8 am–12 pm', '12–4 pm', '4–8 pm', '8 pm–12 am'];
/** The night is only there when money moved in it. */
const FIRST_PART_OF_THE_DAY = 2;
const NOTHING = '#f4f2f9';
/** Each step is a fifth of the highest amount. */
const STEPS = ['#e0d5fd', '#c0acf8', '#9a7bf3', '#6f45e8', '#4417b0'];

export function BusyTimesLegend() {
  return (
    <Stack direction="row" alignItems="center" gap={0.5} sx={{ flexShrink: 0 }}>
      <Typography variant="body2" sx={{ mr: 0.5 }}>
        Less
      </Typography>
      {STEPS.map((colour) => (
        <Box
          key={colour}
          aria-hidden
          sx={{ width: 14, height: 14, borderRadius: '4px', bgcolor: colour }}
        />
      ))}
      <Typography variant="body2" sx={{ ml: 0.5 }}>
        More
      </Typography>
    </Stack>
  );
}

/** A map of the week: the darker the field, the more money moved at that time of that day. */
export function BusyTimes({ times }: { times: BusyTime[] }) {
  const [focused, setFocused] = useState<BusyTime | null>(null);
  const [first, ...others] = times;
  if (!first) return null;

  const busiest = others.reduce(
    (best, time) => (time.valuePaise > best.valuePaise ? time : best),
    first,
  );
  const parts = PARTS.map((name, part) => ({ name, part })).filter(
    ({ part }) => part >= FIRST_PART_OF_THE_DAY || times.some((time) => time.part === part),
  );
  const at = focused ?? busiest;

  function walk(event: KeyboardEvent<HTMLTableElement>) {
    const row = parts.findIndex(({ part }) => part === at.part);
    const next = {
      ArrowUp: [row - 1, at.weekday],
      ArrowDown: [row + 1, at.weekday],
      ArrowLeft: [row, at.weekday - 1],
      ArrowRight: [row, at.weekday + 1],
      Home: [row, 1],
      End: [row, 7],
    }[event.key];
    if (!next) return;
    event.preventDefault();
    const [nextRow = 0, weekday = 1] = next;
    // The first row holds the weekdays, and the first cell of each row its time of the day.
    const cell = event.currentTarget.rows[nextRow + 1]?.cells[weekday];
    if (nextRow >= 0 && weekday >= 1) cell?.focus();
  }

  return (
    <Stack sx={{ height: '100%' }}>
      <Typography variant="body2" sx={{ mb: 1 }}>
        {`Most on ${WEEKDAYS[busiest.weekday - 1]}, ${PARTS[busiest.part]}: ${rupeesInWords(busiest.valuePaise)}`}
      </Typography>
      <Box
        component="table"
        role="grid"
        aria-label="Money by weekday and time of the day"
        onKeyDown={walk}
        sx={{
          // The fields grow with the card, so that it has no empty space at the bottom.
          flex: 1,
          width: '100%',
          tableLayout: 'fixed',
          borderCollapse: 'separate',
          borderSpacing: { xs: '3px', sm: '5px' },
          fontSize: '0.8125rem',
          '& th': { p: 0, fontWeight: 400, whiteSpace: 'nowrap' },
          '& tbody th': { textAlign: 'left' },
          '& thead th': { height: 24, fontWeight: 500 },
          '& [role=gridcell]': {
            height: { xs: 36, sm: 42 },
            p: 0,
            borderRadius: '8px',
            '&:hover': { boxShadow: 'inset 0 0 0 2px #17112e' },
          },
        }}
      >
        <colgroup>
          <col style={{ width: 86 }} />
          <col span={WEEKDAYS.length} />
        </colgroup>
        <thead>
          <tr>
            <td />
            {WEEKDAYS.map((weekday) => (
              <th key={weekday} scope="col" aria-label={weekday}>
                {weekday.slice(0, 3)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {parts.map(({ name, part }) => (
            <tr key={part}>
              <th scope="row">{name}</th>
              {WEEKDAYS.map((weekdayName, index) => {
                const weekday = index + 1;
                const nothing = { weekday, part, transactions: 0, valuePaise: 0 };
                const time =
                  times.find((item) => item.weekday === weekday && item.part === part) ?? nothing;
                const step = Math.ceil((time.valuePaise / busiest.valuePaise) * STEPS.length);
                const isAt = at.weekday === weekday && at.part === part;
                return (
                  <Tooltip
                    key={weekday}
                    placement="top"
                    enterTouchDelay={0}
                    leaveTouchDelay={5_000}
                    slotProps={{ tooltip: { sx: { ...darkLabel, whiteSpace: 'pre-line' } } }}
                    title={`${weekdayName}, ${name}\n${wholeRupees(time.valuePaise)}, ${counted(time.transactions, 'transaction')}`}
                  >
                    <td
                      role="gridcell"
                      tabIndex={isAt ? 0 : -1}
                      onFocus={() => setFocused(time)}
                      onBlur={() => setFocused(null)}
                      style={{ background: STEPS[step - 1] ?? NOTHING }}
                    />
                  </Tooltip>
                );
              })}
            </tr>
          ))}
        </tbody>
      </Box>
    </Stack>
  );
}
