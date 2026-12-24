import type { Migration } from 'kysely';
import * as m0001 from './0001_init';
import * as m0002 from './0002_identity';
import * as m0003 from './0003_accounts';
import * as m0004 from './0004_beneficiaries';
import * as m0005 from './0005_posting';
import * as m0006 from './0006_beneficiary_snapshot';
import * as m0007 from './0007_monitoring';
import * as m0008 from './0008_rule_base_version';
import * as m0009 from './0009_audit_chain';
import * as m0010 from './0010_cases';
import * as m0011 from './0011_rule_lab';
import * as m0012 from './0012_pending_indexes';
import * as m0013 from './0013_read_indexes';
import * as m0014 from './0014_ml_pipeline';
import * as m0015 from './0015_anomaly_scores';
import * as m0016 from './0016_rings';
import * as m0017 from './0017_alert_updates';
import * as m0018 from './0018_payment_reports';
import * as m0019 from './0019_refunds';
import * as m0020 from './0020_payment_warnings';
import * as m0021 from './0021_two_step_sign_in';

/** Ordered list of migrations. Names sort in execution order; never rename or edit an applied one. */
export const migrations: Record<string, Migration> = {
  '0001_init': m0001,
  '0002_identity': m0002,
  '0003_accounts': m0003,
  '0004_beneficiaries': m0004,
  '0005_posting': m0005,
  '0006_beneficiary_snapshot': m0006,
  '0007_monitoring': m0007,
  '0008_rule_base_version': m0008,
  '0009_audit_chain': m0009,
  '0010_cases': m0010,
  '0011_rule_lab': m0011,
  '0012_pending_indexes': m0012,
  '0013_read_indexes': m0013,
  '0014_ml_pipeline': m0014,
  '0015_anomaly_scores': m0015,
  '0016_rings': m0016,
  '0017_alert_updates': m0017,
  '0018_payment_reports': m0018,
  '0019_refunds': m0019,
  '0020_payment_warnings': m0020,
  '0021_two_step_sign_in': m0021,
};
