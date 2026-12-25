import type { StaffRole } from '@cleartrail/core';
import {
  Box,
  Button,
  List,
  ListItem,
  ListItemButton,
  ListItemText,
  Paper,
  Skeleton,
  Stack,
  Typography,
} from '@mui/material';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { alertReasons, timeAgo, type AlertItem } from '../api/alerts';
import { APPROVAL_KINDS, type ApprovalKind } from '../api/approvals';
import { CASE_STATUSES, type CaseStatus } from '../api/cases';
import { api } from '../api/client';
import { useUser } from '../auth/AuthProvider';
import { AlertLevel, AlertStatusChip } from '../components/AlertDetailPanel';
import {
  EmptyState,
  Failed,
  frame,
  framed,
  Section,
  StartHere,
  StartHereLoading,
  StatusChip,
} from '../components/Page';
import { UiIcon } from '../components/UiIcon';
import type { PageKey } from '../navigation';
import { TellerHome } from './TellerHome';

const number = new Intl.NumberFormat('en-IN');
const indianDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' });

const counted = (many: number, one: string, more: string) =>
  `${number.format(many)} ${many === 1 ? one : more}`;

interface Page<T> {
  items: T[];
  total: number;
}

function usePage<T>(path: string) {
  const { id } = useUser();
  return useQuery({ queryKey: ['home', id, path], queryFn: () => api<Page<T>>(path) });
}

function StatCard({
  label,
  value,
  to,
  failed = false,
  alarming = false,
}: {
  label: string;
  value: number | undefined;
  to: string;
  failed?: boolean;
  alarming?: boolean;
}) {
  return (
    <Paper sx={{ ...frame, p: 0, overflow: 'hidden' }}>
      <ListItemButton
        component={Link}
        to={to}
        sx={{
          flexDirection: 'column',
          alignItems: 'stretch',
          borderRadius: 0,
          p: 1,
          height: '100%',
        }}
      >
        <Typography component="span" sx={{ px: 1.5, pt: 0.75, pb: 1.25, fontWeight: 500 }}>
          {label}
        </Typography>
        <Paper
          component="p"
          sx={{
            ...framed,
            m: 0,
            mt: 'auto',
            px: 1.5,
            py: 1.75,
            fontSize: '1.875rem',
            fontWeight: 600,
            lineHeight: 1.2,
            letterSpacing: '-0.01em',
            color: alarming && value ? 'error.main' : 'text.primary',
          }}
        >
          {failed ? '—' : value === undefined ? <Skeleton width={48} /> : number.format(value)}
        </Paper>
      </ListItemButton>
    </Paper>
  );
}

function AlertStat({ label, query }: { label: string; query: string }) {
  const count = usePage<AlertItem>(`/alerts?${query}&pageSize=1`);
  return (
    <StatCard
      label={label}
      value={count.data?.total}
      failed={count.isError}
      to={`/alerts?${query}`}
    />
  );
}

function CaseStat({ label, query, to }: { label: string; query: string; to: string }) {
  const count = usePage<CaseRow>(`/cases?${query}&pageSize=1`);
  return <StatCard label={label} value={count.data?.total} failed={count.isError} to={to} />;
}

function StatGrid({ children }: { children: ReactNode }) {
  return (
    <Box
      sx={{
        display: 'grid',
        gap: { xs: 1.5, sm: 2 },
        gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', lg: 'repeat(4, minmax(0, 1fr))' },
      }}
    >
      {children}
    </Box>
  );
}

function PanelGrid({ children }: { children: ReactNode }) {
  return (
    <Box
      sx={{
        display: 'grid',
        gap: 2.5,
        alignItems: 'start',
        gridTemplateColumns: {
          xs: 'minmax(0, 1fr)',
          lg: 'minmax(0, 1.35fr) minmax(0, 1fr)',
        },
      }}
    >
      {children}
    </Box>
  );
}

