import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import type { RingDetail, RingItem } from '../api/rings';
import { App } from '../App';
import { jsonResponse, mockApi, renderApp } from '../test/render';

afterEach(() => vi.unstubAllGlobals());

const item: RingItem = {
  id: 'ring-1',
  strength: 11.3,
  payments: 4,
  movedPaise: 154_000_000,
  startedAt: '2026-12-13T06:15:00.000Z',
  endedAt: '2026-12-20T07:01:00.000Z',
  members: [
    { customerId: 'rohan', name: 'Rohan Malhotra', hasAlert: false },
    { customerId: 'priya', name: 'Priya Deshmukh', hasAlert: true },
    { customerId: 'karan', name: 'Karan Oberoi', hasAlert: true },
  ],
  toReview: true,
  outcome: null,
  reviewerName: null,
  reviewedAt: null,
};

const paid = (
  id: string,
  from: string | null,
  to: string | null,
  rupees: number,
  postedAt: string,
) => ({
  id,
  type: from ? ('TRANSFER' as const) : ('DEPOSIT' as const),
  fromId: from,
  toId: to,
  amountPaise: rupees * 100,
  postedAt,
});
const openCase = {
  id: 'case-4',
  number: 'CT-4',
  status: 'INVESTIGATING' as const,
  ownerId: 'staff-1',
  pinned: false,
};
const review = {
  id: 'review-1',
  ringId: 'ring-1',
  outcome: 'SUSPICIOUS_SIMULATED' as const,
  reason: 'The same money went round all three accounts.',
  reviewerName: 'Meera Iyer',
  createdAt: '2026-12-21T05:00:00.000Z',
};
const detail: RingDetail = {
  ring: {
    id: 'ring-1',
    strength: 11.3,
    payments: 3,
    movedPaise: 154_000_000,
    startedAt: '2026-12-13T06:15:00.000Z',
    endedAt: '2026-12-20T07:01:00.000Z',
    finderVersion: 'ring-finder-1.0',
    foundAt: '2026-12-20T08:00:00.000Z',
    mergedInto: null,
    toReview: true,
    version: 3,
  },
  members: [
    {
      customerId: 'rohan',
      name: 'Rohan Malhotra',
      hasAlert: false,
      latestAlert: null,
      openCases: [],
    },
    {
      customerId: 'priya',
      name: 'Priya Deshmukh',
      hasAlert: true,
      latestAlert: { id: 'alert-1', level: 'MEDIUM', status: 'NEW' },
      openCases: [],
    },
    {
      customerId: 'karan',
      name: 'Karan Oberoi',
      hasAlert: true,
      latestAlert: { id: 'alert-2', level: 'CRITICAL', status: 'ESCALATED' },
      openCases: [openCase],
    },
  ],
  payments: [
    paid('p0', null, 'rohan', 650_000, '2026-12-13T06:15:00.000Z'),
    paid('p1', 'rohan', 'priya', 550_000, '2026-12-20T04:35:00.000Z'),
    paid('p2', 'priya', 'karan', 530_000, '2026-12-20T05:48:00.000Z'),
    paid('p3', 'karan', 'rohan', 510_000, '2026-12-20T07:01:00.000Z'),
  ],
  handovers: [
    { trail: 0, customerId: 'rohan', receivedId: 'p0', passedOnId: 'p1', evidence: 2.7 },
    { trail: 0, customerId: 'priya', receivedId: 'p1', passedOnId: 'p2', evidence: 4.6 },
    { trail: 0, customerId: 'karan', receivedId: 'p2', passedOnId: 'p3', evidence: 5.4 },
  ],
  reviews: [],
};

type Role = 'INVESTIGATOR' | 'SUPERVISOR';

