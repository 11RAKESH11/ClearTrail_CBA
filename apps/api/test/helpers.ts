import type { Role } from '@cleartrail/core';
import { sql } from 'kysely';
import request from 'supertest';
import { createApp, type AppSettings } from '../src/app';
import { hashPassword } from '../src/auth/passwords';
import { loadConfig } from '../src/config';
import { createDb } from '../src/db/database';
import { createLogger } from '../src/logger';
import { seedDefaultRules } from '../src/monitoring/rules';

export const config = loadConfig();
export const db = createDb(config.DATABASE_URL);
export const logger = createLogger('silent', false);
export const ORIGIN = 'http://localhost:5290';
export const PASSWORD = 'a long test passphrase';

export function testSettings(overrides: Partial<AppSettings> = {}): AppSettings {
  return {
    jwtSecret: config.JWT_SECRET,
    appOrigin: ORIGIN,
    cookieSecure: true,
    loginIpLimit: 1000,
    registerIpLimit: 1000,
    ...overrides,
  };
}

export function buildApp(overrides: Partial<AppSettings> = {}) {
  return createApp({ db, logger, settings: testSettings(overrides) });
}

export async function resetDb() {
  await db.transaction().execute(async (trx) => {
    await sql`truncate audit_log, sessions, customers, users, aml_rules restart identity cascade`.execute(
      trx,
    );
    await trx
      .insertInto('accounts')
      .values([
        { customer_id: null, number: 'INTERNAL_CASH', type: 'INTERNAL' },
        { customer_id: null, number: 'INTERNAL_EXTERNAL', type: 'INTERNAL' },
      ])
      .execute();
    await trx.updateTable('sign_in_policy').set({ staff_two_step: false }).execute();
  });
  await seedDefaultRules(db);
}

let passwordHash: Promise<string> | undefined;

export async function createUser(
  role: Role,
  options: { email?: string; mustChangePassword?: boolean } = {},
) {
  passwordHash ??= hashPassword(PASSWORD);
  const email =
    options.email ?? `${role.toLowerCase()}-${Math.random().toString(36).slice(2)}@demobank.test`;
  return db
    .insertInto('users')
    .values({
      email,
      full_name: `Test ${role.toLowerCase()}`,
      role,
      password_hash: await passwordHash,
      must_change_password: options.mustChangePassword ?? false,
    })
    .returning(['id', 'email', 'role', 'version'])
    .executeTakeFirstOrThrow();
}

/** Extracts the refresh cookie as a "name=value" string to send back. */
export function refreshCookieOf(res: request.Response): string {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  const cookie = raw?.find((c) => c.startsWith('ct_refresh='));
  if (!cookie) throw new Error('No refresh cookie set');
  return cookie.split(';')[0]!;
}

export async function signIn(app: ReturnType<typeof buildApp>, email: string, password = PASSWORD) {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password });
  if (res.status !== 200) {
    throw new Error(`Sign-in failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  const accessToken = res.body.accessToken as string;
  return {
    accessToken,
    cookie: refreshCookieOf(res),
    auth: { Authorization: `Bearer ${accessToken}` },
  };
}

export async function auditActions(): Promise<string[]> {
  const rows = await db.selectFrom('audit_log').select('action').orderBy('seq').execute();
  return rows.map((r) => r.action);
}
