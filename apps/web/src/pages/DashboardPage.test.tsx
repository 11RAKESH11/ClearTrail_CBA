import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { jsonResponse, mockApi, renderApp } from '../test/render';

type Answers = Parameters<typeof mockApi>[0];

const DAY_MS = 86_400_000;
const DATES = 'from=2026-11-27&to=2026-12-26';

/** One entry for each day, as the server sends them. */
function daysOf(from: string, to: string, figures: Record<string, object> = {}) {
  const days = [];
  for (let time = Date.parse(from); time <= Date.parse(to); time += DAY_MS) {
    const day = new Date(time).toISOString().slice(0, 10);
    days.push({ day, transactions: 0, valuePaise: 0, alerts: 0, ...figures[day] });
  }
  return days;
}

const busyDays = {
  '2026-12-17': { transactions: 11, valuePaise: 116_237_400, alerts: 2 },
  '2026-12-20': { transactions: 9, valuePaise: 159_496_800 },
  '2026-12-21': { transactions: 1, valuePaise: 20_000_000, alerts: 1 },
};
const activity = {
  totalCustomers: 28,
  transactions: 251,
  transactionValuePaise: 1_038_638_800,
  transactionsEvaluated: 250,
  alertsCreated: 11,
  alertRate: 0.044,
  alertsClosed: 4,
  falsePositives: 2,
  falsePositiveShare: 0.5,
  confirmed: 1,
  inconclusive: 1,
  suspiciousTransactions: 4,
  dispositionMedianSeconds: 127_872,
  warnedPayments: 3,
  stoppedPayments: 1,
  alertsByLevel: { LOW: 0, MEDIUM: 7, HIGH: 3, CRITICAL: 1 },
  daily: daysOf('2026-11-27', '2026-12-26', busyDays),
  periodBefore: {
    transactions: 268,
    transactionValuePaise: 435_766_600,
    alertsCreated: 2,
    dispositionMedianSeconds: 189_216,
  },
  busyTimes: [
    { weekday: 1, part: 2, transactions: 30, valuePaise: 90_000_000 },
    { weekday: 7, part: 2, transactions: 12, valuePaise: 173_000_000 },
  ],
  alertReasons: [
    { code: 'R07', alerts: 4 },
    { code: 'REPORTED', alerts: 1 },
  ],
};
const operations = {
  openAlerts: { LOW: 0, MEDIUM: 4, HIGH: 2, CRITICAL: 1 },
  alertAgeMedianSeconds: 717_120,
  alertAgeP90Seconds: 898_560,
  customerRatings: { LOW: 21, MEDIUM: 6, HIGH: 1 },
  frozenAccounts: { debit: 2, full: 1 },
  unassignedAlerts: 3,
  workload: [
    { id: 'u1', fullName: 'Meera Iyer', openAlerts: 1, openCases: 1 },
    { id: 'u2', fullName: 'Arjun Menon', openAlerts: 3, openCases: 0 },
  ],
};
const evaluation = { evaluationLagP95Seconds: 0.4, pendingEvaluations: 0 };

/** Opens the dashboard for a member of staff. Gives every address that the page asked for. */
function openDashboard(role: string, address = '/dashboard', answers: Answers = {}) {
  const { fetchMock } = mockApi({
    'POST /auth/refresh': () =>
      jsonResponse(200, {
        accessToken: 'token-1',
        expiresIn: 900,
        user: {
          id: 'u1',
          fullName: 'Meera Iyer',
          email: 'meera@demobank.test',
          role,
          mustChangePassword: false,
        },
      }),
    'GET /analytics/activity': () => jsonResponse(200, activity),
    'GET /analytics/operations': () => jsonResponse(200, operations),
    'GET /analytics/evaluation': () => jsonResponse(200, evaluation),
    ...answers,
  });
  const asked: string[] = [];
  vi.stubGlobal('fetch', (input: string, init?: RequestInit) => {
    asked.push(input.replace('/api/v1', ''));
    // The figures come in three sections from one address. Here each section has its own answer.
    const section = /[?&]section=(\w+)/.exec(input)?.[1];
    return fetchMock(section ? `/api/v1/analytics/${section}` : input, init);
  });
  renderApp(<App />, address);
  return asked;
}

const loaded = () =>
  waitFor(() => {
    expect(screen.getByText('More figures')).toBeInTheDocument();
    expect(screen.queryByRole('status', { name: 'Loading the figures' })).not.toBeInTheDocument();
  });
