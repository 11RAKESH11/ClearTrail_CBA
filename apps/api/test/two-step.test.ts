import type { Role } from '@cleartrail/core';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { codeFor, stepAt } from '../src/auth/totp';
import { buildApp, createUser, db, PASSWORD, refreshCookieOf, resetDb, signIn } from './helpers';

const app = buildApp();
const OWN = '/api/v1/auth/two-step';

// Only the clock is faked, so that a test does not have to wait 30 seconds for the next code.
beforeEach(async () => {
  await resetDb();
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
});
afterEach(() => vi.useRealTimers());
afterAll(() => db.destroy());

const wait = (seconds: number) => vi.setSystemTime(Date.now() + seconds * 1000);

/** The app on a phone. It knows only the key and the time. */
class Phone {
  private readonly secret: Buffer;

  constructor(key: string) {
    const bits = [...key]
      .map((letter) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(letter))
      .map((value) => value.toString(2).padStart(5, '0'))
      .join('');
    this.secret = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)));
  }

  shows() {
    return codeFor(this.secret, stepAt(new Date()));
  }

  /** Waits until a new code appears. */
  next() {
    wait(30);
    return this.shows();
  }
}

/** A code that is wrong for this phone, now and in the steps around it. */
const wrongCode = (phone: Phone) =>
  String((Number(phone.shows()) + 1) % 1_000_000).padStart(6, '0');

type Auth = Record<string, string>;
const setUp = (auth: Auth, password = PASSWORD) =>
  request(app).post(`${OWN}/setup`).set(auth).send({ password });
const send = (path: string, auth: Auth, code: string) =>
  request(app).post(`${OWN}/${path}`).set(auth).send({ code });
const status = async (auth: Auth) => (await request(app).get(OWN).set(auth).expect(200)).body;
const login = (email: string, password = PASSWORD, target = app) =>
  request(target).post('/api/v1/auth/login').send({ email, password });
const enter = (ticket: string, code: string, target = app) =>
  request(target).post('/api/v1/auth/login/code').send({ ticket, code });
const me = (auth: Auth) => request(app).get('/api/v1/me').set(auth);
const ticketFor = async (email: string) => (await login(email).expect(200)).body.ticket as string;

/** Somebody with two-step sign-in on, still signed in. */
async function withPhone(role: Role = 'CUSTOMER') {
  const user = await createUser(role);
  const session = await signIn(app, user.email);
  const { key } = (await setUp(session.auth).expect(200)).body as { key: string };
  const phone = new Phone(key);
  const { recoveryCodes } = (await send('confirm', session.auth, phone.shows()).expect(200))
    .body as { recoveryCodes: string[] };
  return { user, phone, recoveryCodes, ...session };
}

