/* global __ENV */
import { check } from 'k6';
import execution from 'k6/execution';
import http from 'k6/http';

const { origin, window, graphAccountId, sessions, iterations, runId } = JSON.parse(
  __ENV.CLEARTRAIL_LOAD,
);

export const options = {
  scenarios: {
    banking: {
      executor: 'per-vu-iterations',
      vus: sessions.length,
      iterations,
      maxDuration: '5m',
    },
  },
  thresholds: {
    checks: ['rate==1'],
    iterations: [`count==${sessions.length * iterations}`],
    'http_req_duration{group:read}': ['p(95)<=500'],
    'http_req_duration{group:posting}': ['p(95)<=800'],
    'http_req_duration{group:dashboard}': ['p(95)<=2000'],
    'http_req_duration{group:graph}': ['p(95)<=2000'],
  },
};

export default function () {
  const index = execution.vu.idInTest - 1;
  const iteration = execution.vu.iterationInScenario;
  const { token, role, accounts } = sessions[index];
  const headers = { Authorization: `Bearer ${token}` };
  const base = `${origin}/api/v1`;
  const turn = (index + iteration) % 3;
  if (role === 'CUSTOMER' && turn === 2) {
    const key = `${runId.slice(0, 24)}${(index * iterations + iteration).toString(16).padStart(12, '0')}`;
    const response = http.post(
      `${base}/transfers`,
      JSON.stringify({
        sourceAccountId: accounts[0].id,
        targetAccountId: accounts[1].id,
        amountPaise: 100,
        purposeCode: 'SAVINGS',
      }),
      {
        headers: { ...headers, 'Idempotency-Key': key, 'Content-Type': 'application/json' },
        tags: { group: 'posting', name: 'Transfer' },
      },
    );
    check(response, {
      'transfer posted': (r) => r.status === 201 && r.json('status') === 'POSTED',
    });
    return;
  }

  let group = 'read';
  let path = '/alerts';
  if (role === 'CUSTOMER') {
    path = turn === 0 ? '/accounts' : `/accounts/${accounts[0].id}/transactions?${window}`;
  } else if (turn === 1) {
    group = 'dashboard';
    path = `/analytics/overview?${window}`;
  } else if (turn === 2) {
    group = 'graph';
    path = `/network/accounts/${graphAccountId}?${window}&depth=3`;
  }
  const response = http.get(base + path, { headers, tags: { group, name: group } });
  check(response, { 'read succeeded': (r) => r.status === 200 });
}
