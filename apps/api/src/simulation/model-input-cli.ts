import { unlink, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { generateDataset } from './dataset';

const { values } = parseArgs({
  options: {
    seed: { type: 'string' },
    prefix: { type: 'string' },
    transactions: { type: 'string', default: '10000' },
  },
});
const { seed, prefix, transactions } = z
  .object({
    seed: z.string().min(1).max(100),
    prefix: z.string().min(1),
    transactions: z.coerce.number().int().min(100).max(50_000),
  })
  .parse(values);
const generated = generateDataset({
  seed,
  customers: 60,
  normalTransactions: transactions,
  instances: 20,
});
const owners = Object.fromEntries(
  generated.customers.flatMap(({ accounts, id }) => accounts.map((account) => [account, id])),
);
const history = {
  schema: 'cleartrail-model-postings-v1',
  generatorVersion: generated.labels.version,
  seed,
  owners,
  transactions: generated.transactions,
};
const historyFile = `${prefix}.history.json`;
await writeFile(historyFile, JSON.stringify(history), { flag: 'wx' });
try {
  await writeFile(`${prefix}.labels.json`, JSON.stringify(generated.labels), { flag: 'wx' });
} catch (error) {
  await unlink(historyFile);
  throw error;
}
