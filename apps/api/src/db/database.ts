import type {
  BankCode,
  CustomerRiskFactor,
  OccupationCode,
  PaymentReportReason,
  PaymentWarningAnswer,
  PaymentWarningReason,
  Role,
  RuleVersion,
  TransactionReceipt,
  TransactionType,
  TransferPurpose,
} from '@cleartrail/core';
import { Kysely, PostgresDialect, type ColumnType, type Generated, type Transaction } from 'kysely';
import pg from 'pg';

// BIGINT columns hold paise. Return them as numbers, refusing values outside the safe range.
pg.types.setTypeParser(pg.types.builtins.INT8, (value) => {
  const n = Number(value);
  if (!Number.isSafeInteger(n)) {
    throw new RangeError(`BIGINT value ${value} exceeds the safe integer range`);
  }
  return n;
});

/** A nullable column that may be omitted on insert. */
type Nullable<T> = ColumnType<T | null, T | null | undefined, T | null>;
type Json<T = Record<string, unknown>> = ColumnType<T, string, string>;
type NullableJson<T = Record<string, unknown>> = ColumnType<
  T | null,
  string | undefined,
  string | null
>;

export type Severity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type CustomerRating = Exclude<Severity, 'CRITICAL'>;
export type RulePolicy = 'ALWAYS' | 'BY_SCORE';
export type AlertDisposition = 'FALSE_POSITIVE' | 'INCONCLUSIVE' | 'CONFIRMED_SIMULATED';

export type UserStatus = 'ACTIVE' | 'DISABLED';
export type RevokeReason =
  'ROTATED' | 'LOGOUT' | 'REUSE' | 'DISABLED' | 'PASSWORD_CHANGE' | 'TWO_STEP';

export interface UsersTable {
  id: Generated<string>;
  email: string;
  password_hash: string;
  full_name: string;
  role: Role;
  status: Generated<UserStatus>;
  must_change_password: Generated<boolean>;
  failed_count: Generated<number>;
  failed_window_started_at: Nullable<Date>;
  locked_until: Nullable<Date>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  version: Generated<number>;
  /** The newest audit chain position this person has seen in the list of alert updates. */
  alerts_seen_position: Generated<number>;
}

export interface SessionsTable {
  id: Generated<string>;
  user_id: string;
  family_id: string;
  token_hash: string;
  created_at: Generated<Date>;
  expires_at: Date;
  revoked_at: Nullable<Date>;
  revoke_reason: Nullable<RevokeReason>;
}

/** Somebody who uses two-step sign-in, or is still setting it up (`confirmed_at` is empty). */
export interface TwoStepSignInTable {
  user_id: string;
  /** Shared with the app on their phone. Encrypted, see auth/secret-box.ts. */
  secret: string;
  confirmed_at: Nullable<Date>;
  /** The 30-second step of the last code that was accepted. Only later ones are accepted. */
  last_step: Nullable<number>;
  /** Wrong codes in a row. */
  wrong_codes: Generated<number>;
  /** The recovery codes that are left, hashed like passwords. */
  recovery_hashes: Generated<string[]>;
  created_at: Generated<Date>;
}

/** One row with the rules for signing in. */
export interface SignInPolicyTable {
  only_row: Generated<boolean>;
  /** Every member of staff must use two-step sign-in. */
  staff_two_step: Generated<boolean>;
}

export interface CustomersTable {
  id: Generated<string>;
  user_id: string;
  phone: string;
  occupation_code: OccupationCode;
  declared_monthly_turnover_paise: number;
  kyc_status: Generated<'DECLARED'>;
  transaction_seq: Generated<number>;
  created_at: Generated<Date>;
}

export interface AuditLogTable {
  seq: Generated<number>;
  created_at: Generated<Date>;
  actor_id: string | null;
  action: string;
  resource_type: string;
  resource_id: string | null;
  metadata: ColumnType<Record<string, unknown>, string, never>;
  request_id: string | null;
  chain_position: Generated<number>;
  previous_hash: Generated<string>;
  entry_hash: Generated<string>;
}

export interface AccountsTable {
  id: Generated<string>;
  customer_id: string | null;
  number: Generated<string>;
  type: 'SAVINGS' | 'CURRENT' | 'INTERNAL';
  balance_paise: Generated<number>;
  restriction: Generated<'NONE' | 'DEBIT' | 'FULL'>;
  closed_at: Nullable<Date>;
  created_at: Generated<Date>;
}

