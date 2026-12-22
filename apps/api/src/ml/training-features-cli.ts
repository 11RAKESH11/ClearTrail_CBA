import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { FEATURE_VERSION } from './daily-features';
import { toCsv, trainingFeatures, type TrainingHistory } from './training-features';

/** Turns `<prefix>.history.json` into `<prefix>.features.csv`. The labels file is never read. */
const { values } = parseArgs({ options: { prefix: { type: 'string' } } });
const prefix = z.string().min(1).parse(values.prefix);
const history = JSON.parse(await readFile(`${prefix}.history.json`, 'utf8')) as TrainingHistory;
const rows = trainingFeatures(history);
await writeFile(`${prefix}.features.csv`, toCsv(rows), { flag: 'wx' });
console.log(JSON.stringify({ featureVersion: FEATURE_VERSION, rows: rows.length }));
