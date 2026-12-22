import { istDay } from '@cleartrail/core';
import type { Db } from '../db/database';
import { processBacktest } from '../monitoring/backtests';
import { seededRandom, type Bank, type OutsidePayee } from './bank';
import type { Office } from './office';
import { PEOPLE, type PersonKey } from './people';

const MINUTE = 60_000;
const DAY = 86_400_000;
const IST_OFFSET = 19_800_000;

export interface Step {
  at: number;
  run: () => Promise<unknown>;
}

/** Billers give each customer their own payment account, so bills do not link customers. */
const biller = (name: string, code: number) => (customer: number) => ({
  name,
  accountNumber: `70${code}${String(customer + 1).padStart(6, '0')}`,
});
const POWER = biller('City Power Supply', 11);
const MOBILE = biller('Metro Mobile Bills', 12);
const GROCER = biller('Fresh Basket Stores', 13);
const LANDLORD = biller('Greenview Rentals', 14);
const SUPPLIER = biller('Unity Wholesale Supply', 15);
const BUILDER = { name: 'Lakeside Homes Builder', accountNumber: '700100200305' };
const VOUCHERS = { name: 'QuickCard Vouchers', accountNumber: '700100200307' };
const HOLDINGS = { name: 'V S Holdings', accountNumber: '700100200308' };
const EXPORTS = { name: 'Bluewave Exports', accountNumber: '700100200309' };

const TEAM: PersonKey[] = [
  'ishaan',
  'farhan',
  'mohit',
  'ritu',
  'joel',
  'pooja',
  'neha',
  'yusuf',
  'divya',
  'geeta',
];

/** Customers under investigation keep to themselves, which keeps their networks readable. */
const LONERS: PersonKey[] = [
  'vikram',
  'nikhil',
  'tanvi',
  'sneha',
  'deepak',
  'rohan',
  'priya',
  'karan',
];

