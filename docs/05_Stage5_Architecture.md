# Stage 5: Technical Architecture

**Date:** 2 December 2026. Builds on [Stage 4](04_Stage4_Product_Blueprint.md). Items marked **(DEC-nn)** await approval in [Stage 7](06_Stage6_7_Feasibility_and_Decisions.md). Targets are prototype targets.

## 1. Technology stack

| Concern | Choice | Alternatives | Why | Cost or drawback |
|---|---|---|---|---|
| Frontend | React + TypeScript + Vite | JavaScript; Next.js | Keeps baseline; types shared with API; no server rendering needed | TypeScript learning |
| UI kit | One accessible component library (MUI proposed) | Ant Design, hand-built | Tables, forms, accessibility | Bundle size; generic look unless themed |
| Server state | TanStack Query; local React state | Redux | Most state is server data | One more concept |
| Charts | Recharts | Chart.js | Baseline option; React-native API | Weak for very large series |
| Graph view | Cytoscape.js | React Flow, D3 | Built for network graphs | Imperative API |
| Backend | Node.js + Express + TypeScript | NestJS, Spring Boot, FastAPI | Keeps baseline | Structure must be enforced by convention |
| Validation | Zod schemas | Joi | Shared types and runtime checks | none significant |
| Database | **PostgreSQL (DEC-01)** | MongoDB | See below | Departs from baseline |
| Data access | SQL-first query builder with migrations (Kysely or Knex) | Prisma | Explicit locking and recursive queries | More SQL to write |
| Background work | Worker process polling an outbox table | Redis + BullMQ, Kafka | One datastore; no lost hand-off | Polling delay; limited throughput |
| Redis | Not used | | No current need | In-memory rate limits reset on restart and assume one API instance |
| ML (stretch) | Python batch job with scikit-learn | FastAPI service | Batch scoring needs no network service | Scores are not instant |
| Password hashing | **Argon2id (DEC-04)** | bcrypt (baseline) | bcrypt ignores input beyond 72 bytes, awkward with long passphrases | Native dependency |
| Tests | Vitest, Supertest, Playwright, k6 | Jest, Cypress | Covers unit to load | Setup effort |
| Delivery | Docker Compose, GitHub Actions | Manual | Repeatable demo | Container learning |
| Logging | Structured JSON logs (pino), health endpoints | ELK, Grafana stack | Enough for prototype | No central search |

### Database comparison

| Criterion | PostgreSQL | MongoDB |
|---|---|---|
| Ledger integrity | Foreign keys, check constraints, row locks | Multi-document transactions need a replica set; fewer cross-document constraints |
| Data shape | Highly relational: accounts, entries, alerts, cases | Flexible documents suit evidence snapshots (PostgreSQL JSONB also does) |
| Graph traversal | Recursive queries | `$graphLookup`, with version-dependent memory behaviour (Stage 2, R11) |
| Team and baseline | Change from PRD | Already specified |

**Recommendation:** PostgreSQL. **If MongoDB is mandated:** keep every design below, run a single-node replica set, enforce relationships in services, store money as 64-bit integers, and add about 2 person-weeks of consistency testing (estimate).

## 2. Architecture

A **modular monolith**: one codebase, two processes (API and worker), one database.

| Component | Responsibility | May write |
|---|---|---|
| Identity | Login, sessions, permissions | users, sessions |
| Banking | Customers, accounts, beneficiaries, restrictions | customers, accounts, restrictions |
| Ledger | Atomic posting | transactions, ledger entries, balances, outbox |
| Monitoring (worker) | Evaluation, scoring, alerting | evaluations, alerts |
| Investigation | Alerts, cases, evidence, approvals | alerts, cases, approvals |
| Rule lab | Versions and backtests | rules, backtests |
| Analytics | Read-only queries | none |
| Audit | Append and verify | audit log (insert only) |

Modules call each other through service interfaces; no module writes another's tables, except audit append and approved restrictions applied through Banking.

### D1. System context

