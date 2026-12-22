import { createHash } from 'node:crypto';
import type { TransactionType, TransferPurpose } from '@cleartrail/core';

export const GENERATOR_VERSION = '2.0';
export const DEFAULT_CUSTOMERS = 500;
export const DEFAULT_ACCOUNTS = 800;
export const DEFAULT_TRANSACTIONS = 100_000;
export const ROUTINE_DAYS = 180;
export const MAX_ROUTINE_PER_CUSTOMER = ROUTINE_DAYS * 6;
const day = 86_400_000;
const minute = 60_000;
const start = Date.UTC(2026, 0, 1);
const rupees = (amount: number) => amount * 100;

export interface SimulationConfig {
  seed: string;
  customers?: number | undefined;
  normalTransactions?: number | undefined;
  instances: number;
  typologies?: readonly SimulationTypology[] | undefined;
}

interface Customer {
  id: string;
  userId: string;
  accounts: string[];
  serial: number;
}

interface PlannedTransaction {
  id: string;
  at: number;
  order: number;
  amountPaise: number;
  source: string;
  target: string;
  type: TransactionType;
  payroll?: true;
  purpose?: TransferPurpose;
}

export interface ScenarioLabel {
  typology: string;
  variant: string;
  customerId: string;
  participantIds: string[];
  transactionIds: string[];
}

export interface DatasetLabels {
  version: string;
  seed: string;
  scenarios: ScenarioLabel[];
  normalCustomers: string[];
  lookAlikes: { typology: string; customerId: string; transactionIds: string[] }[];
  transactionCount: number;
}

export const SIMULATION_TYPOLOGIES = {
  'high-value': 'High value',
  burst: 'Burst',
  structuring: 'Structuring',
  'pass-through': 'Pass-through',
  dormant: 'Dormant reactivation',
  spike: 'Spending spike',
  'profile-mismatch': 'Profile mismatch',
  'fan-in': 'Fan-in',
  'fan-out': 'Fan-out',
  ring: 'Circular flow',
} as const;
export type SimulationTypology = keyof typeof SIMULATION_TYPOLOGIES;
const lookAlikeTypes = [
  'Property purchase',
  'Busy merchant',
  'Family transfers',
  'Seasonal account',
] as const;
const peerCount = 12;
const monthDays = 30;
const isEvasive = (instance: number) => instance % 4 === 3;

