import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from '../App';
import { jsonResponse, mockApi, renderApp } from '../test/render';

afterEach(() => vi.unstubAllGlobals());

it('shows rule amounts in rupees and saves drafts in paise', async () => {
  const activeVersion = {
    id: 'v1',
    version: 1,
    baseVersion: null,
    params: { amountThresholdPaise: 100_000_000, windowDays: 7 },
    points: 40,
    floor: 'HIGH',
    policy: 'ALWAYS',
    enabled: true,
    status: 'ACTIVE',
    authorId: null,
    createdAt: '2026-12-03T12:58:00.000Z',
  };
  const { fetchMock, calls } = mockApi({
    'POST /auth/refresh': () =>
      jsonResponse(200, {
        accessToken: 'token-1',
        expiresIn: 900,
        user: {
          id: 'u1',
          email: 'admin@demobank.test',
          fullName: 'Farah Khan',
          role: 'ADMIN',
          mustChangePassword: false,
        },
      }),
    'GET /rules': () =>
      jsonResponse(200, {
        rules: [
          { id: 'r1', code: 'R01', name: 'High value', description: 'Large.', activeVersion },
        ],
      }),
    'GET /rules/r1/versions': () => jsonResponse(200, { versions: [] }),
    'POST /rules/r1/versions': () => jsonResponse(201, { ...activeVersion, id: 'v2', version: 2 }),
  });
  vi.stubGlobal('fetch', fetchMock);
  renderApp(<App />, '/rules');
  const user = userEvent.setup();

  expect(await screen.findByText('₹10,00,000.00')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Create draft' }));
  const dialog = await screen.findByRole('dialog', { name: 'Draft R01 changes' });
  const amount = within(dialog).getByLabelText(/Amount threshold/);
  expect(amount).toHaveValue(1_000_000);
  await user.clear(amount);
  await user.type(amount, '750000.50');
  await user.click(within(dialog).getByRole('button', { name: 'Save draft' }));

  await waitFor(() =>
    expect(calls.find((call) => call.key === 'POST /rules/r1/versions')?.body).toMatchObject({
      params: { amountThresholdPaise: 75_000_050, windowDays: 7 },
      points: 40,
      baseVersion: 1,
    }),
  );
});