```mermaid
flowchart LR
  C[Customer] --> P[ClearTrail prototype]
  T[Teller] --> P
  I[Investigator] --> P
  S[Supervisor] --> P
  A[Rule administrator] --> P
  G[Scenario generator - developer tool] --> P
```

There are no external banking, payment, screening or regulatory systems.

### D2. High-level architecture

```mermaid
flowchart TB
  UI[React web app] -->|HTTPS REST| API[Express API]
  API --> DB[(PostgreSQL)]
  W[Evaluation and backtest worker] --> DB
  ML[Optional Python batch scorer] -.-> DB
```

The API and worker communicate only through the database. Notifications, if built, are rows read by the UI.

### D3. Transaction lifecycle

```mermaid
stateDiagram-v2
  [*] --> Requested
  Requested --> Rejected: validation, funds, restriction, limit
  Requested --> Posted: atomic commit
  Posted --> Reversed: compensating entry, optional
  Rejected --> [*]
```

Evaluation status is tracked separately on the outbox task: PENDING, DONE, or FAILED after 5 attempts. There is no AML "held" state.

## 3. Transaction processing

1. Authenticate; check permission and ownership of the source account.
2. Require an `Idempotency-Key` header. Same key and same body returns the original response; same key with a different body returns 409.
3. Validate: amount is a positive integer number of paise within limits; accounts differ.
4. In one database transaction:
   1. lock the affected customers in ID order, then the accounts in ID order;
   2. check status and restrictions, then available balance;
   3. insert the transaction and two balancing ledger entries (cash and external payments use internal contra accounts);
   4. update balances;
   5. insert one outbox task per affected customer;
   6. insert the audit event;
   7. store the idempotency result.
5. Commit, then respond. The response never contains AML data.

A failure before commit leaves nothing behind. A failure after commit cannot lose evaluation, because the task committed with the money. Rejected requests are logged and audited with a reason code but create no ledger entry. Timestamps are assigned by the server in UTC; only the seed loader may set historical times.

Locking the customer serialises that customer's postings, so each has a monotonic sequence number used for time windows.

### D4. AML evaluation sequence

```mermaid
sequenceDiagram
  participant API
  participant DB
  participant W as Worker
  API->>DB: commit transaction, entries, outbox task
  W->>DB: claim task with FOR UPDATE SKIP LOCKED
  W->>DB: read active rule versions and history up to the transaction sequence
  W->>W: evaluate rules, score, apply floors
  W->>DB: insert evaluation and results
  alt alert required
    W->>DB: create alert or attach to open alert
    W->>DB: append audit event
  end
  W->>DB: mark task DONE
```

All writes by the worker for one task commit together. A unique key on (transaction, customer, run type) makes retries harmless.

## 4. AML engine

**Representation:** rule type is code; parameters, points, floor, policy and enabled flag are data in an immutable **rule version** validated against the type's schema. Changing values needs no code. A new rule type does.

Version states: DRAFT → PENDING_APPROVAL → ACTIVE → RETIRED, or REJECTED. One ACTIVE version per rule. Disabling is a new version with `enabled = false`.

```text
evaluate(txn, customer, ruleSet, history):
  results = []
  for rule in ruleSet ordered by code:
     if not rule.enabled: continue
     r = evaluator[rule.type](txn, history within rule.window and sequence <= txn.sequence, rule.params)
     results.append(r)                      # matched, observed, threshold, contributingTxnIds
  hits = results where matched
  if hits is empty: return score 0, LOW, no alert
  raw   = sum(hit.points) + contextPoints(customer.riskAtEvaluation)
  score = min(100, raw)
  level = max(band(score), max(hit.floor for hit in hits))
  alert = score >= 61 or any(hit.policy == ALWAYS)
  return score, raw, level, alert, results
```

The evaluator is a pure function, so unit tests, live evaluation, replay and backtesting share it. A rule error fails the whole task and is retried; partial evaluations are never saved. Execution order does not change the result.

