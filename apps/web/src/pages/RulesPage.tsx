import {
  RISK_LEVELS,
  hasPermission,
  rupeesToPaise,
  type AlertPolicy,
  type RiskLevel,
} from '@cleartrail/core';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  ListItemButton,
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
} from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { api } from '../api/client';
import { parameterLabel, parameterValue, isAmountParameter } from '../api/ruleParameters';
import { useUser } from '../auth/AuthProvider';
import { EmptyState, PageHeader, Section, StatusChip, type Tone } from '../components/Page';

type VersionStatus = 'DRAFT' | 'PENDING_APPROVAL' | 'ACTIVE' | 'RETIRED' | 'REJECTED';

interface RuleVersion {
  id: string;
  version: number;
  baseVersion: number | null;
  params: Record<string, number>;
  points: number;
  floor: RiskLevel | null;
  policy: AlertPolicy;
  enabled: boolean;
  status: VersionStatus;
  authorId: string | null;
  createdAt: string;
}

interface Rule {
  id: string;
  code: string;
  name: string;
  description: string;
  activeVersion: RuleVersion | null;
}

const statusLabels: Record<VersionStatus, string> = {
  DRAFT: 'Draft',
  PENDING_APPROVAL: 'Awaiting approval',
  ACTIVE: 'Active',
  RETIRED: 'Retired',
  REJECTED: 'Returned',
};
const statusTones: Record<VersionStatus, Tone> = {
  DRAFT: 'accent',
  PENDING_APPROVAL: 'warning',
  ACTIVE: 'success',
  RETIRED: 'neutral',
  REJECTED: 'danger',
};
const levelLabels: Record<RiskLevel, string> = {
  LOW: 'Low',
  MEDIUM: 'Medium',
  HIGH: 'High',
  CRITICAL: 'Critical',
};
const policyLabels: Record<AlertPolicy, string> = {
  ALWAYS: 'Always alert',
  BY_SCORE: 'Alert by score',
};
const dateTime = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Kolkata',
});

export function RulesPage() {
  const user = useUser();
  const client = useQueryClient();
  const [ruleId, setRuleId] = useState('');
  const listKey = ['rules', user.id];
  const catalogue = useQuery({
    queryKey: listKey,
    queryFn: () => api<{ rules: Rule[] }>('/rules'),
  });
  const rule = catalogue.data?.rules.find((item) => item.id === ruleId) ?? catalogue.data?.rules[0];

  return (
    <Stack spacing={2.5}>
      <PageHeader
        title="Rules"
        description="The checks that decide which transactions raise alerts."
      >
        <Button
          variant="outlined"
          onClick={() => {
            void catalogue.refetch();
            void client.invalidateQueries({ queryKey: ['rule-versions', user.id] });
          }}
        >
          Refresh
        </Button>
      </PageHeader>
      {catalogue.isPending && <Typography role="status">Loading rules…</Typography>}
      {catalogue.isError && <Alert severity="error">{catalogue.error.message}</Alert>}
      {catalogue.data?.rules.length === 0 && (
        <Paper>
          <EmptyState>No rules are configured.</EmptyState>
        </Paper>
      )}
      {rule && (
        <Box
          sx={{
            display: 'grid',
            gap: 2.5,
            alignItems: 'start',
            gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: '300px minmax(0, 1fr)' },
          }}
        >
          <TextField
            select
            label="Monitoring rule"
            value={rule.id}
            onChange={(event) => setRuleId(event.target.value)}
            sx={{ display: { lg: 'none' } }}
          >
            {catalogue.data?.rules.map((item) => (
              <MenuItem key={item.id} value={item.id}>
                {item.code} · {item.name}
              </MenuItem>
            ))}
          </TextField>
          <Paper
            component="nav"
            aria-label="Monitoring rules"
            sx={{ display: { xs: 'none', lg: 'block' }, p: 1 }}
          >
            {catalogue.data?.rules.map((item) => (
              <ListItemButton
                key={item.id}
                component="button"
                type="button"
                selected={item.id === rule.id}
                aria-current={item.id === rule.id ? 'true' : undefined}
                onClick={() => setRuleId(item.id)}
                sx={{
                  width: '100%',
                  gap: 1.25,
                  py: 1,
                  px: 1.5,
                  textAlign: 'left',
                  '&.Mui-selected, &.Mui-selected:hover': { bgcolor: 'primary.light' },
                }}
              >
                <Typography variant="caption" color="text.secondary">
                  {item.code}
                </Typography>
                <Typography
                  variant="body2"
                  sx={{ flex: 1, fontWeight: item.id === rule.id ? 600 : 500 }}
                >
                  {item.name}
                </Typography>
                {!item.activeVersion?.enabled && (
                  <Typography variant="caption" color="text.secondary">
                    Off
                  </Typography>
                )}
              </ListItemButton>
            ))}
          </Paper>
          <Stack spacing={2.5} sx={{ minWidth: 0 }}>
            <RuleDetail
              key={rule.id}
              rule={rule}
              userId={user.id}
              canDraft={hasPermission(user.role, 'rules.draft')}
            />
          </Stack>
        </Box>
      )}
    </Stack>
  );
}

