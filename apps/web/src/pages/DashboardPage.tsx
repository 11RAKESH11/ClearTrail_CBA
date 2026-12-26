import { formatPaise, type RiskLevel } from '@cleartrail/core';
import {
  Box,
  Button,
  Link as MuiLink,
  Paper,
  Skeleton,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  Typography,
} from '@mui/material';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { istDate, ruleName } from '../api/alerts';
import { api } from '../api/client';
import { daysIn, isPossible, type Period, type Scope } from '../api/overview';
import { useUser } from '../auth/AuthProvider';
import { AlertLevel } from '../components/AlertDetailPanel';
import { duration, lengthOfPeriod, NOT_AVAILABLE, number, percent } from '../components/figures';
import { EmptyState, Failed, PageHeader, Reference, Section, StatusTabs } from '../components/Page';
import { Choices, lastDays, PeriodPicker } from '../components/PeriodPicker';
import { UiIcon } from '../components/UiIcon';
import { DashboardOverview } from './DashboardOverview';

const PAGE_SIZE = 25;
const dates = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

interface Column<T> {
  label: string;
  value(row: T): ReactNode;
  align?: 'right';
}

/** A list behind a figure, one page at a time. */
function Records<T extends { id: string }>({
  label,
  path,
  filters,
  columns,
}: {
  label: string;
  path: string;
  filters: Record<string, string>;
  columns: Column<T>[];
}) {
  const { id } = useUser();
  const [page, setPage] = useState(0);
  const params = new URLSearchParams({
    ...filters,
    page: String(page + 1),
    pageSize: String(PAGE_SIZE),
  });
  const list = useQuery({
    queryKey: ['dashboard-records', id, path, params.toString()],
    queryFn: () => api<{ items: T[]; total: number }>(`${path}?${params}`),
    // The same list keeps its rows until the next page is there.
    placeholderData: keepPreviousData,
  });
  if (list.isPending) {
    return (
      <Box role="status" aria-label={`Loading: ${label}`}>
        <Skeleton variant="rounded" height={320} />
      </Box>
    );
  }
  if (list.isError) {
    return <Failed retry={() => void list.refetch()}>{list.error.message}</Failed>;
  }
  const { items, total } = list.data;
  return (
    <Paper sx={{ overflow: 'hidden' }}>
      {total === 0 ? (
        <EmptyState>There is nothing in this list.</EmptyState>
      ) : (
        <>
          <TableContainer>
            <Table size="small" aria-label={label}>
              <TableHead>
                <TableRow>
                  {columns.map((column) => (
                    <TableCell key={column.label} align={column.align}>
                      {column.label}
                    </TableCell>
                  ))}
                </TableRow>
              </TableHead>
              <TableBody>
                {items.map((item) => (
                  <TableRow key={item.id}>
                    {columns.map((column) => (
                      <TableCell key={column.label} align={column.align}>
                        {column.value(item)}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
          <TablePagination
            component="div"
            count={total}
            page={Math.min(page, Math.ceil(total / PAGE_SIZE) - 1)}
            rowsPerPage={PAGE_SIZE}
            rowsPerPageOptions={[]}
            onPageChange={(_event, next) => setPage(next)}
          />
        </>
      )}
    </Paper>
  );
}

const transactionType = (type: string) => type.charAt(0) + type.slice(1).toLowerCase();

interface Transaction {
  id: string;
  type: string;
  postedAt: string;
  amountPaise: number;
  source: { label: string };
  target: { label: string };
}

const transactions: Column<Transaction>[] = [
  { label: 'Date', value: (row) => istDate.format(new Date(row.postedAt)) },
  { label: 'Type', value: (row) => transactionType(row.type) },
  { label: 'From', value: (row) => row.source.label },
  { label: 'To', value: (row) => row.target.label },
  { label: 'Amount', value: (row) => formatPaise(row.amountPaise), align: 'right' },
];

interface DetailRow {
  id: string;
  customerId?: string;
  customerName?: string;
  recordedAt?: string;
  rating?: string;
  maskedAccount?: string;
  restriction?: string;
  transactionId?: string;
  seconds?: number;
  type?: string;
  amountPaise?: number;
}

const customer: Column<DetailRow> = {
  label: 'Customer',
  value: (row) => (
    <MuiLink component={Link} to={`/customers?customerId=${row.customerId ?? row.id}`}>
      {row.customerName}
    </MuiLink>
  ),
};
const recordedAt = (label: string): Column<DetailRow> => ({
  label,
  value: (row) => (row.recordedAt ? istDate.format(new Date(row.recordedAt)) : NOT_AVAILABLE),
});
const countedTransactions: Column<DetailRow>[] = [
  { label: 'Transaction', value: (row) => <Reference id={row.id} /> },
  recordedAt('Date'),
  { label: 'Type', value: (row) => transactionType(row.type ?? '') },
  { label: 'Amount', value: (row) => formatPaise(row.amountPaise ?? 0), align: 'right' },
];

/** The lists behind the smaller figures. */
const details = {
  customers: { title: 'Customers', columns: [customer, recordedAt('Registered')] },
  ratings: {
    title: 'Customers by risk',
    columns: [
      customer,
      {
        label: 'Risk',
        value: (row) =>
          row.rating ? <AlertLevel level={row.rating as RiskLevel} /> : NOT_AVAILABLE,
      },
    ],
  },
  freezes: {
    title: 'Frozen accounts',
    columns: [
      customer,
      { label: 'Account', value: (row) => row.maskedAccount },
      {
        label: 'Restriction',
        value: (row) => (row.restriction === 'FULL' ? 'Full freeze' : 'Debit freeze'),
      },
    ],
  },
  evaluations: {
    title: 'Time to check a transaction',
    columns: [
      { label: 'Transaction', value: (row) => <Reference id={row.transactionId ?? '—'} /> },
      { label: 'Customer', value: (row) => row.customerName },
      recordedAt('Checked'),
      { label: 'Time', value: (row) => duration(row.seconds ?? null), align: 'right' },
    ],
  },
  suspicious: { title: 'Suspicious transactions (simulated)', columns: countedTransactions },
  'evaluated-transactions': { title: 'Checked transactions', columns: countedTransactions },
} satisfies Record<string, { title: string; columns: Column<DetailRow>[] }>;

const isDetail = (value: string | null): value is keyof typeof details =>
  value !== null && Object.hasOwn(details, value);

interface RuleProductivity {
  code: string;
  version: number | null;
  alerts: number;
  dispositioned: number;
  suspiciousShare: number | null;
  falsePositiveShare: number | null;
}

/** How often each rule raised alerts, and what became of them. */
function RuleOutcomes({ period }: { period: Period }) {
  const { id } = useUser();
  const params = new URLSearchParams({ ...period });
  const rules = useQuery({
    queryKey: ['dashboard-rules', id, params.toString()],
    queryFn: () => api<{ items: RuleProductivity[] }>(`/analytics/rules?${params}`),
  });
  return (
    <Section
      flush
      title="Alert outcomes by rule"
      description="An alert can have several rules, so it can count more than once."
    >
      {rules.isPending && (
        <Box role="status" aria-label="Loading the rules" sx={{ p: 2 }}>
          <Skeleton variant="rounded" height={280} />
        </Box>
      )}
      {rules.isError && (
        <Box sx={{ p: 2 }}>
          <Failed retry={() => void rules.refetch()}>{rules.error.message}</Failed>
        </Box>
      )}
      {rules.isSuccess && !rules.data.items.length && (
        <EmptyState>No rule raised or closed an alert in this period.</EmptyState>
      )}
      {rules.isSuccess && !!rules.data.items.length && (
        <TableContainer>
          <Table size="small" aria-label="Rule productivity">
            <TableHead>
              <TableRow>
                <TableCell>Rule</TableCell>
                <TableCell>Version</TableCell>
                <TableCell align="right">Alerts raised</TableCell>
                <TableCell align="right">Closed</TableCell>
                <TableCell align="right">Confirmed (simulated)</TableCell>
                <TableCell align="right">False positives</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rules.data.items.map((row) => (
                <TableRow
                  key={`${row.code}-${row.version ?? 'all'}`}
                  sx={row.version === null ? { bgcolor: '#faf9fe' } : undefined}
                >
                  <TableCell component="th" scope="row">
                    <Box component="span" sx={{ fontWeight: row.version === null ? 600 : 400 }}>
                      {ruleName(row.code)}
                    </Box>{' '}
                    <Typography component="span" variant="caption">
                      {row.code}
                    </Typography>
                  </TableCell>
                  <TableCell>{row.version ?? 'All versions'}</TableCell>
                  <TableCell align="right">{number.format(row.alerts)}</TableCell>
                  <TableCell align="right">{number.format(row.dispositioned)}</TableCell>
                  <TableCell align="right">{percent(row.suspiciousShare)}</TableCell>
                  <TableCell align="right">{percent(row.falsePositiveShare)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Section>
  );
}

export function DashboardPage() {
  const { role } = useUser();
  const [params, setParams] = useSearchParams();
  const asked = { from: params.get('from') ?? '', to: params.get('to') ?? '' };
  const period = isPossible(asked) ? asked : lastDays(30);
  // Only investigators are given alerts and cases, so only they can have work of their own.
  const canHaveWork = role === 'INVESTIGATOR';
  const scope: Scope = canHaveWork && params.get('scope') === 'mine' ? 'mine' : 'all';
  const metric = params.get('metric');
  const canViewOperations = role === 'INVESTIGATOR' || role === 'SUPERVISOR';
  const canViewRules = role === 'ADMIN' || role === 'SUPERVISOR';
  const wanted = params.get('view');
  const view =
    !canViewOperations || (canViewRules && wanted === 'rules')
      ? 'rules'
      : wanted === 'transactions' || (wanted === 'details' && isDetail(metric))
        ? wanted
        : 'overview';

  /** The same page with other dates, another view or another choice of work. */
  const change = (values: Record<string, string>) =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      for (const [key, value] of Object.entries({ ...period, ...values })) next.set(key, value);
      return next;
    });
  const overview = `/dashboard?${new URLSearchParams({ ...period, scope })}`;
  const inScope = { ...period, ...(scope === 'mine' && { scope }) };
  const span = dates.formatRange(new Date(period.from), new Date(period.to));
  // These two lists show the present state, whatever dates the figures are for.
  const rightNow = view === 'details' && (metric === 'ratings' || metric === 'freezes');

  return (
    <Stack spacing={2.5} sx={{ minWidth: 0 }}>
      {(view === 'transactions' || view === 'details') && (
        <Button
          component={Link}
          to={overview}
          startIcon={<UiIcon name="arrowLeft" />}
          sx={{ alignSelf: 'start' }}
        >
          Back to dashboard
        </Button>
      )}
      <PageHeader
        title={
          !canViewOperations
            ? 'Rule productivity'
            : view === 'transactions'
              ? 'Transactions'
              : view === 'details' && isDetail(metric)
                ? details[metric].title
                : 'Dashboard'
        }
        description={
          view === 'overview'
            ? `${span}, compared with the ${lengthOfPeriod(daysIn(period))} before`
            : rightNow
              ? 'Right now'
              : span
        }
      >
        {canHaveWork && (
          <Choices
            label="Whose work"
            value={scope}
            options={[
              ['all', 'All activity'],
              ['mine', 'My work'],
            ]}
            onChange={(next) => change({ scope: next })}
          />
        )}
        {!rightNow && <PeriodPicker period={period} onChange={(next) => change({ ...next })} />}
      </PageHeader>
      {canViewOperations && canViewRules && (view === 'overview' || view === 'rules') && (
        <StatusTabs
          inCard={false}
          label="What the dashboard shows"
          value={view}
          options={[
            ['overview', 'Overview'],
            ['rules', 'Rule productivity'],
          ]}
          onChange={(next) => change({ view: next })}
        />
      )}
      {view === 'overview' && scope === 'mine' && (
        <Typography variant="body2">
          Your work is the alerts assigned to you, your cases, and the customers in them.
        </Typography>
      )}
      {view === 'overview' && <DashboardOverview period={period} scope={scope} />}
      {view === 'rules' && <RuleOutcomes period={period} />}
      {view === 'transactions' && (
        <Records
          key={params.toString()}
          label="Transactions"
          path="/transactions"
          filters={{
            ...inScope,
            ...(params.has('customerId') && { customerId: params.get('customerId')! }),
          }}
          columns={transactions}
        />
      )}
      {view === 'details' && isDetail(metric) && (
        <Records
          key={params.toString()}
          label={details[metric].title}
          path="/analytics/details"
          filters={{
            ...inScope,
            metric,
            ...(params.has('rating') && { rating: params.get('rating')! }),
            ...(params.has('restriction') && { restriction: params.get('restriction')! }),
          }}
          columns={details[metric].columns}
        />
      )}
    </Stack>
  );
}
