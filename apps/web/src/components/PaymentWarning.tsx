import {
  formatPaise,
  PAYMENT_WARNING_ANSWERS,
  PAYMENT_WARNING_STATEMENTS,
  type PaymentWarningAnswer,
  type UnusualPayment,
} from '@cleartrail/core';
import {
  Alert,
  AlertTitle,
  Box,
  Button,
  FormControl,
  FormControlLabel,
  FormLabel,
  Paper,
  Radio,
  RadioGroup,
  Stack,
  Typography,
} from '@mui/material';
import { Link } from 'react-router';
import type { SeenWarning } from '../api/paymentWarnings';

const advice: Record<
  PaymentWarningAnswer,
  { severity: 'error' | 'warning' | 'info'; title: string; text: string }
> = {
  DANGER: {
    severity: 'error',
    title: 'This is almost certainly a scam',
    text: 'A bank or the police will never ask you to move money to keep it safe, or to pay a fine on the phone. End the call and do not pay.',
  },
  PROFIT: {
    severity: 'error',
    title: 'This is very likely a scam',
    text: 'Scammers promise easy money and ask you to pay something first. Do not pay, even if you have already sent them money.',
  },
  SELLER: {
    severity: 'warning',
    title: 'You may not get this money back',
    text: 'If nothing arrives, the bank may not be able to return the money. See what you are buying before you pay.',
  },
  NEW_NUMBER: {
    severity: 'warning',
    title: 'Call them before you pay',
    text: 'Use the number you already had, not the new one. Somebody else may be using their name.',
  },
  NONE: {
    severity: 'info',
    title: 'Pay only if you are sure who gets the money',
    text: 'If somebody told you what to answer here, or to keep this payment a secret, it is a scam.',
  },
};

/** Why the payment stands out, said to the customer. All of it is about their own payments. */
function reasonsFor(
  { reason, recentPaise, usualPaise, largestPaise }: UnusualPayment,
  amountPaise: number,
) {
  const recent = recentPaise > 0 ? formatPaise(recentPaise) : null;
  const reasons: string[] = [];
  if (reason === 'REPORTED_PAYEE') {
    reasons.push('You told the bank that a payment to this account was fraud.');
  } else if (usualPaise === null) {
    reasons.push(
      recent
        ? `You first paid this account in the last 7 days, and have sent it ${recent} so far.`
        : 'You have not paid this account before.',
    );
  } else {
    const usual = formatPaise(usualPaise);
    reasons.push(
      recent
        ? `You sent this account ${recent} in the last 7 days. Before that, the most was ${usual}.`
        : `The most you have sent to this account before is ${usual}.`,
    );
  }
  if (largestPaise !== null && amountPaise > largestPaise) {
    reasons.push(
      `The most you have sent to anybody in the last 90 days is ${formatPaise(largestPaise)}.`,
    );
  }
  return reasons;
}

