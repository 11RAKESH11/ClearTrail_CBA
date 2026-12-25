import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { jsonResponse, mockApi, renderApp } from '../test/render';

const account = {
  id: 'a1',
  type: 'SAVINGS',
  number: '100000000001',
  balancePaise: 50_000,
  restriction: 'NONE',
  closedAt: null,
};
const entry = {
  id: 't1',
  type: 'DEPOSIT',
  amountPaise: 50_000,
  postedAt: '2026-12-03T08:30:00Z',
  purposeCode: null,
  reference: 'counter-deposit',
  source: { label: 'Cash counter', accountNumber: null as string | null },
  target: { label: 'Demo Bank account', accountNumber: '•••• 0001' },
  balanceAfterPaise: 50_000,
  direction: 'CREDIT',
};

/** Money in and out for each of 60 days. The amounts are given by how many days ago they were. */
const days = (amounts: Record<number, [number, number]>) =>
  Array.from({ length: 60 }, (_, index) => {
    const [inPaise, outPaise] = amounts[59 - index] ?? [0, 0];
    return { day: `day ${index}`, inPaise, outPaise };
  });
const months = (amounts: [number, number][]) =>
  amounts.map(([inPaise, outPaise], index) => ({
    month: `2026-${String(index + 7).padStart(2, '0')}`,
    inPaise,
    outPaise,
  }));
const flow = {
  months: months([
    [0, 0],
    [0, 0],
    [0, 0],
    [6_000_000, 2_000_000],
    [6_000_000, 2_150_000],
    [6_500_000, 1_950_050],
  ]),
  days: days({
    0: [0, 800_000],
    29: [6_500_000, 1_200_000],
    30: [0, 2_150_000],
    59: [6_000_000, 0],
  }),
  spending: [
    { purpose: 'FAMILY', amountPaise: 1_500_000 },
    { purpose: 'CASH', amountPaise: 500_000 },
  ],
};

type Answers = Parameters<typeof mockApi>[0];

function openStartPage(answers: Answers = {}) {
  const { fetchMock, calls } = mockApi({
    'POST /auth/refresh': () =>
      jsonResponse(200, {
        accessToken: 'token-1',
        expiresIn: 900,
        user: {
          id: 'u1',
          fullName: 'Asha Rao',
          email: 'asha@demobank.test',
          role: 'CUSTOMER',
          mustChangePassword: false,
        },
      }),
    'GET /accounts': () => jsonResponse(200, { accounts: [account] }),
    'GET /accounts/money-flow': () => jsonResponse(200, flow),
    'GET /accounts/a1/transactions': () => jsonResponse(200, { items: [entry], total: 1 }),
    ...answers,
  });
  vi.stubGlobal('fetch', fetchMock);
  renderApp(<App />);
  return calls;
}

/** The card with this heading. */
const card = (name: string) =>
  within(screen.getByRole('heading', { name }).closest<HTMLElement>('.MuiPaper-root')!);

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('greeting', () => {
  it.each([
    ['2026-12-23T18:30:00Z', 'Good morning, Asha'],
    ['2026-12-24T06:29:59Z', 'Good morning, Asha'],
    ['2026-12-24T06:30:00Z', 'Good afternoon, Asha'],
    ['2026-12-24T11:29:59Z', 'Good afternoon, Asha'],
    ['2026-12-24T11:30:00Z', 'Good evening, Asha'],
  ])('at %s says "%s", by the time in India', async (now, words) => {
    vi.useFakeTimers({ now: new Date(now), toFake: ['Date'] });
    openStartPage();
    expect(await screen.findByRole('heading', { name: words })).toBeInTheDocument();
    expect(screen.getByText(/24 December/)).toBeInTheDocument();
  });
});

