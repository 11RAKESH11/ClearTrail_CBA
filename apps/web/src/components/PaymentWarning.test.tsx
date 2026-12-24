import type { NameCheck, PaymentWarningAnswer, UnusualPayment } from '@cleartrail/core';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AlertDetail, AlertEvaluation } from '../api/alerts';
import { App } from '../App';
import { jsonResponse, mockApi, renderApp } from '../test/render';
import { PayerWasWarned, PaymentWarning } from './PaymentWarning';

afterEach(() => vi.unstubAllGlobals());

const signedIn = (role: string) =>
  jsonResponse(200, {
    accessToken: 'token-1',
    expiresIn: 900,
    user: {
      id: 'u1',
      email: 'asha@demobank.test',
      fullName: 'Asha Rao',
      role,
      mustChangePassword: false,
    },
  });
const newPayee: UnusualPayment = {
  reason: 'NEW_PAYEE',
  recentPaise: 0,
  usualPaise: null,
  largestPaise: 18_500_00,
};
const receipt = () =>
  jsonResponse(201, {
    transactionId: 't1',
    status: 'POSTED',
    amountPaise: 75_000_00,
    balanceAfterPaise: 139_231_00,
    postedAt: '2026-12-24T10:00:00Z',
  });

describe('paying a saved payee', () => {
  const details = {
    sourceAccountId: 'a1',
    beneficiaryId: 'b1',
    amountPaise: 75_000_00,
    purposeCode: 'OTHER',
  };
  const checks = 'POST /transfers/checks';
  const payments = 'POST /transfers';

  /** Fills in a payment of ₹75,000 and goes to the review. */
  async function review({
    check,
    name = 'MATCH',
    payment = [receipt()],
  }: {
    check: UnusualPayment | null | Response;
    name?: NameCheck;
    payment?: Response[];
  }) {
    const { fetchMock, calls } = mockApi({
      'POST /auth/refresh': () => signedIn('CUSTOMER'),
      'GET /accounts': () =>
        jsonResponse(200, {
          accounts: [
            {
              id: 'a1',
              number: '100000000001',
              type: 'SAVINGS',
              balancePaise: 214_231_00,
              restriction: 'NONE',
              closedAt: null,
            },
          ],
        }),
      'GET /beneficiaries': () =>
        jsonResponse(200, {
          beneficiaries: [
            { id: 'b1', name: 'Farhan Ali', bankCode: 'DEMO', accountNumber: '•••• 0721' },
          ],
        }),
      'GET /beneficiaries/name-checks': () =>
        jsonResponse(200, { nameChecks: [{ beneficiaryId: 'b1', result: name }] }),
      [checks]: () =>
        check instanceof Response
          ? check
          : jsonResponse(200, { warning: check && { id: 'w1', ...check } }),
      [payments]: () => payment.shift()!,
    });
    vi.stubGlobal('fetch', fetchMock);
    renderApp(<App />, '/transfer');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('combobox', { name: /from account/i }));
    await user.click(screen.getByRole('option', { name: /100000000001/ }));
    await user.click(screen.getByRole('radio', { name: 'Saved payee' }));
    await user.click(await screen.findByRole('combobox', { name: /^payee/i }));
    await user.click(screen.getByRole('option', { name: /Farhan Ali/ }));
    await user.type(screen.getByLabelText(/amount/i), '75000');
    await user.click(screen.getByRole('button', { name: 'Review transfer' }));
    await screen.findByRole('heading', { name: 'Review transfer' });
    return { user, sent: (key: string) => calls.filter((call) => call.key === key) };
  }

  const pay = () => screen.findByRole('button', { name: 'Pay anyway' });
  const reasons = () =>
    within(screen.getByRole('alert'))
      .getAllByRole('listitem')
      .map((item) => item.textContent);

  it('says why it is unusual, asks one question, and keeps the answer', async () => {
    const { user, sent } = await review({ check: newPayee });
    expect(await pay()).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('This payment is unusual for you');
    expect(reasons()).toEqual([
      'You have not paid this account before.',
      'The most you have sent to anybody in the last 90 days is ₹18,500.00.',
    ]);

    await user.click(screen.getByRole('radio', { name: /from a new number/ }));
    expect(screen.getByText('Call them before you pay')).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: /my money is in danger/ }));
    expect(screen.queryByText('Call them before you pay')).toBeNull();
    expect(screen.getByText('This is almost certainly a scam')).toBeInTheDocument();

    await user.click(await pay());
    expect(await screen.findByText('Transfer completed')).toBeInTheDocument();
    expect(sent(checks).map(({ body }) => body)).toEqual([details]);
    expect(sent(payments).map(({ body }) => body)).toEqual([
      { ...details, warning: { id: 'w1', answer: 'DANGER' } },
    ]);
  });

  it('sends nothing when the customer decides not to pay', async () => {
    const { user, sent } = await review({ check: newPayee });
    await user.click(await screen.findByRole('button', { name: 'Do not pay' }));
    expect(screen.getByRole('heading', { name: 'Nothing was sent' })).toHaveFocus();
    expect(screen.getByText('₹75,000.00 is still in your account.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open history' })).toHaveAttribute('href', '/history');
    expect(screen.queryByRole('list', { name: 'Transfer progress' })).toBeNull();
    expect(sent(payments)).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'Make another transfer' }));
    expect(screen.getByLabelText(/amount/i)).toHaveValue('');
  });

  it('repeats an uncertain payment with the same answer', async () => {
    const { user, sent } = await review({
      check: newPayee,
      payment: [jsonResponse(500), receipt()],
    });
    await user.click(await screen.findByRole('radio', { name: 'None of these' }));
    await user.click(await pay());
    expect(await screen.findByText(/We could not confirm this transfer/)).toBeInTheDocument();
    // The money may have moved, so the answer is fixed and "nothing was sent" is not on offer.
    for (const choice of screen.getAllByRole('radio')) expect(choice).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Do not pay' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Retry transfer' }));
    expect(await screen.findByText('Transfer completed')).toBeInTheDocument();
    const [first, second] = sent(payments);
    expect(first!.body).toMatchObject({ warning: { id: 'w1', answer: 'NONE' } });
    expect(second).toEqual(first);
  });

  it.each([
    ['nothing is unusual', null],
    ['the check fails', jsonResponse(503)],
    ['there were too many checks', jsonResponse(429)],
  ])('goes on as before when %s', async (_name, check) => {
    const { user, sent } = await review({ check });
    const confirm = await screen.findByRole('button', { name: 'Confirm transfer' });
    await vi.waitFor(() => expect(confirm).toBeEnabled());
    expect(screen.queryByRole('alert')).toBeNull();
    await user.click(confirm);
    expect(await screen.findByText('Transfer completed')).toBeInTheDocument();
    expect(sent(payments).map(({ body }) => body)).toEqual([details]);
  });

  it('puts a wrong name and an unusual payment into one warning', async () => {
    await review({ check: newPayee, name: 'NO_MATCH' });
    await pay();
    await screen.findByText('Does not match');
    expect(reasons()).toEqual([
      'You saved this payee as Farhan Ali, but the account is in a different name.',
      'You have not paid this account before.',
      'The most you have sent to anybody in the last 90 days is ₹18,500.00.',
    ]);
  });

  it('offers not to pay when only the name is wrong, without a question', async () => {
    const { user } = await review({ check: null, name: 'NO_MATCH' });
    expect(await pay()).toBeEnabled();
    expect(screen.queryByRole('radio')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Do not pay' }));
    expect(screen.getByRole('heading', { name: 'Nothing was sent' })).toBeInTheDocument();
  });
});

