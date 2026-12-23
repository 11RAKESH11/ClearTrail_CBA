import {
  formatPaise,
  rupeesToPaise,
  TRANSACTION_TYPES,
  type PaymentReportReason,
  type TransactionType,
} from '@cleartrail/core';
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
  TablePagination,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import {
  accountStatus,
  accountTypeLabel,
  downloadAccountStatement,
  useAccounts,
} from '../api/accounts';
import { api, ApiError } from '../api/client';
import { useUser } from '../auth/AuthProvider';
import { PageHeader, Section, StatusChip } from '../components/Page';
import { ReportPayment } from '../components/ReportPayment';

const typeLabels: Record<TransactionType, string> = {
  TRANSFER: 'Transfer',
  PAYMENT: 'Payment',
  DEPOSIT: 'Cash deposit',
  WITHDRAWAL: 'Cash withdrawal',
  REFUND: 'Refund',
};
const postedTime = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Kolkata',
});
const statementRanges = [
  { label: 'Last 7 days', days: 7 },
  { label: 'Last 30 days', days: 30 },
  { label: 'This month', days: null },
] as const;

function statementDates(days: number | null) {
  const dayMs = 24 * 60 * 60 * 1_000;
  const istNow = Date.now() + (5 * 60 + 30) * 60 * 1_000;
  const to = new Date(istNow).toISOString().slice(0, 10);
  const from =
    days === null
      ? `${to.slice(0, 7)}-01`
      : new Date(istNow - (days - 1) * dayMs).toISOString().slice(0, 10);
  return { from, to };
}

interface TransactionParty {
  label: string;
  accountNumber: string | null;
}

interface LinkedTransaction {
  id: string;
  amountPaise: number;
  postedAt: string;
}

interface Transaction {
  id: string;
  type: TransactionType;
  amountPaise: number;
  postedAt: string;
  purposeCode: string | null;
  reference: string | null;
  source: TransactionParty;
  target: TransactionParty;
  /** Set once the customer has reported this payment. */
  report: { reason: PaymentReportReason; reportedAt: string } | null;
  canReport: boolean;
  /** The money that came back from this payment. */
  refund: LinkedTransaction | null;
  /** The payment that this money came back from. */
  refundOf: LinkedTransaction | null;
}

interface AccountEntry extends Transaction {
  direction: 'DEBIT' | 'CREDIT';
  balanceAfterPaise: number;
}

function apiError(error: unknown, fallback: string) {
  if (!(error instanceof ApiError)) return fallback;
  return error.requestId ? `${error.message} Request reference ${error.requestId}` : error.message;
}

function partyText({ label, accountNumber }: TransactionParty) {
  return accountNumber ? `${label} · ${accountNumber}` : label;
}

interface Filters {
  from: string;
  to: string;
  type: TransactionType | '';
  minAmount: string;
  maxAmount: string;
}

function displayRupees(paise: string) {
  return /^\d+$/.test(paise) ? String(Number(paise) / 100) : '';
}

