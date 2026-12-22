import { RULE_CATALOGUE } from '@cleartrail/core';
import {
  Alert,
  Box,
  Button,
  MenuItem,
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
import { useSearchParams } from 'react-router';
import { api } from '../api/client';
import { useUser } from '../auth/AuthProvider';
import { PageHeader, Reference, Section, StatusChip } from '../components/Page';

interface Draft {
  id: string;
  version: number;
  enabled: boolean;
  status: 'DRAFT' | 'PENDING_APPROVAL' | 'ACTIVE' | 'RETIRED' | 'REJECTED';
}
interface Rule {
  id: string;
  code: string;
  name: string;
  drafts: Draft[];
}
interface Backtest {
  id: string;
  status: 'PENDING' | 'DONE' | 'FAILED';
  createdAt: string;
  error: string | null;
  summary: {
    transactions: number;
    evaluated: number;
    added: number;
    removed: number;
    unchanged: number;
    rules: { code: string; baseline: number; candidate: number }[];
  } | null;
}
interface BacktestDetail extends Backtest {
  hits: {
    transactionId: string;
    customerId: string;
    difference: 'ADDED' | 'REMOVED' | 'UNCHANGED';
    baselineScore: number;
    candidateScore: number;
  }[];
  hasMore: boolean;
}
interface Coverage {
  run: {
    createdAt: string;
    scorecard: {
      recall?: number | null;
      standardRecall?: number | null;
      precision?: number | null;
      normalCustomersAlertedShare?: number | null;
      rows: {
        typology: string;
        variant: string;
        injected: number;
        detected: number;
        ruleHits: Record<string, number>;
      }[];
    };
  } | null;
}

const formatTime = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Kolkata',
});
const formatDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' });
const percent = new Intl.NumberFormat('en-IN', { style: 'percent', maximumFractionDigits: 1 });

const tableFrame = { border: 1, borderColor: 'divider', borderRadius: 1 } as const;
const ruleNames = new Map<string, string>(RULE_CATALOGUE.map(({ code, name }) => [code, name]));
const ruleName = (code: string) => `${code} ${ruleNames.get(code) ?? ''}`.trim();
const outcomes = {
  ADDED: { label: 'Added', tone: 'warning' },
  REMOVED: { label: 'Removed', tone: 'info' },
  UNCHANGED: { label: 'Unchanged', tone: 'neutral' },
} as const;

function Figures({ items }: { items: (readonly [string, string])[] }) {
  if (!items.length) return null;
  return (
    <Box
      component="dl"
      sx={{
        display: 'grid',
        gap: 2,
        m: 0,
        gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
      }}
    >
      {items.map(([label, value]) => (
        <Box key={label}>
          <Typography component="dt" variant="body2" color="text.secondary">
            {label}
          </Typography>
          <Typography
            component="dd"
            sx={{ m: 0, fontSize: '1.5rem', fontWeight: 600, letterSpacing: '-0.03em' }}
          >
            {value}
          </Typography>
        </Box>
      ))}
    </Box>
  );
}

