import { formatPaise, RISK_LEVELS, RULE_CATALOGUE, type RiskLevel } from '@cleartrail/core';
import {
  Alert,
  Box,
  Button,
  Chip,
  Link as MuiLink,
  MenuItem,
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
  TextField,
  Typography,
} from '@mui/material';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { istDate } from '../api/alerts';
import { api, ApiError } from '../api/client';
import { useUser } from '../auth/AuthProvider';
import { AlertLevel } from '../components/AlertDetailPanel';
import { Facts, PageHeader, Reference } from '../components/Page';
import { digits } from '../theme';

const DAY_MS = 86_400_000;
const IST_OFFSET = 19_800_000;
const number = new Intl.NumberFormat('en-IN');
const percentage = new Intl.NumberFormat('en-IN', { style: 'percent', maximumFractionDigits: 1 });
const axisDate = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const ruleNames = new Map<string, string>(RULE_CATALOGUE.map(({ code, name }) => [code, name]));
const noData = 'Not available';
const cardPadding = { xs: 2, sm: 2.5 };

interface Period {
  from: string;
  to: string;
}

interface DailyMetric {
  day: string;
  transactions: number;
  valuePaise: number;
  alerts: number;
}

interface Overview {
  totalCustomers: number;
  transactions: number;
  transactionValuePaise: number;
  transactionsEvaluated: number;
  alertsCreated: number;
  alertRate: number | null;
  alertsClosed: number;
  falsePositives: number;
  falsePositiveShare: number | null;
  confirmed: number;
  inconclusive: number;
  suspiciousTransactions: number;
  warnedPayments: number;
  stoppedPayments: number;
  openAlerts: Record<RiskLevel, number>;
  alertAgeMedianSeconds: number | null;
  alertAgeP90Seconds: number | null;
  dispositionMedianSeconds: number | null;
  customerRatings: Record<'LOW' | 'MEDIUM' | 'HIGH', number>;
  alertsByLevel: Record<RiskLevel, number>;
  frozenAccounts: { debit: number; full: number };
  evaluationLagP95Seconds: number | null;
  pendingEvaluations: number;
  unassignedAlerts: number;
  workload: { id: string; fullName: string; openAlerts: number; openCases: number }[];
  daily: DailyMetric[];
}

type ActivityMetrics = Pick<
  Overview,
  | 'totalCustomers'
  | 'transactions'
  | 'transactionValuePaise'
  | 'transactionsEvaluated'
  | 'alertsCreated'
  | 'alertRate'
  | 'alertsClosed'
  | 'falsePositives'
  | 'falsePositiveShare'
  | 'confirmed'
  | 'inconclusive'
  | 'suspiciousTransactions'
  | 'warnedPayments'
  | 'stoppedPayments'
  | 'dispositionMedianSeconds'
  | 'alertsByLevel'
  | 'daily'
>;
type OperationsMetrics = Pick<
  Overview,
  | 'openAlerts'
  | 'alertAgeMedianSeconds'
  | 'alertAgeP90Seconds'
  | 'customerRatings'
  | 'frozenAccounts'
  | 'unassignedAlerts'
  | 'workload'
>;
type EvaluationMetrics = Pick<Overview, 'evaluationLagP95Seconds' | 'pendingEvaluations'>;

const detailLabels = {
  customers: 'Customers at period end',
  ratings: 'Current customer ratings',
  freezes: 'Restricted accounts',
  evaluations: 'Completed evaluations',
  suspicious: 'Simulated suspicious transactions',
  'evaluated-transactions': 'Evaluated transactions',
};
type DetailMetric = keyof typeof detailLabels;
function isDetailMetric(value: string | null): value is DetailMetric {
  return value !== null && Object.hasOwn(detailLabels, value);
}

interface RuleProductivity {
  code: string;
  version: number | null;
  alerts: number;
  dispositioned: number;
  suspiciousShare: number | null;
  falsePositiveShare: number | null;
}

interface Transaction {
  id: string;
  type: string;
  postedAt: string;
  amountPaise: number;
  source: { label: string };
  target: { label: string };
}

function ratio(value: number | null) {
  return value === null ? noData : percentage.format(value);
}

function duration(value: number | null) {
  if (value === null) return noData;
  if (value < 60) return `${Math.round(value)} s`;
  if (value < 3600) return `${Math.round(value / 60)} min`;
  if (value < 86400) return `${(value / 3600).toFixed(1)} h`;
  return `${(value / 86400).toFixed(1)} d`;
}

function transactionType(type: string) {
  return type.charAt(0) + type.slice(1).toLowerCase();
}

