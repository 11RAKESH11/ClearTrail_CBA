import { OCCUPATIONS, passwordProblem, rupeesToPaise } from '@cleartrail/core';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Divider from '@mui/material/Divider';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState, type FormEvent } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router';
import { api, ApiError } from '../api/client';
import { useRetryCountdown } from '../auth/useRetryCountdown';
import { FormLayout } from '../components/FormLayout';
import { PasswordField } from '../components/PasswordField';

type Field = 'fullName' | 'email' | 'phone' | 'occupationCode' | 'turnover' | 'password';

export function RegisterPage() {
  const navigate = useNavigate();
  const [form, setForm] = useState<Record<Field, string>>({
    fullName: '',
    email: '',
    phone: '',
    occupationCode: '',
    turnover: '',
    password: '',
  });
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const { seconds, wait } = useRetryCountdown();

  const set = (field: Field) => (value: string) => setForm((f) => ({ ...f, [field]: value }));

  function validate(): Partial<Record<Field, string>> {
    const problems: Partial<Record<Field, string>> = {};
    if (form.fullName.trim().length < 2) problems.fullName = 'Enter your full name.';
    if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) problems.email = 'Enter a valid email address.';
    if (!/^\d{10}$/.test(form.phone)) problems.phone = 'Enter a 10-digit phone number.';
    if (!form.occupationCode) problems.occupationCode = 'Choose an occupation.';
    try {
      rupeesToPaise(form.turnover);
    } catch {
      problems.turnover = 'Enter an amount in rupees, for example 75,000.';
    }
    const pw = passwordProblem(form.password);
    if (pw) problems.password = pw;
    return problems;
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (seconds || submitting) return;
    setFormError(null);
    const problems = validate();
    setErrors(problems);
    if (Object.keys(problems).length > 0) return;

    setSubmitting(true);
    try {
      const result = await api<{ message: string }>('/auth/register', {
        method: 'POST',
        retryOnExpiry: false,
        body: {
          fullName: form.fullName.trim(),
          email: form.email.trim(),
          phone: form.phone,
          occupationCode: form.occupationCode,
          declaredMonthlyTurnoverPaise: rupeesToPaise(form.turnover),
          password: form.password,
        },
      });
      navigate('/sign-in', {
        replace: true,
        state: { notice: result.message, side: 'customer' },
      });
    } catch (err) {
      if (err instanceof ApiError && err.retryAfterSeconds) wait(err.retryAfterSeconds);
      if (err instanceof ApiError && err.details.length > 0) {
        const map: Partial<Record<Field, string>> = {};
        for (const d of err.details) {
          const field = (
            d.field === 'declaredMonthlyTurnoverPaise' ? 'turnover' : d.field
          ) as Field;
          map[field] = d.message;
        }
        setErrors(map);
      } else {
        setFormError(
          err instanceof ApiError ? err.message : 'Registration failed. Please try again.',
        );
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <FormLayout
      title="Open an account"
      subtitle="It takes about a minute. After that you can sign in."
      back="/sign-in"
      side="customer"
      width={460}
    >
      <Stack component="form" spacing={2} onSubmit={handleSubmit} noValidate>
        {formError && (
          <Alert severity="error" role="alert">
            {formError}
          </Alert>
        )}
        {seconds > 0 && <Typography variant="body2">Try again in {seconds} seconds.</Typography>}
        <TextField
          label="Full name"
          size="medium"
          value={form.fullName}
          onChange={(e) => set('fullName')(e.target.value)}
          autoComplete="name"
          autoFocus
          required
          error={Boolean(errors.fullName)}
          helperText={errors.fullName}
        />
        <TextField
          label="Email"
          size="medium"
          type="email"
          value={form.email}
          onChange={(e) => set('email')(e.target.value)}
          autoComplete="email"
          required
          error={Boolean(errors.email)}
          helperText={errors.email}
        />
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField
            label="Phone number"
            size="medium"
            value={form.phone}
            onChange={(e) => set('phone')(e.target.value.replace(/\D/g, '').slice(0, 10))}
            autoComplete="tel-national"
            required
            error={Boolean(errors.phone)}
            helperText={errors.phone ?? '10 digits'}
            slotProps={{ htmlInput: { inputMode: 'numeric' } }}
          />
          <TextField
            select
            label="Occupation"
            size="medium"
            value={form.occupationCode}
            onChange={(e) => set('occupationCode')(e.target.value)}
            required
            error={Boolean(errors.occupationCode)}
            helperText={errors.occupationCode}
          >
            {OCCUPATIONS.map((o) => (
              <MenuItem key={o.code} value={o.code}>
                {o.label}
              </MenuItem>
            ))}
          </TextField>
        </Stack>
        <TextField
          label="Expected monthly income (₹)"
          size="medium"
          value={form.turnover}
          onChange={(e) => set('turnover')(e.target.value)}
          required
          error={Boolean(errors.turnover)}
          helperText={errors.turnover ?? 'Used to understand your normal account activity.'}
          slotProps={{ htmlInput: { inputMode: 'decimal' } }}
        />
        <PasswordField
          label="Password"
          value={form.password}
          onChange={set('password')}
          autoComplete="new-password"
          error={errors.password}
          showGuidance
        />
        <Button
          type="submit"
          variant="contained"
          size="large"
          disabled={submitting || seconds > 0}
          sx={{ minHeight: 46 }}
        >
          {submitting ? 'Submitting…' : 'Open account'}
        </Button>
        <Divider sx={{ pt: 0.5 }} />
        <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center', pt: 0.5 }}>
          Already registered?{' '}
          <Link component={RouterLink} to="/sign-in" sx={{ fontWeight: 600 }}>
            Sign in
          </Link>
        </Typography>
      </Stack>
    </FormLayout>
  );
}
