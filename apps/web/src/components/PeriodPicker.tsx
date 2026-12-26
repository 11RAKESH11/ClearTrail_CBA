import {
  Button,
  Popover,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import { useState, type FormEvent, type MouseEvent } from 'react';
import { isPossible, LONGEST_PERIOD, type Period } from '../api/overview';

const DAY_MS = 86_400_000;
const QUICK = [
  ['30', '30 days'],
  ['90', '90 days'],
  ['365', '1 year'],
] as const;

const indianDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' });

/** The given number of days up to today, in Indian time. */
export function lastDays(days: number): Period {
  const now = Date.now();
  return {
    from: indianDay.format(new Date(now - (days - 1) * DAY_MS)),
    to: indianDay.format(new Date(now)),
  };
}

/** A few choices next to each other, one of which is always taken. */
export function Choices<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly (readonly [value: T, label: string])[];
  onChange(value: T, event: MouseEvent<HTMLElement>): void;
}) {
  return (
    <ToggleButtonGroup
      exclusive
      value={value}
      // Pressing the choice that is taken gives nothing new, but it can still open something.
      onChange={(event, next: T | null) => onChange(next ?? value, event)}
      aria-label={label}
      sx={{ p: 0.5, borderRadius: '10px', bgcolor: '#f3f4f7' }}
    >
      {options.map(([option, text]) => (
        <ToggleButton
          key={option}
          value={option}
          sx={{
            minHeight: 34,
            px: { xs: 1, sm: 1.75 },
            py: 0,
            border: 0,
            borderRadius: '7px !important',
            fontSize: '0.875rem',
            fontWeight: 500,
            whiteSpace: 'nowrap',
            textTransform: 'none',
            color: 'text.primary',
            '&.Mui-selected, &.Mui-selected:hover': {
              color: 'text.primary',
              bgcolor: '#fff',
              fontWeight: 600,
              boxShadow: '0 1px 3px rgba(16,24,40,0.16)',
            },
          }}
        >
          {text}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}

function OtherDates({ period, onSubmit }: { period: Period; onSubmit(period: Period): void }) {
  const [from, setFrom] = useState(period.from);
  const [to, setTo] = useState(period.to);
  const possible = isPossible({ from, to });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (possible) onSubmit({ from, to });
  }

  return (
    <Stack component="form" onSubmit={submit} spacing={2} sx={{ p: 2.5, width: 280 }}>
      <TextField
        autoFocus
        label="From"
        type="date"
        value={from}
        slotProps={{ inputLabel: { shrink: true } }}
        onChange={(event) => setFrom(event.target.value)}
      />
      <TextField
        label="To"
        type="date"
        value={to}
        slotProps={{ inputLabel: { shrink: true } }}
        onChange={(event) => setTo(event.target.value)}
      />
      {!possible && (
        <Typography role="alert" variant="body2" color="error">
          Choose 1 to {LONGEST_PERIOD} days.
        </Typography>
      )}
      <Button type="submit" variant="contained" disabled={!possible}>
        Show these dates
      </Button>
    </Stack>
  );
}

/** Quick choices for the last days, and any other dates. */
export function PeriodPicker({
  period,
  onChange,
}: {
  period: Period;
  onChange(period: Period): void;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const quick = QUICK.find(([days]) => {
    const { from, to } = lastDays(Number(days));
    return from === period.from && to === period.to;
  });
  return (
    <>
      <Choices
        label="Period"
        value={quick?.[0] ?? 'other'}
        options={[...QUICK, ['other', 'Other dates']]}
        onChange={(choice, event) =>
          choice === 'other' ? setAnchor(event.currentTarget) : onChange(lastDays(Number(choice)))
        }
      />
      <Popover
        open={!!anchor}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{
          paper: {
            role: 'dialog',
            'aria-label': 'Other dates',
            sx: { mt: 1, boxShadow: '0 12px 28px rgba(16,24,40,0.14)' },
          },
        }}
      >
        <OtherDates
          period={period}
          onSubmit={(dates) => {
            setAnchor(null);
            onChange(dates);
          }}
        />
      </Popover>
    </>
  );
}
