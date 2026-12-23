import { sql } from 'kysely';
import type { DbTransaction, Executor } from '../db/database';
import { AppError } from '../http/errors';
import { findRings, RING_FINDER_VERSION, type RingGroup, type RingPayment } from './ring-finder';

/**
 * Looks for fraud rings in everything posted so far and brings the saved ones up to date.
 * Returns how many were found. It writes only to the ring tables.
 */
export async function saveRings(trx: DbTransaction, runId: string): Promise<number> {
  const payments = await loadPayments(trx);
  const newest = payments.at(-1);
  if (!newest) return 0;
  // Judged at the newest payment, not at the current time, so the same data gives the same rings.
  const found = findRings(payments, newest.at + 1);
  const { changed, merged } = matchRings(await savedPayments(trx), found);

  const rewritten = [...changed.flatMap(({ ringId }) => ringId ?? []), ...merged.keys()];
  if (rewritten.length) {
    await trx.deleteFrom('ring_handovers').where('ring_id', 'in', rewritten).execute();
    await trx.deleteFrom('ring_members').where('ring_id', 'in', rewritten).execute();
  }
  for (const { ringId, group } of changed) await writeRing(trx, runId, group, ringId);
  for (const [ringId, into] of merged) {
    await trx
      .updateTable('rings')
      .set({ merged_into: into, updated_at: sql`clock_timestamp()`, version: sql`version + 1` })
      // Rings that joined this one earlier point to the new one as well.
      .where(({ eb, or }) => or([eb('id', '=', ringId), eb('merged_into', '=', ringId)]))
      .execute();
  }
  return found.length;
}

/**
 * Decides which saved ring each group belongs to. It is the same ring while they share a payment,
 * so its reviews stay with it. A ring changes only when it gains a payment, or loses one to another
 * group. It never disappears just because its payments have become too old to be found again.
 */
export function matchRings(saved: Map<string, Set<string>>, found: RingGroup[]) {
  const groupOf = new Map(
    found.flatMap((group) => paymentsOf(group).map(({ id }) => [id, group] as const)),
  );
  const shared = [...saved]
    .flatMap(([ringId, paymentIds]) => {
      const groups = [...paymentIds].flatMap((id) => groupOf.get(id) ?? []);
      return [...new Set(groups)].map((group) => ({
        ringId,
        group,
        payments: groups.filter((other) => other === group).length,
      }));
    })
    .sort((a, b) => b.payments - a.payments);
  const ringOf = new Map<RingGroup, string>();
  for (const { ringId, group } of shared) {
    if (!ringOf.has(group) && ![...ringOf.values()].includes(ringId)) ringOf.set(group, ringId);
  }
  const kept = new Set(ringOf.values());
  // Two rings turned out to be one. The larger one goes on, and the other points to it.
  const merged = new Map<string, string>();
  for (const { ringId, group } of shared) {
    if (!kept.has(ringId) && !merged.has(ringId)) merged.set(ringId, ringOf.get(group)!);
  }
  const changed = found.flatMap((group) => {
    const ringId = ringOf.get(group);
    const before = ringId && saved.get(ringId);
    const same =
      before &&
      paymentsOf(group).every(({ id }) => before.has(id)) &&
      [...before].every((id) => (groupOf.get(id) ?? group) === group);
    return same ? [] : [{ ringId, group }];
  });
  return { changed, merged };
}

const paymentsOf = ({ trails }: RingGroup): RingPayment[] => [
  ...new Set(
    trails.flatMap(({ handovers }) =>
      handovers.flatMap(({ received, passedOn }) => [received, passedOn]),
    ),
  ),
];

async function loadPayments(trx: DbTransaction): Promise<RingPayment[]> {
  const rows = await trx
    .selectFrom('transactions')
    .innerJoin('accounts as source', 'source.id', 'transactions.source_account_id')
    .innerJoin('accounts as target', 'target.id', 'transactions.target_account_id')
    .select([
      'transactions.id',
      'transactions.posted_at',
      'transactions.amount_paise',
      'transactions.type',
      'transactions.channel',
      'transactions.purpose_code',
      'source.customer_id as from',
      'target.customer_id as to',
    ])
    // The bank took this money back. Its holder passed nothing on.
    .where('transactions.type', '!=', 'REFUND')
    .orderBy('transactions.posted_at')
    .execute();
  return rows.map((row) => ({
    id: row.id,
    at: row.posted_at.getTime(),
    amountPaise: row.amount_paise,
    type: row.type,
    from: row.from ?? undefined,
    to: row.to ?? undefined,
    payroll: row.channel === 'PAYROLL' || row.purpose_code === 'PAYROLL',
  }));
}

/** The payments of every saved ring. Rings that became part of another one have none left. */
async function savedPayments(trx: DbTransaction) {
  const rows = await trx
    .selectFrom('ring_handovers')
    .select(['ring_id', 'received_id', 'passed_on_id'])
    .orderBy('ring_id')
    .execute();
  const saved = new Map<string, Set<string>>();
  for (const { ring_id: ringId, received_id, passed_on_id } of rows) {
    const ids = saved.get(ringId) ?? new Set();
    saved.set(ringId, ids.add(received_id).add(passed_on_id));
  }
  return saved;
}

