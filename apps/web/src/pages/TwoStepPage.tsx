import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Skeleton from '@mui/material/Skeleton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { QRCodeSVG } from 'qrcode.react';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { api, ApiError, saveDownload } from '../api/client';
import { useAuth, useUser } from '../auth/AuthProvider';
import { CodeForm } from '../components/CodeForm';
import { FormLayout } from '../components/FormLayout';
import { Facts } from '../components/Page';
import { PasswordField } from '../components/PasswordField';

interface TwoStepStatus {
  since: string | null;
  recoveryCodesLeft: number;
  compulsory: boolean;
}

interface NewKey {
  key: string;
  uri: string;
}

const monospace = 'ui-monospace, Consolas, monospace';
const istDay = new Intl.DateTimeFormat('en-IN', { dateStyle: 'long', timeZone: 'Asia/Kolkata' });

/** Turns two-step sign-in on and off, and gives new recovery codes. */
export function TwoStepPage() {
  const user = useUser();
  const { reloadUser, signOut } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const queryKey = ['two-step', user.id];
  const status = useQuery({ queryKey, queryFn: () => api<TwoStepStatus>('/auth/two-step') });
  const [newKey, setNewKey] = useState<NewKey | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [asking, setAsking] = useState<'recovery-codes' | 'off' | null>(null);

  const leave = (notice?: string) =>
    navigate('/', { replace: true, state: notice ? { notice } : null });

  async function sendCode(path: string, code: string) {
    const answer = await api<{ recoveryCodes: string[] } | undefined>(`/auth/two-step/${path}`, {
      method: 'POST',
      body: { code },
    });
    // Not awaited: the recovery codes are shown only once, so nothing may hold them up.
    void queryClient.invalidateQueries({ queryKey });
    return answer;
  }

  if (recoveryCodes) {
    return (
      <FormLayout
        title="Save your recovery codes"
        subtitle="If you lose your phone, one of these codes lets you in. Each code works once."
      >
        <RecoveryCodes
          codes={recoveryCodes}
          onDone={() => {
            if (!newKey) return setRecoveryCodes(null);
            void leave('Two-step sign-in is on. Next time, have your phone with you.');
          }}
        />
      </FormLayout>
    );
  }

  if (newKey) {
    return (
      <FormLayout
        title="Connect your phone"
        subtitle="Scan this with the authenticator app on your phone. The app then shows a new code every 30 seconds."
      >
        <Stack spacing={2.5}>
          <Box
            sx={{
              display: 'flex',
              justifyContent: 'center',
              border: 1,
              borderColor: 'divider',
              borderRadius: '10px',
            }}
          >
            <QRCodeSVG
              value={newKey.uri}
              size={208}
              marginSize={4}
              title="QR code for the authenticator app"
            />
          </Box>
          <Box>
            <Typography variant="body2">Can’t scan it? Type this key into the app:</Typography>
            <Typography sx={{ fontFamily: monospace, mt: 0.25 }}>
              {newKey.key.match(/.{1,4}/g)?.join(' ')}
            </Typography>
          </Box>
          <CodeForm
            submitLabel="Turn on"
            recovery={false}
            onSubmit={async (code) => {
              const answer = await sendCode('confirm', code);
              setRecoveryCodes(answer!.recoveryCodes);
              await reloadUser();
            }}
          />
          <Button onClick={() => setNewKey(null)}>Back</Button>
        </Stack>
      </FormLayout>
    );
  }

  if (asking) {
    const off = asking === 'off';
    return (
      <FormLayout
        title={off ? 'Turn off two-step sign-in' : 'Get new recovery codes'}
        subtitle={
          off
            ? 'After this, your password alone is enough to sign in.'
            : 'You get ten new codes. The old ones stop working.'
        }
      >
        <Stack spacing={2}>
          <CodeForm
            submitLabel={off ? 'Turn off' : 'Get new codes'}
            danger={off}
            onSubmit={async (code) => {
              const answer = await sendCode(asking, code);
              if (!answer) return void leave('Two-step sign-in is off.');
              setAsking(null);
              setRecoveryCodes(answer.recoveryCodes);
            }}
          />
          <Button onClick={() => setAsking(null)}>Back</Button>
        </Stack>
      </FormLayout>
    );
  }

  return (
    <FormLayout
      title="Two-step sign-in"
      subtitle="You sign in with your password and a code from your phone. Somebody who only knows your password cannot get in."
    >
      <Stack spacing={2}>
        {status.isPending && <Skeleton variant="rounded" height={120} />}
        {status.isError && (
          <Alert
            severity="error"
            action={<Button onClick={() => void status.refetch()}>Retry</Button>}
          >
            {status.error instanceof ApiError ? status.error.message : 'This could not be loaded.'}
          </Alert>
        )}
        {status.data?.since && (
          <>
            <Facts
              items={[
                ['On since', istDay.format(new Date(status.data.since))],
                ['Recovery codes left', status.data.recoveryCodesLeft],
              ]}
            />
            {status.data.recoveryCodesLeft < 3 && (
              <Alert severity="warning">You have few recovery codes left. Get new ones now.</Alert>
            )}
            <Button variant="outlined" onClick={() => setAsking('recovery-codes')}>
              Get new recovery codes
            </Button>
            {status.data.compulsory ? (
              <Typography variant="body2">
                The bank asks all staff to use this, so you cannot turn it off.
              </Typography>
            ) : (
              <>
                <Button variant="outlined" onClick={() => setAsking('off')}>
                  Turn off
                </Button>
                <Typography variant="body2">
                  New phone? Turn it off, then turn it on again with the new phone.
                </Typography>
              </>
            )}
          </>
        )}
        {status.data && !status.data.since && (
          <SetUp forced={user.mustSetUpTwoStep} onKey={setNewKey} />
        )}
        {user.mustSetUpTwoStep ? (
          <Button
            onClick={() => void signOut().then(() => navigate('/sign-in', { replace: true }))}
          >
            Sign out
          </Button>
        ) : (
          <Button onClick={() => void leave()}>Back to ClearTrail</Button>
        )}
      </Stack>
    </FormLayout>
  );
}

