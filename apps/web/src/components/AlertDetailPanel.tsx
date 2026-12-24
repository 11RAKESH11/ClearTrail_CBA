import { formatPaise, type RiskLevel } from '@cleartrail/core';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  Button,
  Chip,
  MenuItem,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
  useMediaQuery,
} from '@mui/material';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import {
  ALERT_STATUSES,
  DISPOSITIONS,
  istDate,
  type AlertDetail,
  type AlertEvaluation,
  type AlertRuleResult,
  type AlertStatus,
  useAlertAssignees,
} from '../api/alerts';
import { api, ApiError } from '../api/client';
import type { SeenWarning } from '../api/paymentWarnings';
import { useUser } from '../auth/AuthProvider';
import { AlertSummary } from './AlertSummary';
import { RestrictionRequestForm } from './RestrictionRequestForm';
import { Reference } from './Page';
import { PayerWasWarned } from './PaymentWarning';
import { ReportedPayment } from './ReportedPayment';
import { UiIcon } from './UiIcon';
import { UnusualScore } from './UnusualScore';
import { digits } from '../theme';

function transactionLabel(type: string) {
  return type.charAt(0) + type.slice(1).toLowerCase();
}

const levelColors: Record<RiskLevel, { bgcolor: string; color: string; dot: string }> = {
  LOW: { bgcolor: '#f2f4f7', color: '#000000', dot: '#98a2b3' },
  MEDIUM: { bgcolor: '#fef7dc', color: '#7a4d05', dot: '#e0a92e' },
  HIGH: { bgcolor: '#fff0e5', color: '#9a3b0a', dot: '#e8702a' },
  CRITICAL: { bgcolor: '#fdecea', color: '#a61b12', dot: '#d92d20' },
};

export function AlertLevel({ level }: { level: RiskLevel }) {
  const { dot, ...colors } = levelColors[level];
  return (
    <Chip
      size="small"
      sx={colors}
      label={
        <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
          <Box
            component="span"
            aria-hidden
            sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: dot }}
          />
          {level[0] + level.slice(1).toLowerCase()}
        </Box>
      }
    />
  );
}

const statusColors: Record<AlertStatus, { bgcolor: string; color: string }> = {
  NEW: { bgcolor: 'primary.light', color: 'primary.dark' },
  IN_REVIEW: { bgcolor: '#e6f3fb', color: '#175c87' },
  PENDING_APPROVAL: { bgcolor: '#fef7dc', color: '#7a4d05' },
  ESCALATED: { bgcolor: '#1f2430', color: '#ffffff' },
  CLOSED: { bgcolor: '#f2f4f7', color: '#000000' },
};

export function AlertStatusChip({ status }: { status: AlertStatus }) {
  return <Chip size="small" label={ALERT_STATUSES[status]} sx={statusColors[status]} />;
}

const segmentColors = ['#5226cf', '#8a63ff', '#a98cff', '#cbb9ff'];

function readableValue(key: string, value: unknown): string {
  if (value === null || value === undefined) return 'Unavailable';
  if (Array.isArray(value))
    return value.map((item) => readableValue(key, item)).join(', ') || 'None';
  if (typeof value === 'number' && /Paise$/.test(key) && Number.isSafeInteger(value)) {
    return formatPaise(value);
  }
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function fieldLabel(key: string) {
  const words = key
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/ Paise$/, '')
    .toLowerCase();
  return words[0]?.toUpperCase() + words.slice(1);
}

function RuleFields({ title, values }: { title: string; values: Record<string, unknown> }) {
  return (
    <Box sx={{ flex: 1, minWidth: 0 }}>
      <Typography variant="caption" color="text.secondary" component="h4" sx={{ m: 0 }}>
        {title}
      </Typography>
      {Object.keys(values).length === 0 && <Typography variant="body2">None recorded</Typography>}
      <Box component="dl" sx={{ m: 0, mt: 0.5 }}>
        {Object.entries(values).map(([key, value]) => (
          <Stack key={key} direction="row" justifyContent="space-between" gap={2} sx={{ py: 0.25 }}>
            <Typography component="dt" variant="body2">
              {fieldLabel(key)}
            </Typography>
            <Typography
              component="dd"
              variant="body2"
              sx={{ m: 0, fontWeight: 600, textAlign: 'right', overflowWrap: 'anywhere' }}
            >
              {readableValue(key, value)}
            </Typography>
          </Stack>
        ))}
      </Box>
    </Box>
  );
}

