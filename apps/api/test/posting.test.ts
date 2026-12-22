import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import request from 'supertest';
import { afterAll, beforeEach, expect, it } from 'vitest';
import { buildApp, createUser, db, resetDb, signIn } from './helpers';

const app = buildApp();
const cashPath = '/api/v1/cash-transactions';
const transferPath = '/api/v1/transfers';

beforeEach(resetDb);
afterAll(() => db.destroy());

async function createCustomer() {
  const user = await createUser('CUSTOMER');
  const customer = await db
    .insertInto('customers')
    .values({
      user_id: user.id,
      phone: '9000000001',
      occupation_code: 'SALARIED',
      declared_monthly_turnover_paise: 0,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  const accounts = await db
    .insertInto('accounts')
    .values([
      { customer_id: customer.id, type: 'SAVINGS' },
      { customer_id: customer.id, type: 'CURRENT' },
    ])
    .returning(['id', 'number'])
    .execute();
  return { ...customer, accounts, ...(await signIn(app, user.email)) };
}

async function createTeller() {
  return signIn(app, (await createUser('TELLER')).email);
}

function post(path: string, auth: Record<string, string>, body: object, key = randomUUID()) {
  return request(app).post(path).set(auth).set('Idempotency-Key', key).send(body);
}

function deposit(auth: Record<string, string>, accountId: string, amountPaise: number) {
  return post(cashPath, auth, { accountId, kind: 'DEPOSIT', amountPaise, reference: randomUUID() });
}

async function reconcile(expectedCount: number) {
  const transactions = await db.selectFrom('transactions').selectAll().execute();
  const entries = await db.selectFrom('ledger_entries').selectAll().execute();
  const accounts = await db.selectFrom('accounts').selectAll().execute();
  expect(transactions).toHaveLength(expectedCount);
  expect(entries).toHaveLength(expectedCount * 2);
  const signedAmount = ({ direction, amount_paise }: (typeof entries)[number]) =>
    direction === 'DEBIT' ? -amount_paise : amount_paise;
  for (const transaction of transactions) {
    const pair = entries.filter((entry) => entry.transaction_id === transaction.id);
    expect(pair).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          account_id: transaction.source_account_id,
          direction: 'DEBIT',
          amount_paise: transaction.amount_paise,
        }),
        expect.objectContaining({
          account_id: transaction.target_account_id,
          direction: 'CREDIT',
          amount_paise: transaction.amount_paise,
        }),
      ]),
    );
  }
  for (const account of accounts) {
    const sum = entries
      .filter((entry) => entry.account_id === account.id)
      .reduce((balance, entry) => balance + signedAmount(entry), 0);
    expect(account.balance_paise).toBe(sum);
    if (account.customer_id) expect(sum).toBeGreaterThanOrEqual(0);
  }
  expect(accounts.reduce((sum, account) => sum + account.balance_paise, 0)).toBe(0);
}

it('posts cash funding and an own-account transfer with matching ledger and outbox records', async () => {
  const customer = await createCustomer();
  const teller = await createTeller();
  const [source, target] = customer.accounts;
  await deposit(teller.auth, source!.id, 500_000).expect(201);
  const transfer = await post(transferPath, customer.auth, {
    sourceAccountId: source!.id,
    targetAccountId: target!.id,
    amountPaise: 100_001,
    purposeCode: 'SAVINGS',
  }).expect(201);
  expect(transfer.body).toEqual({
    transactionId: expect.any(String),
    status: 'POSTED',
    amountPaise: 100_001,
    postedAt: expect.any(String),
    balanceAfterPaise: 399_999,
  });
  expect(
    await db
      .selectFrom('outbox_tasks')
      .select(['customer_id', 'customer_seq', 'status'])
      .orderBy('customer_seq')
      .execute(),
  ).toEqual([
    { customer_id: customer.id, customer_seq: 1, status: 'PENDING' },
    { customer_id: customer.id, customer_seq: 2, status: 'PENDING' },
  ]);
  await reconcile(2);
});

