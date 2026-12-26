import { PAYMENT_REPORTED, RISK_LEVELS, type RiskLevel } from '@cleartrail/core';
import { Box, Link as MuiLink, Paper, Skeleton, Stack, Typography } from '@mui/material';
import type { UseQueryResult } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { DISPOSITIONS, ruleName, type Disposition } from '../api/alerts';
import {
  addUp,
  daysIn,
  useOverview,
  type DayFigures,
  type Operations,
  type Period,
  type Scope,
} from '../api/overview';
import { useUser } from '../auth/AuthProvider';
import { BusyTimes, BusyTimesLegend } from '../components/BusyTimes';
import {
  counted,
  duration,
  lengthOfPeriod,
  NOT_AVAILABLE,
  number,
  percent,
  rupeesInWords,
} from '../components/figures';
import { MoneyByDay } from '../components/MoneyByDay';
import { EmptyState, Failed, Section } from '../components/Page';
import { UiIcon } from '../components/UiIcon';
import { digits } from '../theme';

/** Longer periods would have a bar too thin to point at for each day. */
const LONGEST_BY_DAY = 100;
const LEVEL_COLOURS: Record<RiskLevel, string> = {
  LOW: '#98a2b3',
  MEDIUM: '#e0a92e',
  HIGH: '#e8702a',
  CRITICAL: '#d92d20',
};
const RESULTS: [Disposition, 'confirmed' | 'falsePositives' | 'inconclusive', string][] = [
  ['CONFIRMED_SIMULATED', 'confirmed', '#6a39f5'],
  ['FALSE_POSITIVE', 'falsePositives', '#b8a1f2'],
  ['INCONCLUSIVE', 'inconclusive', '#d3c5f9'],
];
const longDate = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

const levelName = (level: RiskLevel) => level.charAt(0) + level.slice(1).toLowerCase();

type Report<T> = UseQueryResult<T, Error>;

/** What a card says instead of its figures, in the middle of it. */
function Instead({ children }: { children: string }) {
  return (
    <Box sx={{ display: 'grid', alignContent: 'center', height: '100%' }}>
      <EmptyState>{children}</EmptyState>
    </Box>
  );
}

/** Figures that failed to load stay away. The message with the button to try again is on top. */
function Loaded<T>({
  report,
  height,
  children,
}: {
  report: Report<T>;
  height: number;
  children(data: T): ReactNode;
}) {
  if (report.isPending) {
    return <Skeleton variant="rounded" height={height} sx={{ bgcolor: '#f1eff7' }} />;
  }
  if (report.isError) return <Instead>Not loaded</Instead>;
  return children(report.data);
}

/** One of the main figures. The whole field leads to what is behind it. */
function Tile<T>({
  label,
  colour,
  to,
  report,
  children,
}: {
  label: string;
  colour: string;
  to: string;
  report: Report<T>;
  children(data: T): ReactNode;
}) {
  return (
    <Box
      component={Link}
      to={to}
      sx={{
        display: 'flex',
        flexDirection: 'column',
        minWidth: 0,
        minHeight: { xs: 158, sm: 176 },
        p: { xs: 1.75, sm: 2 },
        borderRadius: '16px',
        color: 'text.primary',
        textDecoration: 'none',
        bgcolor: colour,
        '& svg': { display: { xs: 'none', sm: 'block' }, flexShrink: 0, fontSize: 18 },
        '@media (prefers-reduced-motion: no-preference)': {
          transition: 'box-shadow 160ms, transform 160ms',
          '& svg': { transition: 'transform 160ms' },
          '&:hover': { transform: 'translateY(-2px)' },
          '&:hover svg': { transform: 'translateX(3px)' },
        },
        '&:hover': { boxShadow: '0 10px 24px rgba(23,17,46,0.12)' },
      }}
    >
      <Stack direction="row" justifyContent="space-between" alignItems="center" gap={1}>
        <Typography component="h2" sx={{ fontWeight: 500 }}>
          {label}
        </Typography>
        <UiIcon name="arrowRight" aria-hidden />
      </Stack>
      {report.isPending && (
        <Box aria-hidden>
          <Skeleton width="60%" height={42} />
          <Skeleton width="80%" />
        </Box>
      )}
      {report.isError && <TileFigure>—</TileFigure>}
      {report.isSuccess && children(report.data)}
    </Box>
  );
}