function RuleDetail({ rule, userId, canDraft }: { rule: Rule; userId: string; canDraft: boolean }) {
  const client = useQueryClient();
  const queryKey = ['rule-versions', userId, rule.id];
  const [creating, setCreating] = useState(false);
  const active = rule.activeVersion;
  const versions = useQuery({
    queryKey,
    queryFn: () => api<{ versions: RuleVersion[] }>(`/rules/${rule.id}/versions`),
  });
  const submit = useMutation({
    mutationFn: (versionId: string) =>
      api(`/rule-versions/${versionId}/submit`, { method: 'POST' }),
    onSuccess: () => client.invalidateQueries({ queryKey }),
  });

  return (
    <>
      <Section
        flush
        title={rule.name}
        description={rule.description}
        action={
          canDraft &&
          active && (
            <Button variant="contained" onClick={() => setCreating(true)} sx={{ flexShrink: 0 }}>
              Create draft
            </Button>
          )
        }
      >
        {active ? (
          <>
            <Stack direction="row" flexWrap="wrap" gap={1} sx={{ px: 2.5, py: 1.75 }}>
              <StatusChip
                label={active.enabled ? 'Enabled' : 'Disabled'}
                tone={active.enabled ? 'success' : 'neutral'}
              />
              <VersionSettings version={active} />
            </Stack>
            <ParameterList params={active.params} />
          </>
        ) : (
          <EmptyState>No active version.</EmptyState>
        )}
      </Section>
      {submit.isError && <Alert severity="error">{submit.error.message}</Alert>}
      {submit.isSuccess && (
        <Alert severity="success" role="status">
          Version submitted for supervisor approval.
        </Alert>
      )}
      <Section flush title="Version history">
        {versions.isPending && (
          <Typography role="status" color="text.secondary" sx={{ p: 2.5 }}>
            Loading version history…
          </Typography>
        )}
        {versions.isError && (
          <Alert severity="error" sx={{ m: 2 }}>
            {versions.error.message}
          </Alert>
        )}
        {versions.data?.versions.map((version) => (
          <Box
            component="details"
            key={version.id}
            sx={{ '& + details': { borderTop: 1, borderColor: 'divider' } }}
          >
            <Box component="summary" sx={{ cursor: 'pointer', px: 2.5, py: 1.5 }}>
              <Box
                component="span"
                sx={{
                  display: 'inline-flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  verticalAlign: 'top',
                  columnGap: 1.25,
                  maxWidth: 'calc(100% - 24px)',
                  ml: 0.5,
                }}
              >
                <Typography component="span" variant="body2" fontWeight={600}>
                  Version {version.version}
                </Typography>
                <StatusChip
                  label={statusLabels[version.status]}
                  tone={statusTones[version.status]}
                />
                <Typography component="span" variant="caption" color="text.secondary">
                  {dateTime.format(new Date(version.createdAt))} IST
                </Typography>
              </Box>
            </Box>
            <Stack direction="row" flexWrap="wrap" gap={1} sx={{ px: 2.5, pb: 1.5 }}>
              <StatusChip label={version.enabled ? 'Enabled' : 'Disabled'} />
              <VersionSettings version={version} />
              {version.baseVersion !== null && (
                <StatusChip label={`Based on version ${version.baseVersion}`} />
              )}
            </Stack>
            <ParameterList params={version.params} />
            {(version.status === 'DRAFT' || version.status === 'PENDING_APPROVAL') && (
              <Stack
                direction="row"
                flexWrap="wrap"
                gap={1}
                alignItems="center"
                sx={{ px: 2.5, py: 1.5, borderTop: 1, borderColor: 'divider' }}
              >
                <Button
                  component={Link}
                  to={`/rule-lab?ruleId=${rule.id}&versionId=${version.id}`}
                  variant="outlined"
                >
                  Backtest this version
                </Button>
                {canDraft &&
                  version.status === 'DRAFT' &&
                  version.authorId === userId &&
                  (active?.version === version.baseVersion ? (
                    <Button
                      disabled={submit.isPending}
                      variant="contained"
                      onClick={() => submit.mutate(version.id)}
                    >
                      Submit for approval
                    </Button>
                  ) : (
                    <Typography variant="body2" color="text.secondary">
                      Create a draft from the current active version to submit a change.
                    </Typography>
                  ))}
              </Stack>
            )}
          </Box>
        ))}
      </Section>
      {creating && active && (
        <DraftDialog
          rule={rule}
          active={active}
          onClose={() => setCreating(false)}
          onCreated={() => {
            setCreating(false);
            void client.invalidateQueries({ queryKey });
          }}
        />
      )}
    </>
  );
}

