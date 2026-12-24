import {
  formatPaise,
  PAYMENT_REPORTED,
  type RiskLevel,
  type TransactionType,
} from '@cleartrail/core';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Link as MuiLink,
  MenuItem,
  Paper,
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
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  alertReasons,
  DISPOSITIONS,
  istDate,
  type AlertAccount,
  type AlertDetail,
  type AlertItem,
} from '../api/alerts';
import { CASE_STATUSES, type CaseStatus } from '../api/cases';
import { api, apiBlob, ApiError, saveDownload } from '../api/client';
import type { ReportedPayment as Report } from '../api/paymentReports';
import type { RingSnapshot } from '../api/rings';
import { useUser } from '../auth/AuthProvider';
import { AlertLevel, AlertStatusChip } from '../components/AlertDetailPanel';
import {
  EmptyState,
  Facts,
  PageHeader,
  Reference,
  Section,
  StatusChip,
  StatusTabs,
  TwoColumns,
} from '../components/Page';
import { ReportedPayment } from '../components/ReportedPayment';
import { RestrictionRequestForm } from '../components/RestrictionRequestForm';
import { PinnedRing, RingSelect } from '../components/RingEvidence';
import { UiIcon } from '../components/UiIcon';

const outcomeLabels = {
  SUSPICIOUS_SIMULATED: 'Suspicious (simulated)',
  NOT_SUSPICIOUS: 'Not suspicious',
  INCONCLUSIVE: 'Inconclusive',
} as const;
type CaseOutcome = keyof typeof outcomeLabels;
const evidenceLabels = {
  TRANSACTION: 'Transaction',
  EVALUATION: 'Evaluation',
  NETWORK: 'Network view',
  RING: 'Fraud ring',
} as const;
type EvidenceSource = keyof typeof evidenceLabels;

interface CaseItem {
  id: string;
  number: string;
  customerId: string;
  customerName: string;
  ownerId: string;
  ownerName: string;
  status: CaseStatus;
  summary: string;
  outcome: CaseOutcome | null;
  updatedAt: string;
  version: number;
}

interface CaseDetail {
  case: CaseItem;
  alerts: Pick<
    AlertItem,
    'id' | 'status' | 'level' | 'score' | 'ruleCodes' | 'reported' | 'disposition'
  >[];
  reports: Report[];
  timeline: {
    id: string;
    kind: string;
    body: string;
    actorName: string | null;
    createdAt: string;
  }[];
  evidence: {
    id: string;
    sourceType: EvidenceSource;
    sourceId: string;
    snapshot: Record<string, unknown>;
    sha256: string;
  }[];
  relatedEvidence: {
    evaluationId: string;
    score: number;
    transactionId: string;
    type: TransactionType;
    amountPaise: number;
    postedAt: string;
  }[];
  accounts: (AlertAccount & { closedAt: string | null })[];
}

function errorMessage(error: Error, fallback: string) {
  if (!(error instanceof ApiError)) return fallback;
  return error.requestId ? `${error.message} Request reference ${error.requestId}` : error.message;
}

function alertLabel(alert: { level: RiskLevel; score: number; id: string }) {
  const level = alert.level[0] + alert.level.slice(1).toLowerCase();
  return `${level} · Score ${alert.score} · ${alert.id.slice(0, 8)}`;
}

const statusTabs = [['', 'All'], ['open', 'Open'], ...Object.entries(CASE_STATUSES)] as [
  string,
  string,
][];

/** The fields of a pinned transaction worth reading at a glance. */
function transactionFacts({ type, channel, amountPaise, postedAt }: Record<string, unknown>) {
  const facts: [string, string][] = [];
  if (typeof type === 'string') facts.push(['Type', sentence(type)]);
  if (typeof channel === 'string') facts.push(['Channel', sentence(channel)]);
  if (typeof amountPaise === 'number') facts.push(['Amount', formatPaise(amountPaise)]);
  if (typeof postedAt === 'string') {
    facts.push(['Posted', `${istDate.format(new Date(postedAt))} IST`]);
  }
  return facts;
}

