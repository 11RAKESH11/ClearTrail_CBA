import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { jsonResponse, mockApi, renderApp } from '../test/render';

type Answers = Parameters<typeof mockApi>[0];

/** Opens the start page of a member of staff. Gives every address that the page asked for. */
function openStartPage(role: string, answers: Answers) {
  const { fetchMock } = mockApi({
    'POST /auth/refresh': () =>
      jsonResponse(200, {
        accessToken: 'token-1',
        expiresIn: 900,
        user: {
          id: 'u1',
          fullName: 'Meera Iyer',
          email: 'meera@demobank.test',
          role,
          mustChangePassword: false,
        },
      }),
    ...answers,
  });
  const asked: string[] = [];
  vi.stubGlobal('fetch', (input: string, init?: RequestInit) => {
    asked.push(input.replace('/api/v1', ''));
    return fetchMock(input, init);
  });
  renderApp(<App />);
  return asked;
}

const list =
  (items: object[] = [], total = items.length) =>
  () =>
    jsonResponse(200, { items, total });

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-25T06:30:00Z'), toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('investigator', () => {
  const alert = {
    id: 'a1',
    customerName: 'Karan Oberoi',
    level: 'CRITICAL',
    score: 100,
    status: 'IN_REVIEW',
    ruleCodes: ['R04', 'R07'],
    reported: false,
    assigneeId: 'u1',
    createdAt: '2026-12-17T06:30:00Z',
    caseId: null,
    caseNumber: null,
  };

  it.each([
    [
      'their own case',
      { status: 'ESCALATED', caseId: 'c4', caseNumber: 'CT-4' },
      'Start with Karan Oberoi',
      /^Case CT-4: 100 points, raised 8 days ago\.Pass-through · Profile mismatch$/,
      ['Open the case', '/cases?caseId=c4'],
    ],
    [
      'their own alert',
      { createdAt: '2026-12-25T05:30:00Z' },
      'Start with Karan Oberoi',
      /^100 points, raised 1 hour ago\.Pass-through/,
      ['Open the alert', '/alerts?alertId=a1'],
    ],
    [
      'an alert that nobody has yet',
      { status: 'NEW', assigneeId: null },
      'Take the alert about Karan Oberoi',
      /^100 points, raised 8 days ago\. Nobody works on it yet\.Pass-through/,
      ['Open the alert', '/alerts?alertId=a1'],
    ],
  ] as const)('starts with %s', async (_what, changes, title, reason, [button, address]) => {
    openStartPage('INVESTIGATOR', {
      'GET /alerts/next': () => jsonResponse(200, { alert: { ...alert, ...changes } }),
      'GET /alerts': list([{ ...alert, ...changes }]),
      'GET /cases': list(),
    });
    expect(await screen.findByRole('heading', { name: `${title} Critical` })).toBeInTheDocument();
    expect(screen.getByText(reason)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: button })).toHaveAttribute('href', address);
  });

  it('says so when nothing is waiting', async () => {
    openStartPage('INVESTIGATOR', {
      'GET /alerts/next': () => jsonResponse(200, { alert: null }),
      'GET /alerts': list(),
      'GET /cases': list(),
    });
    expect(
      await screen.findByRole('heading', { name: 'Nothing is waiting for you' }),
    ).toBeInTheDocument();
  });

  it('offers another try when it cannot find out what comes first', async () => {
    let broken = true;
    openStartPage('INVESTIGATOR', {
      'GET /alerts/next': () => (broken ? jsonResponse(500) : jsonResponse(200, { alert })),
      'GET /alerts': list([alert]),
      'GET /cases': list(),
    });
    await screen.findByText(/^Could not find out what comes first\./);
    broken = false;
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('heading', { name: /^Start with Karan/ })).toBeInTheDocument();
  });

  it('shows how long each alert has been open', async () => {
    openStartPage('INVESTIGATOR', {
      'GET /alerts/next': () => jsonResponse(200, { alert: null }),
      'GET /alerts': list([alert, { ...alert, id: 'a2', createdAt: '2026-12-25T06:10:00Z' }]),
      'GET /cases': list(),
    });
    const mine = await screen.findAllByRole('link', { name: /^Karan Oberoi/ });
    expect(mine.map((row) => row.textContent)).toEqual([
      expect.stringMatching(/8 days ago$/),
      expect.stringMatching(/20 minutes ago$/),
    ]);
  });
});