export function RuleLabPage() {
  const user = useUser();
  const [params] = useSearchParams();
  const client = useQueryClient();
  const [from, setFrom] = useState(() => formatDate.format(new Date()));
  const [to, setTo] = useState(from);
  const [selection, setSelection] = useState<Record<string, string>>(() => {
    const ruleId = params.get('ruleId');
    const versionId = params.get('versionId');
    return ruleId && versionId ? { [ruleId]: versionId } : {};
  });
  const [selectedRun, setSelectedRun] = useState(() => params.get('runId') ?? '');
  const [page, setPage] = useState(1);
  const [hitsPage, setHitsPage] = useState(1);
  const draftQuery = useQuery({
    queryKey: ['backtest-drafts', user.id],
    queryFn: async () => {
      const { rules } = await api<{ rules: Omit<Rule, 'drafts'>[] }>('/rules');
      return (
        await Promise.all(
          rules.map(async (rule) => {
            const { versions } = await api<{ versions: Draft[] }>(`/rules/${rule.id}/versions`);
            return {
              ...rule,
              drafts: versions.filter(
                (item) => item.status === 'DRAFT' || item.status === 'PENDING_APPROVAL',
              ),
            };
          }),
        )
      ).filter((rule) => rule.drafts.length > 0);
    },
  });
  const runs = useQuery({
    queryKey: ['backtests', user.id, page],
    queryFn: () => api<{ items: Backtest[]; hasMore: boolean }>(`/backtests?page=${page}`),
    refetchInterval: (query) =>
      query.state.data?.items.some((item) => item.status === 'PENDING') ? 2000 : false,
  });
  const selected = useQuery({
    queryKey: ['backtest', user.id, selectedRun, hitsPage],
    queryFn: () => api<BacktestDetail>(`/backtests/${selectedRun}?page=${hitsPage}`),
    enabled: Boolean(selectedRun),
    refetchInterval: (query) => (query.state.data?.status === 'PENDING' ? 2000 : false),
  });
  const coverage = useQuery({
    queryKey: ['rule-coverage', user.id],
    queryFn: () => api<Coverage>('/analytics/coverage'),
  });
  const versionIds = (draftQuery.data ?? []).flatMap((rule) => {
    const selectedVersion = rule.drafts.find((draft) => draft.id === selection[rule.id]);
    return selectedVersion ? [selectedVersion.id] : [];
  });
  function openRun(id: string) {
    setSelectedRun(id);
    setHitsPage(1);
  }
  const queue = useMutation({
    mutationFn: () =>
      api<{ id: string }>('/backtests', { method: 'POST', body: { from, to, versionIds } }),
    onSuccess: ({ id }) => {
      setPage(1);
      openRun(id);
      return client.invalidateQueries({ queryKey: ['backtests', user.id] });
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (versionIds.length) queue.mutate();
  }

  const result = selected.data;
  const rows = coverage.data?.run?.scorecard.rows ?? [];
  const codes = [...new Set(rows.flatMap((row) => Object.keys(row.ruleHits)))].sort();
  return (
    <Stack spacing={2.5}>
      <PageHeader
        title="Rule lab"
        description="Test draft rules on past transactions before they go live."
      />
      <Section title="Compare draft rules">
        <Stack spacing={2} component="form" onSubmit={submit}>
          {draftQuery.isPending && <Typography role="status">Loading drafts…</Typography>}
          {draftQuery.isError && <Alert severity="error">{draftQuery.error.message}</Alert>}
          {draftQuery.data?.length === 0 && (
            <Typography>No drafts available. Draft a rule version from the Rules page.</Typography>
          )}
          <Box
            sx={{
              display: 'grid',
              gap: 1.5,
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))',
            }}
          >
            <TextField
              required
              type="date"
              label="From (IST)"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
              slotProps={{ inputLabel: { shrink: true } }}
            />
            <TextField
              required
              type="date"
              label="To (IST)"
              value={to}
              onChange={(event) => setTo(event.target.value)}
              slotProps={{ inputLabel: { shrink: true } }}
            />
            {draftQuery.data?.map((rule) => (
              <TextField
                key={rule.id}
                select
                label={`${rule.code} · ${rule.name}`}
                value={
                  rule.drafts.some((draft) => draft.id === selection[rule.id])
                    ? selection[rule.id]
                    : ''
                }
                onChange={(event) => setSelection({ ...selection, [rule.id]: event.target.value })}
              >
                <MenuItem value="">Use active version</MenuItem>
                {rule.drafts.map((draft) => (
                  <MenuItem key={draft.id} value={draft.id}>
                    Version {draft.version}
                    {draft.enabled ? '' : ' (disabled)'}
                  </MenuItem>
                ))}
              </TextField>
            ))}
          </Box>
          {queue.isError && <Alert severity="error">{queue.error.message}</Alert>}
          <Button
            type="submit"
            variant="contained"
            disabled={queue.isPending || !versionIds.length}
            sx={{ alignSelf: 'start' }}
          >
            Run backtest
          </Button>
        </Stack>
      </Section>
      <Section title="Backtest runs">
        <Stack spacing={2}>
          {runs.isError && <Alert severity="error">{runs.error.message}</Alert>}
          {runs.data?.items.length === 0 && <Typography>No backtests on this page.</Typography>}
          {!!runs.data?.items.length && (
            <Box
              sx={{
                display: 'grid',
                gap: 1,
                gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 290px), 1fr))',
              }}
            >
              {runs.data.items.map((run) => (
                <Button
                  key={run.id}
                  variant="outlined"
                  aria-pressed={selectedRun === run.id}
                  onClick={() => openRun(run.id)}
                  sx={{
                    justifyContent: 'space-between',
                    gap: 1,
                    fontWeight: 500,
                    ...(selectedRun === run.id && {
                      borderColor: 'primary.main',
                      bgcolor: 'primary.light',
                    }),
                  }}
                >
                  {formatTime.format(new Date(run.createdAt))} IST
                  <StatusChip
                    label={{ PENDING: 'Running', DONE: 'Done', FAILED: 'Failed' }[run.status]}
                    tone={
                      ({ PENDING: 'info', DONE: 'success', FAILED: 'danger' } as const)[run.status]
                    }
                  />
                </Button>
              ))}
            </Box>
          )}
          {(page > 1 || runs.data?.hasMore) && (
            <Stack direction="row" spacing={1}>
              <Button disabled={page === 1} onClick={() => setPage(page - 1)}>
                Previous
              </Button>
              <Button disabled={!runs.data?.hasMore} onClick={() => setPage(page + 1)}>
                Next
              </Button>
            </Stack>
          )}
          {result?.status === 'PENDING' && (
            <Typography role="status">Backtest queued or running…</Typography>
          )}
          {result?.error && <Alert severity="error">{result.error}</Alert>}
          {selected.isError && <Alert severity="error">{selected.error.message}</Alert>}
          {result?.summary && (
            <>
              <Figures
                items={[
                  ['Transactions', String(result.summary.transactions)],
                  ['Alerts added', String(result.summary.added)],
                  ['Alerts removed', String(result.summary.removed)],
                  ['Unchanged', String(result.summary.unchanged)],
                ]}
              />
              <TableContainer sx={tableFrame}>
                <Table size="small" aria-label="Per-rule backtest matches">
                  <TableHead>
                    <TableRow>
                      <TableCell>Rule</TableCell>
                      <TableCell>Active matches</TableCell>
                      <TableCell>Draft matches</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {result.summary.rules.map((row) => (
                      <TableRow key={row.code}>
                        <TableCell component="th" scope="row">
                          {ruleName(row.code)}
                        </TableCell>
                        <TableCell>{row.baseline}</TableCell>
                        <TableCell>{row.candidate}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </>
          )}
          {result?.status === 'DONE' && (
            <Stack spacing={1}>
              <Typography variant="h3">Backtest alert outcomes</Typography>
              {result.hits.length === 0 ? (
                <Typography>No alert outcomes in this period.</Typography>
              ) : (
                <TableContainer sx={tableFrame}>
                  <Table size="small" aria-label="Backtest alert outcomes">
                    <TableHead>
                      <TableRow>
                        <TableCell>Transaction reference</TableCell>
                        <TableCell>Outcome</TableCell>
                        <TableCell align="right">Active score</TableCell>
                        <TableCell align="right">Draft score</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {result.hits.map((hit) => (
                        <TableRow key={`${hit.transactionId}-${hit.customerId}`}>
                          <TableCell>
                            <Reference id={hit.transactionId} />
                          </TableCell>
                          <TableCell>
                            <StatusChip {...outcomes[hit.difference]} />
                          </TableCell>
                          <TableCell align="right">{hit.baselineScore}</TableCell>
                          <TableCell align="right">{hit.candidateScore}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}
            </Stack>
          )}
          {selectedRun && hitsPage > 1 && (
            <Button sx={{ alignSelf: 'start' }} onClick={() => setHitsPage(hitsPage - 1)}>
              Previous outcomes
            </Button>
          )}
          {result?.status === 'DONE' && result.hasMore && (
            <Button sx={{ alignSelf: 'start' }} onClick={() => setHitsPage(hitsPage + 1)}>
              Next outcomes
            </Button>
          )}
        </Stack>
      </Section>
      <Section
        title="Synthetic rule coverage"
        description="How well the rules find suspicious patterns planted in test data."
      >
        <Stack spacing={2}>
          {coverage.isError && <Alert severity="error">{coverage.error.message}</Alert>}
          {coverage.data && !rows.length && (
            <Typography>No synthetic scorecard is available.</Typography>
          )}
          {coverage.data?.run && (
            <Figures
              items={[
                ['Recall', coverage.data.run.scorecard.recall],
                ['Standard variant recall', coverage.data.run.scorecard.standardRecall],
                ['Alert precision', coverage.data.run.scorecard.precision],
                [
                  'Normal customers alerted',
                  coverage.data.run.scorecard.normalCustomersAlertedShare,
                ],
              ].flatMap(([label, value]) =>
                typeof value === 'number' ? [[String(label), percent.format(value)] as const] : [],
              )}
            />
          )}
          {rows.length > 0 && (
            <TableContainer sx={tableFrame}>
              <Table size="small" aria-label="Synthetic rule coverage">
                <TableHead>
                  <TableRow>
                    <TableCell>Scenario</TableCell>
                    <TableCell>Detected</TableCell>
                    <TableCell>Missed</TableCell>
                    {codes.map((code) => (
                      <TableCell key={code} title={ruleName(code)}>
                        {code}
                      </TableCell>
                    ))}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {rows.map((row) => (
                    <TableRow key={`${row.typology}-${row.variant}`}>
                      <TableCell component="th" scope="row">
                        {row.typology} · {row.variant}
                      </TableCell>
                      <TableCell>
                        {row.detected} / {row.injected}
                        {row.detected === 0 ? ' · Gap' : ''}
                      </TableCell>
                      <TableCell>{row.injected - row.detected}</TableCell>
                      {codes.map((code) => (
                        <TableCell key={code}>{row.ruleHits[code] ?? 0}</TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </Stack>
      </Section>
    </Stack>
  );
}
