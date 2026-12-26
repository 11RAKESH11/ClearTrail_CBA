import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { greeting, jsonResponse, mockApi, renderApp } from './test/render';

const asha = {
  id: 'u1',
  email: 'asha@demobank.test',
  fullName: 'Asha Rao',
  role: 'CUSTOMER',
  mustChangePassword: false,
};
const session = (user: object) => ({ accessToken: 'token-1', expiresIn: 900, user });
const signedOut = () =>
  jsonResponse(401, { error: { code: 'UNAUTHENTICATED', message: 'Please sign in.' } });

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('landing page', () => {
  it('shows a signed-out visitor the landing page with a way to sign in', async () => {
    const { fetchMock } = mockApi({ 'POST /auth/refresh': signedOut });
    vi.stubGlobal('fetch', fetchMock);
    renderApp(<App />, '/');
    expect(
      await screen.findByRole('heading', { name: 'Follow the money. Find the risk.' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Circular flow')).toBeInTheDocument();
    await userEvent.setup().click(screen.getAllByRole('link', { name: 'Sign in' })[0]!);
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('shows what protects a customer, and has a section for every link in the menu', async () => {
    const { fetchMock } = mockApi({ 'POST /auth/refresh': signedOut });
    vi.stubGlobal('fetch', fetchMock);
    renderApp(<App />, '/');
    const section = within(await screen.findByRole('region', { name: 'Safer everyday banking' }));
    expect(section.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      'Know who you are paying',
      'A warning before an unusual payment',
      'Report a payment and lock the account',
      'A stolen password is not enough',
    ]);
    expect(section.getAllByRole('img', { name: /./ })).toHaveLength(4);

    const menu = within(screen.getByRole('navigation', { name: 'Page sections', hidden: true }));
    const targets = menu
      .getAllByRole('link', { hidden: true })
      .map((link) => link.getAttribute('href')!.slice(1));
    expect(targets).toContain('safer-banking');
    for (const id of targets) expect(document.getElementById(id)).toBeInTheDocument();
  });

  it('shows one screen of the investigation at a time', async () => {
    const { fetchMock } = mockApi({ 'POST /auth/refresh': signedOut });
    vi.stubGlobal('fetch', fetchMock);
    renderApp(<App />, '/');
    const tour = within(
      await screen.findByRole('region', { name: 'Built for real investigation work' }),
    );
    expect(tour.getAllByRole('button')).toHaveLength(5);
    expect(tour.getByRole('button', { expanded: true })).toHaveTextContent(
      'New alerts arrive by themselves',
    );
    expect(tour.getByRole('img')).toHaveAccessibleName(/^List of the latest alerts/);

    await userEvent
      .setup()
      .click(tour.getByRole('button', { name: 'Find people who work together' }));
    expect(tour.getByRole('button', { expanded: true })).toHaveTextContent(
      'Find people who work together',
    );
    expect(tour.getByRole('img')).toHaveAccessibleName(/^Possible ring of three customers/);
    expect(tour.getByText(/^The ring finder follows money/)).toBeVisible();
    expect(tour.getByText(/^The bell shows a new alert/)).not.toBeVisible();
  });

  it('shows the measured results', async () => {
    const { fetchMock } = mockApi({ 'POST /auth/refresh': signedOut });
    vi.stubGlobal('fetch', fetchMock);
    renderApp(<App />, '/');
    const results = await screen.findByRole('region', { name: 'Tested before it was used' });
    expect(results).toHaveTextContent('166 of 192hidden fraud rings');
    expect(results).toHaveTextContent('64%of the 20 customers with the highest ML score');
    expect(results).toHaveTextContent('With the rules alone it was 49%.');
    expect(results).toHaveTextContent('81%of suspicious customers reached the top 20');
  });

  it('counts up to the measured results when they come into view', async () => {
    const { fetchMock } = mockApi({ 'POST /auth/refresh': signedOut });
    vi.stubGlobal('fetch', fetchMock);
    let comeIntoView: (() => void) | undefined;
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(tell: (entries: { isIntersecting: boolean }[]) => void) {
          comeIntoView = () => tell([{ isIntersecting: true }]);
        }
        observe() {}
        disconnect() {}
      },
    );
    renderApp(<App />, '/');
    const last = within(
      await screen.findByRole('region', { name: 'Tested before it was used' }),
    ).getAllByRole('listitem')[2];
    expect(last).toHaveTextContent(/^81%/);
    // The page starts to watch the numbers a moment after it has shown them.
    await waitFor(() => expect(comeIntoView).toBeDefined());
    comeIntoView?.();
    await waitFor(() => expect(last).toHaveTextContent(/^[1-7]?\d%/));
    await waitFor(() => expect(last).toHaveTextContent(/^81%/));
  });

  it('follows the money beside the headline, and again after a click on the logo', async () => {
    const { fetchMock } = mockApi({ 'POST /auth/refresh': signedOut });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('scrollTo', vi.fn());
    renderApp(<App />, '/');
    const story = { name: 'Where ₹5,50,000 went' };
    const list = await screen.findByRole('list', story);
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((stop) => stop.textContent),
    ).toEqual([
      'RMRohan MalhotraSent at 10:05 am₹5,50,000',
      'PDPriya DeshmukhPassed on at 11:18 am₹5,30,000',
      'KOKaran OberoiSent back at 12:31 pm₹5,10,000',
      'RMRohan MalhotraBack where it started',
    ]);
    expect(screen.getByRole('figure')).toHaveTextContent(
      /Circular flow foundCritical93% came back in 2 hours 26 minutes$/,
    );

    await userEvent.setup().click(screen.getByRole('link', { name: 'ClearTrail home' }));
    expect(list).not.toBeInTheDocument();
    expect(screen.getByRole('list', story)).toBeInTheDocument();
  });

  it('is reached again with the Back button and with the logo', async () => {
    const { fetchMock } = mockApi({ 'POST /auth/refresh': signedOut });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('scrollTo', vi.fn());
    renderApp(<App />, '/register');
    const user = userEvent.setup();
    const follow = (name: string) => user.click(screen.getAllByRole('link', { name })[0]!);
    const landingTitle = { name: 'Follow the money. Find the risk.' };

    expect(await screen.findByRole('heading', { name: 'Open an account' })).toBeInTheDocument();
    await follow('Back');
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    await follow('Back');
    expect(await screen.findByRole('heading', landingTitle)).toBeInTheDocument();
    await follow('Sign in');
    await follow('ClearTrail home');
    expect(await screen.findByRole('heading', landingTitle)).toBeInTheDocument();

    await follow('ClearTrail home');
    expect(window.scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 0 });
  });

  it('takes a signed-in user straight to the overview', async () => {
    const { fetchMock } = mockApi({ 'POST /auth/refresh': () => jsonResponse(200, session(asha)) });
    vi.stubGlobal('fetch', fetchMock);
    renderApp(<App />, '/');
    expect(await screen.findByRole('heading', { name: greeting('Asha') })).toBeInTheDocument();
    expect(screen.queryByText('Follow the money. Find the risk.')).not.toBeInTheDocument();
  });

  it('goes to the sign-in page after signing out from the overview', async () => {
    const { fetchMock } = mockApi({
      'POST /auth/refresh': () => jsonResponse(200, session(asha)),
      'POST /auth/logout': () => jsonResponse(204),
    });
    vi.stubGlobal('fetch', fetchMock);
    renderApp(<App />, '/');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Asha Rao/ }));
    await user.click(await screen.findByRole('menuitem', { name: /sign out/i }));
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });
});

