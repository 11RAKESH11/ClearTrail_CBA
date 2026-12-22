import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { generateTrainingData } from './training-data';

/** Writes one synthetic history file and one separate answer file. Never touches a database. */
const { values } = parseArgs({
  options: {
    seed: { type: 'string' },
    prefix: { type: 'string' },
    customers: { type: 'string', default: '600' },
    instances: { type: 'string', default: '12' },
  },
});
const { prefix, ...config } = z
  .object({
    seed: z.string().min(1).max(100),
    prefix: z.string().min(1),
    customers: z.coerce.number().int().max(3_000),
    instances: z.coerce.number().int().min(1).max(60),
  })
  .parse(values);
const { customers, transactions, labels } = generateTrainingData(config);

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
console.log(
  JSON.stringify({
    customers: customers.length,
    transactions: transactions.length,
    suspicious: labels.scenarios.length,
    lookAlikes: labels.lookAlikes.length,
  }),
);
