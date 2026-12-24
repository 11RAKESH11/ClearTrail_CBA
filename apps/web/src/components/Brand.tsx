import Box from '@mui/material/Box';
import logo from '../assets/logo.svg';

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