function RuleEvidence({ rule, color }: { rule: AlertRuleResult; color?: string }) {
  return (
    <Accordion
      disableGutters
      variant="elevation"
      elevation={0}
      sx={{
        borderTop: 1,
        borderColor: 'divider',
        '&&': { borderRadius: 0 },
        '&::before': { display: 'none' },
      }}
    >
      <AccordionSummary
        expandIcon={<UiIcon name="chevronDown" sx={{ fontSize: 18 }} />}
        sx={{ px: 2.5 }}
      >
        <Stack direction="row" spacing={1.25} alignItems="center" sx={{ width: '100%', pr: 1.5 }}>
          {color && (
            <Box
              aria-hidden
              sx={{ width: 9, height: 9, borderRadius: '2px', bgcolor: color, flexShrink: 0 }}
            />
          )}
          <Typography variant="body2" sx={{ fontWeight: rule.matched ? 600 : 500, flex: 1 }}>
            {rule.name}{' '}
            <Typography component="span" variant="caption" color="text.secondary">
              {rule.code} · version {rule.version}
            </Typography>
          </Typography>
          <Typography
            variant="body2"
            color={rule.matched ? 'text.primary' : 'text.secondary'}
            sx={{ fontWeight: rule.matched ? 600 : 400, whiteSpace: 'nowrap' }}
          >
            {rule.matched ? `+${rule.points} points` : 'No match'}
          </Typography>
        </Stack>
      </AccordionSummary>
      <AccordionDetails sx={{ px: 2.5, pb: 2.5, pt: 0 }}>
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary">
            {rule.description}
          </Typography>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            gap={{ xs: 2, sm: 4 }}
            sx={{ bgcolor: '#f9fafb', borderRadius: 1, p: 2 }}
          >
            <RuleFields title="Observed" values={rule.observed} />
            <RuleFields title="Threshold" values={rule.threshold} />
          </Stack>
          {rule.matched && (rule.floor || rule.policy === 'ALWAYS') && (
            <Typography variant="body2">
              {rule.policy === 'ALWAYS' && 'This rule raises an alert whenever it matches. '}
              {rule.floor && `It sets the level to at least ${rule.floor.toLowerCase()}.`}
            </Typography>
          )}
          {rule.matched && rule.checklist.length > 0 && (
            <Box>
              <Typography variant="body2" component="h4" sx={{ m: 0, fontWeight: 600 }}>
                Review checklist
              </Typography>
              <Typography component="ul" variant="body2" sx={{ pl: 2.5, my: 0.5 }}>
                {rule.checklist.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </Typography>
            </Box>
          )}
          {rule.contributingTransactionIds.length > 0 && (
            <Box>
              <Typography variant="body2" component="h4" sx={{ m: 0, fontWeight: 600 }}>
                Contributing transactions
              </Typography>
              {rule.contributingTransactionIds.map((id) => (
                <Typography
                  key={id}
                  component="code"
                  variant="caption"
                  color="text.secondary"
                  sx={{ display: 'block', overflowWrap: 'anywhere' }}
                >
                  {id}
                </Typography>
              ))}
            </Box>
          )}
        </Stack>
      </AccordionDetails>
    </Accordion>
  );
}

function EvaluationEvidence({
  evaluation,
  rules,
  warning,
}: {
  evaluation: AlertEvaluation;
  rules: AlertRuleResult[];
  warning: SeenWarning | undefined;
}) {
  const [showAll, setShowAll] = useState(false);
  const band =
    evaluation.score <= 30
      ? 'LOW'
      : evaluation.score <= 60
        ? 'MEDIUM'
        : evaluation.score <= 80
          ? 'HIGH'
          : 'CRITICAL';
  const filtered = rules.filter((rule) => rule.evaluationId === evaluation.id);
  const matched = filtered.filter((rule) => rule.matched);
  const unmatched = filtered.filter((rule) => !rule.matched);
  const scale = Math.max(100, evaluation.rawPoints);
  const colorAt = (index: number) => segmentColors[Math.min(index, segmentColors.length - 1)];
  return (
    <Paper sx={{ overflow: 'hidden' }}>
      <Box sx={{ p: 2.5 }}>
        <Stack direction="row" justifyContent="space-between" gap={2}>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="body2" color="text.secondary">
              {transactionLabel(evaluation.transactionType)} ·{' '}
              {istDate.format(new Date(evaluation.postedAt))} IST
            </Typography>
            <Typography
              component="h3"
              sx={{
                ...digits,
                m: 0,
                fontSize: '1.5rem',
                fontWeight: 600,
                letterSpacing: '-0.025em',
              }}
            >
              {formatPaise(evaluation.amountPaise)}
            </Typography>
          </Box>
          <Stack alignItems="end" spacing={0.5}>
            <AlertLevel level={evaluation.level} />
            <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>
              Score {evaluation.score} of 100
            </Typography>
          </Stack>
        </Stack>
        <Box
          aria-hidden
          sx={{
            display: 'flex',
            gap: '2px',
            height: 8,
            mt: 2,
            borderRadius: 1,
            overflow: 'hidden',
            bgcolor: '#eceef2',
          }}
        >
          {matched.map((rule, index) => (
            <Box
              key={rule.code}
              sx={{ width: `${(rule.points / scale) * 100}%`, bgcolor: colorAt(index) }}
            />
          ))}
          {evaluation.contextPoints > 0 && (
            <Box
              sx={{ width: `${(evaluation.contextPoints / scale) * 100}%`, bgcolor: '#98a2b3' }}
            />
          )}
        </Box>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
          {evaluation.rawPoints - evaluation.contextPoints} points from rules and{' '}
          {evaluation.contextPoints} from customer context. Customer rating{' '}
          {evaluation.riskContext.risk?.toLowerCase() ?? 'unavailable'}.
          {evaluation.level !== band &&
            evaluation.floor &&
            ` A matched rule raised the level from ${band.toLowerCase()} to ${evaluation.level.toLowerCase()}.`}
        </Typography>
        {warning && <PayerWasWarned warning={warning} amountPaise={evaluation.amountPaise} />}
      </Box>
      {matched.map((rule, index) => (
        <RuleEvidence key={rule.code} rule={rule} color={colorAt(index)} />
      ))}
      {showAll && unmatched.map((rule) => <RuleEvidence key={rule.code} rule={rule} />)}
      <Stack
        direction="row"
        justifyContent="space-between"
        alignItems="center"
        flexWrap="wrap"
        gap={1}
        sx={{ borderTop: 1, borderColor: 'divider', px: 2.5, py: 1 }}
      >
        <Typography variant="caption" color="text.secondary">
          Transaction <Reference id={evaluation.transactionId} /> · Engine{' '}
          {evaluation.engineVersion}
        </Typography>
        {unmatched.length > 0 && (
          <Button size="small" aria-expanded={showAll} onClick={() => setShowAll((all) => !all)}>
            {showAll
              ? 'Hide rules that did not match'
              : `Show ${unmatched.length} ${unmatched.length === 1 ? 'rule' : 'rules'} that did not match`}
          </Button>
        )}
      </Stack>
    </Paper>
  );
}

function TransactionTimeline({
  rows,
  truncated,
}: {
  rows: AlertDetail['timeline'];
  truncated: boolean;
}) {
  const compact = useMediaQuery('(max-width:599px)');
  if (!rows.length) return null;
  return (
    <Stack spacing={1}>
      <Typography variant="h2">Transaction timeline</Typography>
      {truncated && (
        <Typography color="text.secondary">
          Showing the 100 most recent transactions. Rule evidence includes the contributing
          references.
        </Typography>
      )}
      {compact ? (
        <Paper>
          <Box
            component="ol"
            aria-label="Transaction timeline"
            sx={{ listStyle: 'none', m: 0, p: 0 }}
          >
            {rows.map((row) => (
              <Stack
                key={row.id}
                component="li"
                spacing={0.5}
                sx={{ p: 1.75, '& + &': { borderTop: '1px solid', borderColor: 'divider' } }}
              >
                <Stack
                  direction="row"
                  justifyContent="space-between"
                  spacing={1}
                  sx={{ flexWrap: 'wrap' }}
                  useFlexGap
                >
                  <Typography fontWeight={600}>{transactionLabel(row.type)}</Typography>
                  <Typography fontWeight={600} sx={digits}>
                    {formatPaise(row.amountPaise)}
                  </Typography>
                </Stack>
                <Typography variant="body2" color="text.secondary">
                  {istDate.format(new Date(row.postedAt))} IST
                </Typography>
                <Typography
                  variant="caption"
                  color="text.secondary"
                  sx={{ overflowWrap: 'anywhere' }}
                >
                  Reference <Reference id={row.id} />
                </Typography>
              </Stack>
            ))}
          </Box>
        </Paper>
      ) : (
        <TableContainer
          component={Paper}
          tabIndex={0}
          role="region"
          aria-label="Transaction timeline results"
        >
          <Table aria-label="Transaction timeline">
            <TableHead>
              <TableRow>
                <TableCell>Posted (IST)</TableCell>
                <TableCell>Type</TableCell>
                <TableCell align="right">Amount</TableCell>
                <TableCell>Reference</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>{istDate.format(new Date(row.postedAt))}</TableCell>
                  <TableCell>{transactionLabel(row.type)}</TableCell>
                  <TableCell align="right">{formatPaise(row.amountPaise)}</TableCell>
                  <TableCell>
                    <Reference id={row.id} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Stack>
  );
}

function ReplayAlert({ alertId }: { alertId: string }) {
  const user = useUser();
  const replay = useQuery({
    queryKey: ['alert-replay', user.id, alertId],
    queryFn: () =>
      api<{
        match: boolean;
        differences: { evaluationId: string; field: string; stored: unknown; replayed: unknown }[];
      }>(`/alerts/${alertId}/replay`),
    enabled: false,
  });
  return (
    <Stack spacing={1}>
      <Button
        variant="outlined"
        fullWidth
        onClick={() => void replay.refetch()}
        disabled={replay.isFetching}
      >
        {replay.isFetching ? 'Replaying…' : 'Replay alert evaluation'}
      </Button>
      {replay.isError && (
        <Alert severity="error">
          {replay.error instanceof ApiError
            ? replay.error.message
            : 'Could not replay the evaluation.'}
        </Alert>
      )}
      {replay.data?.match && (
        <Alert severity="success">Replay matches the stored evaluation.</Alert>
      )}
      {replay.data && !replay.data.match && (
        <Alert severity="warning">
          <Typography>Replay found {replay.data.differences.length} differences.</Typography>
          <Typography component="ul" sx={{ mt: 1, mb: 0, pl: 2 }}>
            {replay.data.differences.map(({ evaluationId, field, stored, replayed }, index) => (
              <li key={`${evaluationId}-${field}-${index}`}>
                {field} · Stored {readableValue(field, stored)} · Replayed{' '}
                {readableValue(field, replayed)}
              </li>
            ))}
          </Typography>
        </Alert>
      )}
    </Stack>
  );
}

export function AlertDetailPanel({
  detail,
  onChanged,
  onBack,
  onOpenAlert,
}: {
  detail: AlertDetail;
  onChanged(): void;
  onBack(): void;
  onOpenAlert(id: string): void;
}) {
  const user = useUser();
  const { alert, accounts } = detail;
  const supervisor = user.role === 'SUPERVISOR';
  const assignable =
    alert.status === 'NEW' ||
    alert.status === 'IN_REVIEW' ||
    (supervisor && alert.status === 'ESCALATED');
  const assignees = useAlertAssignees(supervisor && assignable);
  const [assigneeId, setAssigneeId] = useState(alert.assigneeId ?? '');
  const [restrictionOpen, setRestrictionOpen] = useState(false);
  const [disposition, setDisposition] = useState<'FALSE_POSITIVE' | 'INCONCLUSIVE'>(
    'FALSE_POSITIVE',
  );
  const [rationale, setRationale] = useState('');
  const [notice, setNotice] = useState('');
  const approvalRequired = alert.level === 'HIGH' || alert.level === 'CRITICAL';
  const canClose =
    user.role === 'INVESTIGATOR' && alert.status === 'IN_REVIEW' && alert.assigneeId === user.id;
  const canEscalate =
    canClose || (supervisor && alert.status === 'IN_REVIEW' && Boolean(alert.assigneeId));

  const assign = useMutation({
    mutationFn: (id: string) =>
      api(`/alerts/${alert.id}/assign`, {
        method: 'POST',
        body: { assigneeId: id, version: alert.version },
      }),
    onSuccess: () => {
      setNotice('Alert assigned.');
      onChanged();
    },
  });
  const dispose = useMutation({
    mutationFn: () =>
      api(`/alerts/${alert.id}/disposition`, {
        method: 'POST',
        body: { disposition, rationale, version: alert.version },
      }),
    onSuccess: () => {
      setNotice(approvalRequired ? 'Disposition sent for approval.' : 'Alert closed.');
      setRationale('');
      onChanged();
    },
  });
  const actionError = assign.error ?? dispose.error;

  function submitDisposition(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (rationale.trim().length >= 20) dispose.mutate();
  }

  const facts = [
    ['Status', <AlertStatusChip key="status" status={alert.status} />],
    ['Assignee', alert.assigneeName ?? 'Unassigned'],
    ['Opened', `${istDate.format(new Date(alert.createdAt))} IST`],
    ...(alert.closedAt ? [['Closed', `${istDate.format(new Date(alert.closedAt))} IST`]] : []),
  ] as const;

  return (
    <Stack spacing={2.5}>
      <Box>
        <Button
          onClick={onBack}
          size="small"
          color="inherit"
          startIcon={<UiIcon name="arrowRight" sx={{ transform: 'rotate(180deg)' }} />}
          sx={{ color: 'text.secondary', ml: -0.75, mb: 1 }}
        >
          Back to queue
        </Button>
        <Stack
          direction={{ xs: 'column', md: 'row' }}
          justifyContent="space-between"
          alignItems={{ md: 'center' }}
          gap={2}
        >
          <Stack direction="row" alignItems="center" flexWrap="wrap" gap={1.25}>
            <Typography variant="h1">{alert.customerName}</Typography>
            <AlertLevel level={alert.level} />
            <Typography color="text.secondary" variant="body2">
              Alert score {alert.score}
            </Typography>
          </Stack>
          <Stack direction="row" flexWrap="wrap" gap={1}>
            <Button
              component={Link}
              to={`/customers?customerId=${alert.customerId}`}
              variant="outlined"
            >
              View customer
            </Button>
            {accounts.length > 0 && (
              <Button variant="outlined" onClick={() => setRestrictionOpen(true)}>
                Request restriction
              </Button>
            )}
            {detail.relatedCase && (
              <Button
                component={Link}
                to={`/cases?caseId=${detail.relatedCase.id}`}
                variant="outlined"
              >
                View case {detail.relatedCase.number}
              </Button>
            )}
            {canEscalate && (
              <Button component={Link} to={`/cases?alert=${alert.id}`} variant="contained">
                Escalate to case
              </Button>
            )}
            {assignable && !supervisor && !alert.assigneeId && (
              <Button
                variant="contained"
                disabled={assign.isPending}
                onClick={() => assign.mutate(user.id)}
              >
                Claim alert
              </Button>
            )}
          </Stack>
        </Stack>
      </Box>
      {notice && <Alert severity="success">{notice}</Alert>}
      {actionError && (
        <Alert
          severity="error"
          action={
            actionError instanceof ApiError && actionError.status === 409 ? (
              <Button
                onClick={() => {
                  assign.reset();
                  dispose.reset();
                  onChanged();
                }}
              >
                Reload
              </Button>
            ) : undefined
          }
        >
          {actionError instanceof ApiError ? actionError.message : 'Could not save the alert.'}
        </Alert>
      )}
      <Box
        sx={{
          display: 'grid',
          gap: 2.5,
          alignItems: 'start',
          gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) 320px' },
        }}
      >
        <Stack spacing={2.5} sx={{ minWidth: 0 }}>
          <Stack spacing={1.25}>
            <Typography variant="h2">Why this was flagged</Typography>
            {detail.reports.map((report) => (
              <Paper key={report.id} sx={{ p: 2.5 }}>
                <ReportedPayment report={report} onChanged={onChanged} />
              </Paper>
            ))}
            {!detail.evaluations.length && !detail.reports.length && (
              <Typography>No evaluations attached.</Typography>
            )}
            <AlertSummary detail={detail} />
            {detail.evaluations.map((evaluation) => (
              <EvaluationEvidence
                key={evaluation.id}
                evaluation={evaluation}
                rules={detail.results}
                warning={detail.warnings.find(
                  ({ transactionId }) => transactionId === evaluation.transactionId,
                )}
              />
            ))}
          </Stack>
          <TransactionTimeline rows={detail.timeline} truncated={detail.timelineTruncated} />
        </Stack>
        <Stack spacing={2.5} sx={{ minWidth: 0 }}>
          <Paper sx={{ p: 2.5 }}>
            <Stack spacing={2}>
              <Typography variant="h2">Details</Typography>
              <Box component="dl" sx={{ m: 0 }}>
                {facts.map(([label, value]) => (
                  <Stack
                    key={label}
                    direction="row"
                    justifyContent="space-between"
                    alignItems="center"
                    gap={2}
                    sx={{ py: 0.75 }}
                  >
                    <Typography component="dt" variant="body2" color="text.secondary">
                      {label}
                    </Typography>
                    <Typography component="dd" variant="body2" sx={{ m: 0, textAlign: 'right' }}>
                      {value}
                    </Typography>
                  </Stack>
                ))}
              </Box>
              {alert.disposition && (
                <Typography>
                  Disposition {DISPOSITIONS[alert.disposition]}
                  {alert.rationale && ` · ${alert.rationale}`}
                </Typography>
              )}
              {detail.latestDisposition?.status === 'PENDING' && (
                <Typography>Proposed rationale {detail.latestDisposition.reason}</Typography>
              )}
              {detail.latestDisposition?.decisionReason &&
                (detail.latestDisposition.status === 'RETURNED' ||
                  detail.latestDisposition.status === 'CANCELLED') && (
                  <Alert severity="info">{detail.latestDisposition.decisionReason}</Alert>
                )}
              {supervisor && assignable && (
                <Stack spacing={1.25}>
                  <TextField
                    select
                    label="Assign to investigator"
                    value={assigneeId}
                    onChange={(event) => setAssigneeId(event.target.value)}
                    disabled={assignees.isPending || assign.isPending}
                  >
                    <MenuItem value="">Select investigator</MenuItem>
                    {alert.assigneeId &&
                      !assignees.data?.items.some(({ id }) => id === alert.assigneeId) && (
                        <MenuItem value={alert.assigneeId} disabled>
                          {alert.assigneeName}
                        </MenuItem>
                      )}
                    {assignees.data?.items.map(({ id, fullName }) => (
                      <MenuItem key={id} value={id}>
                        {fullName}
                      </MenuItem>
                    ))}
                  </TextField>
                  <Button
                    variant="contained"
                    onClick={() => assign.mutate(assigneeId)}
                    disabled={!assigneeId || assigneeId === alert.assigneeId || assign.isPending}
                  >
                    Save assignment
                  </Button>
                </Stack>
              )}
              {assignees.isError && (
                <Alert
                  severity="error"
                  action={<Button onClick={() => void assignees.refetch()}>Retry</Button>}
                >
                  Could not load investigators.
                </Alert>
              )}
              {detail.evaluations.length > 0 && <ReplayAlert alertId={alert.id} />}
            </Stack>
          </Paper>
          <UnusualScore unusual={alert.unusual} />
          {canClose && (
            <Paper sx={{ p: 2.5 }}>
              <Stack component="form" onSubmit={submitDisposition} spacing={2}>
                <Typography variant="h2">Record disposition</Typography>
                <TextField
                  select
                  label="Disposition"
                  value={disposition}
                  onChange={(event) => setDisposition(event.target.value as typeof disposition)}
                  disabled={dispose.isPending}
                >
                  <MenuItem value="FALSE_POSITIVE">False positive</MenuItem>
                  <MenuItem value="INCONCLUSIVE">Inconclusive</MenuItem>
                </TextField>
                <TextField
                  label="Rationale"
                  value={rationale}
                  onChange={(event) => setRationale(event.target.value)}
                  disabled={dispose.isPending}
                  helperText="Enter at least 20 characters."
                  multiline
                  minRows={3}
                  slotProps={{ htmlInput: { maxLength: 2000 } }}
                />
                <Button
                  type="submit"
                  variant="contained"
                  disabled={rationale.trim().length < 20 || dispose.isPending}
                >
                  {approvalRequired ? 'Send for approval' : 'Close alert'}
                </Button>
              </Stack>
            </Paper>
          )}
          {detail.related.length > 0 && (
            <Stack spacing={1}>
              <Typography variant="h2">Related alerts</Typography>
              {detail.related.map((item) => (
                <Button
                  key={item.id}
                  variant="outlined"
                  sx={{ justifyContent: 'start', flexWrap: 'wrap', gap: 1, fontWeight: 500 }}
                  onClick={() => onOpenAlert(item.id)}
                >
                  <AlertLevel level={item.level} />
                  <AlertStatusChip status={item.status} />
                  {istDate.format(new Date(item.createdAt))} IST
                </Button>
              ))}
            </Stack>
          )}
        </Stack>
      </Box>
      {restrictionOpen && (
        <RestrictionRequestForm
          accounts={accounts}
          alertId={alert.id}
          onClose={() => setRestrictionOpen(false)}
        />
      )}
    </Stack>
  );
}
