import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { availableParallelism, totalmem } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { sql } from 'kysely';
import { createApp } from '../app';
import { createDb, type Db } from '../db/database';
import { migrateToLatest } from '../db/migrate';
import { createLogger } from '../logger';
import { processEvaluationTask } from '../monitoring/tasks';
import {
  concurrentUsers,
  reconcilePerformanceLedger,
  seedPerformanceFixture,
} from './performance-fixture';

const thresholds = { read: 500, posting: 800, dashboard: 2000, graph: 2000 } as const;
type Group = keyof typeof thresholds;

const { values } = parseArgs({
  options: {
    transactions: { type: 'string', default: '100000' },
    iterations: { type: 'string', default: '24' },
    k6: { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
  },
});

function boundedInteger(value: string, name: string, min: number, max: number) {
  const parsed = Number(value);
  assert(
    Number.isInteger(parsed) && parsed >= min && parsed <= max,
    `${name} must be an integer from ${min} to ${max}.`,
  );
  return parsed;
}

function performanceDatabase() {
  const raw = process.env.PERF_DATABASE_URL;
  assert(
    raw,
    'Set PERF_DATABASE_URL to a new empty PostgreSQL database named cleartrail_perf_<suffix>.',
  );
  const url = new URL(raw);
  assert(
    ['postgres:', 'postgresql:'].includes(url.protocol) &&
      ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) &&
      /^\/cleartrail_perf_[a-z0-9_]+$/.test(url.pathname) &&
      !url.search &&
      !url.hash,
    'Use a dedicated local database named cleartrail_perf_<suffix>.',
  );
  assert(
    raw !== process.env.DATABASE_URL && raw !== process.env.TEST_DATABASE_URL,
    'Performance checks require a separate database from other development and test tasks.',
  );
  return raw;
}

async function checkEmpty(db: Db) {
  const { rows } = await sql<{ empty: boolean }>`
    select not exists (
      select 1 from information_schema.tables where table_schema = 'public'
    ) as empty
  `.execute(db);
  assert(
    rows[0]?.empty,
    'Performance fixture requires an empty database. Create a fresh dedicated database.',
  );
}

async function startServer(db: Db): Promise<{ server: Server; origin: string }> {
  const app = createApp({
    db,
    logger: createLogger('silent', false),
    settings: {
      appOrigin: 'http://127.0.0.1',
      jwtSecret: randomBytes(32).toString('hex'),
      cookieSecure: false,
      loginIpLimit: 100,
      registerIpLimit: 100,
    },
  });
  const server = await new Promise<Server>((resolve, reject) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
    instance.once('error', reject);
  });
  const address = server.address();
  assert(address && typeof address === 'object', 'Could not bind a local performance listener.');
  return { server, origin: `http://127.0.0.1:${address.port}` };
}

async function runWorker(db: Db, signal: AbortSignal) {
  while (!signal.aborted) {
    if (!(await processEvaluationTask(db))) {
      await delay(1000, undefined, { signal }).catch((error: unknown) => {
        if (!signal.aborted) throw error;
      });
    }
  }
}

function percentile(samples: number[], fraction: number) {
  assert(samples.length > 0, 'Expected a non-empty latency sample.');
  const ordered = [...samples].sort((a, b) => a - b);
  return ordered[Math.ceil(fraction * ordered.length) - 1]!;
}

function istDate(offsetDays: number) {
  const millis = Date.now() + offsetDays * 86_400_000 + 19_800_000;
  return new Date(millis).toISOString().slice(0, 10);
}

async function indexPlans(db: Db, accountId: string) {
  const results = [];
  for (const column of ['source_account_id', 'target_account_id']) {
    const plan = await sql`
      explain (format json)
      select id, posted_at from transactions
      where ${sql.ref(column)} = ${accountId}
        and posted_at >= statement_timestamp() - interval '30 days'
      order by posted_at desc
      limit 25
    `.execute(db);
    const indexes = [...JSON.stringify(plan.rows).matchAll(/"Index Name":"([^"]+)"/g)].map(
      (match) => match[1],
    );
    results.push({ column, indexes });
  }
  return results;
}

