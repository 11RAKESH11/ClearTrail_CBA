import { formatPaise } from '@cleartrail/core';
import {
  Alert,
  Box,
  Button,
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
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { istDate } from '../api/alerts';
import { api, ApiError } from '../api/client';
import {
  RING_OUTCOMES,
  ringNames,
  ringStrength,
  type RingDetail,
  type RingItem,
  type RingOutcome,
  type RingPayment,
} from '../api/rings';
import { useUser } from '../auth/AuthProvider';
import { AlertLevel, AlertStatusChip } from '../components/AlertDetailPanel';
import {
  EmptyState,
  Facts,
  PageHeader,
  Section,
  StatusChip,
  StatusTabs,
  TwoColumns,
} from '../components/Page';
import { RingPicture } from '../components/RingPicture';
import { UiIcon } from '../components/UiIcon';

const tabs = [
  ['', 'To review'],
  ['REVIEWED', 'Reviewed'],
  ['ALL', 'All'],
] as const;
const nothing: Record<string, string> = {
  '': 'No rings are waiting for a review.',
  REVIEWED: 'No rings have been reviewed yet.',
};
const pageSize = 25;
const outcomeTones = {
  SUSPICIOUS_SIMULATED: 'danger',
  NOT_SUSPICIOUS: 'success',
  INCONCLUSIVE: 'neutral',
} as const;

const ist = (date: string) => `${istDate.format(new Date(date))} IST`;
const istDay = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' });
const count = (number: number, noun: string) => `${number} ${noun}${number === 1 ? '' : 's'}`;

function Strength({ value }: { value: number }) {
  const { label, tone } = ringStrength(value);
  return <StatusChip label={label} tone={tone} />;
}

function LoadError({ error, retry }: { error: Error; retry(): void }) {
  return (
    <Alert severity="error" sx={{ m: 2 }} action={<Button onClick={retry}>Retry</Button>}>
      {error.message}
    </Alert>
  );
}

export function RingsPage() {
  const [params, setParams] = useSearchParams();
  const id = params.get('ringId');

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

  return id ? (
    <RingWorkspace key={id} id={id} back={() => update({ ringId: '' })} />
  ) : (
    <RingList params={params} update={update} />
  );
}

function RingList({
  params,
  update,
}: {
  params: URLSearchParams;
  update(changes: Record<string, string>): void;
}) {
  const user = useUser();
  const tab = params.get('status') ?? '';
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  const filters = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  if (tab !== 'ALL') filters.set('status', tab || 'TO_REVIEW');
  const list = useQuery({
    queryKey: ['rings', user.id, filters.toString()],
    queryFn: () =>
      api<{ items: RingItem[]; total: number; checkedAt: string | null }>(`/rings?${filters}`),
    placeholderData: keepPreviousData,
  });

  return (
    <Stack spacing={2.5}>
      <PageHeader
        title="Fraud rings"
        description="Groups of customers who seem to pass the same money along."
      >
        {list.data?.checkedAt && (
          <Typography variant="body2">Last checked {ist(list.data.checkedAt)}</Typography>
        )}
      </PageHeader>
      <Paper sx={{ minWidth: 0, overflow: 'hidden' }}>
        <StatusTabs
          label="Review status"
          value={tab}
          options={tabs}
          onChange={(status) => update({ status, page: '' })}
        />
        {list.isPending && (
          <Typography role="status" sx={{ p: 2.5 }}>
            Loading rings…
          </Typography>
        )}
        {list.isError && <LoadError error={list.error} retry={() => void list.refetch()} />}
        {list.data?.items.length === 0 && (
          <EmptyState>
            {list.data.checkedAt
              ? (nothing[tab] ?? 'No rings have been found.')
              : 'Payments have not been checked for fraud rings yet.'}
          </EmptyState>
        )}
        {!!list.data?.items.length && (
          <>
            <TableContainer>
              <Table size="small" aria-label="Fraud rings">
                <TableHead>
                  <TableRow sx={{ '& > th': { whiteSpace: 'nowrap' } }}>
                    <TableCell>Customers</TableCell>
                    <TableCell>Strength</TableCell>
                    <TableCell>No alert yet</TableCell>
                    <TableCell align="right">Money moved</TableCell>
                    <TableCell>Last payment</TableCell>
                    <TableCell>Review</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {list.data.items.map((ring) => (
                    // The names are a button for keyboard access; its click bubbles to the row.
                    <TableRow
                      key={ring.id}
                      hover
                      onClick={() => update({ ringId: ring.id })}
                      sx={{ cursor: 'pointer', '& > td + td': { whiteSpace: 'nowrap' } }}
                    >
                      <TableCell sx={{ minWidth: 170 }}>
                        <Button sx={{ p: 0, minWidth: 0, minHeight: 24, textAlign: 'left' }}>
                          {ringNames(
                            ring.members.length > 4
                              ? [
                                  ...ring.members.slice(0, 3),
                                  { name: `${ring.members.length - 3} more` },
                                ]
                              : ring.members,
                          )}
                        </Button>
                      </TableCell>
                      <TableCell>
                        <Strength value={ring.strength} />
                      </TableCell>
                      <TableCell>
                        {ring.members.filter(({ hasAlert }) => !hasAlert).length} of{' '}
                        {ring.members.length}
                      </TableCell>
                      <TableCell align="right">{formatPaise(ring.movedPaise)}</TableCell>
                      <TableCell>{istDay.format(new Date(ring.endedAt))}</TableCell>
                      <TableCell>
                        {ring.toReview || !ring.outcome ? (
                          <StatusChip
                            label={ring.outcome ? 'New payments' : 'To review'}
                            tone="accent"
                          />
                        ) : (
                          <>
                            <StatusChip
                              label={RING_OUTCOMES[ring.outcome]}
                              tone={outcomeTones[ring.outcome]}
                            />
                            <Typography variant="caption" display="block" sx={{ mt: 0.25 }}>
                              {ring.reviewerName}
                            </Typography>
                          </>
                        )}
                      </TableCell>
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
    </Stack>
  );
}

function RingWorkspace({ id, back }: { id: string; back(): void }) {
  const user = useUser();
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<ReactNode>(null);
  const detail = useQuery({
    queryKey: ['ring-detail', user.id, id],
    queryFn: () => api<RingDetail>(`/rings/${id}`),
  });
  const refresh = () => {
    for (const key of ['rings', 'ring-detail', 'case-detail', 'cases']) {
      void queryClient.invalidateQueries({ queryKey: [key] });
    }
  };
  const pin = useMutation({
    mutationFn: (item: { id: string; number: string }) =>
      api(`/cases/${item.id}/evidence`, {
        method: 'POST',
        body: { sourceType: 'RING', sourceId: id },
      }),
    onSuccess: (_, item) => {
      refresh();
      setNotice(
        <>
          Pinned as evidence in{' '}
          <MuiLink component={Link} to={`/cases?caseId=${item.id}`}>
            {item.number}
          </MuiLink>
          .
        </>,
      );
    },
  });
  const data = detail.data;
  const ring = data?.ring;
  const ownCases =
    data?.members
      .flatMap(({ openCases }) => openCases)
      .filter(
        ({ ownerId, status, pinned }) =>
          user.role === 'INVESTIGATOR' &&
          ownerId === user.id &&
          status === 'INVESTIGATING' &&
          !pinned,
      ) ?? [];
  const strength = ring && ringStrength(ring.strength);

  return (
    <Stack spacing={2.5}>
      <Box>
        <Button
          onClick={back}
          size="small"
          color="inherit"
          startIcon={<UiIcon name="arrowRight" sx={{ transform: 'rotate(180deg)' }} />}
          sx={{ ml: -0.75, mb: 1 }}
        >
          Back to fraud rings
        </Button>
        {ring &&
          (ring.mergedInto ? (
            <PageHeader
              title="This ring is now part of a larger one"
              description="Later payments tied the two together."
            >
              <Button variant="contained" component={Link} to={`/rings?ringId=${ring.mergedInto}`}>
                Open the larger ring
              </Button>
            </PageHeader>
          ) : (
            <PageHeader
              title={
                <Stack
                  component="span"
                  direction="row"
                  flexWrap="wrap"
                  alignItems="center"
                  columnGap={1.25}
                  rowGap={0.5}
                >
                  Possible ring of {data.members.length} customers
                  <Strength value={ring.strength} />
                </Stack>
              }
              description={ringNames(data.members)}
            >
              {ownCases.map((item) => (
                <Button
                  key={item.id}
                  variant="outlined"
                  disabled={pin.isPending}
                  onClick={() => pin.mutate(item)}
                >
                  Pin to case {item.number}
                </Button>
              ))}
            </PageHeader>
          ))}
      </Box>
      {pin.isError && <Alert severity="error">{pin.error.message}</Alert>}
      {notice && (
        <Alert severity="success" role="status">
          {notice}
        </Alert>
      )}
      {detail.isPending && <Typography role="status">Loading ring…</Typography>}
      {detail.isError && <LoadError error={detail.error} retry={() => void detail.refetch()} />}
      {data && ring?.mergedInto && data.reviews.length > 0 && (
        <Section title="Earlier reviews">
          <Reviews data={data} />
        </Section>
      )}
      {data && ring && strength && !ring.mergedInto && (
        <TwoColumns
          main={
            <>
              <Section
                title="Who paid whom"
                description="The total each customer paid another. The earliest money starts at the top."
              >
                <RingPicture members={data.members} payments={data.payments} />
              </Section>
              <Section
                flush
                title="How the money was passed on"
                description="At each step, money arrived and most of it left again. How often that happens by accident is an estimate, based on how often the customer makes such payments."
              >
                <Trails data={data} />
              </Section>
              <Section flush title="Customers">
                <Members data={data} />
              </Section>
            </>
          }
          aside={
            <>
              <Section title="Review">
                <Review
                  data={data}
                  saved={() => {
                    setNotice('Review saved.');
                    refresh();
                  }}
                  refresh={refresh}
                />
              </Section>
              <Section title="Details">
                <Facts
                  items={[
                    ['Money moved', formatPaise(ring.movedPaise)],
                    ['Payments between them', ring.payments],
                    ['First payment', ist(ring.startedAt)],
                    ['Last payment', ist(ring.endedAt)],
                    ['Found', ist(ring.foundAt)],
                    ['Found by', ring.finderVersion],
                  ]}
                />
              </Section>
              <Section title="How sure is it?">
                <Stack spacing={1}>
                  <Typography variant="body2">
                    {strength.label}. In the simulated practice banks, {strength.rings} of{' '}
                    {strength.groups} groups this strong were real rings.
                  </Typography>
                  <Typography variant="body2">
                    This is a reason to look, not proof. It never creates an alert, changes a score
                    or restricts an account.
                  </Typography>
                  <MuiLink component={Link} to="/model-results" variant="body2">
                    See how the finder was tested
                  </MuiLink>
                </Stack>
              </Section>
            </>
          }
        />
      )}
    </Stack>
  );
}

function duration(milliseconds: number) {
  const minutes = Math.round(milliseconds / 60_000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  if (days) return `${count(days, 'day')}${hours ? ` ${hours} h` : ''}`;
  return hours ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
}

const rounded = new Intl.NumberFormat('en-IN', { maximumSignificantDigits: 1 });
/** Smaller chances are not worth telling apart. The estimate is not that exact. */
const byAccident = (evidence: number) =>
  evidence > 5
    ? 'less than 1 time in 1,00,000'
    : `about 1 time in ${rounded.format(10 ** evidence)}`;

const shownTrails = 5;

/** Every payment behind the ring, following the money from person to person. */
function Trails({ data: { handovers, members, payments } }: { data: RingDetail }) {
  const [showAll, setShowAll] = useState(false);
  const total = 1 + Math.max(...handovers.map(({ trail }) => trail));
  const shown = showAll ? total : Math.min(total, shownTrails);
  const paymentOf = (id: string) => payments.find((payment) => payment.id === id)!;
  const nameOf = (id: string | null) =>
    members.find(({ customerId }) => customerId === id)?.name ?? 'another customer';
  const sentence = ({ type, fromId, toId }: RingPayment) =>
    ({
      DEPOSIT: `Cash paid in to ${nameOf(toId)}`,
      TRANSFER: `${nameOf(fromId)} paid ${nameOf(toId)}`,
      PAYMENT: `${nameOf(fromId)} paid someone at another bank`,
      WITHDRAWAL: `${nameOf(fromId)} took out cash`,
    })[type];

  return (
    <>
      {Array.from({ length: shown }, (_, trail) => {
        const steps = handovers.filter((handover) => handover.trail === trail);
        return (
          <Box key={trail} sx={{ '& + &': { borderTop: 1, borderColor: 'divider' } }}>
            {total > 1 && (
              <Typography variant="h3" sx={{ px: { xs: 2, sm: 2.5 }, pt: 2 }}>
                Trail {trail + 1}
              </Typography>
            )}
            <Box
              component="ol"
              aria-label={total > 1 ? `Trail ${trail + 1}` : 'Payments'}
              sx={{ listStyle: 'none', m: 0, px: { xs: 2, sm: 2.5 }, py: 0.75 }}
            >
              <Step payment={paymentOf(steps[0]!.receivedId)} text={sentence} />
              {steps.map(({ receivedId, passedOnId, evidence }) => {
                const [received, payment] = [paymentOf(receivedId), paymentOf(passedOnId)];
                const waited = Date.parse(payment.postedAt) - Date.parse(received.postedAt);
                const share = Math.round((payment.amountPaise / received.amountPaise) * 100);
                return (
                  <Step key={passedOnId} payment={payment} text={sentence}>
                    Passed on {share}% after {duration(waited)}. Happens by accident{' '}
                    {byAccident(evidence)}.
                  </Step>
                );
              })}
            </Box>
          </Box>
        );
      })}
      {total > shownTrails && (
        <Box sx={{ borderTop: 1, borderColor: 'divider', px: 2, py: 1 }}>
          <Button size="small" onClick={() => setShowAll(!showAll)}>
            {showAll ? 'Show fewer trails' : `Show all ${total} trails`}
          </Button>
        </Box>
      )}
    </>
  );
}

function Step({
  payment,
  text,
  children,
}: {
  payment: RingPayment;
  text(payment: RingPayment): string;
  children?: ReactNode;
}) {
  return (
    <Stack
      component="li"
      direction="row"
      justifyContent="space-between"
      gap={2}
      sx={{ py: 1.25, '& + &': { borderTop: 1, borderColor: 'divider' } }}
    >
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="body2" fontWeight={600}>
          {text(payment)}
        </Typography>
        <Typography variant="caption" display="block">
          {ist(payment.postedAt)}
        </Typography>
        {children && (
          <Typography variant="caption" display="block">
            {children}
          </Typography>
        )}
      </Box>
      <Typography
        variant="body2"
        fontWeight={600}
        sx={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}
      >
        {formatPaise(payment.amountPaise)}
      </Typography>
    </Stack>
  );
}

function Members({ data }: { data: RingDetail }) {
  return (
    <TableContainer>
      <Table size="small" aria-label="Customers in this ring">
        <TableHead>
          <TableRow>
            <TableCell>Customer</TableCell>
            <TableCell>Latest alert</TableCell>
            <TableCell>Open case</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {data.members.map(({ customerId, name, latestAlert, openCases }) => (
            <TableRow key={customerId}>
              <TableCell component="th" scope="row">
                <MuiLink
                  component={Link}
                  to={`/customers?customerId=${customerId}`}
                  sx={{ fontWeight: 600 }}
                >
                  {name}
                </MuiLink>
              </TableCell>
              <TableCell>
                {latestAlert ? (
                  <Stack direction="row" flexWrap="wrap" alignItems="center" gap={1}>
                    <AlertLevel level={latestAlert.level} />
                    <AlertStatusChip status={latestAlert.status} />
                    <MuiLink
                      component={Link}
                      to={`/alerts?alertId=${latestAlert.id}`}
                      aria-label={`Open the alert for ${name}`}
                    >
                      Open
                    </MuiLink>
                  </Stack>
                ) : (
                  <StatusChip label="No alert yet" tone="warning" />
                )}
              </TableCell>
              <TableCell>
                {openCases.length
                  ? openCases.map(({ id, number, pinned }) => (
                      <Box key={id}>
                        <MuiLink component={Link} to={`/cases?caseId=${id}`}>
                          {number}
                        </MuiLink>
                        {pinned && ' (ring pinned)'}
                      </Box>
                    ))
                  : 'None'}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

function Review({ data, saved, refresh }: { data: RingDetail; saved(): void; refresh(): void }) {
  const user = useUser();
  const { ring, reviews } = data;
  const [again, setAgain] = useState(false);
  const investigator = user.role === 'INVESTIGATOR';

  return (
    <Stack spacing={2}>
      {ring.toReview && reviews.length > 0 && (
        <Alert severity="info">
          Payments were added after the last review, so this ring needs a new one.
        </Alert>
      )}
      {!investigator && ring.toReview && (
        <Typography variant="body2">Waiting for an investigator to review it.</Typography>
      )}
      {investigator && (ring.toReview || again) && (
        <ReviewForm
          ring={ring}
          refresh={refresh}
          saved={() => {
            setAgain(false);
            saved();
          }}
        />
      )}
      {reviews.length > 0 && <Reviews data={data} />}
      {investigator && !ring.toReview && !again && (
        <Button variant="outlined" onClick={() => setAgain(true)} sx={{ alignSelf: 'start' }}>
          Review again
        </Button>
      )}
    </Stack>
  );
}

function ReviewForm({
  ring,
  saved,
  refresh,
}: {
  ring: RingDetail['ring'];
  saved(): void;
  refresh(): void;
}) {
  const [outcome, setOutcome] = useState<RingOutcome | ''>('');
  const [reason, setReason] = useState('');
  const valid = outcome && reason.trim().length >= 20;
  const posting = useMutation({
    mutationFn: () =>
      api(`/rings/${ring.id}/reviews`, {
        method: 'POST',
        body: { outcome, reason, version: ring.version },
      }),
    onSuccess: saved,
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'STALE_VERSION') refresh();
    },
  });

  return (
    <Stack
      component="form"
      spacing={2}
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        if (valid) posting.mutate();
      }}
    >
      {posting.isError && (
        <Alert severity="error">
          {posting.error instanceof ApiError && posting.error.code === 'STALE_VERSION'
            ? 'New payments joined this ring while you were reading. Check them, then save again.'
            : posting.error.message}
        </Alert>
      )}
      <TextField
        select
        label="Outcome"
        value={outcome}
        disabled={posting.isPending}
        onChange={(event) => setOutcome(event.target.value as RingOutcome)}
      >
        {Object.entries(RING_OUTCOMES).map(([value, label]) => (
          <MenuItem key={value} value={value}>
            {label}
          </MenuItem>
        ))}
      </TextField>
      <TextField
        label="Reason"
        value={reason}
        multiline
        minRows={3}
        disabled={posting.isPending}
        helperText="Enter at least 20 characters."
        onChange={(event) => setReason(event.target.value)}
        slotProps={{ htmlInput: { maxLength: 2000 } }}
      />
      <Button
        type="submit"
        variant="contained"
        disabled={!valid || posting.isPending}
        sx={{ alignSelf: 'start' }}
      >
        {posting.isPending ? 'Saving…' : 'Save review'}
      </Button>
    </Stack>
  );
}

function Reviews({ data: { ring, reviews } }: { data: RingDetail }) {
  return (
    <Box component="ol" aria-label="Reviews" sx={{ listStyle: 'none', m: 0, p: 0 }}>
      {reviews.map(({ id, ringId, outcome, reason, reviewerName, createdAt }) => (
        <Box
          component="li"
          key={id}
          sx={{ '& + &': { mt: 1.5, pt: 1.5, borderTop: 1, borderColor: 'divider' } }}
        >
          <StatusChip label={RING_OUTCOMES[outcome]} tone={outcomeTones[outcome]} />
          <Typography variant="caption" display="block" sx={{ mt: 0.5 }}>
            {reviewerName}, {ist(createdAt)}
          </Typography>
          <Typography
            variant="body2"
            sx={{ mt: 0.5, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}
          >
            {reason}
          </Typography>
          {ringId !== ring.id && (
            <Typography variant="caption" display="block" sx={{ mt: 0.5 }}>
              Written about a smaller ring that is now part of this one.
            </Typography>
          )}
        </Box>
      ))}
    </Box>
  );
}
