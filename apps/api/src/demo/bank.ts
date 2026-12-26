import { createHash, randomUUID } from 'node:crypto';
import type { TransferPurpose } from '@cleartrail/core';
import { sql } from 'kysely';
import { writeAudit } from '../audit/audit';
import { postTransaction, type PostingRequest } from '../banking/posting';
import type { Db } from '../db/database';
import { customerRisk } from '../monitoring/risk';
import { processEvaluationTask } from '../monitoring/tasks';
import type { DemoClock } from './clock';
import { PEOPLE, STAFF, type PersonKey, type StaffKey } from './people';

export const paise = (rupees: number) => Math.round(rupees * 100);

/** Repeatable random numbers, so each rebuild tells the same story. */
export function seededRandom(seed: string) {
  let count = 0;
  return () => createHash('sha256').update(`${seed}:${count++}`).digest().readUInt32BE(0) / 2 ** 32;
}

export interface OutsidePayee {
  name: string;
  accountNumber: string;
}
export type Payee = PersonKey | OutsidePayee;

/** Customer activity on the simulated clock, posted and evaluated by the application services. */
export function createBank(
  db: Db,
  clock: DemoClock,
  passwordHash: string,
  emailOf: (key: PersonKey | StaffKey) => string,
) {
  const users = new Map<PersonKey | StaffKey, string>();
  const customers = new Map<PersonKey, string>();
  const accounts = new Map<PersonKey, string>();
  const payees = new Map<string, string>();
  let reference = 0;

  const known = <K, V>(map: Map<K, V>, key: K): V => {
    const value = map.get(key);
    if (value === undefined) throw new Error(`Unknown demonstration record ${String(key)}`);
    return value;
  };

  async function evaluate() {
    await clock.set(clock.now() + 900);
    for (;;) {
      const task = await processEvaluationTask(db);
      if (!task) return;
      if (task.status !== 'DONE') throw new Error('A demonstration evaluation failed.');
    }
  }

  async function post(userId: string, request: PostingRequest) {
    const { status, response } = await postTransaction(
      db,
      { userId, key: randomUUID(), requestId: randomUUID() },
      request,
    );
    if (!('transactionId' in response)) {
      throw new Error(`Demonstration posting refused (${status}): ${response.error.code}`);
    }
    await evaluate();
    return response.transactionId;
  }

  async function payeeId(from: PersonKey, to: Payee) {
    const outside = typeof to !== 'string';
    const key = `${from}>${outside ? to.accountNumber : to}`;
    const saved = payees.get(key);
    if (saved) return saved;
    const target = outside
      ? null
      : await db
          .selectFrom('accounts')
          .select('number')
          .where('id', '=', known(accounts, to))
          .executeTakeFirstOrThrow();
    const added = await db
      .insertInto('beneficiaries')
      .values({
        customer_id: known(customers, from),
        name: outside ? to.name : PEOPLE[to].name,
        account_number: outside ? to.accountNumber : target!.number,
        bank_code: outside ? 'HARBOR' : 'DEMO',
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await writeAudit(db, {
      actorId: known(users, from),
      action: 'beneficiary.added',
      resourceType: 'beneficiary',
      resourceId: added.id,
    });
    payees.set(key, added.id);
    return added.id;
  }

  return {
    customerId: (key: PersonKey) => known(customers, key),
    accountId: (key: PersonKey) => known(accounts, key),
    userId: (key: PersonKey | StaffKey) => known(users, key),
    emailOf,

    async addStaff(key: StaffKey) {
      const { fullName, role } = STAFF[key];
      const { id } = await db
        .insertInto('users')
        .values({ email: emailOf(key), full_name: fullName, role, password_hash: passwordHash })
        .returning('id')
        .executeTakeFirstOrThrow();
      users.set(key, id);
    },

    async addCustomer(key: PersonKey, index: number) {
      const { name, occupation, declared } = PEOPLE[key];
      await db.transaction().execute(async (trx) => {
        const user = await trx
          .insertInto('users')
          .values({
            email: emailOf(key),
            full_name: name,
            role: 'CUSTOMER',
            password_hash: passwordHash,
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        const customer = await trx
          .insertInto('customers')
          .values({
            user_id: user.id,
            phone: String(9_000_000_001 + index),
            occupation_code: occupation,
            declared_monthly_turnover_paise: paise(declared),
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        const account = await trx
          .insertInto('accounts')
          .values({
            customer_id: customer.id,
            type: occupation === 'BUSINESS_OWNER' ? 'CURRENT' : 'SAVINGS',
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        await customerRisk(trx, customer.id, new Date());
        await writeAudit(trx, {
          actorId: user.id,
          action: 'auth.registered',
          resourceType: 'user',
          resourceId: user.id,
        });
        users.set(key, user.id);
        customers.set(key, customer.id);
        accounts.set(key, account.id);
      });
    },

    cash(key: PersonKey, kind: 'DEPOSIT' | 'WITHDRAWAL', rupees: number) {
      reference += 1;
      return post(known(users, 'teller'), {
        kind: 'cash',
        body: {
          accountId: known(accounts, key),
          kind,
          amountPaise: paise(rupees),
          reference: `CASH-${String(reference).padStart(5, '0')}`,
        },
      });
    },

    async transfer(from: PersonKey, to: Payee, rupees: number, purposeCode: TransferPurpose) {
      const beneficiaryId = await payeeId(from, to);
      return post(known(users, from), {
        kind: 'transfer',
        body: {
          sourceAccountId: known(accounts, from),
          beneficiaryId,
          amountPaise: paise(rupees),
          purposeCode,
        },
      });
    },

    /** Payroll has no screen in the application, so it is posted here with the same entries. */
    async salary(key: PersonKey, rupees: number) {
      const amount = paise(rupees);
      await db.transaction().execute(async (trx) => {
        const account = known(accounts, key);
        const customer = known(customers, key);
        const cash = await trx
          .selectFrom('accounts')
          .select('id')
          .where('number', '=', 'INTERNAL_CASH')
          .executeTakeFirstOrThrow();
        const { id } = await trx
          .insertInto('transactions')
          .values({
            type: 'TRANSFER',
            channel: 'PAYROLL',
            purpose_code: 'PAYROLL',
            amount_paise: amount,
            source_account_id: cash.id,
            target_account_id: account,
            initiated_by: known(users, 'teller'),
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        for (const [accountId, direction, change] of [
          [cash.id, 'DEBIT', -amount],
          [account, 'CREDIT', amount],
        ] as const) {
          const { balance } = await trx
            .updateTable('accounts')
            .set((eb) => ({ balance_paise: eb('balance_paise', '+', change) }))
            .where('id', '=', accountId)
            .returning('balance_paise as balance')
            .executeTakeFirstOrThrow();
          await trx
            .insertInto('ledger_entries')
            .values({
              transaction_id: id,
              account_id: accountId,
              direction,
              amount_paise: amount,
              balance_after_paise: balance,
            })
            .execute();
        }
        const { sequence } = await trx
          .updateTable('customers')
          .set((eb) => ({ transaction_seq: eb('transaction_seq', '+', 1) }))
          .where('id', '=', customer)
          .returning('transaction_seq as sequence')
          .executeTakeFirstOrThrow();
        await trx
          .insertInto('outbox_tasks')
          .values({ transaction_id: id, customer_id: customer, customer_seq: sequence })
          .execute();
        await writeAudit(trx, {
          actorId: known(users, 'teller'),
          action: 'transaction.posted',
          resourceType: 'transaction',
          resourceId: id,
          metadata: { type: 'TRANSFER' },
        });
      });
      await evaluate();
    },

    /** Whether an everyday payment would go through. Frozen accounts stop spending. */
    async canSpend(key: PersonKey, rupees: number) {
      const row = await db
        .selectFrom('accounts')
        .select(['balance_paise', 'restriction'])
        .where('id', '=', known(accounts, key))
        .executeTakeFirstOrThrow();
      return row.restriction === 'NONE' && row.balance_paise > paise(rupees + 500);
    },

    /** Fails the build when the ledger, balances or evaluation queue are inconsistent. */
    async checkBooks() {
      const { rows } = await sql<{ wrongBalances: number; ledger: number; unfinished: number }>`
        select
          (select count(*) from accounts a where a.balance_paise <> coalesce((
            select sum(case direction when 'CREDIT' then amount_paise else -amount_paise end)
            from ledger_entries where account_id = a.id), 0)) as "wrongBalances",
          (select coalesce(sum(case direction when 'CREDIT' then amount_paise else -amount_paise end), 0)
             from ledger_entries)::bigint as ledger,
          (select count(*) from outbox_tasks where status <> 'DONE') as unfinished
      `.execute(db);
      const books = rows[0]!;
      if (books.wrongBalances || books.ledger || books.unfinished) {
        throw new Error(`Demonstration books do not balance: ${JSON.stringify(books)}`);
      }
    },
  };
}
export type Bank = ReturnType<typeof createBank>;
