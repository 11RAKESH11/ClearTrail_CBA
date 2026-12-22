import type { Insertable } from 'kysely';
import { sql } from 'kysely';
import { writeAudit } from '../audit/audit';
import type {
  DbTransaction,
  LedgerEntriesTable,
  OutboxTasksTable,
  TransactionsTable,
} from '../db/database';
import { generateDataset } from './dataset';

export async function loadDataset(
  trx: DbTransaction,
  dataset: ReturnType<typeof generateDataset>,
  passwordHash: string,
  labelHash: string,
) {
  await sql`lock table customers, accounts, transactions in share row exclusive mode`.execute(trx);
  if (
    (await trx.selectFrom('customers').select('id').limit(1).executeTakeFirst()) ||
    (await trx.selectFrom('transactions').select('id').limit(1).executeTakeFirst())
  ) {
    throw new Error('Synthetic loading requires an empty demonstration database.');
  }
  const cash = await trx
    .selectFrom('accounts')
    .select(['id', 'balance_paise'])
    .where('number', '=', 'INTERNAL_CASH')
    .executeTakeFirstOrThrow();
  await trx
    .insertInto('users')
    .values({
      id: dataset.adminUser,
      email: 'scenario-loader@demobank.test',
      full_name: 'Scenario loader',
      role: 'TELLER',
      password_hash: passwordHash,
      status: 'DISABLED',
      created_at: dataset.openedAt,
    })
    .execute();

  const ownership = new Map<string, string>();
  const balances = new Map<string, number>([[cash.id, cash.balance_paise]]);
  const sequence = new Map<string, number>();
  for (let i = 0; i < dataset.customers.length; i += 500) {
    const batch = dataset.customers.slice(i, i + 500);
    await trx
      .insertInto('users')
      .values(
        batch.map((customer) => ({
          id: customer.userId,
          email: `scenario-${customer.serial + 1}@demobank.test`,
          full_name: `Synthetic Customer ${customer.serial + 1}`,
          role: 'CUSTOMER' as const,
          password_hash: passwordHash,
          created_at: dataset.openedAt,
        })),
      )
      .execute();
    await trx
      .insertInto('customers')
      .values(
        batch.map((customer) => ({
          id: customer.id,
          user_id: customer.userId,
          phone: String(9000000000 + customer.serial),
          occupation_code: 'SALARIED' as const,
          declared_monthly_turnover_paise: 20_000_000,
          created_at: dataset.openedAt,
        })),
      )
      .execute();
    await trx
      .insertInto('accounts')
      .values(
        batch.flatMap((customer) =>
          customer.accounts.map((id, index) => {
            ownership.set(id, customer.id);
            balances.set(id, 0);
            return {
              id,
              customer_id: customer.id,
              type: index ? ('CURRENT' as const) : ('SAVINGS' as const),
              number: String(200000000001 + customer.serial * 2 + index),
              created_at: dataset.openedAt,
            };
          }),
        ),
      )
      .execute();
  }

  for (let i = 0; i < dataset.transactions.length; i += 500) {
    const postings: Insertable<TransactionsTable>[] = [];
    const entries: Insertable<LedgerEntriesTable>[] = [];
    const tasks: Insertable<OutboxTasksTable>[] = [];
    for (const row of dataset.transactions.slice(i, i + 500)) {
      const source = row.source === 'INTERNAL_CASH' ? cash.id : row.source;
      const target = row.target;
      const amount = row.amountPaise;
      const debit = (balances.get(source) ?? 0) - amount;
      const credit = (balances.get(target) ?? 0) + amount;
      if (source !== cash.id && debit < 0)
        throw new Error('Synthetic plan has insufficient funds.');
      balances.set(source, debit);
      balances.set(target, credit);
      const isCash = row.type === 'DEPOSIT' || row.type === 'WITHDRAWAL';
      postings.push({
        id: row.id,
        type: row.type,
        channel: isCash ? 'CASH' : row.payroll ? 'PAYROLL' : 'ONLINE',
        purpose_code: isCash ? null : row.payroll ? 'PAYROLL' : (row.purpose ?? 'OTHER'),
        amount_paise: amount,
        source_account_id: source,
        target_account_id: target,
        initiated_by: dataset.adminUser,
        reference: isCash ? row.id : null,
        posted_at: new Date(row.at),
      });
      entries.push(
        {
          transaction_id: row.id,
          account_id: source,
          direction: 'DEBIT',
          amount_paise: amount,
          balance_after_paise: debit,
        },
        {
          transaction_id: row.id,
          account_id: target,
          direction: 'CREDIT',
          amount_paise: amount,
          balance_after_paise: credit,
        },
      );
      for (const customerId of new Set([ownership.get(source), ownership.get(target)])) {
        if (!customerId) continue;
        const next = (sequence.get(customerId) ?? 0) + 1;
        sequence.set(customerId, next);
        tasks.push({ transaction_id: row.id, customer_id: customerId, customer_seq: next });
      }
    }
    await trx.insertInto('transactions').values(postings).execute();
    await trx.insertInto('ledger_entries').values(entries).execute();
    await trx.insertInto('outbox_tasks').values(tasks).execute();
  }
  await sql`
    update accounts as account set balance_paise = loaded.amount
    from unnest(${[...balances.keys()]}::uuid[], ${[...balances.values()]}::bigint[]) as loaded(id, amount)
    where account.id = loaded.id
  `.execute(trx);
  await sql`
    update customers as customer set transaction_seq = loaded.sequence
    from unnest(${[...sequence.keys()]}::uuid[], ${[...sequence.values()]}::bigint[]) as loaded(id, sequence)
    where customer.id = loaded.id
  `.execute(trx);
  await writeAudit(trx, {
    actorId: dataset.adminUser,
    action: 'simulation.dataset_loaded',
    resourceType: 'dataset',
    resourceId: labelHash,
    metadata: {
      version: dataset.labels.version,
      customers: dataset.customers.length,
      transactions: dataset.transactions.length,
    },
  });
}
