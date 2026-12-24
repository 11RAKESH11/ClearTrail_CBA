import type { Role } from '@cleartrail/core';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import type { AlertDetail } from '../api/alerts';
import type { AlertUpdate } from '../api/alertUpdates';
import { App } from '../App';
import { jsonResponse, mockApi, renderApp } from '../test/render';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const update = (
  customerName: string,
  position: number,
  changes: Partial<AlertUpdate> = {},
): AlertUpdate => ({
  id: customerName.split(' ')[0]!.toLowerCase(),
  customerName,
  level: 'HIGH',
  ruleCodes: ['R01'],
  reported: false,
  lastActivityAt: new Date().toISOString(),
  version: 1,
  position,
  unseen: true,
  isNew: true,
  ...changes,
});

const row = ({ id, customerName, level, lastActivityAt, version, ...reasons }: AlertUpdate) => ({
  id,
  customerId: `customer-${id}`,
  customerName,
  assigneeId: null,
  assigneeName: null,
  status: 'NEW' as const,
  level,
  score: 40,
  ruleCodes: reasons.ruleCodes,
  reported: reasons.reported,
  disposition: null,
  rationale: null,
  previousAlertId: null,
  createdAt: lastActivityAt,
  lastActivityAt,
  closedAt: null,
  version,
});

/** Opens the app against a small bank whose alerts the test can change. */
function openApp(path: string, items: AlertUpdate[], role: Role = 'INVESTIGATOR') {
  const bank = { items, down: false };
  const detail = (id: string): AlertDetail => ({
    alert: row(bank.items.find((item) => item.id === id)!),
    reports: [],
    evaluations: [],
    results: [],
    warnings: [],
    timeline: [],
    timelineTruncated: false,
    related: [],
    accounts: [],
    latestDisposition: null,
    relatedCase: null,
  });
  const { fetchMock, calls } = mockApi({
    'POST /auth/refresh': () =>
      jsonResponse(200, {
        accessToken: 'token',
        expiresIn: 900,
        user: {
          id: 'staff-1',
          email: 'staff@demobank.test',
          fullName: 'Meera Iyer',
          role,
          mustChangePassword: false,
        },
      }),
    'GET /alerts/updates': () =>
      bank.down
        ? jsonResponse(503)
        : jsonResponse(200, {
            unseen: bank.items.filter((item) => item.unseen).length,
            items: bank.items,
          }),
    'POST /alerts/updates/seen': (body) => {
      const { position } = body as { position: number };
      bank.items = bank.items.map((item) =>
        item.position <= position ? { ...item, unseen: false, isNew: false } : item,
      );
      return jsonResponse(204);
    },
    'GET /alerts': () =>
      jsonResponse(200, { items: bank.items.map(row), total: bank.items.length }),
    'GET /alerts/assignees': () => jsonResponse(200, { items: [] }),
    'GET /alerts/asha': () => jsonResponse(200, detail('asha')),
  });
  vi.stubGlobal('fetch', fetchMock);
  renderApp(<App />, path);
  return { bank, calls, user: userEvent.setup() };
}

/** Coming back to the window makes the bell check at once, so tests need not wait for it. */
const checkNow = () => act(() => void window.dispatchEvent(new Event('visibilitychange')));
const bell = (name: string) => screen.findByRole('button', { name });
const popUp = () => screen.queryByRole('button', { name: 'Dismiss' });

