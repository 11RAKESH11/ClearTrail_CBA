import { createHash } from 'node:crypto';
import { open, unlink } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { hashPassword } from '../auth/passwords';
import { loadConfig } from '../config';
import { createDb } from '../db/database';
import { migrateToLatest } from '../db/migrate';
import { generateDataset, SIMULATION_TYPOLOGIES } from './dataset';
import { loadDataset } from './load';

const { values } = parseArgs({
  options: {
    seed: { type: 'string', default: 'cleartrail-demo' },
    customers: { type: 'string' },
    transactions: { type: 'string' },
    instances: { type: 'string', default: '20' },
    typologies: { type: 'string' },
    labels: { type: 'string' },
  },
});
const input = z
  .object({
    seed: z.string().trim().min(1).max(100),
    customers: z.coerce.number().int().min(1).max(2_000).optional(),
    transactions: z.coerce.number().int().min(0).max(350_000).optional(),
    instances: z.coerce.number().int().min(1).max(40),
    typologies: z
      .string()
      .transform((value) => value.split(',').map((code) => code.trim()))
      .pipe(
        z
          .array(
            z.enum(Object.keys(SIMULATION_TYPOLOGIES) as (keyof typeof SIMULATION_TYPOLOGIES)[]),
          )
          .min(1)
          .refine((codes) => new Set(codes).size === codes.length, 'Choose each typology once.'),
      )
      .optional(),
    labels: z.string().min(1),
  })
  .parse(values);
const config = loadConfig();
if (config.NODE_ENV === 'production' || !config.DEMO_PASSWORD) {
  throw new Error(
    'Synthetic loading requires a demonstration environment and configured DEMO_PASSWORD.',
  );
}
const dataset = generateDataset({ ...input, normalTransactions: input.transactions });
const labelText = JSON.stringify(dataset.labels, null, 2) + '\n';
const labelHash = createHash('sha256').update(labelText).digest('hex');
const db = createDb(config.DATABASE_URL);
let labelCreated = false;
try {
  const file = await open(input.labels, 'wx');
  labelCreated = true;
  let closed = false;
  try {
    await migrateToLatest(db);
    const passwordHash = await hashPassword(config.DEMO_PASSWORD);
    await db.transaction().execute(async (trx) => {
      await loadDataset(trx, dataset, passwordHash, labelHash);
      await file.writeFile(labelText, 'utf8');
      await file.sync();
      await file.close();
      closed = true;
    });
  } finally {
    if (!closed) await file.close();
  }
  console.log(
    JSON.stringify({
      customers: dataset.customers.length,
      accounts: dataset.customers.reduce((total, customer) => total + customer.accounts.length, 0),
      transactions: dataset.transactions.length,
      labelHash,
    }),
  );
} catch (err) {
  if (labelCreated) await unlink(input.labels);
  console.error(
    err instanceof Error &&
      ['Synthetic loading requires an empty demonstration database.'].includes(err.message)
      ? err.message
      : 'Synthetic loading failed. The dataset transaction was rolled back.',
  );
  process.exitCode = 1;
} finally {
  await db.destroy();
}