function VersionSettings({ version }: { version: RuleVersion }) {
  return (
    <>
      <StatusChip label={`${version.points} points`} />
      <StatusChip label={policyLabels[version.policy]} />
      {version.floor && (
        <StatusChip label={`At least ${levelLabels[version.floor].toLowerCase()}`} />
      )}
    </>
  );
}

function ParameterList({ params }: { params: Record<string, number> }) {
  return (
    <TableContainer>
      <Table size="small" aria-label="Rule parameters">
        <TableHead>
          <TableRow>
            <TableCell>Parameter</TableCell>
            <TableCell align="right">Value</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {Object.entries(params)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([key, value]) => (
              <TableRow key={key}>
                <TableCell component="th" scope="row">
                  {parameterLabel(key)}
                </TableCell>
                <TableCell align="right">{parameterValue(key, value)}</TableCell>
              </TableRow>
            ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

function DraftDialog({
  rule,
  active,
  onClose,
  onCreated,
}: {
  rule: Rule;
  active: RuleVersion;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [baseVersion] = useState(active.version);
  const [params, setParams] = useState(() =>
    Object.fromEntries(
      Object.entries(active.params).map(([key, value]) => [
        key,
        String(isAmountParameter(key) ? value / 100 : value),
      ]),
    ),
  );
  const [points, setPoints] = useState(String(active.points));
  const [floor, setFloor] = useState<RiskLevel | ''>(active.floor ?? '');
  const [policy, setPolicy] = useState<AlertPolicy>(active.policy);
  const [enabled, setEnabled] = useState(active.enabled);
  const create = useMutation({
    mutationFn: () =>
      api<RuleVersion>(`/rules/${rule.id}/versions`, {
        method: 'POST',
        body: {
          params: Object.fromEntries(
            Object.entries(params).map(([key, value]) => [
              key,
              isAmountParameter(key) ? rupeesToPaise(value) : Number(value),
            ]),
          ),
          points: Number(points),
          floor: floor || null,
          policy,
          enabled,
          baseVersion,
        },
      }),
    onSuccess: onCreated,
  });

  function submitDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    create.mutate();
  }

  return (
    <Dialog open fullWidth maxWidth="sm" onClose={() => !create.isPending && onClose()}>
      <Box component="form" onSubmit={submitDraft}>
        <DialogTitle>Draft {rule.code} changes</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Typography>
              Based on active version {baseVersion}. Saved drafts require supervisor approval.
            </Typography>
            {create.isError && <Alert severity="error">{create.error.message}</Alert>}
            {Object.entries(params)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([key, value]) => (
                <TextField
                  key={key}
                  required
                  type="number"
                  label={
                    isAmountParameter(key) ? `${parameterLabel(key)} (₹)` : parameterLabel(key)
                  }
                  value={value}
                  onChange={(event) => setParams({ ...params, [key]: event.target.value })}
                  slotProps={{
                    htmlInput: {
                      min: key === 'minDeviation' || isAmountParameter(key) ? 0.01 : 1,
                      step: key === 'minDeviation' ? 'any' : isAmountParameter(key) ? 0.01 : 1,
                    },
                  }}
                />
              ))}
            <TextField
              label="Points"
              required
              type="number"
              value={points}
              onChange={(event) => setPoints(event.target.value)}
              slotProps={{ htmlInput: { min: 0, max: 100, step: 1 } }}
            />
            <TextField
              label="Severity floor"
              select
              value={floor}
              onChange={(event) => setFloor(event.target.value as RiskLevel | '')}
            >
              <MenuItem value="">None</MenuItem>
              {RISK_LEVELS.map((level) => (
                <MenuItem key={level} value={level}>
                  {levelLabels[level]}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              label="Alert policy"
              select
              value={policy}
              onChange={(event) => setPolicy(event.target.value as AlertPolicy)}
            >
              <MenuItem value="BY_SCORE">{policyLabels.BY_SCORE}</MenuItem>
              <MenuItem value="ALWAYS">{policyLabels.ALWAYS}</MenuItem>
            </TextField>
            <FormControlLabel
              label="Enabled when activated"
              control={
                <Checkbox
                  checked={enabled}
                  onChange={(event) => setEnabled(event.target.checked)}
                />
              }
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button disabled={create.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={create.isPending}>
            {create.isPending ? 'Saving…' : 'Save draft'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