const known: UnusualPayment = {
  reason: 'MUCH_MORE',
  recentPaise: 0,
  usualPaise: 2_185_00,
  largestPaise: 90_000_00,
};

describe('the reasons, as the customer and as staff read them', () => {
  it.each<[string, UnusualPayment, string[], string]>([
    [
      'a payee from this week',
      { ...newPayee, recentPaise: 7_500_00, largestPaise: 7_500_00 },
      [
        'You first paid this account in the last 7 days, and have sent it ₹7,500.00 so far.',
        'The most you have sent to anybody in the last 90 days is ₹7,500.00.',
      ],
      'They had first paid this account within the 7 days before, ₹7,500.00 in all. ' +
        'The most they had sent to anybody in the 90 days before was ₹7,500.00.',
    ],
    [
      'far more than ever',
      known,
      ['The most you have sent to this account before is ₹2,185.00.'],
      'The most they had sent to this account before was ₹2,185.00.',
    ],
    [
      'far more than ever, and not the first time this week',
      { ...known, recentPaise: 25_000_00 },
      ['You sent this account ₹25,000.00 in the last 7 days. Before that, the most was ₹2,185.00.'],
      'The most they had sent to this account before was ₹2,185.00. ' +
        'In the 7 days before, it got ₹25,000.00.',
    ],
    [
      'an account they reported',
      { ...known, reason: 'REPORTED_PAYEE' },
      ['You told the bank that a payment to this account was fraud.'],
      'They had reported an earlier payment to this account as fraud.',
    ],
  ])('%s', async (_name, warning, forCustomer, forStaff) => {
    const answer: PaymentWarningAnswer = 'SELLER';
    renderApp(
      <>
        <PaymentWarning
          warning={warning}
          amountPaise={75_000_00}
          wrongName={null}
          answer={null}
          disabled={false}
          onAnswer={() => {}}
        />
        <PayerWasWarned
          warning={{ ...warning, transactionId: 't1', answer }}
          amountPaise={75_000_00}
        />
      </>,
    );
    const items = within(await screen.findByRole('alert')).getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual(forCustomer);
    expect(screen.getByText(forStaff)).toBeInTheDocument();
    expect(
      screen.getByText(
        'They paid anyway, and told the bank: “I am buying something from a person I have not met”',
      ),
    ).toBeInTheDocument();
  });
});

