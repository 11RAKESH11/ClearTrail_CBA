import { formatPaise, maskAccountNumber } from '@cleartrail/core';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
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
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import {
  accountQueryKey,
  accountStatus,
  accountTypeLabel,
  useAccounts,
  type Account,
  type AccountList,
  type AccountType,
} from '../api/accounts';
import { api, ApiError } from '../api/client';
import { useUser } from '../auth/AuthProvider';
import { EmptyState, PageHeader, StatusChip } from '../components/Page';

function AccountStatus({ account }: { account: Account }) {
  const status = accountStatus(account);
  return (
    <StatusChip
      label={status}
      tone={status === 'Open' ? 'success' : account.closedAt ? 'neutral' : 'warning'}
    />
  );
}

const mobileLabel = { display: { xs: 'block', md: 'none' }, mb: 0.25 } as const;

export function AccountsPage() {
  const user = useUser();
  const queryClient = useQueryClient();
  const accountList = useAccounts();
  const accounts = accountList.data?.accounts;
  const [type, setType] = useState<AccountType>('SAVINGS');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const detail = useQuery({
    queryKey: ['account-detail', user.id, selectedId],
    queryFn: () => api<Account>(`/accounts/${selectedId}`),
    enabled: selectedId !== null,
  });
  const opening = useMutation({
    mutationFn: () => api<Account>('/accounts', { method: 'POST', body: { type } }),
    onSuccess: (account) => {
      const queryKey = accountQueryKey(user.id);
      queryClient.setQueryData<AccountList>(queryKey, (current) => ({
        accounts: [
          ...(current?.accounts.filter(({ id }) => id !== account.id) ?? []),
          { ...account, number: maskAccountNumber(account.number) },
        ],
      }));
      void queryClient.invalidateQueries({ queryKey, refetchType: 'none' });
    },
  });

  function openAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    opening.mutate();
  }

  const openAccounts = accounts?.filter((account) => !account.closedAt).length ?? 0;
  const atLimit = openAccounts >= 5;
  return (
    <Stack spacing={{ xs: 2, sm: 3 }}>
      <PageHeader title="Accounts" description="Balances and details for every account you hold." />
      {accountList.isError && (
        <Alert
          severity="error"
          action={
            <Button color="inherit" onClick={() => void accountList.refetch()}>
              Retry
            </Button>
          }
        >
          {accountList.error instanceof ApiError
            ? accountList.error.message
            : 'Could not load your accounts.'}
        </Alert>
      )}
      {accountList.isPending && <Typography role="status">Loading accounts…</Typography>}
      {accounts && (
        <>
          {accounts.length === 0 ? (
            <Paper>
              <EmptyState>You have no accounts yet.</EmptyState>
            </Paper>
          ) : (
            <TableContainer component={Paper} sx={{ minWidth: 0 }}>
              <Table
                role="table"
                aria-label="Your accounts"
                sx={(theme) => ({
                  [theme.breakpoints.down('md')]: {
                    display: 'block',
                    '& .MuiTableHead-root': {
                      position: 'absolute',
                      clipPath: 'inset(50%)',
                      width: '1px',
                      height: '1px',
                      overflow: 'hidden',
                      whiteSpace: 'nowrap',
                    },
                    '& .MuiTableBody-root': { display: 'block' },
                    '& .MuiTableBody-root .MuiTableRow-root': {
                      display: 'grid',
                      gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                      alignItems: 'baseline',
                      gap: '12px 16px',
                      padding: theme.spacing(2),
                      borderBottom: '1px solid',
                      borderColor: 'divider',
                      '&:last-child': { borderBottom: 0 },
                    },
                    '& .MuiTableBody-root .MuiTableCell-root': {
                      padding: 0,
                      border: 0,
                      minWidth: 0,
                      textAlign: 'left',
                    },
                  },
                })}
              >
                <TableHead role="rowgroup">
                  <TableRow role="row">
                    <TableCell role="columnheader" scope="col">
                      Account number
                    </TableCell>
                    <TableCell role="columnheader" scope="col">
                      Type
                    </TableCell>
                    <TableCell role="columnheader" scope="col" align="right">
                      Balance
                    </TableCell>
                    <TableCell role="columnheader" scope="col">
                      Status
                    </TableCell>
                    <TableCell role="columnheader" scope="col" align="right">
                      Actions
                    </TableCell>
                  </TableRow>
                </TableHead>
                <TableBody role="rowgroup">
                  {accounts.map((account) => (
                    <TableRow role="row" key={account.id} hover>
                      <TableCell
                        component="th"
                        scope="row"
                        role="rowheader"
                        sx={{ fontWeight: 600 }}
                      >
                        {account.number}
                      </TableCell>
                      <TableCell role="cell">{accountTypeLabel(account.type)}</TableCell>
                      <TableCell
                        role="cell"
                        align="right"
                        sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}
                      >
                        <Typography
                          component="span"
                          variant="body2"
                          color="text.secondary"
                          aria-hidden="true"
                          sx={mobileLabel}
                        >
                          Balance
                        </Typography>
                        <Box
                          component="span"
                          sx={{ overflowWrap: 'anywhere', whiteSpace: { md: 'nowrap' } }}
                        >
                          {formatPaise(account.balancePaise)}
                        </Box>
                      </TableCell>
                      <TableCell role="cell">
                        <Typography
                          component="span"
                          variant="body2"
                          color="text.secondary"
                          aria-hidden="true"
                          sx={mobileLabel}
                        >
                          Status
                        </Typography>
                        <AccountStatus account={account} />
                      </TableCell>
                      <TableCell role="cell" align="right" sx={{ gridColumn: '1 / -1' }}>
                        <Stack
                          direction="row"
                          flexWrap="wrap"
                          gap={0.75}
                          justifyContent={{ md: 'flex-end' }}
                        >
                          <Button
                            size="small"
                            variant="outlined"
                            aria-label={`Details for account ${account.number}`}
                            onClick={() => setSelectedId(account.id)}
                          >
                            Details
                          </Button>
                          <Button
                            component={Link}
                            to={`/history?accountId=${account.id}`}
                            size="small"
                            aria-label={`View history for account ${account.number}`}
                          >
                            View history
                          </Button>
                        </Stack>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
          {opening.isError && (
            <Alert severity="error">
              {opening.error instanceof ApiError
                ? opening.error.message
                : 'Could not open the account.'}
            </Alert>
          )}
          {opening.data && (
            <Alert severity="success" role="status">
              Account {maskAccountNumber(opening.data.number)} opened.
            </Alert>
          )}
          <Paper sx={{ p: { xs: 2, sm: 2.5 }, maxWidth: 560 }}>
            <Stack component="form" spacing={2} onSubmit={openAccount}>
              <Stack spacing={0.75}>
                <Typography variant="h2">Open an account</Typography>
                {!atLimit && (
                  <Typography color="text.secondary" variant="body2">
                    {openAccounts} of 5 open accounts
                  </Typography>
                )}
              </Stack>
              {atLimit ? (
                <Typography>You have reached the limit of five open accounts.</Typography>
              ) : (
                <Box
                  sx={{
                    display: 'grid',
                    gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'minmax(0, 1fr) auto' },
                    alignItems: 'stretch',
                    gap: 1.5,
                  }}
                >
                  <TextField
                    select
                    label="Account type"
                    value={type}
                    disabled={opening.isPending}
                    onChange={(event) => setType(event.target.value as AccountType)}
                  >
                    <MenuItem value="SAVINGS">Savings</MenuItem>
                    <MenuItem value="CURRENT">Current</MenuItem>
                  </TextField>
                  <Button type="submit" variant="contained" disabled={opening.isPending}>
                    {opening.isPending ? 'Opening…' : 'Open account'}
                  </Button>
                </Box>
              )}
            </Stack>
          </Paper>
        </>
      )}
      {selectedId && (
        <Dialog
          open
          fullWidth
          maxWidth="xs"
          onClose={() => setSelectedId(null)}
          aria-labelledby="account-detail-title"
        >
          <DialogTitle id="account-detail-title">Account details</DialogTitle>
          <DialogContent>
            {detail.isPending && <Typography role="status">Loading account details…</Typography>}
            {detail.isError && (
              <Alert
                severity="error"
                action={<Button onClick={() => void detail.refetch()}>Retry</Button>}
              >
                {detail.error.message}
              </Alert>
            )}
            {detail.data && (
              <Stack spacing={2}>
                <Box sx={{ bgcolor: '#eef2ff', p: 2, borderRadius: 2 }}>
                  <Typography variant="body2" color="text.secondary">
                    Balance
                  </Typography>
                  <Typography
                    component="p"
                    variant="h2"
                    sx={{ mt: 0.25, fontVariantNumeric: 'tabular-nums' }}
                  >
                    {formatPaise(detail.data.balancePaise)}
                  </Typography>
                </Box>
                <Stack spacing={0.5}>
                  <Typography sx={{ overflowWrap: 'anywhere' }}>
                    Account number {detail.data.number}
                  </Typography>
                  <Typography color="text.secondary">
                    {accountTypeLabel(detail.data.type)}
                  </Typography>
                </Stack>
                <AccountStatus account={detail.data} />
              </Stack>
            )}
          </DialogContent>
          <DialogActions>
            <Button variant="outlined" onClick={() => setSelectedId(null)}>
              Close
            </Button>
          </DialogActions>
        </Dialog>
      )}
    </Stack>
  );
}
