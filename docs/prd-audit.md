# ClearTrail PRD audit

Reviewed against the submitted [ClearTrail PRD](ClearTrail_PRD.md). The matrix covers all 47 functional requirements. The core and differentiator workflows are implemented. Release acceptance also depends on the measured detection objectives and on the operational and participant checks below.

## Functional traceability

| Requirement | Implementation and verification |
| --- | --- |
| FR-AUTH-001 | Registration creates the customer, declaration, savings account and initial risk in one transaction. The duplicate response stays neutral. [Auth tests](../apps/api/test/auth.test.ts) |
| FR-AUTH-002 | Sign-in has an IP limit, five-failure lockout, neutral responses and a retry countdown. [Auth tests](../apps/api/test/auth.test.ts) |
| FR-AUTH-003 | Refresh rotates the token. Reuse and logout revoke the session family. Rotation and revocation share the user lock. [Auth tests](../apps/api/test/auth.test.ts) |
| FR-AUTH-004 | API middleware enforces permissions, ownership, active users and password changes. [Banking security tests](../apps/api/test/banking-security.test.ts) |
| FR-BANK-001 | Customers and tellers can open savings and current accounts. Concurrent opens respect the five-account limit. [Account tests](../apps/api/test/accounts.test.ts) |
| FR-BANK-002 | Overview shows balances and neutral restrictions. Lists mask numbers and authorized detail views display the account number. [Overview test](../apps/web/src/pages/HomePage.test.tsx) |
| FR-BANK-003 | Profile and accounts are role-scoped. Customers can update their own synthetic declaration. The current risk and history are limited to investigators and supervisors. [Customer tests](../apps/api/test/customers.test.ts) |
| FR-BANK-004 | Customers add, list and remove owned payees. Validation covers existing internal accounts and duplicates. Historical postings preserve the payee snapshot. [Beneficiary tests](../apps/api/test/beneficiaries.test.ts) |
| FR-BANK-005 | Staff can search and page customer results. Account numbers are masked, and only investigation roles can filter by risk. [Customer tests](../apps/api/test/customers.test.ts) |
| FR-TXN-001 | Own-account transfers, internal payees and simulated external payments commit balances, ledger entries, evaluation tasks and audit together. [Posting tests](../apps/api/test/posting.test.ts) |
| FR-TXN-002 | Teller deposits and withdrawals use the internal cash account, unique references and restriction checks. [Posting tests](../apps/api/test/posting.test.ts) |
| FR-TXN-003 | Concurrent retries return the original receipt or rejection. A changed request with the same key is rejected. [Posting tests](../apps/api/test/posting.test.ts) |
| FR-TXN-004 | Deterministic locks, paise arithmetic and rollback preserve balances under opposing concurrent requests. [Posting tests](../apps/api/test/posting.test.ts) |
| FR-TXN-005 | Owners and authorized staff can filter history and inspect transaction details. The last date includes the full IST day. [History tests](../apps/api/test/history.test.ts) |
| FR-TXN-006 | Account statements reconcile opening, activity and closing balances. Exported text is CSV-formula safe. [History tests](../apps/api/test/history.test.ts) |
| FR-AML-001 | Each affected customer receives an outbox task. Separate workers claim tasks with retries and persist one evaluation per transaction and customer. [Monitoring tests](../apps/api/test/monitoring.test.ts) |
| FR-AML-002 | R01, R02 and R03 use the PRD value, frequency and structuring boundaries. [Evaluator tests](../packages/core/src/monitoring.test.ts) |
| FR-AML-003 | R04–R07 cover pass-through, dormancy, baseline deviation and declared turnover. [Evaluator tests](../packages/core/src/monitoring.test.ts) |
| FR-AML-004 | R08 counts distinct counterparties and R09 checks bounded time-ordered cycles. [Network rule tests](../packages/core/src/network-rules.test.ts) |
| FR-AML-005 | Alerts consolidate within the seven-day open interval. New evidence cancels a pending alert disposition. Later alerts can link to a closed predecessor. [Monitoring tests](../apps/api/test/monitoring.test.ts) |
| FR-AML-006 | The evaluator skips disabled versions and retains the stored configuration for replay. [Rule and replay test](../apps/api/test/rules-replay.test.ts) |
| FR-RISK-001 | Scores include permitted context and apply severity floors and the alert policy. [Evaluator tests](../packages/core/src/monitoring.test.ts) |
| FR-RISK-002 | Alert detail shows stored rule versions, values, thresholds, scores and linked transactions. [Alert tests](../apps/api/test/alerts.test.ts) |
| FR-RISK-003 | Rating factors and history are recorded on declaration changes and calculated by the worker. An override takes effect after a different staff member approves it. [Customer tests](../apps/api/test/customers.test.ts) and [monitoring tests](../apps/api/test/monitoring.test.ts) |
| FR-RISK-004 | Replay uses stored context and version inputs, compares outputs and records any mismatch. [Rule and replay test](../apps/api/test/rules-replay.test.ts) |
| FR-CASE-001 | The alert queue filters and orders by severity, score and age. My Work includes assigned alerts and open cases. [Alert tests](../apps/api/test/alerts.test.ts) and [web tests](../apps/web/src/App.test.tsx) |
| FR-CASE-002 | Claim and reassignment enforce role, version and assignee constraints. [Alert tests](../apps/api/test/alerts.test.ts) |
| FR-CASE-003 | The assignee supplies a disposition and rationale. High and critical dispositions require approval. [Alert tests](../apps/api/test/alerts.test.ts) |
| FR-CASE-004 | Eligible alerts for one customer can form a case. A supervisor can group alerts with one assigned investigator, who retains ownership. [Case tests](../apps/api/test/cases.test.ts) |
| FR-CASE-005 | Cases keep append-only notes and hashed transaction, evaluation and network snapshots. [Case tests](../apps/api/test/cases.test.ts) |
| FR-CASE-006 | An independent supervisor decides closure. Approval applies the outcome to attached alerts and updates customer risk. [Case tests](../apps/api/test/cases.test.ts) |
| FR-CASE-007 | A restriction changes only after independent approval. Customers can lock their own accounts while [reporting a payment](fraud-reports.md), and lifting that lock needs approval. Subsequent postings enforce the approved state. [Alert tests](../apps/api/test/alerts.test.ts) |
| FR-CASE-008 | The downloadable case report includes the simulation label, decisions, evidence hashes and timeline. [Case tests](../apps/api/test/cases.test.ts) |
| FR-NET-001 | The bounded fund-flow graph and table show masked accounts, totals and persisted cycle paths. [Network tests](../apps/api/test/network.test.ts) |
| FR-LAB-001 | The worker compares draft and active versions and stores only the run and its differences. Rule activation requires completed backtest evidence. [Audit and backtest tests](../apps/api/test/audit-backtest.test.ts) and [rule tests](../apps/api/test/rules-replay.test.ts) |
| FR-LAB-002 | Rule Lab displays per-typology and variant coverage, detected and missed counts, gaps, and aggregate metrics from the imported synthetic scorecard. [Rule Lab test](../apps/web/src/pages/RuleLabPage.test.tsx) |
| FR-ANALYTICS-001 | Dashboard sections and matching drill-downs use the same IST scope. Ratios with no denominator are unavailable. [Analytics tests](../apps/api/test/analytics.test.ts) |
| FR-ANALYTICS-002 | Rule productivity counts overlapping alert evidence once per matched rule. [Analytics tests](../apps/api/test/analytics.test.ts) |
| FR-ADMIN-001 | Admins create and disable staff. The last active admin and supervisor are protected, and disabling revokes sessions. [Staff tests](../apps/api/test/admin-users.test.ts) |
| FR-ADMIN-002 | Rule versions are immutable. Stale drafts are rejected. Completed backtests are linked from the approval, and approved versions become active without restart. [Rule and replay test](../apps/api/test/rules-replay.test.ts) |
| FR-ADMIN-003 | Admins can see queue depth, age, lag and failures, and retry a failed task. Public liveness exposes status. [Monitoring tests](../apps/api/test/monitoring.test.ts) |
| FR-AUDIT-001 | Business writes use correlated audit events with safe metadata. An audit failure rolls back a posting. [Posting tests](../apps/api/test/posting.test.ts) and [log privacy test](../apps/api/test/banking-security.test.ts) |
| FR-AUDIT-002 | Supervisors can filter and page events and inspect their request references and metadata. [Audit tests](../apps/api/test/audit-backtest.test.ts) |
| FR-AUDIT-003 | Hash verification detects an edited row and detects a deleted tail with a saved checkpoint. [Audit tests](../apps/api/test/audit-backtest.test.ts) |
| FR-SIM-001 | The generator produces a reproducible reference preset of 500 customers, 800 customer accounts and 100,000 postings. It supports smaller volumes and a chosen scenario mix. Labels remain in a separate file. [Simulation tests](../apps/api/test/simulation.test.ts) |
| FR-SIM-002 | The scorecard checks the dataset hash and completed queue, counts alerts on participating customers, and reports precision, recall, noise, latency and individual misses offline. The demo app imports only the validated aggregate coverage export. [Simulation tests](../apps/api/test/simulation.test.ts) |
| FR-ML-001 | The optional Isolation Forest experiment ran offline and failed the PRD precision-at-K release gate. [Model card and measured result](anomaly-experiment.md) |

