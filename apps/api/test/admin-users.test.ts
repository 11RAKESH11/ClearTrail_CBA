import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { auditActions, buildApp, createUser, db, resetDb, signIn } from './helpers';

const app = buildApp();

beforeEach(resetDb);
afterAll(() => db.destroy());

async function adminSession() {
  const admin = await createUser('ADMIN', { email: 'admin@demobank.test' });
  return { admin, ...(await signIn(app, admin.email)) };
}

const patch = (auth: Record<string, string>, id: string, body: object) =>
  request(app).patch(`/api/v1/admin/users/${id}`).set(auth).send(body);
const create = (auth: Record<string, string>, body: object) =>
  request(app).post('/api/v1/admin/users').set(auth).send(body);

describe('TC-ADM-01 staff user management', () => {
  it('creates a staff user with a one-time password that must be changed', async () => {
    const { auth } = await adminSession();
    const res = await create(auth, {
      email: 'meera@demobank.test',
      fullName: 'Meera Iyer',
      role: 'INVESTIGATOR',
    });
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({
      role: 'INVESTIGATOR',
      status: 'ACTIVE',
      mustChangePassword: true,
    });
    expect(res.body.initialPassword).toHaveLength(20);

    const session = await signIn(app, 'meera@demobank.test', res.body.initialPassword);
    const blocked = await request(app).get('/api/v1/admin/users').set(session.auth);
    expect(blocked.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
    expect(await auditActions()).toContain('user.created');
  });

  it('refuses to create a customer or a duplicate email', async () => {
    const { auth } = await adminSession();
    const customer = await create(auth, {
      email: 'c@demobank.test',
      fullName: 'A Customer',
      role: 'CUSTOMER',
    });
    expect(customer.status).toBe(400);
    const duplicate = await create(auth, {
      email: 'ADMIN@demobank.test',
      fullName: 'Another',
      role: 'TELLER',
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('DUPLICATE');
  });

  it('lists staff only, with filters and paging', async () => {
    const { auth } = await adminSession();
    await createUser('CUSTOMER');
    await createUser('TELLER', { email: 'ravi@demobank.test' });
    await createUser('INVESTIGATOR');
    const list = (query: string) => request(app).get(`/api/v1/admin/users${query}`).set(auth);

    const all = await list('');
    expect(all.body.total).toBe(3);
    expect(all.body.items.map((u: { role: string }) => u.role)).not.toContain('CUSTOMER');
    expect((await list('?role=TELLER')).body.items).toHaveLength(1);
    expect((await list('?q=ravi')).body.items[0].email).toBe('ravi@demobank.test');
    expect((await list('?pageSize=2&page=2')).body.items).toHaveLength(1);
    expect((await list('?pageSize=500')).status).toBe(400);
  });

  it('disabling revokes the user immediately', async () => {
    const { auth } = await adminSession();
    const teller = await createUser('TELLER');
    const tellerSession = await signIn(app, teller.email);
    const res = await patch(auth, teller.id, { status: 'DISABLED', version: teller.version });
    expect(res.status).toBe(200);
    expect(res.body.user.status).toBe('DISABLED');
    expect((await request(app).get('/api/v1/me').set(tellerSession.auth)).status).toBe(401);
    const refresh = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', tellerSession.cookie);
    expect(refresh.status).toBe(401);
    expect(await auditActions()).toContain('user.disabled');
  });

  it('refuses to disable yourself or the last active supervisor', async () => {
    const { auth, admin } = await adminSession();
    const self = await patch(auth, admin.id, { status: 'DISABLED', version: admin.version });
    expect(self.body.error.code).toBe('SELF_CHANGE');

    const supervisor = await createUser('SUPERVISOR');
    const body = { status: 'DISABLED', version: supervisor.version };
    const last = await patch(auth, supervisor.id, body);
    expect(last.status).toBe(409);
    expect(last.body.error.code).toBe('LAST_ACTIVE_ROLE');

    await createUser('SUPERVISOR');
    expect((await patch(auth, supervisor.id, body)).status).toBe(200);
  });

  it('allows only one of two concurrent disables of the last two supervisors', async () => {
    const { auth } = await adminSession();
    const a = await createUser('SUPERVISOR');
    const b = await createUser('SUPERVISOR');
    const results = await Promise.all(
      [a, b].map((s) => patch(auth, s.id, { status: 'DISABLED', version: s.version })),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('rejects a stale version and re-enables with lock counters reset', async () => {
    const { auth } = await adminSession();
    const teller = await createUser('TELLER');
    await patch(auth, teller.id, { status: 'DISABLED', version: teller.version }).expect(200);
    const stale = await patch(auth, teller.id, { status: 'ACTIVE', version: teller.version });
    expect(stale.body.error.code).toBe('STALE_VERSION');
    const enabled = await patch(auth, teller.id, { status: 'ACTIVE', version: teller.version + 1 });
    expect(enabled.status).toBe(200);
    await signIn(app, teller.email);
  });

  it('treats customers and malformed ids as not found', async () => {
    const { auth } = await adminSession();
    const customer = await createUser('CUSTOMER');
    const body = { status: 'DISABLED', version: 1 };
    expect((await patch(auth, customer.id, body)).status).toBe(404);
    expect((await patch(auth, 'not-a-uuid', body)).status).toBe(404);
  });
});

describe('TC-SEC-01 permission check on staff management', () => {
  it.each(['CUSTOMER', 'TELLER', 'INVESTIGATOR', 'SUPERVISOR'] as const)(
    'refuses %s with 403',
    async (role) => {
      const user = await createUser(role);
      const { auth } = await signIn(app, user.email);
      expect((await request(app).get('/api/v1/admin/users').set(auth)).status).toBe(403);
      const res = await create(auth, { email: 'x@demobank.test', fullName: 'Xx', role: 'ADMIN' });
      expect(res.status).toBe(403);
    },
  );

  it('refuses anonymous requests with 401', async () => {
    expect((await request(app).get('/api/v1/admin/users')).status).toBe(401);
  });
});