/** Opens the app as a member of staff, and records every request with its filters. */
function open(path: string, routes: Parameters<typeof mockApi>[0], role: Role = 'INVESTIGATOR') {
  const { fetchMock, calls } = mockApi({
    'POST /auth/refresh': () =>
      jsonResponse(200, {
        accessToken: 'token-1',
        expiresIn: 900,
        user: {
          id: 'staff-1',
          email: 'investigator@demobank.test',
          fullName: 'Meera Iyer',
          role,
          mustChangePassword: false,
        },
      }),
    ...routes,
  });
  const urls: string[] = [];
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    urls.push(String(input));
    return fetchMock(input, init);
  });
  renderApp(<App />, path);
  const sent = (key: string) => calls.filter((call) => call.key === key).map(({ body }) => body);
  /** The newest request for a list of rings. The bell asks for its own updates in between. */
  const listRequest = () => urls.findLast((url) => url.includes('/rings?'));
  return { listRequest, sent, user: userEvent.setup() };
}
const list = (items: RingItem[], checkedAt: string | null = '2026-12-22T16:38:00.000Z') =>
  jsonResponse(200, { items, total: items.length, checkedAt });

it('lists rings by review status and opens one', async () => {
  const names = ['Asha Rao', 'Dev Shah', 'Isha Nair', 'Kabir Sen', 'Leena Das'];
  const large: RingItem = {
    ...item,
    id: 'ring-2',
    strength: 3.4,
    members: names.map((name) => ({ customerId: name, name, hasAlert: name !== 'Dev Shah' })),
    toReview: false,
    outcome: 'NOT_SUSPICIOUS',
    reviewerName: 'Joseph Mathew',
  };
  const { listRequest, user } = open('/rings', {
    'GET /rings': () => list([item, large]),
    'GET /rings/ring-1': () => jsonResponse(200, detail),
  });

  const table = await screen.findByRole('table', { name: 'Fraud rings' });
  const [, first, second] = within(table).getAllByRole('row');
  expect(first).toHaveTextContent('Rohan Malhotra, Priya Deshmukh and Karan Oberoi');
  expect(first).toHaveTextContent('Very strong');
  expect(first).toHaveTextContent('1 of 3');
  expect(first).toHaveTextContent('₹15,40,000.00');
  expect(first).toHaveTextContent('To review');
  expect(second).toHaveTextContent('Asha Rao, Dev Shah, Isha Nair and 2 more');
  expect(second).toHaveTextContent('Fair');
  expect(second).toHaveTextContent('Not suspicious');
  expect(second).toHaveTextContent('Joseph Mathew');
  expect(listRequest()).toContain('status=TO_REVIEW');

  await user.click(screen.getByRole('tab', { name: 'Reviewed' }));
  await waitFor(() => expect(listRequest()).toContain('status=REVIEWED'));
  await user.click(screen.getByRole('tab', { name: 'All' }));
  await waitFor(() => expect(listRequest()).not.toContain('status='));

  await user.click(screen.getByRole('button', { name: /^Rohan Malhotra/ }));
  expect(await screen.findByRole('heading', { name: /Possible ring of 3/ })).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Back to fraud rings' }));
  expect(await screen.findByRole('tab', { name: 'All', selected: true })).toBeInTheDocument();
});

it('tells an empty list apart from one that was never checked', async () => {
  let checkedAt: string | null = null;
  const { user } = open('/rings', { 'GET /rings': () => list([], checkedAt) });
  expect(
    await screen.findByText('Payments have not been checked for fraud rings yet.'),
  ).toBeInTheDocument();
  checkedAt = '2026-12-22T16:38:00.000Z';
  await user.click(screen.getByRole('tab', { name: 'Reviewed' }));
  expect(await screen.findByText('No rings have been reviewed yet.')).toBeInTheDocument();
  await user.click(screen.getByRole('tab', { name: 'To review' }));
  expect(await screen.findByText('Last checked 22 Dec 2026, 10:08 pm IST')).toBeInTheDocument();
});