function TileFigure({ children, beside }: { children: string; beside?: string }) {
  return (
    <Stack
      component="p"
      direction="row"
      flexWrap="wrap"
      alignItems="baseline"
      columnGap={1}
      sx={{ m: 0, minHeight: { xs: 32, sm: 41 } }}
    >
      <Box
        component="span"
        sx={{
          fontSize: children === NOT_AVAILABLE ? '1.25rem' : { xs: '1.5rem', sm: '1.875rem' },
          fontWeight: 600,
          lineHeight: 1.35,
          letterSpacing: '-0.02em',
        }}
      >
        {children}
      </Box>
      {beside && (
        <Typography component="span" variant="body2">
          {beside}
        </Typography>
      )}
    </Stack>
  );
}

/** Six small bars for the course of a figure. Each is the average of its days, the last in full. */
function Course({
  daily,
  figure,
  colour,
  last,
}: {
  daily: DayFigures[];
  figure: 'valuePaise' | 'alerts';
  colour: string;
  last: string;
}) {
  const bars = addUp(daily, Math.ceil(daily.length / 6)).map((bar) => bar[figure] / bar.days);
  const most = Math.max(...bars);
  if (bars.length < 2 || !most) return null;
  return (
    <Stack aria-hidden direction="row" alignItems="end" gap="4px" sx={{ height: 34, mt: 'auto' }}>
      {bars.map((value, index) => (
        <Box
          // The bars have no identity but their place.
          key={index}
          sx={{
            flex: 1,
            minHeight: '2px',
            borderRadius: '3px 3px 0 0',
            bgcolor: index === bars.length - 1 ? last : colour,
          }}
          style={{ height: `${(value / most) * 100}%` }}
        />
      ))}
    </Stack>
  );
}

interface Row {
  key: string;
  label: string;
  count: number;
  /** What is counted, for people who hear the list. */
  what: string;
  colour: string;
  to: string;
}

/** Straight bars with a name and a number. Each row leads to what it counts. */
function BarList({
  label,
  rows,
  names = '5.5rem',
}: {
  label: string;
  rows: Row[];
  names?: string;
}) {
  const most = Math.max(1, ...rows.map(({ count }) => count));
  return (
    <Box component="ul" aria-label={label} sx={{ listStyle: 'none', m: 0, p: 0 }}>
      {rows.map((row) => (
        <li key={row.key}>
          <Box
            component={Link}
            to={row.to}
            aria-label={`${row.label}: ${counted(row.count, row.what)}`}
            sx={{
              display: 'grid',
              gridTemplateColumns: `minmax(0, ${names}) minmax(0, 1fr) minmax(1.25rem, auto)`,
              alignItems: 'center',
              columnGap: 1.5,
              mx: -1,
              px: 1,
              py: 0.75,
              borderRadius: '8px',
              color: 'text.primary',
              fontSize: '0.875rem',
              textDecoration: 'none',
              '&:hover': { bgcolor: '#f6f3ff' },
            }}
          >
            <span>{row.label}</span>
            <Box
              sx={{ height: 9, minWidth: '2px', borderRadius: '2px 4px 4px 2px' }}
              style={{
                width: `${(row.count / most) * 100}%`,
                background: row.count ? row.colour : '#b9c0cc',
              }}
            />
            <Box component="span" sx={{ ...digits, fontWeight: 600, textAlign: 'right' }}>
              {number.format(row.count)}
            </Box>
          </Box>
        </li>
      ))}
    </Box>
  );
}

