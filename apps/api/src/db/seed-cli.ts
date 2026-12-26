import type { OccupationCode, Role } from '@cleartrail/core';
import { hashPassword } from '../auth/passwords';
import { loadConfig } from '../config';
import { createLogger } from '../logger';
import { customerRisk } from '../monitoring/risk';
import { createDb } from './database';

/**
 * Creates one demonstration user per role, named after the PRD personas.
 * All share DEMO_PASSWORD from .env. Existing users are left unchanged.
 */
const config = loadConfig();
const logger = createLogger(config.LOG_LEVEL, config.NODE_ENV === 'development');

if (config.NODE_ENV === 'production') {
  throw new Error('Demonstration users must not be seeded in production');
}
if (!config.DEMO_PASSWORD) {
  throw new Error('Set DEMO_PASSWORD in .env before seeding');
}

const people: { email: string; fullName: string; role: Role; customer?: OccupationCode }[] = [
  { email: config.DEMO_ADMIN_EMAIL, fullName: 'Farah Khan', role: 'ADMIN' },
  { email: config.DEMO_SUPERVISOR_EMAIL, fullName: 'Joseph Mathew', role: 'SUPERVISOR' },
  { email: config.DEMO_INVESTIGATOR_EMAIL, fullName: 'Meera Iyer', role: 'INVESTIGATOR' },
  { email: config.DEMO_TELLER_EMAIL, fullName: 'Ravi Kumar', role: 'TELLER' },
  {
    email: config.DEMO_CUSTOMER_EMAIL,
    fullName: 'Asha Rao',
    role: 'CUSTOMER',
    customer: 'SALARIED',
  },
];

const db = createDb(config.DATABASE_URL);
try {
  const passwordHash = await hashPassword(config.DEMO_PASSWORD);
  let created = 0;
  for (const p of people) {
    await db.transaction().execute(async (trx) => {
      const user = await trx
        .insertInto('users')
        .values({
          email: p.email,
          full_name: p.fullName,
          role: p.role,
          password_hash: passwordHash,
        })
        .onConflict((oc) => oc.column('email').doNothing())
        .returning('id')
        .executeTakeFirst();
      if (!user) return;
      created += 1;
      if (p.customer) {
        const customer = await trx
          .insertInto('customers')
          .values({
            user_id: user.id,
            phone: '9000000001',
            occupation_code: p.customer,
            declared_monthly_turnover_paise: 8_500_000,
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        await trx
          .insertInto('accounts')
          .values({ customer_id: customer.id, type: 'SAVINGS' })
          .execute();
        await customerRisk(trx, customer.id, new Date());
      }
    });
  }
  logger.info({ created, total: people.length }, 'Demonstration users seeded');
} finally {
  await db.destroy();
}