const tile = (name: string) => screen.getByRole('heading', { name }).closest('a')!;
const figure = (name: string) =>
  screen.getByRole('heading', { name, level: 3 }).parentElement!.textContent;
const linksIn = (element: HTMLElement) =>
  within(element)
    .getAllByRole('link')
    .map((link) => [
      link.getAttribute('aria-label') ?? link.textContent,
      link.getAttribute('href'),
    ]);

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-26T06:30:00Z'), toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('figures', () => {
  it('compares the main ones with the period before and leads to what is behind them', async () => {
    const asked = openDashboard('SUPERVISOR');
    await loaded();
    expect(
      screen.getByText('27 Nov – 26 Dec 2026, compared with the 30 days before'),
    ).toBeInTheDocument();
    expect(
      ['Money moved', 'Alerts raised', 'Open alerts', 'Time to a decision'].map((name) => [
        tile(name).textContent,
        tile(name).getAttribute('href'),
      ]),
    ).toEqual([
      [
        'Money moved₹1.04 crore251 transactionsPrevious 30 days: ₹43.6 lakh',
        `/dashboard?${DATES}&scope=all&view=transactions`,
      ],
      ['Alerts raised11Previous 30 days: 2', `/alerts?${DATES}`],
      ['Open alerts7right now3 not assigned yet', '/alerts?open=true'],
      [
        'Time to a decision1.5 daysmedian of 4 alertsPrevious 30 days: 2.2 days',
        `/alerts?${DATES}&status=CLOSED&dateField=closed`,
      ],
    ]);
    expect(asked.filter((address) => address.startsWith('/analytics')).sort()).toEqual(
      ['activity', 'evaluation', 'operations'].map(
        (section) => `/analytics/overview?${DATES}&scope=all&section=${section}`,
      ),
    );
  });

  it('counts alerts by level, result and reason, and shows who has them', async () => {
    openDashboard('SUPERVISOR');
    await loaded();
    const list = (name: string) => linksIn(screen.getByRole('list', { name }));
    expect(list('Open alerts by level')).toEqual([
      ['Critical: 1 alert', '/alerts?open=true&level=CRITICAL'],
      ['High: 2 alerts', '/alerts?open=true&level=HIGH'],
      ['Medium: 4 alerts', '/alerts?open=true&level=MEDIUM'],
      ['Low: 0 alerts', '/alerts?open=true&level=LOW'],
    ]);
    expect(list('Raised alerts by level')[2]).toEqual([
      'Medium: 7 alerts',
      `/alerts?${DATES}&level=MEDIUM`,
    ]);
    const closed = `/alerts?${DATES}&status=CLOSED&dateField=closed`;
    expect(list('How alerts ended')).toEqual([
      ['Confirmed (simulated): 1 alert', `${closed}&disposition=CONFIRMED_SIMULATED`],
      ['False positive: 2 alerts', `${closed}&disposition=FALSE_POSITIVE`],
      ['Inconclusive: 1 alert', `${closed}&disposition=INCONCLUSIVE`],
    ]);
    expect(list('Why alerts were raised')).toEqual([
      ['Profile mismatch: 4 alerts', `/alerts?${DATES}&rule=R07`],
      ['Payment reported as fraud: 1 alert', `/alerts?${DATES}&rule=REPORTED`],
    ]);
    expect(list('Customers by risk')[0]).toEqual([
      'High: 1 customer',
      `/dashboard?${DATES}&scope=all&view=details&metric=ratings&rating=HIGH`,
    ]);

    const team = screen.getByRole('list', { name: 'Work of the team' });
    expect(
      within(team)
        .getAllByRole('listitem')
        .map((row) => row.textContent),
    ).toEqual(['Arjun Menon3 alerts0 cases', 'Meera Iyer1 alert1 case', 'Nobody yet3 alerts']);
    expect(linksIn(team).map(([, address]) => address)).toEqual([
      '/alerts?open=true&assignee=u2',
      '/cases?ownerId=u2&open=true',
      '/alerts?open=true&assignee=u1',
      '/cases?ownerId=u1&open=true',
      '/alerts?open=true&assignee=UNASSIGNED',
    ]);
  });

  it('gives the smaller ones with a few words', async () => {
    openDashboard('SUPERVISOR');
    await loaded();
    expect(
      [
        'Alert rate',
        'False-positive share',
        'Suspicious transactions (simulated)',
        'Payments stopped after a warning',
        'Age of open alerts',
        'Frozen accounts',
        'Time to check a transaction',
        'Customers',
      ].map((name) => figure(name)?.slice(name.length)),
    ).toEqual([
      '4.4%250 transactions checked',
      '50%2 of 4 closed alerts',
      '4In confirmed alerts',
      '1 of 3Customers are warned before an unusual payment',
      '8.3 daysMedian, one in ten over 10.4 days',
      '32 debit freezes1 full freeze',
      'Under 1 secondFor 95 of 100 transactions. 0 waiting',
      '28On 26 Dec 2026',
    ]);
  });

  it('says so when nothing happened, without a made-up figure', async () => {
    const nothing = {
      transactions: 0,
      transactionValuePaise: 0,
      alertsCreated: 0,
      dispositionMedianSeconds: null,
    };
    openDashboard('INVESTIGATOR', '/dashboard?from=2024-01-01&to=2024-01-07', {
      'GET /analytics/activity': () =>
        jsonResponse(200, {
          ...activity,
          ...nothing,
          transactionsEvaluated: 0,
          alertRate: null,
          alertsClosed: 0,
          falsePositives: 0,
          falsePositiveShare: null,
          warnedPayments: 0,
          stoppedPayments: 0,
          daily: daysOf('2024-01-01', '2024-01-07'),
          periodBefore: nothing,
          busyTimes: [],
          alertReasons: [],
        }),
      'GET /analytics/operations': () =>
        jsonResponse(200, {
          ...operations,
          openAlerts: { LOW: 0, MEDIUM: 0, HIGH: 0, CRITICAL: 0 },
          alertAgeMedianSeconds: null,
          alertAgeP90Seconds: null,
          unassignedAlerts: 0,
          workload: [],
        }),
      'GET /analytics/evaluation': () =>
        jsonResponse(200, { evaluationLagP95Seconds: null, pendingEvaluations: 0 }),
    });
    await loaded();
    expect(screen.getAllByText('No money moved in this period.')).toHaveLength(2);
    expect(screen.getByText('No alert was raised in this period.')).toBeInTheDocument();
    expect(screen.getByText('There are no investigators yet.')).toBeInTheDocument();
    expect(tile('Money moved')).toHaveTextContent(/₹0.*Previous 7 days: ₹0$/);
    expect(tile('Open alerts')).toHaveTextContent(/Nothing is waiting$/);
    expect(tile('Time to a decision')).toHaveTextContent(
      /Not available.*no alert closed.*Previous 7 days: none closed$/,
    );
    for (const name of ['Alert rate', 'False-positive share', 'Time to check a transaction']) {
      expect(figure(name)).toMatch(`${name}Not available`);
    }
    expect(figure('Payments stopped after a warning')).toMatch('No warnings');
  });

  it('keeps those that came and gets the others again', async () => {
    let broken = true;
    openDashboard('INVESTIGATOR', '/dashboard', {
      'GET /analytics/activity': () => (broken ? jsonResponse(500) : jsonResponse(200, activity)),
    });
    expect(await screen.findByText(/^Some figures could not be loaded\./)).toBeInTheDocument();
    await loaded();
    expect(tile('Money moved')).toHaveTextContent('Money moved—');
    expect(tile('Open alerts')).toHaveTextContent('Open alerts7');
    expect(figure('Alert rate')).toBe('Alert rate—');
    expect(screen.getAllByText('Not loaded')).toHaveLength(5);

    broken = false;
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('₹1.04 crore')).toBeInTheDocument();
    expect(screen.queryByText(/^Some figures/)).not.toBeInTheDocument();
    expect(screen.queryByText('Not loaded')).not.toBeInTheDocument();
  });

  it('gets new ones when an alert arrives', async () => {
    const alert = {
      id: 'ravi',
      customerName: 'Ravi Kumar',
      level: 'HIGH',
      ruleCodes: ['R01'],
      reported: false,
      lastActivityAt: '2026-12-26T06:00:00Z',
      version: 1,
      position: 5,
      unseen: true,
      isNew: true,
    };
    const bank = { items: [alert], alertsCreated: 11 };
    openDashboard('INVESTIGATOR', '/dashboard', {
      'GET /alerts/updates': () =>
        jsonResponse(200, { unseen: bank.items.length, items: bank.items }),
      'GET /analytics/activity': () =>
        jsonResponse(200, { ...activity, alertsCreated: bank.alertsCreated }),
    });
    await loaded();
    expect(await screen.findByRole('button', { name: 'Latest alerts, 1 new' })).toBeVisible();
    expect(tile('Alerts raised')).toHaveTextContent(/^Alerts raised11/);

    bank.items = [{ ...alert, id: 'asha', customerName: 'Asha Rao', position: 8 }, alert];
    bank.alertsCreated = 12;
    // Coming back to the window makes the bell check at once.
    act(() => void window.dispatchEvent(new Event('visibilitychange')));
    await waitFor(() => expect(tile('Alerts raised')).toHaveTextContent(/^Alerts raised12/));
  });

  it('narrows everything to the own work of an investigator', async () => {
    const asked = openDashboard('INVESTIGATOR', '/dashboard', {
      'GET /analytics/operations': () => jsonResponse(200, { ...operations, unassignedAlerts: 0 }),
    });
    await loaded();
    await userEvent.setup().click(screen.getByRole('button', { name: 'My work' }));
    expect(await screen.findByRole('heading', { name: 'My open work' })).toBeInTheDocument();
    await loaded();
    expect(asked.filter((address) => address.includes('scope=mine'))).toHaveLength(3);
    expect(tile('Open alerts')).toHaveTextContent(/Assigned to you$/);
    expect(tile('Open alerts')).toHaveAttribute('href', '/alerts?assignee=u1&open=true');
    expect(tile('Money moved')).toHaveAttribute(
      'href',
      `/dashboard?${DATES}&scope=mine&view=transactions`,
    );
  });
});

