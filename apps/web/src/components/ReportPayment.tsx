import {
  PAYMENT_REPORT_REASONS,
  PAYMENT_REPORT_STATEMENTS,
  type PaymentReportReason,
} from '@cleartrail/core';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  FormControlLabel,
  FormLabel,
  Radio,
  RadioGroup,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useAccounts } from '../api/accounts';
import { ApiError } from '../api/client';
import { useReportPayment } from '../api/paymentReports';

const meanings: Record<PaymentReportReason, string> = {
  NOT_ME: 'Somebody else may be using your account.',
  TRICKED: 'You sent it yourself, because somebody lied to you.',
};

function Choice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Box sx={{ py: 1 }}>
      <Typography variant="body2" sx={{ fontWeight: 600 }}>
        {title}
      </Typography>
      <Typography variant="body2">{children}</Typography>
    </Box>
  );
}

/** Fills the payment dialog while a customer says what is wrong with a payment they sent. */
export function ReportPayment({
  paymentId,
  titleId,
  children,
  onBack,
  onClose,
}: {
  paymentId: string;
  titleId: string;
  /** The payment in one line, so that nobody reports the wrong one. */
  children: ReactNode;
  onBack(): void;
  onClose(): void;
}) {
  const accounts = useAccounts();
  const report = useReportPayment(paymentId);
  const [reason, setReason] = useState<PaymentReportReason | null>(null);
  const [note, setNote] = useState('');
  const [lockChoice, setLockChoice] = useState<boolean>();
  const unlocked = accounts.data?.accounts.filter(
    ({ closedAt, restriction }) => !closedAt && restriction === 'NONE',
  ).length;
  // Whoever made this payment can make the next one too, so the lock starts ticked for them.
  const lockAccounts = unlocked !== 0 && (lockChoice ?? reason === 'NOT_ME');

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (reason) report.mutate({ reason, note: note.trim() || undefined, lockAccounts });
  }

  if (report.data) {
    const { lockedAccounts: locked } = report.data;
    const passwordKnown = report.data.reason === 'NOT_ME';
    return (
      <>
        <DialogTitle id={titleId}>The bank has your report</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5} role="status">
            <Typography>
              The bank will look into this payment. A report does not bring the money back by
              itself.
            </Typography>
            {locked > 0 && (
              <Typography>
                {locked === 1
                  ? 'Your account is locked. No money can leave it until the bank unlocks it.'
                  : `Your ${locked} accounts are locked. No money can leave them until the bank unlocks them.`}
              </Typography>
            )}
            {passwordKnown && (
              <Typography>
                Change your password now. This signs out anybody else who is using your account.
              </Typography>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Done</Button>
          {passwordKnown && (
            <Button component={Link} to="/change-password" variant="contained">
              Change password
            </Button>
          )}
        </DialogActions>
      </>
    );
  }

  return (
    <Stack component="form" onSubmit={submit} sx={{ minHeight: 0 }}>
      <DialogTitle id={titleId}>Report this payment</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5}>
          <Typography sx={{ overflowWrap: 'anywhere' }}>{children}</Typography>
          <FormControl component="fieldset" disabled={report.isPending}>
            <FormLabel component="legend">What is wrong?</FormLabel>
            <RadioGroup
              name="reason"
              value={reason}
              onChange={(_event, value) => setReason(value as PaymentReportReason)}
              sx={{
                mt: 1,
                gap: 1,
                '& .MuiFormControlLabel-root': {
                  m: 0,
                  pr: 1.5,
                  border: '1px solid',
                  borderColor: 'divider',
                  borderRadius: 1.5,
                },
                '& .MuiFormControlLabel-root:has(.Mui-checked)': {
                  borderColor: 'primary.main',
                  bgcolor: 'primary.light',
                },
              }}
            >
              {PAYMENT_REPORT_REASONS.map((option) => (
                <FormControlLabel
                  key={option}
                  value={option}
                  control={<Radio />}
                  label={
                    <Choice title={PAYMENT_REPORT_STATEMENTS[option]}>{meanings[option]}</Choice>
                  }
                />
              ))}
            </RadioGroup>
          </FormControl>
          <TextField
            label="What happened? (optional)"
            multiline
            minRows={2}
            helperText="Do not write passwords or PINs here."
            slotProps={{ htmlInput: { maxLength: 1000 } }}
            value={note}
            disabled={report.isPending}
            onChange={(event) => setNote(event.target.value)}
          />
          {unlocked !== 0 && (
            <FormControlLabel
              sx={{ alignItems: 'flex-start' }}
              control={<Checkbox checked={lockAccounts} />}
              disabled={report.isPending}
              onChange={(_event, checked) => setLockChoice(checked)}
              label={
                <Choice title={unlocked === 1 ? 'Lock my account now' : 'Lock my accounts now'}>
                  No money can leave until the bank unlocks {unlocked === 1 ? 'it' : 'them'}. Money
                  can still come in.
                </Choice>
              }
            />
          )}
          {report.isError && (
            <Alert severity="error">
              {report.error instanceof ApiError
                ? report.error.message
                : 'Could not send the report. Try again.'}
            </Alert>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onBack} disabled={report.isPending}>
          Back
        </Button>
        <Button type="submit" variant="contained" disabled={!reason || report.isPending}>
          {report.isPending ? 'Sending…' : 'Send report'}
        </Button>
      </DialogActions>
    </Stack>
  );
}
