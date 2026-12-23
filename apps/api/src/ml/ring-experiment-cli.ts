import { execFile } from 'node:child_process';
import { access, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { z } from 'zod';
import { RING_DATA_VERSION } from './ring-data';
import {
  countStrengths,
  JOINED_ALERTS,
  LARGE_TRANSFERS,
  makeRingBank,
  reviewBank,
  ringFinder,
  ringsOf,
  scoreBank,
  simpleMethod,
  STRENGTHS,
  summarise,
  type BankScore,
  type ReviewResult,
  type SimpleSettings,
} from './ring-experiment';
import { RING_FINDER_SETTINGS, RING_FINDER_VERSION, type RingFinderSettings } from './ring-finder';

/**
 * `practice` tries many settings on the practice banks and prints how each did. With
 * `--output <file>` it also saves how often a group of each strength was a real ring.
 * `test --output <file>` runs the fixed settings once on new banks and refuses to run again.
 * The plan is in docs/ring-finder-results.md. Never opens a database.
 */
const BANKS = Array.from({ length: 12 }, (_, i) => i + 1);
/** One process per bank, a few at a time, because running the rules takes most of the time. */
const PROCESSES = 4;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { output: { type: 'string' }, bank: { type: 'string' } },
});
const stage = z.enum(['practice', 'test']).parse(positionals[0]);

const nearby: Partial<RingFinderSettings>[] = [
  {},
  ...[45, 75, 90].map((lookBackDays) => ({ lookBackDays })),
  ...[4, 7, 14].map((longestWaitDays) => ({ longestWaitDays })),
  ...[0.75, 0.85].map((leastPassedOn) => ({ leastPassedOn })),
  ...[15, 60].map((habitDays) => ({ habitDays })),
  ...[0.03, 0.1].map((handoverChance) => ({ handoverChance })),
  ...[0.0002, 0.001].map((trailChance) => ({ trailChance })),
  ...[4, 10].map((joinDays) => ({ joinDays })),
  ...[8, 12].map((mostMembers) => ({ mostMembers })),
  ...[0, 2].map((leastStrength) => ({ leastStrength })),
];
const simple: SimpleSettings[] = ([0, 1, 2] as const).flatMap((alertsNeeded) =>
  [30, 60, 90].flatMap((lookBackDays) =>
    [5_000_00, 10_000_00, 20_000_00, 30_000_00, 50_000_00].flatMap((leastPaise) =>
      (['money', 'alert score', 'alert days'] as const).flatMap((rankBy) =>
        [8, 10].map((mostMembers) => ({
          alertsNeeded,
          lookBackDays,
          leastPaise,
          rankBy,
          mostMembers,
        })),
      ),
    ),
  ),
);

if (values.bank) {
  // One bank, in a process of its own. The answer goes back through standard output.
  console.log(JSON.stringify(stage === 'test' ? scoreBank(values.bank) : practise(values.bank)));
} else if (stage === 'practice') {
  const banks = await everyBank<Practice>('rings-dev');
  report(banks);
  const strengths = STRENGTHS.map((from, i) => ({
    from,
    groups: banks.reduce((sum, bank) => sum + bank.strengths[i]!.groups, 0),
    rings: banks.reduce((sum, bank) => sum + bank.strengths[i]!.rings, 0),
  }));
  console.log('How many groups of each strength were real rings.');
  console.table(strengths);
  if (values.output) {
    const result = { finder: RING_FINDER_VERSION, data: RING_DATA_VERSION, strengths };
    await writeFile(values.output, `${JSON.stringify(result, null, 2)}\n`);
  }
} else {
  const output = z.string().min(1).parse(values.output);
  const done = await access(output).then(
    () => true,
    () => false,
  );
  if (done) throw new Error('That result already exists. The final test is run once.');
  const banks = await everyBank<BankScore>('rings-test');
  const result = {
    finder: RING_FINDER_VERSION,
    data: RING_DATA_VERSION,
    settings: {
      finder: RING_FINDER_SETTINGS,
      largeTransfers: LARGE_TRANSFERS,
      joinedAlerts: JOINED_ALERTS,
    },
    ...summarise(banks),
    banks,
  };
  await writeFile(output, `${JSON.stringify(result, null, 2)}\n`, { flag: 'wx' });
  console.log(JSON.stringify({ passed: result.passed, ...result.passMark }));
}

async function everyBank<T>(prefix: string): Promise<T[]> {
  const waiting = BANKS.map((number) => ({ number, seed: `${prefix}-${number}` }));
  const results: T[] = [];
  const run = promisify(execFile);
  await Promise.all(
    Array.from({ length: PROCESSES }, async () => {
      for (let next = waiting.shift(); next; next = waiting.shift()) {
        const { stdout } = await run(
          process.execPath,
          [...process.execArgv, fileURLToPath(import.meta.url), stage, '--bank', next.seed],
          { maxBuffer: 50_000_000 },
        );
        results[next.number - 1] = JSON.parse(stdout) as T;
      }
    }),
  );
  return results;
}

interface Practice {
  rings: ReturnType<typeof ringsOf>;
  strengths: ReturnType<typeof countStrengths>;
  nearby: ReviewResult[];
  simple: ReviewResult[];
}

function practise(seed: string): Practice {
  const bank = makeRingBank(seed);
  return {
    rings: ringsOf(bank),
    strengths: countStrengths(bank),
    nearby: nearby.map((change) =>
      reviewBank(bank, ringFinder({ ...RING_FINDER_SETTINGS, ...change })),
    ),
    simple: simple.map((settings) => reviewBank(bank, simpleMethod(settings))),
  };
}

function report(banks: Practice[]) {
  const rings = banks.reduce((sum, bank) => sum + bank.rings.length, 0);
  const row = (name: string, results: ReviewResult[]) => {
    const sum = (of: (result: ReviewResult) => number) =>
      results.reduce((total, result) => total + of(result), 0);
    const versions: Record<string, string> = {};
    for (const version of ['Fast', 'One lap', 'Slow', 'Small']) {
      const all = banks.flatMap((bank, i) =>
        bank.rings
          .filter((ring) => ring.version === version)
          .map(({ position }) => results[i]!.found.includes(position)),
      );
      versions[version] = `${all.filter(Boolean).length}/${all.length}`;
    }
    return {
      name,
      found: sum(({ found }) => found.length),
      innocent: sum(({ innocent }) => innocent),
      unrelated: sum(({ unrelated }) => unrelated),
      opened: sum(({ opened }) => opened),
      ...versions,
    };
  };
  console.log(`Ring finder, ${rings} rings. The first row is the chosen settings.`);
  console.table(
    nearby.map((change, i) =>
      row(
        JSON.stringify(change),
        banks.map((bank) => bank.nearby[i]!),
      ),
    ),
  );
  const rows = simple.map((settings, i) => ({
    alertsNeeded: settings.alertsNeeded,
    ...row(
      `${settings.lookBackDays} days, ₹${settings.leastPaise / 100}, by ${settings.rankBy}, up to ${settings.mostMembers}`,
      banks.map((bank) => bank.simple[i]!),
    ),
  }));
  console.log(`Simple methods: the best of ${rows.length}, by how many alerts a link needs.`);
  console.table(
    [0, 1, 2].flatMap((alertsNeeded) =>
      rows
        .filter((candidate) => candidate.alertsNeeded === alertsNeeded)
        .sort((a, b) => b.found - a.found || a.innocent - b.innocent)
        .slice(0, 4),
    ),
  );
}
