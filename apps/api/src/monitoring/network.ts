import {
  validateRuleParameters,
  type MonitoringNetwork,
  type MonitoringTransaction,
  type NetworkTransfer,
  type RuleVersion,
} from '@cleartrail/core';
import { sql } from 'kysely';
import type { Executor } from '../db/database';
import { AppError } from '../http/errors';

const DAY_MS = 86_400_000;
const NODE_LIMIT = 150;
const GRAPH_EDGE_LIMIT = 2_000;
const RULE_EDGE_LIMIT = 10_000;

function transfers(db: Executor) {
  return db
    .selectFrom('transactions as transfer')
    .innerJoin('accounts as sender', 'sender.id', 'transfer.source_account_id')
    .innerJoin('accounts as receiver', 'receiver.id', 'transfer.target_account_id')
    .where('transfer.type', '=', 'TRANSFER')
    .where('sender.customer_id', 'is not', null)
    .where('receiver.customer_id', 'is not', null);
}

const pairFields = [
  'transfer.source_account_id as sourceAccountId',
  'transfer.target_account_id as targetAccountId',
] as const;

/**
 * Only follow predecessor accounts. As-of time filters run on each indexed lookup
 * and the core evaluator applies strict timing and amount tests to candidate paths.
 */
export async function loadRuleNetworkHistory(
  db: Executor,
  trigger: MonitoringTransaction,
  rules: readonly RuleVersion[],
): Promise<MonitoringNetwork | undefined> {
  const rule = rules.find((item) => item.code === 'R09' && item.enabled);
  if (
    !rule ||
    trigger.type !== 'TRANSFER' ||
    !trigger.customerInitiated ||
    trigger.direction === 'IN' ||
    !trigger.sourceAccountId ||
    !trigger.targetAccountId
  )
    return undefined;
  const params = validateRuleParameters('R09', rule.params);
  if (trigger.amountPaise < params.minHopAmountPaise) return { edges: [], truncated: false };
  const since = new Date(trigger.postedAtMs - params.windowDays * DAY_MS);
  const until = new Date(trigger.postedAtMs);
  const edges: NetworkTransfer[] = [];
  const discovered = new Set([trigger.sourceAccountId]);
  let frontier = [trigger.sourceAccountId];
  let truncated = false;

  for (let depth = 1; depth < params.maxHops && frontier.length > 0; depth += 1) {
    const capacity = RULE_EDGE_LIMIT - edges.length;
    const rows = await transfers(db)
      .select([
        ...pairFields,
        'transfer.id',
        'transfer.amount_paise as amountPaise',
        'transfer.posted_at as postedAt',
      ])
      .where('transfer.target_account_id', 'in', frontier)
      .where('transfer.posted_at', '>', since)
      .where('transfer.posted_at', '<', until)
      .where('transfer.amount_paise', '>=', params.minHopAmountPaise)
      .orderBy('transfer.posted_at', 'desc')
      .orderBy('transfer.id')
      .limit(capacity + 1)
      .execute();
    truncated = rows.length > capacity;
    const next: string[] = [];
    for (const { postedAt, ...row } of rows.slice(0, capacity)) {
      edges.push({ ...row, postedAtMs: postedAt.getTime() });
      if (!discovered.has(row.sourceAccountId)) {
        discovered.add(row.sourceAccountId);
        next.push(row.sourceAccountId);
      }
    }
    if (truncated) break;
    frontier = next;
  }

  return { edges, truncated };
}

export interface NetworkFilters {
  from: Date;
  to: Date;
  depth: number;
  toExclusive?: boolean;
}

export function resolveNetworkFilters(input: {
  from?: string;
  to?: string;
  depth: number;
}): NetworkFilters {
  const parse = (value: string) =>
    new Date(value.length === 10 ? `${value}T00:00:00+05:30` : value);
  const toExclusive = input.to?.length === 10;
  const end = input.to ? parse(input.to) : new Date();
  const to = toExclusive ? new Date(end.getTime() + DAY_MS) : end;
  const from = input.from ? parse(input.from) : new Date(to.getTime() - 30 * DAY_MS);
  const elapsed = to.getTime() - from.getTime();
  if (
    !Number.isFinite(elapsed) ||
    elapsed < 0 ||
    (toExclusive && elapsed === 0) ||
    elapsed > 90 * DAY_MS
  ) {
    throw new AppError(400, 'VALIDATION', 'Choose a date range of up to 90 days.');
  }
  if (!Number.isInteger(input.depth) || input.depth < 1 || input.depth > 3) {
    throw new AppError(400, 'VALIDATION', 'Choose a depth of one to three hops.');
  }
  return { from, to, depth: input.depth, ...(toExclusive ? { toExclusive } : {}) };
}

function accountNodes(db: Executor) {
  return db
    .selectFrom('accounts')
    .innerJoin('customers', 'customers.id', 'accounts.customer_id')
    .innerJoin('users', 'users.id', 'customers.user_id')
    .select([
      'accounts.id',
      sql<string>`concat('•••• ', right(accounts.number, 4))`.as('number'),
      'accounts.type',
      'customers.id as customerId',
      'users.full_name as customerName',
    ]);
}

function datedTransfers(db: Executor, filters: NetworkFilters) {
  return transfers(db)
    .where('transfer.posted_at', '>=', filters.from)
    .where('transfer.posted_at', filters.toExclusive ? '<' : '<=', filters.to);
}

const pairKey = (source: string, target: string) => `${source}:${target}`;