export interface BeneficiariesTable {
  id: Generated<string>;
  customer_id: string;
  name: string;
  account_number: string;
  bank_code: BankCode;
  created_at: Generated<Date>;
}

export interface TransactionsTable {
  id: Generated<string>;
  type: TransactionType;
  channel: 'ONLINE' | 'CASH' | 'PAYROLL' | 'BANK';
  status: Generated<'POSTED'>;
  amount_paise: number;
  source_account_id: string;
  target_account_id: string;
  purpose_code: Nullable<TransferPurpose | 'PAYROLL'>;
  initiated_by: string;
  reference: Nullable<string>;
  beneficiary_name: Nullable<string>;
  external_bank_code: Nullable<BankCode>;
  external_account_number: Nullable<string>;
  posted_at: Generated<Date>;
  /** The payment that this one gives back. Set for refunds only. */
  refund_of: Nullable<string>;
}

export interface LedgerEntriesTable {
  transaction_id: string;
  account_id: string;
  direction: 'DEBIT' | 'CREDIT';
  amount_paise: number;
  balance_after_paise: number;
}

export interface IdempotencyKeysTable {
  user_id: string;
  key: string;
  request_hash: string;
  response: ColumnType<PostingResponse | null, string | undefined, string>;
  status_code: Nullable<number>;
}

export type PostingResponse =
  | TransactionReceipt
  | {
      error: { code: string; message: string; details: unknown[]; requestId: string };
    };

export interface OutboxTasksTable {
  id: Generated<string>;
  transaction_id: string;
  customer_id: string;
  customer_seq: number;
  status: Generated<'PENDING' | 'DONE' | 'FAILED'>;
  attempts: Generated<number>;
  next_attempt_at: Generated<Date>;
  last_error: Nullable<string>;
  created_at: Generated<Date>;
}

export interface AmlRulesTable {
  id: Generated<string>;
  code: string;
  name: string;
  description: string;
  checklist: Json<string[]>;
}

export interface AmlRuleVersionsTable {
  id: Generated<string>;
  rule_id: string;
  version: number;
  base_version: Nullable<number>;
  params: Json;
  points: number;
  floor: Nullable<Severity>;
  policy: RulePolicy;
  enabled: boolean;
  status: 'DRAFT' | 'PENDING_APPROVAL' | 'ACTIVE' | 'RETIRED' | 'REJECTED';
  author_id: Nullable<string>;
  approver_id: Nullable<string>;
  created_at: Generated<Date>;
}

export interface CustomerRiskHistoryTable {
  id: Generated<string>;
  customer_id: string;
  rating: CustomerRating;
  factors: Json<CustomerRiskFactor[]>;
  source: 'COMPUTED' | 'OVERRIDE';
  reason: Nullable<string>;
  actor_id: Nullable<string>;
  created_at: Generated<Date>;
}

export interface EvaluationsTable {
  id: Generated<string>;
  transaction_id: string;
  customer_id: string;
  customer_seq: number;
  raw_points: number;
  score: number;
  context_points: number;
  floor: Nullable<Severity>;
  level: Severity;
  alert_required: boolean;
  rule_set: Json<unknown[]>;
  risk_context: Json;
  engine_version: string;
  created_at: Generated<Date>;
}

export interface EvaluationResultsTable {
  evaluation_id: string;
  rule_version_id: string;
  code: string;
  version: number;
  matched: boolean;
  observed: Json;
  threshold: Json;
  contributing_txn_ids: string[];
  points: number;
  floor: Nullable<Severity>;
  policy: RulePolicy;
}

export interface AlertsTable {
  id: Generated<string>;
  customer_id: string;
  status: Generated<'NEW' | 'IN_REVIEW' | 'PENDING_APPROVAL' | 'ESCALATED' | 'CLOSED'>;
  level: Severity;
  score: number;
  rule_codes: string[];
  assignee_id: Nullable<string>;
  disposition: Nullable<AlertDisposition>;
  rationale: Nullable<string>;
  previous_alert_id: Nullable<string>;
  created_at: Generated<Date>;
  last_activity_at: Generated<Date>;
  closed_at: Nullable<Date>;
  version: Generated<number>;
}

export interface AlertEvaluationsTable {
  alert_id: string;
  evaluation_id: string;
}