describe('money by day', () => {
  const chartOf = (unit: string) =>
    screen.findByRole('group', { name: new RegExp(`^Money moved each ${unit}\\.`) });

  it('tells about the highest day, the one under the pointer and the one the keys chose', async () => {
    openDashboard('INVESTIGATOR');
    const chart = await chartOf('day');
    const days = within(chart).getAllByRole('img');
    expect(days).toHaveLength(30);
    expect(days[20]).toHaveAccessibleName('17 Dec: ₹11,62,374, 11 transactions, 2 alerts');
    expect(screen.getByText('20 Dec: ₹15,94,968')).toBeInTheDocument();

    const user = userEvent.setup();
    // Each day is ten pixels wide.
    vi.spyOn(chart, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 0, 300, 255));
    await user.pointer({ target: days[20]!, coords: { clientX: 305 } });
    expect(screen.getByText('17 Dec: ₹11,62,374')).toBeInTheDocument();
    await user.pointer({ target: document.body });
    expect(screen.getByText('20 Dec: ₹15,94,968')).toBeInTheDocument();

    expect(days.filter((day) => day.tabIndex === 0)).toEqual([days[23]]);
    act(() => days[23]!.focus());
    await user.keyboard('{ArrowRight}');
    expect(screen.getByText('21 Dec: ₹2,00,000')).toBeInTheDocument();
    await user.keyboard('{End}{ArrowRight}');
    expect(days[29]).toHaveFocus();
    await user.keyboard('{Home}{ArrowLeft}');
    expect(days[0]).toHaveFocus();
    expect(screen.getByText('27 Nov: ₹0')).toBeInTheDocument();
  });

  it('shows the same days as a table with the way to what is behind them', async () => {
    openDashboard('INVESTIGATOR');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Show as a table' }));
    const table = screen.getByRole('table', { name: 'Money moved each day' });
    const row = within(table).getByRole('rowheader', { name: '21 Dec' }).closest('tr')!;
    expect(row).toHaveTextContent('21 Dec₹2,00,00011');
    expect(linksIn(row)).toEqual([
      [
        '1 transaction, 21 Dec',
        '/dashboard?from=2026-12-21&to=2026-12-21&scope=all&view=transactions',
      ],
      ['1 alert, 21 Dec', '/alerts?from=2026-12-21&to=2026-12-21'],
    ]);
    expect(screen.queryByRole('group', { name: /^Money moved/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show as a chart' }));
    expect(await chartOf('day')).toBeInTheDocument();
  });

  it('adds long periods up into weeks that end on the last day', async () => {
    openDashboard('INVESTIGATOR', '/dashboard?from=2025-12-27&to=2026-12-26', {
      'GET /analytics/activity': () =>
        jsonResponse(200, { ...activity, daily: daysOf('2025-12-27', '2026-12-26', busyDays) }),
    });
    const weeks = within(await chartOf('week')).getAllByRole('img');
    // A year has 52 weeks and one day.
    expect(weeks).toHaveLength(53);
    expect(weeks[0]).toHaveAccessibleName('27 Dec: ₹0, 0 transactions');
    expect(weeks[52]).toHaveAccessibleName(/^20.26 Dec: ₹17,94,968, 10 transactions, 1 alert$/);
    expect(tile('Money moved')).toHaveTextContent(/Previous year: ₹43\.6 lakh$/);
  });
});

it('shows at which time of the week money moves', async () => {
  openDashboard('INVESTIGATOR');
  expect(await screen.findByText('Most on Sunday, 8 am–12 pm: ₹17.3 lakh')).toBeInTheDocument();
  const map = within(screen.getByRole('grid', { name: 'Money by weekday and time of the day' }));
  // Nights without money have no row.
  expect(map.getAllByRole('rowheader').map((cell) => cell.textContent)).toEqual([
    '8 am–12 pm',
    '12–4 pm',
    '4–8 pm',
    '8 pm–12 am',
  ]);
  const sunday = map.getByRole('gridcell', {
    name: /^Sunday, 8 am–12 pm\s+₹17,30,000, 12 transactions$/,
  });
  expect(sunday).toHaveAttribute('tabindex', '0');
  act(() => sunday.focus());
  await userEvent.setup().keyboard('{Home}');
  expect(
    map.getByRole('gridcell', { name: /^Monday, 8 am–12 pm\s+₹9,00,000, 30 transactions$/ }),
  ).toHaveFocus();
});

describe('period', () => {
  it('can be one of the quick choices or any other dates', async () => {
    const asked = openDashboard('INVESTIGATOR');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: '90 days' }));
    expect(await screen.findByText(/^28 Sept? – 26 Dec 2026, .* 90 days before$/)).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Other dates' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Other dates' }));
    const choose = (label: string, value: string) =>
      fireEvent.change(dialog.getByLabelText(label), { target: { value } });
    choose('From', '2025-12-25');
    expect(dialog.getByRole('alert')).toHaveTextContent('Choose 1 to 366 days.');
    expect(dialog.getByRole('button', { name: 'Show these dates' })).toBeDisabled();
    choose('From', '2026-12-20');
    choose('To', '2026-12-20');
    await user.click(dialog.getByRole('button', { name: 'Show these dates' }));
    expect(
      await screen.findByText('20 Dec 2026, compared with the day before'),
    ).toBeInTheDocument();
    expect(asked).toContain(
      '/analytics/overview?from=2026-12-20&to=2026-12-20&scope=all&section=activity',
    );
  });

  it.each([
    ['are no dates', 'from=abc&to=xyz'],
    ['end before they start', 'from=2026-12-26&to=2026-01-01'],
    ['are more than a year apart', 'from=2020-01-01&to=2026-12-26'],
  ])('is the last 30 days when the dates in the address %s', async (_why, dates) => {
    const asked = openDashboard('INVESTIGATOR', `/dashboard?${dates}`);
    await loaded();
    expect(asked).toContain(`/analytics/overview?${DATES}&scope=all&section=activity`);
  });
});