/** Who has how many open alerts and cases, and what nobody has yet. */
function Team({
  figures: { workload, unassignedAlerts },
  alertsOf,
}: {
  figures: Operations;
  alertsOf(assignee: string): string;
}) {
  const people = [...workload]
    .sort((a, b) => b.openAlerts - a.openAlerts || b.openCases - a.openCases)
    .map((person) => ({ ...person, colour: '#6a39f5' }));
  const nobody = {
    id: 'UNASSIGNED',
    fullName: 'Nobody yet',
    openAlerts: unassignedAlerts,
    openCases: null,
    colour: '#f0a13a',
  };
  const rows = unassignedAlerts ? [...people, nobody] : people;
  if (!rows.length) return <EmptyState>There are no investigators yet.</EmptyState>;
  const most = Math.max(1, ...rows.map(({ openAlerts }) => openAlerts));
  return (
    <Box
      component="ul"
      aria-label="Work of the team"
      sx={{ display: 'grid', gap: 1.75, listStyle: 'none', m: 0, p: 0 }}
    >
      {rows.map(({ id, fullName, openAlerts, openCases, colour }) => (
        <li key={id}>
          <Stack direction="row" flexWrap="wrap" justifyContent="space-between" columnGap={2}>
            <Typography variant="body2" fontWeight={600}>
              {fullName}
            </Typography>
            <Stack direction="row" gap={1.5} sx={{ fontSize: '0.875rem' }}>
              <MuiLink component={Link} to={alertsOf(id)}>
                {counted(openAlerts, 'alert')}
              </MuiLink>
              {openCases !== null && (
                <MuiLink component={Link} to={`/cases?ownerId=${id}&open=true`}>
                  {counted(openCases, 'case')}
                </MuiLink>
              )}
            </Stack>
          </Stack>
          <Box aria-hidden sx={{ mt: 0.75, height: 8, borderRadius: '4px', bgcolor: '#f3f4f7' }}>
            <Box
              sx={{ height: 1, borderRadius: '4px' }}
              style={{ width: `${(openAlerts / most) * 100}%`, background: colour }}
            />
          </Box>
        </li>
      ))}
    </Box>
  );
}

/** A smaller figure with a few words about it. */
function Figure<T>({
  label,
  report,
  value,
  to,
  children,
}: {
  label: string;
  report: Report<T>;
  value(data: T): string;
  to?: string;
  children(data: T): ReactNode;
}) {
  const look = { fontSize: '1.25rem', fontWeight: 600, lineHeight: 1.4, color: 'text.primary' };
  const shown = report.isSuccess ? value(report.data) : '—';
  return (
    <Box sx={{ p: { xs: 1.75, sm: 2.25 }, minWidth: 0, bgcolor: 'background.paper' }}>
      <Typography component="h3" variant="body2">
        {label}
      </Typography>
      {report.isPending ? (
        <Skeleton width="55%" height={28} />
      ) : to ? (
        <MuiLink component={Link} to={to} aria-label={`${label}: ${shown}`} sx={look}>
          {shown}
        </MuiLink>
      ) : (
        <Typography sx={look}>{shown}</Typography>
      )}
      <Typography component="div" variant="body2">
        {report.isSuccess && children(report.data)}
      </Typography>
    </Box>
  );
}

const cards = (gridTemplateColumns: Record<string, string>) => ({
  display: 'grid',
  gap: 2.5,
  gridTemplateColumns: { xs: 'minmax(0, 1fr)', ...gridTemplateColumns },
});