**Alert deduplication:** a new alerting evaluation attaches to the customer's open alert (any status except CLOSED) whose last activity is within 7 days; otherwise it creates a new alert. The alert takes the highest score and level and the union of rules. Attaching to an alert in PENDING_APPROVAL cancels the pending request and returns it to IN_REVIEW. Closed alerts are never reopened; later activity creates a new alert linked to the previous one. Trade-off: unrelated patterns may share an alert.

**Replay:** reruns the stored rule versions, risk context and contributing sequence range, then compares output.

**Backtest:** runs a draft rule set over a chosen period in the worker, writes only backtest tables, and reports alerts added, removed and unchanged against the active set. Limit: 90 days or 100,000 transactions.

### D5. Alert investigation

```mermaid
stateDiagram-v2
  [*] --> NEW
  NEW --> IN_REVIEW: claim or assign
  IN_REVIEW --> PENDING_APPROVAL: propose closure HIGH or CRITICAL
  IN_REVIEW --> CLOSED: close LOW or MEDIUM with rationale
  IN_REVIEW --> ESCALATED: add to case
  PENDING_APPROVAL --> CLOSED: supervisor approves
  PENDING_APPROVAL --> IN_REVIEW: supervisor returns
  ESCALATED --> CLOSED: case closed
```

Alert dispositions: FALSE_POSITIVE, INCONCLUSIVE. Case states: INVESTIGATING → PENDING_APPROVAL → CLOSED (or back). Case outcomes: SUSPICIOUS_SIMULATED, NOT_SUSPICIOUS, INCONCLUSIVE. A suspicious outcome is only possible through a case. Closing a case closes its alerts with the mapped disposition.

## 5. Network analysis

Edges are built from ledger transfers in a date window and aggregated per account pair. The view expands at most 3 hops and 150 nodes and says when results are truncated. Cycle detection (R09) is a depth-first search from the current transfer backwards in time, maximum length 5, 7 days, with amount ratio pruning. Customer links by shared beneficiary or synthetic phone are shown as a different edge type and are not scored.

## 6. Optional AI/ML pipeline

### D6

```mermaid
flowchart LR
  H[(Synthetic history)] --> F[Customer-day features]
  F --> TR[Train on earlier period]
  TR --> M[Versioned model file]
  F --> SC[Batch score]
  M --> SC
  SC --> R[(anomaly_scores)]
  R --> UI[Separate indicator and queue sort]
  L[Generator labels] -.evaluation only.-> EV[Metrics report]
  SC --> EV
```

Features and metrics are defined in Stage 2, C1. Split by time, fit preprocessing on training data only, keep labels out of features, hold out one typology and one generator seed. The score never changes rule score, level or alert creation. **Entry gate:** layer 3 done, a Python owner, and an explanation spike showing per-score feature contributions. **Release gate:** beats a z-score baseline on precision at K for held-out scenarios; otherwise report the negative result and do not ship it in the queue.

## 7. Data model

Conventions: `id` UUID primary key; `created_at` UTC; money `BIGINT` paise; mutable workflow rows carry `version` for optimistic locking. Retention: nothing is auto-deleted in the prototype; a real system would need a legal retention schedule.

