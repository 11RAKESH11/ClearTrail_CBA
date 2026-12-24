import type { StaffRole } from '@cleartrail/core';
import {
  Alert,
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
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { alertReasons, istDate, type AlertItem } from '../api/alerts';
import { APPROVAL_KINDS, type ApprovalKind } from '../api/approvals';
import { CASE_STATUSES, type CaseStatus } from '../api/cases';
import { api } from '../api/client';
import { useUser } from '../auth/AuthProvider';
import { AlertLevel, AlertStatusChip } from '../components/AlertDetailPanel';
import { EmptyState, frame, framed, Section, StatusChip } from '../components/Page';
import { UiIcon } from '../components/UiIcon';
import type { PageKey } from '../navigation';

const number = new Intl.NumberFormat('en-IN');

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
        <Alert
          severity="error"
          sx={{ m: 2 }}
          action={<Button onClick={() => void list.refetch()}>Retry</Button>}
        >
          {list.error.message}
        </Alert>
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
          <Stack direction="row" gap={0.75} flexWrap="wrap" justifyContent="end">
            <AlertStatusChip status={alert.status} />
            <AlertLevel level={alert.level} />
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

function SupervisorHome() {
  const approvals = usePage<ApprovalRow>('/approvals?status=PENDING&pageSize=6');
  return (
    <>
      <StatGrid>
        <StatCard
          label="Awaiting approval"
          value={approvals.data?.total}
          failed={approvals.isError}
          to="/approvals"
        />
        <AlertStat label="Open alerts" query="open=true" />
        <AlertStat label="Unassigned alerts" query="open=true&assignee=UNASSIGNED" />
        <CaseStat label="Open cases" query="open=true" to="/cases?open=true" />
      </StatGrid>
      <PanelGrid>
        <AlertPanel
          title="Highest-priority alerts"
          query="open=true"
          empty="No open alerts right now."
        />
        <ListPanel<ApprovalRow>
          title="Awaiting your decision"
          path="/approvals?status=PENDING&pageSize=6"
          to="/approvals"
          empty="Nothing awaiting approval."
          render={(item) => ({
            to: '/approvals',
            primary: APPROVAL_KINDS[item.kind],
            secondary: `${item.requesterName} · ${istDate.format(new Date(item.createdAt))}`,
            end: <UiIcon name="arrowRight" sx={{ fontSize: 18, color: 'text.secondary' }} />,
          })}
        />
      </PanelGrid>
    </>
  );
}

function InvestigatorHome() {
  const { id } = useUser();
  const mine = `open=true&assignee=${id}`;
  return (
    <>
      <StatGrid>
        <AlertStat label="My open alerts" query={mine} />
        <CaseStat
          label="My open cases"
          query={`open=true&ownerId=${id}`}
          to="/cases?mine=1&open=true"
        />
        <AlertStat label="Unassigned alerts" query="open=true&assignee=UNASSIGNED" />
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

function AdminHome() {
  const { id } = useUser();
  const staff = usePage<{ id: string }>('/admin/users?pageSize=1');
  const rules = useQuery({
    queryKey: ['rules', id],
    queryFn: () => api<{ rules: { activeVersion: { enabled: boolean } | null }[] }>('/rules'),
  });
  const health = useQuery({
    queryKey: ['home', id, 'system-health'],
    queryFn: () =>
      api<{ queueDepth: number; failedTotal: number }>(
        '/system/health?failedPage=1&failedPageSize=1',
      ),
  });
  return (
    <>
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
          label="Rules enabled"
          value={rules.data?.rules.filter(({ activeVersion }) => activeVersion?.enabled).length}
          failed={rules.isError}
          to="/rules"
        />
        <StatCard
          label="Staff users"
          value={staff.data?.total}
          failed={staff.isError}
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

function TellerHome() {
  return (
    <Actions
      items={[
        {
          to: '/cash',
          icon: 'cash',
          title: 'Post a cash transaction',
          description: 'Record a deposit or withdrawal at the counter.',
        },
        {
          to: '/customers',
          icon: 'customers',
          title: 'Look up a customer',
          description: 'Find a customer and open a new account for them.',
        },
      ]}
    />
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