function HistoryFilters({
  initial,
  apply,
  clear,
  statement,
  downloading,
}: {
  initial: Filters;
  apply(params: URLSearchParams): void;
  clear(): void;
  statement(period: { from: string; to: string }): void;
  downloading: boolean;
}) {
  const [filters, setFilters] = useState(initial);
  const [validation, setValidation] = useState('');

  function change<K extends keyof Filters>(name: K, value: Filters[K]) {
    setFilters((current) => ({ ...current, [name]: value }));
    setValidation('');
  }

  function validateDates() {
    if (filters.from && filters.to && filters.from > filters.to) {
      setValidation('From date must be on or before To date.');
      return false;
    }
    return true;
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!validateDates()) return;
    const params = new URLSearchParams();
    const { from, to, type, minAmount, maxAmount } = filters;
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    if (type) params.set('type', type);
    try {
      const min = minAmount.trim() ? rupeesToPaise(minAmount) : undefined;
      const max = maxAmount.trim() ? rupeesToPaise(maxAmount) : undefined;
      if (min !== undefined && max !== undefined && min > max) {
        setValidation('Minimum amount must be no greater than maximum amount.');
        return;
      }
      if (min !== undefined) params.set('minAmount', String(min));
      if (max !== undefined) params.set('maxAmount', String(max));
    } catch {
      setValidation('Enter amounts in rupees with up to two decimal places.');
      return;
    }
    apply(params);
  }

  function downloadStatement() {
    if (!validateDates()) return;
    const { from, to } = filters;
    if (!from || !to) {
      setValidation('Choose both dates to download a statement.');
      return;
    }
    statement({ from, to });
  }

  return (
    <Paper sx={{ p: { xs: 2, sm: 2.5 } }}>
      <Stack component="form" spacing={2} onSubmit={submit}>
        <Typography variant="h2">Filter activity</Typography>
        {validation && <Alert severity="error">{validation}</Alert>}
        <Stack
          role="group"
          aria-label="Quick date ranges"
          direction="row"
          useFlexGap
          spacing={1}
          sx={{ flexWrap: 'wrap' }}
        >
          {statementRanges.map(({ label, days }) => (
            <Button
              key={label}
              type="button"
              size="small"
              variant="outlined"
              onClick={() => {
                const dates = statementDates(days);
                setFilters((current) => ({ ...current, ...dates }));
                setValidation('');
              }}
            >
              {label}
            </Button>
          ))}
        </Stack>
        <Box
          sx={{
            display: 'grid',
            gap: 2,
            gridTemplateColumns: {
              xs: 'minmax(0, 1fr)',
              sm: 'repeat(2, minmax(0, 1fr))',
              lg: 'repeat(5, minmax(0, 1fr))',
            },
          }}
        >
          <TextField
            label="From date"
            type="date"
            value={filters.from}
            onChange={(e) => change('from', e.target.value)}
            slotProps={{ inputLabel: { shrink: true } }}
          />
          <TextField
            label="To date"
            type="date"
            value={filters.to}
            onChange={(e) => change('to', e.target.value)}
            slotProps={{ inputLabel: { shrink: true } }}
          />
          <TextField
            label="Minimum amount (₹)"
            value={filters.minAmount}
            onChange={(e) => change('minAmount', e.target.value)}
            slotProps={{ htmlInput: { inputMode: 'decimal' } }}
          />
          <TextField
            label="Maximum amount (₹)"
            value={filters.maxAmount}
            onChange={(e) => change('maxAmount', e.target.value)}
            slotProps={{ htmlInput: { inputMode: 'decimal' } }}
          />
          <TextField
            select
            label="Transaction type"
            value={filters.type}
            onChange={(e) => change('type', e.target.value as Filters['type'])}
          >
            <MenuItem value="">All types</MenuItem>
            {TRANSACTION_TYPES.map((type) => (
              <MenuItem value={type} key={type}>
                {typeLabels[type]}
              </MenuItem>
            ))}
          </TextField>
        </Box>
        <Stack
          spacing={1}
          direction={{ xs: 'column', sm: 'row' }}
          useFlexGap
          sx={{ flexWrap: 'wrap' }}
        >
          <Button variant="contained" type="submit">
            Apply filters
          </Button>
          <Button
            onClick={() => {
              setFilters({ from: '', to: '', type: '', minAmount: '', maxAmount: '' });
              setValidation('');
              clear();
            }}
          >
            Clear filters
          </Button>
          <Button
            variant="outlined"
            onClick={downloadStatement}
            disabled={downloading}
            sx={{ ml: { sm: 'auto' } }}
          >
            {downloading ? 'Downloading…' : 'Download CSV statement'}
          </Button>
        </Stack>
        <Typography variant="body2" color="text.secondary">
          Dates use IST. Statements include all transactions for the selected dates.
        </Typography>
      </Stack>
    </Paper>
  );
}

