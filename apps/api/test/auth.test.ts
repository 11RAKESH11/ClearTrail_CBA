import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  auditActions,
  buildApp,
  createUser,
  db,
  ORIGIN,
  PASSWORD,
  refreshCookieOf,
  resetDb,
  signIn,
} from './helpers';

const app = buildApp();

beforeEach(resetDb);
afterAll(() => db.destroy());

const registration = {
  email: 'new.customer@example.test',
  password: 'my new long passphrase',
  fullName: 'New Customer',
  phone: '9876543210',
  occupationCode: 'SALARIED',
  declaredMonthlyTurnoverPaise: 7_500_000,
};

const register = (body: object, target = app) =>
  request(target).post('/api/v1/auth/register').send(body);
const login = (email: string, password: string, target = app) =>
  request(target).post('/api/v1/auth/login').send({ email, password });
const refresh = (cookie: string) => request(app).post('/api/v1/auth/refresh').set('Cookie', cookie);
const me = (auth: Record<string, string>) => request(app).get('/api/v1/me').set(auth);

describe('TC-AUTH-01 registration', () => {
  it('creates a customer user, profile and first savings account', async () => {
    const res = await register(registration);
    expect(res.status).toBe(202);
    const user = await db
      .selectFrom('users')
      .innerJoin('customers', 'customers.user_id', 'users.id')
      .select(['users.role', 'customers.phone', 'customers.declared_monthly_turnover_paise'])
      .executeTakeFirstOrThrow();
    expect(user).toEqual({
      role: 'CUSTOMER',
      phone: '9876543210',
      declared_monthly_turnover_paise: 7_500_000,
    });
    expect(await auditActions()).toEqual(['auth.registered']);
    const { auth } = await signIn(app, registration.email, registration.password);
    const accounts = await request(app).get('/api/v1/accounts').set(auth).expect(200);
    expect(accounts.body.accounts).toEqual([
      expect.objectContaining({ type: 'SAVINGS', balancePaise: 0, restriction: 'NONE' }),
    ]);
  });

  it('gives an identical response for an existing email and changes nothing', async () => {
    const first = await register(registration);
    const second = await register({
      ...registration,
      email: 'NEW.Customer@example.test',
      fullName: 'Someone Else',
    });
    expect(second.status).toBe(first.status);
    expect(second.body).toEqual(first.body);
    const users = await db.selectFrom('users').select('full_name').execute();
    expect(users).toEqual([{ full_name: 'New Customer' }]);
    const accounts = await db
      .selectFrom('accounts')
      .select('id')
      .where('customer_id', 'is not', null)
      .execute();
    expect(accounts).toHaveLength(1);
  });

  it('ignores a supplied role and creates a customer (TC-SEC-02)', async () => {
    expect((await register({ ...registration, role: 'ADMIN' })).status).toBe(202);
    const user = await db.selectFrom('users').select('role').executeTakeFirstOrThrow();
    expect(user.role).toBe('CUSTOMER');
  });

  it('rejects other unknown fields', async () => {
    expect((await register({ ...registration, riskLevel: 'LOW' })).status).toBe(400);
  });

  it('rejects a 14-character password with a field message', async () => {
    const res = await register({ ...registration, password: 'fourteen chars' });
    expect(res.status).toBe(400);
    expect(res.body.error.details).toEqual([
      { field: 'password', message: expect.stringMatching(/at least 15/) },
    ]);
  });

  it('validates phone, occupation and turnover', async () => {
    const res = await register({
      ...registration,
      phone: '12345',
      occupationCode: 'PIRATE',
      declaredMonthlyTurnoverPaise: -1,
    });
    expect(res.status).toBe(400);
    const fields = (res.body.error.details as { field: string }[]).map((d) => d.field).sort();
    expect(fields).toEqual(['declaredMonthlyTurnoverPaise', 'occupationCode', 'phone']);
  });

  it('throttles registrations per IP address', async () => {
    const limited = buildApp({ registerIpLimit: 2 });
    await register({ ...registration, email: 'c1@example.test' }, limited);
    await register({ ...registration, email: 'c2@example.test' }, limited);
    const res = await register(registration, limited);
    expect(res.status).toBe(429);
    expect(res.headers['retry-after']).toBeDefined();
  });
});

