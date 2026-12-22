# Stage 1: Assessment of PRD v2.0

**Subject:** Retail Banking & AML Transaction Monitoring, PRD v2.0 (10 September 2026)
**Assessment date:** 2 December 2026
**Basis:** Full text, tables and all seven embedded diagrams. No external research yet, so statements about regulation or industry practice are marked *(to verify)*.
**Standing caveat:** All thresholds and scores are educational assumptions. They are not CBA policy, regulatory thresholds or legal advice.

---

## 1. Verdict

The PRD is a sound **concept baseline**: coherent identity, honest about being a prototype, and small enough to build. It is not yet an **implementation specification**. Its default scoring does not support its own demo, its data model cannot represent the patterns AML monitoring exists to find, and the investigation side is a single "review" action.

## 2. What is well designed (retain)

| Strength | Why it is worth keeping |
|---|---|
| Explicit prototype disclaimer on thresholds | Prevents false regulatory or CBA claims |
| Clear end-to-end path: transaction → evaluation → score → alert → human review → audit | This is the product's spine |
| Human review before action | Detection informs; people decide |
| Rules stored as data, independently testable, with risk points | Good basis for explainability and configuration |
| Score capped at 100 with additive, visible contributions | Simple to explain and unit test |
| Server-side RBAC, bcrypt, owner-only customer access, no secrets in responses | Correct security baseline |
| Edge cases already named (idempotency, UTC, disabled rules, duplicate alerts) | Shows awareness; needs specified behaviour |
| Demo step: disable a rule and show changed evaluation | Strong, verifiable demonstration |
| Explicit out-of-scope list and "finish MVP first" | Controls scope growth |

## 3. Critical defects

### 3.1 No headline AML scenario raises an alert on its own

Alerts are created only for HIGH or CRITICAL (score 61+). MEDIUM is "monitor / review as configured", and no such configuration is defined.

| Scenario | Score | Level | Alert? |
|---|---|---|---|
| High value only (₹12L) | 40 | MEDIUM | No |
| High value + maximum customer risk | 40 + 20 = 60 | MEDIUM | No |
| High frequency only | 25 | LOW | No |
| Structuring only | 30 | LOW | No |
| Structuring + high frequency | 55 | MEDIUM | No |
| Structuring + maximum customer risk | 50 | MEDIUM | No |
| High value + high frequency | 65 | HIGH | Yes |
| PRD worked example (40 + 25 + customer 10) | 75 | HIGH | Yes |

**Consequence:** the three demo scenarios in §21 produce no alert for a customer with no added context. Textbook structuring is classed LOW. This conflicts with the §20 criterion that these scenarios can generate alerts.

**Direction for redesign:** separate *rule severity* from *score*. Allow a rule to force an alert, or recalibrate points and bands, and verify the choice with a scenario test table.

### 3.2 The data model cannot represent money movement

- `transactions` has one `accountId` and no counterparty, direction, status, currency, channel, idempotency key or resulting balance.
- A transfer cannot be reliably traced from sender to receiver, so circular flows, layering, fan-in/fan-out and shared-beneficiary analysis are impossible.
- There is no beneficiary or payee entity although "payments" are in scope.
- The money data type is unspecified. Floating-point amounts would corrupt balances.
- There is no ledger, so a balance cannot be reconciled against history.

### 3.3 Alerts and evaluations are not reproducible

- FR-07 requires stored, traceable evaluation, but no collection stores evaluations.
- Rules have no versions. After an edit, nobody can show which configuration produced an old alert.
- `amlRules` has a single `threshold` field. Frequency needs a count and window; structuring needs a band, minimum count, window and aggregate.
- `amlAlerts` hangs off one `transactionId`, but structuring and frequency are patterns over many transactions.

### 3.4 Customers could learn they are under suspicion

`riskScore` and `riskLevel` sit on the transaction record, and the account owner can read transaction history. Nothing requires these fields to be removed from customer responses or statements. Real AML regimes generally prohibit "tipping off" *(to verify, FATF Recommendation 21)*.

## 4. Weak or ambiguous specification

| Area | Gap |
|---|---|
| High frequency | Per account or per customer? Does the current transaction count? Which types and directions? Rolling or fixed window? |
| Structuring | "Just below" and "multiple" are undefined; no window; splitting across accounts or channels evades it |
| Location risk (0–20) | No data source, scoring function or trust model. A client-supplied location is spoofable |
| Customer risk (0–20) | Nothing assigns or updates `customers.riskLevel`; the "High Risk Customers" KPI refers to an undefined "prototype model" |
| Alert lifecycle | No status values or transitions. "Escalate" has no recipient or next state |
| Freeze | Debits, credits or both? Reason, approval, effect on pending items? |
| Processing | Synchronous or asynchronous evaluation? What if the transaction commits and evaluation fails? |
| Atomicity | Stated as a goal only. In MongoDB, multi-document transactions require a replica set |
| Duplicate alerts | "Same transaction/rule" does not stop one structuring burst creating a stream of alerts |
| Deposits and withdrawals | Unclear whether customers self-serve cash operations, which is not realistic without a simulated channel |
| Accounts | No account creation, types, multiple-account behaviour or limits |
| KPIs | "Suspicious Transactions" mixes open, cleared and confirmed alerts; no formulas or time basis |
| Performance | "Sub-2-second" has no percentile, load or data volume |
| Missing NFRs | Availability, backup and recovery, privacy, retention, accessibility, observability targets |

## 5. Security and governance gaps

