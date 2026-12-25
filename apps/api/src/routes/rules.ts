import { RISK_LEVELS, RULE_CODES, validateRuleParameters, type RuleCode } from '@cleartrail/core';
import { Router } from 'express';
import { sql } from 'kysely';
import { z } from 'zod';
import { writeAudit } from '../audit/audit';
import { authenticate, authOf, requirePermission } from '../auth/middleware';
import type { TokenService } from '../auth/tokens';
import type { Db, DbTransaction, Executor } from '../db/database';
import { AppError } from '../http/errors';
import { parse, requestIdOf, uuidParam } from '../http/validate';

const draftSchema = z.strictObject({
  params: z.record(z.string(), z.number()),
  points: z.int().min(0).max(100),
  floor: z.enum(RISK_LEVELS).nullable(),
  policy: z.enum(['ALWAYS', 'BY_SCORE']),
  enabled: z.boolean(),
  baseVersion: z.int().positive(),
});

const versionFields = [
  'id',
  'version',
  'base_version as baseVersion',
  'params',
  'points',
  'floor',
  'policy',
  'enabled',
  'status',
  'author_id as authorId',
  'approver_id as approverId',
  'created_at as createdAt',
] as const;

const ruleFields = ['id', 'code', 'name', 'description', 'checklist'] as const;
const ruleNotFound = () => new AppError(404, 'NOT_FOUND', 'Rule not found.');
const versionNotFound = () => new AppError(404, 'NOT_FOUND', 'Rule version not found.');
const stale = () =>
  new AppError(
    409,
    'STALE_VERSION',
    'The rule has changed. Start a new draft from the active version.',
  );

async function completedBacktest(trx: DbTransaction, versionId: string, activeVersionId: string) {
  const run = await trx
    .selectFrom('backtest_runs')
    .select('id')
    .where('status', '=', 'DONE')
    .where(sql<boolean>`candidate @> ${JSON.stringify([{ versionId }])}::jsonb`)
    .where(sql<boolean>`baseline @> ${JSON.stringify([{ versionId: activeVersionId }])}::jsonb`)
    .where(sql<boolean>`(summary->>'transactions')::integer > 0`)
    .orderBy('finished_at', 'desc')
    .orderBy('id', 'desc')
    .executeTakeFirst();
  if (!run) {
    throw new AppError(
      409,
      'BACKTEST_REQUIRED',
      'Complete a backtest with posted transactions for this draft before activation.',
    );
  }
  return run.id;
}

function activeVersions(db: Executor) {
  return db.selectFrom('aml_rule_versions').select(versionFields).where('status', '=', 'ACTIVE');
}

async function lockRule(trx: DbTransaction, id: string) {
  const rule = await trx
    .selectFrom('aml_rules')
    .select(ruleFields)
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst();
  if (!rule) throw ruleNotFound();
  return rule;
}

/** Uses the same per-rule lock for draft numbering, submission and decisions. */
export async function lockRuleActivation(trx: DbTransaction, versionId: string) {
  const identity = await trx
    .selectFrom('aml_rule_versions')
    .select('rule_id')
    .where('id', '=', versionId)
    .executeTakeFirst();
  if (!identity) throw versionNotFound();
  const rule = await lockRule(trx, identity.rule_id);
  const version = await trx
    .selectFrom('aml_rule_versions')
    .select(versionFields)
    .where('id', '=', versionId)
    .executeTakeFirstOrThrow();
  const active = await activeVersions(trx).where('rule_id', '=', rule.id).executeTakeFirst();
  return { rule, version, active };
}

interface DecisionContext {
  approves: boolean;
  deciderId: string;
  requestId: string;
  approvalId: string;
}

export async function decideRuleActivation(
  trx: DbTransaction,
  target: Awaited<ReturnType<typeof lockRuleActivation>>,
  context: DecisionContext,
): Promise<void> {
  const { rule, version, active } = target;
  if (version.authorId === context.deciderId) {
    throw new AppError(403, 'SELF_APPROVAL', 'A different supervisor must decide this version.');
  }
  if (version.status !== 'PENDING_APPROVAL') throw stale();
  if (context.approves) {
    if (!active || active.version !== version.baseVersion) throw stale();
    await completedBacktest(trx, version.id, active.id);
    await trx
      .updateTable('aml_rule_versions')
      .set({ status: 'RETIRED' })
      .where('id', '=', active.id)
      .execute();
  }
  await trx
    .updateTable('aml_rule_versions')
    .set({ status: context.approves ? 'ACTIVE' : 'REJECTED', approver_id: context.deciderId })
    .where('id', '=', version.id)
    .execute();
  await writeAudit(trx, {
    actorId: context.deciderId,
    action: context.approves ? 'rule.version_activated' : 'rule.version_rejected',
    resourceType: 'rule_version',
    resourceId: version.id,
    metadata: { ruleCode: rule.code, version: version.version, approvalId: context.approvalId },
    requestId: context.requestId,
  });
}

function ruleParameters(code: string, input: unknown) {
  if (!(RULE_CODES as readonly string[]).includes(code)) {
    throw new AppError(400, 'VALIDATION', 'This rule type is unavailable.');
  }
  try {
    return validateRuleParameters(code as RuleCode, input);
  } catch (err) {
    if (!(err instanceof RangeError)) throw err;
    throw new AppError(400, 'VALIDATION', err.message, [{ field: 'params', message: err.message }]);
  }
}