function dateAt(timestamp: number) {
  return new Date(timestamp + IST_OFFSET).toISOString().slice(0, 10);
}

function Metric({
  label,
  value,
  to,
  footnote,
}: {
  label: string;
  value: string;
  to?: string;
  footnote?: ReactNode;
}) {
  const valueStyle = {
    fontSize: value === noData ? '1.0625rem' : { xs: '1.5rem', sm: '1.75rem' },
    fontWeight: 600,
    letterSpacing: '-0.01em',
    lineHeight: 1.2,
    overflowWrap: 'anywhere',
  } as const;
  return (
    <Box sx={{ p: cardPadding, minWidth: 0, bgcolor: 'background.paper' }}>
      <Typography component="h3" variant="body2" color="text.secondary" sx={{ mb: 0.5 }}>
        {label}
      </Typography>
      {to ? (
        <MuiLink
          component={Link}
          to={to}
          aria-label={`${label}, ${value}`}
          sx={{ ...valueStyle, color: 'text.primary', '&:hover': { color: 'primary.main' } }}
        >
          {value}
        </MuiLink>
      ) : (
        <Typography component="p" sx={valueStyle}>
          {value}
        </Typography>
      )}
      {footnote && (
        <Typography color="text.secondary" variant="body2" sx={{ mt: 0.25 }}>
          {footnote}
        </Typography>
      )}
    </Box>
  );
}

function Trend({
  rows,
  field,
  label,
}: {
  rows: DailyMetric[];
  field: 'transactions' | 'alerts';
  label: string;
}) {
  const max = Math.max(1, ...rows.map((row) => row[field]));
  const firstDay = rows[0]?.day;
  const lastDay = rows.at(-1)?.day;
  return (
    <Stack spacing={1.25} sx={{ minWidth: 0 }}>
      <Typography component="h4" variant="body2" fontWeight={600}>
        {label}
      </Typography>
      <Box role="img" aria-label={`${label} by day, data table below`}>
        <Stack
          direction="row"
          alignItems="end"
          sx={{
            height: { xs: 90, md: 126 },
            gap: rows.length > 80 ? 0 : '2px',
            borderBottom: 1,
            borderColor: 'divider',
            backgroundImage: (theme) =>
              `repeating-linear-gradient(to top, transparent 0, transparent calc(25% - 1px), ${theme.palette.divider} 25%)`,
          }}
        >
          {rows.map((row) => (
            <Box
              key={row.day}
              title={`${row.day} · ${row[field]}`}
              sx={{
                flex: 1,
                minWidth: 0,
                height: row[field] === 0 ? 0 : `max(2px, ${(row[field] / max) * 100}%)`,
                bgcolor: field === 'transactions' ? 'primary.main' : '#e8702a',
                borderRadius: '3px 3px 0 0',
              }}
            />
          ))}
        </Stack>
      </Box>
      <Stack direction="row" justifyContent="space-between" color="text.secondary">
        <Typography variant="caption">{firstDay && axisDate.format(new Date(firstDay))}</Typography>
        {lastDay && lastDay !== firstDay && (
          <Typography variant="caption">{axisDate.format(new Date(lastDay))}</Typography>
        )}
      </Stack>
    </Stack>
  );
}

function DashboardSection<T>({
  title,
  report,
  children,
}: {
  title: string;
  report: UseQueryResult<T, Error>;
  children(data: T): ReactNode;
}) {
  return (
    <Stack component="section" spacing={2} sx={{ minWidth: 0 }}>
      <Typography variant="h2">{title}</Typography>
      {report.isPending && (
        <Box role="status" aria-label={`Loading ${title.toLowerCase()}`}>
          <Skeleton variant="rounded" height={88} />
        </Box>
      )}
      {report.isError && (
        <Alert
          severity="error"
          action={<Button onClick={() => void report.refetch()}>Retry</Button>}
        >
          {report.error instanceof ApiError
            ? report.error.message
            : 'Could not load these metrics.'}
        </Alert>
      )}
      {report.isSuccess && children(report.data)}
    </Stack>
  );
}

const levelColors: Record<RiskLevel, string> = {
  LOW: '#98a2b3',
  MEDIUM: '#e0a92e',
  HIGH: '#e8702a',
  CRITICAL: '#d92d20',
};

