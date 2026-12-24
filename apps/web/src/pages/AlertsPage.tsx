import { PAYMENT_REPORTED, RISK_LEVELS, RULE_CATALOGUE } from '@cleartrail/core';
import {
  Alert,
  Avatar,
  Box,
  Button,
  Collapse,
  MenuItem,
  Paper,
  Skeleton,
  Stack,
  SvgIcon,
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
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  ALERT_STATUSES,
  alertReasons,
  DISPOSITIONS,
  istDate,
  type AlertDetail,
  type AlertItem,
  useAlertAssignees,
} from '../api/alerts';
import { useKnownAlertUpdates } from '../api/alertUpdates';
import { api, ApiError } from '../api/client';
import { useUser } from '../auth/AuthProvider';
import { UnseenDot } from '../components/AlertBell';
import { AlertDetailPanel, AlertLevel, AlertStatusChip } from '../components/AlertDetailPanel';
import { StatusChip, StatusTabs } from '../components/Page';
import { unusualLabel } from '../components/UnusualScore';
import { digits } from '../theme';

const FILTER_KEYS = [
  'status',
  'open',
  'level',
  'rule',
  'assignee',
  'customer',
  'from',
  'to',
  'disposition',
  'dateField',
  'sort',
] as const;
type AlertFilter = (typeof FILTER_KEYS)[number];
const secondaryFilterKeys = ['disposition', 'dateField', 'from', 'to', 'customer'] as const;
const compactCell = { display: { xs: 'none', lg: 'table-cell' } } as const;
const number = new Intl.NumberFormat('en-IN');

const levelLabel = (level: string) => level[0] + level.slice(1).toLowerCase();

const statusTabs = [['', 'All'], ['OPEN', 'Open'], ...Object.entries(ALERT_STATUSES)] as const;

interface AssignedCase {
  id: string;
  number: string;
  customerName: string;
  status: 'INVESTIGATING' | 'PENDING_APPROVAL';
  createdAt: string;
}

const relativeAge = new Intl.RelativeTimeFormat('en-IN', { numeric: 'auto' });
function workAge(createdAt: string, closedAt?: string | null) {
  const end = closedAt ? new Date(closedAt).getTime() : Date.now();
  const hours = Math.max(0, Math.floor((end - new Date(createdAt).getTime()) / 3_600_000));
  if (closedAt) {
    const days = Math.floor(hours / 24);
    return days ? `${days} d ${hours % 24} h` : hours ? `${hours} h` : 'under 1 h';
  }
  return relativeAge.format(
    hours >= 24 ? -Math.floor(hours / 24) : -hours,
    hours >= 24 ? 'day' : 'hour',
  );
}

function QueueIcon({ kind }: { kind: 'filter' | 'empty' }) {
  return (
    <SvgIcon viewBox="0 0 24 24" aria-hidden="true" sx={{ fontSize: kind === 'filter' ? 19 : 23 }}>
      <path
        d={kind === 'filter' ? 'M4 7h16M7 12h10m-7 5h4' : 'M4 4.5h16v15H4zM8 9h8m-8 4h5'}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </SvgIcon>
  );
}

function QueueEmpty({
  children,
  action,
  plain = false,
}: {
  children: string;
  action?: ReactNode;
  plain?: boolean;
}) {
  return (
    <Paper sx={{ py: 5, px: 2, ...(plain && { border: 0, boxShadow: 'none' }) }}>
      <Stack spacing={1.25} alignItems="center" textAlign="center">
        <Box
          sx={{
            display: 'grid',
            placeItems: 'center',
            width: 46,
            height: 46,
            bgcolor: 'action.hover',
            color: 'primary.main',
            borderRadius: '50%',
          }}
        >
          <QueueIcon kind="empty" />
        </Box>
        <Typography fontWeight={600}>{children}</Typography>
        {action}
      </Stack>
    </Paper>
  );
}

