import { formatPaise, MAX_TRANSACTION_PAISE, rupeesToPaise } from '@cleartrail/core';
import { Alert, Button, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { api, ApiError } from '../api/client';
import { useCustomerDetail, type CustomerDetail } from '../api/customers';
import { useUser } from '../auth/AuthProvider';
import { CustomerSearch } from '../components/CustomerSearch';
import { Facts, PageHeader } from '../components/Page';
import { TransactionDetail } from './HistoryPage';

type CashKind = 'DEPOSIT' | 'WITHDRAWAL';

interface CashPosting {
  accountId: string;
  kind: CashKind;
  amountPaise: number;
  reference: string;
}

interface CashReview {
  posting: CashPosting;
  accountNumber: string;
  key: string;
}

interface CashReceipt {
  transactionId: string;
  status: 'POSTED';
  amountPaise: number;
  postedAt: string;
  balanceAfterPaise: number;
}

const kindLabels: Record<CashKind, string> = { DEPOSIT: 'Deposit', WITHDRAWAL: 'Withdrawal' };

function CashForm({ customer, onCancel }: { customer: CustomerDetail; onCancel(): void }) {
  const user = useUser();
  const queryClient = useQueryClient();
  const [accountId, setAccountId] = useState('');
  const [kind, setKind] = useState<CashKind>('DEPOSIT');
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [review, setReview] = useState<CashReview | null>(null);
  const [receipt, setReceipt] = useState<CashReceipt | null>(null);
  const [showTransaction, setShowTransaction] = useState(false);
  const [posting, setPosting] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [failure, setFailure] = useState('');
  const [amountError, setAmountError] = useState('');
  const [referenceError, setReferenceError] = useState('');

  const accounts = customer.accounts.filter((account) => !account.closedAt);

  function reviewCash(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFailure('');
    setAmountError('');
    setReferenceError('');
    let amountPaise: number;
    try {
      amountPaise = rupeesToPaise(amount);
    } catch {
      setAmountError('Enter a valid amount using up to two decimal places.');
      return;
    }
    if (amountPaise < 1 || amountPaise > MAX_TRANSACTION_PAISE) {
      setAmountError(`Enter an amount from ₹0.01 to ${formatPaise(MAX_TRANSACTION_PAISE)}.`);
      return;
    }
    const trimmedReference = reference.trim();
    if (trimmedReference.length < 4 || trimmedReference.length > 40) {
      setReferenceError('Enter a reference of 4 to 40 characters.');
      return;
    }
    const account = accounts.find(({ id }) => id === accountId);
    if (!account) return;
    setReview({
      posting: { accountId, kind, amountPaise, reference: trimmedReference },
      accountNumber: account.number,
      key: crypto.randomUUID(),
    });
  }

  async function confirmCash() {
    if (!review || posting) return;
    setPosting(true);
    setFailure('');
    try {
      const result = await api<CashReceipt>('/cash-transactions', {
        method: 'POST',
        idempotencyKey: review.key,
        body: review.posting,
      });
      setReceipt(result);
      setUncertain(false);
      void queryClient.invalidateQueries({ queryKey: ['customer-detail', user.id, customer.id] });
    } catch (error) {
      const message = error instanceof ApiError ? error.message : 'Could not reach the server.';
      setFailure(message);
      setUncertain(!(error instanceof ApiError) || error.status === 0 || error.status >= 500);
    } finally {
      setPosting(false);
    }
  }

  function reset() {
    setReview(null);
    setReceipt(null);
    setShowTransaction(false);
    setReference('');
    setAmount('');
    setUncertain(false);
    setFailure('');
  }

  return (
    <Paper sx={{ p: { xs: 2, sm: 3 } }}>
      <Stack spacing={2}>
        <Typography variant="h2">{customer.fullName}</Typography>
        {receipt && review ? (
          <Stack spacing={2}>
            <Alert severity="success" role="status">
              Cash {kindLabels[review.posting.kind].toLowerCase()} posted.
            </Alert>
            <Facts
              items={[
                ['Amount', formatPaise(receipt.amountPaise)],
                ['Balance after posting', formatPaise(receipt.balanceAfterPaise)],
                ['Reference', review.posting.reference],
                ['Transaction ID', receipt.transactionId],
              ]}
            />
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
              <Button onClick={() => setShowTransaction(true)}>View transaction</Button>
              <Button onClick={onCancel}>Change customer</Button>
              <Button onClick={reset} variant="outlined">
                Post another transaction
              </Button>
            </Stack>
            {showTransaction && (
              <TransactionDetail
                id={receipt.transactionId}
                userId={user.id}
                close={() => setShowTransaction(false)}
              />
            )}
          </Stack>
        ) : review ? (
          <Stack spacing={2}>
            <Typography variant="h3">Review cash transaction</Typography>
            <Facts
              items={[
                ['Type', kindLabels[review.posting.kind]],
                ['Amount', formatPaise(review.posting.amountPaise)],
                ['Account', review.accountNumber],
                ['Reference', review.posting.reference],
              ]}
            />
            {failure && <Alert severity="error">{failure}</Alert>}
            {uncertain && (
              <Typography>
                The posting status is unknown. Retry this transaction to retrieve its result.
              </Typography>
            )}
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
              {!uncertain && (
                <Button disabled={posting} onClick={() => setReview(null)}>
                  Edit details
                </Button>
              )}
              <Button variant="contained" disabled={posting} onClick={() => void confirmCash()}>
                {posting ? 'Posting…' : uncertain ? 'Retry transaction' : 'Confirm transaction'}
              </Button>
            </Stack>
          </Stack>
        ) : (
          <Stack component="form" spacing={2} onSubmit={reviewCash}>
            {accounts.length === 0 ? (
              <Typography>This customer has no open accounts.</Typography>
            ) : (
              <>
                <TextField
                  select
                  label="Transaction type"
                  value={kind}
                  onChange={(event) => {
                    setKind(event.target.value as CashKind);
                    setAccountId('');
                  }}
                >
                  <MenuItem value="DEPOSIT">Deposit</MenuItem>
                  <MenuItem value="WITHDRAWAL">Withdrawal</MenuItem>
                </TextField>
                <TextField
                  select
                  required
                  label="Account"
                  value={accountId}
                  onChange={(event) => setAccountId(event.target.value)}
                >
                  {accounts.map((account) => {
                    const restricted =
                      account.restriction === 'FULL' ||
                      (account.restriction === 'DEBIT' && kind === 'WITHDRAWAL');
                    return (
                      <MenuItem key={account.id} value={account.id} disabled={restricted}>
                        {account.type === 'SAVINGS' ? 'Savings' : 'Current'} {account.number}
                        {restricted ? ' (restricted)' : ''}
                      </MenuItem>
                    );
                  })}
                </TextField>
                <TextField
                  label="Amount (₹)"
                  required
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  error={Boolean(amountError)}
                  helperText={amountError}
                  slotProps={{ htmlInput: { inputMode: 'decimal' } }}
                />
                <TextField
                  label="Cash reference"
                  required
                  value={reference}
                  onChange={(event) => setReference(event.target.value)}
                  error={Boolean(referenceError)}
                  helperText={referenceError}
                  slotProps={{ htmlInput: { maxLength: 40 } }}
                />
              </>
            )}
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
              <Button onClick={onCancel}>Change customer</Button>
              {accounts.length > 0 && (
                <Button type="submit" variant="contained" disabled={!accountId}>
                  Review transaction
                </Button>
              )}
            </Stack>
          </Stack>
        )}
      </Stack>
    </Paper>
  );
}

export function CashPage() {
  const [params, setParams] = useSearchParams();
  const customerId = params.get('customerId');
  const detail = useCustomerDetail(customerId);
  const clear = () => setParams({});

  return (
    <Stack spacing={2.5} sx={{ maxWidth: 720 }}>
      <PageHeader
        title="Cash transaction"
        description="Find the customer, then record a deposit or withdrawal."
      />
      {!customerId && (
        <CustomerSearch onSelect={(customer) => setParams({ customerId: customer.id })} />
      )}
      {customerId && detail.isPending && <Typography role="status">Loading accounts…</Typography>}
      {detail.isError && (
        <Alert severity="error" action={<Button onClick={clear}>Find customer</Button>}>
          {detail.error instanceof ApiError ? detail.error.message : 'Could not load the customer.'}
        </Alert>
      )}
      {detail.data && <CashForm key={detail.data.id} customer={detail.data} onCancel={clear} />}
    </Stack>
  );
}
