import {
  Alert,
  Box,
  Button,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TableSortLabel,
  TextField,
  Typography,
} from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { api, saveDownload } from '../api/client';
import { useUser } from '../auth/AuthProvider';
import { EmptyState, PageHeader, Reference, Section } from '../components/Page';

interface AuditEvent {
  seq: number;
  createdAt: string;
  actorId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  requestId: string | null;
  metadata: Record<string, unknown>;
}
interface Verification {
  valid: boolean;
  firstBadSeq: number | null;
  checkpointMissing: boolean;
  head: { seq: number; position: number; hash: string } | null;
}

const time = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Kolkata',
});
const pageSize = 25;
const fields = [
  { name: 'action', label: 'Action', type: 'text' },
  { name: 'actor', label: 'Actor ID', type: 'text' },
  { name: 'resource', label: 'Resource', type: 'text' },
  { name: 'from', label: 'From', type: 'date' },
  { name: 'to', label: 'To', type: 'date' },
] as const;

export function AuditPage() {
  const { id } = useUser();
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const requestedPage = Number(params.get('page') ?? 1);
  const page =
    Number.isInteger(requestedPage) && requestedPage > 0 && requestedPage <= 1_000_000
      ? requestedPage - 1
      : 0;
  const order = params.get('order') === 'asc' ? 'asc' : 'desc';
  const query = new URLSearchParams({ page: String(page + 1), pageSize: String(pageSize), order });
  for (const { name } of fields) {
    const value = params.get(name);
    if (value) query.set(name, value);
  }
  const [checkpoint, setCheckpoint] = useState('');
  const list = useQuery({
    queryKey: ['audit-events', id, query.toString()],
    queryFn: () => api<{ items: AuditEvent[]; total: number }>(`/audit-events?${query}`),
  });
  const verify = useMutation({
    mutationFn: () =>
      api<Verification>('/audit/verify', {
        method: 'POST',
        body: checkpoint.trim() ? { expectedHeadHash: checkpoint.trim() } : {},
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['audit-events', id] }),
  });
  const verifiedHead = verify.data?.valid ? verify.data.head : null;

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const updated = new URLSearchParams({ order });
    for (const [name, value] of new FormData(event.currentTarget)) {
      if (typeof value === 'string' && value.trim()) updated.set(name, value.trim());
    }
    setParams(updated);
  }

  function exportCheckpoint(head: NonNullable<Verification['head']>) {
    const data = {
      position: head.position,
      seq: head.seq,
      headHash: head.hash,
      exportedAt: new Date().toISOString(),
    };
    saveDownload(
      new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
      `audit-checkpoint-${head.position}.json`,
    );
  }

  return (
    <Stack spacing={2.5}>
      <PageHeader title="Audit" description="A tamper-evident record of who did what, and when." />
      <Section title="Verify audit chain">
        <Stack
          spacing={2}
          component="form"
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            verify.mutate();
          }}
        >
          <Stack direction={{ xs: 'column', sm: 'row' }} gap={1.25}>
            <TextField
              label="Previously exported head hash"
              value={checkpoint}
              onChange={(event) => setCheckpoint(event.target.value)}
              sx={{ maxWidth: 560 }}
            />
            <Button
              variant="contained"
              type="submit"
              disabled={verify.isPending}
              sx={{ whiteSpace: 'nowrap', flexShrink: 0 }}
            >
              Verify chain
            </Button>
          </Stack>
          {verify.isError && <Alert severity="error">{verify.error.message}</Alert>}
          {verify.data && (
            <Alert severity={verify.data.valid ? 'success' : 'error'}>
              {verify.data.valid
                ? 'Audit chain verified.'
                : verify.data.firstBadSeq !== null
                  ? `Audit chain first breaks at sequence ${verify.data.firstBadSeq}.`
                  : 'The expected checkpoint is missing from the audit chain.'}
              {verify.data.head && (
                <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
                  Head {verify.data.head.hash}
                </Typography>
              )}
            </Alert>
          )}
          {verifiedHead && (
            <Button
              variant="outlined"
              onClick={() => exportCheckpoint(verifiedHead)}
              sx={{ alignSelf: 'start' }}
            >
              Download audit checkpoint
            </Button>
          )}
        </Stack>
      </Section>
      <Paper sx={{ minWidth: 0, overflow: 'hidden' }}>
        <Box
          component="form"
          aria-label="Audit filters"
          onSubmit={apply}
          sx={{
            display: 'grid',
            gap: 1.25,
            p: 2,
            borderBottom: 1,
            borderColor: 'divider',
            gridTemplateColumns: {
              xs: 'repeat(2, minmax(0, 1fr))',
              lg: 'repeat(5, minmax(0, 1fr)) auto',
            },
          }}
        >
          {fields.map(({ name, label, type }) => (
            <TextField
              name={name}
              label={label}
              type={type}
              size="small"
              key={`${name}:${params.get(name) ?? ''}`}
              defaultValue={params.get(name) ?? ''}
              slotProps={type === 'date' ? { inputLabel: { shrink: true } } : undefined}
            />
          ))}
          <Button type="submit" variant="outlined">
            Apply filters
          </Button>
        </Box>
        {list.isPending && (
          <Typography role="status" color="text.secondary" sx={{ p: 2.5 }}>
            Loading audit records…
          </Typography>
        )}
        {list.isError && (
          <Alert severity="error" sx={{ m: 2 }}>
            {list.error.message}
          </Alert>
        )}
        {list.data &&
          (list.data.items.length ? (
            <TableContainer>
              <Table size="small" aria-label="Audit events">
                <TableHead>
                  <TableRow>
                    <TableCell sortDirection={order}>
                      <TableSortLabel
                        active
                        direction={order}
                        onClick={() => {
                          const updated = new URLSearchParams(params);
                          updated.set('order', order === 'asc' ? 'desc' : 'asc');
                          updated.delete('page');
                          setParams(updated);
                        }}
                      >
                        Time (IST)
                      </TableSortLabel>
                    </TableCell>
                    <TableCell>Action</TableCell>
                    <TableCell>Actor ID</TableCell>
                    <TableCell>Resource</TableCell>
                    <TableCell>Details</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {list.data.items.map((event) => (
                    <TableRow key={event.seq}>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>
                        {time.format(new Date(event.createdAt))}
                      </TableCell>
                      <TableCell sx={{ fontWeight: 500 }}>{event.action}</TableCell>
                      <TableCell>
                        {event.actorId === null ? (
                          'System'
                        ) : event.actorId === id ? (
                          'You'
                        ) : (
                          <Reference id={event.actorId} />
                        )}
                      </TableCell>
                      <TableCell>
                        {event.resourceType.replaceAll('_', ' ')}{' '}
                        {event.resourceId && <Reference id={event.resourceId} />}
                      </TableCell>
                      <TableCell>
                        <details>
                          <summary>Event {event.seq}</summary>
                          {event.requestId && (
                            <Typography variant="body2">Request {event.requestId}</Typography>
                          )}
                          {event.actorId && (
                            <Typography variant="body2">Actor {event.actorId}</Typography>
                          )}
                          {event.resourceId && (
                            <Typography variant="body2">Resource {event.resourceId}</Typography>
                          )}
                          {Object.keys(event.metadata).length > 0 && (
                            <Typography
                              component="pre"
                              variant="body2"
                              sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}
                            >
                              {JSON.stringify(event.metadata, null, 2)}
                            </Typography>
                          )}
                        </details>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <TablePagination
                component="div"
                page={Math.min(page, Math.max(0, Math.ceil(list.data.total / pageSize) - 1))}
                onPageChange={(_event, next) => {
                  const updated = new URLSearchParams(params);
                  updated.set('page', String(next + 1));
                  setParams(updated);
                }}
                count={list.data.total}
                rowsPerPage={pageSize}
                rowsPerPageOptions={[pageSize]}
              />
            </TableContainer>
          ) : (
            <EmptyState>No audit events match.</EmptyState>
          ))}
      </Paper>
    </Stack>
  );
}
