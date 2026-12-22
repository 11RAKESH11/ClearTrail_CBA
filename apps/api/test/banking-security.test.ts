import { randomUUID } from 'node:crypto';
import { ROLES, type Role } from '@cleartrail/core';
import pino from 'pino';
import request from 'supertest';
import { afterAll, beforeEach, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { buildApp, createUser, db, PASSWORD, resetDb, signIn, testSettings } from './helpers';

const app = buildApp();
const api = '/api/v1';

beforeEach(resetDb);
afterAll(() => db.destroy());

async function customerFor(userId: string, number = '810000006721') {
  const { id } = await db
    .insertInto('customers')
    .values({
      user_id: userId,
      phone: '9000000000',
      occupation_code: 'SALARIED',
      declared_monthly_turnover_paise: 0,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  const account = await db
    .insertInto('accounts')
    .values({ customer_id: id, type: 'SAVINGS', number })
    .returning('id')
    .executeTakeFirstOrThrow();
  return { id, accountId: account.id, number };
}

it('enforces the banking permission matrix and keeps investigation fields out of operational views', async () => {
  const users = await Promise.all(ROLES.map((role) => createUser(role)));
  const customer = await customerFor(users.find(({ role }) => role === 'CUSTOMER')!.id);
  const other = await customerFor((await createUser('CUSTOMER')).id, '810000006722');
  const sessions = new Map(
    await Promise.all(
      users.map(async (user) => [user.role, await signIn(app, user.email)] as const),
    ),
  );
  const posting = await request(app)
    .post(`${api}/cash-transactions`)
    .set(sessions.get('TELLER')!.auth)
    .set('Idempotency-Key', randomUUID())
    .send({
      accountId: customer.accountId,
      kind: 'DEPOSIT',
      amountPaise: 2500,
      reference: 'MATRIX-TEST',
    })
    .expect(201);
  const detailed = ['CUSTOMER', 'TELLER', 'INVESTIGATOR', 'SUPERVISOR'] as const;
  const own = ['CUSTOMER'] as const;
  const investigation = ['INVESTIGATOR', 'SUPERVISOR'] as const;
  const controls: {
    method: 'get' | 'post';
    path: string;
    roles: readonly Role[];
    allowed: 200 | 400;
  }[] = [
    { method: 'get', path: '/accounts', roles: own, allowed: 200 },
    { method: 'get', path: `/accounts/${customer.accountId}`, roles: detailed, allowed: 200 },
    { method: 'get', path: `/customers/${customer.id}`, roles: detailed, allowed: 200 },
    { method: 'get', path: '/beneficiaries', roles: own, allowed: 200 },
    { method: 'get', path: '/customers', roles: ['TELLER', ...investigation], allowed: 200 },
    { method: 'get', path: '/transactions', roles: investigation, allowed: 200 },
    {
      method: 'get',
      path: `/transactions/${posting.body.transactionId}`,
      roles: detailed,
      allowed: 200,
    },
    {
      method: 'get',
      path: `/accounts/${customer.accountId}/transactions`,
      roles: [...own, ...investigation],
      allowed: 200,
    },
    {
      method: 'get',
      path: `/accounts/${customer.accountId}/statement?from=2026-12-01&to=2026-12-03`,
      roles: [...own, ...investigation],
      allowed: 200,
    },
    { method: 'post', path: '/accounts', roles: ['CUSTOMER', 'TELLER'], allowed: 400 },
    { method: 'post', path: '/transfers', roles: own, allowed: 400 },
    { method: 'post', path: '/cash-transactions', roles: ['TELLER'], allowed: 400 },
  ];
  const http = request(app);
  for (const role of ROLES) {
    for (const { method, path, roles, allowed } of controls) {
      const response = await http[method](api + path)
        .set(sessions.get(role)!.auth)
        .expect(roles.includes(role) ? allowed : 403);
      if (response.status === 200 && (role === 'CUSTOMER' || role === 'TELLER')) {
        expect(JSON.stringify(response.body)).not.toMatch(
          /"(risk|riskRating|evaluation|alert|case)[a-z]*":/i,
        );
      }
    }
  }
  const owner = sessions.get('CUSTOMER')!.auth;
  await request(app).get(`${api}/accounts/${other.accountId}`).set(owner).expect(404);
  await request(app).get(`${api}/customers/${other.id}`).set(owner).expect(404);
  await request(app).get(`${api}/accounts/${other.accountId}/transactions`).set(owner).expect(404);
  const list = await request(app).get(`${api}/accounts`).set(owner).expect(200);
  expect(list.body.accounts[0].number).toBe('•••• 6721');
});

it('keeps credentials, account numbers, request payloads, and query values out of HTTP logs', async () => {
  const entries: string[] = [];
  const logger = pino({ level: 'info' }, { write: (entry) => entries.push(entry) });
  const loggedApp = createApp({ db, logger, settings: testSettings() });
  const owner = await createUser('CUSTOMER', { email: 'private-owner@example.test' });
  const customer = await customerFor(owner.id);
  const teller = await createUser('TELLER', { email: 'private-teller@example.test' });
  const signedInTeller = await signIn(loggedApp, teller.email);
  const reference = 'PRIVATE-COUNTER-REFERENCE';

  await request(loggedApp)
    .get(`${api}/customers`)
    .set(signedInTeller.auth)
    .query({ q: customer.number })
    .expect(200);
  await request(loggedApp)
    .get(`${api}/unknown/${customer.number}`)
    .set('x-request-id', customer.number)
    .expect(404);
  await request(loggedApp)
    .post(`${api}/cash-transactions`)
    .set(signedInTeller.auth)
    .set('Idempotency-Key', randomUUID())
    .send({ accountId: customer.accountId, kind: 'DEPOSIT', amountPaise: 500, reference })
    .expect(201);
  await request(loggedApp)
    .post(`${api}/auth/logout`)
    .set('Cookie', signedInTeller.cookie)
    .expect(204);

  const output = entries.join('');
  expect(output).toContain('/api/v1/customers');
  const audit = JSON.stringify(await db.selectFrom('audit_log').select('metadata').execute());
  for (const secret of [
    PASSWORD,
    teller.email,
    owner.email,
    customer.number,
    reference,
    signedInTeller.accessToken,
    signedInTeller.cookie,
  ]) {
    expect(output).not.toContain(secret);
    expect(audit).not.toContain(secret);
  }
});