export function generateDataset(config: SimulationConfig) {
  const hash = (name: string) =>
    createHash('sha256')
      .update(JSON.stringify([GENERATOR_VERSION, config.seed, name]))
      .digest('hex');
  function id(name: string) {
    const h = hash(name);
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
  }
  let serial = 0;
  let order = 0;
  const customers: Customer[] = [];
  const transactions: PlannedTransaction[] = [];
  const scenarios: ScenarioLabel[] = [];
  const lookAlikes: DatasetLabels['lookAlikes'] = [];
  const cash = 'INTERNAL_CASH';
  const adminUser = id('actor');

  function addCustomer(withSecondAccount = false) {
    const index = serial++;
    const customer = {
      id: id(`customer-${index}`),
      userId: id(`user-${index}`),
      accounts: [
        id(`account-${index}-1`),
        ...(withSecondAccount ? [id(`account-${index}-2`)] : []),
      ],
      serial: index,
    };
    customers.push(customer);
    return customer;
  }
  function add(
    source: string,
    target: string,
    amountRupees: number,
    at: number,
    type: TransactionType,
    payroll?: true,
    purpose?: TransferPurpose,
  ) {
    const transaction = {
      id: id(`transaction-${order}`),
      order: order++,
      at,
      amountPaise: rupees(amountRupees),
      source,
      target,
      type,
      ...(payroll ? { payroll } : {}),
      ...(purpose ? { purpose } : {}),
    };
    transactions.push(transaction);
    return transaction.id;
  }

  const typologies =
    config.typologies ?? (Object.keys(SIMULATION_TYPOLOGIES) as SimulationTypology[]);
  const ringPeers = typologies.includes('ring')
    ? 2 * config.instances + 3 * Math.floor(config.instances / 4)
    : 0;
  const cohortSize =
    peerCount + lookAlikeTypes.length + config.instances * typologies.length + ringPeers;
  const normalCount = config.customers ?? Math.max(1, DEFAULT_CUSTOMERS - cohortSize);
  const normal = Array.from({ length: normalCount }, (_, index) => addCustomer(index % 3 === 0));
  const peers = Array.from({ length: peerCount }, () => addCustomer());
  const counterparties = peers.map((peer) => peer.accounts[0]!);
  const warmUp = (account: string) => add(cash, account, 5, start + 120 * day, 'DEPOSIT');
  for (const account of counterparties) warmUp(account);

  for (let instance = 0; instance < config.instances; instance += 1) {
    for (const [index, typology] of typologies.entries()) {
      const owner = addCustomer();
      const account = owner.accounts[0]!;
      const evasive = isEvasive(instance);
      const at = start + day * 174 + (instance * typologies.length + index) * 12 * minute;
      const dst = counterparties[index]!;
      const tx: string[] = [];
      const participants = new Set([owner.id]);
      if (typology !== 'dormant') warmUp(account);
      const record = (
        source: string,
        target: string,
        amount: number,
        ts: number,
        kind: TransactionType,
      ) => {
        tx.push(add(source, target, amount, ts, kind));
      };
      if (typology === 'high-value') {
        record(cash, account, evasive ? 1_000_000 : 1_000_001, at, 'DEPOSIT');
      } else if (typology === 'burst') {
        participants.add(peers[index]!.id);
        add(cash, account, 20_000, at - day, 'DEPOSIT');
        for (let i = 0; i < (evasive ? 5 : 6); i += 1) {
          record(account, dst, 500, at + i * minute, 'TRANSFER');
        }
      } else if (typology === 'structuring') {
        for (let i = 0; i < 3; i += 1) {
          record(cash, account, evasive ? 890_000 : 950_000, at + i * day, 'DEPOSIT');
        }
      } else if (typology === 'pass-through') {
        participants.add(peers[index]!.id);
        record(cash, account, 240_000, at, 'DEPOSIT');
        record(account, dst, evasive ? 189_600 : 192_000, at + minute * 60, 'TRANSFER');
      } else if (typology === 'dormant') {
        if (evasive) add(cash, account, 600, start + day * 10, 'DEPOSIT');
        record(cash, account, 120_000, at, 'DEPOSIT');
      } else if (typology === 'spike') {
        participants.add(peers[index]!.id);
        add(cash, account, 300_000, at - day * 21, 'TRANSFER', true);
        for (let i = 1; i <= 20; i += 1) add(account, dst, 1_000, at - i * day, 'TRANSFER');
        record(account, dst, evasive ? 49_999 : 50_000, at, 'TRANSFER');
      } else if (typology === 'profile-mismatch') {
        record(cash, account, evasive ? 300_000 : 300_001, at, 'DEPOSIT');
        record(cash, account, evasive ? 300_000 : 300_001, at + day, 'DEPOSIT');
      } else if (typology === 'fan-in' || typology === 'fan-out') {
        add(cash, account, 60_000, at - day, 'TRANSFER', true);
        for (let i = 0; i < (evasive ? 9 : 10); i += 1) {
          const peer = counterparties[i]!;
          participants.add(peers[i]!.id);
          if (typology === 'fan-in') {
            add(cash, peer, 1_000, at - day, 'TRANSFER', true);
            record(peer, account, 1_000, at + i * 20 * minute, 'TRANSFER');
          } else {
            record(account, peer, 1_000, at + i * 20 * minute, 'TRANSFER');
          }
        }
      } else {
        const members = Array.from({ length: evasive ? 5 : 2 }, () => addCustomer());
        for (const member of members) participants.add(member.id);
        const middle = members.map((member) => member.accounts[0]!);
        for (const member of middle) warmUp(member);
        const ring = [middle[0]!, ...middle.slice(1), account, middle[0]!];
        add(cash, ring[0]!, 65_000, at - day, 'TRANSFER', true);
        for (let i = 0; i < ring.length - 1; i += 1) {
          record(ring[i]!, ring[i + 1]!, 60_000, at + i * 20 * minute, 'TRANSFER');
        }
      }
      scenarios.push({
        typology: SIMULATION_TYPOLOGIES[typology],
        variant: evasive ? 'Evasive' : 'Standard',
        customerId: owner.id,
        participantIds: [...participants],
        transactionIds: tx,
      });
    }
  }

  for (const [index, typology] of lookAlikeTypes.entries()) {
    const customer = addCustomer();
    const account = customer.accounts[0]!;
    const destination = counterparties[8 + index]!;
    const at = start + (ROUTINE_DAYS - 5) * day + (9 + index) * 60 * minute;
    const tx: string[] = [];
    if (typology === 'Property purchase') {
      add(cash, account, 1_200_000, start + 2 * day, 'TRANSFER', true);
      tx.push(add(account, destination, 1_100_000, at, 'TRANSFER', undefined, 'OTHER'));
    } else if (typology === 'Busy merchant') {
      for (let payment = 0; payment < 6; payment++) {
        tx.push(add(cash, account, 500 + payment * 40, at + payment * minute, 'DEPOSIT'));
      }
    } else if (typology === 'Family transfers') {
      add(cash, account, 30_000, at - 3 * day, 'TRANSFER', true);
      tx.push(add(account, destination, 12_000, at, 'TRANSFER', undefined, 'FAMILY'));
    } else {
      tx.push(add(cash, account, 120_000, at + 3 * day, 'DEPOSIT'));
    }
    lookAlikes.push({ typology, customerId: customer.id, transactionIds: tx });
  }

  const normalTransactions =
    config.normalTransactions ??
    (config.customers === undefined
      ? Math.min(
          normalCount * MAX_ROUTINE_PER_CUSTOMER,
          DEFAULT_TRANSACTIONS - transactions.length - normalCount * 12,
        )
      : normalCount * ROUTINE_DAYS);
  if (normalTransactions > normalCount * MAX_ROUTINE_PER_CUSTOMER) {
    throw new RangeError(
      `Use no more than ${MAX_ROUTINE_PER_CUSTOMER} routine transfers per normal customer.`,
    );
  }
  const dailyPayments = Math.ceil(normalTransactions / normalCount / ROUTINE_DAYS);
  // Provision enough payroll for the maximum possible expenses before the next salary.
  const salary = Math.max(45_000, dailyPayments * (monthDays + 1) * 1_499 + 10_000);
  function recipient(source: number, choice: number) {
    return normal.length > 1
      ? normal[(source + 1 + (choice % (normal.length - 1))) % normal.length]!.accounts[0]!
      : counterparties[choice % counterparties.length]!;
  }
  for (const [index, customer] of normal.entries()) {
    const account = customer.accounts[0]!;
    for (let month = 0; month < 6; month++) {
      const payDay = start + month * monthDays * day;
      add(cash, account, salary, payDay + index * 100, 'TRANSFER', true);
      add(
        account,
        recipient(index, 0),
        8_000,
        payDay + 9 * 60 * minute + index * 100,
        'TRANSFER',
        undefined,
        'BILLS',
      );
    }
  }
  for (let tx = 0; tx < normalTransactions; tx++) {
    const index = tx % normalCount;
    const customer = normal[index]!;
    const random = Number.parseInt(hash(`amount-${tx}`).slice(0, 8), 16);
    const slot = Math.floor(tx / normalCount);
    const round = Math.floor(slot / ROUTINE_DAYS);
    // Keep routine transactions separated within each day without tying timing to any labels.
    const at = start + (slot % ROUTINE_DAYS) * day + (600 + round * 100 + (random % 80)) * minute;
    const ownTarget = slot % 3 !== 0 ? customer.accounts[1] : undefined;
    add(
      customer.accounts[0]!,
      ownTarget ?? recipient(index, random),
      200 + (random % 1_300),
      at,
      'TRANSFER',
      undefined,
      ownTarget ? 'SAVINGS' : random % 2 ? 'BILLS' : 'FAMILY',
    );
  }
  if (config.customers === undefined && customers.length === DEFAULT_CUSTOMERS) {
    let numberOfAccounts = customers.reduce(
      (total, customer) => total + customer.accounts.length,
      0,
    );
    for (const customer of customers) {
      if (numberOfAccounts === DEFAULT_ACCOUNTS) break;
      if (customer.accounts.length === 1) {
        customer.accounts.push(id(`account-${customer.serial}-2`));
        numberOfAccounts++;
      }
    }
  }
  const labels: DatasetLabels = {
    version: GENERATOR_VERSION,
    seed: config.seed,
    scenarios,
    normalCustomers: [
      ...normal.map(({ id }) => id),
      ...lookAlikes.map(({ customerId }) => customerId),
    ],
    lookAlikes,
    transactionCount: transactions.length,
  };
  return {
    adminUser,
    customers,
    transactions: transactions.sort((a, b) => a.at - b.at || a.order - b.order),
    labels,
    openedAt: new Date(start - 21 * day),
  };
}
