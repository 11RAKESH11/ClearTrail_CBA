import type { Role } from '@cleartrail/core';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import type { ReportedPayment as Report } from '../api/paymentReports';
import { useAuth } from '../auth/AuthProvider';
import { jsonResponse, mockApi, renderApp } from '../test/render';
import { ReportedPayment } from './ReportedPayment';

afterEach(() => vi.unstubAllGlobals());

const farhansAccount = {
  id: 'farhan-savings',
  type: 'SAVINGS',
  number: '•••• 0010',
  restriction: 'NONE',
  requestPending: false,
  closedAt: null,
  holder: { id: 'farhan', name: 'Farhan Ali' },
  balancePaise: 5_000_000,
  sentSincePaise: 2_500_000,
  otherReports: 0,
} satisfies NonNullable<Report['receiver']['account']>;

const report = (changes: Partial<Report> = {}): Report => ({
  id: 'report-1',
  alertId: 'alert-1',
  reason: 'NOT_ME',
  note: 'I was asleep.',
  reportedAt: '2026-12-23T13:25:00Z',
  sender: { id: 'asha', name: 'Asha Rao', accountsLocked: 0, restrictedAccounts: [] },
  payment: {
    id: 't1',
    amountPaise: 7_500_000,
    postedAt: '2026-12-23T11:31:00Z',
    fromAccount: '•••• 0002',
    refund: null,
  },
  receiver: {
    payeeName: 'Rahul Verma',
    bankCode: 'DEMO',
    accountNumber: '•••• 0010',
    account: farhansAccount,
  },
  ...changes,
});

function show(
  item: Report,
  {
    role = 'INVESTIGATOR' as Role,
    openCase = undefined as { id: string; customerId: string } | undefined,
  } = {},
) {
  const { fetchMock, calls } = mockApi({
    'POST /auth/refresh': () =>
      jsonResponse(200, {
        accessToken: 'token',
        expiresIn: 900,
        user: {
          id: 'staff-1',
          email: 'staff@demobank.test',
          fullName: 'Meera Iyer',
          role,
          mustChangePassword: false,
        },
      }),
    'POST /accounts/farhan-savings/restriction-requests': () => jsonResponse(202, {}),
    'POST /accounts/asha-savings/restriction-requests': () => jsonResponse(202, {}),
    'POST /transactions/t1/refund-requests': () => jsonResponse(202, {}),
  });
  vi.stubGlobal('fetch', fetchMock);
  const changed = vi.fn();
  function SignedIn() {
    const { state } = useAuth();
    return state.status === 'signedIn' ? (
      <ReportedPayment report={item} openCase={openCase} onChanged={changed} />
    ) : null;
  }
  renderApp(<SignedIn />);
  const requests = () => calls.filter(({ key }) => key.endsWith('-requests'));
  return { changed, requests, user: userEvent.setup() };
}

/** Sends the request form that is open, with its account and restriction already chosen. */
async function sendRequest(user: ReturnType<typeof userEvent.setup>) {
  const form = within(await screen.findByRole('dialog'));
  await user.type(form.getByLabelText('Reason'), 'Spoke to the customer by phone.');
  await user.click(form.getByRole('button', { name: 'Submit for approval' }));
  await user.click(await form.findByRole('button', { name: 'Done' }));
}

it('shows what the customer said, where the money is, and asks for a freeze', async () => {
  const { changed, requests, user } = show(report());
  expect(
    await screen.findByRole('heading', { name: '“I did not make this payment”' }),
  ).toBeInTheDocument();
  expect(screen.getByText('I was asleep.')).toBeInTheDocument();
  expect(
    screen.getByText(
      'This is what the customer says, not proof. Check both sides before you decide.',
    ),
  ).toBeInTheDocument();
  const facts = screen
    .getAllByRole('term')
    .map((term) => `${term.textContent}: ${term.nextElementSibling?.textContent}`);
  expect(facts).toEqual([
    'Amount: ₹75,000.00',
    'Sent: 23 Dec 2026, 5:01 pm IST',
    'Payee name: Rahul Verma',
    'To account: Demo Bank •••• 0010',
    'Holder: Farhan Ali',
    'Balance now: ₹50,000.00',
    'Sent out since: ₹25,000.00',
    'State: Unrestricted',
  ]);

  await user.click(screen.getByRole('button', { name: 'Request freeze for Farhan Ali' }));
  await sendRequest(user);
  expect(requests()).toMatchObject([
    {
      key: 'POST /accounts/farhan-savings/restriction-requests',
      body: { target: 'DEBIT', reason: 'Spoke to the customer by phone.', alertId: 'alert-1' },
    },
  ]);
  expect(changed).toHaveBeenCalled();
});

it('asks to open the accounts the customer locked, and leaves out those already asked about', async () => {
  const locked = { type: 'SAVINGS', restriction: 'DEBIT' } as const;
  const { requests, user } = show(
    report({
      sender: {
        id: 'asha',
        name: 'Asha Rao',
        accountsLocked: 2,
        restrictedAccounts: [
          { ...locked, id: 'asha-savings', number: '•••• 0002', requestPending: false },
          { ...locked, id: 'asha-second', number: '•••• 0003', requestPending: true },
        ],
      },
      receiver: {
        ...report().receiver,
        account: { ...farhansAccount, restriction: 'DEBIT' },
      },
    }),
  );
  expect(await screen.findByText('Asha Rao locked their own accounts')).toBeInTheDocument();
  expect(screen.getByText('A request waits for a supervisor.')).toBeInTheDocument();
  // The receiver's account is frozen already.
  expect(screen.queryByRole('button', { name: /Request freeze/ })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Request unlock' }));
  await sendRequest(user);
  expect(requests()).toMatchObject([
    {
      key: 'POST /accounts/asha-savings/restriction-requests',
      body: { target: 'NONE', alertId: 'alert-1' },
    },
  ]);
});

it('takes a supervisor to the request that waits for them', async () => {
  show(
    report({
      receiver: { ...report().receiver, account: { ...farhansAccount, requestPending: true } },
    }),
    { role: 'SUPERVISOR' },
  );
  expect(
    await screen.findByText('A request about Farhan Ali’s account waits for a supervisor.'),
  ).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Open approvals' })).toHaveAttribute(
    'href',
    '/approvals',
  );
  expect(screen.queryByRole('button', { name: /Request freeze/ })).not.toBeInTheDocument();
});