it('counts what is new, lists it, and marks it as seen when the list closes', async () => {
  const { calls, user } = openApp('/alerts', [
    update('Ravi Kumar', 9, { isNew: false, ruleCodes: ['R03', 'R07'], level: 'CRITICAL' }),
    update('Asha Rao', 5, { reported: true }),
    update('Neha Tiwari', 3, { unseen: false, isNew: false }),
  ]);
  await user.click(await bell('Latest alerts, 2 new'));
  const list = screen.getByRole('dialog', { name: 'Latest alerts' });
  expect(
    within(list)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toEqual([
    'Not seen yetRavi KumarStructuring · Profile mismatchNew activity, just nowCritical',
    'Not seen yetAsha RaoPayment reported as fraud · High valueNew alert, just nowHigh',
    'Neha TiwariHigh valuejust nowHigh',
  ]);
  expect(within(list).getByRole('link', { name: /Asha Rao/ })).toHaveAttribute(
    'href',
    '/alerts?alertId=asha',
  );
  expect(popUp()).not.toBeInTheDocument();

  await user.keyboard('{Escape}');
  expect(await bell('Latest alerts')).toBeInTheDocument();
  await user.click(await bell('Latest alerts'));
  await user.keyboard('{Escape}');
  expect(
    calls.filter((call) => call.key === 'POST /alerts/updates/seen').map((call) => call.body),
  ).toEqual([{ position: 9 }]);
});

it('shows an alert that arrives while the queue is open, within one check', async () => {
  const { bank, user } = openApp('/alerts', [update('Ravi Kumar', 5)]);
  expect(await screen.findByRole('button', { name: 'Ravi Kumar' })).toBeInTheDocument();
  expect(await bell('Latest alerts, 1 new')).toBeInTheDocument();
  expect(popUp()).not.toBeInTheDocument();

  bank.items = [update('Asha Rao', 8), ...bank.items];
  const view = await screen.findByRole('link', { name: 'View alert' });
  expect(view).toHaveAttribute('href', '/alerts?alertId=asha');
  expect(screen.getByText('New alert: Asha Rao, high risk')).toBeInTheDocument();
  expect(await bell('Latest alerts, 2 new')).toBeInTheDocument();
  const arrived = (await screen.findByRole('button', { name: 'Asha Rao' })).closest('tr')!;
  expect(arrived).toHaveTextContent('Not seen yet');

  await user.click(view);
  expect(await screen.findByRole('heading', { name: 'Asha Rao' })).toBeInTheDocument();
  await waitFor(() => expect(popUp()).not.toBeInTheDocument());
});

it('gathers several arrivals in one message that opens the list', async () => {
  const { bank, user } = openApp('/', [update('Farhan Ali', 5)], 'SUPERVISOR');
  expect(await bell('Latest alerts, 1 new')).toBeInTheDocument();
  bank.items = [
    update('Asha Rao', 8),
    update('Neha Tiwari', 7),
    update('Ravi Kumar', 6, { isNew: false }),
    ...bank.items,
  ];
  checkNow();
  expect(await screen.findByText('Asha Rao, Neha Tiwari, Ravi Kumar')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Show them' }));
  expect(screen.getByRole('dialog', { name: 'Latest alerts' })).toHaveTextContent(
    'All open alerts, newest first.',
  );
  await waitFor(() => expect(popUp()).not.toBeInTheDocument());
});

it('adds a later arrival to the message, and names three at most', async () => {
  const { bank } = openApp('/', [update('Farhan Ali', 1)]);
  expect(await bell('Latest alerts, 1 new')).toBeInTheDocument();
  bank.items = [update('Asha Rao', 2), ...bank.items];
  checkNow();
  expect(await screen.findByRole('link', { name: 'View alert' })).toBeInTheDocument();
  bank.items = [update('Neha Tiwari', 3), ...bank.items];
  checkNow();
  expect(await screen.findByText('Neha Tiwari, Asha Rao')).toBeInTheDocument();
  bank.items = [update('Ravi Kumar', 5), update('Divya Krishnan', 4), ...bank.items];
  checkNow();
  expect(
    await screen.findByText('Ravi Kumar, Divya Krishnan, Neha Tiwari and 1 more'),
  ).toBeInTheDocument();
});

it('does not repeat in a message what the open list already showed', async () => {
  const { bank, user } = openApp('/', [update('Farhan Ali', 1)]);
  await user.click(await bell('Latest alerts, 1 new'));
  bank.items = [update('Asha Rao', 2), ...bank.items];
  checkNow();
  expect(await screen.findByRole('link', { name: /Asha Rao/ })).toBeInTheDocument();
  await user.keyboard('{Escape}');
  expect(await bell('Latest alerts')).toBeInTheDocument();
  expect(popUp()).not.toBeInTheDocument();
});

it('tells the reader when the alert on the screen has changed', async () => {
  const { bank, user } = openApp('/alerts?alertId=asha', [
    update('Asha Rao', 5, { unseen: false, isNew: false }),
  ]);
  expect(await screen.findByRole('heading', { name: 'Asha Rao' })).toBeInTheDocument();
  expect(await bell('Latest alerts')).toBeInTheDocument();
  const changed = 'This alert has changed since you opened it.';
  expect(screen.queryByText(changed)).not.toBeInTheDocument();

  bank.items = [update('Asha Rao', 8, { isNew: false, version: 2, level: 'CRITICAL' })];
  checkNow();
  expect(await screen.findByText(changed)).toBeInTheDocument();
  expect(popUp()).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Reload' }));
  await waitFor(() => expect(screen.queryByText(changed)).not.toBeInTheDocument());
  expect(screen.getByText('Critical')).toBeInTheDocument();

  // Going back must not bring up a late message about it.
  await user.click(screen.getByRole('button', { name: 'Back to queue' }));
  expect(await screen.findByRole('heading', { name: 'Alert queue' })).toBeInTheDocument();
  expect(popUp()).not.toBeInTheDocument();
});

it('admits when it cannot check, and recovers by itself', async () => {
  const { bank, calls, user } = openApp('/', [update('Asha Rao', 5)]);
  expect(await bell('Latest alerts, 1 new')).toBeInTheDocument();
  const checks = () => calls.filter((call) => call.key === 'GET /alerts/updates').length;

  // One missed check is normal and not worth a warning.
  const before = checks();
  bank.down = true;
  checkNow();
  await waitFor(() => expect(checks()).toBeGreaterThan(before));
  expect(await bell('Latest alerts, 1 new')).toBeInTheDocument();

  const later = Date.now() + 11_000;
  vi.spyOn(Date, 'now').mockReturnValue(later);
  checkNow();
  await user.click(await bell('Latest alerts, not up to date'));
  expect(screen.getByRole('dialog', { name: 'Latest alerts' })).toHaveTextContent(
    'New alerts cannot be checked right now.',
  );
  bank.down = false;
  checkNow();
  expect(
    await screen.findByRole('button', { name: 'Latest alerts, 1 new', hidden: true }),
  ).toBeInTheDocument();
});

it.each(['CUSTOMER', 'TELLER', 'ADMIN'] as const)('is not there for a %s', async (role) => {
  const { calls } = openApp('/', [update('Asha Rao', 5)], role);
  expect(await screen.findByRole('navigation', { name: 'Main' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Latest alerts/ })).not.toBeInTheDocument();
  expect(calls.some((call) => call.key === 'GET /alerts/updates')).toBe(false);
});
