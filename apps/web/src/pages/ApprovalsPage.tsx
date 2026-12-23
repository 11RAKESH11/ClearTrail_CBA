import { formatPaise, PAYMENT_REPORT_STATEMENTS } from '@cleartrail/core';
import {
  Alert,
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
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import {
  DISPOSITIONS,
  istDate,
  RESTRICTION_STATES,
  type Disposition,
  type RestrictionState,
} from '../api/alerts';
import { APPROVAL_KINDS, type ApprovalKind } from '../api/approvals';
import { api, ApiError } from '../api/client';
import type { ReportedPayment } from '../api/paymentReports';
import { parameterLabel, parameterValue } from '../api/ruleParameters';
import { useUser } from '../auth/AuthProvider';
import { EmptyState, PageHeader, StatusChip, StatusTabs } from '../components/Page';

const STATUSES = {
  PENDING: 'Pending',
  APPROVED: 'Approved',
  RETURNED: 'Returned',
  CANCELLED: 'Cancelled',
} as const;

interface Approval {
  id: string;
  kind: ApprovalKind;
  status: keyof typeof STATUSES;
  resourceId: string;
  accountNumber: string | null;
  requestedBy: string;
  requesterName: string;
  deciderName: string | null;
  version: number;
  reason: string;
  decisionReason: string | null;
  createdAt: string;
  decidedAt: string | null;
  payload: Record<string, unknown>;
  /** What the customer reported. Set for refunds only. */
  report: ReportedPayment | null;
}

const statusTones = {
  PENDING: 'warning',
  APPROVED: 'success',
  RETURNED: 'danger',
  CANCELLED: 'neutral',
} as const;
const statusTabs = [...Object.entries(STATUSES), ['', 'All']] as [string, string][];

const settingLabels: Record<string, string> = {
  points: 'Points',
  floor: 'Severity floor',
  policy: 'Alert policy',
  enabled: 'Enabled',
};

function settingValue(value: unknown) {
  if (value === null || value === undefined) return 'None';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') return String(value);
  const words = String(value).replaceAll('_', ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Flattens a rule version into the rows a supervisor compares. */
function ruleSettings(value: unknown) {
  const rows = new Map<string, string>();
  if (typeof value !== 'object' || value === null) return rows;
  for (const [key, setting] of Object.entries(value)) {
    if (key === 'version') continue;
    if (key === 'params' && typeof setting === 'object' && setting !== null) {
      for (const [name, parameter] of Object.entries(setting)) {
        rows.set(
          parameterLabel(name),
          typeof parameter === 'number' ? parameterValue(name, parameter) : settingValue(parameter),
        );
      }
    } else rows.set(settingLabels[key] ?? key, settingValue(setting));
  }
  return rows;
}

function RuleComparison({ before, target }: { before: unknown; target: unknown }) {
  const current = ruleSettings(before);
  const proposed = ruleSettings(target);
  return (
    <TableContainer sx={{ border: 1, borderColor: 'divider', borderRadius: 1 }}>
      <Table
        size="small"
        aria-label="Rule changes"
        sx={{ '& .MuiTableCell-root': { px: { xs: 1, sm: 2 } } }}
      >
        <TableHead>
          <TableRow>
            <TableCell>Setting</TableCell>
            <TableCell align="right">Current</TableCell>
            <TableCell align="right">Proposed</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {[...new Set([...current.keys(), ...proposed.keys()])].map((name) => {
            const changed = current.get(name) !== proposed.get(name);
            return (
              <TableRow key={name} sx={changed ? { bgcolor: 'primary.light' } : undefined}>
                <TableCell component="th" scope="row">
                  {name}
                </TableCell>
                <TableCell align="right">{current.get(name) ?? '—'}</TableCell>
                <TableCell align="right" sx={{ fontWeight: changed ? 600 : 400 }}>
                  {proposed.get(name) ?? '—'}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

/** Links to the alert and the case that a request was made from. */
function RelatedLinks({ payload: { alertId, caseId } }: { payload: Approval['payload'] }) {
  return (
    <>
      {typeof alertId === 'string' && (
        <>
          {' · '}
          <MuiLink component={Link} to={`/alerts?alertId=${alertId}`}>
            View alert
          </MuiLink>
        </>
      )}
      {typeof caseId === 'string' && (
        <>
          {' · '}
          <MuiLink component={Link} to={`/cases?caseId=${caseId}`}>
            View case
          </MuiLink>
        </>
      )}
    </>
  );
}

/** A refund moves money, so this shows both sides of it and what the customer said. */
function RefundTarget({ item: { payload, report, status } }: { item: Approval }) {
  const account = report?.receiver.account;
  return (
    <Stack spacing={0.5}>
      <Typography>
        {formatPaise(Number(payload.amountPaise))}
        {account &&
          ` from ${account.holder.name} ${account.number} to ${report.sender.name} ${report.payment.fromAccount}`}
        <RelatedLinks payload={payload} />
      </Typography>
      {account && (
        <Typography variant="body2">
          The payment: {formatPaise(report.payment.amountPaise)} on{' '}
          {istDate.format(new Date(report.payment.postedAt))} IST. {report.sender.name} says “
          {PAYMENT_REPORT_STATEMENTS[report.reason]}”.
        </Typography>
      )}
      {account && status === 'PENDING' && (
        <Typography variant="body2">
          Left in {account.holder.name}’s account: {formatPaise(account.balancePaise)} ·{' '}
          {RESTRICTION_STATES[account.restriction]}
          {account.otherReports > 0 &&
            ` · Other reported payments into this account: ${account.otherReports}`}
        </Typography>
      )}
    </Stack>
  );
}

function ApprovalTarget({ item }: { item: Approval }) {
  switch (item.kind) {
    case 'ALERT_DISPOSITION':
      return (
        <Typography>
          Proposed disposition {DISPOSITIONS[item.payload.disposition as Disposition]} ·{' '}
          <MuiLink component={Link} to={`/alerts?alertId=${item.resourceId}`}>
            View alert
          </MuiLink>
        </Typography>
      );
    case 'ACCOUNT_RESTRICTION':
      return (
        <Typography>
          {item.accountNumber && `Account ${item.accountNumber} · `}
          {RESTRICTION_STATES[item.payload.before as RestrictionState]} to{' '}
          {RESTRICTION_STATES[item.payload.target as RestrictionState]}
          <RelatedLinks payload={item.payload} />
        </Typography>
      );
    case 'PAYMENT_REFUND':
      return <RefundTarget item={item} />;
    case 'CASE_CLOSURE':
      return (
        <Typography>
          Proposed outcome{' '}
          {String(item.payload.outcome ?? '')
            .replaceAll('_', ' ')
            .toLowerCase()}{' '}
          ·{' '}
          <MuiLink component={Link} to={`/cases?caseId=${item.resourceId}`}>
            View case
          </MuiLink>
        </Typography>
      );
    case 'RULE_ACTIVATION':
      return (
        <Stack spacing={1}>
          <Typography>
            {String(item.payload.ruleCode ?? '')} {String(item.payload.ruleName ?? '')}
          </Typography>
          <RuleComparison before={item.payload.before} target={item.payload.target} />
          {typeof item.payload.backtestId === 'string' && (
            <Button
              component={Link}
              to={`/rule-lab?runId=${item.payload.backtestId}`}
              sx={{ alignSelf: 'flex-start' }}
            >
              View completed backtest
            </Button>
          )}
        </Stack>
      );
    case 'RISK_OVERRIDE':
      return (
        <Typography>
          Rating {String(item.payload.before ?? '')} to {String(item.payload.rating ?? '')} ·{' '}
          <MuiLink component={Link} to={`/customers?customerId=${item.resourceId}`}>
            View customer
          </MuiLink>
        </Typography>
      );
  }
}

function DecideApproval({
  item,
  decision,
  onClose,
  onChanged,
}: {
  item: Approval;
  decision: 'APPROVE' | 'RETURN';
  onClose(): void;
  onChanged(): void;
}) {
  const [reason, setReason] = useState('');
  const returning = decision === 'RETURN';
  const save = useMutation({
    mutationFn: () =>
      api(`/approvals/${item.id}/decision`, {
        method: 'POST',
        body: { decision, version: item.version, reason: reason.trim() },
      }),
    onSuccess: onChanged,
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!returning || reason.trim()) save.mutate();
  }

  return (
    <Dialog open onClose={save.isPending ? undefined : onClose} fullWidth maxWidth="sm">
      <Stack component="form" onSubmit={submit}>
        <DialogTitle>{returning ? 'Return request' : 'Approve request'}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Typography>
              {APPROVAL_KINDS[item.kind]} requested by {item.requesterName}
            </Typography>
            <ApprovalTarget item={item} />
            <TextField
              label={returning ? 'Reason for return' : 'Decision note'}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              multiline
              required={returning}
              minRows={3}
              disabled={save.isPending}
              slotProps={{ htmlInput: { maxLength: 2000 } }}
            />
            {save.isError && (
              <Alert
                severity="error"
                action={
                  save.error instanceof ApiError && save.error.status === 409 ? (
                    <Button onClick={onChanged}>Reload requests</Button>
                  ) : undefined
                }
              >
                {save.error instanceof ApiError
                  ? save.error.message
                  : 'Could not save the decision.'}
              </Alert>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button disabled={save.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="contained"
            disabled={save.isPending || (returning && !reason.trim())}
          >
            {save.isPending ? 'Saving…' : returning ? 'Return request' : 'Approve request'}
          </Button>
        </DialogActions>
      </Stack>
    </Dialog>
  );
}

export function ApprovalsPage() {
  const user = useUser();
  const queryClient = useQueryClient();
  const [kind, setKind] = useState('');
  const [status, setStatus] = useState('PENDING');
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState<{ item: Approval; decision: 'APPROVE' | 'RETURN' } | null>(
    null,
  );

  const params = new URLSearchParams({ page: String(page + 1) });
  if (kind) params.set('kind', kind);
  if (status) params.set('status', status);
  const approvals = useQuery({
    queryKey: ['approvals', user.id, params.toString()],
    queryFn: () => api<{ items: Approval[]; total: number }>(`/approvals?${params}`),
    placeholderData: keepPreviousData,
  });
  function reload() {
    setEditing(null);
    setPage(0);
    void queryClient.invalidateQueries({ queryKey: ['approvals', user.id] });
  }

  return (
    <Stack spacing={2.5}>
      <PageHeader title="Approvals" description="Requests that need a second person to decide." />
      <Paper sx={{ minWidth: 0, overflow: 'hidden' }}>
        <StatusTabs
          label="Approval status"
          value={status}
          options={statusTabs}
          onChange={(value) => {
            setStatus(value);
            setPage(0);
          }}
        />
        <Box sx={{ px: 2, py: 1.5, borderBottom: 1, borderColor: 'divider' }}>
          <TextField
            select
            label="Request type"
            value={kind}
            onChange={(event) => {
              setKind(event.target.value);
              setPage(0);
            }}
            sx={{ maxWidth: 240 }}
          >
            <MenuItem value="">All request types</MenuItem>
            {Object.entries(APPROVAL_KINDS).map(([value, label]) => (
              <MenuItem key={value} value={value}>
                {label}
              </MenuItem>
            ))}
          </TextField>
        </Box>
        {approvals.isPending && (
          <Typography role="status" color="text.secondary" sx={{ p: 2.5 }}>
            Loading requests…
          </Typography>
        )}
        {approvals.isError && (
          <Alert
            severity="error"
            sx={{ m: 2 }}
            action={<Button onClick={() => void approvals.refetch()}>Retry</Button>}
          >
            {approvals.error instanceof ApiError
              ? approvals.error.message
              : 'Could not load approvals.'}
          </Alert>
        )}
        {approvals.data?.total === 0 && (
          <EmptyState>
            {status === 'PENDING' ? 'Nothing awaiting approval.' : 'No requests match.'}
          </EmptyState>
        )}
        {approvals.data?.items.map((item) => (
          <Box
            component="article"
            key={item.id}
            sx={{
              px: { xs: 2, sm: 2.5 },
              py: 2.5,
              '& + article': { borderTop: 1, borderColor: 'divider' },
            }}
          >
            <Stack
              direction={{ xs: 'column', md: 'row' }}
              justifyContent="space-between"
              gap={2}
              alignItems={{ md: 'start' }}
            >
              <Stack spacing={1} sx={{ minWidth: 0, flex: 1 }}>
                <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap">
                  <Typography variant="h2">{APPROVAL_KINDS[item.kind]}</Typography>
                  <StatusChip label={STATUSES[item.status]} tone={statusTones[item.status]} />
                </Stack>
                <ApprovalTarget item={item} />
                <Typography variant="body2" sx={{ overflowWrap: 'anywhere', maxWidth: '75ch' }}>
                  {item.reason}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  Requested by {item.requesterName} · {istDate.format(new Date(item.createdAt))} IST
                  {item.deciderName && ` · Decided by ${item.deciderName}`}
                </Typography>
                {item.decisionReason && (
                  <Typography variant="body2" color="text.secondary">
                    Decision note: {item.decisionReason}
                  </Typography>
                )}
              </Stack>
              {item.status === 'PENDING' &&
                (item.requestedBy === user.id ? (
                  <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 220 }}>
                    A different supervisor must decide this request.
                  </Typography>
                ) : (
                  <Stack direction="row" spacing={1}>
                    <Button
                      variant="outlined"
                      onClick={() => setEditing({ item, decision: 'RETURN' })}
                    >
                      Return
                    </Button>
                    <Button
                      variant="contained"
                      onClick={() => setEditing({ item, decision: 'APPROVE' })}
                    >
                      Approve
                    </Button>
                  </Stack>
                ))}
            </Stack>
          </Box>
        ))}
        {approvals.data && approvals.data.total > 0 && (
          <TablePagination
            component="div"
            count={approvals.data.total}
            page={Math.min(page, Math.ceil(approvals.data.total / 25) - 1)}
            rowsPerPage={25}
            rowsPerPageOptions={[]}
            onPageChange={(_event, nextPage) => setPage(nextPage)}
          />
        )}
      </Paper>
      {editing && (
        <DecideApproval {...editing} onClose={() => setEditing(null)} onChanged={reload} />
      )}
    </Stack>
  );
}
