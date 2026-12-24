import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { api, ApiError } from '../api/client';

/** Turns off two-step sign-in for somebody who lost the phone and the recovery codes. */
export function ResetTwoStepDialog({
  name,
  path,
  checkIdentity = false,
  onClose,
  onDone,
}: {
  name: string;
  path: string;
  /** For customers: the teller confirms that they looked at an identity document. */
  checkIdentity?: boolean;
  onClose(): void;
  onDone(): void;
}) {
  const [checked, setChecked] = useState(false);
  const reset = useMutation({
    mutationFn: () =>
      api(path, { method: 'POST', body: checkIdentity ? { identityChecked: true } : undefined }),
    onSuccess: onDone,
  });
  return (
    <Dialog
      open
      maxWidth="xs"
      onClose={() => !reset.isPending && onClose()}
      aria-describedby="reset-two-step"
    >
      <DialogTitle>Reset two-step sign-in for {name}?</DialogTitle>
      <DialogContent>
        <DialogContentText id="reset-two-step">
          Do this only if both the phone and the recovery codes are lost. {name} is signed out
          everywhere. The password alone is then enough, until two-step sign-in is set up again.
        </DialogContentText>
        {checkIdentity && (
          <FormControlLabel
            sx={{ mt: 1.5 }}
            control={
              <Checkbox checked={checked} onChange={(event) => setChecked(event.target.checked)} />
            }
            label="I have checked an identity document"
          />
        )}
        {reset.isError && (
          <Alert severity="error" sx={{ mt: 2 }}>
            {reset.error instanceof ApiError ? reset.error.message : 'The reset failed.'}
          </Alert>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={reset.isPending}>
          Cancel
        </Button>
        <Button
          variant="contained"
          color="error"
          disabled={reset.isPending || (checkIdentity && !checked)}
          onClick={() => reset.mutate()}
        >
          Reset
        </Button>
      </DialogActions>
    </Dialog>
  );
}
