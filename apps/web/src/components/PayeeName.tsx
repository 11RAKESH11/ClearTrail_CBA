import { BANKS, INTERNAL_BANK_CODE, type BankCode, type NameCheck } from '@cleartrail/core';
import Alert from '@mui/material/Alert';
import AlertTitle from '@mui/material/AlertTitle';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import { StatusChip } from './Page';

export type NameWarning = Extract<NameCheck, 'CLOSE' | 'NO_MATCH'>;

export const isNameWarning = (result: NameCheck | null): result is NameWarning =>
  result === 'CLOSE' || result === 'NO_MATCH';

const noMatch = 'The name does not match this account';

/** Asks the customer to check a name before the payee is saved. Saving is still allowed. */
export function PayeeNameDialog({
  result,
  name,
  bankCode,
  accountNumber,
  saving,
  onEdit,
  onSave,
}: {
  result: NameWarning;
  name: string;
  bankCode: BankCode;
  accountNumber: string;
  saving: boolean;
  onEdit(): void;
  onSave(): void;
}) {
  const account = `${BANKS[bankCode]} account ending ${accountNumber.trim().slice(-4)}`;
  return (
    <Dialog
      open
      maxWidth="xs"
      onClose={() => !saving && onEdit()}
      aria-describedby="payee-name-advice"
    >
      <DialogTitle>
        {result === 'NO_MATCH' ? noMatch : 'The name is close, but not the same'}
      </DialogTitle>
      <DialogContent id="payee-name-advice">
        <DialogContentText sx={{ overflowWrap: 'anywhere' }}>
          You entered <strong>{name.trim()}</strong>
          {result === 'NO_MATCH'
            ? `, but the ${account} is in a different name.`
            : ` for the ${account}.`}
        </DialogContentText>
        <DialogContentText sx={{ mt: 1.5 }}>
          {result === 'NO_MATCH'
            ? 'This can be a mistake or a scam. Check the details with the person you want to pay. Call a number you already know, not one from a message.'
            : 'Check the spelling and use the full name. If you are not sure, ask the person you want to pay.'}
        </DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button disabled={saving} onClick={onSave}>
          {saving ? 'Saving…' : 'Save anyway'}
        </Button>
        <Button variant="contained" autoFocus disabled={saving} onClick={onEdit}>
          Edit details
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/** The message after saving. There is no result when the customer saved after a warning. */
export function savedNotice(result: NameCheck | null, bankCode: BankCode): string {
  if (result === 'MATCH') return 'Beneficiary saved. The name matches the account.';
  if (result !== 'NOT_CHECKED') return 'Beneficiary saved.';
  return bankCode === INTERNAL_BANK_CODE
    ? 'Beneficiary saved. The name could not be checked.'
    : `Beneficiary saved. Names cannot be checked at ${BANKS[bankCode]}.`;
}

/** Marks a saved payee whose name needs a look. */
export function PayeeNameLabel({ result }: { result: NameCheck | undefined }) {
  if (result !== 'CLOSE' && result !== 'NO_MATCH') return null;
  return (
    <Box sx={{ mt: 0.5 }}>
      {result === 'NO_MATCH' ? (
        <StatusChip label="Name does not match" tone="warning" />
      ) : (
        <StatusChip label="Name nearly matches" />
      )}
    </Box>
  );
}

/** The result in a few words, for the review before a payment. */
export function nameCheckText(result: NameCheck, bankCode: BankCode): string {
  if (result === 'MATCH') return 'Matches';
  if (result === 'CLOSE') return 'Nearly matches';
  if (result === 'NO_MATCH') return 'Does not match';
  return bankCode === INTERNAL_BANK_CODE
    ? 'Could not be checked'
    : `Not available at ${BANKS[bankCode]}`;
}

export function PaymentNameWarning({ name }: { name: string }) {
  return (
    <Alert severity="warning">
      <AlertTitle>{noMatch}</AlertTitle>
      You saved this payee as {name}, but the account is in a different name. This can be a mistake
      or a scam, and you may not get the money back. Check with the person before you pay.
    </Alert>
  );
}
