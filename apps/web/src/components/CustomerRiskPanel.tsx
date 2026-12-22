import {
  CUSTOMER_RISK_RATINGS,
  formatPaise,
  OCCUPATIONS,
  type CustomerRiskFactor,
  type CustomerRiskRating,
} from '@cleartrail/core';
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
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
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { istDate } from '../api/alerts';
import { api, ApiError } from '../api/client';
import { useUser } from '../auth/AuthProvider';
import { AlertLevel } from './AlertDetailPanel';
import { Section } from './Page';

interface RiskDetails {
  rating: CustomerRiskRating;
  factors: CustomerRiskFactor[];
  source: 'COMPUTED' | 'OVERRIDE';
  history: {
    id: string;
    rating: CustomerRiskRating;
    source: 'COMPUTED' | 'OVERRIDE';
    reason: string | null;
    createdAt: string;
  }[];
}

const factorNames: Record<CustomerRiskFactor['factor'], string> = {
  OCCUPATION: 'Declared occupation',
  ACCOUNT_AGE: 'Account age',
  DECLARED_MONTHLY_TURNOVER: 'Declared monthly turnover',
  SUSPICIOUS_SIMULATED_CASE: 'Most recent simulated suspicious case',
};

function observedValue({ factor, observed }: CustomerRiskFactor) {
  if (observed === null) return 'None';
  if (factor === 'OCCUPATION')
    return OCCUPATIONS.find(({ code }) => code === observed)?.label ?? observed;
  if (factor === 'ACCOUNT_AGE') return `${observed} days`;
  if (typeof observed !== 'number') return observed;
  if (factor === 'DECLARED_MONTHLY_TURNOVER') return formatPaise(observed);
  return `${istDate.format(new Date(observed))} IST`;
}

function RequestOverride({
  customerId,
  current,
  onClose,
}: {
  customerId: string;
  current: CustomerRiskRating;
  onClose(): void;
}) {
  const [rating, setRating] = useState<CustomerRiskRating | ''>('');
  const [reason, setReason] = useState('');
  const request = useMutation({
    mutationFn: () =>
      api(`/customers/${customerId}/risk-override`, {
        method: 'POST',
        body: { rating, reason: reason.trim() },
      }),
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (rating && reason.trim().length >= 10) request.mutate();
  }

  return (
    <Dialog open onClose={request.isPending ? undefined : onClose} fullWidth maxWidth="sm">
      <Stack component="form" onSubmit={submit}>
        <DialogTitle>Request a rating override</DialogTitle>
        <DialogContent>
          {request.isSuccess ? (
            <Alert severity="success">Request sent for supervisor approval.</Alert>
          ) : (
            <Stack spacing={2} sx={{ pt: 1 }}>
              <TextField
                label="Proposed rating"
                select
                value={rating}
                disabled={request.isPending}
                onChange={(event) => setRating(event.target.value as CustomerRiskRating)}
              >
                {CUSTOMER_RISK_RATINGS.map((item) => (
                  <MenuItem key={item} value={item} disabled={item === current}>
                    {item[0] + item.slice(1).toLowerCase()}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                label="Reason"
                multiline
                minRows={3}
                value={reason}
                helperText="Enter at least 10 characters."
                onChange={(event) => setReason(event.target.value)}
                disabled={request.isPending}
                slotProps={{ htmlInput: { maxLength: 1000 } }}
              />
              {request.isError && (
                <Alert severity="error">
                  {request.error instanceof ApiError
                    ? request.error.message
                    : 'Could not request the override.'}
                </Alert>
              )}
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={request.isPending}>
            Close
          </Button>
          {!request.isSuccess && (
            <Button
              type="submit"
              variant="contained"
              disabled={!rating || reason.trim().length < 10 || request.isPending}
            >
              Submit for approval
            </Button>
          )}
        </DialogActions>
      </Stack>
    </Dialog>
  );
}

export function CustomerRiskPanel({ customerId }: { customerId: string }) {
  const user = useUser();
  const [editing, setEditing] = useState(false);
  const details = useQuery({
    queryKey: ['customer-risk', user.id, customerId],
    queryFn: () => api<RiskDetails>(`/customers/${customerId}/risk`),
  });
  return (
    <>
      <Section
        flush
        title="Customer risk rating"
        action={
          user.role === 'INVESTIGATOR' &&
          details.data && (
            <Button size="small" onClick={() => setEditing(true)}>
              Request override
            </Button>
          )
        }
      >
        {details.isPending && (
          <Typography role="status" color="text.secondary" sx={{ p: 2.5 }}>
            Loading risk history…
          </Typography>
        )}
        {details.isError && (
          <Alert
            severity="error"
            sx={{ m: 2 }}
            action={<Button onClick={() => void details.refetch()}>Retry</Button>}
          >
            {details.error instanceof ApiError
              ? details.error.message
              : 'Could not load the risk rating.'}
          </Alert>
        )}
        {details.data && (
          <>
            <Stack direction="row" gap={1.25} alignItems="center" sx={{ px: 2.5, py: 1.75 }}>
              <AlertLevel level={details.data.rating} />
              <Typography variant="body2" color="text.secondary">
                {details.data.source === 'OVERRIDE'
                  ? 'Supervisor-approved override'
                  : 'Calculated from profile and case history'}
              </Typography>
            </Stack>
            <TableContainer>
              <Table size="small" aria-label="Customer risk factors">
                <TableHead>
                  <TableRow>
                    <TableCell>Factor</TableCell>
                    <TableCell>Observed</TableCell>
                    <TableCell align="right">Points</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {details.data.factors.map((factor) => (
                    <TableRow key={factor.factor}>
                      <TableCell component="th" scope="row">
                        {factorNames[factor.factor]}
                      </TableCell>
                      <TableCell>{observedValue(factor)}</TableCell>
                      <TableCell align="right">{factor.points}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </>
        )}
      </Section>
      {details.data && (
        <>
          <Section flush title="Rating history">
            <TableContainer>
              <Table size="small" aria-label="Customer rating history">
                <TableHead>
                  <TableRow>
                    <TableCell>Date (IST)</TableCell>
                    <TableCell>Rating</TableCell>
                    <TableCell>Source</TableCell>
                    <TableCell>Reason</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {details.data.history.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell>{istDate.format(new Date(row.createdAt))}</TableCell>
                      <TableCell>
                        <AlertLevel level={row.rating} />
                      </TableCell>
                      <TableCell>{row.source === 'COMPUTED' ? 'Calculated' : 'Override'}</TableCell>
                      <TableCell>{row.reason ?? '—'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </Section>
          {editing && (
            <RequestOverride
              customerId={customerId}
              current={details.data.rating}
              onClose={() => setEditing(false)}
            />
          )}
        </>
      )}
    </>
  );
}