export function HistoryPage() {
  const user = useUser();
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('accountId');
  const detailId = params.get('transactionId');
  const accounts = useAccounts();
  const available = accounts.data?.accounts ?? [];
  const account = available.find((a) => a.id === selectedId) ?? available[0];
  const storedPage = Number(params.get('page') ?? 1);
  const page =
    Number.isInteger(storedPage) && storedPage >= 1 && storedPage <= 1_000_000 ? storedPage : 1;
  const pageSize = Number(params.get('pageSize')) === 50 ? 50 : 25;
  const type = TRANSACTION_TYPES.find((option) => option === params.get('type')) ?? '';
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  const minAmount = params.get('minAmount') ?? '';
  const maxAmount = params.get('maxAmount') ?? '';
  const listParams = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  if (from) listParams.set('from', from);
  if (to) listParams.set('to', to);
  if (type) listParams.set('type', type);
  if (/^\d+$/.test(minAmount)) listParams.set('minAmount', minAmount);
  if (/^\d+$/.test(maxAmount)) listParams.set('maxAmount', maxAmount);

  const history = useQuery({
    queryKey: ['account-history', user.id, account?.id, listParams.toString()],
    queryFn: () =>
      api<{ items: AccountEntry[]; total: number }>(
        `/accounts/${account?.id}/transactions?${listParams}`,
      ),
    enabled: Boolean(account),
  });
  const statement = useMutation({
    mutationFn: ({ accountId, from, to }: { accountId: string; from: string; to: string }) =>
      downloadAccountStatement(accountId, from, to),
  });

  function paginate(nextPage: number, size = pageSize) {
    const next = new URLSearchParams(params);
    next.set('page', String(nextPage));
    next.set('pageSize', String(size));
    setParams(next);
  }

  function showTransaction(id: string | null) {
    const next = new URLSearchParams(params);
    if (id) next.set('transactionId', id);
    else next.delete('transactionId');
    setParams(next);
  }

  const filters: Filters = {
    from,
    to,
    type,
    minAmount: displayRupees(minAmount),
    maxAmount: displayRupees(maxAmount),
  };

  return (
    <Stack spacing={2.5}>
      <PageHeader
        title="History and statements"
        description="Review account activity or download a statement for a date range."
      />
      {accounts.isPending && <Typography role="status">Loading accounts…</Typography>}
      {accounts.isError && (
        <Alert
          severity="error"
          action={<Button onClick={() => void accounts.refetch()}>Retry</Button>}
        >
          {apiError(accounts.error, 'Could not load your accounts.')}
        </Alert>
      )}
      {accounts.isSuccess && !available.length && (
        <Typography>You have no accounts yet.</Typography>
      )}
      {account && (
        <>
          <Paper sx={{ p: { xs: 2, sm: 2.5 } }}>
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={2}
              justifyContent="space-between"
              alignItems={{ sm: 'center' }}
            >
              <Box>
                <Typography variant="body2" color="text.secondary">
                  Balance
                </Typography>
                <Typography
                  component="p"
                  variant="h2"
                  sx={{
                    mt: 0.4,
                    fontSize: 'clamp(1.5rem, 1rem + 2vw, 1.875rem)',
                    fontVariantNumeric: 'tabular-nums',
                    overflowWrap: 'anywhere',
                  }}
                >
                  {formatPaise(account.balancePaise)}
                </Typography>
                {accountStatus(account) !== 'Open' && (
                  <Typography variant="body2" sx={{ mt: 0.5 }}>
                    {accountStatus(account)}
                  </Typography>
                )}
              </Box>
              <TextField
                select
                label="Account"
                value={account.id}
                disabled={statement.isPending}
                onChange={(event) => {
                  const next = new URLSearchParams(params);
                  next.set('accountId', event.target.value);
                  next.delete('page');
                  next.delete('transactionId');
                  setParams(next);
                  statement.reset();
                }}
                sx={{ width: { xs: '100%', sm: 255 } }}
              >
                {available.map((a) => (
                  <MenuItem value={a.id} key={a.id}>
                    {accountTypeLabel(a.type)} · {a.number}
                    {a.closedAt ? ' (Closed)' : ''}
                  </MenuItem>
                ))}
              </TextField>
            </Stack>
          </Paper>
          <HistoryFilters
            key={JSON.stringify(filters)}
            initial={filters}
            apply={(next) => {
              next.set('pageSize', String(pageSize));
              next.set('accountId', account.id);
              setParams(next);
            }}
            clear={() =>
              setParams(new URLSearchParams({ pageSize: String(pageSize), accountId: account.id }))
            }
            statement={(period) => statement.mutate({ ...period, accountId: account.id })}
            downloading={statement.isPending}
          />
          {statement.isError && (
            <Alert severity="error">
              {apiError(statement.error, 'Could not download the statement.')}
            </Alert>
          )}
          {history.isError && (
            <Alert
              severity="error"
              action={<Button onClick={() => void history.refetch()}>Retry</Button>}
            >
              {apiError(history.error, 'Could not load transactions.')}
            </Alert>
          )}
          {history.isPending && <Typography role="status">Loading transactions…</Typography>}
          {history.data && (
            <Section flush title="Transactions">
              <TableContainer tabIndex={0} role="region" aria-label="Transaction results">
                <Table size="small" aria-label="Account transactions">
                  <TableHead>
                    <TableRow>
                      <TableCell>Date (IST)</TableCell>
                      <TableCell>Transaction</TableCell>
                      <TableCell>Counterparty</TableCell>
                      <TableCell align="right">Amount</TableCell>
                      <TableCell align="right">Balance</TableCell>
                      <TableCell align="right">Details</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {!history.data.items.length && (
                      <TableRow>
                        <TableCell colSpan={6}>No transactions match these filters.</TableCell>
                      </TableRow>
                    )}
                    {history.data.items.map((entry) => (
                      <TableRow key={entry.id} hover>
                        <TableCell>{postedTime.format(new Date(entry.postedAt))}</TableCell>
                        <TableCell>
                          {typeLabels[entry.type]}
                          {(entry.refund || entry.report) && (
                            <Box sx={{ mt: 0.5 }}>
                              {entry.refund ? (
                                <StatusChip
                                  label={
                                    entry.refund.amountPaise < entry.amountPaise
                                      ? 'Partly refunded'
                                      : 'Refunded'
                                  }
                                  tone="success"
                                />
                              ) : (
                                <StatusChip label="Reported" tone="warning" />
                              )}
                            </Box>
                          )}
                        </TableCell>
                        <TableCell>
                          {partyText(entry.direction === 'DEBIT' ? entry.target : entry.source)}
                        </TableCell>
                        <TableCell
                          align="right"
                          sx={{
                            whiteSpace: 'nowrap',
                            fontVariantNumeric: 'tabular-nums',
                            fontWeight: 600,
                            color: entry.direction === 'CREDIT' ? 'success.main' : 'text.primary',
                          }}
                        >
                          {formatPaise(
                            entry.direction === 'DEBIT' ? -entry.amountPaise : entry.amountPaise,
                          )}
                        </TableCell>
                        <TableCell
                          align="right"
                          sx={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}
                        >
                          {formatPaise(entry.balanceAfterPaise)}
                        </TableCell>
                        <TableCell align="right">
                          <Button
                            size="small"
                            onClick={() => showTransaction(entry.id)}
                            aria-label={`View transaction ${entry.id}`}
                          >
                            View
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
              <TablePagination
                component="div"
                count={history.data.total}
                page={Math.min(page - 1, Math.max(0, Math.ceil(history.data.total / pageSize) - 1))}
                rowsPerPage={pageSize}
                rowsPerPageOptions={[25, 50]}
                onPageChange={(_, next) => paginate(next + 1)}
                onRowsPerPageChange={(event) => paginate(1, Number(event.target.value))}
              />
            </Section>
          )}
        </>
      )}
      {detailId && (
        <TransactionDetail id={detailId} userId={user.id} close={() => showTransaction(null)} />
      )}
    </Stack>
  );
}

export function TransactionDetail({
  id,
  userId,
  close,
}: {
  id: string;
  userId: string;
  close(): void;
}) {
  const detail = useQuery({
    queryKey: ['transaction', userId, id],
    queryFn: () => api<Transaction>(`/transactions/${id}`),
  });
  const transaction = detail.data;
  const [reporting, setReporting] = useState(false);
  if (transaction && reporting) {
    return (
      <Dialog
        open
        onClose={close}
        fullWidth
        maxWidth="sm"
        aria-labelledby="transaction-detail-title"
      >
        <ReportPayment
          paymentId={id}
          titleId="transaction-detail-title"
          onBack={() => setReporting(false)}
          onClose={close}
        >
          {formatPaise(transaction.amountPaise)} to {partyText(transaction.target)}, sent on{' '}
          {postedTime.format(new Date(transaction.postedAt))} IST
        </ReportPayment>
      </Dialog>
    );
  }
  return (
    <Dialog open onClose={close} fullWidth maxWidth="sm" aria-labelledby="transaction-detail-title">
      <DialogTitle id="transaction-detail-title">Transaction details</DialogTitle>
      <DialogContent>
        {detail.isPending && <Typography role="status">Loading transaction…</Typography>}
        {detail.isError && (
          <Alert
            severity="error"
            action={<Button onClick={() => void detail.refetch()}>Retry</Button>}
          >
            {apiError(detail.error, 'Could not load the transaction.')}
          </Alert>
        )}
        {transaction && (
          <Stack spacing={1}>
            <Box sx={{ pb: 1 }}>
              <Typography variant="body2" color="text.secondary">
                {typeLabels[transaction.type]} · {postedTime.format(new Date(transaction.postedAt))}{' '}
                IST
              </Typography>
              <Typography component="p" variant="h1" sx={{ overflowWrap: 'anywhere' }}>
                {formatPaise(transaction.amountPaise)}
              </Typography>
            </Box>
            <Typography>From {partyText(transaction.source)}</Typography>
            <Typography>To {partyText(transaction.target)}</Typography>
            {transaction.purposeCode && (
              <Typography>Purpose {transaction.purposeCode.toLowerCase()}</Typography>
            )}
            {transaction.reference && <Typography>Reference {transaction.reference}</Typography>}
            {transaction.refundOf && (
              <Typography>
                Refund of the payment of {formatPaise(transaction.refundOf.amountPaise)} made on{' '}
                {postedTime.format(new Date(transaction.refundOf.postedAt))} IST
              </Typography>
            )}
            <Typography variant="caption" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
              Transaction ID {transaction.id}
            </Typography>
            {transaction.report && (
              <Alert severity="info">
                You reported this payment on{' '}
                {postedTime.format(new Date(transaction.report.reportedAt))} IST.
              </Alert>
            )}
            {transaction.refund && (
              <Alert severity="success">
                {formatPaise(transaction.refund.amountPaise)} was refunded on{' '}
                {postedTime.format(new Date(transaction.refund.postedAt))} IST.
              </Alert>
            )}
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        {transaction?.canReport && (
          <Button onClick={() => setReporting(true)} sx={{ mr: 'auto' }}>
            Report this payment
          </Button>
        )}
        <Button onClick={close}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}
