import { RULE_CATALOGUE, type RuleCode, type RuleVersion } from '@cleartrail/core';
import type { Db, Executor } from '../db/database';

export async function seedDefaultRules(db: Db) {
  await db.transaction().execute(async (trx) => {
    await trx
      .insertInto('aml_rules')
      .values(
        RULE_CATALOGUE.map((rule) => ({
          code: rule.code,
          name: rule.name,
          description: rule.description,
          checklist: JSON.stringify(rule.checklist),
        })),
      )
      .onConflict((conflict) => conflict.column('code').doNothing())
      .execute();
    const rules = await trx.selectFrom('aml_rules').select(['id', 'code']).execute();
    const ruleIds = new Map(rules.map(({ id, code }) => [code, id]));
    await trx
      .insertInto('aml_rule_versions')
      .values(
        RULE_CATALOGUE.map((rule) => {
          const ruleId = ruleIds.get(rule.code);
          if (!ruleId) throw new Error('Could not seed rule catalogue');
          return {
            rule_id: ruleId,
            version: 1,
            params: JSON.stringify(rule.params),
            points: rule.points,
            floor: rule.floor,
            policy: rule.policy,
            enabled: rule.enabled,
            status: 'ACTIVE' as const,
          };
        }),
      )
      .onConflict((conflict) => conflict.columns(['rule_id', 'version']).doNothing())
      .execute();
  });
}

export async function loadActiveRules(db: Executor): Promise<RuleVersion[]> {
  const versions = await db
    .selectFrom('aml_rule_versions as version')
    .innerJoin('aml_rules as rule', 'rule.id', 'version.rule_id')
    .select([
      'rule.code',
      'version.id as versionId',
      'version.version',
      'version.params',
      'version.points',
      'version.floor',
      'version.policy',
      'version.enabled',
    ])
    .where('version.status', '=', 'ACTIVE')
    .orderBy('rule.code')
    .execute();
  return versions.map((version) => ({ ...version, code: version.code as RuleCode }));
}
