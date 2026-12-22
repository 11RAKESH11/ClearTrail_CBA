import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  TextField,
} from '@mui/material';
import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { downloadAccountStatement } from '../api/accounts';

export function AccountStatementDialog({
  accountId,
  accountNumber,
  close,
}: {
  accountId: string;
  accountNumber: string;
  close(): void;
}) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const download = useMutation({
    mutationFn: ({ from, to }: { from: string; to: string }) =>
      downloadAccountStatement(accountId, from, to),
    onSuccess: close,
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!from || !to || download.isPending) return;
    download.mutate({ from, to });
  }

  return (
    <Dialog
      open
      fullWidth
      maxWidth="sm"
      onClose={download.isPending ? undefined : close}
      aria-labelledby="statement-title"
      slotProps={{ paper: { component: 'form', onSubmit: submit } }}
    >
      <DialogTitle id="statement-title">Statement for account {accountNumber}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <TextField
            label="From date (IST)"
            type="date"
            value={from}
            onChange={(event) => setFrom(event.target.value)}
            required
            slotProps={{ inputLabel: { shrink: true } }}
          />
          <TextField
            label="To date (IST)"
            type="date"
            value={to}
            onChange={(event) => setTo(event.target.value)}
            required
            slotProps={{ inputLabel: { shrink: true } }}
          />
          {download.isError && <Alert severity="error">{download.error.message}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={download.isPending}>
          Cancel
        </Button>
        <Button type="submit" variant="contained" disabled={!from || !to || download.isPending}>
          {download.isPending ? 'Downloading…' : 'Download CSV statement'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