export interface PaymentReportsTable {
  id: Generated<string>;
  transaction_id: string;
  /** The customer who sent the payment and reported it. */
  customer_id: string;
  alert_id: string;
  reason: PaymentReportReason;
  note: Nullable<string>;
  /** How many of their own accounts the customer locked with this report. */
  accounts_locked: number;
  created_at: Generated<Date>;
}

export interface PaymentWarningsTable {
  id: Generated<string>;
  source_account_id: string;
  target_account_id: string;
  external_bank_code: Nullable<BankCode>;
  external_account_number: Nullable<string>;
  amount_paise: number;
  reason: PaymentWarningReason;
  recent_paise: number;
  usual_paise: Nullable<number>;
  largest_paise: Nullable<number>;
  /** The payment, if the customer made it after the warning, and what they answered. */
  transaction_id: Nullable<string>;
  answer: Nullable<PaymentWarningAnswer>;
  created_at: Generated<Date>;
}

export interface ApprovalsTable {
  id: Generated<string>;
  kind:
    | 'ALERT_DISPOSITION'
    | 'ACCOUNT_RESTRICTION'
    | 'CASE_CLOSURE'
    | 'RULE_ACTIVATION'
    | 'RISK_OVERRIDE'
    | 'PAYMENT_REFUND';
  resource_id: string;
  requested_by: string;
  decided_by: Nullable<string>;
  status: Generated<'PENDING' | 'APPROVED' | 'RETURNED' | 'CANCELLED'>;
  payload: Json;
  reason: string;
  decision_reason: Nullable<string>;
  created_at: Generated<Date>;
  decided_at: Nullable<Date>;
  version: Generated<number>;
}

export interface CasesTable {
  id: Generated<string>;
  number: Generated<string>;
  customer_id: string;
  status: Generated<'INVESTIGATING' | 'PENDING_APPROVAL' | 'CLOSED'>;
  owner_id: string;
  summary: string;
  outcome: Nullable<'SUSPICIOUS_SIMULATED' | 'NOT_SUSPICIOUS' | 'INCONCLUSIVE'>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  closed_at: Nullable<Date>;
  version: Generated<number>;
}

export interface CaseAlertsTable {
  case_id: string;
  alert_id: string;
}

export interface CaseEventsTable {
  id: Generated<string>;
  case_id: string;
  actor_id: Nullable<string>;
  kind: string;
  body: string;
  created_at: Generated<Date>;
}

export interface EvidenceItemsTable {
  id: Generated<string>;
  case_id: string;
  source_type: string;
  source_id: string;
  snapshot: Json;
  sha256: string;
  created_by: string;
  created_at: Generated<Date>;
}

export interface BacktestRunsTable {
  id: Generated<string>;
  created_by: string;
  from_at: Date;
  through_at: Date;
  baseline: Json<RuleVersion[]>;
  candidate: Json<RuleVersion[]>;
  status: Generated<'PENDING' | 'DONE' | 'FAILED'>;
  summary: NullableJson;
  error: Nullable<string>;
  created_at: Generated<Date>;
  finished_at: Nullable<Date>;
}

export interface BacktestHitsTable {
  run_id: string;
  transaction_id: string;
  customer_id: string;
  difference: 'ADDED' | 'REMOVED' | 'UNCHANGED';
  baseline_score: number;
  candidate_score: number;
}

export interface CoverageRunsTable {
  id: Generated<string>;
  label_hash: string;
  generator_version: string;
  scorecard: Json;
  created_at: Generated<Date>;
}

export interface PipelineCheck {
  name: string;
  passed: boolean;
  detail: string;
}

export interface PipelineRunsTable {
  id: Generated<string>;
  feature_version: string;
  mode: 'INCREMENTAL' | 'FULL';
  status: Generated<'RUNNING' | 'SUCCEEDED' | 'FAILED'>;
  customers_read: Generated<number>;
  postings_read: Generated<number>;
  rows_written: Generated<number>;
  rows_scored: Generated<number>;
  checks: ColumnType<PipelineCheck[], string | undefined, string>;
  /** Empty when the run did not look for rings. */
  finder_version: Nullable<string>;
  rings_found: Generated<number>;
  error: Nullable<string>;
  started_at: Generated<Date>;
  finished_at: Nullable<Date>;
}