async function buildAttributeLinks(db: Executor, nodes: { id: string; customerId: string }[]) {
  const customerIds = [...new Set(nodes.map((node) => node.customerId))];
  if (customerIds.length <= 1) return [];
  const customers = await db
    .selectFrom('customers')
    .select(['id', 'phone'])
    .where('id', 'in', customerIds)
    .execute();
  const beneficiaries = await db
    .selectFrom('beneficiaries')
    .select(['customer_id', 'bank_code', 'account_number'])
    .where('customer_id', 'in', customerIds)
    .execute();
  const phones = new Map(customers.map((customer) => [customer.id, customer.phone]));
  const payees = new Map<string, Set<string>>();
  for (const beneficiary of beneficiaries) {
    const keys = payees.get(beneficiary.customer_id) ?? new Set<string>();
    keys.add(`${beneficiary.bank_code}:${beneficiary.account_number}`);
    payees.set(beneficiary.customer_id, keys);
  }
  const links: {
    sourceAccountId: string;
    targetAccountId: string;
    kind: 'SHARED_PHONE' | 'SHARED_BENEFICIARY';
  }[] = [];
  for (const [index, left] of nodes.entries()) {
    for (const right of nodes.slice(index + 1)) {
      if (left.customerId === right.customerId) continue;
      const pair = { sourceAccountId: left.id, targetAccountId: right.id };
      if (
        phones.get(left.customerId) &&
        phones.get(left.customerId) === phones.get(right.customerId)
      ) {
        links.push({ ...pair, kind: 'SHARED_PHONE' });
      }
      if (
        [...(payees.get(left.customerId) ?? [])].some((key) =>
          payees.get(right.customerId)?.has(key),
        )
      ) {
        links.push({ ...pair, kind: 'SHARED_BENEFICIARY' });
      }
    }
  }
  return links;
}

export async function buildAccountNetwork(
  db: Executor,
  accountId: string,
  filters: NetworkFilters,
) {
  const root = await accountNodes(db).where('accounts.id', '=', accountId).executeTakeFirst();
  if (!root) throw new AppError(404, 'NOT_FOUND', 'Account not found.');
  const distances = new Map([[root.id, 0]]);
  let frontier = [root.id];
  let truncated = false;

  for (let distance = 1; distance <= filters.depth && frontier.length > 0; distance += 1) {
    const pairs = await datedTransfers(db, filters)
      .select(pairFields)
      .distinct()
      .where((eb) =>
        eb.or([
          eb('transfer.source_account_id', 'in', frontier),
          eb('transfer.target_account_id', 'in', frontier),
        ]),
      )
      .orderBy('sourceAccountId')
      .orderBy('targetAccountId')
      .limit(GRAPH_EDGE_LIMIT + 1)
      .execute();
    if (pairs.length > GRAPH_EDGE_LIMIT) truncated = true;
    const next: string[] = [];
    for (const pair of pairs.slice(0, GRAPH_EDGE_LIMIT)) {
      for (const id of [pair.sourceAccountId, pair.targetAccountId]) {
        if (distances.has(id)) continue;
        if (distances.size === NODE_LIMIT) {
          truncated = true;
          continue;
        }
        distances.set(id, distance);
        next.push(id);
      }
    }
    frontier = next;
  }

  const ids = [...distances.keys()];
  const nodes = (await accountNodes(db).where('accounts.id', 'in', ids).execute())
    .map((node) => ({ ...node, depth: distances.get(node.id) ?? 0 }))
    .sort((a, b) => a.depth - b.depth || a.id.localeCompare(b.id));
  const edges = await datedTransfers(db, filters)
    .select(pairFields)
    .select((eb) => [
      eb.fn.countAll<number>().as('count'),
      sql<number>`sum(transfer.amount_paise)::bigint`.as('amountPaise'),
      eb.fn.min<Date>('transfer.posted_at').as('firstPostedAt'),
      eb.fn.max<Date>('transfer.posted_at').as('lastPostedAt'),
    ])
    .where('transfer.source_account_id', 'in', ids)
    .where('transfer.target_account_id', 'in', ids)
    .groupBy(['transfer.source_account_id', 'transfer.target_account_id'])
    .orderBy('sourceAccountId')
    .orderBy('targetAccountId')
    .limit(GRAPH_EDGE_LIMIT + 1)
    .execute();
  const cyclePairs = await datedTransfers(db, filters)
    .innerJoin('evaluation_results as result', (join) =>
      join.on(sql<boolean>`transfer.id = any(result.contributing_txn_ids)`),
    )
    .select(pairFields)
    .distinct()
    .where('transfer.source_account_id', 'in', ids)
    .where('transfer.target_account_id', 'in', ids)
    .where('result.code', '=', 'R09')
    .where('result.matched', '=', true)
    .execute();
  const cycleKeys = new Set(
    cyclePairs.map((pair) => pairKey(pair.sourceAccountId, pair.targetAccountId)),
  );
  const attributeLinks = await buildAttributeLinks(db, nodes);
  return {
    rootAccountId: root.id,
    nodes,
    edges: edges.slice(0, GRAPH_EDGE_LIMIT).map((edge) => ({
      ...edge,
      onCycle: cycleKeys.has(pairKey(edge.sourceAccountId, edge.targetAccountId)),
    })),
    attributeLinks: attributeLinks.slice(0, GRAPH_EDGE_LIMIT),
    truncated:
      truncated || edges.length > GRAPH_EDGE_LIMIT || attributeLinks.length > GRAPH_EDGE_LIMIT,
  };
}