describe('roles', () => {
  const rules = () =>
    jsonResponse(200, {
      items: [
        {
          code: 'R07',
          version: null,
          alerts: 4,
          dispositioned: 2,
          suspiciousShare: 0.5,
          falsePositiveShare: 0.5,
        },
        {
          code: 'R07',
          version: 1,
          alerts: 1,
          dispositioned: 0,
          suspiciousShare: null,
          falsePositiveShare: null,
        },
      ],
    });
  const rowsOf = (table: HTMLElement) =>
    within(table)
      .getAllByRole('row')
      .slice(1)
      .map((row) => row.textContent);

  it('gives a supervisor all activity and the outcomes of the rules', async () => {
    const asked = openDashboard('SUPERVISOR', '/dashboard?scope=mine', {
      'GET /analytics/rules': rules,
    });
    await loaded();
    // Alerts and cases are given to investigators only, so nobody else has work of their own.
    expect(screen.queryByRole('button', { name: 'My work' })).not.toBeInTheDocument();
    expect(asked.some((address) => address.includes('scope=mine'))).toBe(false);

    await userEvent.setup().click(screen.getByRole('tab', { name: 'Rule productivity' }));
    expect(rowsOf(await screen.findByRole('table', { name: 'Rule productivity' }))).toEqual([
      'Profile mismatch R07All versions4250%50%',
      'Profile mismatch R07110Not availableNot available',
    ]);
    expect(asked).toContain(`/analytics/rules?${DATES}`);
  });

  it('gives an administrator the outcomes of the rules and nothing about customers', async () => {
    const asked = openDashboard('ADMIN', '/dashboard?view=transactions', {
      'GET /analytics/rules': rules,
    });
    expect(await screen.findByRole('table', { name: 'Rule productivity' })).toBeInTheDocument();
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    expect(asked.filter((address) => /overview|details|transactions/.test(address))).toEqual([]);
  });

  it('does not show the outcomes of the rules to an investigator', async () => {
    const asked = openDashboard('INVESTIGATOR', '/dashboard?view=rules');
    await loaded();
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    expect(asked.some((address) => address.startsWith('/analytics/rules'))).toBe(false);
  });
});