## Detection objectives

The version 2.0 run used seed `cleartrail-audit-2026`, 5,378 postings, 9,129 completed customer evaluations and 200 labelled scenarios, with 20 instances per typology. The label file hash was `4904c638cacfd7e4f69a0ec63310ef2df9f7dc09da6e25ebfeca0e991b046e3c`. The same dataset was run before and after the rule changes below. Results apply to this fixture.

A scenario counts as detected here only when the alert is on the customer who carries out the pattern. The scorecard command also accepts an alert on any participant. In this fixture many scenarios pay the same counterparties, whose own fan-in alerts were then credited to unrelated scenarios. The scorecard figures are listed for comparison.

| Measure | Before | After | PRD target |
| --- | ---: | ---: | ---: |
| Completed evaluations | 9,129 / 9,129 | 9,129 / 9,129 | 100% |
| Standard variant recall | 105 / 150 (70%) | 150 / 150 (100%) | At least 95% |
| Recall including evasive variants | 105 / 200 (52.5%) | 160 / 200 (80%) | Reported separately |
| Scorecard standard recall, any participant | 90% | 100% | |
| Scorecard recall with evasive variants, any participant | 80% | 92.5% | |
| Alert precision | 98.28% | 98.20% | Reported |
| Normal customers receiving alerts, including look-alikes | 2 / 24 (8.33%) | 3 / 24 (12.5%) | Provisional ceiling 5% |

