import {
  BANKS,
  formatPaise,
  MAX_TRANSACTION_PAISE,
  rupeesToPaise,
  TRANSFER_PURPOSES,
  type Beneficiary,
  type PaymentWarningAnswer,
  type TransactionReceipt,
  type TransferPurpose,
} from '@cleartrail/core';
import {
  Alert,
  Box,
  Button,
  Divider,
  FormControl,
  FormControlLabel,
  FormLabel,
  MenuItem,
  Paper,
  Radio,
  RadioGroup,
  Stack,
  SvgIcon,
  TextField,
  Typography,
} from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link as RouterLink } from 'react-router';
import { accountQueryKey, accountTypeLabel, useAccounts, type Account } from '../api/accounts';
import { api, ApiError } from '../api/client';
import { usePayeeNameCheck } from '../api/payeeNames';
import { usePaymentCheck } from '../api/paymentWarnings';
import { useUser } from '../auth/AuthProvider';
import { PageHeader } from '../components/Page';
import { nameCheckText, PaymentNameWarning } from '../components/PayeeName';
import { PaymentWarning, StoppedPayment } from '../components/PaymentWarning';
import { UiIcon } from '../components/UiIcon';

const purposeLabels: Record<TransferPurpose, string> = {
  FAMILY: 'Family',
  BILLS: 'Bills',
  SAVINGS: 'Savings',
  OTHER: 'Other',
};

interface ReviewedTransfer {
  idempotencyKey: string;
  source: string;
  destination: string;
  payee: Beneficiary | null;
  body: {
    sourceAccountId: string;
    amountPaise: number;
    purposeCode: TransferPurpose;
  } & ({ targetAccountId: string } | { beneficiaryId: string });
}

const postedTime = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Kolkata',
});

const transferSteps = ['Details', 'Review', 'Receipt'] as const;

function TransferProgress({ current }: { current: (typeof transferSteps)[number] }) {
  const activeStep = transferSteps.indexOf(current);
  return (
    <Box
      component="ol"
      aria-label="Transfer progress"
      sx={{
        display: 'grid',
        gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
        m: 0,
        p: 0,
        gap: 1,
        listStyle: 'none',
      }}
    >
      {transferSteps.map((step, index) => (
        <Stack
          component="li"
          key={step}
          direction="row"
          alignItems="center"
          gap={{ xs: 0.75, sm: 1 }}
          aria-current={step === current ? 'step' : undefined}
          sx={{
            pt: 1.25,
            minWidth: 0,
            borderTop: '3px solid',
            borderColor: index <= activeStep ? 'primary.main' : 'divider',
            color: step === current ? 'text.primary' : 'text.secondary',
          }}
        >
          <Box
            component="span"
            aria-hidden="true"
            sx={{
              display: 'grid',
              placeItems: 'center',
              flexShrink: 0,
              width: 24,
              height: 24,
              bgcolor: index <= activeStep ? 'primary.main' : '#e4e7ec',
              color: index <= activeStep ? '#fff' : '#000000',
              borderRadius: '50%',
              fontSize: '0.75rem',
              fontWeight: 600,
            }}
          >
            {index < activeStep ? (
              <SvgIcon sx={{ fontSize: 16 }}>
                <path d="m5 12 4 4L19 6" fill="none" stroke="currentColor" strokeWidth="2" />
              </SvgIcon>
            ) : (
              index + 1
            )}
          </Box>
          <Typography variant="body2" sx={{ fontWeight: step === current ? 600 : 500 }}>
            {step}
          </Typography>
        </Stack>
      ))}
    </Box>
  );
}

function focusStepHeading(heading: HTMLElement | null) {
  heading?.focus();
}

function accountLabel(account: Account) {
  return `${accountTypeLabel(account.type)} · ${account.number}`;
}

function beneficiaryLabel(beneficiary: Beneficiary) {
  return `${beneficiary.name} · ${BANKS[beneficiary.bankCode]} · •••• ${beneficiary.accountNumber.slice(-4)}`;
}