it('explains a ring: each payment, who has no alert yet and how sure it is', async () => {
  open('/rings?ringId=ring-1', { 'GET /rings/ring-1': () => jsonResponse(200, detail) });

  const steps = within(await screen.findByRole('list', { name: 'Payments' }))
    .getAllByRole('listitem')
    .map(({ textContent }) => textContent);
  expect(steps[0]).toContain('Cash paid in to Rohan Malhotra');
  expect(steps[1]).toContain('Rohan Malhotra paid Priya Deshmukh');
  expect(steps[1]).toContain(
    'Passed on 85% after 6 days 22 h. Happens by accident about 1 time in 500.',
  );
  expect(steps[2]).toContain('Passed on 96% after 1 h 13 min.');
  expect(steps[3]).toContain('Happens by accident less than 1 time in 1,00,000.');

  const members = within(screen.getByRole('table', { name: 'Customers in this ring' }));
  expect(members.getByRole('row', { name: /Rohan Malhotra/ })).toHaveTextContent('No alert yet');
  expect(members.getByRole('link', { name: 'Open the alert for Karan Oberoi' })).toHaveAttribute(
    'href',
    '/alerts?alertId=alert-2',
  );
  expect(members.getByRole('link', { name: 'CT-4' })).toHaveAttribute(
    'href',
    '/cases?caseId=case-4',
  );
  expect(screen.getByText(/83 of 86 groups this strong were real rings/)).toBeInTheDocument();
  expect(screen.getByText(/It never creates an alert/)).toBeInTheDocument();
});