function AssignedCases() {
  const { id } = useUser();
  const cases = useQuery({
    queryKey: ['assigned-case-preview', id],
    queryFn: () =>
      api<{ items: AssignedCase[]; total: number }>(`/cases?ownerId=${id}&open=true&pageSize=5`),
  });
  return (
    <Stack spacing={1.5} component="section" aria-labelledby="assigned-cases">
      <Stack direction="row" justifyContent="space-between" alignItems="center" gap={1}>
        <Typography variant="h2" id="assigned-cases">
          Assigned cases
        </Typography>
        <Button component={Link} to="/cases?mine=1">
          Open my cases
        </Button>
      </Stack>
      {cases.isPending && (
        <Box role="status" aria-label="Loading assigned cases">
          <Skeleton variant="rounded" height={90} />
        </Box>
      )}
      {cases.isError && <Alert severity="error">{cases.error.message}</Alert>}
      {cases.data &&
        (cases.data.items.length ? (
          <TableContainer component={Paper}>
            <Table size="small" aria-label="Assigned cases">
              <TableHead>
                <TableRow>
                  <TableCell>Case</TableCell>
                  <TableCell>Customer</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell>Opened</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {cases.data.items.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell component="th" scope="row">
                      <Button
                        component={Link}
                        to={`/cases?caseId=${item.id}`}
                        sx={{ p: 0, minWidth: 0, minHeight: 24, whiteSpace: 'nowrap' }}
                      >
                        {item.number}
                      </Button>
                    </TableCell>
                    <TableCell>{item.customerName}</TableCell>
                    <TableCell>
                      <StatusChip
                        label={
                          item.status === 'INVESTIGATING' ? 'Investigating' : 'Pending approval'
                        }
                        tone={item.status === 'INVESTIGATING' ? 'info' : 'warning'}
                      />
                    </TableCell>
                    <TableCell>{workAge(item.createdAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        ) : (
          <QueueEmpty>No assigned cases.</QueueEmpty>
        ))}
    </Stack>
  );
}

function QueueFilters({
  filters,
  ownWork,
  onChange,
}: {
  filters: URLSearchParams;
  ownWork: boolean;
  onChange(params: URLSearchParams): void;
}) {
  const roster = useAlertAssignees(!ownWork);
  const activeSecondary = secondaryFilterKeys.filter((key) => filters.has(key)).length;
  const [moreOpen, setMoreOpen] = useState(activeSecondary > 0);
  const [secondary, setSecondary] = useState(() => new URLSearchParams(filters));
  const assignee = filters.get('assignee') ?? '';

  function apply(key: AlertFilter, value: string) {
    const next = new URLSearchParams(filters);
    if (value) next.set(key, value);
    else next.delete(key);
    onChange(next);
  }

  function draft(key: AlertFilter, value: string) {
    setSecondary((current) => {
      const next = new URLSearchParams(current);
      if (value) next.set(key, value);
      else next.delete(key);
      return next;
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = new URLSearchParams(filters);
    for (const key of secondaryFilterKeys) {
      const value = secondary.get(key);
      if (value) next.set(key, value);
      else next.delete(key);
    }
    onChange(next);
  }

  return (
    <Box
      component="form"
      aria-label="Alert filters"
      onSubmit={submit}
      sx={{ px: { xs: 1.5, sm: 2 }, py: 1.5, borderBottom: 1, borderColor: 'divider' }}
    >
      <Box
        sx={{
          display: 'grid',
          gap: 1.25,
          alignItems: 'center',
          gridTemplateColumns: {
            xs: 'repeat(2, minmax(0, 1fr))',
            md: `repeat(${ownWork ? 3 : 4}, minmax(0, 180px)) auto 1fr`,
          },
        }}
      >
        <TextField
          label="Level"
          select
          value={filters.get('level') ?? ''}
          onChange={(event) => apply('level', event.target.value)}
        >
          <MenuItem value="">All levels</MenuItem>
          {RISK_LEVELS.map((level) => (
            <MenuItem key={level} value={level}>
              {levelLabel(level)}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          label="Rule"
          select
          value={filters.get('rule') ?? ''}
          onChange={(event) => apply('rule', event.target.value)}
        >
          <MenuItem value="">All rules</MenuItem>
          <MenuItem value="REPORTED">{PAYMENT_REPORTED}</MenuItem>
          {RULE_CATALOGUE.map(({ code, name }) => (
            <MenuItem key={code} value={code}>
              {code} · {name}
            </MenuItem>
          ))}
        </TextField>
        {!ownWork && (
          <TextField
            label="Assignee"
            select
            value={assignee}
            onChange={(event) => apply('assignee', event.target.value)}
          >
            <MenuItem value="">Any assignee</MenuItem>
            <MenuItem value="UNASSIGNED">Unassigned</MenuItem>
            {roster.data?.items.map(({ id, fullName }) => (
              <MenuItem key={id} value={id}>
                {fullName}
              </MenuItem>
            ))}
            {assignee &&
              assignee !== 'UNASSIGNED' &&
              !roster.data?.items.some(({ id }) => id === assignee) && (
                <MenuItem value={assignee}>Selected investigator</MenuItem>
              )}
          </TextField>
        )}
        <TextField
          label="Sort by"
          select
          value={filters.get('sort') ?? ''}
          onChange={(event) => apply('sort', event.target.value)}
          slotProps={{ inputLabel: { shrink: true }, select: { displayEmpty: true } }}
        >
          <MenuItem value="">Risk level</MenuItem>
          <MenuItem value="unusual">ML score</MenuItem>
        </TextField>
        <Button
          variant="outlined"
          startIcon={<QueueIcon kind="filter" />}
          aria-expanded={moreOpen}
          aria-controls="more-alert-filters"
          onClick={() => setMoreOpen((open) => !open)}
          sx={{ whiteSpace: 'nowrap' }}
        >
          {activeSecondary ? `More filters (${activeSecondary})` : 'More filters'}
        </Button>
        {filters.size > 0 && (
          <Button
            onClick={() => {
              setSecondary(new URLSearchParams());
              onChange(new URLSearchParams());
            }}
            sx={{ justifySelf: 'start' }}
          >
            Clear filters
          </Button>
        )}
      </Box>
      <Collapse in={moreOpen} id="more-alert-filters" unmountOnExit>
        <Box
          sx={{
            display: 'grid',
            gap: 1.25,
            pt: 1.75,
            alignItems: 'center',
            gridTemplateColumns: {
              xs: 'minmax(0, 1fr)',
              sm: 'repeat(2, minmax(0, 1fr))',
              lg: 'repeat(5, minmax(0, 1fr)) auto',
            },
          }}
        >
          <TextField
            label="Disposition"
            select
            value={secondary.get('disposition') ?? ''}
            onChange={(event) => draft('disposition', event.target.value)}
          >
            <MenuItem value="">Any disposition</MenuItem>
            {Object.entries(DISPOSITIONS).map(([value, label]) => (
              <MenuItem key={value} value={value}>
                {label}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            label="Filter date"
            select
            value={secondary.get('dateField') ?? 'created'}
            onChange={(event) => draft('dateField', event.target.value)}
          >
            <MenuItem value="created">Created date</MenuItem>
            <MenuItem value="closed">Closed date</MenuItem>
          </TextField>
          <TextField
            label="From date (IST)"
            type="date"
            slotProps={{ inputLabel: { shrink: true } }}
            value={secondary.get('from') ?? ''}
            onChange={(event) => draft('from', event.target.value)}
          />
          <TextField
            label="To date (IST)"
            type="date"
            slotProps={{ inputLabel: { shrink: true } }}
            value={secondary.get('to') ?? ''}
            onChange={(event) => draft('to', event.target.value)}
          />
          <TextField
            label="Customer ID"
            value={secondary.get('customer') ?? ''}
            onChange={(event) => draft('customer', event.target.value.trim())}
          />
          <Button type="submit" variant="contained" sx={{ justifySelf: 'start' }}>
            Apply
          </Button>
        </Box>
      </Collapse>
    </Box>
  );
}

export function AlertsPage({ ownWork = false }: { ownWork?: boolean } = {}) {
  const user = useUser();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const alertId = params.get('alertId');
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  const filters = new URLSearchParams();
  for (const key of FILTER_KEYS) {
    const value = params.get(key);
    if (value) filters.set(key, value);
  }
  const queueParams = new URLSearchParams(filters);
  if (ownWork) queueParams.set('assignee', user.id);
  queueParams.set('page', String(page));

  const queue = useQuery({
    queryKey: ['alerts', user.id, queueParams.toString()],
    queryFn: () => api<{ items: AlertItem[]; total: number }>(`/alerts?${queueParams}`),
    enabled: !alertId,
    placeholderData: keepPreviousData,
    // New alerts show at once, through the bell. This picks up claims, closures and ML scores.
    refetchInterval: 15_000,
  });
  const updates = useKnownAlertUpdates();
  const detail = useQuery({
    queryKey: ['alert-detail', user.id, alertId],
    queryFn: () => api<AlertDetail>(`/alerts/${encodeURIComponent(alertId!)}`),
    enabled: Boolean(alertId),
  });

  function openAlert(id: string | null) {
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (id) next.set('alertId', id);
      else next.delete('alertId');
      return next;
    });
  }

  function changed() {
    void detail.refetch();
    void queryClient.invalidateQueries({ queryKey: ['alerts', user.id] });
  }

  if (alertId) {
    if (detail.isPending) return <Typography role="status">Loading alert…</Typography>;
    if (detail.isError) {
      return (
        <Stack spacing={2}>
          <Alert
            severity="error"
            action={<Button onClick={() => void detail.refetch()}>Retry</Button>}
          >
            {detail.error instanceof ApiError ? detail.error.message : 'Could not load this alert.'}
          </Alert>
          <Button sx={{ alignSelf: 'start' }} onClick={() => openAlert(null)}>
            Back to queue
          </Button>
        </Stack>
      );
    }
    const latest = updates.find(({ id }) => id === alertId);
    return (
      <Stack spacing={2}>
        {latest && latest.version > detail.data.alert.version && !detail.isFetching && (
          <Alert
            severity="info"
            action={<Button onClick={() => void detail.refetch()}>Reload</Button>}
          >
            This alert has changed since you opened it.
          </Alert>
        )}
        <AlertDetailPanel
          key={alertId}
          detail={detail.data}
          onChanged={changed}
          onBack={() => openAlert(null)}
          onOpenAlert={openAlert}
        />
      </Stack>
    );
  }

  const unseen = new Set(updates.filter((update) => update.unseen).map(({ id }) => id));
  const statusTab = filters.has('open') ? 'OPEN' : (filters.get('status') ?? '');
  function changeStatus(status: string) {
    const next = new URLSearchParams(filters);
    next.delete('open');
    next.delete('status');
    if (status === 'OPEN') next.set('open', 'true');
    else if (status) next.set('status', status);
    setParams(next);
  }

  return (
    <Stack spacing={{ xs: 2, sm: 2.5 }} sx={{ minWidth: 0 }}>
      <Box>
        <Typography variant="h1">{ownWork ? 'My work' : 'Alert queue'}</Typography>
        <Typography color="text.secondary" variant="body2" sx={{ mt: 0.5 }}>
          {ownWork
            ? 'Cases and alerts assigned to you.'
            : filters.get('sort') === 'unusual'
              ? 'Highest ML score first. The ML score is advice only.'
              : 'Highest severity first, then score and age.'}
        </Typography>
      </Box>
      {ownWork && <AssignedCases />}
      {ownWork && <Typography variant="h2">Assigned alerts</Typography>}
      <Paper sx={{ minWidth: 0, overflow: 'hidden' }}>
        <StatusTabs
          label="Alert status"
          value={statusTab}
          options={statusTabs}
          onChange={changeStatus}
        />
        <QueueFilters filters={filters} ownWork={ownWork} onChange={setParams} />
        {queue.isPending && (
          <Box role="status" aria-label="Loading alerts" sx={{ p: 2 }}>
            <Skeleton variant="rounded" height={160} />
          </Box>
        )}
        {queue.isError && (
          <Alert
            severity="error"
            sx={{ m: 2 }}
            action={<Button onClick={() => void queue.refetch()}>Retry</Button>}
          >
            {queue.error instanceof ApiError ? queue.error.message : 'Could not load the queue.'}
          </Alert>
        )}
        {queue.data?.total === 0 && (
          <QueueEmpty
            plain
            action={
              ownWork && (
                <Button component={Link} to="/alerts" variant="outlined">
                  View alert queue
                </Button>
              )
            }
          >
            {ownWork ? 'No assigned alerts match.' : 'No alerts match.'}
          </QueueEmpty>
        )}
        {queue.data && queue.data.total > 0 && (
          <>
            <TableContainer>
              <Table
                aria-label="Alerts"
                sx={{
                  '& .MuiTableCell-root': { px: { xs: 1.5, sm: 2 }, py: 1.5 },
                  '& .MuiTableCell-head': { py: 1 },
                }}
              >
                <TableHead>
                  <TableRow>
                    <TableCell>Customer</TableCell>
                    <TableCell>Risk</TableCell>
                    <TableCell sx={compactCell}>Rule score</TableCell>
                    <TableCell sx={{ ...compactCell, whiteSpace: 'nowrap' }}>ML score</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell sx={compactCell}>Assignee</TableCell>
                    <TableCell sx={compactCell}>Opened (IST)</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {queue.data.items.map((alert) => (
                    // The name button provides keyboard access; its click bubbles to the row.
                    <TableRow
                      key={alert.id}
                      hover
                      onClick={() => openAlert(alert.id)}
                      sx={{
                        cursor: 'pointer',
                        ...(unseen.has(alert.id) && { bgcolor: '#f8f6ff' }),
                      }}
                    >
                      <TableCell component="th" scope="row">
                        <Button
                          color="inherit"
                          sx={{
                            p: 0,
                            minWidth: 0,
                            minHeight: 24,
                            textAlign: 'left',
                            overflowWrap: 'break-word',
                            '&:hover': { bgcolor: 'transparent', textDecoration: 'underline' },
                          }}
                        >
                          {alert.customerName}
                        </Button>
                        {unseen.has(alert.id) && (
                          <Box component="span" sx={{ ml: 1 }}>
                            <UnseenDot />
                          </Box>
                        )}
                        <Typography variant="caption" color="text.secondary" display="block">
                          {alertReasons(alert)}
                        </Typography>
                        <Typography
                          variant="caption"
                          color="text.secondary"
                          sx={{ display: { xs: 'block', lg: 'none' }, overflowWrap: 'anywhere' }}
                        >
                          {alert.assigneeName ?? 'Unassigned'}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <AlertLevel level={alert.level} />
                        <Typography
                          variant="caption"
                          color="text.secondary"
                          sx={{ display: { xs: 'block', lg: 'none' }, mt: 0.5 }}
                        >
                          Score {alert.score}
                          {alert.unusualPercentile != null &&
                            ` · ML ${unusualLabel(alert.unusualPercentile)}`}
                        </Typography>
                      </TableCell>
                      <TableCell sx={compactCell}>
                        <Stack direction="row" alignItems="center" spacing={1.25}>
                          <Box component="span" sx={{ width: 24, fontWeight: 600 }}>
                            {alert.score}
                          </Box>
                          <Box
                            aria-hidden
                            sx={{ width: 64, height: 5, borderRadius: 3, bgcolor: '#eceef2' }}
                          >
                            <Box
                              sx={{
                                width: `${Math.min(100, alert.score)}%`,
                                height: '100%',
                                borderRadius: 3,
                                bgcolor: 'primary.main',
                              }}
                            />
                          </Box>
                        </Stack>
                      </TableCell>
                      <TableCell sx={{ ...compactCell, ...digits }}>
                        {alert.unusualPercentile == null
                          ? 'Not yet'
                          : unusualLabel(alert.unusualPercentile)}
                      </TableCell>
                      <TableCell>
                        <AlertStatusChip status={alert.status} />
                        <Typography
                          variant="caption"
                          color="text.secondary"
                          sx={{ display: { xs: 'block', lg: 'none' }, mt: 0.5 }}
                        >
                          {istDate.format(new Date(alert.createdAt))}
                        </Typography>
                      </TableCell>
                      <TableCell sx={compactCell}>
                        {alert.assigneeName ? (
                          <Stack direction="row" alignItems="center" spacing={1}>
                            <Avatar
                              aria-hidden
                              sx={{
                                width: 24,
                                height: 24,
                                fontSize: '0.6875rem',
                                fontWeight: 600,
                                bgcolor: '#e6deff',
                                color: 'primary.dark',
                              }}
                            >
                              {[...alert.assigneeName][0]}
                            </Avatar>
                            <span>{alert.assigneeName}</span>
                          </Stack>
                        ) : (
                          <Typography variant="body2" color="text.secondary">
                            Unassigned
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell sx={compactCell}>
                        {istDate.format(new Date(alert.createdAt))}
                        <Typography variant="caption" color="text.secondary" display="block">
                          {alert.closedAt
                            ? `Closed after ${workAge(alert.createdAt, alert.closedAt)}`
                            : workAge(alert.createdAt)}
                        </Typography>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
            <Stack
              direction="row"
              alignItems="center"
              justifyContent="space-between"
              sx={{ borderTop: 1, borderColor: 'divider', pl: 2 }}
            >
              <Typography variant="body2" color="text.secondary" aria-live="polite">
                {number.format(queue.data.total)} {queue.data.total === 1 ? 'alert' : 'alerts'}
              </Typography>
              <TablePagination
                component="div"
                sx={{ border: 0 }}
                count={queue.data.total}
                page={Math.min(page - 1, Math.ceil(queue.data.total / 25) - 1)}
                rowsPerPage={25}
                rowsPerPageOptions={[]}
                onPageChange={(_event, nextPage) =>
                  setParams((current) => {
                    const next = new URLSearchParams(current);
                    next.set('page', String(nextPage + 1));
                    return next;
                  })
                }
              />
            </Stack>
          </>
        )}
      </Paper>
    </Stack>
  );
}