export function TransferPage() {
  const user = useUser();
  const queryClient = useQueryClient();
  const accounts = useAccounts();
  const beneficiaries = useQuery({
    queryKey: ['beneficiaries', user.id],
    queryFn: () => api<{ beneficiaries: Beneficiary[] }>('/beneficiaries'),
  });
  const [sourceId, setSourceId] = useState('');
  const [destinationKind, setDestinationKind] = useState<'own' | 'payee'>('own');
  const [targetId, setTargetId] = useState('');
  const [beneficiaryId, setBeneficiaryId] = useState('');
  const [amount, setAmount] = useState('');
  const [purpose, setPurpose] = useState<TransferPurpose>('OTHER');
  const [amountError, setAmountError] = useState('');
  const [review, setReview] = useState<ReviewedTransfer | null>(null);
  const [receipt, setReceipt] = useState<TransactionReceipt | null>(null);
  /** The amount of a payment the customer decided not to make after a warning. */
  const [stoppedPaise, setStoppedPaise] = useState<number | null>(null);

  const sources =
    accounts.data?.accounts.filter((a) => !a.closedAt && a.restriction === 'NONE') ?? [];
  const source = sources.find((a) => a.id === sourceId);
  const targets =
    accounts.data?.accounts.filter(
      (a) => !a.closedAt && a.restriction !== 'FULL' && a.id !== sourceId,
    ) ?? [];
  const target = targets.find((a) => a.id === targetId);
  const payees = beneficiaries.data?.beneficiaries ?? [];
  const payee = payees.find((b) => b.id === beneficiaryId);
  const destination = destinationKind === 'own' ? target : payee;

  function reviewTransfer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!source || !destination) return;

    let amountPaise: number;
    try {
      amountPaise = rupeesToPaise(amount);
    } catch {
      setAmountError('Enter an amount in rupees with up to two decimal places.');
      return;
    }
    if (amountPaise < 1 || amountPaise > MAX_TRANSACTION_PAISE) {
      setAmountError(`Enter an amount from ₹0.01 to ${formatPaise(MAX_TRANSACTION_PAISE)}.`);
      return;
    }

    const isOwn = 'number' in destination;
    setReview({
      idempotencyKey: crypto.randomUUID(),
      source: accountLabel(source),
      destination: isOwn ? accountLabel(destination) : beneficiaryLabel(destination),
      payee: isOwn ? null : destination,
      body: {
        sourceAccountId: source.id,
        amountPaise,
        purposeCode: purpose,
        ...(isOwn ? { targetAccountId: destination.id } : { beneficiaryId: destination.id }),
      },
    });
  }

  return (
    <Stack spacing={{ xs: 2, sm: 3 }} sx={{ maxWidth: 720 }}>
      <PageHeader
        title="Transfer"
        description="Move money between your accounts or send it to a saved payee."
      />
      {stoppedPaise === null && (
        <TransferProgress current={receipt ? 'Receipt' : review ? 'Review' : 'Details'} />
      )}
      {stoppedPaise !== null ? (
        <StoppedPayment
          amountPaise={stoppedPaise}
          focusHeading={focusStepHeading}
          onAgain={() => setStoppedPaise(null)}
        />
      ) : receipt ? (
        <Paper sx={{ p: { xs: 2, sm: 3 } }}>
          <Stack spacing={2.5}>
            <Box sx={{ p: 2.5, bgcolor: '#e4f6ee', borderRadius: 1.25 }}>
              <Stack spacing={1}>
                <Stack direction="row" alignItems="center" gap={1}>
                  <SvgIcon color="success" fontSize="small">
                    <path d="m4 12 5 5L20 6" fill="none" stroke="currentColor" strokeWidth="2" />
                  </SvgIcon>
                  <Typography variant="h2" tabIndex={-1} ref={focusStepHeading}>
                    Transfer completed
                  </Typography>
                </Stack>
                <Typography variant="body2" color="text.secondary">
                  Amount
                </Typography>
                <Typography
                  component="p"
                  variant="h1"
                  sx={{ fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}
                >
                  {formatPaise(receipt.amountPaise)}
                </Typography>
              </Stack>
            </Box>
            <Stack spacing={1}>
              <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
                Reference {receipt.transactionId}
              </Typography>
              <Typography>
                Balance after transfer {formatPaise(receipt.balanceAfterPaise)}
              </Typography>
              <Typography color="text.secondary">
                {postedTime.format(new Date(receipt.postedAt))} IST
              </Typography>
            </Stack>
            <Divider />
            <Button variant="outlined" onClick={() => setReceipt(null)} sx={{ alignSelf: 'start' }}>
              Make another transfer
            </Button>
          </Stack>
        </Paper>
      ) : review ? (
        <TransferReview
          transfer={review}
          edit={() => setReview(null)}
          onStopped={() => {
            setReview(null);
            setStoppedPaise(review.body.amountPaise);
            setAmount('');
          }}
          onPosted={(result) => {
            setReview(null);
            setReceipt(result);
            setAmount('');
            setAmountError('');
            void queryClient.invalidateQueries({ queryKey: accountQueryKey(user.id) });
            void queryClient.invalidateQueries({ queryKey: ['account-history', user.id] });
          }}
        />
      ) : accounts.isPending ? (
        <Typography role="status">Loading accounts…</Typography>
      ) : accounts.isError ? (
        <Alert
          severity="error"
          action={<Button onClick={() => void accounts.refetch()}>Retry</Button>}
        >
          Could not load your accounts.
          {accounts.error instanceof ApiError && accounts.error.requestId && (
            <Typography variant="body2">Request reference {accounts.error.requestId}</Typography>
          )}
        </Alert>
      ) : sources.length === 0 ? (
        <Alert severity="info">
          You have no accounts available to send a transfer.{' '}
          <Button component={RouterLink} to="/accounts">
            View accounts
          </Button>
        </Alert>
      ) : (
        <Paper sx={{ p: { xs: 2, sm: 3 } }}>
          <Stack component="form" spacing={2.5} onSubmit={reviewTransfer} noValidate>
            <Typography variant="h2">Transfer details</Typography>
            <TextField
              select
              label="From account"
              value={source?.id ?? ''}
              onChange={(event) => {
                setSourceId(event.target.value);
                if (event.target.value === targetId) setTargetId('');
              }}
              required
            >
              {sources.map((a) => (
                <MenuItem key={a.id} value={a.id}>
                  {accountLabel(a)}
                </MenuItem>
              ))}
            </TextField>
            {source && (
              <Typography
                variant="body2"
                color="text.secondary"
                sx={{ fontVariantNumeric: 'tabular-nums' }}
              >
                Available balance {formatPaise(source.balancePaise)}
              </Typography>
            )}
            <FormControl component="fieldset">
              <FormLabel component="legend">Send to</FormLabel>
              <RadioGroup
                value={destinationKind}
                onChange={(_, value) => setDestinationKind(value === 'own' ? 'own' : 'payee')}
                sx={{
                  display: 'grid',
                  gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' },
                  mt: 1,
                  gap: 1,
                  '& .MuiFormControlLabel-root': {
                    m: 0,
                    pr: 1,
                    minWidth: 0,
                    border: '1px solid',
                    borderColor: 'divider',
                    borderRadius: 1.5,
                  },
                  '& .MuiFormControlLabel-root:has(.Mui-checked)': {
                    borderColor: 'primary.main',
                    bgcolor: '#eef2ff',
                  },
                }}
              >
                <FormControlLabel value="own" control={<Radio />} label="Own account" />
                <FormControlLabel value="payee" control={<Radio />} label="Saved payee" />
              </RadioGroup>
            </FormControl>
            {destinationKind === 'own' && (
              <TextField
                select
                label="To account"
                value={target?.id ?? ''}
                onChange={(event) => setTargetId(event.target.value)}
                disabled={!source || !targets.length}
                helperText={
                  source && !targets.length
                    ? 'No other account can receive this transfer.'
                    : undefined
                }
                required
              >
                {targets.map((a) => (
                  <MenuItem key={a.id} value={a.id}>
                    {accountLabel(a)}
                  </MenuItem>
                ))}
              </TextField>
            )}
            {destinationKind === 'payee' && (
              <>
                {beneficiaries.isPending && <Typography role="status">Loading payees…</Typography>}
                {beneficiaries.isError && (
                  <Alert
                    severity="error"
                    action={<Button onClick={() => void beneficiaries.refetch()}>Retry</Button>}
                  >
                    Could not load your payees.
                    {beneficiaries.error instanceof ApiError && beneficiaries.error.requestId && (
                      <Typography variant="body2">
                        Request reference {beneficiaries.error.requestId}
                      </Typography>
                    )}
                  </Alert>
                )}
                {beneficiaries.isSuccess &&
                  (payees.length === 0 ? (
                    <Button component={RouterLink} to="/beneficiaries" sx={{ alignSelf: 'start' }}>
                      Add a payee
                    </Button>
                  ) : (
                    <TextField
                      select
                      label="Payee"
                      value={payee?.id ?? ''}
                      onChange={(e) => setBeneficiaryId(e.target.value)}
                      required
                    >
                      {payees.map((b) => (
                        <MenuItem key={b.id} value={b.id}>
                          {beneficiaryLabel(b)}
                        </MenuItem>
                      ))}
                    </TextField>
                  ))}
              </>
            )}
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' },
                gap: 2,
              }}
            >
              <TextField
                label="Amount (₹)"
                value={amount}
                onChange={(event) => {
                  setAmount(event.target.value);
                  setAmountError('');
                }}
                slotProps={{ htmlInput: { inputMode: 'decimal' } }}
                required
                error={Boolean(amountError)}
                helperText={amountError}
              />
              <TextField
                select
                label="Purpose"
                value={purpose}
                onChange={(e) => setPurpose(e.target.value as TransferPurpose)}
              >
                {TRANSFER_PURPOSES.map((code) => (
                  <MenuItem key={code} value={code}>
                    {purposeLabels[code]}
                  </MenuItem>
                ))}
              </TextField>
            </Box>
            <Divider />
            <Box sx={{ display: 'flex', justifyContent: { xs: 'stretch', sm: 'flex-end' } }}>
              <Button
                type="submit"
                variant="contained"
                endIcon={<UiIcon name="arrowRight" />}
                disabled={!source || !destination}
                sx={{ width: { xs: '100%', sm: 'auto' } }}
              >
                Review transfer
              </Button>
            </Box>
          </Stack>
        </Paper>
      )}
    </Stack>
  );
}

