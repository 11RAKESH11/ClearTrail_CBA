import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, createUser, db, resetDb, signIn } from './helpers';

const app = buildApp();
const path = '/api/v1/customers';

beforeEach(resetDb);
afterAll(() => db.destroy());

async function addCustomer(fullName: string) {
  const user = await createUser('CUSTOMER');
  await db.updateTable('users').set({ full_name: fullName }).where('id', '=', user.id).execute();
  const customer = await db
    .insertInto('customers')
    .values({
      user_id: user.id,
      phone: '9000000001',
      occupation_code: 'SALARIED',
      declared_monthly_turnover_paise: 100_00,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  const account = await db
    .insertInto('accounts')
    .values({ customer_id: customer.id, type: 'SAVINGS' })
    .returning('number')
    .executeTakeFirstOrThrow();
  return { customer, user, account };
}

describe('customer profiles and search', () => {
  it('recalculates risk after an owner updates the declaration without exposing the rating', async () => {
    const { customer, user } = await addCustomer('Asha Rao');
    const { auth: owner } = await signIn(app, user.email);
    const { auth: staff } = await signIn(app, (await createUser('INVESTIGATOR')).email);
    const peer = await addCustomer('Other Customer');
    const profile = `${path}/${customer.id}`;
    const body = {
      phone: '9000000012',
      occupationCode: 'BUSINESS_OWNER',
      declaredMonthlyTurnoverPaise: 100_000_001,
    };
    expect((await request(app).get(`${profile}/risk`).set(staff).expect(200)).body.rating).toBe(
      'LOW',
    );
    await request(app).patch(profile).set(staff).send(body).expect(403);
    await request(app).patch(`${path}/${peer.customer.id}`).set(owner).send(body).expect(404);
    await request(app)
      .patch(profile)
      .set(owner)
      .send({ ...body, risk: 'LOW' })
      .expect(400);
    await request(app).patch(profile).set(owner).send(body).expect(204);
    const own = await request(app).get(profile).set(owner).expect(200);
    expect(own.body).toMatchObject(body);
    expect(own.body).not.toHaveProperty('risk');
    const updated = await request(app).get(`${profile}/risk`).set(staff).expect(200);
    expect(updated.body).toMatchObject({
      rating: 'HIGH',
      history: [
        expect.objectContaining({ rating: 'HIGH' }),
        expect.objectContaining({ rating: 'LOW' }),
      ],
    });
    const logged = await db
      .selectFrom('audit_log')
      .select('metadata')
      .where('action', '=', 'customer.declaration_updated')
      .executeTakeFirstOrThrow();
    expect(logged.metadata).toEqual({});
  });

  it('scopes profiles to the owner and returns only the teller’s operational view', async () => {
    const { customer, user, account } = await addCustomer('Asha Rao');
    const other = await addCustomer('Amir Shah');
    const { auth: own } = await signIn(app, user.email);
    const { auth: teller } = await signIn(app, (await createUser('TELLER')).email);
    const { auth: admin } = await signIn(app, (await createUser('ADMIN')).email);
    const profilePath = `${path}/${customer.id}`;

    await request(app).get(`${path}/${other.customer.id}`).set(own).expect(404);
    await request(app).get(path).set(own).query({ q: 'Asha' }).expect(403);
    await request(app).get(profilePath).set(admin).expect(403);
    const profile = await request(app).get(profilePath).set(own).expect(200);
    expect(profile.body).toEqual(
      expect.objectContaining({
        fullName: 'Asha Rao',
        kycStatus: 'DECLARED',
        occupationCode: 'SALARIED',
        accounts: [expect.objectContaining({ number: account.number })],
      }),
    );
    expect(profile.body).not.toHaveProperty('risk');

    const operational = await request(app).get(profilePath).set(teller).expect(200);
    expect(operational.body).toEqual({
      id: customer.id,
      fullName: 'Asha Rao',
      accounts: [expect.objectContaining({ number: `•••• ${account.number.slice(-4)}` })],
    });
    await request(app).get(path).set(teller).query({ risk: 'HIGH' }).expect(403);
  });

  it('paginates case-insensitive matches, masks numbers, and audits investigator reads', async () => {
    const { customer, account } = await addCustomer('Asha Rao');
    await addCustomer('Geeta Rao');
    const { auth } = await signIn(app, (await createUser('INVESTIGATOR')).email);

    const list = await request(app)
      .get(path)
      .set(auth)
      .query({ q: 'rAo', page: 1, pageSize: 1 })
      .expect(200);
    const summary = {
      id: customer.id,
      fullName: 'Asha Rao',
      risk: null,
      accountNumbers: [`•••• ${account.number.slice(-4)}`],
    };
    expect(list.body).toEqual({ items: [summary], total: 2 });
    const exact = await request(app).get(path).set(auth).query({ q: account.number }).expect(200);
    expect(exact.body).toEqual({ items: [summary], total: 1 });
    const literal = await request(app).get(path).set(auth).query({ q: '%%' }).expect(200);
    expect(literal.body).toEqual({ items: [], total: 0 });
    await request(app).get(`${path}/${customer.id}`).set(auth).expect(200);

    const events = await db
      .selectFrom('audit_log')
      .select(['action', 'resource_id', 'metadata'])
      .where('action', 'like', 'customer.%')
      .orderBy('seq')
      .execute();
    expect(events).toEqual([
      { action: 'customer.searched', resource_id: null, metadata: {} },
      { action: 'customer.searched', resource_id: null, metadata: {} },
      { action: 'customer.searched', resource_id: null, metadata: {} },
      { action: 'customer.viewed', resource_id: customer.id, metadata: {} },
    ]);
  });
});
