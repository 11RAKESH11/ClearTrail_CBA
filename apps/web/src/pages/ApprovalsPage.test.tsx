import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { useAuth } from '../auth/AuthProvider';
import { jsonResponse, mockApi, renderApp } from '../test/render';
import { ApprovalsPage } from './ApprovalsPage';

afterEach(() => vi.unstubAllGlobals());

function SignedIn() {
  const { state } = useAuth();
  return state.status === 'signedIn' ? <ApprovalsPage /> : null;
}

it('shows a supervisor both sides of a refund before the money moves', async () => {
  const common = {
    status: 'PENDING',
    accountNumber: null,
    requestedBy: 'meera',
    requesterName: 'Meera Iyer',
    deciderName: null,
    version: 1,
    decisionReason: null,
    createdAt: '2026-12-23T14:00:00Z',
    decidedAt: null,
  };
  const refund = {
    ...common,
    id: 'refund-request',
    kind: 'PAYMENT_REFUND',
    resourceId: 'payment',
    reason: 'Spoke to the customer by phone.',
    payload: { amountPaise: 5_000_000, alertId: 'alert-1', caseId: 'case-1' },
    report: {
      id: 'report-1',
      alertId: 'alert-1',
      reason: 'NOT_ME',
      note: null,
      reportedAt: '2026-12-23T13:25:00Z',
      sender: { id: 'asha', name: 'Asha Rao', accountsLocked: 0, restrictedAccounts: [] },
      payment: {
        id: 'payment',
        amountPaise: 7_500_000,
        postedAt: '2026-12-23T11:31:00Z',
        fromAccount: '•••• 0002',
        refund: null,
      },
      receiver: {
        payeeName: 'Rahul Verma',
        bankCode: 'DEMO',
        accountNumber: '•••• 0010',
        account: {
          id: 'farhan-savings',
          type: 'SAVINGS',
          number: '•••• 0010',
          restriction: 'DEBIT',
          requestPending: false,
          closedAt: null,
          holder: { id: 'farhan', name: 'Farhan Ali' },
          balancePaise: 5_000_000,
          sentSincePaise: 2_500_000,
          otherReports: 1,
        },
      },
    },
  };
  const freeze = {
    ...common,
    id: 'freeze-request',
    kind: 'ACCOUNT_RESTRICTION',
    resourceId: 'other-account',
    accountNumber: '•••• 0044',
    reason: 'Money moves on within minutes.',
    payload: { before: 'NONE', target: 'DEBIT', alertId: 'alert-2' },
    report: null,
  };
  let left = 0;
  const { fetchMock, calls } = mockApi({
    'POST /auth/refresh': () =>
      jsonResponse(200, {
        accessToken: 'token',
        expiresIn: 900,
        user: {
          id: 'supervisor',
          email: 'supervisor@demobank.test',
          fullName: 'Kabir Shah',
          role: 'SUPERVISOR',
          mustChangePassword: false,
        },
      }),
    'GET /approvals': () => jsonResponse(200, { items: [refund, freeze], total: 2 }),
    'POST /approvals/refund-request/decision': () =>
      left
        ? jsonResponse(200, {})
        : jsonResponse(422, {
            error: {
              code: 'INSUFFICIENT_FUNDS',
              message: 'Only ₹450.00 is left in the account that received the money.',
            },
          }),
  });
  vi.stubGlobal('fetch', fetchMock);
  renderApp(<SignedIn />, '/approvals');
  const user = userEvent.setup();

  const [first, second] = await screen.findAllByRole('article');
  const item = within(first!);
  expect(item.getByRole('heading', { name: 'Payment refund' })).toBeInTheDocument();
  for (const text of [
    '₹50,000.00 from Farhan Ali •••• 0010 to Asha Rao •••• 0002 · View alert · View case',
    'The payment: ₹75,000.00 on 23 Dec 2026, 5:01 pm IST. Asha Rao says “I did not make this payment”.',
    'Left in Farhan Ali’s account: ₹50,000.00 · Debit freeze · Other reported payments into this account: 1',
  ]) {
    expect(first).toHaveTextContent(text);
  }
  expect(item.getByRole('link', { name: 'View alert' })).toHaveAttribute(
    'href',
    '/alerts?alertId=alert-1',
  );
  expect(item.getByRole('link', { name: 'View case' })).toHaveAttribute(
    'href',
    '/cases?caseId=case-1',
  );
  // Other requests look as they did before.
  expect(second).toHaveTextContent(
    'Account •••• 0044 · Unrestricted to Debit freeze · View alertMoney moves on',
  );

  await user.click(item.getByRole('button', { name: 'Approve' }));
  const dialog = within(await screen.findByRole('dialog'));
  expect(dialog.getByText('Payment refund requested by Meera Iyer')).toBeInTheDocument();
  expect(dialog.getByText(/^₹50,000\.00 from Farhan Ali/)).toBeInTheDocument();
  await user.click(dialog.getByRole('button', { name: 'Approve request' }));
  expect(
    await dialog.findByText('Only ₹450.00 is left in the account that received the money.'),
  ).toBeInTheDocument();
  left = 1;
  await user.click(dialog.getByRole('button', { name: 'Approve request' }));
  await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  const decisions = calls.filter(({ key }) => key.endsWith('/decision'));
  expect(decisions.map(({ body }) => body)).toEqual([
    { decision: 'APPROVE', version: 1, reason: '' },
    { decision: 'APPROVE', version: 1, reason: '' },
  ]);
});