export function ruleRoutes(db: Db, tokens: TokenService): Router {
  const router = Router();
  router.use(authenticate(db, tokens), requirePermission('rules.read'));

  router.get('/', async (_req, res) => {
    const answer = await db
      .transaction()
      .setIsolationLevel('repeatable read')
      .execute(async (trx) => {
        const rows = await trx.selectFrom('aml_rules').select(ruleFields).orderBy('code').execute();
        const versions = await activeVersions(trx).select('rule_id as ruleId').execute();
        const active = new Map(versions.map(({ ruleId, ...version }) => [ruleId, version]));
        const { changesWaiting } = await trx
          .selectFrom('aml_rule_versions')
          .select((eb) => eb.fn.countAll<number>().as('changesWaiting'))
          .where('status', '=', 'PENDING_APPROVAL')
          .executeTakeFirstOrThrow();
        return {
          rules: rows.map((rule) => ({ ...rule, activeVersion: active.get(rule.id) ?? null })),
          changesWaiting,
        };
      });
    res.json(answer);
  });

  router.get('/:id/versions', async (req, res) => {
    const id = uuidParam(req.params.id);
    const rule = await db
      .selectFrom('aml_rules')
      .select('id')
      .where('id', '=', id)
      .executeTakeFirst();
    if (!rule) throw ruleNotFound();
    const versions = await db
      .selectFrom('aml_rule_versions')
      .select(versionFields)
      .where('rule_id', '=', id)
      .orderBy('version', 'desc')
      .execute();
    res.json({ versions });
  });

  router.post('/:id/versions', requirePermission('rules.draft'), async (req, res) => {
    const id = uuidParam(req.params.id);
    const { userId } = authOf(req);
    const body = parse(draftSchema, req.body);
    const draft = await db.transaction().execute(async (trx) => {
      const rule = await lockRule(trx, id);
      const params = ruleParameters(rule.code, body.params);
      const active = await activeVersions(trx).where('rule_id', '=', id).executeTakeFirst();
      if (active?.version !== body.baseVersion) throw stale();
      const latest = await trx
        .selectFrom('aml_rule_versions')
        .select('version')
        .where('rule_id', '=', id)
        .orderBy('version', 'desc')
        .limit(1)
        .executeTakeFirstOrThrow();
      const version = await trx
        .insertInto('aml_rule_versions')
        .values({
          rule_id: id,
          version: latest.version + 1,
          base_version: body.baseVersion,
          params: JSON.stringify(params),
          points: body.points,
          floor: body.floor,
          policy: body.policy,
          enabled: body.enabled,
          status: 'DRAFT',
          author_id: userId,
        })
        .returning(versionFields)
        .executeTakeFirstOrThrow();
      await writeAudit(trx, {
        actorId: userId,
        action: 'rule.version_drafted',
        resourceType: 'rule_version',
        resourceId: version.id,
        metadata: { ruleCode: rule.code, version: version.version, baseVersion: body.baseVersion },
        requestId: requestIdOf(req),
      });
      return version;
    });
    res.status(201).json(draft);
  });

  return router;
}

function settings(version: NonNullable<Awaited<ReturnType<typeof lockRuleActivation>>['active']>) {
  const { version: number, params, points, floor, policy, enabled } = version;
  return { version: number, params, points, floor, policy, enabled };
}

export function ruleVersionRoutes(db: Db, tokens: TokenService): Router {
  const router = Router();
  router.use(authenticate(db, tokens), requirePermission('rules.draft'));
  router.post('/:id/submit', async (req, res) => {
    const id = uuidParam(req.params.id);
    const { userId } = authOf(req);
    if (req.body !== undefined) parse(z.strictObject({}), req.body);
    const approval = await db.transaction().execute(async (trx) => {
      const { rule, version, active } = await lockRuleActivation(trx, id);
      if (version.authorId !== userId) {
        throw new AppError(403, 'FORBIDDEN', 'Only the author can submit this draft.');
      }
      if (version.status === 'PENDING_APPROVAL') {
        throw new AppError(409, 'ALREADY_PENDING', 'This version is already awaiting approval.');
      }
      if (version.status !== 'DRAFT' || !active || version.baseVersion !== active.version)
        throw stale();
      const backtestId = await completedBacktest(trx, id, active.id);
      await trx
        .updateTable('aml_rule_versions')
        .set({ status: 'PENDING_APPROVAL' })
        .where('id', '=', id)
        .execute();
      const created = await trx
        .insertInto('approvals')
        .values({
          kind: 'RULE_ACTIVATION',
          resource_id: id,
          requested_by: userId,
          reason: `Activate ${rule.code} v${version.version}.`,
          payload: JSON.stringify({
            ruleId: rule.id,
            ruleCode: rule.code,
            ruleName: rule.name,
            backtestId,
            before: settings(active),
            target: settings(version),
          }),
        })
        .returning(['id', 'status', 'version'])
        .executeTakeFirstOrThrow();
      await writeAudit(trx, {
        actorId: userId,
        action: 'rule.version_submitted',
        resourceType: 'rule_version',
        resourceId: id,
        metadata: {
          ruleCode: rule.code,
          version: version.version,
          approvalId: created.id,
          backtestId,
        },
        requestId: requestIdOf(req),
      });
      return created;
    });
    res.status(202).json(approval);
  });
  return router;
}
