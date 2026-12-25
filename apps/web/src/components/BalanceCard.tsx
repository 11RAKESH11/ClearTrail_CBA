import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import logo from '../assets/logo.svg';
import { digits } from '../theme';

/** A total balance, drawn like a bank card. */
export function BalanceCard({ total, note }: { total: string; note: string }) {
  return (
    <Box
      sx={{
        aspectRatio: '1.72',
        width: '100%',
        maxWidth: 420,
        containerType: 'inline-size',
        borderRadius: '16px',
        color: '#ffffff',
        background: `
          radial-gradient(120% 90% at 85% 108%, rgba(255,255,255,0.22), transparent 60%),
          linear-gradient(152deg, transparent 47%, rgba(255,255,255,0.13) 58%, transparent 70%),
          linear-gradient(125deg, #5a2fd0, #6a39f5 60%, #5c2fdf)`,
        boxShadow: '0 12px 26px rgba(90,47,208,0.28)',
      }}
    >
      <Stack justifyContent="space-between" sx={{ height: 1, p: 2.5 }}>
        <Box
          component="img"
          src={logo}
          alt=""
          sx={{ width: 118, filter: 'brightness(0) invert(1)' }}
        />
        <Box>
          <Typography variant="body2" component="h3">
            Total balance
          </Typography>
          <Typography
            component="p"
            sx={{
              ...digits,
              fontSize: 'clamp(1.25rem, 8.4cqw, 1.875rem)',
              fontWeight: 600,
              letterSpacing: '-0.03em',
              lineHeight: 1.25,
              overflowWrap: 'anywhere',
            }}
          >
            {total}
          </Typography>
          <Typography variant="body2" sx={{ mt: 0.25 }}>
            {note}
          </Typography>
        </Box>
      </Stack>
    </Box>
  );
}
