import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { toCsv, type TrainingHistory } from './training-features';
import { trainingRuleScores } from './training-rules';

/** Scores `<prefix>.history.json` with the nine rules and writes `<prefix>.rules.csv`. */
const { values } = parseArgs({
  options: { prefix: { type: 'string' }, from: { type: 'string', default: '2026-05-01' } },
});
const { prefix, from } = z.object({ prefix: z.string().min(1), from: z.iso.date() }).parse(values);
const history = JSON.parse(await readFile(`${prefix}.history.json`, 'utf8')) as TrainingHistory;
const rows = trainingRuleScores(history, from);
await writeFile(`${prefix}.rules.csv`, toCsv(rows), { flag: 'wx' });
console.log(JSON.stringify({ customerDaysMatched: rows.length }));