export interface CustomerDailyFeaturesTable {
  customer_id: string;
  /** Written as YYYY-MM-DD. Cast to text when reading, so no time zone is applied. */
  day: ColumnType<Date, string, string>;
  feature_version: string;
  run_id: string;
  through_seq: number;
  postings: number;
  money_in_paise: number;
  money_out_paise: number;
  cash_in_paise: number;
  largest_paise: number;
  senders: number;
  receivers: number;
  new_counterparties: number;
  night_postings: number;
  busiest_ten_minutes: number;
  idle_days: number;
  share_spent: number;
  pass_through_3d: number;
  counterparties_3d: number;
  money_in_7d_paise: number;
  money_out_7d_paise: number;
  cash_deposits_7d: number;
  in_30d_to_declared: number | null;
  in_to_usual: number | null;
  out_to_usual: number | null;
}

export interface AnomalyScoresTable {
  customer_id: string;
  day: ColumnType<Date, string, never>;
  feature_version: string;
  model_version: string;
  run_id: string;
  score: number;
  percentile: number;
  contributions: Json<unknown[]>;
  created_at: Generated<Date>;
}

/** A possible fraud ring. The finder keeps it up to date, and nobody else changes it. */
export interface RingsTable {
  id: Generated<string>;
  finder_version: string;
  run_id: string;
  strength: number;
  /** Payments between the members, and what they add up to. */
  payments: number;
  moved_paise: number;
  started_at: Date;
  ended_at: Date;
  /** Set when a later payment tied this ring to a larger one, which now holds its members. */
  merged_into: Nullable<string>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  version: Generated<number>;
}

export interface RingMembersTable {
  ring_id: string;
  customer_id: string;
  /** The order in which the money reached them. */
  position: number;
}

export interface RingHandoversTable {
  ring_id: string;
  trail: number;
  step: number;
  customer_id: string;
  received_id: string;
  passed_on_id: string;
  evidence: number;
}

export interface RingReviewsTable {
  id: Generated<string>;
  ring_id: string;
  reviewer_id: string;
  outcome: 'SUSPICIOUS_SIMULATED' | 'NOT_SUSPICIOUS' | 'INCONCLUSIVE';
  reason: string;
  /** The payments the reviewer looked at. A ring with any other payment needs a new review. */
  payment_ids: string[];
  created_at: Generated<Date>;
}

export interface Database {
  users: UsersTable;
  sessions: SessionsTable;
  two_step_sign_in: TwoStepSignInTable;
  sign_in_policy: SignInPolicyTable;
  customers: CustomersTable;
  accounts: AccountsTable;
  beneficiaries: BeneficiariesTable;
  transactions: TransactionsTable;
  ledger_entries: LedgerEntriesTable;
  idempotency_keys: IdempotencyKeysTable;
  outbox_tasks: OutboxTasksTable;
  aml_rules: AmlRulesTable;
  aml_rule_versions: AmlRuleVersionsTable;
  customer_risk_history: CustomerRiskHistoryTable;
  evaluations: EvaluationsTable;
  evaluation_results: EvaluationResultsTable;
  alerts: AlertsTable;
  alert_evaluations: AlertEvaluationsTable;
  /** A view. Holds the evaluations above, and those of payments reported in an alert. */
  alert_evidence: AlertEvaluationsTable;
  payment_reports: PaymentReportsTable;
  payment_warnings: PaymentWarningsTable;
  approvals: ApprovalsTable;
  cases: CasesTable;
  case_alerts: CaseAlertsTable;
  case_events: CaseEventsTable;
  evidence_items: EvidenceItemsTable;
  backtest_runs: BacktestRunsTable;
  backtest_hits: BacktestHitsTable;
  coverage_runs: CoverageRunsTable;
  pipeline_runs: PipelineRunsTable;
  customer_daily_features: CustomerDailyFeaturesTable;
  anomaly_scores: AnomalyScoresTable;
  rings: RingsTable;
  ring_members: RingMembersTable;
  ring_handovers: RingHandoversTable;
  ring_reviews: RingReviewsTable;
  audit_log: AuditLogTable;
}

export type Db = Kysely<Database>;
export type DbTransaction = Transaction<Database>;
export type Executor = Db | DbTransaction;

export function createDb(connectionString: string): Db {
  return new Kysely<Database>({
    dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString, max: 24 }) }),
  });
}

/** True when a database error is a unique-constraint violation. */
export function isUniqueViolation(err: unknown): boolean {
  return (err as { code?: string } | null)?.code === '23505';
}