it('keeps a record in the case when the request is about its customer', async () => {
  const { requests, user } = show(report(), {
    openCase: { id: 'case-1', customerId: 'farhan' },
  });
  await user.click(await screen.findByRole('button', { name: 'Request freeze for Farhan Ali' }));
  await sendRequest(user);
  expect(requests()[0]?.body).toEqual({
    target: 'DEBIT',
    reason: 'Spoke to the customer by phone.',
    caseId: 'case-1',
  });
});

/** Farhan's account is frozen, so what is left in it can go back. */
const held = (
  refund: Report['payment']['refund'] = null,
  account: Partial<typeof farhansAccount> = {},
) =>
  report({
    payment: { ...report().payment, refund },
    receiver: {
      ...report().receiver,
      account: { ...farhansAccount, restriction: 'DEBIT', ...account } as typeof farhansAccount,
    },
  });

it('asks for the money that is left, and never for more', async () => {
  const { changed, requests, user } = show(held(null, { otherReports: 2 }));
  await user.click(await screen.findByRole('button', { name: 'Request refund to Asha Rao' }));
  const form = within(await screen.findByRole('dialog'));
  const facts = form
    .getAllByRole('term')
    .map((term) => `${term.textContent}: ${term.nextElementSibling?.textContent}`);
  expect(facts).toEqual([
    'From: Farhan Ali · •••• 0010',
    'Back to: Asha Rao · •••• 0002',
    'The payment: ₹75,000.00',
    'Left in the account: ₹50,000.00',
  ]);
  expect(form.getByText(/^2 other reported payments went into this account too/)).toBeVisible();

  const amount = form.getByLabelText('Amount (₹)');
  const send = form.getByRole('button', { name: 'Submit for approval' });
  expect(amount).toHaveValue('50000');
  expect(send).toBeDisabled();
  await user.type(form.getByLabelText('Reason'), 'Spoke to the customer by phone.');
  for (const wrong of ['50000.01', '0', 'all of it']) {
    await user.clear(amount);
    await user.type(amount, wrong);
    await user.click(send);
    expect(form.getByText('Enter an amount from ₹0.01 to ₹50,000.00.')).toBeVisible();
  }
  expect(requests()).toEqual([]);

  await user.clear(amount);
  await user.type(amount, '20,000.50');
  await user.click(send);
  await user.click(await form.findByRole('button', { name: 'Done' }));
  expect(requests()).toMatchObject([
    {
      key: 'POST /transactions/t1/refund-requests',
      body: { amountPaise: 2_000_050, reason: 'Spoke to the customer by phone.' },
    },
  ]);
  expect(changed).toHaveBeenCalled();
});

it('records a refund in the case it was asked for in', async () => {
  // The case is about the customer who reported the payment. The refund concerns them too.
  const { requests, user } = show(held(), { openCase: { id: 'case-1', customerId: 'asha' } });
  await user.click(await screen.findByRole('button', { name: 'Request refund to Asha Rao' }));
  await sendRequest(user);
  expect(requests()[0]?.body).toMatchObject({ amountPaise: 5_000_000, caseId: 'case-1' });
});

const request = { amountPaise: 4_500_000, decisionReason: null, decidedAt: null };
it.each<[string, Report, string, boolean]>([
  [
    'waits',
    held({ ...request, status: 'PENDING' }),
    'A refund of ₹45,000.00 to Asha Rao waits for a supervisor.',
    false,
  ],
  [
    'is done',
    held({ ...request, status: 'APPROVED', decidedAt: '2026-12-23T14:05:00Z' }),
    '₹45,000.00 was refunded to Asha Rao on 23 Dec 2026, 7:35 pm IST.',
    false,
  ],
  [
    'was sent back',
    held({ ...request, status: 'RETURNED', decisionReason: 'Ask Farhan first.' }),
    'A supervisor sent the request to refund ₹45,000.00 back: “Ask Farhan first.”',
    true,
  ],
  [
    'has to wait for a freeze',
    report(),
    'Once the account is frozen, the money can be refunded to Asha Rao.',
    false,
  ],
  [
    'comes too late',
    held(null, { balancePaise: 0 }),
    'Nothing is left in this account to refund.',
    false,
  ],
])('says when a refund %s', async (_state, item, text, canAsk) => {
  show(item);
  expect(await screen.findByText(text)).toBeInTheDocument();
  expect(screen.queryAllByRole('button', { name: /Request refund/ })).toHaveLength(canAsk ? 1 : 0);
});

it('says that money at another bank is out of reach', async () => {
  show(
    report({
      reason: 'TRICKED',
      note: null,
      receiver: {
        payeeName: 'Skyline Traders',
        bankCode: 'HARBOR',
        accountNumber: '•••• 0101',
        account: null,
      },
    }),
  );
  expect(
    await screen.findByText('It is at Harbor Bank, so it cannot be checked or frozen from here.'),
  ).toBeInTheDocument();
  expect(screen.getByText('This is what the customer says, not proof.')).toBeInTheDocument();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});
