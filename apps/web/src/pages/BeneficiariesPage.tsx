import {
  BANK_CODES,
  BANKS,
  INTERNAL_BANK_CODE,
  type BankCode,
  type Beneficiary,
} from '@cleartrail/core';
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  MenuItem,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import { api, ApiError } from '../api/client';
import { checkPayeeName, usePayeeNameChecks } from '../api/payeeNames';
import { useUser } from '../auth/AuthProvider';
import { EmptyState, PageHeader, TwoColumns } from '../components/Page';
import {
  isNameWarning,
  PayeeNameDialog,
  PayeeNameLabel,
  savedNotice,
  type NameWarning,
} from '../components/PayeeName';

export function BeneficiariesPage() {
  const user = useUser();
  const queryClient = useQueryClient();
  const queryKey = ['beneficiaries', user.id];
  const [name, setName] = useState('');
  const [bankCode, setBankCode] = useState<BankCode>(INTERNAL_BANK_CODE);
  const [accountNumber, setAccountNumber] = useState('');
  const [pendingRemoval, setPendingRemoval] = useState<Beneficiary | null>(null);
  const [notice, setNotice] = useState('');
  const [nameWarning, setNameWarning] = useState<NameWarning | null>(null);
  const nameField = useRef<HTMLInputElement>(null);
  const nameChecks = usePayeeNameChecks();

  const list = useQuery({
    queryKey,
    queryFn: () => api<{ beneficiaries: Beneficiary[] }>('/beneficiaries'),
  });
  const add = useMutation({
    mutationFn: async ({ warned }: { warned: boolean }) => {
      const body = { name, bankCode, accountNumber };
      const nameCheck = warned ? null : await checkPayeeName(body);
      if (!isNameWarning(nameCheck)) {
        await api<Beneficiary>('/beneficiaries', { method: 'POST', body });
      }
      return nameCheck;
    },
    onSuccess: (nameCheck) => {
      if (isNameWarning(nameCheck)) {
        setNameWarning(nameCheck);
        return;
      }
      setNameWarning(null);
      setName('');
      setAccountNumber('');
      setNotice(savedNotice(nameCheck, bankCode));
      return queryClient.invalidateQueries({ queryKey });
    },
    onError: () => setNameWarning(null),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api<void>(`/beneficiaries/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setPendingRemoval(null);
      setNotice('Beneficiary removed.');
      return queryClient.invalidateQueries({ queryKey });
    },
  });
  const fieldError = add.error instanceof ApiError ? add.error : null;

  function addBeneficiary(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice('');
    add.mutate({ warned: false });
  }

  return (
    <Stack spacing={2.5}>
      <PageHeader title="Beneficiaries" description="People and accounts you send money to." />
      {notice && (
        <Alert severity="success" role="status">
          {notice}
        </Alert>
      )}
      {list.isPending && <Typography role="status">Loading beneficiaries…</Typography>}
      {list.isError && (
        <Alert
          severity="error"
          action={
            <Button color="inherit" onClick={() => void list.refetch()}>
              Retry
            </Button>
          }
        >
          {list.error instanceof ApiError ? list.error.message : 'Could not load beneficiaries.'}
        </Alert>
      )}
      <TwoColumns
        main={
          <>
            {list.data?.beneficiaries.length === 0 && (
              <Paper>
                <EmptyState>Add a beneficiary to send money to a saved payee.</EmptyState>
              </Paper>
            )}
            {list.data && list.data.beneficiaries.length > 0 && (
              <TableContainer component={Paper}>
                <Table size="small" aria-label="Saved beneficiaries">
                  <TableHead>
                    <TableRow>
                      <TableCell>Name</TableCell>
                      <TableCell>Bank</TableCell>
                      <TableCell>Account ending</TableCell>
                      <TableCell align="right">Actions</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {list.data.beneficiaries.map((beneficiary) => (
                      <TableRow key={beneficiary.id}>
                        <TableCell component="th" scope="row">
                          {beneficiary.name}
                          <PayeeNameLabel result={nameChecks.data?.[beneficiary.id]} />
                        </TableCell>
                        <TableCell>{BANKS[beneficiary.bankCode]}</TableCell>
                        <TableCell>{beneficiary.accountNumber.slice(-4)}</TableCell>
                        <TableCell align="right">
                          <Button
                            size="small"
                            color="error"
                            aria-label={`Remove ${beneficiary.name} at ${BANKS[beneficiary.bankCode]}, account ending ${beneficiary.accountNumber.slice(-4)}`}
                            onClick={() => {
                              remove.reset();
                              setPendingRemoval(beneficiary);
                            }}
                          >
                            Remove
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </>
        }
        aside={
          <Paper sx={{ p: 2.5 }}>
            <Stack component="form" spacing={2} onSubmit={addBeneficiary} noValidate>
              <Typography variant="h2">Add beneficiary</Typography>
              {add.isError && !fieldError?.details.length && (
                <Alert severity="error">
                  {fieldError?.message ?? 'Could not save the beneficiary.'}
                </Alert>
              )}
              <TextField
                label="Beneficiary name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
                disabled={add.isPending}
                error={Boolean(fieldError?.fieldMessage('name'))}
                helperText={
                  fieldError?.fieldMessage('name') ?? 'Enter the name of the account holder.'
                }
                inputRef={nameField}
                slotProps={{ htmlInput: { maxLength: 100 } }}
              />
              <TextField
                select
                label="Bank"
                value={bankCode}
                onChange={(event) => setBankCode(event.target.value as BankCode)}
                disabled={add.isPending}
              >
                {BANK_CODES.map((code) => (
                  <MenuItem key={code} value={code}>
                    {BANKS[code]}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                label="Account number"
                value={accountNumber}
                onChange={(event) => setAccountNumber(event.target.value)}
                required
                disabled={add.isPending}
                error={Boolean(fieldError?.fieldMessage('accountNumber'))}
                helperText={
                  fieldError?.fieldMessage('accountNumber') ??
                  'Use a fictional account number of 8 to 18 digits.'
                }
                slotProps={{ htmlInput: { inputMode: 'numeric', maxLength: 18 } }}
              />
              <Button type="submit" variant="contained" disabled={add.isPending}>
                {add.isPending ? 'Saving…' : 'Save beneficiary'}
              </Button>
            </Stack>
          </Paper>
        }
      />
      {nameWarning && (
        <PayeeNameDialog
          result={nameWarning}
          name={name}
          bankCode={bankCode}
          accountNumber={accountNumber}
          saving={add.isPending}
          onEdit={() => {
            flushSync(() => setNameWarning(null));
            nameField.current?.focus();
          }}
          onSave={() => add.mutate({ warned: true })}
        />
      )}
      {pendingRemoval && (
        <Dialog open onClose={() => !remove.isPending && setPendingRemoval(null)}>
          <DialogTitle>Remove {pendingRemoval.name}?</DialogTitle>
          <DialogContent>
            <DialogContentText>
              {BANKS[pendingRemoval.bankCode]} account ending{' '}
              {pendingRemoval.accountNumber.slice(-4)}
              {' will be removed from your saved beneficiaries.'}
            </DialogContentText>
            {remove.isError && (
              <Alert severity="error" sx={{ mt: 2 }}>
                {remove.error instanceof ApiError
                  ? remove.error.message
                  : 'Could not remove the beneficiary.'}
              </Alert>
            )}
          </DialogContent>
          <DialogActions>
            <Button autoFocus disabled={remove.isPending} onClick={() => setPendingRemoval(null)}>
              Cancel
            </Button>
            <Button
              color="error"
              variant="contained"
              disabled={remove.isPending}
              onClick={() => {
                setNotice('');
                remove.mutate(pendingRemoval.id);
              }}
            >
              {remove.isPending ? 'Removing…' : 'Remove beneficiary'}
            </Button>
          </DialogActions>
        </Dialog>
      )}
    </Stack>
  );
}
