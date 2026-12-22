import { passwordProblem } from '@cleartrail/core';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { api, ApiError } from '../api/client';
import { useAuth, useUser } from '../auth/AuthProvider';
import { FormLayout } from '../components/FormLayout';
import { PasswordField } from '../components/PasswordField';

export function ChangePasswordPage() {
  const user = useUser();
  const { reloadUser, signOut } = useAuth();
  const navigate = useNavigate();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<{ current?: string; next?: string; confirm?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    const problems: typeof errors = {};
    const pw = passwordProblem(next);
    if (pw) problems.next = pw;
    else if (next === current) problems.next = 'Choose a password different from the current one.';
    if (confirm !== next) problems.confirm = 'The passwords do not match.';
    setErrors(problems);
    if (Object.keys(problems).length > 0) return;

    setSubmitting(true);
    try {
      await api('/auth/change-password', {
        method: 'POST',
        body: { currentPassword: current, newPassword: next },
      });
      await reloadUser();
      navigate('/', { replace: true, state: { notice: 'Your password has been changed.' } });
    } catch (err) {
      if (err instanceof ApiError && err.details.length > 0) {
        setErrors({
          current: err.fieldMessage('currentPassword'),
          next: err.fieldMessage('newPassword'),
        });
      } else {
        setFormError(err instanceof ApiError ? err.message : 'The password could not be changed.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <FormLayout
      title="Change password"
      subtitle="Changing your password signs you out on other devices."
    >
      <Stack component="form" spacing={2} onSubmit={handleSubmit} noValidate>
        {user.mustChangePassword && (
          <Alert severity="info">
            You were given a one-time password. Choose your own to continue.
          </Alert>
        )}
        {formError && (
          <Alert severity="error" role="alert">
            {formError}
          </Alert>
        )}
        <PasswordField
          label="Current password"
          value={current}
          onChange={setCurrent}
          autoComplete="current-password"
          error={errors.current}
          autoFocus
        />
        <PasswordField
          label="New password"
          value={next}
          onChange={setNext}
          autoComplete="new-password"
          error={errors.next}
          showGuidance
        />
        <PasswordField
          label="Confirm new password"
          value={confirm}
          onChange={setConfirm}
          autoComplete="new-password"
          error={errors.confirm}
        />
        <Button
          type="submit"
          variant="contained"
          size="large"
          disabled={submitting}
          sx={{ minHeight: 46 }}
        >
          {submitting ? 'Saving…' : 'Change password'}
        </Button>
        {user.mustChangePassword ? (
          <Button
            onClick={() => void signOut().then(() => navigate('/sign-in', { replace: true }))}
          >
            Sign out
          </Button>
        ) : (
          <Button onClick={() => navigate(-1)}>Cancel</Button>
        )}
      </Stack>
    </FormLayout>
  );
}
