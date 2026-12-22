import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from '../App';
import { jsonResponse, mockApi, renderApp } from '../test/render';

afterEach(() => vi.unstubAllGlobals());

it('masks saved account numbers and confirms beneficiary removal', async () => {
  const initial = {
    id: 'b1',
    name: 'Example Payee',
    accountNumber: '01010101',
    bankCode: 'HARBOR',
  };
  let beneficiaries = [initial];
  const { fetchMock, calls } = mockApi({
    'POST /auth/refresh': () =>
      jsonResponse(200, {
        accessToken: 'token-1',
        expiresIn: 900,
        user: {
          id: 'u1',
          email: 'asha@demobank.test',
          fullName: 'Asha Rao',
          role: 'CUSTOMER',
          mustChangePassword: false,
        },
      }),
    'GET /beneficiaries': () => jsonResponse(200, { beneficiaries }),
    'DELETE /beneficiaries/b1': () => {
      beneficiaries = [];
      return jsonResponse(204);
    },
  });
  vi.stubGlobal('fetch', fetchMock);
  renderApp(<App />, '/beneficiaries');
  const user = userEvent.setup();

  const table = await screen.findByRole('table', { name: 'Saved beneficiaries' });
  expect(within(table).getByText('0101')).toBeInTheDocument();
  expect(within(table).queryByText(initial.accountNumber)).toBeNull();
  const remove = within(table).getByRole('button', { name: /remove example payee/i });
  await user.click(remove);
  let dialog = await screen.findByRole('dialog', { name: 'Remove Example Payee?' });
  await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(calls.filter((call) => call.key.startsWith('DELETE'))).toHaveLength(0);

  await user.click(remove);
  dialog = await screen.findByRole('dialog', { name: 'Remove Example Payee?' });
  await user.click(within(dialog).getByRole('button', { name: 'Remove beneficiary' }));
  expect(await screen.findByText('Beneficiary removed.')).toBeInTheDocument();
  expect(await screen.findByText(/add a beneficiary to send money/i)).toBeInTheDocument();
});