/** Shown before a payment that is unusual for the customer. Whether to pay stays their choice. */
export function PaymentWarning({
  warning,
  amountPaise,
  wrongName,
  answer,
  disabled,
  onAnswer,
}: {
  warning: UnusualPayment;
  amountPaise: number;
  /** The name the payee was saved under, if the account is in a different one. */
  wrongName: string | null;
  answer: PaymentWarningAnswer | null;
  disabled: boolean;
  onAnswer(answer: PaymentWarningAnswer): void;
}) {
  const chosen = answer && advice[answer];
  return (
    <Stack spacing={2.5}>
      <Alert severity="warning">
        <AlertTitle>This payment is unusual for you</AlertTitle>
        <Box component="ul" sx={{ m: 0, pl: 2.25, '& li + li': { mt: 0.5 } }}>
          {wrongName && (
            <li>You saved this payee as {wrongName}, but the account is in a different name.</li>
          )}
          {reasonsFor(warning, amountPaise).map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </Box>
      </Alert>
      <FormControl component="fieldset" disabled={disabled}>
        <FormLabel
          component="legend"
          sx={{ fontWeight: 600, '&.Mui-focused': { color: 'text.primary' } }}
        >
          Is one of these true?
        </FormLabel>
        <RadioGroup
          name="payment-about"
          value={answer}
          onChange={(_event, value) => onAnswer(value as PaymentWarningAnswer)}
          sx={{
            mt: 1,
            gap: 1,
            '& .MuiFormControlLabel-root': {
              m: 0,
              pr: 1.5,
              py: { xs: 0.5, sm: 0 },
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
          {PAYMENT_WARNING_ANSWERS.map((option) => (
            <FormControlLabel
              key={option}
              value={option}
              control={<Radio />}
              label={<Typography variant="body2">{PAYMENT_WARNING_STATEMENTS[option]}</Typography>}
            />
          ))}
        </RadioGroup>
      </FormControl>
      {chosen && (
        <Alert severity={chosen.severity}>
          <AlertTitle>{chosen.title}</AlertTitle>
          {chosen.text}
        </Alert>
      )}
    </Stack>
  );
}

/** Shown after the customer decided not to pay. */
export function StoppedPayment({
  amountPaise,
  focusHeading,
  onAgain,
}: {
  amountPaise: number;
  focusHeading(heading: HTMLElement | null): void;
  onAgain(): void;
}) {
  return (
    <Paper sx={{ p: { xs: 2, sm: 3 } }}>
      <Stack spacing={2.5}>
        <Box>
          <Typography variant="h2" tabIndex={-1} ref={focusHeading}>
            Nothing was sent
          </Typography>
          <Typography sx={{ mt: 0.5 }}>
            {formatPaise(amountPaise)} is still in your account.
          </Typography>
        </Box>
        <Box>
          <Typography variant="h3">What to do now</Typography>
          <Box component="ul" sx={{ m: 0, mt: 0.75, pl: 2.5, '& li + li': { mt: 0.75 } }}>
            <li>Talk to somebody you trust about this payment.</li>
            <li>
              Do not answer the person who asked for the money. If you know them, call the number
              you already had.
            </li>
            <li>If you already sent money to a scammer, report that payment in your history.</li>
          </Box>
        </Box>
        <Stack direction="row" flexWrap="wrap" gap={1}>
          <Button component={Link} to="/history" variant="outlined">
            Open history
          </Button>
          <Button onClick={onAgain}>Make another transfer</Button>
        </Stack>
      </Stack>
    </Paper>
  );
}

/** For staff: what the payer was told before this payment, and what they answered. */
export function PayerWasWarned({
  warning: { reason, recentPaise, usualPaise, largestPaise, answer },
  amountPaise,
}: {
  warning: SeenWarning;
  amountPaise: number;
}) {
  const recent = recentPaise > 0 ? formatPaise(recentPaise) : null;
  const facts: string[] = [];
  if (reason === 'REPORTED_PAYEE') {
    facts.push('They had reported an earlier payment to this account as fraud.');
  } else if (usualPaise === null) {
    facts.push(
      recent
        ? `They had first paid this account within the 7 days before, ${recent} in all.`
        : 'They had never paid this account before.',
    );
  } else {
    facts.push(`The most they had sent to this account before was ${formatPaise(usualPaise)}.`);
    if (recent) facts.push(`In the 7 days before, it got ${recent}.`);
  }
  if (largestPaise !== null && amountPaise > largestPaise) {
    facts.push(
      `The most they had sent to anybody in the 90 days before was ${formatPaise(largestPaise)}.`,
    );
  }
  return (
    <Box sx={{ mt: 2, p: 2, bgcolor: '#f9fafb', borderRadius: 1 }}>
      <Typography variant="body2" component="h4" sx={{ m: 0, fontWeight: 600 }}>
        The payer was warned before this payment
      </Typography>
      <Typography variant="body2" sx={{ mt: 0.5 }}>
        {facts.join(' ')}
      </Typography>
      <Typography variant="body2" sx={{ mt: 0.5 }}>
        {answer === 'NONE'
          ? 'They paid anyway, and said it was none of the common scams we asked about.'
          : `They paid anyway, and told the bank: “${PAYMENT_WARNING_STATEMENTS[answer]}”`}
      </Typography>
    </Box>
  );
}
