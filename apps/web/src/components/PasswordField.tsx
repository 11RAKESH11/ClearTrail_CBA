import { PASSWORD_MIN_LENGTH } from '@cleartrail/core';
import Button from '@mui/material/Button';
import InputAdornment from '@mui/material/InputAdornment';
import TextField from '@mui/material/TextField';
import { useState } from 'react';

interface Props {
  label: string;
  value: string;
  onChange(value: string): void;
  autoComplete: 'current-password' | 'new-password';
  error?: string;
  /** Shows the length guidance used for new passwords. */
  showGuidance?: boolean;
  autoFocus?: boolean;
}

export function PasswordField({
  label,
  value,
  onChange,
  autoComplete,
  error,
  showGuidance,
  autoFocus,
}: Props) {
  const [visible, setVisible] = useState(false);
  const length = [...value].length;
  const guidance = showGuidance
    ? `At least ${PASSWORD_MIN_LENGTH} characters (${length} so far). A phrase of several words works well.`
    : undefined;

  return (
    <TextField
      label={label}
      size="medium"
      type={visible ? 'text' : 'password'}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      autoComplete={autoComplete}
      autoFocus={autoFocus}
      required
      error={Boolean(error)}
      helperText={error ?? guidance}
      slotProps={{
        input: {
          endAdornment: (
            <InputAdornment position="end">
              <Button
                size="small"
                onClick={() => setVisible((v) => !v)}
                aria-label={visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
              >
                {visible ? 'Hide' : 'Show'}
              </Button>
            </InputAdornment>
          ),
        },
      }}
    />
  );
}