describe('sign-in flow', () => {
  it('sends a signed-out visitor to sign in', async () => {
    const { fetchMock } = mockApi({ 'POST /auth/refresh': signedOut });
    vi.stubGlobal('fetch', fetchMock);
    renderApp(<App />, '/accounts');
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('signs in and shows the navigation for the role', async () => {
    const { fetchMock, calls } = mockApi({
      'POST /auth/refresh': signedOut,
      'POST /auth/login': () => jsonResponse(200, session(asha)),
    });
    vi.stubGlobal('fetch', fetchMock);
    renderApp(<App />, '/sign-in');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText(/email/i), 'asha@demobank.test');
    await user.type(screen.getByLabelText(/^password/i), 'a long test passphrase');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('heading', { name: greeting('Asha') })).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(nav).toHaveTextContent('Transfer');
    expect(nav).not.toHaveTextContent('Staff users');
    expect(calls.find((c) => c.key === 'POST /auth/login')?.body).toEqual({
      email: 'asha@demobank.test',
      password: 'a long test passphrase',
    });
  });

  it('has a side for customers and a side for bank staff', async () => {
    const { fetchMock } = mockApi({ 'POST /auth/refresh': signedOut });
    vi.stubGlobal('fetch', fetchMock);
    renderApp(<App />, '/sign-in');
    const user = userEvent.setup();
    const email = await screen.findByLabelText(/email/i);
    expect(screen.getByRole('button', { name: 'Customer', pressed: true })).toBeInTheDocument();
    expect(screen.getByText('See your money and send payments.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open an account' })).toBeInTheDocument();
    await user.type(email, 'teller@demobank.test');

    await user.click(screen.getByRole('button', { name: 'Bank staff' }));
    expect(screen.getByRole('button', { name: 'Bank staff', pressed: true })).toBeInTheDocument();
    expect(screen.getByText('Open your work for today.')).toBeInTheDocument();
    expect(screen.getByText('No access yet? Ask your administrator.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open an account' })).not.toBeInTheDocument();
    expect(email).toHaveValue('teller@demobank.test');
  });

  it('opens on the side of the last person, whatever side they had chosen', async () => {
    const { fetchMock } = mockApi({
      'POST /auth/refresh': signedOut,
      'POST /auth/login': () =>
        jsonResponse(200, session({ ...asha, fullName: 'Ravi Kumar', role: 'TELLER' })),
      'POST /auth/logout': () => jsonResponse(204),
    });
    vi.stubGlobal('fetch', fetchMock);
    renderApp(<App />, '/sign-in');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText(/email/i), 'teller@demobank.test');
    await user.type(screen.getByLabelText(/^password/i), 'a long test passphrase');
    expect(screen.getByRole('button', { name: 'Customer', pressed: true })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('heading', { name: 'Who is next?' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Ravi Kumar/ }));
    await user.click(await screen.findByRole('menuitem', { name: /sign out/i }));
    expect(
      await screen.findByRole('button', { name: 'Bank staff', pressed: true }),
    ).toBeInTheDocument();
  });

  it('brings a new customer to the side for customers', async () => {
    localStorage.setItem('cleartrail-sign-in-side', 'staff');
    const { fetchMock, calls } = mockApi({
      'POST /auth/refresh': signedOut,
      'POST /auth/register': () => jsonResponse(201, { message: 'Your account is ready.' }),
    });
    vi.stubGlobal('fetch', fetchMock);
    renderApp(<App />, '/register');
    const user = userEvent.setup();
    for (const [label, value] of [
      [/^full name/i, 'Nila Varma'],
      [/^email/i, 'nila@example.test'],
      [/^phone number/i, '9876543210'],
      [/^expected monthly income/i, '75,000'],
      [/^password/i, 'a long test passphrase'],
    ] as const) {
      await user.click(await screen.findByLabelText(label));
      await user.paste(value);
    }
    await user.click(screen.getByRole('combobox', { name: /^occupation/i }));
    await user.click(screen.getAllByRole('option')[1]!);
    await user.click(screen.getByRole('button', { name: 'Open account' }));

    expect(await screen.findByText('Your account is ready.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Customer', pressed: true })).toBeInTheDocument();
    expect(calls.find(({ key }) => key === 'POST /auth/register')?.body).toMatchObject({
      fullName: 'Nila Varma',
      declaredMonthlyTurnoverPaise: 7_500_000,
    });
  });

  it('shows the API error and clears the password on failure', async () => {
    const { fetchMock } = mockApi({
      'POST /auth/refresh': signedOut,
      'POST /auth/login': () =>
        jsonResponse(401, {
          error: { code: 'INVALID_CREDENTIALS', message: 'The email or password is incorrect.' },
        }),
    });
    vi.stubGlobal('fetch', fetchMock);
    renderApp(<App />, '/sign-in');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText(/email/i), 'asha@demobank.test');
    await user.type(screen.getByLabelText(/^password/i), 'wrong password here');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The email or password is incorrect.',
    );
    expect(screen.getByLabelText(/^password/i)).toHaveValue('');
  });

  it('shows the sign-in throttle countdown from Retry-After', async () => {
    const { fetchMock } = mockApi({
      'POST /auth/refresh': signedOut,
      'POST /auth/login': () =>
        new Response(JSON.stringify({ error: { message: 'Too many attempts.' } }), {
          status: 429,
          headers: { 'Retry-After': '2' },
        }),
    });
    vi.stubGlobal('fetch', fetchMock);
    renderApp(<App />, '/sign-in');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText(/email/i), 'asha@demobank.test');
    await user.type(screen.getByLabelText(/^password/i), 'test passphrase');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText(/Try again in [12] seconds/)).toBeInTheDocument();
    // Pasted, because typing it on a busy computer can take longer than the two seconds.
    await user.click(screen.getByLabelText(/^password/i));
    await user.paste('test passphrase');
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeDisabled();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled());
  });

  it('holds a user who must change their password on the password page', async () => {
    const { fetchMock } = mockApi({
      'POST /auth/refresh': () =>
        jsonResponse(200, session({ ...asha, role: 'INVESTIGATOR', mustChangePassword: true })),
    });
    vi.stubGlobal('fetch', fetchMock);
    renderApp(<App />, '/alerts');
    expect(await screen.findByRole('heading', { name: 'Change password' })).toBeInTheDocument();
    expect(screen.getByText(/one-time password/)).toBeInTheDocument();
  });

  it("treats another role's page as not found", async () => {
    const { fetchMock } = mockApi({ 'POST /auth/refresh': () => jsonResponse(200, session(asha)) });
    vi.stubGlobal('fetch', fetchMock);
    renderApp(<App />, '/admin/users');
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  });
});