it('posts internal beneficiaries and external payments and preserves the destination after deletion', async () => {
  const payer = await createCustomer();
  const payee = await createCustomer();
  const teller = await createTeller();
  const source = payer.accounts[0]!;
  await deposit(teller.auth, source.id, 5_000).expect(201);
  const payeePath = '/api/v1/beneficiaries';
  const internal = await request(app)
    .post(payeePath)
    .set(payer.auth)
    .send({ name: 'Internal payee', bankCode: 'DEMO', accountNumber: payee.accounts[0]!.number })
    .expect(201);
  const external = await request(app)
    .post(payeePath)
    .set(payer.auth)
    .send({ name: 'External payee', bankCode: 'HARBOR', accountNumber: '90000001' })
    .expect(201);
  for (const beneficiary of [internal.body, external.body]) {
    await post(transferPath, payer.auth, {
      sourceAccountId: source.id,
      beneficiaryId: beneficiary.id,
      amountPaise: 1_000,
      purposeCode: 'FAMILY',
    }).expect(201);
    await request(app).delete(`${payeePath}/${beneficiary.id}`).set(payer.auth).expect(204);
  }
  expect(
    await db
      .selectFrom('transactions')
      .where('type', '=', 'PAYMENT')
      .select(['external_bank_code', 'external_account_number'])
      .executeTakeFirst(),
  ).toEqual({
    external_bank_code: 'HARBOR',
    external_account_number: '90000001',
  });
  expect(
    await db
      .selectFrom('outbox_tasks')
      .where('customer_id', '=', payee.id)
      .select('customer_seq')
      .execute(),
  ).toEqual([{ customer_seq: 1 }]);
  await reconcile(3);
});

it('rejects invalid amounts, missing keys, inaccessible sources and insufficient funds', async () => {
  const customer = await createCustomer();
  const other = await createCustomer();
  const body = {
    sourceAccountId: customer.accounts[0]!.id,
    targetAccountId: customer.accounts[1]!.id,
    purposeCode: 'FAMILY',
    amountPaise: 1,
  };
  await request(app).post(transferPath).set(customer.auth).send(body).expect(400);
  for (const amountPaise of [0, -1, 0.25, '1']) {
    await post(transferPath, customer.auth, { ...body, amountPaise }).expect(400);
  }
  expect(
    (await post(transferPath, customer.auth, { ...body, amountPaise: 500_000_001 }).expect(422))
      .body.error.code,
  ).toBe('LIMIT');
  await post(transferPath, other.auth, body).expect(404);
  await post(transferPath, customer.auth, {
    ...body,
    targetAccountId: other.accounts[0]!.id,
  }).expect(404);
  await post(transferPath, customer.auth, {
    ...body,
    targetAccountId: body.sourceAccountId,
  }).expect(400);
  await post(transferPath, customer.auth, {
    sourceAccountId: body.sourceAccountId,
    amountPaise: 1,
    purposeCode: 'OTHER',
    beneficiaryId: randomUUID(),
  }).expect(404);
  await post(transferPath, customer.auth, { ...body, purposeCode: 'PAYROLL' }).expect(400);
  expect((await post(transferPath, customer.auth, body).expect(422)).body.error.code).toBe(
    'INSUFFICIENT_FUNDS',
  );
  await reconcile(0);
});

it('posts a full cash withdrawal and refuses posting to a closed account', async () => {
  const customer = await createCustomer();
  const teller = await createTeller();
  const accountId = customer.accounts[0]!.id;
  await deposit(teller.auth, accountId, 2400).expect(201);
  const receipt = await post(cashPath, teller.auth, {
    accountId,
    kind: 'WITHDRAWAL',
    amountPaise: 2400,
    reference: 'CASH-OUT',
  }).expect(201);
  expect(receipt.body.balanceAfterPaise).toBe(0);
  await db
    .updateTable('accounts')
    .set({ closed_at: new Date() })
    .where('id', '=', accountId)
    .execute();
  expect((await deposit(teller.auth, accountId, 100).expect(422)).body.error.code).toBe(
    'ACCOUNT_CLOSED',
  );
  await reconcile(2);
});

