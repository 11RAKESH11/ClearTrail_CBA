import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { greeting, jsonResponse, mockApi, renderApp } from '../test/render';

const asha = {
  id: 'u1',
  email: 'asha@demobank.test',
  fullName: 'Asha Rao',
  role: 'CUSTOMER',
  mustChangePassword: false,
  mustSetUpTwoStep: false,
};
const session = (user: object) => ({ accessToken: 'token-1', expiresIn: 900, user });
const refusal = (status: number, code: string, message: string, details?: object[]) =>
  jsonResponse(status, { error: { code, message, details } });
const signedOut = () => refusal(401, 'UNAUTHENTICATED', 'Please sign in.');
const codes = Array.from({ length: 10 }, (_, i) => `AAAA${i}-BBBBB-CCCCC`);

type Routes = Parameters<typeof mockApi>[0];

function open(path: string, routes: Routes) {
  const { fetchMock, calls } = mockApi(routes);
  vi.stubGlobal('fetch', fetchMock);
  renderApp(<App />, path);
  const sent = (key: string) => calls.filter((call) => call.key === key).map(({ body }) => body);
  return { user: userEvent.setup(), sent };
}

const heading = (name: string | RegExp) => screen.findByRole('heading', { name });
const button = (name: string | RegExp) => screen.getByRole('button', { name });

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe('signing in with a code', () => {
  const ticket = { codeNeeded: true, ticket: 'ticket-1', expiresIn: 300 };

  async function typePassword(routes: Routes) {
    const page = open('/sign-in', {
      'POST /auth/refresh': signedOut,
      'POST /auth/login': () => jsonResponse(200, ticket),
      ...routes,
    });
    await page.user.type(await screen.findByLabelText(/email/i), asha.email);
    await page.user.type(screen.getByLabelText(/^password/i), 'a long test passphrase');
    await page.user.click(button('Sign in'));
    await heading('Enter your code');
    return page;
  }

  it('asks again after a wrong code, and warns the owner about sign-ins without one', async () => {
    const { user, sent } = await typePassword({
      'POST /auth/login/code': (body) =>
        (body as { code: string }).code === '222222'
          ? jsonResponse(200, {
              ...session(asha),
              unfinished: { count: 2, lastAt: '2026-12-24T06:22:00Z' },
            })
          : refusal(403, 'WRONG_CODE', 'This code is not correct.'),
    });
    const field = screen.getByLabelText(/code from your phone/i);
    expect(field).toHaveAttribute('autocomplete', 'one-time-code');
    await user.type(field, '111111{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('This code is not correct.');
    expect(field).toHaveValue('');
    expect(field).toHaveFocus();

    await user.type(field, '222222{Enter}');
    const dialog = await screen.findByRole('dialog', { name: 'Did you try to sign in?' });
    expect(dialog).toHaveTextContent('typed your password 2 times');
    expect(dialog).toHaveTextContent(/24 Dec 2026, 11:52/);
    await user.keyboard('{Escape}');
    await user.click(within(dialog).getByRole('button', { name: 'Change my password' }));
    expect(await heading('Change password')).toBeInTheDocument();
    expect(sent('POST /auth/login/code')).toEqual([
      { ticket: 'ticket-1', code: '111111' },
      { ticket: 'ticket-1', code: '222222' },
    ]);
  });

  it('takes a recovery code instead, and keeps the warning until it is answered', async () => {
    let signedIn = false;
    const unfinished = { count: 1, lastAt: '2026-12-24' };
    const { user, sent } = await typePassword({
      'POST /auth/refresh': () => (signedIn ? jsonResponse(200, session(asha)) : signedOut()),
      'POST /auth/login/code': () => {
        signedIn = true;
        return jsonResponse(200, { ...session(asha), unfinished });
      },
    });
    await user.click(button('Use a recovery code'));
    await user.type(screen.getByLabelText(/recovery code/i), codes[0]!);
    await user.click(button('Sign in'));
    await screen.findByRole('button', { name: 'It was me' });
    // The page is reloaded before the owner has answered.
    cleanup();
    renderApp(<App />, '/');
    await user.click(await screen.findByRole('button', { name: 'It was me' }));
    expect(sessionStorage).toHaveLength(0);
    expect(await heading(greeting('Asha'))).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(sent('POST /auth/login/code')).toEqual([{ ticket: 'ticket-1', code: codes[0] }]);
  });

  it('goes back to the password when the user took too long', async () => {
    const message = 'This took too long. Please sign in again.';
    const { user } = await typePassword({
      'POST /auth/login/code': () => refusal(401, 'SIGN_IN_AGAIN', message),
    });
    await user.type(screen.getByLabelText(/code from your phone/i), '123456{Enter}');
    expect(await heading('Sign in')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(screen.getByLabelText(/^password/i)).toHaveValue('');
  });

  it('goes back to the password with the Back button', async () => {
    const { user } = await typePassword({});
    await user.click(button('Back'));
    expect(await heading('Sign in')).toBeInTheDocument();
    expect(screen.getByLabelText(/email/i)).toHaveValue(asha.email);
    expect(screen.getByLabelText(/^password/i)).toHaveValue('');
  });

  it('waits when the user is locked', async () => {
    const { user } = await typePassword({
      'POST /auth/login/code': () => {
        const response = refusal(429, 'ACCOUNT_LOCKED', 'Too many attempts.');
        response.headers.set('Retry-After', '840');
        return response;
      },
    });
    const field = screen.getByLabelText(/code from your phone/i);
    await user.type(field, '123456{Enter}');
    expect(await screen.findByText('Try again in 840 seconds.')).toBeInTheDocument();
    await user.type(field, '123456');
    expect(button('Sign in')).toBeDisabled();
  });
});

describe('two-step sign-in page', () => {
  const page = (status: object, routes: Routes = {}, user: object = asha) =>
    open('/two-step', {
      'POST /auth/refresh': () => jsonResponse(200, session(user)),
      'GET /me': () => jsonResponse(200, asha),
      'GET /auth/two-step': () =>
        jsonResponse(200, { since: null, recoveryCodesLeft: 0, compulsory: false, ...status }),
      ...routes,
    });
  const on = { since: '2026-12-24T06:22:00Z', recoveryCodesLeft: 10 };

  it('turns it on with the password and a code, and shows the recovery codes', async () => {
    const key = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    const { user, sent } = page(
      {},
      {
        'POST /auth/two-step/setup': (body) =>
          (body as { password: string }).password === 'right'
            ? jsonResponse(200, { key, uri: `otpauth://totp/ClearTrail:x?secret=${key}` })
            : refusal(400, 'VALIDATION', 'Some fields are missing or invalid.', [
                { field: 'password', message: 'The password is incorrect.' },
              ]),
        'POST /auth/two-step/confirm': () => jsonResponse(200, { recoveryCodes: codes }),
      },
    );
    const password = await screen.findByLabelText(/^current password/i);
    await user.type(password, 'wrong');
    await user.click(button('Set up'));
    expect(await screen.findByText('The password is incorrect.')).toBeInTheDocument();
    await user.clear(password);
    await user.type(password, 'right');
    await user.click(button('Set up'));

    expect(await heading('Connect your phone')).toBeInTheDocument();
    expect(button('Back')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /^QR code/ })).toBeInTheDocument();
    expect(screen.getByText('ABCD EFGH IJKL MNOP QRST UVWX YZ23 4567')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /recovery/i })).not.toBeInTheDocument();
    await user.type(screen.getByLabelText(/code from your phone/i), '123456');
    await user.click(button('Turn on'));

    const list = await screen.findByRole('list', { name: 'Recovery codes' });
    // They are shown only once, so nothing may lead away by accident.
    expect(screen.queryByRole('button', { name: 'Back' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'ClearTrail home' })).not.toBeInTheDocument();
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(codes);
    await user.click(button('I have saved them'));
    expect(await heading(greeting('Asha'))).toBeInTheDocument();
    expect(screen.getByText(/Two-step sign-in is on\./)).toBeInTheDocument();
    expect(sent('POST /auth/two-step/confirm')).toEqual([{ code: '123456' }]);
  });

  it('gives new recovery codes and turns it off, each with a code', async () => {
    const { user, sent } = page(
      { ...on, recoveryCodesLeft: 2 },
      {
        'POST /auth/two-step/recovery-codes': () => jsonResponse(200, { recoveryCodes: codes }),
        'POST /auth/two-step/off': () => jsonResponse(204),
      },
    );
    expect(await screen.findByText('24 December 2026')).toBeInTheDocument();
    expect(screen.getByText(/few recovery codes left/)).toBeInTheDocument();
    await user.click(button('Get new recovery codes'));
    await user.type(screen.getByLabelText(/code from your phone/i), '111111{Enter}');
    expect(await screen.findByText(codes[9]!)).toBeInTheDocument();
    await user.click(button('I have saved them'));

    await user.click(await screen.findByRole('button', { name: 'Turn off' }));
    await user.type(screen.getByLabelText(/code from your phone/i), '222222{Enter}');
    expect(await screen.findByText('Two-step sign-in is off.')).toBeInTheDocument();
    expect(sent('POST /auth/two-step/recovery-codes')).toEqual([{ code: '111111' }]);
    expect(sent('POST /auth/two-step/off')).toEqual([{ code: '222222' }]);
  });

  it('cannot be turned off by staff when it is compulsory', async () => {
    page({ ...on, compulsory: true }, {}, { ...asha, role: 'TELLER' });
    expect(await screen.findByText(/you cannot turn it off/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Turn off' })).not.toBeInTheDocument();
  });
});

