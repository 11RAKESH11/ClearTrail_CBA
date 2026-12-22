import Box from '@mui/material/Box';
import SvgIcon from '@mui/material/SvgIcon';
import Typography from '@mui/material/Typography';

export function Brand({
  compact = false,
  inverse = false,
}: {
  compact?: boolean;
  inverse?: boolean;
}) {
  return (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 1.25 }}>
      <Box
        component="span"
        sx={{
          bgcolor: inverse ? '#fff' : 'primary.main',
          color: inverse ? 'primary.main' : '#fff',
          width: 30,
          height: 30,
          borderRadius: '8px',
          display: 'grid',
          placeItems: 'center',
          flexShrink: 0,
        }}
      >
        <SvgIcon sx={{ fontSize: 21 }}>
          <path
            d="M5 16.75h3.1a2.8 2.8 0 0 0 2.26-1.15l4.35-5.95a3.45 3.45 0 0 1 2.79-1.4H19M5 12.4h1.75a2.8 2.8 0 0 0 2.27-1.15l1.65-2.25a3.45 3.45 0 0 1 2.78-1.4h.45m.58 8.45 1.33-1.82a2.83 2.83 0 0 1 2.28-1.16H19"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
          />
        </SvgIcon>
      </Box>
      {!compact && (
        <Typography
          component="span"
          sx={{
            color: inverse ? '#fff' : 'text.primary',
            fontSize: '1.0625rem',
            fontWeight: 650,
            letterSpacing: '-0.025em',
            lineHeight: 1,
          }}
        >
          ClearTrail
        </Typography>
      )}
    </Box>
  );
}