describe('lists', () => {
  const list =
    (item: object, total = 1) =>
    () =>
      jsonResponse(200, { items: [item], total });

  it('shows transactions page by page, with the way back', async () => {
    const asked = openDashboard(
      'INVESTIGATOR',
      `/dashboard?${DATES}&scope=mine&view=transactions&customerId=c1`,
      {
        'GET /transactions': list(
          {
            id: 't1',
            type: 'TRANSFER',
            postedAt: '2026-12-17T06:30:00Z',
            amountPaise: 120_000,
            source: { label: 'Asha Rao' },
            target: { label: 'Mohit Agarwal' },
          },
          26,
        ),
      },
    );
    const table = await screen.findByRole('table', { name: 'Transactions' });
    expect(within(table).getAllByRole('row')[1]).toHaveTextContent(
      /^17 Dec 2026, 12:00 pmTransferAsha RaoMohit Agarwal₹1,200\.00$/,
    );
    const pages = `/transactions?${DATES}&scope=mine&customerId=c1`;
    expect(asked).toContain(`${pages}&page=1&pageSize=25`);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Go to next page' }));
    await waitFor(() => expect(asked).toContain(`${pages}&page=2&pageSize=25`));
    expect(screen.getByRole('link', { name: 'Back to dashboard' })).toHaveAttribute(
      'href',
      `/dashboard?${DATES}&scope=mine`,
    );
  });

  const customer = { id: 'c1', customerId: 'c1', customerName: 'Asha Rao' };
  const recordedAt = '2026-12-17T06:30:00Z';

  it.each([
    ['customers', 'Customers', { ...customer, recordedAt }, 'Asha Rao17 Dec 2026, 12:00 pm', false],
    ['ratings', 'Customers by risk', { ...customer, rating: 'HIGH' }, 'Asha RaoHigh', true],
    [
      'freezes',
      'Frozen accounts',
      { ...customer, maskedAccount: '•••• 0001', restriction: 'DEBIT' },
      'Asha Rao•••• 0001Debit freeze',
      true,
    ],
    [
      'evaluations',
      'Time to check a transaction',
      { ...customer, recordedAt, transactionId: 't1', seconds: 90 },
      /Asha Rao17 Dec 2026, 12:00 pm2 minutes$/,
      false,
    ],
    [
      'suspicious',
      'Suspicious transactions (simulated)',
      { id: 't1', recordedAt, type: 'WITHDRAWAL', amountPaise: 120_000 },
      /17 Dec 2026, 12:00 pmWithdrawal₹1,200\.00$/,
      false,
    ],
  ])('shows what the figure "%s" counts', async (metric, title, item, text, rightNow) => {
    const asked = openDashboard('SUPERVISOR', `/dashboard?${DATES}&view=details&metric=${metric}`, {
      'GET /analytics/details': list(item),
    });
    const table = await screen.findByRole('table', { name: title });
    expect(within(table).getAllByRole('row')[1]).toHaveTextContent(text);
    expect(asked).toContain(`/analytics/details?${DATES}&metric=${metric}&page=1&pageSize=25`);
    // What is true right now does not change with the dates.
    expect(screen.queryAllByText('Right now')).toHaveLength(rightNow ? 1 : 0);
    expect(screen.queryAllByRole('group', { name: 'Period' })).toHaveLength(rightNow ? 0 : 1);
  });

  it('goes back to the figures for a list that does not exist', async () => {
    openDashboard('SUPERVISOR', '/dashboard?view=details&metric=constructor');
    await loaded();
    expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
  });
});