describe('customer accounts', () => {
  it('shows the balance and neutral restriction status and adds a newly opened account', async () => {
    const { fetchMock, calls } = mockApi({
      'POST /auth/refresh': () => jsonResponse(200, session(asha)),
      'GET /accounts': () =>
        jsonResponse(200, {
          accounts: [
            {
              id: 'a1',
              number: '•••• 0001',
              type: 'SAVINGS',
              balancePaise: 123456,
              restriction: 'DEBIT',
              closedAt: null,
            },
          ],
        }),
      'POST /accounts': () =>
        jsonResponse(201, {
          id: 'a2',
          number: '100000000002',
          type: 'CURRENT',
          balancePaise: 0,
          restriction: 'NONE',
          closedAt: null,
        }),
      'GET /accounts/a1': () =>
        jsonResponse(200, {
          id: 'a1',
          number: '100000000001',
          type: 'SAVINGS',
          balancePaise: 123456,
          restriction: 'DEBIT',
          closedAt: null,
        }),
    });
    vi.stubGlobal('fetch', fetchMock);
    renderApp(<App />, '/accounts');

    expect(await screen.findByText('₹1,234.56')).toBeInTheDocument();
    expect(screen.getByText('Restricted. Contact the bank.')).toBeInTheDocument();

    const user = userEvent.setup();
    expect(screen.queryByText('100000000001')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Details for account •••• 0001' }));
    expect(await screen.findByText('Account number 100000000001')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await user.click(screen.getByRole('combobox', { name: 'Account type' }));
    await user.click(await screen.findByRole('option', { name: 'Current' }));
    await user.click(screen.getByRole('button', { name: 'Open account' }));

    expect(await screen.findByRole('rowheader', { name: '•••• 0002' })).toBeInTheDocument();
    expect(calls.find((call) => call.key === 'POST /accounts')?.body).toEqual({ type: 'CURRENT' });
  });
});

it('shows owned cases alongside assigned alerts in My work', async () => {
  const { fetchMock } = mockApi({
    'POST /auth/refresh': () => jsonResponse(200, session({ ...asha, role: 'INVESTIGATOR' })),
    'GET /alerts': () => jsonResponse(200, { items: [], total: 0 }),
    'GET /cases': () =>
      jsonResponse(200, {
        items: [
          {
            id: 'c1',
            number: 'CT-1',
            customerName: 'Demo Customer',
            status: 'INVESTIGATING',
            createdAt: '2026-12-01T00:00:00Z',
          },
        ],
        total: 1,
      }),
  });
  vi.stubGlobal('fetch', fetchMock);
  renderApp(<App />, '/my-work');
  // Waits by text. Looking by role is slow, and repeating it holds up the page that is loading.
  await screen.findByText('CT-1');
  expect(screen.getByRole('link', { name: 'CT-1' })).toHaveAttribute('href', '/cases?caseId=c1');
  expect(screen.getByRole('heading', { name: 'Assigned alerts' })).toBeInTheDocument();
});

it('sorts the alert queue by ML score and opens the model results', async () => {
  const { fetchMock, calls } = mockApi({
    'POST /auth/refresh': () => jsonResponse(200, session({ ...asha, role: 'INVESTIGATOR' })),
    'GET /alerts': () => jsonResponse(200, { items: [], total: 0 }),
    'GET /alerts/assignees': () => jsonResponse(200, { items: [] }),
  });
  const urls: string[] = [];
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    urls.push(String(input));
    return fetchMock(input, init);
  });
  renderApp(<App />, '/alerts');
  const user = userEvent.setup();
  await user.click(await screen.findByRole('combobox', { name: 'Sort by' }));
  await user.click(await screen.findByRole('option', { name: 'ML score' }));
  expect(await screen.findByText(/The ML score is advice only/)).toBeInTheDocument();
  await waitFor(() => expect(urls.some((url) => url.includes('sort=unusual'))).toBe(true));
  expect(calls.some((call) => call.key.startsWith('POST /alerts'))).toBe(false);
  await user.click(screen.getByRole('link', { name: 'Model results' }));
  expect(await screen.findByText('Did not pass')).toBeInTheDocument();
  expect(screen.getByRole('table', { name: /Second test/ })).toHaveTextContent('64%');
});