| Entity | Key fields (type) | Constraints and indexes | Sensitive |
|---|---|---|---|
| users | email citext, password_hash text, role enum, status enum, failed_count int, locked_until timestamptz | unique email | email, hash |
| sessions | user_id FK, family_id uuid, token_hash text, expires_at, revoked_at | unique token_hash; index user_id | token hash |
| customers | user_id FK, full_name text, phone text (synthetic), occupation_code text, declared_turnover bigint, kyc_status enum | unique user_id; index phone | name, phone, turnover |
| customer_risk_history | customer_id FK, rating enum, factors jsonb, source (computed, override), reason, actor_id | index (customer_id, created_at desc) | rating |
| accounts | customer_id FK nullable for internal, number text, type enum, balance bigint, restriction enum (NONE, DEBIT, FULL), closed_at | unique number; check balance ≥ 0 for customer accounts | number, balance |
| beneficiaries | customer_id FK, name text, account_number text, bank_code text, status | unique (customer, account_number, bank_code) | number |
| transactions | type enum, channel enum, amount bigint, source_account_id, target_account_id, purpose_code, status, initiated_by, reference | check amount > 0; index (source, created_at), (target, created_at) | counterparties |
| ledger_entries | transaction_id FK, account_id FK, direction enum, amount bigint, balance_after bigint | two per transaction, equal and opposite (service rule, reconciliation test) | balance |
| idempotency_keys | user_id, key text, request_hash, response jsonb, status_code | unique (user_id, key) | response |
| outbox_tasks | transaction_id, customer_id, customer_seq bigint, status, attempts, next_attempt_at, last_error | unique (transaction_id, customer_id); index (status, next_attempt_at) | |
| aml_rules | code text, type text, name, description, checklist jsonb | unique code | |
| aml_rule_versions | rule_id FK, number int, params jsonb, points int, floor enum, policy enum, enabled bool, status, author_id, approver_id | check points 0–100; approver ≠ author; one ACTIVE per rule | parameters |
| evaluations | transaction_id, customer_id, run_type, rule_set jsonb, risk_context, raw_points, score, level, alert_required, engine_version | unique (transaction_id, customer_id, run_type) | all |
| evaluation_results | evaluation_id FK, rule_version_id FK, matched bool, observed jsonb, threshold jsonb, points, contributing_txn_ids uuid[] | index evaluation_id | all |
| alerts | customer_id FK, status, level, score, assignee_id, disposition, rationale, previous_alert_id, last_activity_at, version | index (status, level, created_at), assignee, customer | all |
| alert_evaluations | alert_id, evaluation_id | composite primary key | |
| cases | number, customer_id, status, owner_id, outcome, summary, version | unique number | all |
| case_alerts | case_id, alert_id | unique alert_id | |
| case_events | case_id, kind (note, status, assignment), body text, actor_id | append only | free text |
| evidence_items | case_id, source_type, source_id, snapshot jsonb, sha256, added_by | append only | snapshot |
| approvals | kind (alert_close, case_close, restriction, rule_version, risk_override), target_id, payload jsonb, requested_by, decided_by, status, reason | decided_by ≠ requested_by; one PENDING per (kind, target) | payload |
| backtest_runs | rule_version_ids, period, status, summary jsonb, requested_by | | |
| backtest_hits | run_id, transaction_id, customer_id, change (added, removed, same) | index run_id | all |
| audit_log | seq bigint, actor_id, action, resource_type, resource_id, metadata jsonb, request_id, prev_hash, hash | unique seq; application role has insert and select only | metadata |
| anomaly_scores (stretch) | customer_id, day, model_version, percentile, contributions jsonb | unique (customer, day, model) | all |

Relationship chain: **transaction → evaluation (per affected customer) → evaluation results (per rule) → alert (many evaluations) → case (many alerts)**. Risk data lives only in monitoring tables, never on transactions.

### D7. Database relationships

```mermaid
erDiagram
  USERS ||--o| CUSTOMERS : has
  USERS ||--o{ SESSIONS : opens
  CUSTOMERS ||--o{ ACCOUNTS : owns
  CUSTOMERS ||--o{ BENEFICIARIES : saves
  CUSTOMERS ||--o{ CUSTOMER_RISK_HISTORY : rated
  TRANSACTIONS ||--|{ LEDGER_ENTRIES : posts
  ACCOUNTS ||--o{ LEDGER_ENTRIES : receives
  TRANSACTIONS ||--o{ OUTBOX_TASKS : queues
  TRANSACTIONS ||--o{ EVALUATIONS : assessed
  AML_RULES ||--|{ AML_RULE_VERSIONS : versioned
  EVALUATIONS ||--o{ EVALUATION_RESULTS : contains
  AML_RULE_VERSIONS ||--o{ EVALUATION_RESULTS : used
  ALERTS ||--|{ ALERT_EVALUATIONS : groups
  EVALUATIONS ||--o| ALERT_EVALUATIONS : linked
  CASES ||--|{ CASE_ALERTS : includes
  ALERTS ||--o| CASE_ALERTS : escalated
  CASES ||--o{ CASE_EVENTS : timeline
  CASES ||--o{ EVIDENCE_ITEMS : holds
```

