import { Button, Stack, Typography } from '@mui/material';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useUser } from '../auth/AuthProvider';

/** Says that a request waits for a second person, and takes a supervisor to it. */
export function RequestWaiting({ children }: { children: ReactNode }) {
  const { role } = useUser();
  return (
    <Stack direction="row" flexWrap="wrap" alignItems="center" columnGap={1}>
      <Typography variant="body2">{children}</Typography>
      {role === 'SUPERVISOR' && (
        <Button component={Link} to="/approvals" size="small">
          Open approvals
        </Button>
      )}
    </Stack>
  );
}