| Gap | Risk |
|---|---|
| Role assignment at public registration not restricted | Self-registration as Employee or Admin |
| No defined way to provision staff users | Ad hoc database edits |
| Employee and "Compliance Reviewer" merged; Employee and Admin can both review and freeze | No segregation of duties |
| Rule changes need no second approval | One administrator can silently disable detection |
| No token lifetime, refresh, revocation, storage or logout | Stolen JWT stays usable |
| No rate limiting, lockout or MFA | Credential stuffing |
| Audit logs have no integrity protection, read API or access control | Undetectable tampering |
| Login failures and sensitive data views not audited | Weak accountability |
| No masking of account numbers or personal data | Over-exposure to staff |

## 6. API and traceability gaps

| Capability in scope | Missing |
|---|---|
| Statements | No endpoint and no functional requirement |
| Employee search of customers and transactions | No list or search endpoints |
| Dashboards and analytics | No endpoints |
| Audit logging | No read endpoint |
| Accounts | No create or "list my accounts" |
| Sessions | No logout or refresh |
| Rules | Diagram shows "Create"; no create endpoint |
| User administration | None |

`GET /api/transactions/:accountId` reads as a transaction ID; prefer `/api/accounts/:id/transactions`. The error convention omits 409 (conflict, duplicate), 422 (business rejection) and 429 (rate limit). Ten FRs cannot trace the full scope, and none has failure behaviour or testable Given/When/Then criteria.

## 7. Diagrams and document structure

- §12 Architecture is a single sentence; no components, boundaries or deployment.
- The AML workflow diagram chains High Value → Frequency → Structuring, although §10 says rules are independent.
- The dashboard "wireframe" is a flowchart of labels.
- The data relationship diagram omits `auditLogs` and cardinalities.

## 8. Features that are too basic

| Current | Stronger form |
|---|---|
| Alert list with review button | Case management: assignment, queue, evidence, notes, timeline, escalation, four-eyes closure |
| Three transaction rules | Behaviour-relative rules: baseline deviation, rapid in-out, dormant reactivation, fan-in/fan-out, cycles |
| Static customer risk level | Computed, explained, time-decaying risk profile |
| Enable/disable rules | Versioned rules with **backtesting**: preview alert impact before activation |
| Count KPIs | Alert aging, disposition outcomes, rule precision from investigator decisions |
| Manual demo data | Seeded synthetic generator with labelled scenarios |

## 9. Retain, redesign, extend, remove

| Decision | Items |
|---|---|
| **Retain** | Product identity, three-role starting point, rule-based explainable core, 0–100 score, React and Node/Express, bcrypt, human-in-the-loop |
| **Redesign** | Scoring and alert thresholds, transaction and ledger model, rule schema, alert model, session handling, choice of database (re-evaluate MongoDB against PostgreSQL in Stage 5) |
| **Extend** | Rule versioning and evaluation records, case workflow, counterparties, permissions, audit integrity, analytics, testing and NFRs |
| **Remove or defer** | Location risk until a defined simulated source exists; self-service cash deposit and withdrawal as an unrestricted customer action (make it a simulated teller channel) |

## 10. Likely architectural changes

1. Double-entry style ledger with counterparties and idempotency keys.
2. AML evaluation decoupled from posting, using a reliable hand-off (outbox pattern) so no transaction goes unevaluated.
3. Separate records for rule versions, evaluations, alerts and cases.
4. A history and aggregation layer for time-window and baseline features.
5. A separate Python service **only if** ML is selected.
6. Graph analysis computed from relational or document data first; a graph database needs separate justification.

## 11. Implementation difficulty

| Capability | Difficulty | Main reason |
|---|---|---|
| Correct, concurrent, idempotent transfers | Medium to high | Race conditions and consistency |
| Versioned rule engine with time windows | Medium | Schema design and boundary testing |
| Case management workflow | Medium | State machine and permissions |
| Rule backtesting | Medium | Needs deterministic replay |
| Anomaly detection with honest evaluation | High | No real labels; synthetic data leakage |
| Graph cycle and cluster detection with visualization | Medium to high | Algorithm bounds and readable UI |
| Fraud signals (device, login behaviour) | Medium | Mostly simulated inputs |
| Tamper-evident audit | Low to medium | Hash chaining; limits must be stated |

## 12. Assumptions embedded in PRD v2.0

| ID | Assumption | Status |
|---|---|---|
| A-01 | ₹10,00,000 threshold and point values | Declared; needs calibration |
| A-02 | Single currency (INR) | Undeclared. A CBA-branded exercise using rupees needs an explicit statement of fictional jurisdiction |
| A-03 | All data is synthetic | Implied by out-of-scope; should be mandatory |
| A-04 | One account per transaction is sufficient | Rejected (§3.2) |
| A-05 | Four weeks is enough | Unverified. The PRD is dated 12 weeks ago, so current schedule status is unknown |
| A-06 | Five workstreams can be staffed | Team size not stated |
| A-07 | Evaluation can run inline | Undeclared |

## 13. Opportunities to take into Stage 2

1. **Explainable evidence:** each alert shows the rule version, observed values, thresholds, contributing transactions and suggested next checks.
2. **Rule simulation and backtesting** against historical synthetic data.
3. **Investigation workbench** with case lifecycle and supervisor approval.
4. **Fund-flow graph** for cycles, layering and shared counterparties.
5. **Behavioural baselines,** then an optional anomaly model shown beside the rule score, not silently added to it.
6. **Scenario generator and detection scorecard** measuring recall and false positives on labelled synthetic patterns, stated as synthetic-only results.
