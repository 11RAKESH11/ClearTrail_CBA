import { formatPaise, rupeesToPaise } from '@cleartrail/core';
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { istDate } from '../api/alerts';
import { api, ApiError } from '../api/client';
import type { ReportedPayment } from '../api/paymentReports';
import { Facts } from './Page';
import { RequestWaiting } from './RequestWaiting';

type ReceivingAccount = NonNullable<ReportedPayment['receiver']['account']>;

function RefundRequestForm({
  report: { sender, payment },
  account,
  most,
  caseId,
  onClose,
}: {
  report: ReportedPayment;
  account: ReceivingAccount;
  /** The payment, or what is left of it. */
  most: number;
  caseId: string | undefined;
  onClose(): void;
}) {
  const [amount, setAmount] = useState(String(most / 100));
  const [amountError, setAmountError] = useState('');
  const [reason, setReason] = useState('');
  const request = useMutation({
    mutationFn: (amountPaise: number) =>
      api(`/transactions/${payment.id}/refund-requests`, {
        method: 'POST',
        body: { amountPaise, reason, caseId },
      }),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    let amountPaise = 0;
    try {
      amountPaise = rupeesToPaise(amount);
    } catch {
      // An amount that cannot be read is refused below.
    }
    if (amountPaise < 1 || amountPaise > most) {
      setAmountError(`Enter an amount from ₹0.01 to ${formatPaise(most)}.`);
    } else request.mutate(amountPaise);
  }

  return (
    <Dialog open onClose={request.isPending ? undefined : onClose} fullWidth maxWidth="sm">
      <Stack component="form" noValidate onSubmit={submit} sx={{ minHeight: 0 }}>
        <DialogTitle>Request a refund</DialogTitle>
        <DialogContent>
          {request.isSuccess ? (
            <Alert severity="success">
              Request sent for approval. The money moves when a supervisor approves it.
            </Alert>
          ) : (
            <Stack spacing={2}>
              <Facts
                items={[
                  ['From', `${account.holder.name} · ${account.number}`],
                  ['Back to', `${sender.name} · ${payment.fromAccount}`],
                  ['The payment', formatPaise(payment.amountPaise)],
                  ['Left in the account', formatPaise(account.balancePaise)],
                ]}
              />
              {account.otherReports > 0 && (
                <Alert severity="info">
                  {account.otherReports === 1
                    ? 'Another reported payment went into this account too. '
                    : `${account.otherReports} other reported payments went into this account too. `}
                  What is left may have to be shared.
                </Alert>
              )}
              <TextField
                label="Amount (₹)"
                value={amount}
                error={Boolean(amountError)}
                helperText={amountError || `Up to ${formatPaise(most)}.`}
                slotProps={{ htmlInput: { inputMode: 'decimal' } }}
                disabled={request.isPending}
                onChange={(event) => {
                  setAmount(event.target.value);
                  setAmountError('');
                }}
              />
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
              disabled={reason.trim().length < 20 || request.isPending}
            >
              {request.isPending ? 'Submitting…' : 'Submit for approval'}
            </Button>
          )}
        </DialogActions>
      </Stack>
    </Dialog>
  );
}

/** Whether a reported payment went back to the customer, or the request that can bring it back. */
export function PaymentRefund({
  report,
  account,
  caseId,
  onChanged,
}: {
  report: ReportedPayment;
  account: ReceivingAccount;
  caseId: string | undefined;
  onChanged(): void;
}) {
  const [asking, setAsking] = useState(false);
  const { sender, payment } = report;
  const { refund } = payment;
  if (refund?.status === 'APPROVED') {
    return (
      <Alert severity="success">
        {formatPaise(refund.amountPaise)} was refunded to {sender.name}
        {refund.decidedAt && ` on ${istDate.format(new Date(refund.decidedAt))} IST`}.
      </Alert>
    );
  }
  if (refund?.status === 'PENDING') {
    return (
      <RequestWaiting>
        A refund of {formatPaise(refund.amountPaise)} to {sender.name} waits for a supervisor.
      </RequestWaiting>
    );
  }
  if (account.closedAt) return null;

  const most = Math.min(payment.amountPaise, account.balancePaise);
  return (
    <Stack spacing={1} alignItems="start">
      {refund?.status === 'RETURNED' && (
        <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
          A supervisor sent the request to refund {formatPaise(refund.amountPaise)} back: “
          {refund.decisionReason}”
        </Typography>
      )}
      {most === 0 ? (
        <Typography variant="body2">Nothing is left in this account to refund.</Typography>
      ) : account.restriction === 'NONE' ? (
        <Typography variant="body2">
          Once the account is frozen, the money can be refunded to {sender.name}.
        </Typography>
      ) : (
        <Button variant="contained" onClick={() => setAsking(true)}>
          Request refund to {sender.name}
        </Button>
      )}
      {asking && (
        <RefundRequestForm
          report={report}
          account={account}
          most={most}
          caseId={caseId}
          onClose={() => {
            setAsking(false);
            onChanged();
          }}
        />
      )}
    </Stack>
  );
}
