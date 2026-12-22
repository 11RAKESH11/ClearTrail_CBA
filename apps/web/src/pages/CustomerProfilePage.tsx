import { OCCUPATIONS, rupeesToPaise, type OccupationCode } from '@cleartrail/core';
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
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { api, ApiError } from '../api/client';
import { loadCustomer, type CustomerDetail } from '../api/customers';
import { useUser } from '../auth/AuthProvider';
import { CustomerDetails } from '../components/CustomerDetails';
import { PageHeader } from '../components/Page';

function EditDeclaration({
  customer,
  onClose,
  onSaved,
}: {
  customer: CustomerDetail;
  onClose(): void;
  onSaved(): void;
}) {
  const [phone, setPhone] = useState(customer.phone ?? '');
  const [occupation, setOccupation] = useState<OccupationCode>(
    customer.occupationCode ?? 'SALARIED',
  );
  const [turnover, setTurnover] = useState(
    String((customer.declaredMonthlyTurnoverPaise ?? 0) / 100),
  );
  const [amountError, setAmountError] = useState('');
  const update = useMutation({
    mutationFn: (declaredMonthlyTurnoverPaise: number) =>
      api(`/customers/${encodeURIComponent(customer.id)}`, {
        method: 'PATCH',
        body: { phone: phone.trim(), occupationCode: occupation, declaredMonthlyTurnoverPaise },
      }),
    onSuccess: onSaved,
  });
  const apiError = update.error instanceof ApiError ? update.error : null;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAmountError('');
    try {
      update.mutate(rupeesToPaise(turnover));
    } catch {
      setAmountError('Enter a non-negative rupee amount with up to two decimal places.');
    }
  }
  return (
    <Dialog
      open
      onClose={update.isPending ? undefined : onClose}
      fullWidth
      maxWidth="xs"
      aria-labelledby="edit-declaration-title"
    >
      <DialogTitle id="edit-declaration-title">Edit declaration</DialogTitle>
      <Stack component="form" onSubmit={submit}>
        <DialogContent>
          <Stack spacing={2}>
            <Typography>Use fictional details for the Demo Bank declaration.</Typography>
            <TextField
              required
              label="Synthetic phone number"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              error={Boolean(apiError?.fieldMessage('phone'))}
              helperText={apiError?.fieldMessage('phone')}
              slotProps={{ htmlInput: { inputMode: 'numeric', maxLength: 10 } }}
            />
            <TextField
              select
              required
              label="Occupation"
              value={occupation}
              onChange={(event) => setOccupation(event.target.value as OccupationCode)}
            >
              {OCCUPATIONS.map(({ code, label }) => (
                <MenuItem key={code} value={code}>
                  {label}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              required
              label="Declared monthly turnover (₹)"
              value={turnover}
              onChange={(event) => setTurnover(event.target.value)}
              error={Boolean(amountError || apiError?.fieldMessage('declaredMonthlyTurnoverPaise'))}
              helperText={amountError || apiError?.fieldMessage('declaredMonthlyTurnoverPaise')}
              slotProps={{ htmlInput: { inputMode: 'decimal' } }}
            />
            {update.isError && <Alert severity="error">{update.error.message}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={update.isPending}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={update.isPending}>
            {update.isPending ? 'Saving…' : 'Save changes'}
          </Button>
        </DialogActions>
      </Stack>
    </Dialog>
  );
}

export function CustomerProfilePage() {
  const user = useUser();
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);
  const profile = useQuery({
    queryKey: ['own-customer-profile', user.id],
    queryFn: async () => {
      const { customerId } = await api<{ customerId: string | null }>('/me');
      if (!customerId) throw new ApiError(404, 'NOT_FOUND', 'Customer profile not found.');
      return loadCustomer(customerId);
    },
  });

  return (
    <Stack spacing={2.5}>
      <PageHeader title="Profile" description="Your details and the accounts you hold.">
        <Button component={Link} to="/change-password" variant="outlined">
          Change password
        </Button>
        {profile.data && (
          <Button
            variant="outlined"
            onClick={() => {
              setSaved(false);
              setEditing(true);
            }}
          >
            Edit declaration
          </Button>
        )}
      </PageHeader>
      {profile.isPending && <Typography role="status">Loading profile…</Typography>}
      {profile.isError && (
        <Alert
          severity="error"
          action={<Button onClick={() => void profile.refetch()}>Retry</Button>}
        >
          {profile.error instanceof ApiError
            ? profile.error.message
            : 'Could not load your profile.'}
        </Alert>
      )}
      {saved && (
        <Alert severity="success" role="status">
          Declaration updated.
        </Alert>
      )}
      {profile.data && (
        <>
          <CustomerDetails customer={profile.data} />
          {editing && (
            <EditDeclaration
              customer={profile.data}
              onClose={() => setEditing(false)}
              onSaved={() => {
                setEditing(false);
                setSaved(true);
                void profile.refetch();
              }}
            />
          )}
        </>
      )}
    </Stack>
  );
}
