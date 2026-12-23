import { formatPaise, type StaffRole, type TransactionType } from '@cleartrail/core';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import SvgIcon from '@mui/material/SvgIcon';
import Typography from '@mui/material/Typography';
import { useQueries } from '@tanstack/react-query';
import { Link as RouterLink, useLocation } from 'react-router';
import { accountStatus, accountTypeLabel, useAccounts, type Account } from '../api/accounts';
import { api, ApiError } from '../api/client';
import { useUser } from '../auth/AuthProvider';
import { StatusChip } from '../components/Page';
import { StaffHome } from './StaffHome';

const typeLabels: Record<TransactionType, string> = {
  TRANSFER: 'Transfer',
  PAYMENT: 'Payment',
  DEPOSIT: 'Cash deposit',
  WITHDRAWAL: 'Cash withdrawal',
  REFUND: 'Refund',
};

const roleSummaries: Record<StaffRole, string> = {
  TELLER: 'Serve customers at the counter.',
  INVESTIGATOR: 'Your alerts and cases at a glance.',
  SUPERVISOR: 'Decisions, alerts and cases that need attention.',
  ADMIN: 'Rules, staff access and system status.',
};

const activityTime = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Kolkata',
});
const wholeRupees = new Intl.NumberFormat('en-IN');

interface RecentTransaction {
  id: string;
  type: TransactionType;
  postedAt: string;
  amountPaise: number;
}

function formatAccountTotal(accounts: Account[]) {
  const total = accounts.reduce((sum, account) => sum + BigInt(account.balancePaise), 0n);
  const amount = total < 0n ? -total : total;
  const paise = String(amount % 100n).padStart(2, '0');
  return `${total < 0n ? '-' : ''}₹${wholeRupees.format(amount / 100n)}.${paise}`;
}

const icons = {
  account: 'M3 9h18L12 3 3 9Zm2 3v5m5-5v5m4-5v5m5-5v5M3 21h18',
  arrow: 'M5 12h14m-5-5 5 5-5 5',
  people:
    'M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2m16 0v-2a4 4 0 0 0-3-3.9M14 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm3-3.9a4 4 0 0 1 0 7.8',
  statement: 'M5 21V3h10l4 4v14H5Zm10-18v5h4M8 12h8m-8 4h8',
  transfer: 'M7 17 17 7M7 7h10v10',
  incoming: 'M17 7 7 17m10 0H7V7',
} as const;

function OverviewIcon({ name }: { name: keyof typeof icons }) {
  return (
    <SvgIcon fontSize="small">
      <path
        d={icons[name]}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.7}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </SvgIcon>
  );
}

function IconTile({ name }: { name: keyof typeof icons }) {
  return (
    <Box
      sx={{
        bgcolor: '#eef2ff',
        color: 'primary.main',
        width: 38,
        height: 38,
        flexShrink: 0,
        borderRadius: '10px',
        display: 'grid',
        placeItems: 'center',
      }}
    >
      <OverviewIcon name={name} />
    </Box>
  );
}

