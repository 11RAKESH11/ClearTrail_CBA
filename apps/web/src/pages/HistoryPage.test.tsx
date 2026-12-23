import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { useAuth } from '../auth/AuthProvider';
import { jsonResponse, mockApi, renderApp } from '../test/render';
import { HistoryPage } from './HistoryPage';

function SignedInHistory() {
  const { state } = useAuth();
  return state.status === 'signedIn' ? <HistoryPage /> : null;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('sends history filters and downloads the dated CSV using the authenticated client', async () => {
  const matched = {
    id: 't1',
    type: 'PAYMENT',
    amountPaise: 12345,
    balanceAfterPaise: 487655,
    direction: 'DEBIT',
    postedAt: '2026-12-03T08:30:00Z',
    purposeCode: 'BILLS',
    reference: null,
    source: { label: 'Demo Bank account', accountNumber: '•••• 0001' },
    target: { label: 'Electricity', accountNumber: '•••• 1515' },
  };
  const fetchMock = vi.fn(async (input: string, _options: RequestInit) => {
    const url = new URL(input, 'http://localhost:5290');
    if (url.pathname.endsWith('/auth/refresh')) {
      return jsonResponse(200, {
        accessToken: 'signed-in-token',
        expiresIn: 900,
        user: {
          id: 'user-1',
          fullName: 'Test Customer',
          email: 'history@demobank.test',
          role: 'CUSTOMER',
          mustChangePassword: false,
        },
      });
    }
    if (url.pathname.endsWith('/accounts')) {
      return jsonResponse(200, {
        accounts: [
          {
            id: 'a1',
            type: 'SAVINGS',
            number: '100000000001',
            closedAt: null,
            balancePaise: 487655,
            restriction: 'NONE',
          },
        ],
      });
    }
    if (url.pathname.endsWith('/transactions/t1')) return jsonResponse(200, matched);
    if (url.pathname.endsWith('/transactions')) {
      const items = url.searchParams.has('from') ? [matched] : [];
      return jsonResponse(200, { items, total: items.length });
    }
    if (url.pathname.endsWith('/statement')) {
      return new Response('Opening balance,5000.00', { headers: { 'Content-Type': 'text/csv' } });
    }
    return jsonResponse(404, {});
  });
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal(
    'URL',
    class extends URL {
      static override createObjectURL = vi.fn(() => 'blob:demo-statement');
      static override revokeObjectURL = vi.fn();
    },
  );
  const download = vi.fn<(filename: string) => void>();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    download(this.download);
  });

  renderApp(<SignedInHistory />, '/history');
  const user = userEvent.setup();
  expect(await screen.findByText('No transactions match these filters.')).toBeInTheDocument();
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-03T18:45:00Z'));
  await user.click(screen.getByRole('button', { name: 'Last 7 days' }));
  expect(screen.getByLabelText('From date')).toHaveValue('2026-11-28');
  expect(screen.getByLabelText('To date')).toHaveValue('2026-12-04');
  await user.click(screen.getByRole('button', { name: 'This month' }));
  expect(screen.getByLabelText('From date')).toHaveValue('2026-12-01');
  now.mockRestore();
  fireEvent.change(screen.getByLabelText('From date'), { target: { value: '2026-12-03' } });
  fireEvent.change(screen.getByLabelText('To date'), { target: { value: '2026-12-03' } });
  await user.type(screen.getByLabelText(/minimum amount/i), '100.12');
  await user.click(screen.getByRole('button', { name: 'Apply filters' }));
  expect(await screen.findByText('Electricity · •••• 1515')).toBeInTheDocument();
  expect(fetchMock.mock.calls.some(([url]) => url.includes('minAmount=10012'))).toBe(true);

  await user.click(screen.getByRole('button', { name: 'View transaction t1' }));
  expect(await screen.findByText('Transaction ID t1')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Close' }));

  await user.click(screen.getByRole('button', { name: 'Download CSV statement' }));
  await waitFor(() =>
    expect(download).toHaveBeenCalledWith('statement-2026-12-03-to-2026-12-03.csv'),
  );
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/v1/accounts/a1/statement?from=2026-12-03&to=2026-12-03',
    expect.objectContaining({ headers: { Authorization: 'Bearer signed-in-token' } }),
  );
});

