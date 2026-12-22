import type { Role } from '@cleartrail/core';
import { sql } from 'kysely';
import { hashPassword } from '../auth/passwords';
import type { Db } from '../db/database';

export const concurrentUsers = 20;
const fixtureCustomers = 500;
const fixtureAccounts = 800;
const activeCustomers = 14;
const activeAccounts = activeCustomers * 2;

export async function seedPerformanceFixture(db: Db, transactionCount: number, password: string) {
  const passwordHash = await hashPassword(password);
  return db.transaction().execute(async (trx) => {
    const people = await trx
      .insertInto('users')
      .values(
        Array.from(
          { length: concurrentUsers + 1 + fixtureCustomers - activeCustomers },
          (_, index) => {
            const role: Role =
              index < activeCustomers || index > concurrentUsers
                ? 'CUSTOMER'
                : index < 17
                  ? 'INVESTIGATOR'
                  : index < 20
                    ? 'SUPERVISOR'
                    : 'TELLER';
            return {
              full_name: `Performance persona ${index + 1}`,
              email: `performance-${index + 1}@fixture.test`,
              role,
              password_hash: passwordHash,
            };
          },
        ),
      )
      .returning(['id', 'email', 'role'])
      .execute();
    const customers = await trx
      .insertInto('customers')
      .values(
        people
          .filter(({ role }) => role === 'CUSTOMER')
          .map(({ id }) => ({
            user_id: id,
            phone: '9000000000',
            occupation_code: 'SALARIED' as const,
            declared_monthly_turnover_paise: 3_500_000,
            created_at: new Date(Date.now() - 365 * 86_400_000),
          })),
      )
      .returning(['id', 'user_id'])
      .execute();
    const opened = new Date(Date.now() - 365 * 86_400_000);
    const secondAccounts = fixtureAccounts - fixtureCustomers;
    const active = new Set(people.slice(0, activeCustomers).map(({ id }) => id));
    await trx
      .insertInto('accounts')
      .values(
        customers.flatMap(({ id, user_id }, index) => {
          const order = index + 1;
          return [
            {
              customer_id: id,
              type: 'SAVINGS' as const,
              created_at: opened,
              number: String(300000000000 + order * 2),
            },
            ...(active.has(user_id) || index < secondAccounts
              ? [
                  {
                    customer_id: id,
                    type: 'CURRENT' as const,
                    created_at: opened,
                    number: String(300000000001 + order * 2),
                  },
                ]
              : []),
          ];
        }),
      )
      .execute();

    const teller = people.find(({ role }) => role === 'TELLER')!;
    // Synthetic history starts with deposits and ends with transfers across a ring of accounts.
    const depositCount = transactionCount - Math.min(512, Math.floor(transactionCount / 8));
    await sql`
      create temp table performance_postings on commit drop as
      with customer_accounts as (
        select accounts.id, customers.user_id, row_number() over (order by accounts.number) - 1 as slot
        from accounts join customers on customers.id = accounts.customer_id
      ), cash as (
        select id from accounts where number = 'INTERNAL_CASH'
      )
      select
        gen_random_uuid() as id,
        case when n <= ${depositCount} then 'DEPOSIT' else 'TRANSFER' end as type,
        case when n <= ${depositCount} then 'CASH' else 'ONLINE' end as channel,
        case when n <= ${depositCount} then 10000 else 100 end::bigint as amount,
        case when n <= ${depositCount} then cash.id else current_account.id end as source_id,
        case when n <= ${depositCount} then current_account.id else next_account.id end as target_id,
        case when n <= ${depositCount} then ${teller.id}::uuid else current_account.user_id end as actor_id,
        case when n <= ${depositCount} then 'PERF-' || n::text end as reference,
        statement_timestamp() - interval '28 days'
          + (n::double precision / ${transactionCount}) * interval '27 days' as posted_at
      from generate_series(1, ${transactionCount}) as i(n)
      cross join cash
      join customer_accounts current_account on current_account.slot = (
        case when n <= ${depositCount} then (n - 1) % ${fixtureAccounts}
             else (n - ${depositCount} - 1) % ${activeAccounts} end
      )
      join customer_accounts next_account on next_account.slot = (
        case when n <= ${depositCount} then n % ${fixtureAccounts}
             else (n - ${depositCount}) % ${activeAccounts} end
      )
    `.execute(trx);
    await sql`
      insert into transactions (
        id, type, channel, amount_paise, source_account_id, target_account_id,
        initiated_by, purpose_code, reference, posted_at
      )
      select id, type, channel, amount, source_id, target_id, actor_id,
             case when type = 'TRANSFER' then 'OTHER' end, reference, posted_at
      from performance_postings
    `.execute(trx);
    await sql`
      with entries as (
        select id, source_id as account_id, 'DEBIT' as direction, amount, posted_at,
               -amount as signed_amount
          from performance_postings
        union all
        select id, target_id, 'CREDIT', amount, posted_at, amount
          from performance_postings
      )
      insert into ledger_entries (
        transaction_id, account_id, direction, amount_paise, balance_after_paise
      )
      select id, account_id, direction, amount,
             sum(signed_amount) over (partition by account_id order by posted_at, id)::bigint
      from entries
    `.execute(trx);
    await sql`
      update accounts a set balance_paise = totals.balance
      from (
        select account_id,
               sum(case when direction = 'CREDIT' then amount_paise else -amount_paise end)::bigint as balance
        from ledger_entries group by account_id
      ) totals where totals.account_id = a.id
    `.execute(trx);
    // The bulk-imported evaluation rows are performance fixtures. Live postings use the worker.
    await sql`
      with ownership as (
        select distinct p.id, a.customer_id, p.posted_at from performance_postings p
        join accounts a on a.id in (p.source_id, p.target_id)
        where a.customer_id is not null
      )
      insert into outbox_tasks (
        transaction_id, customer_id, customer_seq, status, attempts, next_attempt_at, created_at
      )
      select id, customer_id, row_number() over (partition by customer_id order by posted_at, id),
             'DONE', 1, posted_at, posted_at
      from ownership
    `.execute(trx);
    await sql`
      insert into evaluations (
        transaction_id, customer_id, customer_seq, raw_points, score, context_points,
        level, alert_required, rule_set, risk_context, engine_version, created_at
      )
      select transaction_id, customer_id, customer_seq, 0, 0, 0,
             'LOW', false, '[]'::jsonb, '{"risk":"LOW"}'::jsonb, 'performance-fixture', created_at
      from outbox_tasks
    `.execute(trx);
    await sql`
      update customers c set transaction_seq = sequences.latest
      from (select customer_id, max(customer_seq) as latest from outbox_tasks group by customer_id) sequences
      where sequences.customer_id = c.id
    `.execute(trx);
    return people.slice(0, concurrentUsers);
  });
}