async function measure(transactionCount: number, iterations: number) {
  const connection = performanceDatabase();
  const db = createDb(connection);
  const workerDb = createDb(connection);
  const stopWorker = new AbortController();
  let server: Server | undefined;
  let worker: Promise<void> | undefined;
  let workerFailure: unknown;
  try {
    await checkEmpty(db);
    await migrateToLatest(db);
    const password = randomBytes(24).toString('base64url');
    const people = await seedPerformanceFixture(db, transactionCount, password);
    await sql`analyze`.execute(db);
    const listener = await startServer(db);
    server = listener.server;
    const readings: Record<Group, number[]> = { read: [], posting: [], dashboard: [], graph: [] };
    const window = new URLSearchParams({ from: istDate(-29), to: istDate(0) });

    async function request<T>(
      path: string,
      options: { token?: string; group?: Group; body?: unknown; key?: string } = {},
    ): Promise<T> {
      const started = performance.now();
      const headers: Record<string, string> = {};
      if (options.token) headers.Authorization = `Bearer ${options.token}`;
      if (options.body) headers['Content-Type'] = 'application/json';
      if (options.group === 'posting' || options.key) {
        headers['Idempotency-Key'] = options.key ?? randomUUID();
      }
      const response = await fetch(`${listener.origin}/api/v1${path}`, {
        method: options.body ? 'POST' : 'GET',
        headers,
        body: options.body ? JSON.stringify(options.body) : undefined,
        signal: AbortSignal.timeout(15_000),
      });
      const payload = await response.json();
      const expected = options.group === 'posting' || options.key ? 201 : 200;
      assert.equal(
        response.status,
        expected,
        `${path.split('?')[0]} returned ${response.status} (expected ${expected}).`,
      );
      if (options.group) readings[options.group].push(performance.now() - started);
      return payload as T;
    }

    const sessions = await Promise.all(
      people.map(async (user) => {
        const session = await request<{ accessToken: string; user: { role: string } }>(
          '/auth/login',
          {
            body: { email: user.email, password },
          },
        );
        assert.equal(session.user.role, user.role);
        assert(session.accessToken);
        const accounts =
          user.role === 'CUSTOMER'
            ? (
                await request<{ accounts: { id: string }[] }>('/accounts', {
                  token: session.accessToken,
                })
              ).accounts
            : [];
        if (user.role === 'CUSTOMER') assert.equal(accounts.length, 2);
        return { role: user.role, token: session.accessToken, accounts };
      }),
    );
    assert.equal(sessions.length, concurrentUsers);
    const graphAccountId = sessions.find(({ role }) => role === 'CUSTOMER')?.accounts[0]?.id;
    assert(graphAccountId, 'Graph fixture has no customer account.');
    const supervisor = sessions.find(({ role }) => role === 'SUPERVISOR')!;
    await request(`/analytics/overview?${window}`, { token: supervisor.token });
    await request(`/network/accounts/${graphAccountId}?${window}&depth=3`, {
      token: supervisor.token,
    });
    worker = runWorker(workerDb, stopWorker.signal).catch((error: unknown) => {
      workerFailure = error;
    });

    if (values.k6) {
      await new Promise<void>((resolve, reject) => {
        const child = spawn('k6', ['run', 'apps/api/src/qa/performance-k6.mjs'], {
          stdio: 'inherit',
          env: {
            ...process.env,
            CLEARTRAIL_LOAD: JSON.stringify({
              origin: listener.origin,
              window: window.toString(),
              graphAccountId,
              sessions,
              iterations,
              runId: randomUUID(),
            }),
          },
        });
        child.once('error', reject);
        child.once('exit', (code, signal) => {
          if (code === 0) resolve();
          else reject(new Error(`k6 exited with ${code ?? signal}.`));
        });
      });
    }

    const execution = await Promise.allSettled(
      sessions.map(async ({ role, token, accounts }, index) => {
        for (let iteration = 0; iteration < iterations; iteration += 1) {
          const turn = (iteration + index) % 3;
          if (role === 'CUSTOMER') {
            const accountId = accounts[0]!.id;
            if (turn === 0) {
              const data = await request<{ accounts: unknown[] }>('/accounts', {
                token,
                group: 'read',
              });
              assert.equal(data.accounts.length, 2);
            } else if (turn === 1) {
              const data = await request<{ items: unknown[] }>(
                `/accounts/${accountId}/transactions?${window}`,
                { token, group: 'read' },
              );
              assert(data.items.length > 0);
            } else {
              const receipt = await request<{
                status: string;
                amountPaise: number;
                transactionId: string;
              }>('/transfers', {
                token,
                group: 'posting',
                body: {
                  sourceAccountId: accountId,
                  targetAccountId: accounts[1]!.id,
                  amountPaise: 100,
                  purposeCode: 'SAVINGS',
                },
              });
              assert.equal(receipt.status, 'POSTED');
              assert.equal(receipt.amountPaise, 100);
              assert(receipt.transactionId);
            }
          } else if (turn === 0) {
            const data = await request<{ items: unknown[] }>('/alerts', { token, group: 'read' });
            assert(Array.isArray(data.items));
          } else if (turn === 1) {
            const data = await request<{ transactions: number }>(`/analytics/overview?${window}`, {
              token,
              group: 'dashboard',
            });
            assert(data.transactions >= transactionCount);
          } else {
            const graph = await request<{ nodes: unknown[]; edges: unknown[] }>(
              `/network/accounts/${graphAccountId}?${window}&depth=3`,
              { token, group: 'graph' },
            );
            assert(graph.nodes.length > 1 && graph.edges.length > 0);
          }
        }
      }),
    );
    if (workerFailure) throw workerFailure;
    const failed = execution.find((run) => run.status === 'rejected');
    if (failed?.status === 'rejected') throw failed.reason;

    async function waitForEvaluations(transactionIds?: string[]) {
      const deadline = Date.now() + 60_000;
      while (Date.now() < deadline) {
        if (workerFailure) throw workerFailure;
        let pending = db.selectFrom('outbox_tasks').select('id').where('status', '!=', 'DONE');
        if (transactionIds) pending = pending.where('transaction_id', 'in', transactionIds);
        if (!(await pending.limit(1).executeTakeFirst())) return;
        await delay(100);
      }
      throw new Error('The evaluation queue did not clear within 60 seconds.');
    }

    await waitForEvaluations();
    const customers = sessions.filter(({ role }) => role === 'CUSTOMER');
    const paced = await Promise.all(
      Array.from({ length: 25 }, async (_, index) => {
        await delay(index * 200);
        const { token, accounts } = customers[index % customers.length]!;
        return request<{ transactionId: string }>('/transfers', {
          token,
          key: randomUUID(),
          body: {
            sourceAccountId: accounts[0]!.id,
            targetAccountId: accounts[1]!.id,
            amountPaise: 100,
            purposeCode: 'SAVINGS',
          },
        });
      }),
    );
    const pacedIds = paced.map(({ transactionId }) => transactionId);
    await waitForEvaluations(pacedIds);
    stopWorker.abort();
    await worker;
    const completion = await sql<{ millis: number }>`
      select (extract(epoch from (e.created_at - t.posted_at)) * 1000)::double precision as millis
      from evaluations e join transactions t on t.id = e.transaction_id
      where t.id = any(${pacedIds}::uuid[])
    `.execute(db);
    assert.equal(completion.rows.length, paced.length);
    const evaluationP95 = percentile(
      completion.rows.map(({ millis }) => millis),
      0.95,
    );
    const reconciliation = await reconcilePerformanceLedger(db);
    const plans = await indexPlans(db, graphAccountId);
    const latency = (Object.keys(readings) as Group[]).map((group) => {
      const p95 = percentile(readings[group], 0.95);
      return {
        group,
        samples: readings[group].length,
        p95Milliseconds: Number(p95.toFixed(2)),
        thresholdMilliseconds: thresholds[group],
        passed: p95 <= thresholds[group],
      };
    });
    const remaining = await db
      .selectFrom('outbox_tasks')
      .select((eb) => eb.fn.countAll<number>().as('count'))
      .where('status', '=', 'PENDING')
      .executeTakeFirstOrThrow();
    console.log(
      JSON.stringify(
        {
          fixtureTransactions: transactionCount,
          concurrentUsers: sessions.length,
          iterationsPerUser: iterations,
          host: { availableLogicalCpus: availableParallelism(), memoryBytes: totalmem() },
          profile:
            'In-process API and evaluation worker, local HTTP and PostgreSQL, no request pacing',
          latency,
          reconciliation,
          accountLookupPlans: plans,
          liveEvaluationAtFivePerSecond: {
            samples: completion.rows.length,
            p95Milliseconds: Number(evaluationP95.toFixed(2)),
            thresholdMilliseconds: 5000,
            passed: evaluationP95 <= 5000,
          },
          pendingEvaluationsAtEnd: remaining.count,
        },
        null,
        2,
      ),
    );
    assert(
      latency.every(({ passed }) => passed),
      'At least one latency threshold was exceeded.',
    );
    assert(evaluationP95 <= 5000, 'Live evaluation exceeded its p95 latency threshold.');
    assert(
      Object.values(reconciliation).every((difference) => difference === 0),
      'The ledger failed reconciliation.',
    );
    if (transactionCount === 100_000) {
      assert(
        plans[0]?.indexes.includes('transactions_source_idx') &&
          plans[1]?.indexes.includes('transactions_target_idx'),
        'The account lookups did not choose the expected indexes on the reference-size fixture.',
      );
    }
  } finally {
    stopWorker.abort();
    await worker;
    if (server)
      await new Promise<void>((resolve, reject) =>
        server?.close((error) => (error ? reject(error) : resolve())),
      );
    await Promise.all([workerDb.destroy(), db.destroy()]);
  }
}

if (values.help) {
  console.log(`Create an empty local PostgreSQL database named cleartrail_perf_<suffix>.
Set PERF_DATABASE_URL to its connection URI, then run from the repository root.

  npx tsx apps/api/src/qa/performance.ts [--transactions 100000] [--iterations 24] [--k6]

The fixture uses synthetic data. The run leaves it in the dedicated database for inspection.
Measurements exclude schema setup, fixture loading, sign-in and two warm-up requests.
`);
} else {
  await measure(
    boundedInteger(values.transactions, 'transactions', 200, 100_000),
    boundedInteger(values.iterations, 'iterations', 3, 300),
  ).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Performance run failed.');
    process.exitCode = 1;
  });
}
