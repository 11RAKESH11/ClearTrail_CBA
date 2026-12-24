import {
  istDay,
  type MonitoringTransaction,
  type OccupationCode,
  type TransactionType,
} from '@cleartrail/core';
import { buildDailyFeatures } from './daily-features';
import { featureColumns } from './feature-columns';
import { RING_DATA_VERSION } from './ring-data';
import { SCAM_DATA_VERSION } from './scam-data';
import { TRAINING_DATA_VERSION, TRAINING_START } from './training-data';

export interface TrainingHistory {
  generatorVersion: string;
  owners: Record<string, string>;
  profiles: Record<
    string,
    {
      occupation: OccupationCode;
      declaredMonthlyTurnoverPaise: number;
      accountOpenedAt: number;
    }
  >;
  transactions: {
    id: string;
    at: number;
    amountPaise: number;
    source: string;
    target: string;
    type: TransactionType;
    payroll?: true;
    externalAccount?: string;
  }[];
}

/** Rebuilds each customer's history in the form the rules and the pipeline read. */
export function trainingHistories({
  generatorVersion,
  owners,
  transactions,
}: TrainingHistory): Map<string, MonitoringTransaction[]> {
  const versions = [TRAINING_DATA_VERSION, RING_DATA_VERSION, SCAM_DATA_VERSION];
  if (!versions.includes(generatorVersion)) {
    throw new Error(`Expected training data version ${versions.join(' or ')}.`);
  }
  const histories = new Map<string, MonitoringTransaction[]>();
  for (const {
    id,
    at,
    amountPaise,
    source,
    target,
    type,
    payroll,
    externalAccount,
  } of transactions) {
    const from = owners[source];
    const to = owners[target];
    for (const customer of new Set([from, to])) {
      if (!customer) continue;
      const history = histories.get(customer) ?? [];
      histories.set(customer, history);
      const direction = customer === from ? (customer === to ? 'BOTH' : 'OUT') : 'IN';
      const counterpartyId =
        from && to && from !== to
          ? customer === from
            ? target
            : source
          : externalAccount && `external:${externalAccount}`;
      history.push({
        id,
        sequence: history.length + 1,
        postedAtMs: at,
        amountPaise,
        type,
        direction,
        customerInitiated: !payroll && (direction !== 'IN' || type === 'DEPOSIT'),
        payroll: Boolean(payroll),
        ...(from && to ? { sourceAccountId: source, targetAccountId: target } : {}),
        ...(counterpartyId ? { counterpartyId } : {}),
      });
    }
  }
  return histories;
}

/** Calculates training rows with the same code the pipeline uses on the bank's database. */
export function trainingFeatures(input: TrainingHistory) {
  const { profiles } = input;
  const histories = trainingHistories(input);
  // Opening deposits come before the training period. They count as history but are not examples.
  const firstDay = istDay(TRAINING_START);
  return [...histories]
    .sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([customerId, history]) => {
      const profile = profiles[customerId];
      if (!profile) throw new Error('A training customer has no profile.');
      return buildDailyFeatures(history, {
        declaredMonthlyTurnoverPaise: profile.declaredMonthlyTurnoverPaise,
        accountOpenedAtMs: profile.accountOpenedAt,
      })
        .filter((row) => row.day >= firstDay)
        .map((row) => ({ customer_id: customerId, ...featureColumns(row) }));
    });
}

export function toCsv(rows: Record<string, string | number | null>[]): string {
  const columns = Object.keys(rows[0] ?? {});
  return [columns, ...rows.map((row) => columns.map((column) => row[column] ?? ''))]
    .map((cells) => cells.join(','))
    .join('\n')
    .concat('\n');
}