describe('turning it on', () => {
  it('needs the password and a right code, and shows ten recovery codes once', async () => {
    const user = await createUser('CUSTOMER');
    const { auth } = await signIn(app, user.email);
    const refused = await setUp(auth, 'not the password').expect(400);
    expect(refused.body.error.details).toEqual([
      { field: 'password', message: 'The password is incorrect.' },
    ]);

    const { key, uri } = (await setUp(auth).expect(200)).body as { key: string; uri: string };
    const account = encodeURIComponent(user.email);
    expect(uri).toBe(`otpauth://totp/ClearTrail:${account}?secret=${key}&issuer=ClearTrail`);
    const phone = new Phone(key);
    const wrong = await send('confirm', auth, wrongCode(phone)).expect(403);
    expect(wrong.body.error.code).toBe('WRONG_CODE');
    expect(await status(auth)).toEqual({ since: null, recoveryCodesLeft: 0, compulsory: false });
    // Nothing changes at sign-in before the first right code.
    await login(user.email)
      .expect(200)
      .expect(({ body }) => expect(body).toHaveProperty('user'));

    const { recoveryCodes } = (await send('confirm', auth, phone.shows()).expect(200)).body as {
      recoveryCodes: string[];
    };
    expect(new Set(recoveryCodes).size).toBe(10);
    for (const code of recoveryCodes) expect(code).toMatch(/^([0-9A-HJKMNP-TV-Z]{5}-?){3}$/);
    expect(await status(auth)).toEqual({
      since: expect.any(String),
      recoveryCodesLeft: 10,
      compulsory: false,
    });
    await setUp(auth).expect(409);
    await send('confirm', auth, phone.next()).expect(409);
  });

  it('stores nothing that a thief could use', async () => {
    const { user, phone, recoveryCodes, auth } = await withPhone();
    const { key } = await db
      .selectFrom('two_step_sign_in')
      .select('secret as key')
      .where('user_id', '=', user.id)
      .executeTakeFirstOrThrow();
    const code = phone.next();
    await send('recovery-codes', auth, code).expect(200);
    const stored = JSON.stringify([
      await db.selectFrom('two_step_sign_in').selectAll().execute(),
      await db.selectFrom('audit_log').selectAll().execute(),
    ]);
    expect(new Phone(key).shows()).not.toBe(phone.shows());
    expect(stored).toContain('$argon2id$');
    for (const secret of [
      code,
      ...recoveryCodes,
      ...recoveryCodes.map((c) => c.replace(/-/g, '')),
    ]) {
      expect(stored).not.toContain(`"${secret}"`);
    }
  });

  it('ends every other sign-in but keeps this one', async () => {
    const user = await createUser('CUSTOMER');
    const thief = await signIn(app, user.email);
    const owner = await signIn(app, user.email);
    const { key } = (await setUp(owner.auth).expect(200)).body as { key: string };
    await me(thief.auth).expect(200);
    await send('confirm', owner.auth, new Phone(key).shows()).expect(200);
    await me(thief.auth).expect(401);
    await request(app).post('/api/v1/auth/refresh').set('Cookie', thief.cookie).expect(401);
    await me(owner.auth).expect(200);
  });

  it('starts again with a new key when the set-up was not finished', async () => {
    const user = await createUser('CUSTOMER');
    const { auth } = await signIn(app, user.email);
    await send('confirm', auth, '123456').expect(409);
    const first = new Phone((await setUp(auth).expect(200)).body.key as string);
    const second = new Phone((await setUp(auth).expect(200)).body.key as string);
    await send('confirm', auth, first.shows()).expect(403);
    await send('confirm', auth, second.shows()).expect(200);
  });

  it('stops somebody at an unlocked computer from guessing the password', async () => {
    const { email } = await createUser('CUSTOMER');
    const { auth } = await signIn(app, email);
    for (let i = 0; i < 10; i += 1) await setUp(auth, `guess ${i}`).expect(400);
    await setUp(auth).expect(429);
    wait(15 * 60);
    await setUp((await signIn(app, email)).auth).expect(200);
  });
});

