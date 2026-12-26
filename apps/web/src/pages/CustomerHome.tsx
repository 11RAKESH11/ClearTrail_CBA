import { formatPaise, type TransactionType } from '@cleartrail/core';
import {
  Box,
  Button,
  List,
  ListItem,
  ListItemButton,
  Skeleton,
  Stack,
  Typography,
} from '@mui/material';
import { useQueries } from '@tanstack/react-query';
import { Link } from 'react-router';
import { accountStatus, accountTypeLabel, useAccounts, type Account } from '../api/accounts';
import { api } from '../api/client';
import { useMoneyFlow, type MoneyFlow, type SpendingPurpose } from '../api/moneyFlow';
import { useTwoStepStatus } from '../api/twoStep';
import { useUser } from '../auth/AuthProvider';
import { BalanceCard } from '../components/BalanceCard';
import { CashFlow, CashFlowLegend, MONEY_IN, MONEY_OUT } from '../components/CashFlow';
import { wholeRupees } from '../components/figures';
import { MoneyMovement } from '../components/MoneyMovement';
import {
  EmptyState,
  Failed,
  Section,
  StartHere,
  StartHereLoading,
  StatusChip,
} from '../components/Page';
import { digits } from '../theme';

const PERIOD_DAYS = 30;
const RECENT = 5;

const purposes: Record<SpendingPurpose, string> = {
  FAMILY: 'Family',
  BILLS: 'Bills',
  SAVINGS: 'Savings',
  OTHER: 'Other',
  CASH: 'Cash',
};

const wholeNumber = new Intl.NumberFormat('en-IN');

function Loading({ label, height }: { label: string; height: number }) {
  return (
    <Box role="status" aria-label={`Loading ${label}`}>
      <Skeleton variant="rounded" height={height} />
    </Box>
  );
}

function formatTotal(accounts: Account[]) {
  const total = accounts.reduce((sum, account) => sum + BigInt(account.balancePaise), 0n);
  const amount = total < 0n ? -total : total;
  const paise = String(amount % 100n).padStart(2, '0');
  return `${total < 0n ? '-' : ''}₹${wholeNumber.format(amount / 100n)}.${paise}`;
}

function MyAccounts({ accounts }: { accounts: Account[] }) {
  if (!accounts.length) return <EmptyState>You have no accounts yet.</EmptyState>;
  return (
    <Box
      sx={{
        display: 'grid',
        columnGap: 3,
        rowGap: 1,
        gridTemplateColumns: { sm: 'minmax(0, 1fr) minmax(0, 1fr)', md: 'minmax(0, 1fr)' },
      }}
    >
      <BalanceCard
        total={formatTotal(accounts)}
        note={`Across ${accounts.length} ${accounts.length === 1 ? 'account' : 'accounts'}`}
      />
      <List disablePadding aria-label="Accounts" sx={{ mx: -1 }}>
        {accounts.map((account) => {
          const status = accountStatus(account);
          return (
            <ListItem key={account.id} disablePadding>
              <ListItemButton
                component={Link}
                to={`/history?accountId=${account.id}`}
                aria-label={`History and statements for account ${account.number}`}
                sx={{ flexWrap: 'wrap', columnGap: 1, rowGap: 0.75, px: 1, py: 1 }}
              >
                <Box sx={{ minWidth: 0, flex: 1 }}>
                  <Typography fontWeight={500}>{accountTypeLabel(account.type)}</Typography>
                  <Typography variant="body2">Ending {account.number.slice(-4)}</Typography>
                </Box>
                <Typography sx={{ ...digits, fontWeight: 600 }}>
                  {formatPaise(account.balancePaise)}
                </Typography>
                {status !== 'Open' && (
                  <Box sx={{ flexBasis: '100%' }}>
                    <StatusChip label={status} tone={account.closedAt ? 'neutral' : 'warning'} />
                  </Box>
                )}
              </ListItemButton>
            </ListItem>
          );
        })}
      </List>
    </Box>
  );
}

/** The daily amounts, each added to the days before it. */
function runningTotal(days: number[]) {
  let total = 0;
  return days.map((amount) => {
    total += amount;
    return total;
  });
}

