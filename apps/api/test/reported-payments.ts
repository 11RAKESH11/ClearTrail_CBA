import type { StaffRole } from '@cleartrail/core';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { processEvaluationTask } from '../src/monitoring/tasks';
import { buildApp, createUser, db, signIn } from './helpers';

export const app = buildApp();
export const api = '/api/v1';
export const reason = 'The customer called the bank and we spoke about this payment.';
export type Auth = Awaited<ReturnType<typeof signIn>>['auth'];

export const staff = async (role: StaffRole) => {
  const user = await createUser(role);
  return { id: user.id, ...(await signIn(app, user.email)) };
};

export async function openAccount(customerId: string, balancePaise = 0) {
  return db
    .insertInto('accounts')
    .values({ customer_id: customerId, type: 'SAVINGS', balance_paise: balancePaise })
    .returning(['id', 'number'])
    .executeTakeFirstOrThrow();
}

export async function customer(name: string, balancePaise = 0) {
  const user = await createUser('CUSTOMER');
  await db.updateTable('users').set({ full_name: name }).where('id', '=', user.id).execute();
  const { id } = await db
    .insertInto('customers')
    .values({
      user_id: user.id,
      phone: '9000000001',
      occupation_code: 'SALARIED',
      declared_monthly_turnover_paise: 0,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  const account = await openAccount(id, balancePaise);
  return { id, userId: user.id, name, account, ...(await signIn(app, user.email)) };
}
export type Customer = Awaited<ReturnType<typeof customer>>;

export const transfer = (from: Customer, target: Record<string, string>, amountPaise: number) =>
  request(app)
    .post(`${api}/transfers`)
    .set(from.auth)
    .set('Idempotency-Key', randomUUID())
    .send({ sourceAccountId: from.account.id, amountPaise, purposeCode: 'OTHER', ...target });

export async function savePayee(from: Customer, accountNumber: string, bank: 'DEMO' | 'HARBOR') {
  const { id } = await db
    .insertInto('beneficiaries')
    .values({
      customer_id: from.id,
      name: 'Saved payee',
      account_number: accountNumber,
      bank_code: bank,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return { beneficiaryId: id };
}

export const check = async () => {
  while (await processEvaluationTask(db));
};

/** A payment to another customer, or to an account at the other bank. */
export async function pay(from: Customer, to: Customer | string, amountPaise = 20_000) {
  const outside = typeof to === 'string';
  const payee = await savePayee(
    from,
    outside ? to : to.account.number,
    outside ? 'HARBOR' : 'DEMO',
  );
  const { body } = await transfer(from, payee, amountPaise).expect(201);
  return body.transactionId as string;
}

export const report = (auth: Auth, paymentId: string, body: Record<string, unknown> = {}) =>
  request(app)
    .post(`${api}/transactions/${paymentId}/report`)
    .set(auth)
    .send({ reason: 'NOT_ME', lockAccounts: false, ...body });

export const read = async (auth: Auth, path: string) =>
  (await request(app).get(`${api}${path}`).set(auth).expect(200)).body;

export const restrict = (auth: Auth, accountId: string, target: string, alertId?: string) =>
  request(app)
    .post(`${api}/accounts/${accountId}/restriction-requests`)
    .set(auth)
    .send({ target, reason, alertId });

export const decide = (auth: Auth, approvalId: string, decision = 'APPROVE', version = 1) =>
  request(app)
    .post(`${api}/approvals/${approvalId}/decision`)
    .set(auth)
    .send({ decision, version, reason: 'Checked with the customer.' });

export const restrictionOf = async (accountId: string) =>
  (
    await db
      .selectFrom('accounts')
      .select('restriction')
      .where('id', '=', accountId)
      .executeTakeFirstOrThrow()
  ).restriction;
