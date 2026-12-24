import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useRef, useState, type FormEvent } from 'react';
import { ApiError } from '../api/client';
import { useRetryCountdown } from '../auth/useRetryCountdown';
import { digits } from '../theme';

/** Asks for the code from the phone, or for a recovery code instead. */
export function CodeForm({
  submitLabel,
  danger = false,
  recovery: recoveryAllowed = true,
  onSubmit,
}: {
  submitLabel: string;
  danger?: boolean;
  recovery?: boolean;
  /** Sends the code. A refusal is thrown and shown here. */
  onSubmit(code: string): Promise<void>;
}) {
  const [recovery, setRecovery] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const { seconds, wait } = useRetryCountdown();
  const input = useRef<HTMLInputElement>(null);

  function show(recoveryCode: boolean) {
    setRecovery(recoveryCode);
    setCode('');
    setError('');
    input.current?.focus();
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting || seconds) return;
    setSubmitting(true);
    setError('');
    try {
      await onSubmit(code);
    } catch (err) {
      const refused = err instanceof ApiError ? err : null;
      setError(
        refused?.fieldMessage('code') ?? refused?.message ?? 'This did not work. Please try again.',
      );
      if (refused?.retryAfterSeconds) wait(refused.retryAfterSeconds);
      setCode('');
      input.current?.focus();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Stack component="form" spacing={2} onSubmit={handleSubmit} noValidate>
      {error && (
        <Alert severity="error" role="alert">
          {error}
        </Alert>
      )}
      {seconds > 0 && <Typography variant="body2">Try again in {seconds} seconds.</Typography>}
      <TextField
        label={recovery ? 'Recovery code' : 'Code from your phone'}
        size="medium"
        value={code}
        onChange={(event) => setCode(event.target.value)}
        inputRef={input}
        autoComplete={recovery ? 'off' : 'one-time-code'}
        autoFocus
        required
        helperText={
          recovery ? 'One of the ten codes that you saved. Each code works once.' : undefined
        }
        slotProps={{
          htmlInput: recovery
            ? { maxLength: 20, spellCheck: false, autoCapitalize: 'characters' }
            : { maxLength: 7, inputMode: 'numeric' },
        }}
        sx={{ '& input': { ...digits, letterSpacing: '0.08em' } }}
      />
      <Button
        type="submit"
        variant="contained"
        size="large"
        color={danger ? 'error' : 'primary'}
        disabled={submitting || seconds > 0 || !code.trim()}
        sx={{ minHeight: 46, '&.Mui-disabled': { bgcolor: '#e4e7ec', color: '#545f73' } }}
      >
        {submitting ? 'Checking…' : submitLabel}
      </Button>
      {recoveryAllowed && (
        <Button onClick={() => show(!recovery)}>
          {recovery ? 'Use the code from my phone' : 'Use a recovery code'}
        </Button>
      )}
    </Stack>
  );
}