## 8. API

Base `/api/v1`. All routes except register, login, refresh and health need a bearer token. Lists take `page`, `pageSize` (max 100) and `sort`, and return `{items, total}`. Errors return `{error:{code,message,details,requestId}}`: 400 invalid, 401 unauthenticated, 403 forbidden, 404 absent **or not owned**, 409 conflict or stale version, 422 business rejection, 429 throttled, 500 unexpected. Roles: C customer, T teller, I investigator, S supervisor, A admin.

| Method and path | Roles | Request or query | Success | Specific errors |
|---|---|---|---|---|
| POST /auth/register | Public, creates C only | email, password, name, phone, occupationCode, declaredTurnover | 202 neutral message | 400, 429 |
| POST /auth/login | Public | email, password | 200 access token, refresh cookie | 401, 429 |
| POST /auth/refresh | Cookie | none | 200 rotated tokens | 401, reuse revokes family |
| POST /auth/logout | Any | none | 204 | |
| GET /me | Any | | profile, role | |
| GET, POST /admin/users | A | filters; email, role | list; 201 | 409 |
| PATCH /admin/users/:id | A | status | 200 | 409 |
| GET /customers | T, I, S | q, risk | list, masked; no risk fields for T | |
| GET /customers/:id | C own, T, I, S | | profile; risk only for I, S | 404 |
| GET /customers/:id/risk | I, S | | rating, factors, history | |
| POST /customers/:id/risk-override | I | rating, reason | 202 approval | 409 |
| GET /accounts | C | | own accounts | |
| POST /accounts | C, T | type, customerId for T | 201 | 422 limit |
| GET /accounts/:id | C own, T, I, S | | detail | 404 |
| GET /accounts/:id/transactions | C own, I, S | from, to, type, minAmount, maxAmount | list | 400 |
| GET /accounts/:id/statement | C own, I, S | from, to (max 366 days) | CSV | 400 |
| GET, POST /beneficiaries | C | name, accountNumber, bankCode | list; 201 | 409, 422 |
| DELETE /beneficiaries/:id | C | | 204 | 404 |
| POST /transfers | C | sourceAccountId, beneficiaryId or own targetAccountId, amountPaise, purposeCode | 201 receipt | 409, 422 |
| POST /cash-transactions | T | accountId, kind, amountPaise, reference | 201 | 409, 422 |
| GET /transactions | I, S | accountId, customerId, dates, type, amount | list | |
| GET /transactions/:id | C party, T own posting, I, S | | detail without AML data | 404 |
| POST /accounts/:id/restriction-requests | I, S | target (NONE, DEBIT, FULL), reason, caseId | 202 approval | 409 |
| GET /approvals | S | kind, status | list | |
| POST /approvals/:id/decision | S | decision, reason, version | 200 | 403 self, 409 |
| GET /alerts | I, S | status, level, rule, assignee, customer, dates | queue | |
| GET /alerts/:id | I, S | | alert, evaluations, results, related | 404 |
| POST /alerts/:id/assign | I self, S any | assigneeId, version | 200 | 409 |
| POST /alerts/:id/disposition | I assignee | disposition, rationale, version | 200 or 202 | 403, 409 |
| GET /alerts/:id/replay | I, S | | match flag and differences | |
| GET, POST /cases | I, S | alertIds, summary | list; 201 | 409 already in case |
| GET /cases/:id | I, S | | case, alerts, timeline, evidence | 404 |
| POST /cases/:id/alerts | I owner | alertId, version | 200 | 409 |
| POST /cases/:id/notes | I, S | body (1–4000) | 201 | 422 closed |
| POST /cases/:id/evidence | I owner | sourceType, sourceId | 201 snapshot | 422 |
| POST /cases/:id/closure | I owner | outcome, rationale, version | 202 approval | 409 |
| GET /cases/:id/report | I, S | | report marked simulation | |
| GET /network/accounts/:id | I, S | from, to, depth ≤ 3 | nodes, edges, truncated | 400 |
| GET /rules | S, A | | rules and active versions | |
| POST /rules/:id/versions | A | params, points, floor, policy, enabled, baseVersion | 201 draft | 400, 409 |
| POST /rule-versions/:id/submit | A | | 202 approval | 409 |
| POST /backtests | A, S | versionIds, from, to | 202 run id | 422 limit |
| GET /backtests/:id | A, S | | status, summary, hits | 404 |
| GET /analytics/overview | I, S | from, to | KPIs | |
| GET /analytics/rules | S, A | from, to | rule productivity | |
| GET /audit-events | S | actor, action, resource, dates | list | |
| POST /audit/verify | S | | valid flag, first bad seq | |
| GET /system/health | Public liveness; A detail | | status, queue depth, failed tasks | |
| POST /system/tasks/:id/retry | A | | 202 | 409 |