describe('signing in', () => {
  it('asks for the code after the password, and gives nothing away before it', async () => {
    const { user, phone } = await withPhone();
    const wrongPassword = await login(user.email, 'not the password').expect(401);
    expect(wrongPassword.body.error.code).toBe('INVALID_CREDENTIALS');

    const first = await login(user.email).expect(200);
    expect(first.body).toEqual({ codeNeeded: true, ticket: expect.any(String), expiresIn: 300 });
    expect(first.headers['set-cookie']).toBeUndefined();
    const ticket = first.body.ticket as string;
    await me({ Authorization: `Bearer ${ticket}` }).expect(401);

    const code = phone.next();
    const spaced = `${code.slice(0, 3)} ${code.slice(3)}`;
    const second = await enter(ticket, spaced).expect(200);
    expect(second.body).toMatchObject({ user: { id: user.id }, unfinished: null });
    expect(refreshCookieOf(second)).toMatch(/^ct_refresh=/);
    await me({ Authorization: `Bearer ${second.body.accessToken}` }).expect(200);
    const { failed_count } = await db
      .selectFrom('users')
      .select('failed_count')
      .where('id', '=', user.id)
      .executeTakeFirstOrThrow();
    expect(failed_count).toBe(0);
  });

  it('accepts a code only once, even when it is sent twice at the same moment', async () => {
    const { user, phone } = await withPhone();
    // The code that turned it on is still on the screen of the phone.
    const used = await enter(await ticketFor(user.email), phone.shows()).expect(403);
    expect(used.body.error.code).toBe('CODE_USED');

    const tickets = [await ticketFor(user.email), await ticketFor(user.email)];
    const code = phone.next();
    const answers = await Promise.all(tickets.map((ticket) => enter(ticket, code)));
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 403]);
  });

  it('accepts a recovery code once, however it is written', async () => {
    const { user, recoveryCodes, auth } = await withPhone();
    const [first, second] = recoveryCodes as [string, string];
    const typed = first.toLowerCase().replace(/-/g, ' ').replace(/0/g, 'o').replace(/1/g, 'l');
    await enter(await ticketFor(user.email), typed).expect(200);
    const again = await enter(await ticketFor(user.email), first).expect(403);
    expect(again.body.error.message).toContain('recovery code');
    await enter(await ticketFor(user.email), second).expect(200);
    expect((await status(auth)).recoveryCodesLeft).toBe(8);
    await enter(await ticketFor(user.email), '12345').expect(400);
    const { metadata } = await db
      .selectFrom('audit_log')
      .select('metadata')
      .where('action', '=', 'auth.login_succeeded')
      .orderBy('seq', 'desc')
      .executeTakeFirstOrThrow();
    expect(metadata).toEqual({ secondStep: 'RECOVERY_CODE' });
  });

  it('accepts a ticket once, for five minutes, and not after a new password', async () => {
    const { user, phone, auth } = await withPhone();
    const ticket = await ticketFor(user.email);
    await enter(ticket, phone.next()).expect(200);
    const again = await enter(ticket, phone.next()).expect(401);
    expect(again.body.error.code).toBe('SIGN_IN_AGAIN');

    const slow = await ticketFor(user.email);
    wait(4 * 60);
    await enter(slow, wrongCode(phone)).expect(403);
    wait(60);
    await enter(slow, phone.shows()).expect(401);

    const old = await ticketFor(user.email);
    await request(app)
      .post('/api/v1/auth/change-password')
      .set(auth)
      .send({ currentPassword: PASSWORD, newPassword: 'another long passphrase' })
      .expect(204);
    await enter(old, phone.next()).expect(401);
    await enter(auth.Authorization!.slice(7), phone.shows()).expect(401);
    await enter('not a ticket', phone.shows()).expect(401);
  });

  it('refuses a ticket when the user was disabled in the meantime', async () => {
    const { user, phone } = await withPhone('TELLER');
    const ticket = await ticketFor(user.email);
    await db.updateTable('users').set({ status: 'DISABLED' }).where('id', '=', user.id).execute();
    await enter(ticket, phone.next()).expect(401);
  });

  it('locks after five wrong codes, also when the password is typed again in between', async () => {
    const { user, phone } = await withPhone();
    for (let i = 0; i < 5; i += 1) {
      await enter(await ticketFor(user.email), wrongCode(phone)).expect(403);
    }
    const locked = await login(user.email).expect(429);
    expect(Number(locked.headers['retry-after'])).toBeGreaterThan(800);
    wait(15 * 60);
    await enter(await ticketFor(user.email), phone.next()).expect(200);
  });

  it('locks the second step for a ticket from before the lock', async () => {
    const { user, phone } = await withPhone();
    const ticket = await ticketFor(user.email);
    for (let i = 0; i < 5; i += 1) await login(user.email, 'wrong password').expect(401);
    const locked = await enter(ticket, phone.next()).expect(429);
    expect(locked.headers['retry-after']).toBeDefined();
  });

  it('stops codes from the phone after 20 wrong ones, until a recovery code is used', async () => {
    const { user, phone, recoveryCodes } = await withPhone();
    for (let i = 0; i < 20; i += 1) {
      if (i % 5 === 0) wait(16 * 60);
      await enter(await ticketFor(user.email), wrongCode(phone)).expect(403);
    }
    wait(16 * 60);
    const stopped = await enter(await ticketFor(user.email), phone.next()).expect(403);
    expect(stopped.body.error.code).toBe('CODES_STOPPED');
    await enter(await ticketFor(user.email), recoveryCodes[0]!).expect(200);
    await enter(await ticketFor(user.email), phone.next()).expect(200);
  });

  it('still lets the user in with a recovery code when the key of the server has changed', async () => {
    const { user, phone, recoveryCodes } = await withPhone();
    const moved = buildApp({ jwtSecret: 'a new server secret of at least 32 characters' });
    const ticket = async () => (await login(user.email, PASSWORD, moved)).body.ticket as string;
    const stopped = await enter(await ticket(), phone.next(), moved).expect(403);
    expect(stopped.body.error.code).toBe('CODES_STOPPED');
    await enter(await ticket(), recoveryCodes[0]!, moved).expect(200);
  });

  it('tells the owner when somebody typed the password but no right code', async () => {
    const { user, phone } = await withPhone();
    await login(user.email, 'wrong password').expect(401);
    const thief = await ticketFor(user.email);
    await enter(thief, wrongCode(phone)).expect(403);
    await ticketFor(user.email);

    const { unfinished } = (await enter(await ticketFor(user.email), phone.next()).expect(200))
      .body as { unfinished: { count: number; lastAt: string } };
    expect(unfinished).toEqual({ count: 2, lastAt: expect.any(String) });
    const next = await enter(await ticketFor(user.email), phone.next()).expect(200);
    expect(next.body.unfinished).toBeNull();
  });

  it('limits the codes that one address can try', async () => {
    const limited = buildApp({ loginIpLimit: 2 });
    await enter('no ticket', '123456', limited).expect(401);
    await enter('no ticket', '123456', limited).expect(401);
    const refused = await enter('no ticket', '123456', limited).expect(429);
    expect(refused.body.error.code).toBe('RATE_LIMITED');
  });
});