it('allows credits under a debit restriction and uses a neutral response for a fully restricted payee', async () => {
  const customer = await createCustomer();
  const teller = await createTeller();
  const [source, target] = customer.accounts;
  await db
    .updateTable('accounts')
    .set({ restriction: 'DEBIT' })
    .where('id', '=', source!.id)
    .execute();
  await deposit(teller.auth, source!.id, 2_000).expect(201);
  await post(cashPath, teller.auth, {
    accountId: source!.id,
    kind: 'WITHDRAWAL',
    amountPaise: 1,
    reference: 'TEST-REF',
  }).expect(422);
  await db
    .updateTable('accounts')
    .set({ restriction: 'NONE' })
    .where('id', '=', source!.id)
    .execute();
  await db
    .updateTable('accounts')
    .set({ restriction: 'FULL' })
    .where('id', '=', target!.id)
    .execute();
  await deposit(teller.auth, target!.id, 2_000).expect(422);
  expect(
    (
      await post(transferPath, customer.auth, {
        sourceAccountId: source!.id,
        targetAccountId: target!.id,
        amountPaise: 1,
        purposeCode: 'SAVINGS',
      }).expect(422)
    ).body.error.code,
  ).toBe('PAYMENT_NOT_COMPLETED');
  await reconcile(1);
});

it('returns one receipt for 20 concurrent identical requests and rejects a changed request', async () => {
  const customer = await createCustomer();
  const teller = await createTeller();
  const key = randomUUID();
  const body = {
    accountId: customer.accounts[0]!.id,
    kind: 'DEPOSIT',
    amountPaise: 100,
    reference: 'CASH-ONE',
  };
  const responses = await Promise.all(
    Array.from({ length: 20 }, () => post(cashPath, teller.auth, body, key).expect(201)),
  );
  expect(new Set(responses.map((response) => response.body.transactionId)).size).toBe(1);
  expect(
    (await post(cashPath, teller.auth, { ...body, amountPaise: 200 }, key).expect(409)).body.error
      .code,
  ).toBe('IDEMPOTENCY_MISMATCH');
  await post(cashPath, teller.auth, body).expect(409);
  await reconcile(1);
});

it('rolls back every posting row when the audit append fails', async () => {
  const customer = await createCustomer();
  const teller = await createTeller();
  await sql`alter table audit_log add constraint test_posting_failure
    check (action <> 'transaction.posted') not valid`.execute(db);
  try {
    await deposit(teller.auth, customer.accounts[0]!.id, 100).expect(500);
    await reconcile(0);
    expect(await db.selectFrom('outbox_tasks').select('id').execute()).toEqual([]);
    expect(await db.selectFrom('idempotency_keys').select('key').execute()).toEqual([]);
    expect(await db.selectFrom('customers').select('transaction_seq').execute()).toEqual([
      { transaction_seq: 0 },
    ]);
  } finally {
    await sql`alter table audit_log drop constraint test_posting_failure`.execute(db);
  }
});

it('replays a rejected posting after the account is funded without moving money', async () => {
  const customer = await createCustomer();
  const teller = await createTeller();
  const body = {
    sourceAccountId: customer.accounts[0]!.id,
    targetAccountId: customer.accounts[1]!.id,
    amountPaise: 100,
    purposeCode: 'SAVINGS',
  };
  const key = randomUUID();
  const rejection = await post(transferPath, customer.auth, body, key).expect(422);
  await deposit(teller.auth, body.sourceAccountId, 100).expect(201);
  await post(transferPath, customer.auth, body, key).expect(422, rejection.body);
  await post(transferPath, customer.auth, { ...body, purposeCode: 'OTHER' }, key).expect(409);
  await post(transferPath, customer.auth, body).expect(201);
  await reconcile(2);
});

it('reconciles after 100 opposing requests that compete for the same funds', async () => {
  const customer = await createCustomer();
  const teller = await createTeller();
  const [a, b] = customer.accounts;
  await deposit(teller.auth, a!.id, 50).expect(201);
  await deposit(teller.auth, b!.id, 50).expect(201);
  const responses = await Promise.all(
    Array.from({ length: 100 }, (_, index) => {
      const [source, target] = index % 4 ? [a!, b!] : [b!, a!];
      return post(transferPath, customer.auth, {
        sourceAccountId: source.id,
        targetAccountId: target.id,
        amountPaise: 40,
        purposeCode: 'OTHER',
      });
    }),
  );
  for (const { status, body } of responses) {
    expect([201, 422]).toContain(status);
    if (status === 422) expect(body.error.code).toBe('INSUFFICIENT_FUNDS');
  }
  const posted = responses.filter(({ status }) => status === 201);
  expect(posted.length).toBeGreaterThan(0);
  expect(posted.length).toBeLessThan(responses.length);
  await reconcile(posted.length + 2);
}, 30_000);
