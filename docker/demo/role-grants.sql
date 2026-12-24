revoke all privileges on database cleartrail_demo from public, cleartrail_app;
grant connect on database cleartrail_demo to cleartrail_app;

revoke all privileges on schema public from public, cleartrail_app;
grant usage on schema public to cleartrail_app;
revoke all privileges on all tables in schema public from public, cleartrail_app;
revoke all privileges on all sequences in schema public from public, cleartrail_app;

grant select on
  users, sessions, customers, accounts, beneficiaries, transactions, ledger_entries,
  idempotency_keys, outbox_tasks, audit_log, aml_rules, aml_rule_versions,
  customer_risk_history, evaluations, evaluation_results, alerts, alert_evaluations,
  approvals, cases, case_alerts, case_events, evidence_items, backtest_runs, backtest_hits, coverage_runs,
  anomaly_scores, pipeline_runs, rings, ring_members, ring_handovers, ring_reviews,
  payment_reports, payment_warnings, alert_evidence, two_step_sign_in, sign_in_policy
to cleartrail_app;

grant insert on
  users, sessions, customers, accounts, beneficiaries, transactions, ledger_entries,
  idempotency_keys, outbox_tasks, aml_rule_versions, customer_risk_history,
  evaluations, evaluation_results, alerts, alert_evaluations, approvals,
  cases, case_alerts, case_events, evidence_items, backtest_runs, backtest_hits, ring_reviews,
  payment_reports, payment_warnings, two_step_sign_in
to cleartrail_app;

grant insert (actor_id, action, resource_type, resource_id, metadata, request_id)
  on audit_log to cleartrail_app;
grant usage on sequence account_numbers, audit_log_seq_seq, case_numbers to cleartrail_app;

grant update on users, sessions, customers, accounts, idempotency_keys, outbox_tasks,
  alerts, approvals, cases, backtest_runs to cleartrail_app;
grant update (status, approver_id) on aml_rule_versions to cleartrail_app;
grant update (reason, recent_paise, usual_paise, largest_paise, transaction_id, answer)
  on payment_warnings to cleartrail_app;
grant update (secret, confirmed_at, last_step, wrong_codes, recovery_hashes, created_at)
  on two_step_sign_in to cleartrail_app;
grant update (staff_two_step) on sign_in_policy to cleartrail_app;
-- PostgreSQL row locks require UPDATE on at least one column.
grant update (id) on aml_rules, beneficiaries, rings to cleartrail_app;
grant delete on beneficiaries, two_step_sign_in to cleartrail_app;
