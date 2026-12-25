import { formatPaise } from '@cleartrail/core';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { digits } from '../theme';
import { UiIcon } from './UiIcon';

const time = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});

/** One payment or cash entry in a list: who or what, when, and how much came in or went out. */
export function MoneyMovement({
  comesIn,
  title,
  kind,
  postedAt,
  amountPaise,
}: {
  comesIn: boolean;
  title: string;
  kind?: string;
  postedAt: string;
  amountPaise: number;
}) {
  return (
    <>
      <Box
        aria-hidden
        sx={{
          display: 'grid',
          // The smallest phones need this room for the text.
          '@media (max-width: 359px)': { display: 'none' },
          placeItems: 'center',
          width: 40,
          height: 40,
          flexShrink: 0,
          borderRadius: '10px',
          bgcolor: comesIn ? '#e3f6f2' : 'primary.light',
          color: comesIn ? '#017a63' : 'primary.main',
        }}
      >
        <UiIcon name={comesIn ? 'moneyIn' : 'moneyOut'} sx={{ fontSize: 19 }} />
      </Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography fontWeight={500} sx={{ overflowWrap: 'anywhere' }}>
          {title}
        </Typography>
        <Typography variant="body2">
          {kind && `${kind} · `}
          {time.format(new Date(postedAt))}
        </Typography>
      </Box>
      <Typography sx={{ ...digits, fontWeight: 600, whiteSpace: 'nowrap' }}>
        {comesIn ? '+' : '−'}
        {formatPaise(amountPaise)}
      </Typography>
    </>
  );
}
