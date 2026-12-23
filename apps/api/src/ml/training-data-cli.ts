import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { generateRingData, type LabelledGroup } from './ring-data';
import { generateTrainingData } from './training-data';

/**
 * Writes one synthetic history file and one separate answer file. Never touches a database.
 * Add --rings for a bank that also has fraud rings and innocent groups.
 */
const { values } = parseArgs({
  options: {
    seed: { type: 'string' },
    prefix: { type: 'string' },
    rings: { type: 'boolean', default: false },
    customers: { type: 'string' },
    instances: { type: 'string' },
  },
});
const { prefix, rings, ...config } = z
  .object({
    seed: z.string().min(1).max(100),
    prefix: z.string().min(1),
    rings: z.boolean(),
    customers: z.coerce.number().int().max(3_000).optional(),
    instances: z.coerce.number().int().min(1).max(60).optional(),
  })
  .parse(values);
const { customers, transactions, labels } = rings
  ? generateRingData(config)
  : generateTrainingData(config);

await mkdir(dirname(prefix), { recursive: true });
const historyFile = `${prefix}.history.json`;
await writeFile(
  historyFile,
  JSON.stringify({
    schema: 'cleartrail-model-postings-v1',
    generatorVersion: labels.version,
    seed: labels.seed,
    owners: Object.fromEntries(
      customers.flatMap(({ accounts, id }) => accounts.map((account) => [account, id])),
    ),
    profiles: Object.fromEntries(
      customers.map(({ id, occupation, declaredMonthlyTurnoverPaise, accountOpenedAt }) => [
        id,
        { occupation, declaredMonthlyTurnoverPaise, accountOpenedAt },
      ]),
    ),
    transactions,
  }),
  { flag: 'wx' },
);
try {
  await writeFile(`${prefix}.labels.json`, JSON.stringify(labels), { flag: 'wx' });
} catch (error) {
  await unlink(historyFile);
  throw error;
}
const groups = 'groups' in labels ? (labels.groups as LabelledGroup[]) : undefined;
console.log(
  JSON.stringify({
    customers: customers.length,
    transactions: transactions.length,
    suspicious: labels.scenarios.length,
    lookAlikes: labels.lookAlikes.length,
    ...(groups && {
      rings: groups.filter(({ ring }) => ring).length,
      innocentGroups: groups.filter(({ ring }) => !ring).length,
    }),
  }),
);