function TransferReview({
  transfer,
  edit,
  onStopped,
  onPosted,
}: {
  transfer: ReviewedTransfer;
  edit(): void;
  onStopped(): void;
  onPosted(receipt: TransactionReceipt): void;
}) {
  const { payee } = transfer;
  const nameCheck = usePayeeNameCheck(payee);
  const { warning, checking } = usePaymentCheck(transfer, payee !== null);
  const [answer, setAnswer] = useState<PaymentWarningAnswer | null>(null);
  const posting = useMutation({
    mutationFn: (body: object) =>
      api<TransactionReceipt>('/transfers', {
        method: 'POST',
        body,
        idempotencyKey: transfer.idempotencyKey,
      }),
    onSuccess: onPosted,
    retry: false,
  });
  const wrongName = payee && nameCheck.result === 'NO_MATCH' ? payee.name : null;
  const warned = warning !== null || wrongName !== null;
  const canStop = warned && posting.isIdle;
  const error = posting.error instanceof ApiError ? posting.error : null;
  const uncertain = posting.isError && (!error || error.status === 0 || error.status >= 500);

  return (
    <Paper sx={{ p: { xs: 2, sm: 3 } }}>
      <Stack spacing={2.5}>
        <Typography variant="h2" tabIndex={-1} ref={focusStepHeading}>
          Review transfer
        </Typography>
        <Box
          component="dl"
          sx={{
            m: 0,
            border: '1px solid',
            borderColor: 'divider',
            borderRadius: 2,
            bgcolor: '#f9fafb',
            '& > div': {
              display: 'flex',
              alignItems: 'baseline',
              justifyContent: 'space-between',
              gap: 1,
              flexWrap: 'wrap',
              px: { xs: 1.5, sm: 2 },
              py: 1.5,
              '& + div': { borderTop: '1px solid', borderColor: 'divider' },
            },
            '& dt': { color: 'text.secondary' },
            '& dd': { m: 0, overflowWrap: 'anywhere', fontWeight: 600 },
          }}
        >
          <Box>
            <Typography component="dt">From</Typography>
            <Typography component="dd">{transfer.source}</Typography>
          </Box>
          <Box>
            <Typography component="dt">To</Typography>
            <Typography component="dd">{transfer.destination}</Typography>
          </Box>
          {payee && (
            <Box>
              <Typography component="dt">Name check</Typography>
              <Typography component="dd">
                {nameCheck.checking ? 'Checking…' : nameCheckText(nameCheck.result, payee.bankCode)}
              </Typography>
            </Box>
          )}
          <Box>
            <Typography component="dt">Amount</Typography>
            <Typography component="dd" sx={{ fontVariantNumeric: 'tabular-nums' }}>
              {formatPaise(transfer.body.amountPaise)}
            </Typography>
          </Box>
          <Box>
            <Typography component="dt">Purpose</Typography>
            <Typography component="dd">{purposeLabels[transfer.body.purposeCode]}</Typography>
          </Box>
        </Box>
        {warning ? (
          <PaymentWarning
            warning={warning}
            amountPaise={transfer.body.amountPaise}
            wrongName={wrongName}
            answer={answer}
            disabled={!posting.isIdle}
            onAnswer={setAnswer}
          />
        ) : (
          wrongName && <PaymentNameWarning name={wrongName} />
        )}
        {posting.isError && (
          <Alert severity="error">
            {uncertain
              ? 'We could not confirm this transfer. Retry to check its result safely.'
              : error?.message}
            {error?.details.map(({ field, message }) => (
              <Typography key={field + message} variant="body2">
                {message}
              </Typography>
            ))}
            {error?.requestId && (
              <Typography variant="body2">Request reference {error.requestId}</Typography>
            )}
          </Alert>
        )}
        <Stack direction={{ xs: 'column', sm: 'row-reverse' }} justifyContent="flex-start" gap={1}>
          {canStop && (
            <Button variant="contained" onClick={onStopped}>
              Do not pay
            </Button>
          )}
          <Button
            variant={canStop ? 'outlined' : 'contained'}
            onClick={() =>
              // A retry repeats the first request exactly. The server refuses anything else.
              posting.mutate(
                posting.variables ?? {
                  ...transfer.body,
                  ...(warning && { warning: { id: warning.id, answer } }),
                },
              )
            }
            disabled={
              posting.isPending || nameCheck.checking || checking || (warning !== null && !answer)
            }
          >
            {posting.isPending
              ? 'Submitting…'
              : uncertain
                ? 'Retry transfer'
                : warned
                  ? 'Pay anyway'
                  : 'Confirm transfer'}
          </Button>
          <Button onClick={edit} disabled={posting.isPending || uncertain}>
            Edit details
          </Button>
        </Stack>
      </Stack>
    </Paper>
  );
}
