import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Brand, BrandLink } from './Brand';
import { UiIcon } from './UiIcon';

export function FormLayout({
  title,
  subtitle,
  back,
  children,
  width = 410,
}: {
  title: string;
  subtitle?: string;
  /** What the Back button does. A page without it has to be finished, so its logo is no link. */
  back?: string | (() => void);
  children: ReactNode;
  width?: number;
}) {
  return (
    <Box
      component="main"
      sx={{
        minHeight: '100svh',
        display: 'grid',
        gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' },
        bgcolor: 'background.paper',
      }}
    >
      <Box
        sx={{
          display: 'grid',
          gridTemplateRows: '1fr auto 1fr',
          minWidth: 0,
          px: { xs: 3, sm: 6, lg: 8 },
        }}
      >
        <Box
          component="header"
          sx={{
            alignSelf: 'start',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 2,
            minHeight: 40,
            mt: { xs: 2, md: 4 },
          }}
        >
          {back ? <BrandLink /> : <Brand />}
          {back && (
            <Button
              variant="outlined"
              startIcon={<UiIcon name="arrowLeft" />}
              {...(typeof back === 'string' ? { component: Link, to: back } : { onClick: back })}
              sx={{
                flexShrink: 0,
                '& .MuiButton-startIcon': { transition: 'transform 160ms ease-out' },
                '&:hover .MuiButton-startIcon': { transform: 'translateX(-3px)' },
              }}
            >
              Back
            </Button>
          )}
        </Box>

        <Box
          sx={{
            width: '100%',
            maxWidth: width,
            mx: 'auto',
            py: { xs: 6, sm: 7, md: 5 },
            '@media (prefers-reduced-motion: no-preference)': {
              animation: 'cleartrail-enter 360ms ease-out both',
            },
          }}
        >
          <Typography
            variant="h1"
            sx={{
              fontSize: { xs: '1.625rem', sm: '1.875rem' },
              letterSpacing: '-0.02em',
              mb: subtitle ? 0.75 : 3,
            }}
          >
            {title}
          </Typography>
          {subtitle && (
            <Typography
              color="text.secondary"
              sx={{ lineHeight: 1.55, mb: 3.5, textWrap: 'pretty' }}
            >
              {subtitle}
            </Typography>
          )}
          {children}
        </Box>
      </Box>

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
        <Box sx={{ width: '100%', maxWidth: 480 }}>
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
            Every alert, explained and traceable.
          </Typography>
          <Typography
            color="text.secondary"
            sx={{ mt: 1.25, mb: 4, maxWidth: '44ch', textWrap: 'pretty' }}
          >
            Banking, transaction monitoring and investigation in one workspace.
          </Typography>
          <AlertPreview />
        </Box>
      </Box>
    </Box>
  );
}

/** Decorative product preview. The values are fictional and hidden from assistive technology. */
function AlertPreview() {
  const reasons = [
    { label: 'High value', points: 40, color: 'primary.main' },
    { label: 'Profile mismatch', points: 20, color: '#a98cff' },
  ];
  return (
    <Box
      aria-hidden
      sx={{
        bgcolor: '#fff',
        border: '1px solid #e4dcfd',
        borderRadius: '14px',
        boxShadow: '0 20px 44px rgba(82,38,207,0.10)',
        p: 2.75,
      }}
    >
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