/** Ninety days of everyday banking plus the cases an investigator would work through. */
export function planStory(db: Db, bank: Bank, office: Office, finish: number): Step[] {
  const steps: Step[] = [];
  const midnight = istDay(finish) * DAY - IST_OFFSET;
  const at = (daysAgo: number, hour: number, minute = 0) =>
    midnight - daysAgo * DAY + (hour * 60 + minute) * MINUTE;
  const date = (time: number) => new Date(time + IST_OFFSET).toISOString().slice(0, 10);
  const step = (time: number, run: Step['run']) => steps.push({ at: time, run });
  const random = seededRandom('cleartrail-demo-story');
  const between = (low: number, high: number) => low + Math.floor(random() * (high - low + 1));
  const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)]!;
  // Values such as case identifiers are created while earlier steps run.
  const made = new Map<string, string>();
  const get = (name: string) => {
    const value = made.get(name);
    if (!value) throw new Error(`Demonstration step order is wrong: ${name}`);
    return value;
  };
  const keep = async (name: string, value: Promise<string>) => made.set(name, await value);

  const people = Object.keys(PEOPLE) as PersonKey[];
  for (const [index, key] of people.entries()) {
    const person = PEOPLE[key];
    step(at(person.openedDaysAgo, 10, index), () => bank.addCustomer(key, index));
    for (const [n, amount] of person.opening.entries()) {
      step(at(person.openedDaysAgo - 1 - n, 11, index), () => bank.cash(key, 'DEPOSIT', amount));
    }
    everyday(key, index);
  }

  function everyday(key: PersonKey, index: number) {
    const person = PEOPLE[key];
    const friends = TEAM.filter((friend) => friend !== key);
    if (person.salary) {
      for (const month of [88, 58, 28]) {
        step(at(month, 9, index), () => bank.salary(key, person.salary!));
        const rent = Math.round((person.salary * 0.22) / 500) * 500;
        step(at(month - 2, 10, 20 + index), () =>
          bank.transfer(key, LANDLORD(index), rent, 'BILLS'),
        );
      }
    }
    if (person.takings) {
      for (let day = 87; day > 3; day -= 7) {
        const amount = Math.round((person.takings * between(80, 115)) / 100 / 100) * 100;
        step(at(day, 16, index), () => bank.cash(key, 'DEPOSIT', amount));
        const stock = Math.round((amount * between(40, 55)) / 100 / 100) * 100;
        step(at(day - 2, 11, 30 + index), () =>
          bank.transfer(key, SUPPLIER(index), stock, 'BILLS'),
        );
      }
    }
    for (let day = 86; day >= 1; day -= 1) {
      if (random() >= person.activity) continue;
      const minute = between(0, 59);
      const hour = between(12, 20);
      const kind = random();
      // Skip an ordinary payment that the account could not make.
      const spend = (time: number, amount: number, run: Step['run']) =>
        step(time, async () => {
          if (await bank.canSpend(key, amount)) await run();
        });
      if (kind < 0.12) {
        const amount = between(2, 8) * 500;
        spend(at(day, between(10, 15), minute), amount, () => bank.cash(key, 'WITHDRAWAL', amount));
        continue;
      }
      const [payee, amount, purpose]: [OutsidePayee | PersonKey, number, 'BILLS' | 'FAMILY'] =
        kind < 0.5
          ? [GROCER(index), between(250, 1_900), 'BILLS']
          : kind < 0.65
            ? [POWER(index), between(700, 2_400), 'BILLS']
            : kind < 0.78 || LONERS.includes(key)
              ? [MOBILE(index), between(199, 999), 'BILLS']
              : [pick(friends), between(300, 2_500), 'FAMILY'];
      spend(at(day, hour, minute), amount, () => bank.transfer(key, payee, amount, purpose));
    }
  }

  // CT-1: a student account passes a large deposit straight on.
  step(at(29, 11, 5), () => keep('vikramIn', bank.cash('vikram', 'DEPOSIT', 240_000)));
  step(at(29, 12, 40), () =>
    keep('vikramOut', bank.transfer('vikram', HOLDINGS, 120_000, 'OTHER')),
  );
  step(at(29, 13, 25), () => bank.transfer('vikram', 'nikhil', 85_000, 'OTHER'));
  step(at(29, 15, 10), () => office.claim('meera', 'vikram'));
  step(at(29, 15, 40), () =>
    keep(
      'vikramCase',
      office.openCase(
        'meera',
        'vikram',
        'Student account received ₹2,40,000 in cash and sent on most of it within three hours. The declared monthly turnover is ₹15,000.',
      ),
    ),
  );
  step(at(28, 10, 15), () =>
    office.pin('meera', get('vikramCase'), {
      sourceType: 'TRANSACTION',
      sourceId: get('vikramIn'),
    }),
  );
  step(at(28, 10, 25), () =>
    office.pin('meera', get('vikramCase'), {
      sourceType: 'TRANSACTION',
      sourceId: get('vikramOut'),
    }),
  );
  step(at(28, 11, 0), () =>
    office.restrict(
      'meera',
      'vikram',
      'DEBIT',
      'Prevent further outgoing payments while the source of the cash is reviewed.',
      get('vikramCase'),
    ),
  );
  step(at(28, 12, 30), () =>
    office.decide(
      'ACCOUNT_RESTRICTION',
      bank.accountId('vikram'),
      'The evidence supports a temporary stop on outgoing payments.',
    ),
  );
  step(at(27, 14, 0), () =>
    office.note(
      'meera',
      get('vikramCase'),
      'The customer could not explain who deposited the cash and did not know the people paid. The pattern fits a mule account.',
    ),
  );
  step(at(26, 11, 0), () =>
    office.proposeClosure(
      'meera',
      get('vikramCase'),
      'SUSPICIOUS_SIMULATED',
      'Cash far above the declared income was passed on within hours to unrelated people, with no reasonable explanation.',
    ),
  );
  step(at(26, 15, 30), () =>
    office.decide(
      'CASE_CLOSURE',
      get('vikramCase'),
      'Agreed. The evidence supports the outcome and the freeze stays in place.',
    ),
  );

  // A property payment that turns out to be genuine.
  step(at(48, 11, 20), () => bank.transfer('suresh', BUILDER, 1_400_000, 'OTHER'));
  step(at(48, 14, 0), () => office.claim('arjun', 'suresh'));
  step(at(47, 11, 0), async () => {
    made.set(
      'sureshAlert',
      await office.dispose(
        'arjun',
        'suresh',
        'FALSE_POSITIVE',
        'Payment to a registered builder. The sale agreement matches the amount and the savings had been held for ten months.',
      ),
    );
  });
  step(at(47, 16, 0), () =>
    office.decide(
      'ALERT_DISPOSITION',
      get('sureshAlert'),
      'Agreed. The property papers explain the payment.',
    ),
  );

  // A pension account wakes up after nine months.
  step(at(23, 12, 10), () => bank.cash('harish', 'DEPOSIT', 150_000));
  step(at(23, 15, 0), () => office.claim('arjun', 'harish'));
  step(at(21, 12, 0), () =>
    office.dispose(
      'arjun',
      'harish',
      'INCONCLUSIVE',
      'The customer says a relative repaid a loan but has no papers. No further movement was seen. Review again if activity continues.',
    ),
  );

  // CT-2: deposits kept just under ₹10,00,000.
  for (const [n, [day, amount]] of (
    [
      [22, 950_000],
      [20, 940_000],
      [18, 965_000],
    ] as const
  ).entries()) {
    step(at(day, 11, 15 + n * 10), () =>
      keep(`nikhil${n}`, bank.cash('nikhil', 'DEPOSIT', amount)),
    );
  }
  step(at(18, 14, 0), () => office.claim('meera', 'nikhil'));
  step(at(18, 14, 30), () =>
    keep(
      'nikhilCase',
      office.openCase(
        'meera',
        'nikhil',
        'Three cash deposits between ₹9,40,000 and ₹9,65,000 in five days, each just below the ₹10,00,000 limit. The customer also received money from the account in case CT-1.',
      ),
    ),
  );
  for (const n of [0, 1, 2]) {
    step(at(17, 10, 10 + n * 5), () =>
      office.pin('meera', get('nikhilCase'), {
        sourceType: 'TRANSACTION',
        sourceId: get(`nikhil${n}`),
      }),
    );
  }
  step(at(17, 11, 30), () =>
    office.restrict(
      'meera',
      'nikhil',
      'FULL',
      'Hold the full balance while the repeated deposits below the limit are investigated.',
      get('nikhilCase'),
    ),
  );
  step(at(17, 12, 45), () =>
    office.decide(
      'ACCOUNT_RESTRICTION',
      bank.accountId('nikhil'),
      'Three deposits in the same band within a week justify a full freeze.',
    ),
  );
  step(at(16, 15, 0), () =>
    office.note(
      'meera',
      get('nikhilCase'),
      'The shop sales records show about ₹4,00,000 a month, far below the ₹28,55,000 deposited in five days.',
    ),
  );
  step(at(14, 11, 0), () =>
    office.proposeClosure(
      'meera',
      get('nikhilCase'),
      'SUSPICIOUS_SIMULATED',
      'The amounts and timing show deposits split to stay under the limit, and business records do not support them.',
    ),
  );
  step(at(14, 16, 10), () =>
    office.decide(
      'CASE_CLOSURE',
      get('nikhilCase'),
      'Agreed. The deposits were split and the business records do not explain them.',
    ),
  );

  // A shop pays in its takings as separate receipts.
  for (let n = 0; n < 6; n += 1) {
    step(at(25, 17, 10) + n * 90_000, () => bank.cash('lakshmi', 'DEPOSIT', 6_200 + n * 450));
  }
  step(at(24, 11, 0), () => office.claim('arjun', 'lakshmi'));
  step(at(24, 11, 40), () =>
    office.dispose(
      'arjun',
      'lakshmi',
      'FALSE_POSITIVE',
      'Festival week takings from six counters, paid in one after another. The till reports match every deposit.',
    ),
  );

  // A workshop owner pays wages on one day.
  for (const [n, worker] of TEAM.entries()) {
    step(at(19, 10, 5 + n * 13), () => bank.transfer('imran', worker, 4_000 + n * 100, 'OTHER'));
  }
  step(at(19, 15, 0), () => office.claim('meera', 'imran'));
  step(at(18, 11, 0), () =>
    office.dispose(
      'meera',
      'imran',
      'FALSE_POSITIVE',
      'Monthly bonus payments to ten workshop staff. The names and amounts match the wage register.',
    ),
  );

  // CT-3: a salary account is emptied in minutes. The closure waits for the supervisor.
  for (let n = 0; n < 6; n += 1) {
    step(at(8, 21, 4) + n * 70_000, () =>
      keep(`tanvi${n}`, bank.transfer('tanvi', VOUCHERS, 18_500, 'OTHER')),
    );
  }
  step(at(7, 9, 30), () => office.claim('arjun', 'tanvi'));
  step(at(7, 9, 50), () =>
    keep(
      'tanviCase',
      office.openCase(
        'arjun',
        'tanvi',
        'Six payments of ₹18,500 to a new voucher seller in six minutes at night. The customer normally makes a few small payments a week.',
      ),
    ),
  );
  step(at(7, 10, 5), () =>
    office.restrict(
      'arjun',
      'tanvi',
      'DEBIT',
      'Protect the remaining balance. The payments do not look like the customer’s own.',
      get('tanviCase'),
    ),
  );
  step(at(7, 10, 40), () =>
    office.decide(
      'ACCOUNT_RESTRICTION',
      bank.accountId('tanvi'),
      'Protecting the customer is the priority while this is checked.',
    ),
  );
  for (const n of [0, 5]) {
    step(at(6, 11, n), () =>
      office.pin('arjun', get('tanviCase'), {
        sourceType: 'TRANSACTION',
        sourceId: get(`tanvi${n}`),
      }),
    );
  }
  step(at(5, 12, 0), () =>
    office.note(
      'arjun',
      get('tanviCase'),
      'The customer says a caller pretending to be from the bank asked for the sign-in details that evening. The payments were not the customer’s own.',
    ),
  );
  step(at(1, 11, 30), () =>
    office.proposeClosure(
      'arjun',
      get('tanviCase'),
      'SUSPICIOUS_SIMULATED',
      'The payments match an account takeover. The customer confirms sharing sign-in details with a caller shortly before.',
    ),
  );

  // Deposits far above a student's declared income, still in review.
  step(at(9, 13, 10), () => bank.cash('sneha', 'DEPOSIT', 70_000));
  step(at(4, 12, 25), () => bank.cash('sneha', 'DEPOSIT', 55_000));
  step(at(4, 16, 0), () => office.claim('arjun', 'sneha'));

  // CT-4: money moves in a circle between three new accounts.
  step(at(9, 11, 45), () => bank.cash('rohan', 'DEPOSIT', 650_000));
  const ring = [
    ['rohan', 'priya'],
    ['priya', 'karan'],
    ['karan', 'rohan'],
  ] as const;
  const ringRound = (day: number, name: string, amounts: readonly number[]) => {
    for (const [n, [from, to]] of ring.entries()) {
      step(at(day, 10 + n, 5 + n * 13), () =>
        keep(`${name}${n}`, bank.transfer(from, to, amounts[n]!, 'OTHER')),
      );
    }
  };
  ringRound(5, 'first', [400_000, 385_000, 370_000]);
  step(at(5, 14, 30), () => office.claim('meera', 'karan'));
  step(at(5, 15, 0), () =>
    keep(
      'karanCase',
      office.openCase(
        'meera',
        'karan',
        'Money left Rohan Malhotra, passed through Priya Deshmukh and Karan Oberoi, and came back to Rohan within three hours. About ₹15,000 dropped out at each stop.',
      ),
    ),
  );
  step(at(5, 15, 20), () =>
    office.pin('meera', get('karanCase'), {
      sourceType: 'NETWORK',
      sourceId: bank.accountId('karan'),
      from: date(at(10, 0)),
      to: date(at(5, 0)),
      depth: 2,
    }),
  );
  step(at(4, 11, 0), () =>
    office.note(
      'meera',
      get('karanCase'),
      'Priya and Karan opened their accounts three days apart and have little everyday activity. Watching for a second round.',
    ),
  );
  for (const [n, key] of (['rohan', 'priya', 'karan'] as const).entries()) {
    step(at(n < 2 ? 4 : 3, 16, 10 + n * 7), () =>
      bank.transfer(key, EXPORTS, 6_400 + n * 300, 'OTHER'),
    );
  }
  ringRound(2, 'second', [550_000, 530_000, 510_000]);
  step(at(2, 14, 0), () =>
    office.pin('meera', get('karanCase'), {
      sourceType: 'TRANSACTION',
      sourceId: get('second2'),
    }),
  );
  step(at(2, 14, 20), () =>
    office.note(
      'meera',
      get('karanCase'),
      'A second, larger round of ₹5,50,000 followed the same path today. All three customers also pay the same outside company, Bluewave Exports. Asking for a freeze before a third round.',
    ),
  );
  step(at(2, 14, 40), () =>
    office.restrict(
      'meera',
      'karan',
      'DEBIT',
      'The same circular movement has now happened twice in three days. Stop outgoing payments before it repeats.',
      get('karanCase'),
    ),
  );

  // Another property payment, waiting for a second person to agree.
  step(at(3, 11, 35), () => bank.transfer('anand', BUILDER, 1_250_000, 'OTHER'));
  step(at(3, 15, 0), () => office.claim('arjun', 'anand'));
  step(at(1, 12, 15), () =>
    office.dispose(
      'arjun',
      'anand',
      'FALSE_POSITIVE',
      'Second stage payment on a flat. The builder’s demand letter matches the amount and the savings are long held.',
    ),
  );

  // New, unclaimed work from yesterday and today.
  for (const [n, sender] of [...TEAM, 'sameer' as const].entries()) {
    step(at(1, 13, 5 + n * 17), () => bank.transfer(sender, 'deepak', 8_500 + n * 350, 'OTHER'));
  }
  step(at(1, 17, 30), () => bank.transfer('deepak', EXPORTS, 95_000, 'OTHER'));
  step(finish - 95 * MINUTE, () => bank.cash('meenakshi', 'DEPOSIT', 1_150_000));

  // A stricter high-value limit waits for approval, with its backtest.
  step(at(1, 15, 45), async () => {
    const rule = await db
      .selectFrom('aml_rules')
      .innerJoin('aml_rule_versions as version', 'version.rule_id', 'aml_rules.id')
      .select(['aml_rules.id', 'version.points', 'version.floor', 'version.policy'])
      .where('aml_rules.code', '=', 'R01')
      .executeTakeFirstOrThrow();
    const draft = await office.act('admin', `/rules/${rule.id}/versions`, {
      params: { amountThresholdPaise: 80_000_000 },
      points: rule.points,
      floor: rule.floor,
      policy: rule.policy,
      enabled: true,
      baseVersion: 1,
    });
    await office.act('admin', '/backtests', {
      from: date(at(60, 0)),
      to: date(at(1, 0)),
      versionIds: [draft.id],
    });
    await processBacktest(db);
    await office.act('admin', `/rule-versions/${draft.id}/submit`);
  });

  return steps.sort((a, b) => a.at - b.at);
}