describe('TC-AUTH-02 sign-in', () => {
  it('returns an access token, user and secure refresh cookie', async () => {
    const user = await createUser('INVESTIGATOR');
    const res = await login(user.email.toUpperCase(), PASSWORD);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      expiresIn: 900,
      user: { id: user.id, role: 'INVESTIGATOR', mustChangePassword: false },
    });
    expect(JSON.stringify(res.body)).not.toMatch(/argon2/);
    const cookie = (res.headers['set-cookie'] as unknown as string[])[0]!;
    expect(cookie).toMatch(/^ct_refresh=/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/Secure/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(cookie).toMatch(/Path=\/api\/v1\/auth/);
  });

  it('gives the same error for a wrong password and an unknown email', async () => {
    const user = await createUser('CUSTOMER');
    const wrong = await login(user.email, 'not the password at all');
    const unknown = await login('nobody@example.test', PASSWORD);
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.error.code).toBe(unknown.body.error.code);
    expect(wrong.body.error.message).toBe(unknown.body.error.message);
  });

  it('refuses a disabled user with the generic error', async () => {
    const user = await createUser('TELLER');
    await db.updateTable('users').set({ status: 'DISABLED' }).where('id', '=', user.id).execute();
    const res = await login(user.email, PASSWORD);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });
});

describe('TC-AUTH-03 lockout', () => {
  it('refuses the sixth attempt after five failures, even with the right password', async () => {
    const user = await createUser('CUSTOMER');
    for (let i = 0; i < 5; i++) {
      expect((await login(user.email, `wrong password number ${i}`)).status).toBe(401);
    }
    const res = await login(user.email, PASSWORD);
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('ACCOUNT_LOCKED');
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(800);
    expect(await auditActions()).toContain('auth.locked_out');
  });

  it('returns the same throttle response for an unknown identifier', async () => {
    const user = await createUser('CUSTOMER');
    const unknown = 'unknown-throttled@example.test';
    for (let i = 0; i < 5; i++) {
      const [registered, missing] = await Promise.all([
        login(user.email, 'wrong passphrase'),
        login(i % 2 ? unknown.toUpperCase() : unknown, 'wrong passphrase'),
      ]);
      expect(registered.status).toBe(401);
      expect(missing.status).toBe(401);
    }
    const [registered, missing] = await Promise.all([
      login(user.email, PASSWORD),
      login(unknown, PASSWORD),
    ]);
    expect(missing.status).toBe(429);
    expect(missing.body.error).toMatchObject({
      code: registered.body.error.code,
      message: registered.body.error.message,
    });
    expect(Number(missing.headers['retry-after'])).toBeGreaterThan(800);
  });

  it('lets the user in once the lock has expired, and resets the count', async () => {
    const user = await createUser('CUSTOMER');
    await db
      .updateTable('users')
      .set({ locked_until: new Date(Date.now() - 1000), failed_count: 3 })
      .where('id', '=', user.id)
      .execute();
    await signIn(app, user.email);
    const row = await db
      .selectFrom('users')
      .select(['failed_count', 'locked_until'])
      .where('id', '=', user.id)
      .executeTakeFirstOrThrow();
    expect(row).toEqual({ failed_count: 0, locked_until: null });
  });

  it('starts a new count when earlier failures are older than 15 minutes', async () => {
    const user = await createUser('CUSTOMER');
    await db
      .updateTable('users')
      .set({ failed_count: 4, failed_window_started_at: new Date(Date.now() - 16 * 60 * 1000) })
      .where('id', '=', user.id)
      .execute();
    await login(user.email, 'wrong one here!!');
    expect((await login(user.email, PASSWORD)).status).toBe(200);
  });

  it('throttles sign-in attempts per IP address', async () => {
    const limited = buildApp({ loginIpLimit: 3 });
    for (let i = 0; i < 3; i++) await login(`x${i}@example.test`, 'whatever', limited);
    const res = await login('y@example.test', 'whatever', limited);
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
  });
});

