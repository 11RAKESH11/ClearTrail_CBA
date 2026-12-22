import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { useAuth } from '../auth/AuthProvider';
import { jsonResponse, mockApi, renderApp } from '../test/render';
import { RuleLabPage } from './RuleLabPage';

function SignedInRuleLab() {
  const { state } = useAuth();
  return state.status === 'signedIn' ? <RuleLabPage /> : null;
}

afterEach(() => vi.unstubAllGlobals());

it('loads a linked draft, shows alert outcomes, and surfaces missed synthetic variants', async () => {
  const completed = {
    id: 'run-1',
    status: 'DONE',
    createdAt: '2026-12-03T10:00:00Z',
    error: null,
    summary: {
      transactions: 1,
      evaluated: 1,
      added: 0,
      removed: 1,
      unchanged: 0,
      rules: [{ code: 'R01', baseline: 1, candidate: 0 }],
    },
  };
  const { fetchMock, calls } = mockApi({
    'POST /auth/refresh': () =>
      jsonResponse(200, {
        accessToken: 'token',
        expiresIn: 900,
        user: {
          id: 'admin-1',
          fullName: 'Demo Admin',
          email: 'admin@demobank.test',
          role: 'ADMIN',
          mustChangePassword: false,
        },
      }),
    'GET /rules': () =>
      jsonResponse(200, { rules: [{ id: 'rule-1', code: 'R01', name: 'High value' }] }),
    'GET /rules/rule-1/versions': () =>
      jsonResponse(200, {
        versions: [{ id: 'draft-1', version: 2, enabled: false, status: 'DRAFT' }],
      }),
    'GET /backtests': () => jsonResponse(200, { items: [], hasMore: false }),
    'POST /backtests': () => jsonResponse(202, { id: 'run-1' }),
    'GET /backtests/run-1': () =>
      jsonResponse(200, {
        ...completed,
        hits: [
          {
            transactionId: 'transfer-1',
            customerId: 'customer-1',
            difference: 'REMOVED',
            baselineScore: 40,
            candidateScore: 0,
          },
        ],
        hasMore: false,
      }),
    'GET /analytics/coverage': () =>
      jsonResponse(200, {
        run: {
          scorecard: {
            rows: [
              {
                typology: 'High value',
                variant: 'Threshold',
                injected: 2,
                detected: 0,
                ruleHits: { R01: 0 },
              },
            ],
          },
        },
      }),
  });
  vi.stubGlobal('fetch', fetchMock);
  renderApp(<SignedInRuleLab />, '/rule-lab?ruleId=rule-1&versionId=draft-1');

  expect(await screen.findByRole('combobox', { name: /R01/ })).toHaveTextContent('Version 2');
  const row = within(
    await screen.findByRole('table', { name: 'Synthetic rule coverage' }),
  ).getByRole('row', { name: /High value.*Threshold/ });
  expect(within(row).getByText(/0 \/ 2.*Gap/)).toBeInTheDocument();
  expect(within(row).getByRole('cell', { name: '2' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Run backtest' }));
  const outcomes = await screen.findByRole('table', { name: 'Backtest alert outcomes' });
  expect(within(outcomes).getByText('transfer-1')).toBeInTheDocument();
  expect(calls.find(({ key }) => key === 'POST /backtests')?.body).toMatchObject({
    versionIds: ['draft-1'],
  });
});