describe('compulsory for staff', () => {
  const ravi = { ...asha, id: 't1', fullName: 'Ravi Kumar', role: 'TELLER' };
  const off = () => jsonResponse(200, { since: null, recoveryCodesLeft: 0, compulsory: true });

  it('holds staff at the set-up, with only a way to sign out', async () => {
    const { user } = open('/customers', {
      'POST /auth/refresh': () => jsonResponse(200, session({ ...ravi, mustSetUpTwoStep: true })),
      'GET /auth/two-step': off,
      'POST /auth/logout': () => jsonResponse(204),
    });
    expect(await screen.findByText(/asks all staff to use two-step sign-in/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Back' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'ClearTrail home' })).not.toBeInTheDocument();
    await user.click(button('Sign out'));
    expect(await heading('Sign in')).toBeInTheDocument();
  });

  it('takes somebody who is working to the set-up when the rule changes', async () => {
    let compulsory = false;
    const { user } = open('/customers', {
      'POST /auth/refresh': () =>
        jsonResponse(200, session({ ...ravi, mustSetUpTwoStep: compulsory })),
      'GET /customers': () => {
        compulsory = true;
        return refusal(403, 'TWO_STEP_REQUIRED', 'Set up two-step sign-in to continue.');
      },
      'GET /auth/two-step': off,
    });
    await user.type(await screen.findByLabelText(/name or account number/i), 'Asha{Enter}');
    expect(await heading('Two-step sign-in')).toBeInTheDocument();
  });
});

describe('help after a lost phone', () => {
  it('lets a teller reset it only after checking an identity document', async () => {
    let on = true;
    const { user, sent } = open('/customers?customerId=c1', {
      'POST /auth/refresh': () => jsonResponse(200, session({ ...asha, id: 't1', role: 'TELLER' })),
      'GET /customers/c1': () =>
        jsonResponse(200, { id: 'c1', fullName: 'Asha Rao', accounts: [] }),
      'GET /customers/c1/two-step': () => jsonResponse(200, { on }),
      'POST /customers/c1/two-step/reset': () => {
        on = false;
        return jsonResponse(204);
      },
    });
    await user.click(await screen.findByRole('button', { name: 'Customer lost their phone' }));
    const dialog = await screen.findByRole('dialog');
    const reset = within(dialog).getByRole('button', { name: 'Reset' });
    expect(reset).toBeDisabled();
    await user.click(within(dialog).getByRole('checkbox'));
    await user.click(reset);
    expect(await screen.findByText(/Two-step sign-in was reset/)).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Customer lost their phone' }),
      ).not.toBeInTheDocument(),
    );
    expect(sent('POST /customers/c1/two-step/reset')).toEqual([{ identityChecked: true }]);
  });

  it('lets an administrator reset it for staff and make it compulsory', async () => {
    const admin = { ...asha, id: 'a1', role: 'ADMIN' };
    const staff = {
      status: 'ACTIVE',
      version: 1,
      createdAt: '2026-12-03',
      email: 'x@demobank.test',
    };
    const { user, sent } = open('/admin/users', {
      'POST /auth/refresh': () => jsonResponse(200, session(admin)),
      'GET /admin/users': () =>
        jsonResponse(200, {
          items: [
            { ...staff, id: 'a1', fullName: 'Farah Khan', role: 'ADMIN', twoStep: true },
            { ...staff, id: 't1', fullName: 'Ravi Kumar', role: 'TELLER', twoStep: true },
            { ...staff, id: 'i1', fullName: 'Meera Iyer', role: 'INVESTIGATOR', twoStep: false },
          ],
          total: 3,
          staffTwoStep: false,
        }),
      'POST /admin/users/t1/two-step/reset': () => jsonResponse(204),
      'PATCH /admin/sign-in-policy': () =>
        refusal(409, 'SET_UP_FIRST', 'Turn on two-step sign-in for yourself first.'),
    });
    const table = await screen.findByRole('table', { name: 'Staff users' });
    const resets = await within(table).findAllByRole('button', { name: /^Reset two-step/ });
    expect(resets.map((item) => item.getAttribute('aria-label'))).toEqual([
      'Reset two-step sign-in for Ravi Kumar',
    ]);
    await user.click(resets[0]!);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('checkbox')).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Reset' }));
    await waitFor(() => expect(sent('POST /admin/users/t1/two-step/reset')).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await user.click(button('Make it compulsory'));
    const rule = await screen.findByRole('dialog', { name: /compulsory for staff/ });
    await user.click(within(rule).getByRole('button', { name: 'Make it compulsory' }));
    expect(await within(rule).findByRole('alert')).toHaveTextContent('for yourself first');
    expect(sent('PATCH /admin/sign-in-policy')).toEqual([{ staffTwoStep: true }]);
  });
});