it('offers two-step sign-in until it is on', async () => {
  const status = { since: null as string | null, recoveryCodesLeft: 0, compulsory: false };
  openStartPage({ 'GET /auth/two-step': () => jsonResponse(200, status) });
  expect(
    await screen.findByRole('heading', { name: 'Turn on two-step sign-in' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Turn it on' })).toHaveAttribute('href', '/two-step');

  cleanup();
  status.since = '2026-12-24T06:30:00Z';
  const calls = openStartPage({ 'GET /auth/two-step': () => jsonResponse(200, status) });
  expect(await screen.findByText('Across 1 account')).toBeInTheDocument();
  await waitFor(() => expect(calls.map(({ key }) => key)).toContain('GET /auth/two-step'));
  await waitFor(() =>
    expect(screen.queryByRole('status', { name: 'Loading what comes first' })).toBeNull(),
  );
  expect(screen.queryByRole('heading', { name: 'Turn on two-step sign-in' })).toBeNull();
});

describe('accounts and activity', () => {
  it('shows balances, a neutral restriction message and links recent activity to the transaction', async () => {
    openStartPage({
      'GET /accounts': () => jsonResponse(200, { accounts: [{ ...account, restriction: 'FULL' }] }),
      'GET /transactions/t1': () => jsonResponse(200, entry),
    });
    expect(await screen.findByText('Restricted. Contact the bank.')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'History and statements for account 100000000001' }),
    ).toHaveAttribute('href', '/history?accountId=a1');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('link', { name: /cash deposit/i }));
    expect(await screen.findByRole('dialog', { name: 'Transaction details' })).toBeInTheDocument();
    expect(await screen.findByText('Reference counter-deposit')).toBeInTheDocument();
  });

  it('adds up all accounts and shows money moved between them once', async () => {
    const moved = {
      ...entry,
      id: 't2',
      type: 'TRANSFER',
      postedAt: '2026-12-04T08:30:00Z',
      purposeCode: 'SAVINGS',
      amountPaise: 20_000,
      direction: 'DEBIT',
      target: { label: 'My current account', accountNumber: '•••• 0002' },
    };
    openStartPage({
      'GET /accounts': () =>
        jsonResponse(200, {
          accounts: [
            account,
            {
              ...account,
              id: 'a2',
              type: 'CURRENT',
              number: '100000000002',
              balancePaise: 12_345_678,
            },
          ],
        }),
      'GET /accounts/a1/transactions': () => jsonResponse(200, { items: [moved, entry] }),
      'GET /accounts/a2/transactions': () =>
        jsonResponse(200, { items: [{ ...moved, direction: 'CREDIT' }] }),
    });
    expect(await screen.findByText('₹1,23,956.78')).toBeInTheDocument();
    expect(screen.getByText('Across 2 accounts')).toBeInTheDocument();
    const activity = within(await screen.findByRole('list', { name: 'Recent transactions' }));
    expect(activity.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      expect.stringMatching(/^My current account4 Dec.*−₹200\.00$/),
      expect.stringMatching(/^Cash deposit3 Dec.*\+₹500\.00$/),
    ]);
  });

  it('says in plain words what each transaction was', async () => {
    const other = { label: 'Demo Bank account', accountNumber: '•••• 0010' };
    const transfer = { ...entry, type: 'TRANSFER', source: other };
    openStartPage({
      'GET /accounts/a1/transactions': () =>
        jsonResponse(200, {
          items: [
            { ...transfer, id: 'salary', purposeCode: 'PAYROLL' },
            { ...transfer, id: 'received', purposeCode: 'FAMILY' },
            { ...entry, id: 'refund', type: 'REFUND' },
            { ...entry, id: 'cash', type: 'WITHDRAWAL', direction: 'DEBIT' },
          ].map((item, index) => ({ ...item, postedAt: `2026-12-0${9 - index}T08:30:00Z` })),
        }),
    });
    const activity = within(await screen.findByRole('list', { name: 'Recent transactions' }));
    expect(activity.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      expect.stringMatching(/^Salary9 Dec/),
      expect.stringMatching(/^Demo Bank account •••• 00108 Dec/),
      expect.stringMatching(/^Refund7 Dec/),
      expect.stringMatching(/^Cash withdrawal6 Dec/),
    ]);
  });

  it('offers another try when the recent activity cannot be loaded', async () => {
    let broken = true;
    openStartPage({
      'GET /accounts/a1/transactions': () =>
        broken ? jsonResponse(500) : jsonResponse(200, { items: [entry] }),
    });
    const message = await screen.findByText('Could not load recent activity for every account.');
    broken = false;
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('link', { name: /cash deposit/i })).toBeInTheDocument();
    expect(message).not.toBeInTheDocument();
  });
});

describe('money in and out', () => {
  it('adds up the last 30 days and compares them with the 30 days before', async () => {
    openStartPage();
    expect(await screen.findByText('₹65,000.00')).toBeInTheDocument();
    expect(card('Money in').getByText('₹65,000.00')).toBeInTheDocument();
    expect(card('Money in').getByText(/^In the last 30 days\./)).toHaveTextContent(
      'In the last 30 days. ₹5,000 more than in the 30 days before.',
    );
    expect(card('Money out').getByText('₹20,000.00')).toBeInTheDocument();
    expect(card('Money out').getByText(/^In the last 30 days\./)).toHaveTextContent(
      'In the last 30 days. ₹1,500 less than in the 30 days before.',
    );
  });

  it('shows each month since the first money, and at least four of them', async () => {
    openStartPage();
    const chart = within(await screen.findByRole('group', { name: 'Cash flow by month' }));
    expect(chart.getAllByRole('img').map((bar) => bar.getAttribute('aria-label'))).toEqual([
      'September 2026\nMoney in ₹0\nMoney out ₹0',
      'October 2026\nMoney in ₹60,000\nMoney out ₹20,000',
      'November 2026\nMoney in ₹60,000\nMoney out ₹21,500',
      'December 2026 so far\nMoney in ₹65,000\nMoney out ₹19,501',
    ]);
  });

  it('shows where the money went', async () => {
    openStartPage();
    await screen.findByText('By purpose, in the last 30 days');
    expect(
      card('Where the money went')
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Family₹15,000', 'Cash₹5,000']);
  });

  it('says so when there is nothing to show yet', async () => {
    openStartPage({
      'GET /accounts': () => jsonResponse(200, { accounts: [] }),
      'GET /accounts/money-flow': () =>
        jsonResponse(200, {
          months: months(Array.from({ length: 6 }, () => [0, 0])),
          days: days({}),
          spending: [],
        }),
    });
    expect(await screen.findByText('You have no accounts yet.')).toBeInTheDocument();
    expect(screen.getByText('Make or receive your first transaction.')).toBeInTheDocument();
    expect(await screen.findByText('Nothing went out in the last 30 days.')).toBeInTheDocument();
    expect(screen.getByText('Money that comes in or goes out will show here.')).toBeInTheDocument();
    expect(card('Money in').getByText(/The same as in the 30 days before\.$/)).toBeInTheDocument();
  });

  it('keeps the accounts and offers another try when it cannot be loaded', async () => {
    let broken = true;
    const calls = openStartPage({
      'GET /accounts/money-flow': () => (broken ? jsonResponse(500) : jsonResponse(200, flow)),
    });
    const message = await screen.findByText(/^Could not load your money in and out\./);
    expect(await screen.findByText('Across 1 account')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Money in' })).not.toBeInTheDocument();
    broken = false;
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('₹65,000.00')).toBeInTheDocument();
    await waitFor(() => expect(message).not.toBeInTheDocument());
    expect(calls.filter(({ key }) => key === 'GET /accounts/money-flow')).toHaveLength(2);
  });
});