/** Asks for the password first, so that nobody else can add their own phone. */
function SetUp({ forced, onKey }: { forced: boolean; onKey(key: NewKey): void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<ApiError | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const passwordError = error?.fieldMessage('password');

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      onKey(await api<NewKey>('/auth/two-step/setup', { method: 'POST', body: { password } }));
    } catch (err) {
      setError(
        err instanceof ApiError ? err : new ApiError(0, 'UNKNOWN', 'This could not be started.'),
      );
      setSubmitting(false);
    }
  }

  return (
    <Stack component="form" spacing={2} onSubmit={handleSubmit} noValidate>
      {forced && (
        <Alert severity="info">
          The bank asks all staff to use two-step sign-in. Set it up to continue.
        </Alert>
      )}
      {error && !passwordError && (
        <Alert severity="error" role="alert">
          {error.message}
        </Alert>
      )}
      <Typography>
        You need an authenticator app on your phone, for example Google Authenticator or Microsoft
        Authenticator. These apps are free and work without internet.
      </Typography>
      <PasswordField
        label="Current password"
        value={password}
        onChange={setPassword}
        autoComplete="current-password"
        error={passwordError}
      />
      <Button
        type="submit"
        variant="contained"
        size="large"
        disabled={submitting || !password}
        sx={{ minHeight: 46, '&.Mui-disabled': { bgcolor: '#e4e7ec', color: '#545f73' } }}
      >
        {submitting ? 'Checking…' : 'Set up'}
      </Button>
    </Stack>
  );
}

function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone(): void }) {
  const [copied, setCopied] = useState(false);
  return (
    <Stack spacing={2}>
      <Box
        component="ul"
        aria-label="Recovery codes"
        sx={{
          m: 0,
          p: 2,
          listStyle: 'none',
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' },
          rowGap: 1,
          columnGap: 2,
          border: 1,
          borderColor: 'divider',
          borderRadius: '10px',
          fontFamily: monospace,
          fontSize: '0.9375rem',
        }}
      >
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </Box>
      <Stack direction="row" spacing={1}>
        <Button
          variant="outlined"
          fullWidth
          onClick={() =>
            void navigator.clipboard?.writeText(codes.join('\n')).then(() => setCopied(true))
          }
        >
          {copied ? 'Copied' : 'Copy'}
        </Button>
        <Button
          variant="outlined"
          fullWidth
          onClick={() =>
            saveDownload(
              new Blob([
                `ClearTrail recovery codes, ${istDay.format(new Date())}\n`,
                'Each code works once.\n\n',
                `${codes.join('\n')}\n`,
              ]),
              'cleartrail-recovery-codes.txt',
            )
          }
        >
          Download
        </Button>
      </Stack>
      <Typography variant="body2">
        Keep them somewhere safe, but not on the same phone. They are shown only now.
      </Typography>
      <Button variant="contained" size="large" onClick={onDone} sx={{ minHeight: 46 }}>
        I have saved them
      </Button>
    </Stack>
  );
}