function CustomerOverview() {
  const accounts = useAccounts();
  const items = accounts.data?.accounts;
  return (
    <Stack spacing={{ xs: 3, md: 4 }}>
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1.7fr) minmax(0, 1fr)' },
          gap: 2,
        }}
      >
        <Paper
          sx={{
            display: 'flex',
            alignItems: 'center',
            position: 'relative',
            overflow: 'hidden',
            p: { xs: 2.5, sm: 3.5 },
            minHeight: 190,
            color: '#fff',
            bgcolor: 'primary.main',
            borderColor: 'transparent',
          }}
        >
          <Stack spacing={2} sx={{ position: 'relative', zIndex: 1, minWidth: 0 }}>
            <Box>
              <Typography component="h2" variant="body2" sx={{ fontWeight: 600, color: '#dfe5ff' }}>
                Total balance
              </Typography>
              <Typography
                component="p"
                sx={{
                  fontSize: { xs: '1.875rem', sm: '2.25rem' },
                  fontWeight: 600,
                  letterSpacing: '-0.045em',
                  lineHeight: 1.2,
                  mt: 0.5,
                  overflowWrap: 'anywhere',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {items ? formatAccountTotal(items) : '—'}
              </Typography>
              {!!items?.length && (
                <Typography variant="body2" sx={{ mt: 0.5, color: '#dfe5ff' }}>
                  Across {items.length} {items.length === 1 ? 'account' : 'accounts'}
                </Typography>
              )}
            </Box>
            <Button
              component={RouterLink}
              to="/transfer"
              variant="contained"
              endIcon={<OverviewIcon name="transfer" />}
              sx={{
                alignSelf: 'start',
                bgcolor: '#ffffff',
                color: '#000000',
                '&:hover': { bgcolor: '#e4e9ff' },
              }}
            >
              Make a transfer
            </Button>
          </Stack>
        </Paper>
        <Paper sx={{ minWidth: 0, p: { xs: 2, sm: 2.5 } }}>
          <Typography variant="h2" sx={{ mb: 1 }}>
            Quick links
          </Typography>
          <List disablePadding>
            <ListItem disablePadding divider>
              <ListItemButton
                component={RouterLink}
                to="/beneficiaries"
                sx={{ px: 0, gap: 1.5, py: 1.25 }}
              >
                <IconTile name="people" />
                <ListItemText primary="Saved payees" />
                <OverviewIcon name="arrow" />
              </ListItemButton>
            </ListItem>
            <ListItem disablePadding>
              <ListItemButton
                component={RouterLink}
                to="/history"
                sx={{ px: 0, gap: 1.5, py: 1.25 }}
              >
                <IconTile name="statement" />
                <ListItemText primary="History and statements" />
                <OverviewIcon name="arrow" />
              </ListItemButton>
            </ListItem>
          </List>
        </Paper>
      </Box>
      <Stack spacing={2}>
        <Stack direction="row" justifyContent="space-between" alignItems="center" gap={1}>
          <Typography variant="h2">Your accounts</Typography>
          <Button component={RouterLink} to="/accounts" endIcon={<OverviewIcon name="arrow" />}>
            Manage accounts
          </Button>
        </Stack>
        {accounts.isPending && <Typography role="status">Loading accounts…</Typography>}
        {accounts.isError && (
          <Alert
            severity="error"
            action={<Button onClick={() => void accounts.refetch()}>Retry</Button>}
          >
            {accounts.error instanceof ApiError
              ? accounts.error.message
              : 'Could not load your accounts.'}
          </Alert>
        )}
        {items?.length === 0 && (
          <Paper sx={{ p: 2.5 }}>
            <Typography color="text.secondary">You have no accounts yet.</Typography>
          </Paper>
        )}
        {!!items?.length && (
          <Box
            sx={{
              display: 'grid',
              gap: 2,
              gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' },
            }}
          >
            {items.map((account) => (
              <Paper key={account.id} sx={{ p: { xs: 2, sm: 2.5 }, minWidth: 0 }}>
                <Stack spacing={1.5} alignItems="start">
                  <Stack direction="row" alignItems="center" spacing={1.5}>
                    <IconTile name="account" />
                    <Box>
                      <Typography variant="h3">{accountTypeLabel(account.type)}</Typography>
                      <Typography variant="body2" color="text.secondary">
                        {account.number}
                      </Typography>
                    </Box>
                  </Stack>
                  <Box>
                    <Typography variant="body2" color="text.secondary">
                      Balance
                    </Typography>
                    <Typography
                      component="p"
                      variant="h2"
                      sx={{
                        mt: 0.25,
                        fontVariantNumeric: 'tabular-nums',
                        overflowWrap: 'anywhere',
                      }}
                    >
                      {formatPaise(account.balancePaise)}
                    </Typography>
                  </Box>
                  {accountStatus(account) !== 'Open' && (
                    <StatusChip
                      label={accountStatus(account)}
                      tone={account.closedAt ? 'neutral' : 'warning'}
                    />
                  )}
                  <Button
                    component={RouterLink}
                    to={`/history?accountId=${account.id}`}
                    aria-label={`History and statements for account ${account.number}`}
                    endIcon={<OverviewIcon name="arrow" />}
                    sx={{ px: 0 }}
                  >
                    History and statements
                  </Button>
                </Stack>
              </Paper>
            ))}
          </Box>
        )}
      </Stack>
      {items && <RecentActivity accounts={items} />}
    </Stack>
  );
}

