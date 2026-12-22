import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { useAuth } from '../auth/AuthProvider';
import { jsonResponse, mockApi, renderApp } from '../test/render';
import { CashPage } from './CashPage';

afterEach(() => vi.unstubAllGlobals());

function SignedInCashPage() {
  const { state } = useAuth();
  return state.status === 'signedIn' ? <CashPage /> : null;
}

it('confirms a cash deposit and reuses its key after an uncertain response', async () => {
  const { fetchMock, calls } = mockApi({
    'POST /auth/refresh': () =>
      jsonResponse(200, {
        accessToken: 'teller-test-token',
        user: {
          id: 'teller-1',
          email: 'teller@example.test',
          fullName: 'Ravi Kumar',
          role: 'TELLER',
          mustChangePassword: false,
        },
      }),
    'GET /customers/c1': () =>
      jsonResponse(200, {
        id: 'c1',
        fullName: 'Asha Rao',
        accounts: [
          {
            id: 'a1',
            number: '•••• 1234',
            type: 'SAVINGS',
            balancePaise: 0,
            restriction: 'DEBIT',
            closedAt: null,
          },
        ],
      }),
    'POST /cash-transactions': () =>
      calls.filter((call) => call.key === 'POST /cash-transactions').length === 1
        ? jsonResponse(500)
        : jsonResponse(201, {
            transactionId: 't1',
            status: 'POSTED',
            amountPaise: 12_345,
            postedAt: '2026-12-03T00:00:00Z',
            balanceAfterPaise: 12_345,
          }),
    'GET /transactions/t1': () =>
      jsonResponse(200, {
        id: 't1',
        type: 'DEPOSIT',
        amountPaise: 12_345,
        postedAt: '2026-12-03T00:00:00Z',
        reference: 'CASH-123',
        source: { label: 'Cash counter', accountNumber: null },
        target: { label: 'Demo Bank account', accountNumber: '•••• 1234' },
      }),
  });
  vi.stubGlobal('fetch', fetchMock);
  renderApp(<SignedInCashPage />, '/cash?customerId=c1');

  const user = userEvent.setup();
  await user.click(await screen.findByRole('combobox', { name: /^Account/ }));
  await user.click(screen.getByRole('option', { name: /Savings/ }));
  await user.type(screen.getByLabelText(/Amount/), '123.45');
  await user.type(screen.getByLabelText(/Cash reference/), 'CASH-123');
  await user.click(screen.getByRole('button', { name: 'Review transaction' }));
  expect(calls.find((call) => call.key === 'POST /cash-transactions')).toBeUndefined();
  await user.click(screen.getByRole('button', { name: 'Confirm transaction' }));
  await user.click(await screen.findByRole('button', { name: 'Retry transaction' }));
  expect(await screen.findByText('Cash deposit posted.')).toBeInTheDocument();

  const postings = calls.filter((call) => call.key === 'POST /cash-transactions');
  expect(postings).toHaveLength(2);
  expect(postings[0]?.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
  expect(postings[1]).toEqual(postings[0]);
  expect(postings[0]?.body).toEqual({
    accountId: 'a1',
    kind: 'DEPOSIT',
    amountPaise: 12_345,
    reference: 'CASH-123',
  });
  await user.click(screen.getByRole('button', { name: 'View transaction' }));
  expect(await screen.findByRole('dialog', { name: 'Transaction details' })).toBeInTheDocument();
  expect(await screen.findByText('From Cash counter')).toBeInTheDocument();
});