function CaseStatusChip({ status }: { status: CaseStatus }) {
  const tone = { INVESTIGATING: 'info', PENDING_APPROVAL: 'warning', CLOSED: 'neutral' } as const;
  return <StatusChip label={CASE_STATUSES[status]} tone={tone[status]} />;
}

function sentence(text: string) {
  const words = text.replaceAll('_', ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function useRefreshCases() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: ['cases'] });
    void queryClient.invalidateQueries({ queryKey: ['case-detail'] });
    void queryClient.invalidateQueries({ queryKey: ['eligible-alerts'] });
    void queryClient.invalidateQueries({ queryKey: ['alerts'] });
    void queryClient.invalidateQueries({ queryKey: ['alert-detail'] });
    void queryClient.invalidateQueries({ queryKey: ['approvals'] });
  };
}

export function CasesPage() {
  const user = useUser();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const status = params.get('status') ?? '';
  const open = !status && params.get('open') === 'true';
  const canCreate = user.role === 'INVESTIGATOR' || user.role === 'SUPERVISOR';
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  const id = params.get('caseId');
  const preselectedAlert = params.get('alert');
  const pageSize = 25;
  const filters = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  if (status) filters.set('status', status);
  if (open) filters.set('open', 'true');
  const customerId = params.get('customerId');
  const ownerId = params.get('mine') === '1' ? user.id : params.get('ownerId');
  if (customerId) filters.set('customerId', customerId);
  if (ownerId) filters.set('ownerId', ownerId);

  const list = useQuery({
    queryKey: ['cases', user.id, filters.toString()],
    queryFn: () => api<{ items: CaseItem[]; total: number }>(`/cases?${filters}`),
    enabled: !id,
  });
  const ownCases = params.get('mine') === '1';

  function update(changes: Record<string, string>) {
    setParams((current) => {
      const next = new URLSearchParams(current);
      for (const [key, value] of Object.entries(changes)) {
        if (value) next.set(key, value);
        else next.delete(key);
      }
      return next;
    });
  }

  return (
    <Stack spacing={2.5}>
      {!id && (
        <PageHeader title="Cases" description="Investigations built from linked alerts.">
          {canCreate && (
            <Button variant="contained" onClick={() => setCreating(true)}>
              Open case
            </Button>
          )}
        </PageHeader>
      )}
      {id ? (
        <CaseWorkspace key={id} id={id} back={() => update({ caseId: '' })} />
      ) : (
        <Paper sx={{ minWidth: 0, overflow: 'hidden' }}>
          <StatusTabs
            label="Case status"
            value={open ? 'open' : status}
            options={statusTabs}
            onChange={(value) =>
              update({
                status: value === 'open' ? '' : value,
                open: value === 'open' ? 'true' : '',
                page: '',
              })
            }
          />
          {(user.role === 'INVESTIGATOR' || params.has('ownerId') || customerId) && (
            <Stack
              direction="row"
              flexWrap="wrap"
              gap={1.25}
              sx={{ px: 2, py: 1.5, borderBottom: 1, borderColor: 'divider' }}
            >
              {user.role === 'INVESTIGATOR' && (
                <TextField
                  select
                  label="Owner"
                  value={ownCases ? 'mine' : 'all'}
                  onChange={(event) =>
                    update({
                      mine: event.target.value === 'mine' ? '1' : '',
                      ownerId: '',
                      page: '',
                    })
                  }
                  sx={{ width: 200 }}
                >
                  <MenuItem value="all">All investigators</MenuItem>
                  <MenuItem value="mine">My cases</MenuItem>
                </TextField>
              )}
              {params.has('ownerId') && (
                <Button onClick={() => update({ ownerId: '', page: '' })}>
                  Clear investigator filter
                </Button>
              )}
              {customerId && (
                <Button onClick={() => update({ customerId: '', page: '' })}>
                  Clear customer filter
                </Button>
              )}
            </Stack>
          )}
          {list.isPending && (
            <Typography role="status" color="text.secondary" sx={{ p: 2.5 }}>
              Loading cases…
            </Typography>
          )}
          {list.isError && (
            <Alert
              severity="error"
              sx={{ m: 2 }}
              action={<Button onClick={() => void list.refetch()}>Retry</Button>}
            >
              {errorMessage(list.error, 'Could not load cases.')}
            </Alert>
          )}
          {list.data?.items.length === 0 && <EmptyState>No cases match these filters.</EmptyState>}
          {!!list.data?.items.length && (
            <>
              <TableContainer>
                <Table size="small" aria-label="Investigation cases">
                  <TableHead>
                    <TableRow>
                      <TableCell>Case</TableCell>
                      <TableCell>Customer</TableCell>
                      <TableCell>Status</TableCell>
                      <TableCell>Lead investigator</TableCell>
                      <TableCell>Updated (IST)</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {list.data.items.map((item) => (
                      // The case button provides keyboard access; its click bubbles to the row.
                      <TableRow
                        key={item.id}
                        hover
                        onClick={() => update({ caseId: item.id })}
                        sx={{ cursor: 'pointer' }}
                      >
                        <TableCell>
                          <Button sx={{ p: 0, minWidth: 0, minHeight: 24, whiteSpace: 'nowrap' }}>
                            {item.number}
                          </Button>
                        </TableCell>
                        <TableCell>{item.customerName}</TableCell>
                        <TableCell>
                          <CaseStatusChip status={item.status} />
                        </TableCell>
                        <TableCell>{item.ownerName}</TableCell>
                        <TableCell>{istDate.format(new Date(item.updatedAt))}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
              <TablePagination
                component="div"
                count={list.data.total}
                page={Math.min(page - 1, Math.max(0, Math.ceil(list.data.total / pageSize) - 1))}
                rowsPerPage={pageSize}
                rowsPerPageOptions={[pageSize]}
                onPageChange={(_, next) => update({ page: String(next + 1) })}
              />
            </>
          )}
        </Paper>
      )}
      {canCreate && (creating || preselectedAlert) && (
        <CaseAlertDialog
          initialAlertId={preselectedAlert}
          close={() => {
            setCreating(false);
            update({ alert: '' });
          }}
          saved={(caseId) => {
            setCreating(false);
            update({ alert: '', caseId });
          }}
        />
      )}
    </Stack>
  );
}

function CaseAlertDialog({
  item,
  initialAlertId,
  close,
  saved,
}: {
  item?: CaseItem;
  initialAlertId?: string | null;
  close(): void;
  saved(id: string): void;
}) {
  const user = useUser();
  const supervisor = user.role === 'SUPERVISOR';
  const refresh = useRefreshCases();
  const [selected, setSelected] = useState<AlertItem[] | null>(null);
  const [summary, setSummary] = useState('');
  const initial = useQuery({
    queryKey: ['alert-detail', user.id, initialAlertId],
    queryFn: () => api<AlertDetail>(`/alerts/${initialAlertId}`),
    enabled: Boolean(initialAlertId),
  });
  const matchesInitial =
    initial.data?.alert.status === 'IN_REVIEW' &&
    (supervisor
      ? Boolean(initial.data.alert.assigneeId)
      : initial.data.alert.assigneeId === user.id);
  const chosen = selected ?? (matchesInitial ? [initial.data!.alert] : []);
  const customerId = item?.customerId ?? chosen[0]?.customerId;
  const assigneeId = supervisor ? chosen[0]?.assigneeId : user.id;
  const eligible = useInfiniteQuery({
    queryKey: ['eligible-alerts', user.id, customerId, assigneeId],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({
        status: 'IN_REVIEW',
        page: String(pageParam),
        pageSize: '25',
      });
      if (customerId) params.set('customer', customerId);
      if (assigneeId) params.set('assignee', assigneeId);
      return api<{ items: AlertItem[]; total: number }>(`/alerts?${params}`);
    },
    getNextPageParam: (last, pages) =>
      pages.length * 25 < last.total ? pages.length + 1 : undefined,
  });
  const options = [
    ...new Map(
      [...chosen, ...(eligible.data?.pages.flatMap((page) => page.items) ?? [])].map((alert) => [
        alert.id,
        alert,
      ]),
    ).values(),
  ];
  const posting = useMutation({
    mutationFn: () =>
      api<{ id: string }>(item ? `/cases/${item.id}/alerts` : '/cases', {
        method: 'POST',
        body: item
          ? { alertId: chosen[0]?.id, version: item.version }
          : { alertIds: chosen.map((alert) => alert.id), summary },
      }),
    onSuccess: (result) => {
      refresh();
      saved(result.id);
    },
  });
  const canSubmit = chosen.length > 0 && (item || summary.trim().length >= 20);
  return (
    <Dialog open fullWidth maxWidth="sm" onClose={posting.isPending ? undefined : close}>
      <Box
        component="form"
        onSubmit={(event) => {
          event.preventDefault();
          if (canSubmit) posting.mutate();
        }}
      >
        <DialogTitle>{item ? 'Link another alert' : 'Open a case'}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {posting.isError && (
              <Alert severity="error">
                {errorMessage(posting.error, 'Could not save the case.')}
              </Alert>
            )}
            {eligible.isError && (
              <Alert severity="error">
                {errorMessage(eligible.error, 'Could not load eligible alerts.')}
              </Alert>
            )}
            {initialAlertId && ((initial.isSuccess && !matchesInitial) || initial.isError) && (
              <Alert severity="info">
                {supervisor
                  ? 'Choose an in-review alert with an assigned investigator.'
                  : 'Choose an alert assigned to you that is in review.'}
              </Alert>
            )}
            <Autocomplete
              multiple
              limitTags={3}
              options={options}
              value={chosen}
              loading={eligible.isPending}
              disabled={posting.isPending}
              getOptionLabel={(alert) =>
                `${alert.customerName} · ${alertLabel(alert)}${supervisor ? ` · ${alert.assigneeName ?? 'Unassigned'}` : ''}`
              }
              getOptionDisabled={(alert) => supervisor && !alert.assigneeId}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              onChange={(_, value) => setSelected(item ? value.slice(-1) : value)}
              noOptionsText="No eligible alerts"
              renderInput={(input) => <TextField {...input} label={item ? 'Alert' : 'Alerts'} />}
            />
            {eligible.hasNextPage && (
              <Button
                onClick={() => void eligible.fetchNextPage()}
                disabled={eligible.isFetchingNextPage}
                sx={{ alignSelf: 'start' }}
              >
                {eligible.isFetchingNextPage ? 'Loading…' : 'Load more alerts'}
              </Button>
            )}
            {!item && (
              <TextField
                label="Case summary"
                value={summary}
                onChange={(event) => setSummary(event.target.value)}
                multiline
                minRows={3}
                helperText="Enter at least 20 characters."
                slotProps={{ htmlInput: { maxLength: 2000 } }}
                disabled={posting.isPending}
              />
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={close} disabled={posting.isPending}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={posting.isPending || !canSubmit}>
            {posting.isPending ? 'Saving…' : item ? 'Link alert' : 'Open case'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

function CaseWorkspace({ id, back }: { id: string; back(): void }) {
  const user = useUser();
  const refresh = useRefreshCases();
  const [action, setAction] = useState<
    'link' | 'note' | 'evidence' | 'closure' | 'restriction' | null
  >(null);
  const [notice, setNotice] = useState('');
  const detail = useQuery({
    queryKey: ['case-detail', user.id, id],
    queryFn: () => api<CaseDetail>(`/cases/${id}`),
  });
  const report = useMutation({
    mutationFn: async (item: CaseItem) => {
      const blob = await apiBlob(`/cases/${item.id}/report`);
      saveDownload(blob, `${item.number}-simulation.html`);
    },
  });
  const data = detail.data;
  const item = data?.case;
  const openAccounts = data?.accounts.filter(({ closedAt }) => !closedAt) ?? [];
  const lead = user.role === 'INVESTIGATOR' && item?.ownerId === user.id;
  const investigating = item?.status === 'INVESTIGATING';
  const open = item?.status !== 'CLOSED';

  function complete(message: string) {
    setAction(null);
    setNotice(message);
    refresh();
  }

  function start(next: typeof action) {
    setNotice('');
    setAction(next);
  }

  return (
    <Stack spacing={2.5}>
      <Box>
        <Button
          onClick={back}
          size="small"
          color="inherit"
          startIcon={<UiIcon name="arrowRight" sx={{ transform: 'rotate(180deg)' }} />}
          sx={{ color: 'text.secondary', ml: -0.75, mb: 1 }}
        >
          Back to cases
        </Button>
        {item && (
          <PageHeader
            title={
              <Stack component="span" direction="row" alignItems="center" gap={1.25}>
                {item.number}
                <CaseStatusChip status={item.status} />
              </Stack>
            }
            description={item.customerName}
          >
            <Button
              variant="outlined"
              disabled={report.isPending}
              onClick={() => report.mutate(item)}
            >
              {report.isPending ? 'Downloading…' : 'Download simulation report'}
            </Button>
            {open && openAccounts.length > 0 && (
              <Button variant="outlined" onClick={() => start('restriction')}>
                Request restriction
              </Button>
            )}
            {lead && investigating && (
              <Button variant="contained" onClick={() => start('closure')}>
                Propose closure
              </Button>
            )}
          </PageHeader>
        )}
      </Box>
      {report.isError && (
        <Alert severity="error">
          {errorMessage(report.error, 'Could not download the report.')}
        </Alert>
      )}
      {notice && (
        <Alert severity="success" role="status">
          {notice}
        </Alert>
      )}
      {detail.isPending && <Typography role="status">Loading case…</Typography>}
      {detail.isError && (
        <Alert
          severity="error"
          action={<Button onClick={() => void detail.refetch()}>Retry</Button>}
        >
          {errorMessage(detail.error, 'Could not load this case.')}
        </Alert>
      )}
      {item && data && (
        <>
          <TwoColumns
            main={
              <>
                <Section title="Summary">
                  <Typography sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                    {item.summary}
                  </Typography>
                </Section>
                {data.reports.map((entry) => (
                  <Section key={entry.id} title={PAYMENT_REPORTED}>
                    <ReportedPayment
                      report={entry}
                      openCase={open ? item : undefined}
                      onChanged={refresh}
                    />
                  </Section>
                ))}
                <Section
                  flush
                  title="Linked alerts"
                  action={
                    lead &&
                    investigating && (
                      <Button size="small" onClick={() => start('link')}>
                        Link alert
                      </Button>
                    )
                  }
                >
                  <TableContainer>
                    <Table size="small" aria-label="Linked alerts">
                      <TableHead>
                        <TableRow>
                          <TableCell>Reasons</TableCell>
                          <TableCell>Risk</TableCell>
                          <TableCell align="right">Score</TableCell>
                          <TableCell>Status</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {data.alerts.map((alert) => (
                          <TableRow key={alert.id} hover>
                            <TableCell component="th" scope="row">
                              <MuiLink
                                component={Link}
                                to={`/alerts?alertId=${alert.id}`}
                                sx={{ fontWeight: 600 }}
                              >
                                {alertReasons(alert) || 'View alert'}
                              </MuiLink>
                              {alert.disposition && (
                                <Typography
                                  variant="caption"
                                  color="text.secondary"
                                  display="block"
                                >
                                  {DISPOSITIONS[alert.disposition]}
                                </Typography>
                              )}
                            </TableCell>
                            <TableCell>
                              <AlertLevel level={alert.level} />
                            </TableCell>
                            <TableCell align="right">{alert.score}</TableCell>
                            <TableCell>
                              <AlertStatusChip status={alert.status} />
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableContainer>
                </Section>
                <Section
                  flush
                  title="Evidence"
                  action={
                    lead &&
                    open && (
                      <Button size="small" onClick={() => start('evidence')}>
                        Pin evidence
                      </Button>
                    )
                  }
                >
                  {!data.evidence.length && <EmptyState>No evidence pinned.</EmptyState>}
                  {data.evidence.map((entry) => (
                    <Box
                      component="details"
                      key={entry.id}
                      sx={{
                        px: { xs: 2, sm: 2.5 },
                        '& + &': { borderTop: 1, borderColor: 'divider' },
                      }}
                    >
                      <Typography
                        component="summary"
                        variant="body2"
                        sx={{ cursor: 'pointer', py: 1.5, fontWeight: 600 }}
                      >
                        {evidenceLabels[entry.sourceType]} <Reference id={entry.sourceId} />
                      </Typography>
                      <Stack spacing={1} sx={{ pb: 2 }}>
                        {entry.sourceType === 'TRANSACTION' && (
                          <Facts items={transactionFacts(entry.snapshot)} />
                        )}
                        {entry.sourceType === 'RING' && (
                          <PinnedRing snapshot={entry.snapshot as unknown as RingSnapshot} />
                        )}
                        <Typography variant="body2" fontWeight={600}>
                          Original record
                        </Typography>
                        <Typography
                          variant="caption"
                          color="text.secondary"
                          sx={{ overflowWrap: 'anywhere' }}
                        >
                          SHA-256 {entry.sha256}
                        </Typography>
                        <Box
                          component="pre"
                          tabIndex={0}
                          aria-label="Evidence snapshot"
                          sx={{
                            m: 0,
                            p: 1.5,
                            maxHeight: 320,
                            overflow: 'auto',
                            whiteSpace: 'pre-wrap',
                            overflowWrap: 'anywhere',
                            fontSize: '0.8125rem',
                            bgcolor: '#f9fafb',
                            borderRadius: 1,
                          }}
                        >
                          {JSON.stringify(entry.snapshot, null, 2)}
                        </Box>
                      </Stack>
                    </Box>
                  ))}
                </Section>
              </>
            }
            aside={
              <>
                <Section title="Details">
                  <Facts
                    items={[
                      [
                        'Customer',
                        <MuiLink
                          key="customer"
                          component={Link}
                          to={`/customers?customerId=${item.customerId}`}
                        >
                          {item.customerName}
                        </MuiLink>,
                      ],
                      ['Lead investigator', item.ownerName],
                      ...(item.outcome ? [['Outcome', outcomeLabels[item.outcome]] as const] : []),
                      ['Updated', `${istDate.format(new Date(item.updatedAt))} IST`],
                    ]}
                  />
                </Section>
                <Section
                  title="Timeline"
                  action={
                    open && (
                      <Button size="small" onClick={() => start('note')}>
                        Add note
                      </Button>
                    )
                  }
                >
                  <Box component="ol" sx={{ listStyle: 'none', m: 0, p: 0 }}>
                    {data.timeline.map((entry) => (
                      <Box
                        component="li"
                        key={entry.id}
                        sx={{
                          position: 'relative',
                          pl: 2.5,
                          pb: 2.25,
                          '&::before': {
                            content: '""',
                            position: 'absolute',
                            left: 0,
                            top: 6,
                            width: 9,
                            height: 9,
                            borderRadius: '50%',
                            bgcolor: 'primary.main',
                          },
                          '&:not(:last-child)::after': {
                            content: '""',
                            position: 'absolute',
                            left: 4,
                            top: 19,
                            bottom: -2,
                            width: '1px',
                            bgcolor: 'divider',
                          },
                          '&:last-child': { pb: 0 },
                        }}
                      >
                        <Typography variant="body2" fontWeight={600}>
                          {sentence(entry.kind)}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" display="block">
                          {entry.actorName ?? 'System'} ·{' '}
                          {istDate.format(new Date(entry.createdAt))} IST
                        </Typography>
                        <Typography
                          variant="body2"
                          sx={{ mt: 0.5, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}
                        >
                          {entry.body}
                        </Typography>
                      </Box>
                    ))}
                  </Box>
                </Section>
              </>
            }
          />
          {action === 'link' && (
            <CaseAlertDialog
              item={item}
              close={() => setAction(null)}
              saved={() => complete('Alert linked.')}
            />
          )}
          {action === 'restriction' && (
            <RestrictionRequestForm
              accounts={openAccounts}
              caseId={item.id}
              onClose={() => {
                setAction(null);
                refresh();
              }}
            />
          )}
          {(action === 'note' || action === 'evidence' || action === 'closure') && (
            <CaseActionDialog
              key={action}
              data={data}
              action={action}
              close={() => setAction(null)}
              saved={complete}
            />
          )}
        </>
      )}
    </Stack>
  );
}

function CaseActionDialog({
  data,
  action,
  close,
  saved,
}: {
  data: CaseDetail;
  action: 'note' | 'evidence' | 'closure';
  close(): void;
  saved(notice: string): void;
}) {
  const [body, setBody] = useState('');
  const [outcome, setOutcome] = useState<CaseOutcome>('INCONCLUSIVE');
  const [sourceType, setSourceType] = useState<EvidenceSource>('TRANSACTION');
  const [sourceId, setSourceId] = useState('');
  const [networkFrom, setNetworkFrom] = useState('');
  const [networkTo, setNetworkTo] = useState('');
  const [depth, setDepth] = useState(2);
  const network = sourceType === 'NETWORK';
  const label =
    action === 'note' ? 'Add note' : action === 'evidence' ? 'Pin evidence' : 'Propose closure';
  const sources = [
    ...new Map(
      data.relatedEvidence.map((entry) => [
        sourceType === 'TRANSACTION' ? entry.transactionId : entry.evaluationId,
        entry,
      ]),
    ).entries(),
  ];
  const valid =
    action === 'note'
      ? body.trim().length > 0
      : action === 'closure'
        ? body.trim().length >= 20
        : Boolean(sourceId);

  const posting = useMutation({
    mutationFn: () =>
      api(`/cases/${data.case.id}/${action === 'note' ? 'notes' : action}`, {
        method: 'POST',
        body:
          action === 'note'
            ? { body }
            : action === 'evidence'
              ? {
                  sourceType,
                  sourceId,
                  ...(network
                    ? { from: networkFrom || undefined, to: networkTo || undefined, depth }
                    : {}),
                }
              : { outcome, rationale: body, version: data.case.version },
      }),
    onSuccess: () =>
      saved(
        action === 'note'
          ? 'Note added.'
          : action === 'evidence'
            ? 'Evidence pinned.'
            : 'Closure sent for approval.',
      ),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (valid) posting.mutate();
  }

  return (
    <Dialog open onClose={posting.isPending ? undefined : close} fullWidth maxWidth="sm">
      <Box component="form" onSubmit={submit}>
        <DialogTitle>{label}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {posting.isError && (
              <Alert severity="error">
                {errorMessage(posting.error, 'Could not save your changes.')}
              </Alert>
            )}
            {action === 'closure' && (
              <TextField
                select
                label="Outcome"
                disabled={posting.isPending}
                value={outcome}
                onChange={(event) => setOutcome(event.target.value as CaseOutcome)}
              >
                {Object.entries(outcomeLabels).map(([key, value]) => (
                  <MenuItem value={key} key={key}>
                    {value}
                  </MenuItem>
                ))}
              </TextField>
            )}
            {action === 'evidence' ? (
              <>
                {data.case.status === 'PENDING_APPROVAL' && (
                  <Alert severity="info">
                    Pinning evidence will return the case to investigation for review.
                  </Alert>
                )}
                <TextField
                  select
                  label="Evidence type"
                  disabled={posting.isPending}
                  value={sourceType}
                  onChange={(event) => {
                    setSourceType(event.target.value as EvidenceSource);
                    setSourceId('');
                  }}
                >
                  {Object.entries(evidenceLabels).map(([value, name]) => (
                    <MenuItem key={value} value={value}>
                      {name}
                    </MenuItem>
                  ))}
                </TextField>
                {network ? (
                  <>
                    <TextField
                      select
                      label="Root account"
                      disabled={posting.isPending || !data.accounts.length}
                      value={sourceId}
                      onChange={(event) => setSourceId(event.target.value)}
                      helperText={
                        data.accounts.length ? undefined : 'This customer has no accounts.'
                      }
                    >
                      {data.accounts.map((account) => (
                        <MenuItem key={account.id} value={account.id}>
                          {account.type === 'SAVINGS' ? 'Savings' : 'Current'} {account.number}
                        </MenuItem>
                      ))}
                    </TextField>
                    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                      <TextField
                        label="From date (IST)"
                        type="date"
                        value={networkFrom}
                        onChange={(event) => setNetworkFrom(event.target.value)}
                        disabled={posting.isPending}
                        slotProps={{ inputLabel: { shrink: true } }}
                      />
                      <TextField
                        label="To date (IST)"
                        type="date"
                        value={networkTo}
                        onChange={(event) => setNetworkTo(event.target.value)}
                        disabled={posting.isPending}
                        slotProps={{ inputLabel: { shrink: true } }}
                      />
                      <TextField
                        select
                        label="Depth"
                        value={depth}
                        onChange={(event) => setDepth(Number(event.target.value))}
                        disabled={posting.isPending}
                      >
                        {[1, 2, 3].map((value) => (
                          <MenuItem key={value} value={value}>
                            {value}
                          </MenuItem>
                        ))}
                      </TextField>
                    </Stack>
                  </>
                ) : sourceType === 'RING' ? (
                  <RingSelect
                    customerId={data.case.customerId}
                    value={sourceId}
                    disabled={posting.isPending}
                    onChange={setSourceId}
                  />
                ) : sources.length ? (
                  <TextField
                    select
                    label="Related evidence"
                    disabled={posting.isPending}
                    value={sources.some(([id]) => id === sourceId) ? sourceId : ''}
                    onChange={(event) => setSourceId(event.target.value)}
                  >
                    {sources.map(([id, entry]) => (
                      <MenuItem value={id} key={id}>
                        {sourceType === 'TRANSACTION'
                          ? formatPaise(entry.amountPaise)
                          : `Score ${entry.score}`}{' '}
                        · {istDate.format(new Date(entry.postedAt))} IST
                      </MenuItem>
                    ))}
                  </TextField>
                ) : (
                  <Typography color="text.secondary">
                    No evaluation or transaction is linked to this case yet.
                  </Typography>
                )}
              </>
            ) : (
              <TextField
                label={action === 'note' ? 'Note' : 'Closure rationale'}
                value={body}
                onChange={(event) => setBody(event.target.value)}
                multiline
                minRows={3}
                helperText={action === 'closure' ? 'Enter at least 20 characters.' : undefined}
                slotProps={{ htmlInput: { maxLength: action === 'note' ? 4000 : 2000 } }}
                disabled={posting.isPending}
              />
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button disabled={posting.isPending} onClick={close}>
            Cancel
          </Button>
          <Button type="submit" disabled={posting.isPending || !valid} variant="contained">
            {posting.isPending ? 'Saving…' : label}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