| Typology | Standard before | Standard after | Evasive before | Evasive after |
| --- | ---: | ---: | ---: | ---: |
| High value | 15 / 15 | 15 / 15 | 0 / 5 | 5 / 5 |
| Burst | 0 / 15 | 15 / 15 | 0 / 5 | 0 / 5 |
| Structuring | 15 / 15 | 15 / 15 | 0 / 5 | 5 / 5 |
| Pass-through | 15 / 15 | 15 / 15 | 0 / 5 | 0 / 5 |
| Dormant reactivation | 15 / 15 | 15 / 15 | 0 / 5 | 0 / 5 |
| Spending spike | 0 / 15 | 15 / 15 | 0 / 5 | 0 / 5 |
| Profile mismatch | 0 / 15 | 15 / 15 | 0 / 5 | 0 / 5 |
| Fan-in | 15 / 15 | 15 / 15 | 0 / 5 | 0 / 5 |
| Fan-out | 15 / 15 | 15 / 15 | 0 / 5 | 0 / 5 |
| Circular flow | 15 / 15 | 15 / 15 | 0 / 5 | 0 / 5 |

### Rule changes

R02, R06 and R07 matched every standard burst, spending-spike and profile-mismatch scenario, but their 20 to 25 points could not reach the 61-point alert threshold alone. They now always alert, with a minimum level of MEDIUM. The R08 window changed from 24 to 12 hours to reduce alerts on ordinary customers. Points and all other thresholds are unchanged. These defaults differ from the rule catalogue in section 21.1 and the R02 and R06 + R07 examples in section 22 of the submitted PRD, which describes its values as editable assumptions.

### Noise at reference size

The 24 normal customers above include four deliberate look-alikes, so one more alert moves the share by four points. The reference preset has 100,000 postings and 233 normal customers. These runs called the same rule evaluator directly, without the worker.

| Rules | Datasets | Normal customers alerted |
| --- | --- | --- |
| Before | 3 seeds | 13 to 24 of 233 (5.6% to 10.3%) |
| After | 6 new seeds | 59 of 1,398 (4.2%); single seeds 2.6% to 6.4% |

Average noise is within the provisional 5% ceiling, but one of the six seeds exceeded it. Most remaining alerts are R08 fan-in on ordinary customers. The property purchase, busy merchant and seasonal look-alikes also alert.

### Limits

- The team designed both the rules and the scenarios. A new seed changes identities and routine activity, while the scenario amounts and timing stay the same. The results verify the implementation and do not estimate real-world detection.
- Patterns kept just under a rule limit are still missed for burst, pass-through, dormant reactivation, spending spike, profile mismatch, fan-in, fan-out and six-account rings. Limits were not lowered to match the generator's evasive values.

## Release acceptance

| Gate | Evidence or remaining work |
| --- | --- |
| NFR-01–03, NFR-06–07 | Load, queue timing, reconciliation and index checks passed locally and with four logical CPUs in Docker. k6 also passed locally at 100,000 fixture transactions. The formal reference-host run remains open. [Verification](verification.md) |
| NFR-04 | A real worker interruption rolled back its in-flight evaluation, and a fresh worker persisted the result once. [Verification](verification.md) |
| NFR-05 | Compose restart policies are in place. The dedicated two-hour rehearsal remains open. [Deployment](deployment.md) |
| NFR-08–09, NFR-11–13, NFR-15 | Automated role, ledger, coverage, audit, security and browser checks provide evidence. Human keyboard and participant walkthroughs remain part of sign-off. [Verification](verification.md) |
| NFR-10 | Five-person unaided usability trial remains open. |
| NFR-14 and NFR-16 | HTTPS startup and restoration into a new database were exercised. [Deployment](deployment.md) |

The PRD assigns staff TOTP, notifications, shadow rules, PDF export, fraud sequence signals and compensating reversals to optional or future scope. The core case report is downloadable HTML. The submitted version defines no reversal API. Three of these have been added since: staff TOTP as [two-step sign-in](two-step-sign-in.md), which customers can use too, notifications as [live alerts](live-alerts.md), and reversals in one case, the [refund of a reported payment](fraud-reports.md).