describe('supervisor', () => {
  const waiting = [
    {
      id: 'p1',
      kind: 'ACCOUNT_RESTRICTION',
      requesterName: 'Meera Iyer',
      createdAt: '2026-12-20T06:00:00Z',
    },
    {
      id: 'p2',
      kind: 'CASE_CLOSURE',
      requesterName: 'Arjun Menon',
      createdAt: '2026-12-21T06:00:00Z',
    },
  ];
  const work = {
    unassignedAlerts: 3,
    workload: [
      { id: 'meera', fullName: 'Meera Iyer', openAlerts: 1, openCases: 0 },
      { id: 'arjun', fullName: 'Arjun Menon', openAlerts: 2, openCases: 1 },
    ],
  };

  it('starts with the decisions, the oldest first, and shows the work of the team', async () => {
    const asked = openStartPage('SUPERVISOR', {
      'GET /approvals': list(waiting),
      'GET /alerts': list([], 3),
      'GET /cases': list(),
      'GET /analytics/overview': () => jsonResponse(200, work),
    });
    expect(
      await screen.findByRole('heading', { name: '2 requests are waiting for a decision' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('The oldest came 5 days ago: account restriction, asked for by Meera Iyer.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Review requests' })).toHaveAttribute(
      'href',
      '/approvals',
    );
    expect(asked).toContain('/approvals?status=PENDING&order=oldest&pageSize=6');

    const team = within(await screen.findByRole('list', { name: 'Work of the team' }));
    expect(
      team.getAllByRole('link').map((row) => [row.textContent, row.getAttribute('href')]),
    ).toEqual([
      ['Arjun Menon2 alerts · 1 case', '/alerts?open=true&assignee=arjun'],
      ['Meera Iyer1 alert · 0 cases', '/alerts?open=true&assignee=meera'],
      ['Nobody yet3 alerts', '/alerts?open=true&assignee=UNASSIGNED'],
    ]);
    expect(asked).toContain('/analytics/overview?section=operations&from=2026-12-25&to=2026-12-25');
  });

  it('hands out alerts when no decision is waiting', async () => {
    openStartPage('SUPERVISOR', {
      'GET /approvals': list(),
      'GET /alerts': list([], 1),
      'GET /cases': list(),
      'GET /analytics/overview': () => jsonResponse(200, work),
    });
    expect(
      await screen.findByRole('heading', { name: '1 alert has nobody yet' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Hand out alerts' })).toHaveAttribute(
      'href',
      '/alerts?open=true&assignee=UNASSIGNED',
    );
  });

  it('says so when nothing is waiting', async () => {
    openStartPage('SUPERVISOR', {
      'GET /approvals': list(),
      'GET /alerts': list(),
      'GET /cases': list(),
      'GET /analytics/overview': () => jsonResponse(200, { unassignedAlerts: 0, workload: [] }),
    });
    expect(
      await screen.findByRole('heading', { name: 'Nothing is waiting for you' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('There are no investigators yet.')).toBeInTheDocument();
  });
});

describe('administrator', () => {
  const fine = { queueDepth: 2, oldestPendingAgeSeconds: 5, failedTotal: 0, failed: [] };

  it.each([
    ['all is well', fine, 'Payment checks are up to date', /^No check has failed/, false],
    [
      'a check has failed',
      { ...fine, failedTotal: 1 },
      '1 payment check has failed',
      /^Without them an alert could be missing/,
      true,
    ],
    [
      'the checks are late',
      { ...fine, oldestPendingAgeSeconds: 150 },
      'Payment checks are late',
      '2 payments are waiting, the oldest for 2 minutes.',
      true,
    ],
    ['nobody answers', null, 'The system could not be checked', /./, true],
  ])('says when %s', async (_state, health, title, text, hasLink) => {
    const asked = openStartPage('ADMIN', {
      'GET /system/health': () => (health ? jsonResponse(200, health) : jsonResponse(503)),
      'GET /rules': () => jsonResponse(200, { rules: [], changesWaiting: 1 }),
      'GET /admin/users': list([], 5),
    });
    const heading = await screen.findByRole('heading', { name: title });
    const band = within(heading.closest<HTMLElement>('.MuiPaper-root')!);
    expect(band.getAllByText(text)[0]).toBeInTheDocument();
    expect(band.queryAllByRole('link', { name: 'Open system health' })).toHaveLength(
      hasLink ? 1 : 0,
    );

    expect(
      await screen.findByRole('link', { name: 'Rule changes awaiting approval 1' }),
    ).toHaveAttribute('href', '/rules');
    expect(
      await screen.findByRole('link', { name: 'Staff without two-step sign-in 5' }),
    ).toHaveAttribute('href', '/admin/users');
    expect(asked).toContain('/admin/users?status=ACTIVE&twoStep=off&pageSize=1');
  });
});

describe('teller', () => {
  const deposit = {
    id: 't1',
    type: 'DEPOSIT',
    amountPaise: 5_500_000,
    postedAt: '2026-12-25T05:00:00Z',
    customerName: 'Sneha Patil',
    accountNumber: '•••• 0012',
  };
  const withdrawal = {
    ...deposit,
    id: 't2',
    type: 'WITHDRAWAL',
    amountPaise: 200_000,
    postedAt: '2026-12-24T05:00:00Z',
    customerName: 'Vikram Shetty',
  };

  it('finds the next customer and opens their page', async () => {
    const customer = { id: 'c1', fullName: 'Asha Rao', accountNumbers: ['•••• 0001'] };
    const asked = openStartPage('TELLER', {
      'GET /cash-transactions': () =>
        jsonResponse(200, { today: { inPaise: 0, outPaise: 0, entries: 0 }, latest: [] }),
      'GET /customers': list([customer]),
      'GET /customers/c1': () => jsonResponse(200, { ...customer, accounts: [] }),
    });
    expect(await screen.findByRole('heading', { name: 'Who is next?' })).toBeInTheDocument();
    expect(await screen.findByText('No cash today yet.')).toBeInTheDocument();
    expect(screen.getByText('The cash you take in or pay out will show here.')).toBeInTheDocument();

    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Customer name or account number'), 'Asha{Enter}');
    await user.click(await screen.findByRole('button', { name: 'Select Asha Rao' }));
    expect(await screen.findByRole('heading', { name: 'Customer lookup' })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Post a cash transaction' })).toHaveAttribute(
      'href',
      '/cash?customerId=c1',
    );
    // A teller must not find out that a customer is being checked.
    expect(asked.filter((address) => /alert|case|approval|risk/.test(address))).toEqual([]);
  });

  it('shows the latest entries, and opens one', async () => {
    openStartPage('TELLER', {
      'GET /cash-transactions': () =>
        jsonResponse(200, {
          today: { inPaise: 5_500_000, outPaise: 0, entries: 1 },
          latest: [deposit, withdrawal],
        }),
      'GET /transactions/t1': () =>
        jsonResponse(200, {
          ...deposit,
          purposeCode: null,
          reference: 'counter-deposit',
          source: { label: 'Cash counter', accountNumber: null },
          target: { label: 'Sneha Patil', accountNumber: '•••• 0012' },
        }),
    });
    const entries = within(await screen.findByRole('list', { name: 'My latest entries' }));
    expect(entries.getAllByRole('button').map((row) => row.textContent)).toEqual([
      expect.stringMatching(/^Sneha PatilDeposit · 25 Dec, 10:30 am\+₹55,000\.00$/),
      expect.stringMatching(/^Vikram ShettyWithdrawal · 24 Dec, 10:30 am−₹2,000\.00$/),
    ]);
    await userEvent.setup().click(entries.getAllByRole('button')[0]!);
    const details = await screen.findByRole('dialog', { name: 'Transaction details' });
    expect(await within(details).findByText('Reference counter-deposit')).toBeInTheDocument();
  });

  it.each([
    [{ inPaise: 5_500_000, outPaise: 200_000, entries: 3 }, '₹53,000.00', /^more in the drawer/],
    [{ inPaise: 0, outPaise: 200_000, entries: 1 }, '₹2,000.00', /^less in the drawer/],
    [{ inPaise: 200_000, outPaise: 200_000, entries: 2 }, '₹0.00', /^no change in the drawer/],
  ])('compares the drawer with this morning: %o', async (today, difference, words) => {
    openStartPage('TELLER', {
      'GET /cash-transactions': () => jsonResponse(200, { today, latest: [] }),
    });
    expect(await screen.findByText(words)).toBeInTheDocument();
    expect(screen.getAllByText(difference)[0]).toBeInTheDocument();
  });
});
