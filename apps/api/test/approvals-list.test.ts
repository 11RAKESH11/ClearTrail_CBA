import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, createUser, db, resetDb, signIn } from './helpers';

const app = buildApp();

beforeEach(resetDb);
afterAll(() => db.destroy());

describe('approval list filters', () => {
  it.each([
    'status=PENDING',
    'status=APPROVED',
    'kind=CASE_CLOSURE',
    'kind=ACCOUNT_RESTRICTION&status=PENDING',
  ])('lists approvals filtered by %s', async (filter) => {
    const supervisor = await createUser('SUPERVISOR');
    const { auth } = await signIn(app, supervisor.email);
    const res = await request(app).get(`/api/v1/approvals?${filter}`).set(auth).expect(200);
    expect(res.body).toEqual({ items: [], total: 0 });
  });
});
