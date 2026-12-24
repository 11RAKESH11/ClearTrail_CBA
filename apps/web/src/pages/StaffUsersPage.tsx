import { ROLE_LABELS, STAFF_ROLES, type StaffRole } from '@cleartrail/core';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Skeleton from '@mui/material/Skeleton';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TablePagination from '@mui/material/TablePagination';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { api, ApiError } from '../api/client';
import { useUser } from '../auth/AuthProvider';
import { PageHeader, StatusChip } from '../components/Page';
import { ResetTwoStepDialog } from '../components/ResetTwoStepDialog';

interface StaffUser {
  id: string;
  email: string;
  fullName: string;
  role: StaffRole;
  status: 'ACTIVE' | 'DISABLED';
  mustChangePassword: boolean;
  createdAt: string;
  version: number;
}

interface StaffList {
  items: (StaffUser & { twoStep: boolean })[];
  total: number;
  /** Two-step sign-in is compulsory for all staff. */
  staffTwoStep: boolean;
}

export function StaffUsersPage() {
  const me = useUser();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [role, setRole] = useState<StaffRole | ''>('');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(25);
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<{ user: StaffUser; initialPassword: string } | null>(null);
  const [toggling, setToggling] = useState<StaffUser | null>(null);
  const [resetting, setResetting] = useState<StaffUser | null>(null);

  const params = new URLSearchParams({ page: String(page + 1), pageSize: String(pageSize) });
  if (search.trim().length >= 2) params.set('q', search.trim());
  if (role) params.set('role', role);

  const list = useQuery({
    queryKey: ['staff-users', params.toString()],
    queryFn: () => api<StaffList>(`/admin/users?${params.toString()}`),
    placeholderData: keepPreviousData,
  });

  const toggle = useMutation({
    mutationFn: (user: StaffUser) =>
      api<{ user: StaffUser }>(`/admin/users/${user.id}`, {
        method: 'PATCH',
        body: { status: user.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE', version: user.version },
      }),
    onSuccess: () => {
      setToggling(null);
      void queryClient.invalidateQueries({ queryKey: ['staff-users'] });
    },
  });

  return (
    <Stack spacing={2.5}>
      <PageHeader title="Staff users" description="Who can sign in, and what they can do.">
        <Button variant="contained" onClick={() => setCreating(true)}>
          Add staff user
        </Button>
      </PageHeader>

      <Paper sx={{ minWidth: 0, overflow: 'hidden' }}>
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          gap={1.25}
          sx={{ p: 2, borderBottom: 1, borderColor: 'divider' }}
        >
          <TextField
            label="Search name or email"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
          />
          <TextField
            select
            label="Role"
            value={role}
            onChange={(e) => {
              setRole(e.target.value as StaffRole | '');
              setPage(0);
            }}
            sx={{ maxWidth: { sm: 200 } }}
          >
            <MenuItem value="">All roles</MenuItem>
            {STAFF_ROLES.map((r) => (
              <MenuItem key={r} value={r}>
                {ROLE_LABELS[r]}
              </MenuItem>
            ))}
          </TextField>
        </Stack>

        {list.isError && (
          <Alert
            severity="error"
            sx={{ m: 2 }}
            action={<Button onClick={() => void list.refetch()}>Retry</Button>}
          >
            {list.error instanceof ApiError
              ? list.error.message
              : 'The staff list could not be loaded.'}
          </Alert>
        )}

        <TableContainer>
          <Table size="small" aria-label="Staff users">
            <TableHead>
              <TableRow>
                <TableCell>Name</TableCell>
                <TableCell>Email</TableCell>
                <TableCell>Role</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>Two-step sign-in</TableCell>
                <TableCell align="right">Action</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {list.isPending &&
                Array.from({ length: 4 }, (_, i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={6}>
                      <Skeleton />
                    </TableCell>
                  </TableRow>
                ))}
              {list.data?.items.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={6}
                    sx={{ py: 4, textAlign: 'center', color: 'text.secondary' }}
                  >
                    No staff users match these filters.
                  </TableCell>
                </TableRow>
              )}
              {list.data?.items.map((u) => (
                <TableRow key={u.id} hover>
                  <TableCell sx={{ fontWeight: 600 }}>{u.fullName}</TableCell>
                  <TableCell>{u.email}</TableCell>
                  <TableCell>{ROLE_LABELS[u.role]}</TableCell>
                  <TableCell>
                    <Stack direction="row" spacing={1}>
                      <StatusChip
                        label={u.status === 'ACTIVE' ? 'Active' : 'Disabled'}
                        tone={u.status === 'ACTIVE' ? 'success' : 'neutral'}
                      />
                      {u.mustChangePassword && (
                        <StatusChip label="Password not yet set" tone="warning" />
                      )}
                    </Stack>
                  </TableCell>
                  <TableCell>
                    <Stack direction="row" spacing={0.5} alignItems="center">
                      <StatusChip
                        label={u.twoStep ? 'On' : 'Off'}
                        tone={u.twoStep ? 'success' : 'neutral'}
                      />
                      {u.twoStep && u.id !== me.id && (
                        <Button
                          size="small"
                          aria-label={`Reset two-step sign-in for ${u.fullName}`}
                          onClick={() => setResetting(u)}
                        >
                          Reset
                        </Button>
                      )}
                    </Stack>
                  </TableCell>
                  <TableCell align="right">
                    {u.id === me.id ? (
                      <Typography variant="caption" color="text.secondary">
                        You
                      </Typography>
                    ) : (
                      <Button size="small" onClick={() => setToggling(u)}>
                        {u.status === 'ACTIVE' ? 'Disable' : 'Enable'}
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
        <TablePagination
          component="div"
          count={list.data?.total ?? 0}
          page={page}
          onPageChange={(_, p) => setPage(p)}
          rowsPerPage={pageSize}
          onRowsPerPageChange={(e) => {
            setPageSize(Number(e.target.value));
            setPage(0);
          }}
          rowsPerPageOptions={[10, 25, 50, 100]}
        />
      </Paper>

      {list.data && <StaffTwoStepRule compulsory={list.data.staffTwoStep} />}

      {resetting && (
        <ResetTwoStepDialog
          name={resetting.fullName}
          path={`/admin/users/${resetting.id}/two-step/reset`}
          onClose={() => setResetting(null)}
          onDone={() => {
            setResetting(null);
            void queryClient.invalidateQueries({ queryKey: ['staff-users'] });
          }}
        />
      )}

      <CreateStaffDialog
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={(result) => {
          setCreating(false);
          setCreated(result);
          void queryClient.invalidateQueries({ queryKey: ['staff-users'] });
        }}
      />

      <Dialog open={Boolean(created)} onClose={() => setCreated(null)}>
        <DialogTitle>Staff user created</DialogTitle>
        <DialogContent>
          <DialogContentText sx={{ mb: 2 }}>
            Give this one-time password to {created?.user.fullName} securely. It is shown only now.
            They must choose their own password when they first sign in.
          </DialogContentText>
          <Box
            component="code"
            sx={{
              display: 'block',
              p: 1.5,
              bgcolor: 'grey.100',
              borderRadius: 1,
              fontSize: 16,
              wordBreak: 'break-all',
            }}
          >
            {created?.initialPassword}
          </Box>
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => void navigator.clipboard?.writeText(created?.initialPassword ?? '')}
          >
            Copy
          </Button>
          <Button variant="contained" onClick={() => setCreated(null)}>
            Done
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={Boolean(toggling)} onClose={() => !toggle.isPending && setToggling(null)}>
        <DialogTitle>
          {toggling?.status === 'ACTIVE' ? 'Disable' : 'Enable'} {toggling?.fullName}?
        </DialogTitle>
        <DialogContent>
          <DialogContentText>
            {toggling?.status === 'ACTIVE'
              ? 'They will be signed out everywhere immediately and will not be able to sign in.'
              : 'They will be able to sign in again with their existing password.'}
          </DialogContentText>
          {toggle.isError && (
            <Alert severity="error" sx={{ mt: 2 }}>
              {toggle.error instanceof ApiError ? toggle.error.message : 'The change failed.'}
            </Alert>
          )}
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => {
              toggle.reset();
              setToggling(null);
            }}
            disabled={toggle.isPending}
          >
            Cancel
          </Button>
          <Button
            variant="contained"
            color={toggling?.status === 'ACTIVE' ? 'error' : 'primary'}
            disabled={toggle.isPending}
            onClick={() => toggling && toggle.mutate(toggling)}
          >
            {toggling?.status === 'ACTIVE' ? 'Disable' : 'Enable'}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}

/** The administrator decides whether all staff have to use two-step sign-in. */
function StaffTwoStepRule({ compulsory }: { compulsory: boolean }) {
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const change = useMutation({
    mutationFn: () =>
      api('/admin/sign-in-policy', { method: 'PATCH', body: { staffTwoStep: !compulsory } }),
    onSuccess: () => {
      setAsking(false);
      void queryClient.invalidateQueries({ queryKey: ['staff-users'] });
    },
  });
  const action = compulsory ? 'Make it optional' : 'Make it compulsory';

  return (
    <Paper sx={{ p: 2.5 }}>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        justifyContent="space-between"
        alignItems={{ sm: 'center' }}
        gap={2}
      >
        <Box>
          <Typography variant="h2">
            Two-step sign-in is {compulsory ? 'compulsory' : 'optional'} for staff
          </Typography>
          <Typography variant="body2" sx={{ mt: 0.5 }}>
            {compulsory
              ? 'Staff who have not set it up must do this before they can work.'
              : 'Everybody can turn it on in the menu under their name.'}
          </Typography>
        </Box>
        <Button variant="outlined" sx={{ flexShrink: 0 }} onClick={() => setAsking(true)}>
          {action}
        </Button>
      </Stack>
      <Dialog open={asking} maxWidth="xs" onClose={() => !change.isPending && setAsking(false)}>
        <DialogTitle>
          Make two-step sign-in {compulsory ? 'optional' : 'compulsory'} for staff?
        </DialogTitle>
        <DialogContent>
          <DialogContentText>
            {compulsory
              ? 'Staff who use it keep it, but they can turn it off.'
              : 'Staff without it must set it up now, also if they are signed in. Until then they cannot open any other page.'}
          </DialogContentText>
          {change.isError && (
            <Alert severity="error" sx={{ mt: 2 }}>
              {change.error instanceof ApiError ? change.error.message : 'The change failed.'}
            </Alert>
          )}
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => {
              change.reset();
              setAsking(false);
            }}
            disabled={change.isPending}
          >
            Cancel
          </Button>
          <Button variant="contained" disabled={change.isPending} onClick={() => change.mutate()}>
            {action}
          </Button>
        </DialogActions>
      </Dialog>
    </Paper>
  );
}

function CreateStaffDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose(): void;
  onCreated(result: { user: StaffUser; initialPassword: string }): void;
}) {
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<StaffRole>('INVESTIGATOR');
  const create = useMutation({
    mutationFn: () =>
      api<{ user: StaffUser; initialPassword: string }>('/admin/users', {
        method: 'POST',
        body: { email: email.trim(), fullName: fullName.trim(), role },
      }),
    onSuccess: (result) => {
      setEmail('');
      setFullName('');
      setRole('INVESTIGATOR');
      onCreated(result);
    },
  });
  const error = create.error instanceof ApiError ? create.error : null;

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    create.mutate();
  }

  return (
    <Dialog open={open} onClose={() => !create.isPending && onClose()} fullWidth maxWidth="xs">
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogTitle>Add staff user</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {error && error.details.length === 0 && <Alert severity="error">{error.message}</Alert>}
            <TextField
              label="Full name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              required
              autoFocus
              error={Boolean(error?.fieldMessage('fullName'))}
              helperText={error?.fieldMessage('fullName')}
            />
            <TextField
              label="Email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              error={Boolean(error?.fieldMessage('email'))}
              helperText={error?.fieldMessage('email')}
            />
            <TextField
              select
              label="Role"
              value={role}
              onChange={(e) => setRole(e.target.value as StaffRole)}
            >
              {STAFF_ROLES.map((r) => (
                <MenuItem key={r} value={r}>
                  {ROLE_LABELS[r]}
                </MenuItem>
              ))}
            </TextField>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => {
              create.reset();
              onClose();
            }}
            disabled={create.isPending}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant="contained"
            disabled={create.isPending || !email || !fullName}
          >
            {create.isPending ? 'Creating…' : 'Create'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