function LevelCounts({
  counts,
  destination,
  label,
}: {
  counts: Record<RiskLevel, number>;
  destination(level: RiskLevel): string;
  label(level: RiskLevel): string;
}) {
  const max = Math.max(1, ...Object.values(counts));
  return (
    <Stack spacing={1.15}>
      {RISK_LEVELS.map((level) => (
        <Box
          key={level}
          sx={{
            display: 'grid',
            gridTemplateColumns: '88px 1fr auto',
            gap: 1,
            alignItems: 'center',
          }}
        >
          <Box>
            <AlertLevel level={level} />
          </Box>
          <Box aria-hidden="true" sx={{ height: 5, borderRadius: 8, bgcolor: 'action.hover' }}>
            <Box
              sx={{
                height: '100%',
                width: `${(counts[level] / max) * 100}%`,
                bgcolor: levelColors[level],
                borderRadius: 'inherit',
              }}
            />
          </Box>
          <MuiLink
            component={Link}
            to={destination(level)}
            aria-label={`${number.format(counts[level])} · ${label(level)}`}
            sx={{
              minWidth: '2ch',
              textAlign: 'right',
              fontWeight: 600,
              ...digits,
            }}
          >
            {number.format(counts[level])}
          </MuiLink>
        </Box>
      ))}
    </Stack>
  );
}