it('shows staff the warning with the payment it was about', async () => {
  const evaluation = (id: string, amountPaise: number): AlertEvaluation => ({
    id: `e-${id}`,
    transactionId: id,
    rawPoints: 40,
    score: 40,
    contextPoints: 0,
    level: 'MEDIUM',
    floor: null,
    riskContext: {},
    engineVersion: 'rules-1',
    evaluatedAt: '2026-12-24T10:00:01Z',
    postedAt: '2026-12-24T10:00:00Z',
    amountPaise,
    transactionType: 'TRANSFER',
  });
  const detail: AlertDetail = {
    alert: {
      id: 'alert-1',
      customerId: 'c1',
      customerName: 'Farhan Ali',
      assigneeId: null,
      assigneeName: null,
      status: 'NEW',
      level: 'MEDIUM',
      score: 40,
      ruleCodes: [],
      reported: false,
      disposition: null,
      rationale: null,
      previousAlertId: null,
      createdAt: '2026-12-24T10:00:01Z',
      lastActivityAt: '2026-12-24T10:00:01Z',
      closedAt: null,
      version: 1,
    },
    reports: [],
    evaluations: [evaluation('t1', 75_000_00), evaluation('t2', 500_00)],
    results: [],
    warnings: [{ ...newPayee, transactionId: 't1', answer: 'NONE' }],
    timeline: [],
    timelineTruncated: false,
    related: [],
    accounts: [],
    latestDisposition: null,
    relatedCase: null,
  };
  const { fetchMock } = mockApi({
    'POST /auth/refresh': () => signedIn('INVESTIGATOR'),
    'GET /alerts/updates': () => jsonResponse(200, { unseen: 0, items: [] }),
    'GET /alerts': () => jsonResponse(200, { items: [detail.alert], total: 1 }),
    'GET /alerts/assignees': () => jsonResponse(200, { items: [] }),
    'GET /alerts/alert-1': () => jsonResponse(200, detail),
  });
  vi.stubGlobal('fetch', fetchMock);
  renderApp(<App />, '/alerts?alertId=alert-1');
  const notes = await screen.findAllByRole('heading', {
    name: 'The payer was warned before this payment',
  });
  expect(notes).toHaveLength(1);
  const payment = notes[0]!.closest('.MuiPaper-root')!;
  expect(payment).toHaveTextContent('₹75,000.00');
  expect(payment).toHaveTextContent('They had never paid this account before.');
  expect(payment).toHaveTextContent(
    'They paid anyway, and said it was none of the common scams we asked about.',
  );
});