/** A card listing the first few records, each linking to its page. */
function ListPanel<T extends { id: string }>({
  title,
  path,
  to,
  empty,
  render,
}: {
  title: string;
  path: string;
  to: string;
  empty: string;
  render(item: T): { to: string; primary: string; secondary: string; end: ReactNode };
}) {
  const list = usePage<T>(path);
  return (
    <Section
      flush
      title={title}
      action={
        <Button component={Link} to={to} size="small">
          View all
        </Button>
      }
    >
      {list.isPending && (
        <Box role="status" aria-label={`Loading ${title.toLowerCase()}`} sx={{ p: 2 }}>
          <Skeleton variant="rounded" height={120} />
        </Box>
      )}
      {list.isError && (
        <Box sx={{ p: 2 }}>
          <Failed retry={() => void list.refetch()}>{list.error.message}</Failed>
        </Box>
      )}
      {list.data?.items.length === 0 && <EmptyState>{empty}</EmptyState>}
      {!!list.data?.items.length && (
        <List disablePadding>
          {list.data.items.map((item, index) => {
            const row = render(item);
            return (
              <ListItem key={item.id} disablePadding divider={index < list.data.items.length - 1}>
                <ListItemButton
                  component={Link}
                  to={row.to}
                  sx={{ borderRadius: 0, gap: 1.5, px: { xs: 2, sm: 2.5 }, py: 1 }}
                >
                  <ListItemText
                    primary={row.primary}
                    secondary={row.secondary}
                    slotProps={{
                      primary: { variant: 'body2', sx: { fontWeight: 600 } },
                      secondary: { variant: 'caption' },
                    }}
                  />
                  {row.end}
                </ListItemButton>
              </ListItem>
            );
          })}
        </List>
      )}
    </Section>
  );
}

function AlertPanel({ title, query, empty }: { title: string; query: string; empty: string }) {
  return (
    <ListPanel<AlertItem>
      title={title}
      path={`/alerts?${query}&pageSize=6`}
      to={`/alerts?${query}`}
      empty={empty}
      render={(alert) => ({
        to: `/alerts?alertId=${alert.id}`,
        primary: alert.customerName,
        secondary: alertReasons(alert),
        end: (
          <Stack
            alignItems="end"
            gap={0.25}
            sx={{ flexShrink: 0, maxWidth: { xs: '55%', sm: 'none' } }}
          >
            <Stack direction="row" gap={0.75} flexWrap="wrap" justifyContent="end">
              <AlertStatusChip status={alert.status} />
              <AlertLevel level={alert.level} />
            </Stack>
            <Typography variant="caption">{timeAgo(alert.createdAt)}</Typography>
          </Stack>
        ),
      })}
    />
  );
}

interface CaseRow {
  id: string;
  number: string;
  customerName: string;
  status: CaseStatus;
}

interface ApprovalRow {
  id: string;
  kind: ApprovalKind;
  requesterName: string;
  createdAt: string;
}

const WAITING = '/approvals?status=PENDING&order=oldest&pageSize=6';
const UNASSIGNED = 'open=true&assignee=UNASSIGNED';

/** What a supervisor does first: decide what others wait for, then hand out alerts. */
function NextDecision() {
  const approvals = usePage<ApprovalRow>(WAITING);
  const unassigned = usePage<AlertItem>(`/alerts?${UNASSIGNED}&pageSize=1`);
  // The lists below tell when these could not be loaded.
  if (approvals.isError || unassigned.isError) return null;
  if (approvals.isPending || unassigned.isPending) return <StartHereLoading />;
  const oldest = approvals.data.items[0];
  if (oldest) {
    return (
      <StartHere
        icon="approvals"
        title={counted(
          approvals.data.total,
          'request is waiting for a decision',
          'requests are waiting for a decision',
        )}
        to="/approvals"
        action="Review requests"
      >
        The oldest came {timeAgo(oldest.createdAt)}: {APPROVAL_KINDS[oldest.kind].toLowerCase()},
        asked for by {oldest.requesterName}.
      </StartHere>
    );
  }
  if (unassigned.data.total) {
    return (
      <StartHere
        icon="alerts"
        title={counted(unassigned.data.total, 'alert has nobody yet', 'alerts have nobody yet')}
        to={`/alerts?${UNASSIGNED}`}
        action="Hand out alerts"
      >
        Give each one to an investigator, the most serious first.
      </StartHere>
    );
  }
  return (
    <StartHere icon="check" tone="success" title="Nothing is waiting for you">
      No request needs a decision, and every open alert has an investigator.
    </StartHere>
  );
}

