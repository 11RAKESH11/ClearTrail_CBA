import { PAYMENT_WARNING_SETTINGS, type PaymentWarningSettings } from '@cleartrail/core';
import { access, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { forEachBank } from './each-bank';
import { MODEL_VERSION } from './model-version';
import {
  makeWarningBank,
  measure,
  modelRule,
  onlyLargest,
  RULES,
  summarise,
  warningWith,
  type WarningBank,
  type WarningResult,
  type WarningRule,
} from './payment-warning-experiment';
import { SCAM_DATA_VERSION } from './scam-data';

/**
 * `practice` tries other settings on the practice banks and prints how each did.
 * `test --output <file>` runs the fixed settings once on new banks and refuses to run again.
 * The plan and the results are in docs/payment-warnings.md. Never opens a database.
 */
const PRACTICE_BANKS = 8;
const TEST_BANKS = 12;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { output: { type: 'string' }, bank: { type: 'string' } },
});
const stage = z.enum(['practice', 'test']).parse(positionals[0]);

const nearby: Partial<PaymentWarningSettings>[] = [
  ...[0.1, 0.15, 0.2, 0.3].map((incomeShare) => ({ incomeShare })),
  ...[1_000_00, 3_000_00].map((lowestLimitPaise) => ({ lowestLimitPaise })),
  ...[7_500_00, 15_000_00, 20_000_00].map((highestLimitPaise) => ({ highestLimitPaise })),
  ...[1, 3, 14].map((recentDays) => ({ recentDays })),
  ...[5, 20].map((knownPayeeTimes) => ({ knownPayeeTimes })),
];
const practiceRules: Record<string, WarningRule> = {
  ...RULES,
  onlyLargest,
  ...Object.fromEntries(nearby.map((change) => [JSON.stringify(change), warningWith(change)])),
  ...Object.fromEntries([60, 80, 90].map((from) => [`model from ${from}`, modelRule(from)])),
};
/** For scammers who first ask for a small payment and wait: with and without the rule for them. */
const patientRules = {
  chosen: RULES.chosen,
  newPayeesOnly: warningWith({ knownPayeeTimes: Infinity }),
};

type Results = Record<string, WarningResult>;
interface BankResults {
  usual: Results;
  patient: Results;
}
const tryAll = (bank: WarningBank, rules: Record<string, WarningRule>): Results =>
  Object.fromEntries(Object.entries(rules).map(([name, rule]) => [name, measure(bank, rule)]));

if (values.bank) {
  // One bank, in a process of its own. The answer goes back through standard output.
  const results: BankResults = {
    usual: tryAll(makeWarningBank({ seed: values.bank }), stage === 'test' ? RULES : practiceRules),
    patient: tryAll(makeWarningBank({ seed: values.bank, patient: true }), patientRules),
  };
  console.log(JSON.stringify(results));
} else if (stage === 'practice') {
  const banks = await everyBank('scams-dev', PRACTICE_BANKS);
  print(addUp(banks.map(({ usual }) => usual)));
  console.log('Scammers who first ask for a small payment and wait more than a week:');
  print(addUp(banks.map(({ patient }) => patient)));
} else {
  const output = z.string().min(1).parse(values.output);
  const done = await access(output).then(
    () => true,
    () => false,
  );
  if (done) throw new Error('That result already exists. The final test is run once.');
  const banks = await everyBank('scams-test', TEST_BANKS);
  const rules = addUp(banks.map(({ usual }) => usual));
  const patient = addUp(banks.map(({ patient: results }) => results));
  const chosen = rules.chosen!;
  const passMark = {
    atMostFourWarningsAYear: chosen.warningsPerYear <= 4,
    warnsFiveInSixScams: chosen.scamsWarned >= 5 / 6,
    protectsSmallIncomes: chosen.smallIncomeLossAfterWarning >= 0.7,
    warnsMoreScamsThanTheModel: chosen.scamsWarned > rules.model!.scamsWarned,
    warnsMostPatientScams: patient.chosen!.scamsWarned >= 0.75,
  };
  const result = {
    data: SCAM_DATA_VERSION,
    model: MODEL_VERSION,
    settings: PAYMENT_WARNING_SETTINGS,
    passed: Object.values(passMark).every(Boolean),
    passMark,
    rules,
    patient,
    banks: banks.map(({ usual }) => summarise([usual.chosen!])),
  };
  await writeFile(output, `${JSON.stringify(result, null, 2)}\n`, { flag: 'wx' });
  console.log(JSON.stringify({ passed: result.passed, ...passMark }));
}

function everyBank(prefix: string, count: number) {
  return forEachBank<BankResults>(
    fileURLToPath(import.meta.url),
    [stage],
    Array.from({ length: count }, (_, i) => `${prefix}-${i + 1}`),
  );
}

function addUp(banks: Results[]) {
  return Object.fromEntries(
    Object.keys(banks[0]!).map((rule) => [rule, summarise(banks.map((bank) => bank[rule]!))]),
  );
}

function print(rules: ReturnType<typeof addUp>) {
  console.table(
    Object.fromEntries(
      Object.entries(rules).map(([rule, { warnedByKind: _, ...numbers }]) => [
        rule,
        Object.fromEntries(
          Object.entries(numbers).map(([name, value]) => [name, Math.round(value * 100) / 100]),
        ),
      ]),
    ),
  );
}
