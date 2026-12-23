import type { DbTransaction } from '../db/database';

/**
 * Stops money from leaving a customer's open accounts, because the customer asked for it. This is
 * the bank's own debit freeze, so only two members of staff can lift it: a thief who has got into
 * the account must not be able to. Returns the accounts that changed.
 */
export async function lockCustomerAccounts(
  trx: DbTransaction,
  customerId: string,
): Promise<string[]> {
  // The same order as payments and freeze decisions: the customer, the accounts, the requests.
  await trx
    .selectFrom('customers')
    .select('id')
    .where('id', '=', customerId)
    .forNoKeyUpdate()
    .executeTakeFirstOrThrow();
  const accounts = await trx
    .selectFrom('accounts')
    .select(['id', 'restriction'])
    .where('customer_id', '=', customerId)
    .where('closed_at', 'is', null)
    .orderBy('id')
    .forNoKeyUpdate()
    .execute();
  if (!accounts.length) return [];
  const locked = accounts.filter(({ restriction }) => restriction === 'NONE').map(({ id }) => id);
  if (locked.length) {
    await trx
      .updateTable('accounts')
      .set({ restriction: 'DEBIT' })
      .where('id', 'in', locked)
      .execute();
  }

  // A request that waits for a supervisor was written for the state before. One that asks for a
  // stronger freeze still stands. The others are settled, or go against what the customer asked.
  const waiting = await trx
    .selectFrom('approvals')
    .select(['id', 'resource_id', 'payload'])
    .where('kind', '=', 'ACCOUNT_RESTRICTION')
    .where('status', '=', 'PENDING')
    .where(
      'resource_id',
      'in',
      accounts.map(({ id }) => id),
    )
    .orderBy('id')
    .forUpdate()
    .execute();
  for (const { id, resource_id: accountId, payload } of waiting) {
    const before = accounts.find((account) => account.id === accountId)!.restriction;
    const now = before === 'NONE' ? 'DEBIT' : before;
    const over = payload.target === 'NONE' || payload.target === now;
    if (!over && payload.before === now) continue;
    await trx
      .updateTable('approvals')
      .set((eb) => ({
        ...(over
          ? {
              status: 'CANCELLED' as const,
              decision_reason: 'The customer locked this account.',
              decided_at: new Date(),
            }
          : { payload: JSON.stringify({ ...payload, before: now }) }),
        version: eb('version', '+', 1),
      }))
      .where('id', '=', id)
      .execute();
    if (over && typeof payload.caseId === 'string') {
      await trx
        .insertInto('case_events')
        .values({
          case_id: payload.caseId,
          actor_id: null,
          kind: 'RESTRICTION_CANCELLED',
          body: `Account restriction request cancelled. The customer locked this account. Approval ${id}.`,
        })
        .execute();
    }
  }
  return locked;
}
