import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { RESTRICTION_STATES, type AlertAccount, type RestrictionState } from '../api/alerts';
import { api, ApiError } from '../api/client';

export function RestrictionRequestForm({
  accounts,
  alertId,
  caseId,
  suggested = '',
  onClose,
}: {
  accounts: AlertAccount[];
  alertId?: string;
  caseId?: string;
  /** Chosen when the form opens. It can still be changed. */
  suggested?: RestrictionState | '';
  onClose(): void;
}) {
  const [accountId, setAccountId] = useState(accounts.length === 1 ? (accounts[0]?.id ?? '') : '');
  const [target, setTarget] = useState(suggested);
  const [reason, setReason] = useState('');
  const account = accounts.find(({ id }) => id === accountId);

  const request = useMutation({
    mutationFn: () =>
      api(`/accounts/${accountId}/restriction-requests`, {
        method: 'POST',
        body: { target, reason, alertId, caseId },
      }),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (account && target && reason.trim().length >= 20) request.mutate();
  }

  return (
    <Dialog open onClose={request.isPending ? undefined : onClose} fullWidth maxWidth="sm">
      <Stack component="form" onSubmit={submit}>
        <DialogTitle>Request an account restriction change</DialogTitle>
        <DialogContent>
          {request.isSuccess ? (
            <Alert severity="success">
              Request sent for approval. The current account restriction still applies.
            </Alert>
          ) : (
            <Stack spacing={2} sx={{ pt: 1 }}>
              <TextField
                select
                label="Account"
                value={accountId}
                disabled={request.isPending}
                onChange={(event) => {
                  setAccountId(event.target.value);
                  setTarget(suggested);
                }}
              >
                {accounts.map((item) => (
                  <MenuItem key={item.id} value={item.id}>
                    {item.type === 'SAVINGS' ? 'Savings' : 'Current'} {item.number}
                  </MenuItem>
                ))}
              </TextField>
              {account && (
                <Typography variant="body2" color="text.secondary">
                  Current restriction {RESTRICTION_STATES[account.restriction]}
                </Typography>
              )}
              <TextField
                select
                label="Requested restriction"
                value={target}
                disabled={!account || request.isPending}
                onChange={(event) => setTarget(event.target.value as RestrictionState)}
              >
                {Object.entries(RESTRICTION_STATES).map(([value, label]) => (
                  <MenuItem key={value} value={value} disabled={account?.restriction === value}>
                    {label}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                label="Reason"
                multiline
                minRows={3}
                helperText="Enter at least 20 characters."
                slotProps={{ htmlInput: { maxLength: 1000 } }}
                value={reason}
                disabled={request.isPending}
                onChange={(event) => setReason(event.target.value)}
              />
              {request.isError && (
                <Alert severity="error">
                  {request.error instanceof ApiError
                    ? request.error.message
                    : 'Could not submit the request.'}
                </Alert>
              )}
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={request.isPending}>
            {request.isSuccess ? 'Done' : 'Cancel'}
          </Button>
          {!request.isSuccess && (
            <Button
              type="submit"
              variant="contained"
              disabled={!account || !target || reason.trim().length < 20 || request.isPending}
            >
              {request.isPending ? 'Submitting…' : 'Submit for approval'}
            </Button>
          )}
        </DialogActions>
      </Stack>
    </Dialog>
  );
}