Rule creation of new types has no endpoint by design. Layer 1 uses seeded active rule versions.

```json
POST /api/v1/transfers
Idempotency-Key: 7f1c0f5e-2c7b-4d0a-9a55-0e4b7a1d9c31
{ "sourceAccountId": "a1…", "beneficiaryId": "b7…", "amountPaise": 95000000, "purposeCode": "FAMILY" }

201 Created
{ "transactionId": "t9…", "status": "POSTED", "amountPaise": 95000000,
  "postedAt": "2026-12-02T10:15:30Z", "balanceAfterPaise": 205000000 }
```

```json
GET /api/v1/alerts/al42   (response, abbreviated)
{ "id": "al42", "status": "IN_REVIEW", "score": 75, "level": "HIGH",
  "results": [
    { "rule": "R03", "version": 2, "points": 50,
      "observed": { "inBandCount": 3, "windowDays": 7, "totalPaise": 285000000 },
      "threshold": { "minCount": 3, "bandPaise": [90000000, 100000000] },
      "contributingTransactionIds": ["t1", "t5", "t9"] },
    { "rule": "R02", "version": 1, "points": 25,
      "observed": { "count": 6, "windowMinutes": 10 },
      "threshold": { "moreThan": 5 },
      "contributingTransactionIds": ["t4", "t5", "t6", "t7", "t8", "t9"] } ],
  "contextPoints": 0 }
```

## 9. Security model

| Control | Design |
|---|---|
| Passwords | Argon2id; minimum 15 characters and no periodic change (Stage 2, R9); accept at least 64 characters and impose no composition rules (verify against NIST before the final PRD) |
| Tokens | 15-minute access token held in memory; opaque rotating refresh token, hashed server-side, in an HttpOnly, Secure, SameSite=Strict cookie; 8-hour absolute life |
| Throttling | After 5 failures in 15 minutes, delay further attempts for 15 minutes; per-IP limit as well (prototype values) |
| Authorization | Default deny; permission check, then ownership query; role-specific response schemas |
| Separation | Requester cannot decide own approval; admin cannot read cases; investigator cannot edit rules |
| Tipping-off | Customer and teller responses are built from allow-lists with no risk, alert or case fields; tests assert this |
| Input | Schema validation, parameterised SQL, output encoding, CSV formula neutralisation in statements |
| Transport and headers | TLS at the reverse proxy, CSP, strict CORS |
| Secrets | Environment injection, never committed; separate database roles for migration and application |
| Audit | Each hash covers the previous hash and canonical record, appended under a lock. Detects edits and gaps, but not a full rewrite or tail truncation unless the latest hash is also stored outside the database |
| Masking | Account numbers show last 4 digits outside detail views |

## 10. Deployment

### D8

```mermaid
flowchart LR
  B[Browser] -->|TLS| RP[Reverse proxy and static web]
  subgraph Host[Single Docker Compose host]
    RP --> API[API container]
    API --> DB[(PostgreSQL volume)]
    W[Worker container] --> DB
    ML[Optional scorer job] -.-> DB
  end
```

Demonstration on a laptop is the baseline. Cloud hosting is optional and not required. Backup is a scripted database dump with one tested restore.

**Known limits:** single host, no high availability, polling worker, serialised audit appends, and per-instance rate limits.
