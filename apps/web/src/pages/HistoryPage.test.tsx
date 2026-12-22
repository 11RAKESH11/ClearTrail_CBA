import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { useAuth } from '../auth/AuthProvider';
import { jsonResponse, renderApp } from '../test/render';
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