function FlowCard({ title, days, colour }: { title: string; days: number[]; colour: string }) {
  const now = runningTotal(days.slice(-PERIOD_DAYS));
  const before = runningTotal(days.slice(0, -PERIOD_DAYS));
  const total = now.at(-1) ?? 0;
  const change = total - (before.at(-1) ?? 0);
  const top = Math.max(total, before.at(-1) ?? 0, 1);
  const line = (totals: number[]) =>
    [0, ...totals].map((value, day) => `${day * 4},${50 - (value / top) * 46}`).join(' ');
  return (
    <Section title={title}>
      <Typography
        component="p"
        sx={{
          ...digits,
          fontSize: '1.625rem',
          fontWeight: 600,
          letterSpacing: '-0.03em',
          lineHeight: 1.2,
          overflowWrap: 'anywhere',
        }}
      >
        {formatPaise(total)}
      </Typography>
      <Stack direction="row" gap={2} alignItems="end" justifyContent="space-between" mt={1.25}>
        <Typography variant="body2">
          In the last 30 days.{' '}
          {change === 0 ? (
            'The same as in the 30 days before.'
          ) : (
            <>
              <Box component="span" sx={{ fontWeight: 600 }}>
                {wholeRupees(Math.abs(change))}
              </Box>{' '}
              {change < 0 ? 'less' : 'more'} than in the 30 days before.
            </>
          )}
        </Typography>
        <Box
          component="svg"
          role="img"
          viewBox="0 0 120 52"
          preserveAspectRatio="none"
          sx={{
            width: '42%',
            height: 58,
            flexShrink: 0,
            overflow: 'visible',
            fill: 'none',
            '& polyline': { vectorEffect: 'non-scaling-stroke' },
          }}
        >
          <title>Adds up the last 30 days. The dashed line shows the 30 days before.</title>
          <polyline
            points={line(before)}
            stroke="#b3bac8"
            strokeWidth="1.5"
            strokeDasharray="3 3"
          />
          <polygon points={`${line(now)} 120,52 0,52`} fill={colour} opacity="0.1" />
          <polyline points={line(now)} stroke={colour} strokeWidth="2" strokeLinejoin="round" />
        </Box>
      </Stack>
    </Section>
  );
}

function WhereItWent({ spending }: { spending: MoneyFlow['spending'] }) {
  const total = spending.reduce((sum, { amountPaise }) => sum + amountPaise, 0);
  if (!total) return <EmptyState>Nothing went out in the last 30 days.</EmptyState>;
  return (
    <>
      <Typography variant="body2" sx={{ mb: 2 }}>
        By purpose, in the last 30 days
      </Typography>
      <Stack component="ul" spacing={2.25} sx={{ listStyle: 'none', m: 0, p: 0 }}>
        {spending.map(({ purpose, amountPaise }) => (
          <li key={purpose}>
            <Stack direction="row" justifyContent="space-between" gap={2} sx={{ mb: 0.75 }}>
              <Typography fontWeight={500}>{purposes[purpose]}</Typography>
              <Typography sx={digits}>{wholeRupees(amountPaise)}</Typography>
            </Stack>
            <Box sx={{ height: 14, borderRadius: '7px', bgcolor: '#f3f4f7' }}>
              <Box
                sx={{
                  width: `${(amountPaise / total) * 100}%`,
                  minWidth: 14,
                  height: 1,
                  borderRadius: '7px',
                  bgcolor: MONEY_OUT,
                }}
              />
            </Box>
          </li>
        ))}
      </Stack>
    </>
  );
}

interface Party {
  label: string;
  accountNumber: string | null;
}

interface Entry {
  id: string;
  type: TransactionType;
  direction: 'DEBIT' | 'CREDIT';
  amountPaise: number;
  postedAt: string;
  purposeCode: string | null;
  source: Party;
  target: Party;
}

function entryTitle({ type, direction, purposeCode, source, target }: Entry) {
  if (type === 'DEPOSIT') return 'Cash deposit';
  if (type === 'WITHDRAWAL') return 'Cash withdrawal';
  if (type === 'REFUND') return 'Refund';
  if (purposeCode === 'PAYROLL') return 'Salary';
  if (direction === 'DEBIT') return target.label;
  // The bank does not tell who holds the account, so its number says where the money came from.
  return [source.label, source.accountNumber].filter(Boolean).join(' ');
}

function RecentActivity({ accounts }: { accounts: Account[] }) {
  const user = useUser();
  const results = useQueries({
    queries: accounts.map(({ id }) => ({
      queryKey: ['account-history', user.id, id, `page=1&pageSize=${RECENT}`],
      queryFn: () =>
        api<{ items: Entry[] }>(`/accounts/${id}/transactions?page=1&pageSize=${RECENT}`),
    })),
  });
  // Money moved between two own accounts is in the history of both, and shows here once.
  const activity = new Map<string, Entry & { accountId: string }>();
  for (const [index, { id: accountId }] of accounts.entries()) {
    for (const entry of results[index]?.data?.items ?? []) {
      if (!activity.has(entry.id)) activity.set(entry.id, { ...entry, accountId });
    }
  }
  const entries = [...activity.values()]
    .sort(
      (left, right) =>
        right.postedAt.localeCompare(left.postedAt) || left.id.localeCompare(right.id),
    )
    .slice(0, RECENT);
  const loading = results.some(({ isPending }) => isPending);
  const failed = results.filter(({ isError }) => isError);
  return (
    <>
      {loading && <Loading label="recent activity" height={300} />}
      {!!failed.length && (
        <Failed retry={() => failed.forEach((result) => void result.refetch())}>
          Could not load recent activity for every account.
        </Failed>
      )}
      {!entries.length && !failed.length && !loading && (
        <EmptyState>Make or receive your first transaction.</EmptyState>
      )}
      {!!entries.length && !loading && (
        <>
          <List disablePadding aria-label="Recent transactions" sx={{ mx: -1, my: -0.75 }}>
            {entries.map((entry, index) => (
              <ListItem key={entry.id} disablePadding divider={index < entries.length - 1}>
                <ListItemButton
                  component={Link}
                  to={`/history?accountId=${entry.accountId}&transactionId=${entry.id}`}
                  sx={{ gap: 1.5, px: 1, py: 1.4 }}
                >
                  <MoneyMovement
                    comesIn={entry.direction === 'CREDIT'}
                    title={entryTitle(entry)}
                    postedAt={entry.postedAt}
                    amountPaise={entry.amountPaise}
                  />
                </ListItemButton>
              </ListItem>
            ))}
          </List>
          <Button
            component={Link}
            to="/history"
            fullWidth
            sx={{ mt: 1.5, mb: -0.75, color: 'text.primary' }}
          >
            See all
          </Button>
        </>
      )}
    </>
  );
}