/** How many open alerts and cases each investigator has. */
function Workload() {
  const { id } = useUser();
  const workload = useQuery({
    queryKey: ['home', id, 'workload'],
    queryFn: () => {
      const today = indianDay.format(new Date());
      return api<{
        unassignedAlerts: number;
        workload: { id: string; fullName: string; openAlerts: number; openCases: number }[];
      }>(`/analytics/overview?section=operations&from=${today}&to=${today}`);
    },
  });
  const people = [...(workload.data?.workload ?? [])]
    .sort((a, b) => b.openAlerts - a.openAlerts || b.openCases - a.openCases)
    .slice(0, 6)
    .map((person) => ({
      ...person,
      note: `${counted(person.openAlerts, 'alert', 'alerts')} · ${counted(person.openCases, 'case', 'cases')}`,
      colour: 'primary.main',
    }));
  const nobody = workload.data?.unassignedAlerts ?? 0;
  const rows = nobody
    ? [
        ...people,
        {
          id: 'UNASSIGNED',
          fullName: 'Nobody yet',
          openAlerts: nobody,
          note: counted(nobody, 'alert', 'alerts'),
          colour: '#f0a13a',
        },
      ]
    : people;
  const most = Math.max(1, ...rows.map(({ openAlerts }) => openAlerts));
  return (
    <Section
      flush
      title="Work of the team"
      action={
        <Button component={Link} to="/dashboard" size="small">
          Dashboard
        </Button>
      }
    >
      {workload.isPending && (
        <Box role="status" aria-label="Loading the work of the team" sx={{ p: 2 }}>
          <Skeleton variant="rounded" height={120} />
        </Box>
      )}
      {workload.isError && (
        <Box sx={{ p: 2 }}>
          <Failed retry={() => void workload.refetch()}>{workload.error.message}</Failed>
        </Box>
      )}
      {workload.data && !rows.length && <EmptyState>There are no investigators yet.</EmptyState>}
      {!!rows.length && (
        <List disablePadding aria-label="Work of the team">
          {rows.map((row, index) => (
            <ListItem key={row.id} disablePadding divider={index < rows.length - 1}>
              <ListItemButton
                component={Link}
                to={`/alerts?open=true&assignee=${row.id}`}
                sx={{ display: 'block', borderRadius: 0, px: { xs: 2, sm: 2.5 }, py: 1.25 }}
              >
                <Stack direction="row" justifyContent="space-between" gap={2}>
                  <Typography variant="body2" fontWeight={600}>
                    {row.fullName}
                  </Typography>
                  <Typography variant="body2">{row.note}</Typography>
                </Stack>
                <Box
                  aria-hidden
                  sx={{ mt: 0.75, height: 8, borderRadius: '4px', bgcolor: '#f3f4f7' }}
                >
                  <Box
                    sx={{
                      width: `${(row.openAlerts / most) * 100}%`,
                      height: 1,
                      borderRadius: '4px',
                      bgcolor: row.colour,
                    }}
                  />
                </Box>
              </ListItemButton>
            </ListItem>
          ))}
        </List>
      )}
    </Section>
  );
}

function SupervisorHome() {
  const approvals = usePage<ApprovalRow>(WAITING);
  return (
    <>
      <NextDecision />
      <StatGrid>
        <StatCard
          label="Awaiting approval"
          value={approvals.data?.total}
          failed={approvals.isError}
          to="/approvals"
        />
        <AlertStat label="Open alerts" query="open=true" />
        <AlertStat label="Unassigned alerts" query={UNASSIGNED} />
        <CaseStat label="Open cases" query="open=true" to="/cases?open=true" />
      </StatGrid>
      <PanelGrid>
        <AlertPanel
          title="Highest-priority alerts"
          query="open=true"
          empty="No open alerts right now."
        />
        <Stack spacing={2.5}>
          <ListPanel<ApprovalRow>
            title="Awaiting your decision"
            path={WAITING}
            to="/approvals"
            empty="Nothing awaiting approval."
            render={(item) => ({
              to: '/approvals',
              primary: APPROVAL_KINDS[item.kind],
              secondary: `${item.requesterName} · ${timeAgo(item.createdAt)}`,
              end: <UiIcon name="arrowRight" sx={{ fontSize: 18, color: 'text.secondary' }} />,
            })}
          />
          <Workload />
        </Stack>
      </PanelGrid>
    </>
  );
}