function OverviewContent({
  activity,
  operations,
  evaluation,
  period,
  scope,
  userId,
}: {
  activity: UseQueryResult<ActivityMetrics, Error>;
  operations: UseQueryResult<OperationsMetrics, Error>;
  evaluation: UseQueryResult<EvaluationMetrics, Error>;
  period: Period;
  scope: 'all' | 'mine';
  userId: string;
}) {
  const query = (params: Record<string, string>) => {
    const assignee = scope === 'mine' ? { assignee: userId } : undefined;
    return `/alerts?${new URLSearchParams({ ...assignee, ...params })}`;
  };
  const periodAlerts = query({ ...period });
  const closedAlerts = query({ ...period, status: 'CLOSED', dateField: 'closed' });
  const currentAlerts = query({ open: 'true' });
  const transactions = `/dashboard?${new URLSearchParams({ ...period, scope, view: 'transactions' })}`;
  const details = (metric: DetailMetric, filters: Record<string, string> = {}) =>
    `/dashboard?${new URLSearchParams({ ...period, scope, view: 'details', metric, ...filters })}`;
  const maxWorkload = Math.max(
    1,
    ...(operations.data?.workload ?? []).map((item) => item.openAlerts + item.openCases),
  );
  return (
    <Stack spacing={{ xs: 3, sm: 3.5 }} sx={{ minWidth: 0 }}>
      <DashboardSection title="Period activity" report={activity}>
        {(data) => (
          <>
            <Paper
              sx={{
                display: 'grid',
                overflow: 'hidden',
                gap: '1px',
                // The gaps show this colour, drawing hairlines between the figures.
                bgcolor: 'divider',
                gridTemplateColumns: {
                  xs: 'repeat(2, minmax(0, 1fr))',
                  lg: 'repeat(4, minmax(0, 1fr))',
                },
              }}
            >
              <Metric
                label="Posted transactions"
                value={number.format(data.transactions)}
                to={transactions}
                footnote={formatPaise(data.transactionValuePaise)}
              />
              <Metric
                label="Alerts created"
                value={number.format(data.alertsCreated)}
                to={periodAlerts}
              />
              <Metric
                label="Customers at period end"
                value={number.format(data.totalCustomers)}
                to={details('customers')}
              />
              <Metric
                label="Simulated suspicious transactions"
                value={number.format(data.suspiciousTransactions)}
                to={details('suspicious')}
              />
              <Metric
                label="Alert rate"
                value={ratio(data.alertRate)}
                to={periodAlerts}
                footnote={
                  <MuiLink component={Link} to={details('evaluated-transactions')}>
                    {number.format(data.transactionsEvaluated)} evaluated transactions
                  </MuiLink>
                }
              />
              <Metric
                label="False-positive share"
                value={ratio(data.falsePositiveShare)}
                to={query({
                  ...period,
                  status: 'CLOSED',
                  dateField: 'closed',
                  disposition: 'FALSE_POSITIVE',
                })}
              />
              <Metric
                label="Median time to disposition"
                value={duration(data.dispositionMedianSeconds)}
                to={closedAlerts}
              />
              <Metric
                label="Alerts closed"
                value={number.format(data.alertsClosed)}
                to={closedAlerts}
              />
            </Paper>
            <Box
              sx={{
                display: 'grid',
                gap: { xs: 1.5, sm: 2 },
                alignItems: 'start',
                gridTemplateColumns: {
                  xs: 'minmax(0, 1fr)',
                  lg: 'minmax(0, 1.9fr) minmax(0, 1fr)',
                },
              }}
            >
              <Paper sx={{ p: cardPadding, minWidth: 0 }}>
                <Stack spacing={2}>
                  <Typography variant="h3">Daily trend (IST)</Typography>
                  <Box
                    sx={{
                      display: 'grid',
                      gridTemplateColumns: {
                        xs: 'minmax(0, 1fr)',
                        sm: 'repeat(2, minmax(0, 1fr))',
                      },
                      gap: 2.5,
                    }}
                  >
                    <Trend rows={data.daily} field="transactions" label="Posted transactions" />
                    <Trend rows={data.daily} field="alerts" label="Alerts created" />
                  </Box>
                  <Box component="details">
                    <Box
                      component="summary"
                      sx={{ color: 'primary.main', cursor: 'pointer', fontWeight: 600, py: 0.5 }}
                    >
                      Daily counts and values
                    </Box>
                    <TableContainer>
                      <Table size="small" aria-label="Daily transactions and alerts">
                        <TableHead>
                          <TableRow>
                            <TableCell>Day</TableCell>
                            <TableCell align="right">Transactions</TableCell>
                            <TableCell align="right">Posted value</TableCell>
                            <TableCell align="right">Alerts</TableCell>
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {data.daily.map((day) => (
                            <TableRow key={day.day}>
                              <TableCell component="th" scope="row">
                                {day.day}
                              </TableCell>
                              <TableCell align="right">{number.format(day.transactions)}</TableCell>
                              <TableCell align="right">{formatPaise(day.valuePaise)}</TableCell>
                              <TableCell align="right">{number.format(day.alerts)}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </TableContainer>
                  </Box>
                </Stack>
              </Paper>
              <Paper sx={{ p: cardPadding }}>
                <Stack spacing={2}>
                  <Typography variant="h3">Alerts and dispositions in period</Typography>
                  <LevelCounts
                    counts={data.alertsByLevel}
                    destination={(level) => query({ ...period, level })}
                    label={(level) => `${level} alerts in period`}
                  />
                  <Typography
                    color="text.secondary"
                    variant="body2"
                    sx={{ borderTop: 1, borderColor: 'divider', pt: 1.5 }}
                  >
                    {data.confirmed} confirmed · {data.falsePositives} false positives ·{' '}
                    {data.inconclusive} inconclusive
                  </Typography>
                </Stack>
              </Paper>
            </Box>
            <Paper sx={{ p: cardPadding }}>
              <Stack
                direction={{ xs: 'column', sm: 'row' }}
                gap={1}
                alignItems={{ sm: 'center' }}
                justifyContent="space-between"
              >
                <Box>
                  <Typography variant="h3">Payments stopped after a warning</Typography>
                  <Typography variant="body2" sx={{ mt: 0.25 }}>
                    Customers see a warning before a payment that is unusual for them.
                  </Typography>
                </Box>
                <Typography sx={{ fontSize: '1.3rem', fontWeight: 600 }}>
                  {data.warnedPayments
                    ? `${number.format(data.stoppedPayments)} of ${number.format(data.warnedPayments)}`
                    : 'No warnings'}
                </Typography>
              </Stack>
            </Paper>
          </>
        )}
      </DashboardSection>
      <DashboardSection title="Monitoring" report={evaluation}>
        {(data) => (
          <Paper sx={{ p: cardPadding }}>
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              gap={1.5}
              alignItems={{ sm: 'center' }}
              justifyContent="space-between"
            >
              <Stack gap={0.4}>
                <Typography variant="h3">Evaluation lag · p95</Typography>
                <MuiLink
                  component={Link}
                  to={details('evaluations')}
                  sx={{ alignSelf: 'start', fontSize: '1.3rem', fontWeight: 600 }}
                >
                  {duration(data.evaluationLagP95Seconds)}
                </MuiLink>
              </Stack>
              <Chip
                size="small"
                label={`${number.format(data.pendingEvaluations)} evaluations pending`}
                sx={{ alignSelf: { xs: 'start', sm: 'center' } }}
              />
            </Stack>
          </Paper>
        )}
      </DashboardSection>
      <DashboardSection title="Current workload and risk" report={operations}>
        {(data) => (
          <>
            <Box
              sx={{
                display: 'grid',
                gap: { xs: 1.5, sm: 2 },
                gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' },
              }}
            >
              <Paper sx={{ p: cardPadding }}>
                <Stack spacing={1.5}>
                  <Typography variant="h3">Open alerts by level</Typography>
                  <LevelCounts
                    counts={data.openAlerts}
                    destination={(level) => query({ open: 'true', level })}
                    label={(level) => `Open ${level} alerts`}
                  />
                  <Box sx={{ borderTop: 1, borderColor: 'divider', pt: 1 }}>
                    <Facts
                      items={[
                        [
                          'Median age',
                          <MuiLink key="median" component={Link} to={currentAlerts}>
                            {duration(data.alertAgeMedianSeconds)}
                          </MuiLink>,
                        ],
                        ['90th percentile age', duration(data.alertAgeP90Seconds)],
                      ]}
                    />
                  </Box>
                </Stack>
              </Paper>
              <Paper sx={{ p: cardPadding }}>
                <Stack spacing={1.5}>
                  <Typography variant="h3">Customer risk and restrictions</Typography>
                  {(['LOW', 'MEDIUM', 'HIGH'] as const).map((rating) => (
                    <Stack
                      key={rating}
                      direction="row"
                      justifyContent="space-between"
                      alignItems="center"
                    >
                      <AlertLevel level={rating} />
                      <MuiLink
                        component={Link}
                        to={details('ratings', { rating })}
                        aria-label={`${number.format(data.customerRatings[rating])} · ${rating} customer rating`}
                      >
                        {number.format(data.customerRatings[rating])}
                      </MuiLink>
                    </Stack>
                  ))}
                  <Box sx={{ borderTop: 1, borderColor: 'divider', pt: 1 }}>
                    <Facts
                      items={(['DEBIT', 'FULL'] as const).map(
                        (restriction) =>
                          [
                            restriction === 'DEBIT' ? 'Debit freezes' : 'Full freezes',
                            <MuiLink
                              key={restriction}
                              component={Link}
                              to={details('freezes', { restriction })}
                            >
                              {number.format(
                                restriction === 'DEBIT'
                                  ? data.frozenAccounts.debit
                                  : data.frozenAccounts.full,
                              )}
                            </MuiLink>,
                          ] as const,
                      )}
                    />
                  </Box>
                </Stack>
              </Paper>
            </Box>
            <Paper sx={{ p: cardPadding }}>
              <Stack spacing={1.5}>
                <Typography variant="h3">Investigator workload</Typography>
                {data.workload.length === 0 && (
                  <Typography>No investigator workload in this scope.</Typography>
                )}
                {data.unassignedAlerts > 0 && (
                  <MuiLink component={Link} to={query({ open: 'true', assignee: 'UNASSIGNED' })}>
                    {number.format(data.unassignedAlerts)} unassigned alerts
                  </MuiLink>
                )}
                {data.workload.map((item) => (
                  <Stack key={item.id} spacing={0.5}>
                    <Stack
                      direction="row"
                      spacing={1}
                      alignItems="baseline"
                      flexWrap="wrap"
                      useFlexGap
                    >
                      <Typography fontWeight={600}>{item.fullName}</Typography>
                      <MuiLink component={Link} to={query({ open: 'true', assignee: item.id })}>
                        {item.openAlerts} open alerts
                      </MuiLink>
                      <MuiLink component={Link} to={`/cases?ownerId=${item.id}&open=true`}>
                        {item.openCases} open cases
                      </MuiLink>
                    </Stack>
                    <Stack
                      direction="row"
                      aria-hidden="true"
                      sx={{
                        height: 6,
                        bgcolor: 'action.hover',
                        borderRadius: 8,
                        overflow: 'hidden',
                      }}
                    >
                      <Box
                        sx={{
                          bgcolor: 'primary.main',
                          width: `${(item.openAlerts / maxWorkload) * 100}%`,
                        }}
                      />
                      <Box
                        sx={{
                          bgcolor: 'secondary.main',
                          width: `${(item.openCases / maxWorkload) * 100}%`,
                        }}
                      />
                    </Stack>
                  </Stack>
                ))}
              </Stack>
            </Paper>
          </>
        )}
      </DashboardSection>
    </Stack>
  );
}

function RulesContent({ items }: { items: RuleProductivity[] }) {
  if (!items.length) return <Typography>No rule alerts or dispositions in this period.</Typography>;
  return (
    <Stack spacing={1.5}>
      <Typography variant="body2" color="text.secondary">
        Counts overlap because an alert can contain multiple rules or rule versions.
      </Typography>
      <TableContainer component={Paper}>
        <Table size="small" aria-label="Rule productivity">
          <TableHead>
            <TableRow>
              <TableCell>Rule</TableCell>
              <TableCell>Version</TableCell>
              <TableCell align="right">Alerts created</TableCell>
              <TableCell align="right">Closed</TableCell>
              <TableCell align="right">Simulated suspicious share</TableCell>
              <TableCell align="right">False-positive share</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {items.map((row) => (
              <TableRow
                key={`${row.code}-${row.version ?? 'all'}`}
                sx={row.version === null ? { bgcolor: 'action.hover' } : undefined}
              >
                <TableCell component="th" scope="row">
                  {ruleNames.get(row.code) ?? row.code}{' '}
                  <Typography component="span" variant="caption" color="text.secondary">
                    {row.code}
                  </Typography>
                </TableCell>
                <TableCell>{row.version ?? 'All versions'}</TableCell>
                <TableCell align="right">{number.format(row.alerts)}</TableCell>
                <TableCell align="right">{number.format(row.dispositioned)}</TableCell>
                <TableCell align="right">{ratio(row.suspiciousShare)}</TableCell>
                <TableCell align="right">{ratio(row.falsePositiveShare)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </Stack>
  );
}

function TransactionsInPeriod({
  period,
  mine,
  customerId,
}: {
  period: Period;
  mine: boolean;
  customerId: string | null;
}) {
  const user = useUser();
  const [page, setPage] = useState(0);
  const params = new URLSearchParams({ ...period, page: String(page + 1), pageSize: '25' });
  if (mine) params.set('scope', 'mine');
  if (customerId) params.set('customerId', customerId);
  const list = useQuery({
    queryKey: ['dashboard-transactions', user.id, params.toString()],
    queryFn: () => api<{ items: Transaction[]; total: number }>(`/transactions?${params}`),
  });
  return (
    <Stack spacing={1.5}>
      <Typography variant="h2">Posted transactions in period</Typography>
      {list.isPending && <Typography role="status">Loading transactions…</Typography>}
      {list.isError && (
        <Alert severity="error" action={<Button onClick={() => void list.refetch()}>Retry</Button>}>
          {list.error instanceof ApiError ? list.error.message : 'Could not load transactions.'}
        </Alert>
      )}
      {list.data?.total === 0 && <Typography>No transactions in this period.</Typography>}
      {list.data && list.data.total > 0 && (
        <Paper>
          <TableContainer>
            <Table size="small" aria-label="Posted transactions in period">
              <TableHead>
                <TableRow>
                  <TableCell>Posted (IST)</TableCell>
                  <TableCell>Type</TableCell>
                  <TableCell>Source</TableCell>
                  <TableCell>Recipient</TableCell>
                  <TableCell align="right">Amount</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {list.data.items.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell>{istDate.format(new Date(item.postedAt))}</TableCell>
                    <TableCell>{transactionType(item.type)}</TableCell>
                    <TableCell>{item.source.label}</TableCell>
                    <TableCell>{item.target.label}</TableCell>
                    <TableCell align="right">{formatPaise(item.amountPaise)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
          <TablePagination
            component="div"
            count={list.data.total}
            page={page}
            rowsPerPage={25}
            rowsPerPageOptions={[]}
            onPageChange={(_event, value) => setPage(value)}
          />
        </Paper>
      )}
    </Stack>
  );
}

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

interface DetailColumn {
  label: string;
  value(row: DetailRow): ReactNode;
}

const customerColumn: DetailColumn = {
  label: 'Customer',
  value: (row) => (
    <MuiLink component={Link} to={`/customers?customerId=${row.customerId ?? row.id}`}>
      {row.customerName}
    </MuiLink>
  ),
};
function dateColumn(label: string): DetailColumn {
  return {
    label,
    value: (row) => (row.recordedAt ? istDate.format(new Date(row.recordedAt)) : noData),
  };
}
const transactionColumns: DetailColumn[] = [
  { label: 'Transaction', value: (row) => <Reference id={row.id} /> },
  dateColumn('Posted (IST)'),
  { label: 'Type', value: (row) => transactionType(row.type ?? '') },
  { label: 'Amount', value: (row) => formatPaise(row.amountPaise ?? 0) },
];
const detailColumns: Record<DetailMetric, DetailColumn[]> = {
  customers: [customerColumn, dateColumn('Registered (IST)')],
  ratings: [
    customerColumn,
    {
      label: 'Rating',
      value: (row) => (row.rating ? <AlertLevel level={row.rating as RiskLevel} /> : noData),
    },
  ],
  freezes: [
    customerColumn,
    { label: 'Account', value: (row) => row.maskedAccount },
    {
      label: 'Restriction',
      value: (row) => (row.restriction === 'FULL' ? 'Full freeze' : 'Debit freeze'),
    },
  ],
  evaluations: [
    { label: 'Transaction', value: (row) => <Reference id={row.transactionId ?? noData} /> },
    { label: 'Customer', value: (row) => row.customerName },
    dateColumn('Completed (IST)'),
    { label: 'Lag', value: (row) => duration(row.seconds ?? null) },
  ],
  suspicious: transactionColumns,
  'evaluated-transactions': transactionColumns,
};

function MetricDetails({
  metric,
  period,
  scope,
  rating,
  restriction,
}: {
  metric: DetailMetric;
  period: Period;
  scope: 'all' | 'mine';
  rating: string | null;
  restriction: string | null;
}) {
  const { id } = useUser();
  const [page, setPage] = useState(0);
  const params = new URLSearchParams({ ...period, scope, metric, page: String(page + 1) });
  if (rating) params.set('rating', rating);
  if (restriction) params.set('restriction', restriction);
  const list = useQuery({
    queryKey: ['dashboard-details', id, params.toString()],
    queryFn: () => api<{ items: DetailRow[]; total: number }>(`/analytics/details?${params}`),
  });
  const title = detailLabels[metric];
  const columns = detailColumns[metric];
  return (
    <DashboardSection title={title} report={list}>
      {({ items, total }) =>
        total === 0 ? (
          <Typography>No records match this metric.</Typography>
        ) : (
          <Paper>
            <TableContainer>
              <Table size="small" aria-label={title}>
                <TableHead>
                  <TableRow>
                    {columns.map(({ label }) => (
                      <TableCell key={label}>{label}</TableCell>
                    ))}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {items.map((item) => (
                    <TableRow key={item.id}>
                      {columns.map(({ label, value }) => (
                        <TableCell key={label}>{value(item)}</TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
            <TablePagination
              component="div"
              count={total}
              page={Math.min(page, Math.ceil(total / 25) - 1)}
              rowsPerPage={25}
              rowsPerPageOptions={[]}
              onPageChange={(_event, next) => setPage(next)}
            />
          </Paper>
        )
      }
    </DashboardSection>
  );
}

function PeriodForm({
  period,
  scope,
  onSubmit,
}: {
  period: Period;
  scope?: 'all' | 'mine';
  onSubmit(period: Period, scope: 'all' | 'mine'): void;
}) {
  const [from, setFrom] = useState(period.from);
  const [to, setTo] = useState(period.to);
  const [audience, setAudience] = useState(scope ?? 'all');
  const days = (Date.parse(to) - Date.parse(from)) / DAY_MS + 1;
  const invalid = !Number.isFinite(days) || days < 1 || days > 366;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!invalid) onSubmit({ from, to }, audience);
  }
  return (
    <Box>
      <Stack component="form" spacing={2} onSubmit={submit}>
        <Box
          sx={{
            display: 'grid',
            gap: 1.5,
            gridTemplateColumns: {
              xs: 'minmax(0, 1fr)',
              sm: 'repeat(2, minmax(0, 1fr))',
              md: scope ? 'repeat(3, minmax(0, 200px)) auto' : 'repeat(2, minmax(0, 200px)) auto',
            },
            justifyContent: 'start',
          }}
        >
          <TextField
            label="From date (IST)"
            type="date"
            value={from}
            slotProps={{ inputLabel: { shrink: true } }}
            onChange={(event) => setFrom(event.target.value)}
          />
          <TextField
            label="To date (IST)"
            type="date"
            value={to}
            slotProps={{ inputLabel: { shrink: true } }}
            onChange={(event) => setTo(event.target.value)}
          />
          {scope && (
            <TextField
              label="Scope"
              select
              value={audience}
              onChange={(event) => setAudience(event.target.value as 'all' | 'mine')}
            >
              <MenuItem value="all">All activity</MenuItem>
              <MenuItem value="mine">My work</MenuItem>
            </TextField>
          )}
          <Button type="submit" variant="outlined" disabled={invalid}>
            Apply period
          </Button>
        </Box>
        {invalid && (
          <Typography color="error">Choose a period of 1 to 366 calendar days.</Typography>
        )}
      </Stack>
    </Box>
  );
}

export function DashboardPage() {
  const user = useUser();
  const [params, setParams] = useSearchParams();
  const now = Date.now();
  const period = {
    from: params.get('from') || dateAt(now - 29 * DAY_MS),
    to: params.get('to') || dateAt(now),
  };
  const scope = params.get('scope') === 'mine' ? 'mine' : 'all';
  const customerId = params.get('customerId');
  const metric = params.get('metric');
  const rating = params.get('rating');
  const restriction = params.get('restriction');
  const canViewOperations = user.role === 'INVESTIGATOR' || user.role === 'SUPERVISOR';
  const canViewRules = user.role === 'ADMIN' || user.role === 'SUPERVISOR';
  const view =
    !canViewOperations || (canViewRules && params.get('view') === 'rules')
      ? 'rules'
      : params.get('view') === 'transactions'
        ? 'transactions'
        : params.get('view') === 'details' && isDetailMetric(metric)
          ? 'details'
          : 'overview';
  const overviewParam = new URLSearchParams({ ...period, scope });
  const rulesParam = new URLSearchParams({ ...period });

  const activity = useQuery({
    queryKey: ['dashboard-overview', user.id, overviewParam.toString(), 'activity'],
    queryFn: () => api<ActivityMetrics>(`/analytics/overview?${overviewParam}&section=activity`),
    enabled: view === 'overview',
  });
  const operations = useQuery({
    queryKey: ['dashboard-overview', user.id, overviewParam.toString(), 'operations'],
    queryFn: () =>
      api<OperationsMetrics>(`/analytics/overview?${overviewParam}&section=operations`),
    enabled: view === 'overview',
  });
  const evaluation = useQuery({
    queryKey: ['dashboard-overview', user.id, overviewParam.toString(), 'evaluation'],
    queryFn: () =>
      api<EvaluationMetrics>(`/analytics/overview?${overviewParam}&section=evaluation`),
    enabled: view === 'overview',
  });
  const rules = useQuery({
    queryKey: ['dashboard-rules', user.id, rulesParam.toString()],
    queryFn: () => api<{ items: RuleProductivity[] }>(`/analytics/rules?${rulesParam}`),
    enabled: view === 'rules',
  });
  return (
    <Stack spacing={{ xs: 2.25, sm: 3 }} sx={{ minWidth: 0 }}>
      <PageHeader
        title={canViewOperations ? 'Dashboard' : 'Rule productivity'}
        description={
          view === 'rules'
            ? 'How often each rule raises alerts, and what happened to them.'
            : 'Transactions, alerts and team workload for a chosen period.'
        }
      >
        {canViewOperations && canViewRules && (
          <Box sx={{ display: 'flex', gap: 0.5, p: 0.5, borderRadius: '10px', bgcolor: '#eceef2' }}>
            {(
              [
                ['Overview', view !== 'rules', overviewParam],
                [
                  'Rule productivity',
                  view === 'rules',
                  new URLSearchParams({ ...period, scope, view: 'rules' }),
                ],
              ] as const
            ).map(([label, active, target]) => (
              <Button
                key={label}
                size="small"
                color="inherit"
                aria-pressed={active}
                onClick={() => setParams(target)}
                sx={{
                  px: 1.5,
                  ...(active
                    ? {
                        bgcolor: '#fff',
                        boxShadow: '0 1px 2px rgba(16,24,40,0.12)',
                        '&:hover': { bgcolor: '#fff' },
                      }
                    : { color: 'text.secondary' }),
                }}
              >
                {label}
              </Button>
            ))}
          </Box>
        )}
      </PageHeader>
      {(view === 'transactions' || view === 'details') && (
        <Button sx={{ alignSelf: 'start' }} onClick={() => setParams(overviewParam)}>
          Back to dashboard
        </Button>
      )}
      <PeriodForm
        key={`${period.from}-${period.to}-${scope}`}
        period={period}
        scope={view !== 'rules' && canViewOperations ? scope : undefined}
        onSubmit={(dates, audience) => {
          const next = new URLSearchParams({ ...dates, scope: audience, view });
          if (view === 'transactions' && customerId) next.set('customerId', customerId);
          if (view === 'details' && metric) {
            next.set('metric', metric);
            if (rating) next.set('rating', rating);
            if (restriction) next.set('restriction', restriction);
          }
          setParams(next);
        }}
      />
      {view === 'overview' && scope === 'mine' && (
        <Typography color="text.secondary">
          My work includes your assigned alerts, owned cases, and their customers.
        </Typography>
      )}
      {view === 'transactions' ? (
        <TransactionsInPeriod
          key={`${period.from}-${period.to}-${scope}-${customerId ?? ''}`}
          period={period}
          mine={scope === 'mine'}
          customerId={customerId}
        />
      ) : view === 'details' && isDetailMetric(metric) ? (
        <MetricDetails
          key={`${period.from}:${period.to}:${scope}:${metric}:${rating}:${restriction}`}
          metric={metric}
          period={period}
          scope={scope}
          rating={rating}
          restriction={restriction}
        />
      ) : view === 'rules' ? (
        <DashboardSection title="Alert outcomes by rule" report={rules}>
          {(data) => <RulesContent items={data.items} />}
        </DashboardSection>
      ) : (
        <OverviewContent
          activity={activity}
          operations={operations}
          evaluation={evaluation}
          period={period}
          scope={scope}
          userId={user.id}
        />
      )}
    </Stack>
  );
}