/** Offers two-step sign-in to a customer whose password alone opens the account. */
function ProtectAccount() {
  const twoStep = useTwoStepStatus();
  if (twoStep.isPending) return <StartHereLoading />;
  if (twoStep.isError || twoStep.data.since) return null;
  return (
    <StartHere icon="lock" title="Turn on two-step sign-in" to="/two-step" action="Turn it on">
      Then a stolen password is not enough: signing in also needs a code from your phone.
    </StartHere>
  );
}

/** The customer's money at a glance: what there is, what came in, and where it went. */
export function CustomerHome() {
  const accounts = useAccounts();
  const flow = useMoneyFlow();
  const list = accounts.data?.accounts;
  return (
    <Stack spacing={2}>
      <ProtectAccount />
      {flow.isError && (
        <Failed retry={() => void flow.refetch()}>
          Could not load your money in and out. {flow.error.message}
        </Failed>
      )}
      <Box
        sx={{
          display: 'grid',
          gap: 2,
          gridTemplateColumns: {
            xs: 'minmax(0, 1fr)',
            md: 'repeat(2, minmax(0, 1fr))',
            lg: 'minmax(0, 1.05fr) repeat(2, minmax(0, 1fr))',
          },
        }}
      >
        <Section
          title="My accounts"
          action={
            <Button
              component={Link}
              to="/accounts"
              aria-label="Manage accounts"
              sx={{ minHeight: 34, color: 'text.primary' }}
            >
              Manage
            </Button>
          }
        >
          {accounts.isPending && <Loading label="accounts" height={300} />}
          {accounts.isError && (
            <Failed retry={() => void accounts.refetch()}>{accounts.error.message}</Failed>
          )}
          {list && <MyAccounts accounts={list} />}
        </Section>
        {!flow.isError && (
          <Stack
            direction={{ xs: 'column', sm: 'row', md: 'column' }}
            spacing={2}
            sx={{ minWidth: 0, '& > *': { flex: 1 } }}
          >
            {flow.data ? (
              <>
                <FlowCard
                  title="Money in"
                  days={flow.data.days.map(({ inPaise }) => inPaise)}
                  colour={MONEY_IN}
                />
                <FlowCard
                  title="Money out"
                  days={flow.data.days.map(({ outPaise }) => outPaise)}
                  colour={MONEY_OUT}
                />
              </>
            ) : (
              ['Money in', 'Money out'].map((title) => (
                <Section key={title} title={title}>
                  <Loading label={title.toLowerCase()} height={104} />
                </Section>
              ))
            )}
          </Stack>
        )}
        {list && (
          <Box sx={{ display: 'grid', minWidth: 0, gridColumn: { md: '1 / -1', lg: 'auto' } }}>
            <Section title="Recent activity">
              <RecentActivity accounts={list} />
            </Section>
          </Box>
        )}
      </Box>
      {!flow.isError && (
        <Box
          sx={{
            display: 'grid',
            gap: 2,
            gridTemplateColumns: {
              xs: 'minmax(0, 1fr)',
              md: 'minmax(0, 1.7fr) minmax(0, 1fr)',
            },
          }}
        >
          <Section
            title={
              <Box component="span" sx={{ whiteSpace: 'nowrap' }}>
                Cash flow
              </Box>
            }
            action={<CashFlowLegend />}
          >
            {flow.data ? (
              <CashFlow months={flow.data.months} />
            ) : (
              <Loading label="cash flow" height={268} />
            )}
          </Section>
          <Section title="Where the money went">
            {flow.data ? (
              <WhereItWent spending={flow.data.spending} />
            ) : (
              <Loading label="where the money went" height={200} />
            )}
          </Section>
        </Box>
      )}
    </Stack>
  );
}
