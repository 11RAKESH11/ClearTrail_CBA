import Box from '@mui/material/Box';
import { keyframes } from '@mui/material/styles';
import { Link } from 'react-router';
import logo from '../assets/logo.svg';

const runAcross = keyframes`
  from { background-position: 88% 0; }
  to { background-position: 12% 0; }
`;

/** The logo. At this size its stripes fall on whole pixels, so they stay sharp. */
export function Brand() {
  return (
    <Box
      component="img"
      src={logo}
      alt="ClearTrail"
      sx={{ display: 'block', width: 184, minWidth: 0, maxWidth: '100%', aspectRatio: '8' }}
    />
  );
}

/**
 * The logo as the way home. A light runs across its stripes when the mouse reaches it, and again
 * after each click, because pressing takes the animation away and letting go starts it anew.
 */
export function BrandLink({ onClick }: { onClick?: () => void }) {
  return (
    <Box
      component={Link}
      to="/"
      aria-label="ClearTrail home"
      onClick={onClick}
      sx={{
        position: 'relative',
        display: 'inline-flex',
        minWidth: 0,
        borderRadius: 1,
        '&::after': {
          content: '""',
          position: 'absolute',
          inset: 0,
          mask: `url("${logo}") left / cover no-repeat`,
          background:
            'linear-gradient(105deg, transparent 43%, #fff 49%, #fff 51%, transparent 57%) 100% 0 / 300% 100%',
        },
        '&:active': { transform: 'scale(0.95)' },
        '@media (prefers-reduced-motion: no-preference)': {
          transition: 'transform 160ms ease-out',
          '&:hover::after, &:focus-visible::after': { animation: `${runAcross} 700ms ease-in-out` },
          '&:active::after': { animation: 'none' },
        },
      }}
    >
      <Brand />
    </Box>
  );
}