it('shows the first trails of a large ring and the rest on request', async () => {
  const trails = Array.from({ length: 7 }, (_, trail) => trail);
  const { user } = open('/rings?ringId=ring-1', {
    'GET /rings/ring-1': () =>
      jsonResponse(200, {
        ...detail,
        payments: trails.flatMap((n) => [
          paid(`in-${n}`, 'rohan', 'priya', 10_000 + n, '2026-12-20T04:35:00.000Z'),
          paid(`out-${n}`, 'priya', 'karan', 9_500 + n, '2026-12-20T05:48:00.000Z'),
        ]),
        handovers: trails.map((n) => ({
          trail: n,
          customerId: 'priya',
          receivedId: `in-${n}`,
          passedOnId: `out-${n}`,
          evidence: 3,
        })),
      }),
  });
  expect(await screen.findByRole('list', { name: 'Trail 5' })).toBeInTheDocument();
  expect(screen.queryByRole('list', { name: 'Trail 6' })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Show all 7 trails' }));
  expect(screen.getByRole('list', { name: 'Trail 7' })).toBeInTheDocument();
});

it('saves a review of the ring as it was read', async () => {
  let current = detail;
  const { sent, user } = open('/rings?ringId=ring-1', {
    'GET /rings/ring-1': () => jsonResponse(200, current),
    'POST /rings/ring-1/reviews': () => {
      current = { ...detail, ring: { ...detail.ring, toReview: false }, reviews: [review] };
      return jsonResponse(201, review);
    },
  });
  const save = await screen.findByRole('button', { name: 'Save review' });
  await user.click(screen.getByRole('combobox', { name: 'Outcome' }));
  await user.click(await screen.findByRole('option', { name: 'Suspicious (simulated)' }));
  await user.type(screen.getByLabelText('Reason'), 'Too short');
  expect(save).toBeDisabled();
  await user.clear(screen.getByLabelText('Reason'));
  await user.type(screen.getByLabelText('Reason'), review.reason);
  await user.click(save);

  expect(await screen.findByText('Review saved.')).toBeInTheDocument();
  expect(sent('POST /rings/ring-1/reviews')).toEqual([
    { outcome: 'SUSPICIOUS_SIMULATED', reason: review.reason, version: 3 },
  ]);
  const reviews = await screen.findByRole('list', { name: 'Reviews' });
  expect(reviews).toHaveTextContent('Meera Iyer, 21 Dec 2026, 10:30 am IST');
  expect(screen.queryByRole('button', { name: 'Save review' })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Review again' }));
  expect(screen.getByRole('button', { name: 'Save review' })).toBeInTheDocument();
});

it('loads the new payments when the ring changed while it was being read', async () => {
  let version = 3;
  const { sent, user } = open('/rings?ringId=ring-1', {
    'GET /rings/ring-1': () =>
      jsonResponse(200, { ...detail, ring: { ...detail.ring, version, payments: version } }),
    'POST /rings/ring-1/reviews': () => {
      if (version === 4) return jsonResponse(201, review);
      version = 4;
      return jsonResponse(409, { error: { code: 'STALE_VERSION', message: 'It changed.' } });
    },
  });
  await user.click(await screen.findByRole('combobox', { name: 'Outcome' }));
  await user.click(await screen.findByRole('option', { name: 'Inconclusive' }));
  await user.type(screen.getByLabelText('Reason'), review.reason);
  await user.click(screen.getByRole('button', { name: 'Save review' }));

  expect(await screen.findByText(/New payments joined this ring/)).toBeInTheDocument();
  await waitFor(() =>
    expect(screen.getByText('Payments between them').parentElement).toHaveTextContent('4'),
  );
  // What was written is still there, and now goes with the ring as it is.
  await user.click(screen.getByRole('button', { name: 'Save review' }));
  await waitFor(() =>
    expect(sent('POST /rings/ring-1/reviews')).toEqual([
      { outcome: 'INCONCLUSIVE', reason: review.reason, version: 3 },
      { outcome: 'INCONCLUSIVE', reason: review.reason, version: 4 },
    ]),
  );
});

it('asks for a new review when payments joined after the last one', async () => {
  open('/rings?ringId=ring-1', {
    'GET /rings/ring-1': () => jsonResponse(200, { ...detail, reviews: [review] }),
  });
  expect(await screen.findByText(/Payments were added after the last review/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Save review' })).toBeInTheDocument();
  expect(screen.getByRole('list', { name: 'Reviews' })).toHaveTextContent(review.reason);
});

it('pins a ring only to an open case of the investigator that does not have it yet', async () => {
  let pinned = false;
  const { sent, user } = open('/rings?ringId=ring-1', {
    'GET /rings/ring-1': () =>
      jsonResponse(200, {
        ...detail,
        members: detail.members.map((member) => ({
          ...member,
          openCases: {
            rohan: [{ ...openCase, id: 'case-5', number: 'CT-5', ownerId: 'staff-2' }],
            priya: [
              { ...openCase, id: 'case-6', number: 'CT-6', status: 'PENDING_APPROVAL' },
              { ...openCase, id: 'case-7', number: 'CT-7', pinned: true },
            ],
            karan: [{ ...openCase, pinned }],
          }[member.customerId],
        })),
      }),
    'POST /cases/case-4/evidence': () => {
      pinned = true;
      return jsonResponse(201, { id: 'evidence-1' });
    },
  });
  await user.click(await screen.findByRole('button', { name: 'Pin to case CT-4' }));
  expect(await screen.findByText(/Pinned as evidence in/)).toHaveTextContent('CT-4');
  expect(sent('POST /cases/case-4/evidence')).toEqual([{ sourceType: 'RING', sourceId: 'ring-1' }]);
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: /^Pin to case/ })).not.toBeInTheDocument(),
  );
});

