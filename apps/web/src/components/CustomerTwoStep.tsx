import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, ApiError } from '../api/client';
import { useUser } from '../auth/AuthProvider';
import { ResetTwoStepDialog } from './ResetTwoStepDialog';

/** Lets a teller help a customer who lost their phone. */
export function CustomerTwoStep({ customer }: { customer: { id: string; fullName: string } }) {
  const user = useUser();
  const queryClient = useQueryClient();
  const path = `/customers/${customer.id}/two-step`;
  const queryKey = ['customer-two-step', user.id, customer.id];
  const status = useQuery({ queryKey, queryFn: () => api<{ on: boolean }>(path) });
  const [resetting, setResetting] = useState(false);
  const [done, setDone] = useState(false);

  return (
    <Paper sx={{ p: 2.5, maxWidth: 560 }}>
      <Stack spacing={2} alignItems="flex-start">
        <Typography variant="h2">Two-step sign-in</Typography>
        {status.isError && (
          <Alert severity="error">
            {status.error instanceof ApiError ? status.error.message : 'This could not be loaded.'}
          </Alert>
        )}
        {done && (
          <Alert severity="success">
            Two-step sign-in was reset. {customer.fullName} can now sign in with the password.
          </Alert>
        )}
        {status.data && !done && (
          <Typography>
            {status.data.on
              ? 'On. The customer needs the password and a code from their phone.'
              : 'Off. The customer needs only the password.'}
          </Typography>
        )}
        {status.data?.on && (
          <Button variant="outlined" onClick={() => setResetting(true)}>
            Customer lost their phone
          </Button>
        )}
      </Stack>
      {resetting && (
        <ResetTwoStepDialog
          name={customer.fullName}
          path={`${path}/reset`}
          checkIdentity
          onClose={() => setResetting(false)}
          onDone={() => {
            setResetting(false);
            setDone(true);
            void queryClient.invalidateQueries({ queryKey });
          }}
        />
      )}
    </Paper>
  );
}
