import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Divider from '@mui/material/Divider';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState, type FormEvent } from 'react';
import { Link as RouterLink, useLocation, useNavigate } from 'react-router';
import { ApiError, type SessionUser } from '../api/client';
import { useAuth } from '../auth/AuthProvider';
import { useRetryCountdown } from '../auth/useRetryCountdown';
import { CodeForm } from '../components/CodeForm';
import { FormLayout } from '../components/FormLayout';
import { PasswordField } from '../components/PasswordField';

export function SignInPage() {
  const { signIn, enterCode } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const notice = (location.state as { notice?: string } | null)?.notice;
  const from = (location.state as { from?: string } | null)?.from ?? '/';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  /** Set after the right password, when the code from the phone is still missing. */
  const [ticket, setTicket] = useState<string | null>(null);
  const { seconds, wait } = useRetryCountdown();

  const enter = (user: SessionUser) =>
    navigate(user.mustChangePassword ? '/change-password' : from, { replace: true });

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (seconds || submitting) return;
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
      setEmailError('Enter a valid email address.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const answer = await signIn(email.trim(), password);
      if (!('codeNeeded' in answer)) return void enter(answer);
      setTicket(answer.ticket);
      setPassword('');
    } catch (err) {
      if (err instanceof ApiError) {
        const fieldError = err.fieldMessage('email');
        if (fieldError) setEmailError(fieldError);
        setError(fieldError ? null : err.message);
        if (err.retryAfterSeconds) wait(err.retryAfterSeconds);
      } else {
        setError('Sign-in failed. Please try again.');
      }
      setPassword('');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCode(code: string) {
    try {
      void enter(await enterCode(ticket!, code));
    } catch (err) {
      if (!(err instanceof ApiError) || err.code !== 'SIGN_IN_AGAIN') throw err;
      setTicket(null);
      setError(err.message);
    }
  }

  if (ticket) {
    return (
      <FormLayout
        title="Enter your code"
        subtitle="Open the authenticator app on your phone and type the 6 digits for ClearTrail."
      >
        <Stack spacing={2}>
          <CodeForm submitLabel="Sign in" onSubmit={handleCode} />
          <Button onClick={() => setTicket(null)}>Back</Button>
          <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center' }}>
            Lost the phone and the recovery codes? Ask the bank.
          </Typography>
        </Stack>
      </FormLayout>
    );
  }

  return (
    <FormLayout title="Sign in" subtitle="Use your ClearTrail demo credentials.">
      <Stack component="form" spacing={2} onSubmit={handleSubmit} noValidate>
        {notice && <Alert severity="success">{notice}</Alert>}
        {error && (
          <Alert severity="error" role="alert">
            {error}
          </Alert>
        )}
        {seconds > 0 && <Typography variant="body2">Try again in {seconds} seconds.</Typography>}
        <TextField
          label="Email"
          size="medium"
          type="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setEmailError('');
          }}
          autoComplete="username"
          autoFocus
          required
          error={Boolean(emailError)}
          helperText={emailError || undefined}
        />
        <PasswordField
          label="Password"
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
        />
        <Button
          type="submit"
          variant="contained"
          size="large"
          disabled={submitting || seconds > 0 || !email || !password}
          sx={{ minHeight: 46, '&.Mui-disabled': { bgcolor: '#e4e7ec', color: '#545f73' } }}
        >
          {submitting ? 'Signing in…' : 'Sign in'}
        </Button>
        <Divider sx={{ pt: 0.5 }} />
        <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center', pt: 0.5 }}>
          New customer?{' '}
          <Link component={RouterLink} to="/register" sx={{ fontWeight: 600 }}>
            Open an account
          </Link>
        </Typography>
      </Stack>
    </FormLayout>
  );
}