/** What an investigator can go on with: the most serious alert that waits for nobody else. */
function NextAlert() {
  const { id } = useUser();
  const next = useQuery({
    queryKey: ['home', id, 'next-alert'],
    queryFn: () =>
      api<{ alert: (AlertItem & { caseId: string | null; caseNumber: string | null }) | null }>(
        '/alerts/next',
      ),
  });
  if (next.isPending) return <StartHereLoading />;
  if (next.isError) {
    return (
      <Failed retry={() => void next.refetch()}>
        Could not find out what comes first. {next.error.message}
      </Failed>
    );
  }
  const { alert } = next.data;
  if (!alert) {
    return (
      <StartHere icon="check" tone="success" title="Nothing is waiting for you">
        No open alert needs you right now. New ones show up here by themselves.
      </StartHere>
    );
  }
  const since = `${alert.score} points, raised ${timeAgo(alert.createdAt)}`;
  return (
    <StartHere
      icon={alert.caseId ? 'cases' : 'alerts'}
      title={
        <Stack component="span" direction="row" flexWrap="wrap" alignItems="center" gap={1}>
          {alert.assigneeId ? 'Start with' : 'Take the alert about'} {alert.customerName}
          <AlertLevel level={alert.level} />
        </Stack>
      }
      to={alert.caseId ? `/cases?caseId=${alert.caseId}` : `/alerts?alertId=${alert.id}`}
      action={alert.caseId ? 'Open the case' : 'Open the alert'}
    >
      {alert.caseNumber && `Case ${alert.caseNumber}: ${since}.`}
      {!alert.caseNumber && (alert.assigneeId ? `${since}.` : `${since}. Nobody works on it yet.`)}
      <br />
      {alertReasons(alert)}
    </StartHere>
  );
}

function InvestigatorHome() {
  const { id } = useUser();
  const mine = `open=true&assignee=${id}`;
  return (
    <>
      <NextAlert />
      <StatGrid>
        <AlertStat label="My open alerts" query={mine} />
        <CaseStat
          label="My open cases"
          query={`open=true&ownerId=${id}`}
          to="/cases?mine=1&open=true"
        />
        <AlertStat label="Unassigned alerts" query={UNASSIGNED} />
        <AlertStat label="All open alerts" query="open=true" />
      </StatGrid>
      <PanelGrid>
        <AlertPanel
          title="My alerts"
          query={mine}
          empty="No alerts assigned to you. Claim one from the alert queue."
        />
        <ListPanel<CaseRow>
          title="My cases"
          path={`/cases?open=true&ownerId=${id}&pageSize=6`}
          to="/cases?mine=1"
          empty="You have no open cases."
          render={(item) => ({
            to: `/cases?caseId=${item.id}`,
            primary: item.number,
            secondary: item.customerName,
            end: (
              <StatusChip
                label={CASE_STATUSES[item.status]}
                tone={item.status === 'PENDING_APPROVAL' ? 'warning' : 'info'}
              />
            ),
          })}
        />
      </PanelGrid>
    </>
  );
}

function Actions({
  items,
}: {
  items: { to: string; icon: PageKey; title: string; description: string }[];
}) {
  return (
    <Box
      component="ul"
      sx={{
        display: 'grid',
        gap: 2,
        gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' },
        listStyle: 'none',
        m: 0,
        p: 0,
      }}
    >
      {items.map((item) => (
        <Paper component="li" key={item.to} sx={{ overflow: 'hidden' }}>
          <ListItemButton
            component={Link}
            to={item.to}
            sx={{ borderRadius: 0, gap: 2, p: 2.5, height: '100%' }}
          >
            <Box
              aria-hidden
              sx={{
                display: 'grid',
                placeItems: 'center',
                width: 40,
                height: 40,
                flexShrink: 0,
                borderRadius: '10px',
                bgcolor: 'primary.light',
                color: 'primary.main',
              }}
            >
              <UiIcon name={item.icon} sx={{ fontSize: 21 }} />
            </Box>
            <Box>
              <Typography fontWeight={600}>{item.title}</Typography>
              <Typography variant="body2" color="text.secondary">
                {item.description}
              </Typography>
            </Box>
          </ListItemButton>
        </Paper>
      ))}
    </Box>
  );
}