describe('changing it later', () => {
  it('needs a right code to turn it off, and then only the password', async () => {
    const { user, phone, auth } = await withPhone();
    await send('off', auth, wrongCode(phone)).expect(403);
    await send('off', auth, phone.next()).expect(204);
    expect((await status(auth)).since).toBeNull();
    expect((await login(user.email).expect(200)).body).toHaveProperty('accessToken');
    await send('off', auth, phone.next()).expect(409);
    await send('recovery-codes', auth, phone.shows()).expect(409);
  });

  it('counts wrong codes here too, so an unlocked computer is not enough', async () => {
    const { phone, auth } = await withPhone();
    for (let i = 0; i < 5; i += 1) await send('off', auth, wrongCode(phone)).expect(403);
    await send('off', auth, phone.next()).expect(429);
    expect((await status(auth)).since).not.toBeNull();
  });

  it('replaces all recovery codes', async () => {
    const { user, phone, recoveryCodes, auth } = await withPhone();
    const renewed = (await send('recovery-codes', auth, phone.next()).expect(200)).body as {
      recoveryCodes: string[];
    };
    expect(renewed.recoveryCodes).toHaveLength(10);
    await enter(await ticketFor(user.email), recoveryCodes[0]!).expect(403);
    await enter(await ticketFor(user.email), renewed.recoveryCodes[0]!).expect(200);
  });
});