it('shows what came back from a payment, and which payment a refund belongs to', async () => {
  const bank = (accountNumber: string) => ({ label: 'Demo Bank account', accountNumber });
  const common = { purposeCode: null, reference: null, canReport: false };
  const payment = {
    ...common,
    id: 'payment',
    type: 'TRANSFER',
    amountPaise: 7_500_000,
    postedAt: '2026-12-23T11:31:00Z',
    direction: 'DEBIT',
    balanceAfterPaise: 3_125_000,
    source: bank('•••• 0002'),
    target: { label: 'Rahul Verma', accountNumber: '•••• 0010' },
    report: { reason: 'NOT_ME', reportedAt: '2026-12-23T13:25:00Z' },
    refund: { id: 'back', amountPaise: 5_000_000, postedAt: '2026-12-23T14:05:00Z' },
    refundOf: null,
  };
  const back = {
    ...common,
    id: 'back',
    type: 'REFUND',
    amountPaise: 5_000_000,
    postedAt: '2026-12-23T14:05:00Z',
    direction: 'CREDIT',
    balanceAfterPaise: 8_125_000,
    source: bank('•••• 0010'),
    target: bank('•••• 0002'),
    report: null,
    refund: null,
    refundOf: { id: 'payment', amountPaise: 7_500_000, postedAt: '2026-12-23T11:31:00Z' },
  };
  const { fetchMock } = mockApi({
    'POST /auth/refresh': () =>
      jsonResponse(200, {
        accessToken: 'token',
        expiresIn: 900,
        user: {
          id: 'asha',
          fullName: 'Asha Rao',
          email: 'asha@demobank.test',
          role: 'CUSTOMER',
          mustChangePassword: false,
        },
      }),
    'GET /accounts': () =>
      jsonResponse(200, {
        accounts: [
          {
            id: 'a1',
            type: 'SAVINGS',
            number: '100000000002',
            closedAt: null,
            balancePaise: 8_125_000,
            restriction: 'NONE',
          },
        ],
      }),
    'GET /accounts/a1/transactions': () => jsonResponse(200, { items: [back, payment], total: 2 }),
    'GET /transactions/payment': () => jsonResponse(200, payment),
    'GET /transactions/back': () => jsonResponse(200, back),
  });
  vi.stubGlobal('fetch', fetchMock);
  renderApp(<SignedInHistory />, '/history');
  const user = userEvent.setup();

  const table = within(await screen.findByRole('table', { name: 'Account transactions' }));
  const rows = table.getAllByRole('row').slice(1);
  expect(rows.map((row) => within(row).getAllByRole('cell')[1]!.textContent)).toEqual([
    'Refund',
    'TransferPartly refunded',
  ]);
  expect(rows[0]).toHaveTextContent('Demo Bank account · •••• 0010');
  expect(rows[0]).toHaveTextContent('₹50,000.00');

  await user.click(screen.getByRole('button', { name: 'View transaction payment' }));
  expect(
    await screen.findByText('₹50,000.00 was refunded on 23 Dec 2026, 7:35 pm IST.'),
  ).toBeInTheDocument();
  expect(
    screen.getByText('You reported this payment on 23 Dec 2026, 6:55 pm IST.'),
  ).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Close' }));

  await user.click(await screen.findByRole('button', { name: 'View transaction back' }));
  expect(
    await screen.findByText('Refund of the payment of ₹75,000.00 made on 23 Dec 2026, 5:01 pm IST'),
  ).toBeInTheDocument();
});