export function DashboardOverview({ period, scope }: { period: Period; scope: Scope }) {
  const { id } = useUser();
  const activity = useOverview('activity', period, scope);
  const operations = useOverview('operations', period, scope);
  const evaluation = useOverview('evaluation', period, scope);
  const reports = [activity, operations, evaluation];
  const failed = reports.filter(({ isError }) => isError);

  const days = daysIn(period);
  const before = `Previous ${lengthOfPeriod(days)}`;
  const byWeek = days > LONGEST_BY_DAY;
  const alerts = (filters: object) =>
    `/alerts?${new URLSearchParams({ ...(scope === 'mine' && { assignee: id }), ...filters })}`;
  const raised = (filters: object = {}) => alerts({ ...period, ...filters });
  const closed = (filters: object = {}) =>
    alerts({ ...period, status: 'CLOSED', dateField: 'closed', ...filters });
  const open = (filters: object = {}) => alerts({ open: 'true', ...filters });
  const list = (filters: object) =>
    `/dashboard?${new URLSearchParams({ ...period, scope, ...filters })}`;
  const transactionsOf = (dates: Period) => list({ view: 'transactions', ...dates });
  const records = (metric: string, filters: object = {}) =>
    list({ view: 'details', metric, ...filters });
  const levels = (counts: Record<RiskLevel, number>, what: string, to: typeof open): Row[] =>
    [...RISK_LEVELS].reverse().map((level) => ({
      key: level,
      label: levelName(level),
      count: counts[level],
      what,
      colour: LEVEL_COLOURS[level],
      to: to({ level }),
    }));

  return (
    <Stack spacing={2.5} sx={{ minWidth: 0 }}>
      {!!failed.length && (
        <Failed retry={() => failed.forEach((report) => void report.refetch())}>
          Some figures could not be loaded. {failed[0]?.error?.message}
        </Failed>
      )}
      <Box
        sx={{
          display: 'grid',
          gap: { xs: 1.5, sm: 2 },
          gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', lg: 'repeat(4, minmax(0, 1fr))' },
        }}
      >
        <Tile label="Money moved" colour="#e9e2fd" to={transactionsOf(period)} report={activity}>
          {({ transactionValuePaise, transactions, periodBefore, daily }) => (
            <>
              <TileFigure beside={counted(transactions, 'transaction')}>
                {rupeesInWords(transactionValuePaise)}
              </TileFigure>
              <Typography variant="body2" sx={{ mb: 1.5 }}>
                {before}: {rupeesInWords(periodBefore.transactionValuePaise)}
              </Typography>
              <Course daily={daily} figure="valuePaise" colour="#b8a1f2" last="#6a39f5" />
            </>
          )}
        </Tile>
        <Tile label="Alerts raised" colour="#fde4da" to={raised()} report={activity}>
          {({ alertsCreated, periodBefore, daily }) => (
            <>
              <TileFigure>{number.format(alertsCreated)}</TileFigure>
              <Typography variant="body2" sx={{ mb: 1.5 }}>
                {before}: {number.format(periodBefore.alertsCreated)}
              </Typography>
              <Course daily={daily} figure="alerts" colour="#f3b39c" last="#d4512b" />
            </>
          )}
        </Tile>
        <Tile label="Open alerts" colour="#fbf0cc" to={open()} report={operations}>
          {({ openAlerts, unassignedAlerts }) => {
            const total = Object.values(openAlerts).reduce((sum, count) => sum + count, 0);
            return (
              <>
                <TileFigure beside="right now">{number.format(total)}</TileFigure>
                <Typography variant="body2" sx={{ mb: 1.5 }}>
                  {unassignedAlerts
                    ? `${number.format(unassignedAlerts)} not assigned yet`
                    : total
                      ? `Assigned to ${scope === 'mine' ? 'you' : 'somebody'}`
                      : 'Nothing is waiting'}
                </Typography>
                <Stack aria-hidden direction="row" gap="3px" sx={{ mt: 'auto' }}>
                  {RISK_LEVELS.filter((level) => openAlerts[level]).map((level) => (
                    <Box
                      key={level}
                      sx={{ height: 10, borderRadius: '3px', bgcolor: LEVEL_COLOURS[level] }}
                      style={{ flex: openAlerts[level] }}
                    />
                  ))}
                </Stack>
              </>
            );
          }}
        </Tile>
        <Tile label="Time to a decision" colour="#d9f2ea" to={closed()} report={activity}>
          {({ dispositionMedianSeconds: now, periodBefore, alertsClosed }) => {
            const earlier = periodBefore.dispositionMedianSeconds;
            const longest = Math.max(now ?? 0, earlier ?? 0);
            return (
              <>
                <TileFigure
                  beside={
                    alertsClosed ? `median of ${counted(alertsClosed, 'alert')}` : 'no alert closed'
                  }
                >
                  {duration(now)}
                </TileFigure>
                <Typography variant="body2" sx={{ mb: 1.5 }}>
                  {before}: {earlier === null ? 'none closed' : duration(earlier)}
                </Typography>
                <Stack aria-hidden gap="4px" sx={{ mt: 'auto' }}>
                  {[
                    { seconds: earlier, colour: '#94d3c0' },
                    { seconds: now, colour: '#0f8a6b' },
                  ].map(
                    ({ seconds, colour }) =>
                      seconds !== null && (
                        <Box
                          key={colour}
                          sx={{ height: 9, minWidth: 3, borderRadius: '3px', bgcolor: colour }}
                          style={{ width: `${(seconds / longest) * 100}%` }}
                        />
                      ),
                  )}
                </Stack>
              </>
            );
          }}
        </Tile>
      </Box>

      <Box sx={cards({ lg: 'minmax(0, 1.9fr) minmax(0, 1fr)' })}>
        <Section title={`Money moved each ${byWeek ? 'week' : 'day'}`}>
          <Loaded report={activity} height={364}>
            {({ daily }) =>
              daily.some(({ transactions, alerts: count }) => transactions || count) ? (
                <MoneyByDay
                  daily={daily}
                  byWeek={byWeek}
                  transactionsOf={transactionsOf}
                  alertsOf={(dates) => alerts(dates)}
                />
              ) : (
                <Instead>No money moved in this period.</Instead>
              )
            }
          </Loaded>
        </Section>
        <Box
          // Next to the chart they are below each other, and below it next to each other.
          sx={cards({ xs: 'repeat(auto-fit, minmax(min(100%, 310px), 1fr))' })}
        >
          <Section title="Open alerts by level">
            <Loaded report={operations} height={134}>
              {({ openAlerts }) => (
                <BarList label="Open alerts by level" rows={levels(openAlerts, 'alert', open)} />
              )}
            </Loaded>
          </Section>
          <Section title="How alerts ended">
            <Loaded report={activity} height={101}>
              {(data) => (
                <BarList
                  label="How alerts ended"
                  names="9.75rem"
                  rows={RESULTS.map(([disposition, figure, colour]) => ({
                    key: disposition,
                    label: DISPOSITIONS[disposition],
                    count: data[figure],
                    what: 'alert',
                    colour,
                    to: closed({ disposition }),
                  }))}
                />
              )}
            </Loaded>
          </Section>
        </Box>
      </Box>

      <Box
        sx={cards({
          md: 'minmax(0, 1.2fr) minmax(0, 1fr)',
          lg: 'minmax(0, 1.45fr) minmax(0, 1fr)',
        })}
      >
        <Section title="When the money moves" action={<BusyTimesLegend />}>
          <Loaded report={activity} height={330}>
            {({ busyTimes }) =>
              busyTimes.length ? (
                <BusyTimes times={busyTimes} />
              ) : (
                <Instead>No money moved in this period.</Instead>
              )
            }
          </Loaded>
        </Section>
        <Section title="Why alerts were raised">
          <Loaded report={activity} height={330}>
            {({ alertReasons, alertsCreated }) =>
              alertReasons.length ? (
                <>
                  <Typography variant="body2" sx={{ mb: 1 }}>
                    {counted(alertsCreated, 'alert')}. One alert can have several reasons.
                  </Typography>
                  <BarList
                    label="Why alerts were raised"
                    names="11.5rem"
                    rows={alertReasons.map(({ code, alerts: count }) => ({
                      key: code,
                      label: code === 'REPORTED' ? PAYMENT_REPORTED : ruleName(code),
                      count,
                      what: 'alert',
                      colour: '#6a39f5',
                      to: raised({ rule: code }),
                    }))}
                  />
                </>
              ) : (
                <Instead>No alert was raised in this period.</Instead>
              )
            }
          </Loaded>
        </Section>
      </Box>

      <Box
        sx={{
          ...cards({
            sm: 'repeat(2, minmax(0, 1fr))',
            md: 'repeat(3, minmax(0, 1fr))',
            lg: 'minmax(0, 1.2fr) minmax(0, 1fr) minmax(0, 1fr)',
          }),
          '& > :first-of-type': { gridColumn: { sm: 'span 2', md: 'auto' } },
        }}
      >
        <Section title={scope === 'mine' ? 'My open work' : 'Work of the team'}>
          <Loaded report={operations} height={136}>
            {(data) => <Team figures={data} alertsOf={(assignee) => open({ assignee })} />}
          </Loaded>
        </Section>
        <Section title="Raised alerts by level">
          <Loaded report={activity} height={134}>
            {({ alertsByLevel }) => (
              <BarList
                label="Raised alerts by level"
                rows={levels(alertsByLevel, 'alert', raised)}
              />
            )}
          </Loaded>
        </Section>
        <Section title="Customers by risk">
          <Loaded report={operations} height={101}>
            {({ customerRatings }) => (
              <BarList
                label="Customers by risk"
                rows={(['HIGH', 'MEDIUM', 'LOW'] as const).map((rating) => ({
                  key: rating,
                  label: levelName(rating),
                  count: customerRatings[rating],
                  what: 'customer',
                  colour: LEVEL_COLOURS[rating],
                  to: records('ratings', { rating }),
                }))}
              />
            )}
          </Loaded>
        </Section>
      </Box>

      <Section title="More figures" flush>
        <Paper
          elevation={0}
          sx={{
            display: 'grid',
            gap: '1px',
            border: 0,
            borderRadius: 0,
            // The gaps show this colour, which draws hairlines between the figures.
            bgcolor: 'divider',
            gridTemplateColumns: {
              xs: 'repeat(2, minmax(0, 1fr))',
              lg: 'repeat(4, minmax(0, 1fr))',
            },
          }}
        >
          <Figure
            label="Alert rate"
            report={activity}
            value={({ alertRate }) => percent(alertRate)}
            to={raised()}
          >
            {({ transactionsEvaluated }) => (
              <MuiLink component={Link} to={records('evaluated-transactions')}>
                {counted(transactionsEvaluated, 'transaction')} checked
              </MuiLink>
            )}
          </Figure>
          <Figure
            label="False-positive share"
            report={activity}
            value={({ falsePositiveShare }) => percent(falsePositiveShare)}
            to={closed({ disposition: 'FALSE_POSITIVE' })}
          >
            {({ falsePositives, alertsClosed }) =>
              `${number.format(falsePositives)} of ${counted(alertsClosed, 'closed alert')}`
            }
          </Figure>
          <Figure
            label="Suspicious transactions (simulated)"
            report={activity}
            value={({ suspiciousTransactions }) => number.format(suspiciousTransactions)}
            to={records('suspicious')}
          >
            {() => 'In confirmed alerts'}
          </Figure>
          <Figure
            label="Payments stopped after a warning"
            report={activity}
            value={({ warnedPayments, stoppedPayments }) =>
              warnedPayments
                ? `${number.format(stoppedPayments)} of ${number.format(warnedPayments)}`
                : 'No warnings'
            }
          >
            {() => 'Customers are warned before an unusual payment'}
          </Figure>
          <Figure
            label="Age of open alerts"
            report={operations}
            value={({ alertAgeMedianSeconds }) => duration(alertAgeMedianSeconds)}
            to={open()}
          >
            {({ alertAgeP90Seconds }) =>
              alertAgeP90Seconds !== null &&
              `Median, one in ten over ${duration(alertAgeP90Seconds)}`
            }
          </Figure>
          <Figure
            label="Frozen accounts"
            report={operations}
            value={({ frozenAccounts }) =>
              number.format(frozenAccounts.debit + frozenAccounts.full)
            }
            to={records('freezes')}
          >
            {({ frozenAccounts }) => (
              <Stack direction="row" flexWrap="wrap" columnGap={1.5}>
                <MuiLink component={Link} to={records('freezes', { restriction: 'DEBIT' })}>
                  {counted(frozenAccounts.debit, 'debit freeze')}
                </MuiLink>
                <MuiLink component={Link} to={records('freezes', { restriction: 'FULL' })}>
                  {counted(frozenAccounts.full, 'full freeze')}
                </MuiLink>
              </Stack>
            )}
          </Figure>
          <Figure
            label="Time to check a transaction"
            report={evaluation}
            value={({ evaluationLagP95Seconds }) => duration(evaluationLagP95Seconds)}
            to={records('evaluations')}
          >
            {({ pendingEvaluations }) =>
              `For 95 of 100 transactions. ${number.format(pendingEvaluations)} waiting`
            }
          </Figure>
          <Figure
            label="Customers"
            report={activity}
            value={({ totalCustomers }) => number.format(totalCustomers)}
            to={records('customers')}
          >
            {() => `On ${longDate.format(new Date(period.to))}`}
          </Figure>
        </Paper>
      </Section>
      {reports.some(({ isPending }) => isPending) && (
        <Box role="status" aria-label="Loading the figures" sx={{ position: 'absolute' }} />
      )}
    </Stack>
  );
}
