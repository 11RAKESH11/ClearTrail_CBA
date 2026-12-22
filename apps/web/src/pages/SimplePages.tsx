import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Typography from '@mui/material/Typography';
import { Link as RouterLink } from 'react-router';

export function NotFoundPage() {
  return (
    <Box sx={{ maxWidth: 640 }}>
      <Typography variant="h1" sx={{ mb: 1 }}>
        Page not found
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 2 }}>
        This page does not exist or is not available to your role.
      </Typography>
      <Button component={RouterLink} to="/" variant="outlined">
        Go to overview
      </Button>
    </Box>
  );
}

export function FullPageSpinner() {
  return (
    <Box
      sx={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
      role="status"
      aria-label="Loading"
    >
      <CircularProgress />
    </Box>
  );
}
