import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { Brand, BrandLink } from './Brand';
import { Showcase, type Side } from './Showcase';
import { UiIcon } from './UiIcon';

export function FormLayout({
  title,
  subtitle,
  back,
  side,
  above,
  children,
  width = 410,
}: {
  title: string;
  subtitle?: string;
  /** What the Back button does. A page without it has to be finished, so its logo is no link. */
  back?: string | (() => void);
  /** Whom the page speaks to. Without it, the role of the signed-in user decides. */
  side?: Side;
  /** Comes before the title. */
  above?: ReactNode;
  children: ReactNode;
  width?: number;
}) {
  const { state } = useAuth();
  const isCustomer = state.status === 'signedIn' && state.user.role === 'CUSTOMER';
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
          {above && <Box sx={{ mb: 3.5 }}>{above}</Box>}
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

      <Showcase side={side ?? (isCustomer ? 'customer' : 'staff')} />
    </Box>
  );
}