async function writeRing(trx: DbTransaction, runId: string, group: RingGroup, ringId?: string) {
  const payments = paymentsOf(group);
  const between = payments.filter(({ from, to }) => from && to);
  const times = payments.map(({ at }) => at);
  const values = {
    finder_version: RING_FINDER_VERSION,
    run_id: runId,
    strength: group.strength,
    payments: between.length,
    moved_paise: between.reduce((sum, { amountPaise }) => sum + amountPaise, 0),
    started_at: new Date(Math.min(...times)),
    ended_at: new Date(Math.max(...times)),
  };
  const { id } = ringId
    ? await trx
        .updateTable('rings')
        .set({ ...values, updated_at: sql`clock_timestamp()`, version: sql`version + 1` })
        .where('id', '=', ringId)
        .returning('id')
        .executeTakeFirstOrThrow()
    : await trx.insertInto('rings').values(values).returning('id').executeTakeFirstOrThrow();
  const trails = group.trails.toSorted((a, b) => a.startedAt - b.startedAt);
  await trx
    .insertInto('ring_members')
    .values(
      [...new Set(trails.flatMap(({ memberIds }) => memberIds))].map((customerId, position) => ({
        ring_id: id,
        customer_id: customerId,
        position,
      })),
    )
    .execute();
  await trx
    .insertInto('ring_handovers')
    .values(
      trails.flatMap(({ handovers }, trail) =>
        handovers.map(({ customerId, received, passedOn, evidence }, step) => ({
          ring_id: id,
          trail,
          step,
          customer_id: customerId,
          received_id: received.id,
          passed_on_id: passedOn.id,
          evidence,
        })),
      ),
    )
    .execute();
}

/** One ring with its people, the payments behind it and how the money was passed on. */
export async function readRing(db: Executor, id: string) {
  const ring = await db
    .selectFrom('rings')
    .select([
      'id',
      'finder_version as finderVersion',
      'strength',
      'payments',
      'moved_paise as movedPaise',
      'started_at as startedAt',
      'ended_at as endedAt',
      'merged_into as mergedInto',
      'created_at as foundAt',
      'updated_at as updatedAt',
      'version',
    ])
    .where('id', '=', id)
    .executeTakeFirst();
  if (!ring) throw new AppError(404, 'NOT_FOUND', 'Fraud ring not found.');
  const members = await db
    .selectFrom('ring_members')
    .innerJoin('customers', 'customers.id', 'ring_members.customer_id')
    .innerJoin('users', 'users.id', 'customers.user_id')
    .select([
      'ring_members.customer_id as customerId',
      'users.full_name as name',
      hasAlert('ring_members.customer_id').as('hasAlert'),
    ])
    .where('ring_members.ring_id', '=', id)
    .orderBy('ring_members.position')
    .execute();
  const handovers = await db
    .selectFrom('ring_handovers')
    .select([
      'trail',
      'customer_id as customerId',
      'received_id as receivedId',
      'passed_on_id as passedOnId',
      'evidence',
    ])
    .where('ring_id', '=', id)
    .orderBy('trail')
    .orderBy('step')
    .execute();
  const payments = await db
    .selectFrom('transactions')
    .innerJoin('accounts as source', 'source.id', 'transactions.source_account_id')
    .innerJoin('accounts as target', 'target.id', 'transactions.target_account_id')
    .select([
      'transactions.id',
      'transactions.type',
      'transactions.amount_paise as amountPaise',
      'transactions.posted_at as postedAt',
      'source.customer_id as fromId',
      'target.customer_id as toId',
    ])
    .where('transactions.id', 'in', (eb) =>
      eb
        .selectFrom('ring_handovers')
        .select(sql<string>`unnest(array[received_id, passed_on_id])`.as('id'))
        .where('ring_id', '=', id),
    )
    .orderBy('transactions.posted_at')
    .orderBy('transactions.id')
    .execute();
  return { ring, members, handovers, payments };
}

/** Whether a customer has ever had an alert. */
export const hasAlert = (customerId: string) =>
  sql<boolean>`exists (select 1 from alerts where alerts.customer_id = ${sql.ref(customerId)})`;

/** What a case keeps when a ring is pinned to it. The case's customer must be in the ring. */
export async function ringEvidence(trx: DbTransaction, id: string, customerId: string) {
  // Holds off the finder, so that the parts read here belong together.
  await trx.selectFrom('rings').select('id').where('id', '=', id).forShare().execute();
  const evidence = await readRing(trx, id);
  if (!evidence.members.some((member) => member.customerId === customerId)) {
    throw new AppError(404, 'NOT_FOUND', 'Fraud ring evidence not found.');
  }
  return evidence;
}
