import type { Beneficiary, NameCheck } from '@cleartrail/core';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { jsonResponse, mockApi, renderApp } from '../test/render';

afterEach(() => vi.unstubAllGlobals());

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
const refused = (status: number, message: string, details: unknown[] = []) =>
  jsonResponse(status, { error: { code: 'REFUSED', message, details } });

type Answer = NameCheck | Response;

/** A bank where every name check gives the next of these answers. */
function start(
  path: string,
  { answers = [], payees = [] }: { answers?: Answer[]; payees?: [Beneficiary, Answer][] },
  routes: Parameters<typeof mockApi>[0] = {},
) {
  const saved = [...payees];
  const waiting = [...answers];
  const { fetchMock, calls } = mockApi({
    'POST /auth/refresh': () => jsonResponse(200, session),
    'GET /accounts': () =>
      jsonResponse(200, {
        accounts: [
          { id: 'a1', number: '100000000001', type: 'SAVINGS', balancePaise: 500_000 },
          { id: 'a2', number: '100000000002', type: 'CURRENT', balancePaise: 0 },
        ].map((account) => ({ ...account, restriction: 'NONE', closedAt: null })),
      }),
    'GET /beneficiaries': () => jsonResponse(200, { beneficiaries: saved.map(([b]) => b) }),
    'GET /beneficiaries/name-checks': () => {
      const failed = saved.find(([, answer]) => answer instanceof Response);
      if (failed) return (failed[1] as Response).clone();
      return jsonResponse(200, {
        nameChecks: saved.map(([{ id }, result]) => ({ beneficiaryId: id, result })),
      });
    },
    'POST /beneficiaries/name-checks': () => {
      const answer = waiting.shift()!;
      return answer instanceof Response ? answer : jsonResponse(200, { result: answer });
    },
    'POST /beneficiaries': (body) => {
      const payee = { id: `b${saved.length + 1}`, ...(body as Omit<Beneficiary, 'id'>) };
      saved.push([payee, payee.name === 'Priya Deshmukh' ? 'MATCH' : 'NO_MATCH']);
      return jsonResponse(201, payee);
    },
    'POST /transfers': () =>
      jsonResponse(201, {
        transactionId: 't1',
        status: 'POSTED',
        amountPaise: 10_000,
        balanceAfterPaise: 490_000,
        postedAt: '2026-12-22T10:00:00Z',
      }),
    ...routes,
  });
  vi.stubGlobal('fetch', fetchMock);
  renderApp(<App />, path);
  const sent = (key: string) => calls.filter((call) => call.key === key).map(({ body }) => body);
  return { user: userEvent.setup(), sent };
}

