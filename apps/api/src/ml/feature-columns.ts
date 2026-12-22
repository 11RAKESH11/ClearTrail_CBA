import type { Insertable } from 'kysely';
import type { CustomerDailyFeaturesTable } from '../db/database';
import { isoDay, type DailyFeatures } from './daily-features';

type Columns = Omit<
  Insertable<CustomerDailyFeaturesTable>,
  'customer_id' | 'feature_version' | 'run_id'
>;

/** The column names shared by the database table and the training file. */
export function featureColumns(row: DailyFeatures): Columns {
  return {
    day: isoDay(row.day),
    through_seq: row.throughSequence,
    postings: row.postings,
    money_in_paise: row.moneyInPaise,
    money_out_paise: row.moneyOutPaise,
    cash_in_paise: row.cashInPaise,
    largest_paise: row.largestPaise,
    senders: row.senders,
    receivers: row.receivers,
    new_counterparties: row.newCounterparties,
    night_postings: row.nightPostings,
    busiest_ten_minutes: row.busiestTenMinutes,
    idle_days: row.idleDays,
    share_spent: row.shareSpent,
    pass_through_3d: row.passThrough3d,
    counterparties_3d: row.counterparties3d,
    money_in_7d_paise: row.moneyIn7dPaise,
    money_out_7d_paise: row.moneyOut7dPaise,
    cash_deposits_7d: row.cashDeposits7d,
    in_30d_to_declared: row.in30dToDeclared,
    in_to_usual: row.inToUsual,
    out_to_usual: row.outToUsual,
  };
}
