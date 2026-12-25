import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import type { ComponentProps, ReactNode } from 'react';
import { BalanceCard } from './BalanceCard';
import { UiIcon } from './UiIcon';

/** The two kinds of people who sign in. */
export type Side = 'customer' | 'staff';

const card = {
  bgcolor: '#fff',
  border: '1px solid #e4dcfd',
  borderRadius: '14px',
  boxShadow: '0 20px 44px rgba(82,38,207,0.10)',
  p: 2.75,
};

function AlertPreview() {
  const reasons = [
    { label: 'High value', points: 40, color: 'primary.main' },
    { label: 'Profile mismatch', points: 20, color: '#a98cff' },
  ];
  return (
    <Box sx={card}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start' }}>
        <Box>
          <Typography variant="body2" color="text.secondary">
            Cash deposit
          </Typography>
          <Typography sx={{ fontSize: '1.625rem', fontWeight: 600, letterSpacing: '-0.01em' }}>
            ₹12,00,000
          </Typography>
        </Box>
        <Box
          component="span"
          sx={{
            bgcolor: '#fff0e5',
            color: '#9a3b0a',
            borderRadius: '6px',
            px: 1,
            py: 0.25,
            fontSize: '0.8125rem',
            fontWeight: 550,
          }}
        >
          High
        </Box>
      </Box>
      <Box
        sx={{
          display: 'flex',
          gap: '2px',
          height: 8,
          my: 2,
          bgcolor: '#eceef2',
          borderRadius: 1,
          overflow: 'hidden',
        }}
      >
        {reasons.map(({ label, points, color }) => (
          <Box key={label} sx={{ width: `${points}%`, bgcolor: color }} />
        ))}
      </Box>
      {reasons.map(({ label, points, color }) => (
        <Box key={label} sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 0.5 }}>
          <Box sx={{ width: 8, height: 8, borderRadius: '2px', bgcolor: color }} />
          <Typography variant="body2" sx={{ flex: 1 }}>
            {label}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            +{points}
          </Typography>
        </Box>
      ))}
    </Box>
  );
}

function MoneyPreview() {
  const checks: {
    icon: ComponentProps<typeof UiIcon>['name'];
    colour: string;
    background: string;
    title: string;
    text: string;
  }[] = [
    {
      icon: 'check',
      colour: '#05603f',
      background: '#e4f6ee',
      title: 'Priya Nair',
      text: 'The name matches the account.',
    },
    {
      icon: 'alerts',
      colour: '#7a4d05',
      background: '#fef7dc',
      title: '₹75,000 to a new payee',
      text: 'This payment is unusual for you.',
    },
  ];
  return (
    <Box sx={{ maxWidth: { md: 380, lg: 'none' } }}>
      <Box sx={{ maxWidth: 380 }}>
        <BalanceCard total="₹2,14,231.00" note="Across 2 accounts" />
      </Box>
      {/* With enough room it lies on the corner of the bank card. */}
      <Box
        sx={{
          ...card,
          position: 'relative',
          display: 'grid',
          gap: 2,
          width: { lg: 310 },
          mt: { md: 2, lg: -4.5 },
          ml: { lg: 'auto' },
          px: 2.25,
          py: 2,
        }}
      >
        {checks.map(({ icon, colour, background, title, text }) => (
          <Box key={title} sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
            <Box
              sx={{
                display: 'grid',
                placeItems: 'center',
                width: 38,
                height: 38,
                flexShrink: 0,
                borderRadius: '10px',
                bgcolor: background,
                color: colour,
              }}
            >
              <UiIcon name={icon} sx={{ fontSize: 20 }} />
            </Box>
            <Box>
              <Typography sx={{ fontWeight: 600, lineHeight: 1.4 }}>{title}</Typography>
              <Typography variant="body2">{text}</Typography>
            </Box>
          </Box>
        ))}
      </Box>
    </Box>
  );
}

const showcases: Record<Side, { title: string; text: string; preview: ReactNode }> = {
  customer: {
    title: 'Your money, clear and protected.',
    text: 'See what comes in and goes out, and get a warning before an unusual payment.',
    preview: <MoneyPreview />,
  },
  staff: {
    title: 'Every alert, explained and traceable.',
    text: 'Banking, transaction monitoring and investigation in one workspace.',
    preview: <AlertPreview />,
  },
};

/** The right half beside a form: what the product does for a customer, or for the bank. */
export function Showcase({ side }: { side: Side }) {
  const { title, text, preview } = showcases[side];
  return (
    <Box
      sx={{
        display: { xs: 'none', md: 'flex' },
        alignItems: 'center',
        justifyContent: 'center',
        bgcolor: 'primary.light',
        borderLeft: '1px solid #e4dcfd',
        p: { md: 4, lg: 7 },
      }}
    >
      <Box
        key={side}
        sx={{
          width: '100%',
          maxWidth: 480,
          '@media (prefers-reduced-motion: no-preference)': {
            animation: 'cleartrail-enter 360ms ease-out both',
          },
        }}
      >
        <Typography
          component="p"
          sx={{
            fontSize: 'clamp(1.625rem, 2.5vw, 2.25rem)',
            fontWeight: 600,
            letterSpacing: '-0.02em',
            lineHeight: 1.2,
            textWrap: 'balance',
          }}
        >
          {title}
        </Typography>
        <Typography
          color="text.secondary"
          sx={{ mt: 1.25, mb: 4, maxWidth: '44ch', textWrap: 'pretty' }}
        >
          {text}
        </Typography>
        {/* A picture of the product. Its values are made up, so nobody has to hear them. */}
        <Box aria-hidden>{preview}</Box>
      </Box>
    </Box>
  );
}