describe('TC-AUTH-04 sessions', () => {
  it('rotates the refresh token and returns a working access token', async () => {
    const user = await createUser('CUSTOMER');
    const session = await signIn(app, user.email);
    const res = await refresh(session.cookie).set('Origin', ORIGIN);
    expect(res.status).toBe(200);
    expect(refreshCookieOf(res)).not.toBe(session.cookie);
    const profile = await me({ Authorization: `Bearer ${res.body.accessToken}` });
    expect(profile.status).toBe(200);
    expect(profile.body).toMatchObject({ id: user.id, role: 'CUSTOMER' });
  });

  it('revokes the whole sign-in when an old refresh token is reused', async () => {
    const user = await createUser('CUSTOMER');
    const session = await signIn(app, user.email);
    const newCookie = refreshCookieOf(await refresh(session.cookie));
    expect((await refresh(session.cookie)).status).toBe(401);
    expect((await refresh(newCookie)).status).toBe(401);
    expect((await me(session.auth)).status).toBe(401);
    expect(await auditActions()).toContain('auth.refresh_reuse_detected');
  });

  it('ends the session on logout, refusing both refresh and the access token', async () => {
    const user = await createUser('CUSTOMER');
    const session = await signIn(app, user.email);
    const out = await request(app).post('/api/v1/auth/logout').set('Cookie', session.cookie);
    expect(out.status).toBe(204);
    expect((out.headers['set-cookie'] as unknown as string[])[0]).toMatch(/^ct_refresh=;/);
    expect((await refresh(session.cookie)).status).toBe(401);
    expect((await me(session.auth)).status).toBe(401);
    expect(await auditActions()).toContain('auth.logout');
  });

  it('ends the family even when logout and refresh arrive together', async () => {
    const user = await createUser('CUSTOMER');
    const session = await signIn(app, user.email);
    const [rotated, logout] = await Promise.all([
      refresh(session.cookie),
      request(app).post('/api/v1/auth/logout').set('Cookie', session.cookie),
    ]);
    expect(logout.status).toBe(204);
    expect([200, 401]).toContain(rotated.status);
    if (rotated.status === 200) {
      expect((await refresh(refreshCookieOf(rotated))).status).toBe(401);
    }
    expect((await me(session.auth)).status).toBe(401);
  });

  it('refuses refresh after the 8-hour absolute limit', async () => {
    const user = await createUser('CUSTOMER');
    const session = await signIn(app, user.email);
    await db
      .updateTable('sessions')
      .set({ expires_at: new Date(Date.now() - 1000) })
      .execute();
    expect((await refresh(session.cookie)).status).toBe(401);
  });

  it('keeps the original absolute expiry on rotation', async () => {
    const user = await createUser('CUSTOMER');
    const session = await signIn(app, user.email);
    await refresh(session.cookie);
    const rows = await db.selectFrom('sessions').select('expires_at').execute();
    expect(rows).toHaveLength(2);
    expect(rows[0]!.expires_at.getTime()).toBe(rows[1]!.expires_at.getTime());
  });

  it('refuses refresh from another origin (TC-SEC-06)', async () => {
    const user = await createUser('CUSTOMER');
    const session = await signIn(app, user.email);
    const res = await refresh(session.cookie).set('Origin', 'https://evil.example');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN_ORIGIN');
  });

  it('rejects missing, malformed, tampered and foreign-key access tokens', async () => {
    const user = await createUser('CUSTOMER');
    const session = await signIn(app, user.email);
    expect((await request(app).get('/api/v1/me')).status).toBe(401);
    expect((await me({ Authorization: 'Bearer nope' })).status).toBe(401);
    const [h, p, s] = session.accessToken.split('.');
    const tampered = `${h}.${p}.${s!.slice(0, -2)}xx`;
    expect((await me({ Authorization: `Bearer ${tampered}` })).status).toBe(401);
    const otherKey = buildApp({ jwtSecret: 'a-completely-different-secret-of-32+chars' });
    expect((await request(otherKey).get('/api/v1/me').set(session.auth)).status).toBe(401);
  });

  it('reads the role from the database, not the token', async () => {
    const user = await createUser('ADMIN');
    const session = await signIn(app, user.email);
    await db.updateTable('users').set({ role: 'TELLER' }).where('id', '=', user.id).execute();
    expect((await request(app).get('/api/v1/admin/users').set(session.auth)).status).toBe(403);
  });
});

describe('password change', () => {
  const change = (auth: Record<string, string>, body: object) =>
    request(app).post('/api/v1/auth/change-password').set(auth).send(body);

  it('blocks other routes until a required change is made', async () => {
    const user = await createUser('ADMIN', { mustChangePassword: true });
    const session = await signIn(app, user.email);
    const blocked = await request(app).get('/api/v1/admin/users').set(session.auth);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
    expect((await me(session.auth)).body.mustChangePassword).toBe(true);

    const res = await change(session.auth, {
      currentPassword: PASSWORD,
      newPassword: 'a brand new passphrase',
    });
    expect(res.status).toBe(204);
    expect((await request(app).get('/api/v1/admin/users').set(session.auth)).status).toBe(200);
    expect(await auditActions()).toContain('auth.password_changed');
  });

  it('ends other sign-ins but keeps the current one', async () => {
    const user = await createUser('CUSTOMER');
    const current = await signIn(app, user.email);
    const other = await signIn(app, user.email);
    const res = await change(current.auth, {
      currentPassword: PASSWORD,
      newPassword: 'a brand new passphrase',
    });
    expect(res.status).toBe(204);
    expect((await me(current.auth)).status).toBe(200);
    expect((await me(other.auth)).status).toBe(401);
    await signIn(app, user.email, 'a brand new passphrase');
  });

  it('rejects a wrong current password, a short new one and an unchanged one', async () => {
    const user = await createUser('CUSTOMER');
    const { auth } = await signIn(app, user.email);
    const cases = [
      {
        currentPassword: 'not my password!!',
        newPassword: 'a brand new pass',
        field: 'currentPassword',
      },
      { currentPassword: PASSWORD, newPassword: 'too short', field: 'newPassword' },
      { currentPassword: PASSWORD, newPassword: PASSWORD, field: 'newPassword' },
    ];
    for (const { field, ...body } of cases) {
      const res = await change(auth, body);
      expect(res.status).toBe(400);
      expect(res.body.error.details[0].field).toBe(field);
    }
  });
});
