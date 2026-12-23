import type { PaymentReportReason } from '@cleartrail/core';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import type { Account } from '../api/accounts';
import { App } from '../App';
import { jsonResponse, mockApi, renderApp } from '../test/render';

afterEach(() => vi.unstubAllGlobals());

const account = (id: string, changes: Partial<Account> = {}): Account => ({
  id,
  number: `10000000000${id}`,
  type: 'SAVINGS',
  balancePaise: 500_000,
  restriction: 'NONE',
  closedAt: null,
  ...changes,
});

/** Opens the details of one payment. The bank stores a report the way the real one does. */
function openPayment(accounts: Account[], { sent = true, refuse = false } = {}) {
  const payment = {
    id: 't1',
    type: 'TRANSFER',
    amountPaise: 7_500_000,
    balanceAfterPaise: 500_000,
    direction: sent ? 'DEBIT' : 'CREDIT',
    postedAt: '2026-12-23T11:31:00Z',
    purposeCode: 'OTHER',
    reference: null,
    source: { label: 'Demo Bank account', accountNumber: '•••• 0001' },
    target: { label: 'Farhan Ali', accountNumber: '•••• 0010' },
    report: null as { reason: PaymentReportReason; reportedAt: string } | null,
    canReport: sent,
  };
  const { fetchMock, calls } = mockApi({
    'POST /auth/refresh': () =>
      jsonResponse(200, {
        accessToken: 'token',
        expiresIn: 900,
        user: {
          id: 'u1',
          email: 'asha@demobank.test',
          fullName: 'Asha Rao',
          role: 'CUSTOMER',
          mustChangePassword: false,
        },
      }),
    'GET /accounts': () => jsonResponse(200, { accounts }),
    'GET /accounts/1/transactions': () => jsonResponse(200, { items: [payment], total: 1 }),
    'GET /transactions/t1': () => jsonResponse(200, payment),
    'POST /transactions/t1/report': (body) => {
      const { reason, lockAccounts } = body as {
        reason: PaymentReportReason;
        lockAccounts: boolean;
      };
      payment.canReport = false;
      payment.report = { reason, reportedAt: '2026-12-23T13:25:00Z' };
      if (refuse) {
        return jsonResponse(409, {
          error: { code: 'ALREADY_REPORTED', message: 'You have already reported this payment.' },
        });
      }
      const open = accounts.filter(
        ({ closedAt, restriction }) => !closedAt && restriction === 'NONE',
      );
      if (lockAccounts) for (const item of open) item.restriction = 'DEBIT';
      return jsonResponse(201, {
        ...payment.report,
        lockedAccounts: lockAccounts ? open.length : 0,
      });
    },
  });
  vi.stubGlobal('fetch', fetchMock);
  renderApp(<App />, '/history?transactionId=t1');
  const reports = () =>
    calls.filter(({ key }) => key === 'POST /transactions/t1/report').map(({ body }) => body);
  return { reports, user: userEvent.setup() };
}

const openReport = () => screen.findByRole('button', { name: 'Report this payment' });

it('reports a payment the customer did not make, and locks their accounts with it', async () => {
  const { reports, user } = openPayment([account('1'), account('2')]);
  await user.click(await openReport());
  expect(screen.getByRole('dialog', { name: 'Report this payment' })).toHaveTextContent(
    '₹75,000.00 to Farhan Ali · •••• 0010, sent on 23 Dec 2026, 5:01 pm IST',
  );
  const send = screen.getByRole('button', { name: 'Send report' });
  const lock = screen.getByRole('checkbox', { name: /Lock my accounts now/ });
  expect(send).toBeDisabled();
  expect(lock).not.toBeChecked();

  await user.click(screen.getByRole('radio', { name: /I did not make this payment/ }));
  expect(lock).toBeChecked();
  await user.type(screen.getByLabelText('What happened? (optional)'), ' I was asleep. ');
  await user.click(send);
  const done = await screen.findByRole('dialog', { name: 'The bank has your report' });
  expect(done).toHaveTextContent('Your 2 accounts are locked.');
  expect(within(done).getByRole('link', { name: 'Change password' })).toHaveAttribute(
    'href',
    '/change-password',
  );
  expect(reports()).toEqual([{ reason: 'NOT_ME', note: 'I was asleep.', lockAccounts: true }]);

  // The page behind it has caught up, and the payment cannot be reported again.
  await user.click(within(done).getByRole('button', { name: 'Done' }));
  expect(await screen.findByText('Restricted. Contact the bank.')).toBeInTheDocument();
  expect(await screen.findByText('Reported')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'View transaction t1' }));
  expect(
    await screen.findByText('You reported this payment on 23 Dec 2026, 6:55 pm IST.'),
  ).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Report this payment' })).not.toBeInTheDocument();
});

it('leaves the lock to a customer who was tricked', async () => {
  const { reports, user } = openPayment([account('1')]);
  await user.click(await openReport());
  await user.click(screen.getByRole('radio', { name: /I was tricked into making this payment/ }));
  expect(screen.getByRole('checkbox', { name: /Lock my account now/ })).not.toBeChecked();
  await user.click(screen.getByRole('button', { name: 'Send report' }));
  const done = await screen.findByRole('dialog', { name: 'The bank has your report' });
  expect(done).not.toHaveTextContent('locked');
  expect(within(done).queryByRole('link', { name: 'Change password' })).not.toBeInTheDocument();
  expect(reports()).toEqual([{ reason: 'TRICKED', lockAccounts: false }]);
});

it('does not offer a lock when every open account has one', async () => {
  const { reports, user } = openPayment([
    account('1', { restriction: 'DEBIT' }),
    account('2', { closedAt: '2026-12-01T00:00:00Z' }),
  ]);
  await user.click(await openReport());
  await user.click(screen.getByRole('radio', { name: /I did not make this payment/ }));
  await waitFor(() => expect(screen.queryByRole('checkbox')).not.toBeInTheDocument());
  await user.click(screen.getByRole('button', { name: 'Send report' }));
  await screen.findByRole('dialog', { name: 'The bank has your report' });
  expect(reports()).toEqual([{ reason: 'NOT_ME', lockAccounts: false }]);
});

it('says so when the payment was reported already, and goes back to the details', async () => {
  const { user } = openPayment([account('1')], { refuse: true });
  await user.click(await openReport());
  await user.click(screen.getByRole('radio', { name: /I did not make this payment/ }));
  await user.click(screen.getByRole('button', { name: 'Send report' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'You have already reported this payment.',
  );
  await user.click(screen.getByRole('button', { name: 'Back' }));
  expect(await screen.findByText(/^You reported this payment on/)).toBeInTheDocument();
});

it('offers no report for money that came in', async () => {
  openPayment([account('1')], { sent: false });
  expect(await screen.findByText('Transaction ID t1')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Report this payment' })).not.toBeInTheDocument();
});
