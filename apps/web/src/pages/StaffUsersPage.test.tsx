import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { jsonResponse, mockApi, renderApp } from '../test/render';

const admin = {
  id: 'a1',
  email: 'admin@demobank.test',
  fullName: 'Farah Khan',
  role: 'ADMIN',
  mustChangePassword: false,
};
const ravi = {
  id: 't1',
  email: 'teller@demobank.test',
  fullName: 'Ravi Kumar',
  role: 'TELLER',
  status: 'ACTIVE',
  mustChangePassword: false,
  createdAt: '2026-12-03T00:00:00Z',
  version: 1,
};

afterEach(() => vi.unstubAllGlobals());

describe('staff users page', () => {
  it('lists staff, creates a user and shows the one-time password once', async () => {
    const { fetchMock, calls } = mockApi({
      'POST /auth/refresh': () =>
        jsonResponse(200, { accessToken: 't', expiresIn: 900, user: admin }),
      'GET /admin/users': () =>
        jsonResponse(200, {
          items: [{ ...ravi, id: admin.id, fullName: 'Farah Khan', role: 'ADMIN' }, ravi],
          total: 2,
        }),
      'POST /admin/users': (body) =>
        jsonResponse(201, {
          user: { ...ravi, id: 'n1', ...(body as object), mustChangePassword: true },
          initialPassword: 'Xy7-one-time-pass-20',
        }),
    });
    vi.stubGlobal('fetch', fetchMock);
    renderApp(<App />, '/admin/users');
    const user = userEvent.setup();

    const table = await screen.findByRole('table', { name: 'Staff users' });
    expect(await within(table).findByText('Ravi Kumar')).toBeInTheDocument();
    expect(within(table).getByText('You')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Add staff user' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/full name/i), 'Meera Iyer');
    await user.type(within(dialog).getByLabelText(/email/i), 'meera@demobank.test');
    await user.click(within(dialog).getByRole('button', { name: 'Create' }));

    expect(await screen.findByText('Xy7-one-time-pass-20')).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /admin/users')?.body).toEqual({
      email: 'meera@demobank.test',
      fullName: 'Meera Iyer',
      role: 'INVESTIGATOR',
    });
  }, 10_000);

  it('confirms before disabling and shows a server refusal', async () => {
    const { fetchMock } = mockApi({
      'POST /auth/refresh': () =>
        jsonResponse(200, { accessToken: 't', expiresIn: 900, user: admin }),
      'GET /admin/users': () => jsonResponse(200, { items: [ravi], total: 1 }),
      'PATCH /admin/users/t1': () =>
        jsonResponse(409, {
          error: { code: 'STALE_VERSION', message: 'This user was changed by someone else.' },
        }),
    });
    vi.stubGlobal('fetch', fetchMock);
    renderApp(<App />, '/admin/users');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Disable' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('signed out everywhere');
    await user.click(within(dialog).getByRole('button', { name: 'Disable' }));
    expect(
      await within(dialog).findByText('This user was changed by someone else.'),
    ).toBeInTheDocument();
  });
});