it('lets a supervisor read a ring but not review or pin it', async () => {
  open(
    '/rings?ringId=ring-1',
    { 'GET /rings/ring-1': () => jsonResponse(200, detail) },
    'SUPERVISOR',
  );
  expect(await screen.findByText('Waiting for an investigator to review it.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Fraud rings' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Save review' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^Pin to case/ })).not.toBeInTheDocument();
});

it('points from a ring that became part of a larger one to that ring', async () => {
  const merged: RingDetail = {
    ...detail,
    ring: { ...detail.ring, mergedInto: 'ring-9', toReview: false },
    members: [],
    payments: [],
    handovers: [],
    reviews: [review],
  };
  const larger: RingDetail = {
    ...detail,
    ring: { ...detail.ring, id: 'ring-9' },
    reviews: [review],
  };
  const { user } = open('/rings?ringId=ring-1', {
    'GET /rings/ring-1': () => jsonResponse(200, merged),
    'GET /rings/ring-9': () => jsonResponse(200, larger),
  });
  expect(
    await screen.findByRole('heading', { name: 'This ring is now part of a larger one' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('list', { name: 'Reviews' })).toHaveTextContent(review.reason);
  await user.click(screen.getByRole('link', { name: 'Open the larger ring' }));
  expect(await screen.findByRole('heading', { name: /Possible ring of 3/ })).toBeInTheDocument();
  expect(screen.getByText(/Written about a smaller ring/)).toBeInTheDocument();
});

it('offers another try when a ring cannot be loaded', async () => {
  let fails = true;
  const { user } = open('/rings?ringId=ring-1', {
    'GET /rings/ring-1': () =>
      fails
        ? jsonResponse(500, { error: { code: 'INTERNAL', message: 'Something went wrong.' } })
        : jsonResponse(200, detail),
  });
  expect(await screen.findByText(/Something went wrong/)).toBeInTheDocument();
  fails = false;
  await user.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByRole('heading', { name: /Possible ring of 3/ })).toBeInTheDocument();
});

it('shows a pinned ring in its case and lets the lead pin another', async () => {
  const caseItem = {
    id: 'case-4',
    number: 'CT-4',
    customerId: 'karan',
    customerName: 'Karan Oberoi',
    ownerId: 'staff-1',
    ownerName: 'Meera Iyer',
    status: 'INVESTIGATING',
    summary: 'Money went round three accounts.',
    outcome: null,
    updatedAt: '2026-12-20T07:01:00.000Z',
    version: 1,
  };
  const { listRequest, sent, user } = open('/cases?caseId=case-4', {
    'GET /cases/case-4': () =>
      jsonResponse(200, {
        case: caseItem,
        alerts: [],
        reports: [],
        timeline: [],
        relatedEvidence: [],
        accounts: [],
        evidence: [
          {
            id: 'evidence-1',
            sourceType: 'RING',
            sourceId: 'ring-1',
            sha256: 'a'.repeat(64),
            snapshot: { ring: detail.ring, members: item.members, payments: detail.payments },
          },
        ],
      }),
    'GET /rings': () => list([item, { ...item, id: 'ring-2', strength: 3.4 }]),
    'POST /cases/case-4/evidence': () => jsonResponse(201, { id: 'evidence-2' }),
  });

  await user.click(await screen.findByText(/^Fraud ring/, { selector: 'summary' }));
  expect(screen.getByText('Without an alert').parentElement).toHaveTextContent('Rohan Malhotra');
  expect(screen.getByRole('link', { name: 'Open this ring' })).toHaveAttribute(
    'href',
    '/rings?ringId=ring-1',
  );

  await user.click(screen.getByRole('button', { name: 'Pin evidence' }));
  const dialog = await screen.findByRole('dialog', { name: 'Pin evidence' });
  await user.click(within(dialog).getByRole('combobox', { name: 'Evidence type' }));
  await user.click(await screen.findByRole('option', { name: 'Fraud ring' }));
  await waitFor(() => expect(listRequest()).toContain('customerId=karan'));
  await waitFor(() =>
    expect(within(dialog).getByRole('combobox', { name: 'Fraud ring' })).not.toHaveAttribute(
      'aria-disabled',
    ),
  );
  await user.click(within(dialog).getByRole('combobox', { name: 'Fraud ring' }));
  await user.click(await screen.findByRole('option', { name: /\(fair\)$/ }));
  await user.click(within(dialog).getByRole('button', { name: 'Pin evidence' }));
  await waitFor(() =>
    expect(sent('POST /cases/case-4/evidence')).toEqual([
      { sourceType: 'RING', sourceId: 'ring-2' },
    ]),
  );
});
