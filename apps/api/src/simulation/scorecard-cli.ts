import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { loadConfig } from '../config';
import { createDb } from '../db/database';
import {
  buildScorecard,
  coverageScorecardSchema,
  datasetLabelSchema,
  saveCoverage,
} from './scorecard';

const { values } = parseArgs({
  options: {
    labels: { type: 'string' },
    'coverage-out': { type: 'string' },
    'import-coverage': { type: 'string' },
  },
});
const labelsPath = values.labels;
const importPath = values['import-coverage'];
const exportPath = values['coverage-out'];
if (Boolean(labelsPath) === Boolean(importPath) || (importPath && exportPath)) {
  throw new Error(
    'Supply --labels to score a dataset or --import-coverage to load an aggregate report.',
  );
}
const config = loadConfig();
if (config.NODE_ENV === 'production')
  throw new Error('Scorecards require a demonstration environment.');
const db = createDb(config.DATABASE_URL);
try {
  if (importPath) {
    const aggregate = coverageScorecardSchema.parse(JSON.parse(await readFile(importPath, 'utf8')));
    await saveCoverage(db, aggregate);
    console.log(
      JSON.stringify({ imported: aggregate.labelHash, coverageRows: aggregate.rows.length }),
    );
  } else if (labelsPath) {
    const text = await readFile(labelsPath, 'utf8');
    const labels = datasetLabelSchema.parse(JSON.parse(text));
    const hash = createHash('sha256').update(text).digest('hex');
    const { misses, ...aggregate } = await buildScorecard(db, labels, hash);
    if (exportPath)
      await writeFile(exportPath, JSON.stringify(aggregate, null, 2) + '\n', { flag: 'wx' });
    console.log(JSON.stringify({ ...aggregate, misses }, null, 2));
  }
} finally {
  await db.destroy();
}
