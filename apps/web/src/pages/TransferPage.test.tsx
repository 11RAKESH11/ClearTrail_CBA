import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { useAuth } from '../auth/AuthProvider';
import { jsonResponse, mockApi, renderApp } from '../test/render';
import { TransferPage } from './TransferPage';

const accounts = [
  { id: 'a1', number: '100000000001', type: 'SAVINGS', balancePaise: 500_000 },
  { id: 'a2', number: '100000000002', type: 'CURRENT', balancePaise: 0 },
].map((account) => ({ ...account, restriction: 'NONE', closedAt: null }));
const session = {
  accessToken: 'token-1',
  expiresIn: 900,
  user: {
    id: 'u1',
    email: 'asha@demobank.test',
    fullName: 'Asha Rao',
    role: 'CUSTOMER',
    mustChangePassword: false,
  },
};

function SignedInTransfer() {
  const { state } = useAuth();
  return state.status === 'signedIn' ? <TransferPage /> : null;
}

afterEach(() => vi.unstubAllGlobals());

it('reviews a transfer, then retries an uncertain posting with the same key and body', async () => {
  let postingCount = 0;
  const { fetchMock, calls } = mockApi({
    'POST /auth/refresh': () => jsonResponse(200, session),
    'GET /accounts': () => jsonResponse(200, { accounts }),
    'GET /beneficiaries': () => jsonResponse(200, { beneficiaries: [] }),
    'POST /transfers': () => {
      postingCount += 1;
      if (postingCount === 1) return jsonResponse(500);
      return jsonResponse(201, {
        transactionId: 't1',
        status: 'POSTED',
        amountPaise: 12_345,
        balanceAfterPaise: 487_655,
        postedAt: '2026-12-03T10:00:00Z',
      });
    },
  });
  vi.stubGlobal('fetch', fetchMock);
  renderApp(<SignedInTransfer />, '/transfer');
  const user = userEvent.setup();

  await user.click(await screen.findByRole('combobox', { name: /from account/i }));
  await user.click(screen.getByRole('option', { name: /100000000001/ }));
  await user.click(screen.getByRole('combobox', { name: /to account/i }));
  await user.click(screen.getByRole('option', { name: /100000000002/ }));
  await user.type(screen.getByLabelText(/amount/i), '123.45');
  await user.click(screen.getByRole('button', { name: 'Review transfer' }));
  expect(screen.getByText('₹123.45')).toBeInTheDocument();
  expect(postingCount).toBe(0);

  await user.click(screen.getByRole('button', { name: 'Confirm transfer' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('We could not confirm this transfer');
  expect(screen.getByRole('button', { name: 'Edit details' })).toBeDisabled();
  await user.click(screen.getByRole('button', { name: 'Retry transfer' }));
  expect(await screen.findByText('Reference t1')).toBeInTheDocument();
  expect(screen.getByText('Balance after transfer ₹4,876.55')).toBeInTheDocument();

  const [original, retry] = calls.filter(({ key }) => key === 'POST /transfers');
  expect(original?.body).toEqual({
    sourceAccountId: 'a1',
    targetAccountId: 'a2',
    amountPaise: 12_345,
    purposeCode: 'OTHER',
  });
  expect(original?.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/i);
  expect(retry).toEqual(original);
});