interface Health {
  queueDepth: number;
  oldestPendingAgeSeconds: number | null;
  failedTotal: number;
}

/** Whether the payments are checked in time. A check normally takes a second or two. */
function SystemState({ health }: { health: UseQueryResult<Health> }) {
  const system = { to: '/system', action: 'Open system health' };
  if (health.isPending) return <StartHereLoading />;
  if (health.isError) {
    return (
      <StartHere {...system} icon="alerts" tone="danger" title="The system could not be checked">
        {health.error.message}
      </StartHere>
    );
  }
  const { failedTotal, queueDepth, oldestPendingAgeSeconds } = health.data;
  if (failedTotal) {
    return (
      <StartHere
        {...system}
        icon="alerts"
        tone="danger"
        title={counted(failedTotal, 'payment check has failed', 'payment checks have failed')}
      >
        Without them an alert could be missing. Run them again.
      </StartHere>
    );
  }
  const minutes = Math.floor((oldestPendingAgeSeconds ?? 0) / 60);
  if (minutes) {
    return (
      <StartHere {...system} icon="history" tone="warning" title="Payment checks are late">
        {counted(queueDepth, 'payment is', 'payments are')} waiting, the oldest for{' '}
        {counted(minutes, 'minute', 'minutes')}.
      </StartHere>
    );
  }
  return (
    <StartHere icon="check" tone="success" title="Payment checks are up to date">
      No check has failed, and none has been waiting for more than a minute.
    </StartHere>
  );
}

function AdminHome() {
  const { id } = useUser();
  const unprotected = usePage<{ id: string }>('/admin/users?status=ACTIVE&twoStep=off&pageSize=1');
  const rules = useQuery({
    queryKey: ['home', id, 'rules'],
    queryFn: () => api<{ changesWaiting: number }>('/rules'),
  });
  const health = useQuery({
    queryKey: ['home', id, 'system-health'],
    queryFn: () => api<Health>('/system/health?failedPage=1&failedPageSize=1'),
  });
  return (
    <>
      <SystemState health={health} />
      <StatGrid>
        <StatCard
          label="Failed evaluations"
          value={health.data?.failedTotal}
          failed={health.isError}
          to="/system"
          alarming
        />
        <StatCard
          label="Pending evaluations"
          value={health.data?.queueDepth}
          failed={health.isError}
          to="/system"
        />
        <StatCard
          label="Rule changes awaiting approval"
          value={rules.data?.changesWaiting}
          failed={rules.isError}
          to="/rules"
        />
        <StatCard
          label="Staff without two-step sign-in"
          value={unprotected.data?.total}
          failed={unprotected.isError}
          to="/admin/users"
        />
      </StatGrid>
      <Actions
        items={[
          {
            to: '/rules',
            icon: 'rules',
            title: 'Rules',
            description: 'Review thresholds and draft changes for approval.',
          },
          {
            to: '/rule-lab',
            icon: 'ruleLab',
            title: 'Rule lab',
            description: 'Test a draft against past transactions.',
          },
          {
            to: '/admin/users',
            icon: 'staffUsers',
            title: 'Staff users',
            description: 'Add staff and control who can sign in.',
          },
          {
            to: '/system',
            icon: 'system',
            title: 'System health',
            description: 'Check evaluation lag and retry failed tasks.',
          },
        ]}
      />
    </>
  );
}

const homes: Record<StaffRole, () => ReactNode> = {
  TELLER: TellerHome,
  INVESTIGATOR: InvestigatorHome,
  SUPERVISOR: SupervisorHome,
  ADMIN: AdminHome,
};

export function StaffHome({ role }: { role: StaffRole }) {
  const Home = homes[role];
  return <Home />;
}