describe('session restore', () => {
  it('sends only one refresh request even when asked twice at once', async () => {
    const { fetchMock, calls } = mockApi({
      'POST /auth/refresh': () => jsonResponse(200, session(asha)),
    });
    vi.stubGlobal('fetch', fetchMock);
    const { refreshSession } = await import('./api/client');
    const [a, b] = await Promise.all([refreshSession(), refreshSession()]);
    expect(a).toEqual(b);
    expect(calls.filter((c) => c.key === 'POST /auth/refresh')).toHaveLength(1);
  });

  it('refreshes an expired access token once and retries the request', async () => {
    let meCalls = 0;
    const { fetchMock, calls } = mockApi({
      'POST /auth/refresh': () => jsonResponse(200, session(asha)),
      'GET /me': () => (++meCalls === 1 ? signedOut() : jsonResponse(200, asha)),
    });
    vi.stubGlobal('fetch', fetchMock);
    const { api, refreshSession } = await import('./api/client');
    await refreshSession();
    await expect(api('/me')).resolves.toEqual(asha);
    await waitFor(() =>
      expect(calls.filter((c) => c.key === 'POST /auth/refresh')).toHaveLength(2),
    );
    expect(calls.filter((c) => c.key === 'GET /me')[1]?.headers.Authorization).toBe(
      'Bearer token-1',
    );
  });
});