describe('help after a lost phone', () => {
  const reset = (path: string, auth: Auth, body?: object) =>
    request(app).post(`/api/v1${path}/two-step/reset`).set(auth).send(body);
  const checked = { identityChecked: true };

  it('lets a teller turn it off for a customer, who is signed out everywhere', async () => {
    const customer = await withPhone();
    const { id } = await db
      .insertInto('customers')
      .values({
        user_id: customer.user.id,
        phone: '9000000001',
        occupation_code: 'SALARIED',
        declared_monthly_turnover_paise: 100_00,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    const path = `/customers/${id}`;
    for (const role of ['INVESTIGATOR', 'SUPERVISOR', 'ADMIN'] as const) {
      await reset(path, (await signIn(app, (await createUser(role)).email)).auth).expect(403);
    }
    await reset(path, customer.auth).expect(403);

    const teller = await createUser('TELLER');
    const { auth } = await signIn(app, teller.email);
    const seen = async () =>
      (await request(app).get(`/api/v1${path}/two-step`).set(auth).expect(200)).body;
    expect(await seen()).toEqual({ on: true });
    await request(app).get(`/api/v1${path}/two-step`).set(customer.auth).expect(403);
    await reset(path, auth).expect(400);
    await reset(path, auth, { identityChecked: false }).expect(400);
    await reset(path, auth, checked).expect(204);
    expect(await seen()).toEqual({ on: false });
    await reset(path, auth, checked).expect(409);
    await reset(`/customers/${teller.id}`, auth, checked).expect(404);

    await me(customer.auth).expect(401);
    expect((await login(customer.user.email).expect(200)).body).toHaveProperty('accessToken');
    const logged = await db
      .selectFrom('audit_log')
      .select(['actor_id', 'resource_id', 'metadata'])
      .where('action', '=', 'user.two_step_reset')
      .execute();
    expect(logged).toEqual([
      { actor_id: teller.id, resource_id: customer.user.id, metadata: checked },
    ]);
  });

  it('lets an administrator do the same for staff, but not for themself or for a customer', async () => {
    const teller = await withPhone('TELLER');
    const admin = await withPhone('ADMIN');
    const list = await request(app).get('/api/v1/admin/users').set(admin.auth).expect(200);
    expect(list.body).toMatchObject({ total: 2, staffTwoStep: false });
    expect(list.body.items.map((item: { twoStep: boolean }) => item.twoStep)).toEqual([true, true]);

    await reset(`/admin/users/${teller.user.id}`, admin.auth).expect(204);
    await me(teller.auth).expect(401);
    await reset(`/admin/users/${teller.user.id}`, admin.auth).expect(409);
    await reset(`/admin/users/${admin.user.id}`, admin.auth).expect(409);
    const customer = await withPhone();
    await reset(`/admin/users/${customer.user.id}`, admin.auth).expect(404);
    const after = await request(app).get('/api/v1/admin/users').set(admin.auth).expect(200);
    const row = after.body.items.find((item: { id: string }) => item.id === teller.user.id);
    expect(row.twoStep).toBe(false);
  });
});

describe('compulsory for staff', () => {
  const rule = (auth: Auth, staffTwoStep: boolean) =>
    request(app).patch('/api/v1/admin/sign-in-policy').set(auth).send({ staffTwoStep });

  it('holds staff at the set-up until they have it, and leaves customers alone', async () => {
    const teller = await createUser('TELLER', { mustChangePassword: true });
    const { auth } = await signIn(app, teller.email);
    const customer = await signIn(app, (await createUser('CUSTOMER')).email);
    const other = await signIn(app, (await createUser('ADMIN')).email);
    const first = await rule(other.auth, true).expect(409);
    expect(first.body.error.code).toBe('SET_UP_FIRST');
    const admin = await withPhone('ADMIN');
    await rule(auth, true).expect(403);
    await rule(admin.auth, true).expect(200);

    // The new password comes first, then the phone.
    await setUp(auth).expect(403);
    const newPassword = 'a passphrase of my own';
    await request(app)
      .post('/api/v1/auth/change-password')
      .set(auth)
      .send({ currentPassword: PASSWORD, newPassword })
      .expect(204);
    const blocked = await request(app).get('/api/v1/customers?q=as').set(auth).expect(403);
    expect(blocked.body.error.code).toBe('TWO_STEP_REQUIRED');
    expect((await me(auth).expect(200)).body.mustSetUpTwoStep).toBe(true);
    const again = await login(teller.email, newPassword).expect(200);
    expect(again.body.user.mustSetUpTwoStep).toBe(true);

    const { key } = (await setUp(auth, newPassword).expect(200)).body as { key: string };
    const phone = new Phone(key);
    await send('confirm', auth, phone.shows()).expect(200);
    await request(app).get('/api/v1/customers?q=as').set(auth).expect(200);
    expect((await me(auth).expect(200)).body.mustSetUpTwoStep).toBe(false);
    expect((await status(auth)).compulsory).toBe(true);
    const refused = await send('off', auth, phone.next()).expect(409);
    expect(refused.body.error.code).toBe('COMPULSORY');

    expect((await me(customer.auth).expect(200)).body.mustSetUpTwoStep).toBe(false);
    expect((await status(customer.auth)).compulsory).toBe(false);
    await rule(admin.auth, false).expect(200);
    await request(app).get('/api/v1/admin/users').set(other.auth).expect(200);
  });
});