function RecentActivity({ accounts }: { accounts: Account[] }) {
  const user = useUser();
  const results = useQueries({
    queries: accounts.map(({ id }) => ({
      queryKey: ['account-history', user.id, id, 'page=1&pageSize=5'],
      queryFn: () =>
        api<{ items: RecentTransaction[] }>(`/accounts/${id}/transactions?page=1&pageSize=5`),
    })),
  });
  const activity = new Map<string, RecentTransaction & { accountId: string }>();
  for (const [index, result] of results.entries()) {
    const account = accounts[index];
    if (!account) continue;
    for (const entry of result.data?.items ?? []) {
      if (!activity.has(entry.id)) activity.set(entry.id, { ...entry, accountId: account.id });
    }
  }
  const entries = [...activity.values()]
    .sort(
      (left, right) =>
        right.postedAt.localeCompare(left.postedAt) || left.id.localeCompare(right.id),
    )
    .slice(0, 5);
  const loading = results.some((result) => result.isPending);
  const failed = results.filter((result) => result.isError);
  return (
    <Stack spacing={2}>
      <Stack direction="row" justifyContent="space-between" alignItems="center" gap={1}>
        <Typography variant="h2">Recent activity</Typography>
        {!!entries.length && (
          <Button component={RouterLink} to="/history" endIcon={<OverviewIcon name="arrow" />}>
            View all
          </Button>
        )}
      </Stack>
      {loading && <Typography role="status">Loading recent activity…</Typography>}
      {!!failed.length && (
        <Alert
          severity="error"
          action={
            <Button onClick={() => failed.forEach((result) => void result.refetch())}>Retry</Button>
          }
        >
          Could not load recent activity for every account.
        </Alert>
      )}
      {!entries.length && !failed.length && !loading && (
        <Paper sx={{ p: 2.5 }}>
          <Typography color="text.secondary">Make or receive your first transaction.</Typography>
        </Paper>
      )}
      {!!entries.length && (
        <Paper>
          <List disablePadding aria-label="Recent transactions">
            {entries.map((entry, index) => (
              <ListItem key={entry.id} disablePadding divider={index < entries.length - 1}>
                <ListItemButton
                  component={RouterLink}
                  to={`/history?accountId=${entry.accountId}&transactionId=${entry.id}`}
                  sx={{ gap: { xs: 1.25, sm: 2 }, px: { xs: 1.5, sm: 2.5 }, py: 1 }}
                >
                  <IconTile name={entry.type === 'DEPOSIT' ? 'incoming' : 'transfer'} />
                  <ListItemText
                    primary={typeLabels[entry.type]}
                    secondary={`${activityTime.format(new Date(entry.postedAt))} IST`}
                  />
                  <Typography
                    sx={{
                      fontWeight: 600,
                      fontVariantNumeric: 'tabular-nums',
                      overflowWrap: 'anywhere',
                      textAlign: 'right',
                    }}
                  >
                    {formatPaise(entry.amountPaise)}
                  </Typography>
                </ListItemButton>
              </ListItem>
            ))}
          </List>
        </Paper>
      )}
    </Stack>
  );
}

export function HomePage() {
  const user = useUser();
  const location = useLocation();
  const notice = (location.state as { notice?: string } | null)?.notice;

  return (
    <Stack spacing={{ xs: 2.5, md: 3 }}>
      {notice && <Alert severity="success">{notice}</Alert>}
      <Stack spacing={0.75}>
        <Typography variant="h1">Welcome, {user.fullName.split(' ')[0]}</Typography>
        {user.role !== 'CUSTOMER' && (
          <Typography color="text.secondary">{roleSummaries[user.role]}</Typography>
        )}
      </Stack>
      {user.role === 'CUSTOMER' ? <CustomerOverview /> : <StaffHome role={user.role} />}
    </Stack>
  );
}