describe('adding a payee', () => {
  const checks = 'POST /beneficiaries/name-checks';
  const saves = 'POST /beneficiaries';
  const entered = { name: 'Rohan Malhotra', bankCode: 'DEMO', accountNumber: '100000000721' };

  async function enter(user: ReturnType<typeof userEvent.setup>, name: string) {
    const field = await screen.findByLabelText(/beneficiary name/i);
    await user.clear(field);
    await user.type(field, name);
    const number = screen.getByLabelText(/account number/i);
    await user.clear(number);
    await user.type(number, entered.accountNumber);
    await user.click(screen.getByRole('button', { name: 'Save beneficiary' }));
  }

  it('saves at once when the name matches', async () => {
    const { user, sent } = start('/beneficiaries', { answers: ['MATCH'] });
    await enter(user, 'Priya Deshmukh');
    expect(
      await screen.findByText('Beneficiary saved. The name matches the account.'),
    ).toBeInTheDocument();
    expect(sent(checks)).toEqual([{ ...entered, name: 'Priya Deshmukh' }]);
    expect(sent(saves)).toEqual(sent(checks));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText('Name does not match')).toBeNull();
  });

  it('warns before saving another name, and saves it only when the customer insists', async () => {
    const { user, sent } = start('/beneficiaries', { answers: ['NO_MATCH', 'NO_MATCH'] });
    await enter(user, entered.name);
    let dialog = await screen.findByRole('dialog', {
      name: 'The name does not match this account',
      // The test tool puts a space after the bold name.
      description: /^You entered Rohan Malhotra ?, but the Demo Bank account ending 0721 is in a/,
    });
    const edit = within(dialog).getByRole('button', { name: 'Edit details' });
    expect(edit).toHaveFocus();
    await user.click(edit);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByLabelText(/beneficiary name/i)).toHaveFocus();
    expect(screen.getByLabelText(/beneficiary name/i)).toHaveValue(entered.name);
    expect(sent(saves)).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'Save beneficiary' }));
    dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Save anyway' }));
    expect(await screen.findByText('Beneficiary saved.')).toBeInTheDocument();
    expect(sent(saves)).toEqual([entered]);
    expect(sent(checks)).toHaveLength(2);
    const table = await screen.findByRole('table', { name: 'Saved beneficiaries' });
    expect(await within(table).findByText('Name does not match')).toBeInTheDocument();
  });

  it('asks to check a close name, and compares the corrected one again', async () => {
    const { user, sent } = start('/beneficiaries', { answers: ['CLOSE', 'MATCH'] });
    await enter(user, 'Priya Deshmuk');
    const dialog = await screen.findByRole('dialog', {
      name: 'The name is close, but not the same',
    });
    await user.click(within(dialog).getByRole('button', { name: 'Edit details' }));
    await user.keyboard('h{Enter}');
    expect(await screen.findByText(/The name matches the account/)).toBeInTheDocument();
    expect(sent(saves)).toEqual([{ ...entered, name: 'Priya Deshmukh' }]);
  });

  it('says when a name could not be checked, and saves the payee', async () => {
    const { user, sent } = start('/beneficiaries', {
      answers: [jsonResponse(500), 'NOT_CHECKED'],
    });
    await enter(user, entered.name);
    expect(
      await screen.findByText('Beneficiary saved. The name could not be checked.'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('combobox', { name: 'Bank' }));
    await user.click(screen.getByRole('option', { name: 'Harbor Bank' }));
    await enter(user, 'City Power Supply');
    expect(
      await screen.findByText('Beneficiary saved. Names cannot be checked at Harbor Bank.'),
    ).toBeInTheDocument();
    expect(sent(saves)).toHaveLength(2);
  });

  it('shows wrong entries and refusals in the form', async () => {
    const { user, sent } = start(
      '/beneficiaries',
      {
        answers: [
          refused(400, 'Some fields are missing or invalid.', [
            { field: 'name', message: 'Enter a name of 2 to 100 characters.' },
          ]),
          refused(429, 'Too many attempts. Please wait and try again.'),
          'NO_MATCH',
        ],
      },
      { 'POST /beneficiaries': () => refused(409, 'You already saved this beneficiary.') },
    );
    await enter(user, 'R');
    expect(await screen.findByText('Enter a name of 2 to 100 characters.')).toBeInTheDocument();
    await enter(user, entered.name);
    expect(await screen.findByRole('alert')).toHaveTextContent(/too many attempts/i);
    expect(sent(saves)).toEqual([]);

    await enter(user, entered.name);
    await user.click(await screen.findByRole('button', { name: 'Save anyway' }));
    expect(await screen.findByText('You already saved this beneficiary.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByLabelText(/beneficiary name/i)).toHaveValue(entered.name);
  });
});

describe('paying a saved payee', () => {
  const payee = (bankCode: Beneficiary['bankCode'] = 'DEMO'): Beneficiary => ({
    id: 'b1',
    name: 'Rohan Malhotra',
    accountNumber: '•••• 0721',
    bankCode,
  });

  async function review(user: ReturnType<typeof userEvent.setup>, to: 'Saved payee' | 'Own') {
    await user.click(await screen.findByRole('combobox', { name: /from account/i }));
    await user.click(screen.getByRole('option', { name: /100000000001/ }));
    if (to === 'Own') {
      await user.click(screen.getByRole('combobox', { name: /to account/i }));
      await user.click(screen.getByRole('option', { name: /100000000002/ }));
    } else {
      await user.click(screen.getByRole('radio', { name: 'Saved payee' }));
      await user.click(await screen.findByRole('combobox', { name: /^payee/i }));
      await user.click(screen.getByRole('option', { name: /Rohan Malhotra/ }));
    }
    await user.type(screen.getByLabelText(/amount/i), '100');
    await user.click(screen.getByRole('button', { name: 'Review transfer' }));
    await screen.findByRole('heading', { name: 'Review transfer' });
  }

  it('warns again when the name does not match, but still lets the customer pay', async () => {
    const { user, sent } = start('/transfer', { payees: [[payee(), 'NO_MATCH']] });
    await review(user, 'Saved payee');
    expect(await screen.findByText('Does not match')).toBeInTheDocument();
    const warning = screen.getByRole('alert');
    expect(warning).toHaveTextContent('The name does not match this account');
    expect(warning).toHaveTextContent('You saved this payee as Rohan Malhotra');
    await user.click(screen.getByRole('button', { name: 'Pay anyway' }));
    expect(await screen.findByText('Transfer completed')).toBeInTheDocument();
    expect(sent('POST /transfers')).toEqual([
      { sourceAccountId: 'a1', beneficiaryId: 'b1', amountPaise: 10_000, purposeCode: 'OTHER' },
    ]);
  });

  it.each([
    ['MATCH', 'DEMO', 'Matches'],
    ['CLOSE', 'DEMO', 'Nearly matches'],
    ['NOT_CHECKED', 'HARBOR', 'Not available at Harbor Bank'],
    [jsonResponse(503), 'DEMO', 'Could not be checked'],
  ] as const)('goes on without a warning (%s, %s)', async (answer, bankCode, text) => {
    const { user } = start('/transfer', { payees: [[payee(bankCode), answer]] });
    await review(user, 'Saved payee');
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: 'Confirm transfer' })).toBeEnabled();
  });

  it('waits for the result before a payment can be confirmed', async () => {
    const { user } = start('/transfer', { payees: [[payee(), 'NO_MATCH']] });
    const answer = globalThis.fetch;
    let finish = () => {};
    const finished = new Promise<void>((resolve) => (finish = resolve));
    vi.stubGlobal('fetch', async (...request: Parameters<typeof fetch>) => {
      if (String(request[0]).endsWith('/name-checks')) await finished;
      return answer(...request);
    });
    await review(user, 'Saved payee');
    expect(screen.getByText('Checking…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm transfer' })).toBeDisabled();
    finish();
    expect(await screen.findByRole('button', { name: 'Pay anyway' })).toBeEnabled();
  });

  it('has nothing to check for own accounts', async () => {
    const { user, sent } = start('/transfer', {});
    await review(user, 'Own');
    expect(screen.queryByText('Name check')).toBeNull();
    expect(screen.getByRole('button', { name: 'Confirm transfer' })).toBeEnabled();
    expect(sent('GET /beneficiaries/name-checks')).toEqual([]);
  });
});
