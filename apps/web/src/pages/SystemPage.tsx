import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  Typography,
} from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api/client';
import { useUser } from '../auth/AuthProvider';
import { EmptyState, PageHeader, Reference, Section } from '../components/Page';

interface Health {
  status: 'ok';
  queueDepth: number;
  oldestPendingAt: string | null;
  oldestPendingAgeSeconds: number | null;
  evaluationLagP95Seconds: number | null;
  failedTotal: number;
  failed: { id: string; attempts: number; errorClass: string; createdAt: string }[];
}

const dateTime = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Kolkata',
});
const pageSize = 25;
const seconds = new Intl.NumberFormat('en-IN', {
  style: 'unit',
  unit: 'second',
  maximumFractionDigits: 2,
});

export function SystemPage() {
  const { id } = useUser();
  const client = useQueryClient();
  const [page, setPage] = useState(0);
  const [retryTaskId, setRetryTaskId] = useState<string | null>(null);
  const queryKey = ['system-health', id];
  const health = useQuery({
    queryKey: [...queryKey, page],
    queryFn: () => api<Health>(`/system/health?failedPage=${page + 1}&failedPageSize=${pageSize}`),
    refetchInterval: 15_000,
  });
  const retry = useMutation({
    mutationFn: (taskId: string) => api(`/system/tasks/${taskId}/retry`, { method: 'POST' }),
    onSuccess: () => {
      setRetryTaskId(null);
      if (page > 0 && health.data?.failed.length === 1) setPage(page - 1);
      return client.invalidateQueries({ queryKey });
    },
  });
  return (
    <Stack spacing={2.5}>
      <PageHeader title="System health" description="Refreshes every 15 seconds." />
      {health.isPending && <Typography role="status">Loading system health…</Typography>}
      {health.isError && <Alert severity="error">{health.error.message}</Alert>}
      {retry.isSuccess && (
        <Alert severity="success" role="status">
          Task queued for retry.
        </Alert>
      )}
      {health.data && !health.isError && (
        <>
          <Box
            component="dl"
            sx={{
              display: 'grid',
              gap: 2,
              m: 0,
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 230px), 1fr))',
            }}
          >
            {(
              [
                [
                  'Pending evaluations',
                  String(health.data.queueDepth),
                  health.data.oldestPendingAt && health.data.oldestPendingAgeSeconds !== null
                    ? `Oldest waiting ${seconds.format(health.data.oldestPendingAgeSeconds)}, queued ${dateTime.format(new Date(health.data.oldestPendingAt))} IST`
                    : 'Nothing waiting',
                ],
                [
                  'Evaluation lag (p95)',
                  health.data.evaluationLagP95Seconds === null
                    ? 'Not available'
                    : seconds.format(health.data.evaluationLagP95Seconds),
                  'Last 24 hours',
                ],
                [
                  'Failed evaluations',
                  String(health.data.failedTotal),
                  health.data.failedTotal ? 'Needs a retry' : 'No action needed',
                ],
              ] as const
            ).map(([label, value, note]) => (
              <Paper key={label} sx={{ p: 2.5 }}>
                <Typography component="dt" variant="body2" color="text.secondary">
                  {label}
                </Typography>
                <Box component="dd" sx={{ m: 0 }}>
                  <Typography
                    sx={{
                      fontSize: '1.625rem',
                      fontWeight: 600,
                      lineHeight: 1.4,
                      letterSpacing: '-0.01em',
                    }}
                  >
                    {value}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {note}
                  </Typography>
                </Box>
              </Paper>
            ))}
          </Box>
          <Section flush title="Failed evaluations">
            {health.data.failedTotal > 0 ? (
              <TableContainer>
                <Table size="small" aria-label="Failed evaluations">
                  <TableHead>
                    <TableRow>
                      <TableCell>Task</TableCell>
                      <TableCell>Attempts</TableCell>
                      <TableCell>Error class</TableCell>
                      <TableCell>Action</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {health.data.failed.map((task) => (
                      <TableRow key={task.id}>
                        <TableCell component="th" scope="row">
                          <Reference id={task.id} />
                        </TableCell>
                        <TableCell>{task.attempts}</TableCell>
                        <TableCell>{task.errorClass}</TableCell>
                        <TableCell>
                          <Button
                            disabled={retry.isPending}
                            onClick={() => {
                              retry.reset();
                              setRetryTaskId(task.id);
                            }}
                          >
                            Retry
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <TablePagination
                  component="div"
                  count={health.data.failedTotal}
                  page={Math.min(page, Math.ceil(health.data.failedTotal / pageSize) - 1)}
                  rowsPerPage={pageSize}
                  rowsPerPageOptions={[pageSize]}
                  onPageChange={(_event, next) => setPage(next)}
                />
              </TableContainer>
            ) : (
              <EmptyState>
                {health.data.queueDepth ? 'No failed tasks.' : 'All tasks processed.'}
              </EmptyState>
            )}
          </Section>
        </>
      )}
      <Dialog
        open={retryTaskId !== null}
        onClose={() => !retry.isPending && setRetryTaskId(null)}
        aria-labelledby="retry-task-title"
      >
        <DialogTitle id="retry-task-title">Retry evaluation?</DialogTitle>
        <DialogContent>
          <Typography>The worker will queue this task with a fresh retry budget.</Typography>
          {retry.isError && <Alert severity="error">{retry.error.message}</Alert>}
        </DialogContent>
        <DialogActions>
          <Button disabled={retry.isPending} onClick={() => setRetryTaskId(null)}>
            Cancel
          </Button>
          <Button
            variant="contained"
            disabled={retry.isPending || !retryTaskId}
            onClick={() => {
              if (retryTaskId) retry.mutate(retryTaskId);
            }}
          >
            Confirm retry
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
