import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from '../App';
import { jsonResponse, mockApi, renderApp } from '../test/render';

afterEach(() => vi.unstubAllGlobals());

it('shows balances, a neutral restriction message and links recent activity to the transaction', async () => {
  const account = {
    id: 'a1',
    type: 'SAVINGS',
    number: '100000000001',
    balancePaise: 50_000,
    restriction: 'FULL',
    closedAt: null,
  };
  const entry = {
    id: 't1',
    type: 'DEPOSIT',
    amountPaise: 50_000,
    postedAt: '2026-12-03T08:30:00Z',
    purposeCode: null,
    reference: 'counter-deposit',
    source: { label: 'Cash counter', accountNumber: null },
    target: { label: 'Demo Bank account', accountNumber: '•••• 0001' },
    balanceAfterPaise: 50_000,
    direction: 'CREDIT',
  };
  const { fetchMock } = mockApi({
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
    'GET /accounts/a1/transactions': () => jsonResponse(200, { items: [entry], total: 1 }),
    'GET /transactions/t1': () => jsonResponse(200, entry),
  });
  vi.stubGlobal('fetch', fetchMock);
  renderApp(<App />);
  expect(await screen.findByText('Restricted. Contact the bank.')).toBeInTheDocument();
  expect(
    screen.getByRole('link', { name: 'History and statements for account 100000000001' }),
  ).toHaveAttribute('href', '/history?accountId=a1');
  const user = userEvent.setup();
  await user.click(await screen.findByRole('link', { name: /cash deposit/i }));
  expect(await screen.findByRole('dialog', { name: 'Transaction details' })).toBeInTheDocument();
  expect(await screen.findByText('Reference counter-deposit')).toBeInTheDocument();
});