export async function reconcilePerformanceLedger(db: Db) {
  const { rows } = await sql<{
    malformedTransactions: number;
    incorrectRunningBalances: number;
    incorrectAccountBalances: number;
    ledgerDifferencePaise: number;
  }>`
    with signed_entries as (
      select e.*, t.posted_at,
             case when direction = 'CREDIT' then e.amount_paise else -e.amount_paise end as signed_amount
      from ledger_entries e join transactions t on t.id = e.transaction_id
    ), running_balances as (
      select balance_after_paise,
             sum(signed_amount) over (partition by account_id order by posted_at, transaction_id) as expected
      from signed_entries
    ), account_totals as (
      select account_id, sum(signed_amount) as expected from signed_entries group by account_id
    )
    select
      (select count(*) from transactions t
       left join ledger_entries debit on debit.transaction_id = t.id and debit.direction = 'DEBIT'
       left join ledger_entries credit on credit.transaction_id = t.id and credit.direction = 'CREDIT'
       where debit.account_id is distinct from t.source_account_id
          or credit.account_id is distinct from t.target_account_id
          or debit.amount_paise is distinct from t.amount_paise
          or credit.amount_paise is distinct from t.amount_paise) as "malformedTransactions",
      (select count(*) from running_balances where balance_after_paise <> expected) as "incorrectRunningBalances",
      (select count(*) from accounts a left join account_totals t on t.account_id = a.id
       where a.balance_paise <> coalesce(t.expected, 0)
          or (a.customer_id is not null and a.balance_paise < 0)) as "incorrectAccountBalances",
      (select coalesce(sum(signed_amount), 0)::bigint from signed_entries) as "ledgerDifferencePaise"
  `.execute(db);
  return rows[0]!;
}
