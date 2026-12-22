# 18. End-to-End Workflows

{{include 04_Stage4_Product_Blueprint.md|## 8. User journeys|table}}

{{include 04_Stage4_Product_Blueprint.md|## 7. Action policy|table}}

## 18.1 Transaction lifecycle

{{mermaid 3}}

Evaluation status is tracked separately on the outbox task: PENDING, DONE, or FAILED after 5 attempts.

Reversal by compensating entry is an optional P2 feature and has no API in this version.

## 18.2 Notification and audit flow

Notifications are optional (P2). The only mandatory customer notice is the neutral restriction text on the account page. Audit events are written inside the same database transaction as the action they describe, so an action cannot exist without its record.

# 19. System Architecture

{{include 05_Stage5_Architecture.md|### D1. System context|body}}

{{include 05_Stage5_Architecture.md|### D2. High-level architecture|body}}

# 20. Component Architecture

{{include 05_Stage5_Architecture.md|## 2. Architecture|table}}

```mermaid
flowchart TB
  subgraph API[API process]
    ID[Identity] --> BK[Banking]
    BK --> LG[Ledger]
    INV[Investigation] --> BK
    RL[Rule lab]
    AN[Analytics]
  end
  subgraph WK[Worker process]
    MON[Monitoring] --> EV[Pure evaluator]
    BT[Backtest runner] --> EV
  end
  AUD[Audit]
  LG --> AUD
  INV --> AUD
  MON --> AUD
  RL --> AUD
  ID --> AUD
```

Modules call each other through service interfaces. No module writes another module's tables, except by appending audit events and by applying approved restrictions through Banking.

# 21. Transaction Processing Design

{{include 05_Stage5_Architecture.md|## 3. Transaction processing|text-before:### D4}}

| Outcome | Meaning | AML involvement |
|---|---|---|
| Accepted (posted) | Passed banking controls and committed | Evaluated afterwards |
| Rejected | Failed validation, funds, restriction or limit | None; reason audited |
| Held | Not implemented. Monitoring never holds money | None |
| Alerted after posting | Posted and later flagged | Human review decides next steps |

# 22. AML Detection Engine

## 22.0 Evaluation sequence

{{mermaid 4}}

{{include 05_Stage5_Architecture.md|## 4. AML engine|text-before:### D5}}

## 22.1 Rule catalogue

All values are editable assumptions.

{{include 04_Stage4_Product_Blueprint.md|### Rule catalogue|table}}

**Who each rule is evaluated for:** R01–R03 and R05, the initiating customer (the account holder for cash); R04 and R06, the customer whose money is going out; R07, any customer affected by the posting; R08, the receiver for fan-in and the sender for fan-out; R09, the customer whose transfer closes the cycle, with others listed as related. A large incoming transfer does not raise R01 against the receiver.

## 22.2 Detection method detail

| Code | Behaviour and why it may be suspicious | Data | Logic and type | Limitations | Explanation shown |
|---|---|---|---|---|---|
| R01 | Large single movement, possibly inconsistent with means | Amount | Rule: amount strictly above threshold | Legitimate large payments; avoidable by splitting | Amount, threshold, excess |
| R02 | Burst that may move funds before reaction | Timestamps | Rule: count in window (t−10 min, t] above 5 | Busy merchants | Count, window, transactions |
| R03 | Amounts clustered under a threshold suggest avoidance | Amounts, direction | Rule: 3 or more in band, same direction (outgoing, cash deposit or cash withdrawal), across the customer's accounts | Evaded by going below band; coincidences | Band, count, total, transactions |
| R04 | Money arrives and mostly leaves quickly, as with mule accounts | Credits, debits | Rule: outflows after a qualifying credit reach 80% within 24 h | Bill payment after non-salary income | Inflow, outflows, percentage, elapsed time |
| R05 | Idle account suddenly moves value | Last activity date | Rule | Seasonal use | Idle days, new amount |
| R06 | Sharp change from own history | 90 days of daily outflow | Statistical: (today − median) ÷ (1.4826 × max(MAD, 10% of median, ₹1,000)); median over active days | Cold start; slow drift learned | Today, median, deviation |
| R07 | Turnover far above declaration | 30-day credits, declared turnover | Rule | Stale or false declarations; a zero declaration relies on the minimum | Declared, observed, ratio |
| R08 | Collection or dispersal hub | Counterparties | Rule over distinct accounts | Landlords, clubs, small businesses | Counterparties and totals |
| R09 | Funds return to origin through intermediaries, possibly layering | Transfers | Graph search | Family transfers; sees only in-bank links; bounded | Path, amounts, times |

None of R01–R09 is machine learning.

## 22.3 Testability

The evaluator takes a transaction, a customer context, a rule set and a history list and returns results. It reads no clock, database or network, so every boundary can be unit tested.

# 23. Risk Scoring Framework

{{include 04_Stage4_Product_Blueprint.md|### Scoring and alert policy|text-before:**Customer risk rating**}}

| Indicator | Subject | Source | Combined with others? |
|---|---|---|---|
| Alert score and level | Transaction pattern | Rules plus context points | Context comes from customer rating once |
| Customer risk rating | Customer | Scorecard BR-26 | Supplies context points only |
| Network indicators | Account relationships | R08, R09 and graph view | Only through their rule points |
| Anomaly percentile (P2) | Customer-day | Isolation Forest | Never combined |

Account risk is not scored separately. This keeps any fact from being counted twice.

**Limitation:** a confirmed simulated case raises the customer rating, which raises later scores. Context points are capped at 20, expire after 12 months for that factor and cannot create an alert without a matched rule, but they can push a score-only combination over 61.

# 24. AI and Machine Learning Architecture (Optional, P2)

The core product contains no machine learning. R06 is a statistical baseline and must not be described as ML.

{{include 02_Stage2_Feature_Exploration.md|#### C1. Isolation Forest specification|table}}

{{include 05_Stage5_Architecture.md|### D6|body}}

| Technique | Decision |
|---|---|
| Local Outlier Factor | Offline comparison only |
| Supervised classifier | Offline experiment only; labels are our own construction |
| Clustering, drift monitoring | Later or optional |
| Sequence models, graph neural networks, false-positive suppression | Rejected |
| Language-model narratives | Not in scope; reports are templated |

# 25. Investigation and Case Management

## 25.1 Alert states

{{mermaid 5}}

Transition from PENDING_APPROVAL to IN_REVIEW also occurs automatically when new evidence attaches.

## 25.2 Case states

```mermaid
stateDiagram-v2
  [*] --> INVESTIGATING: escalate alerts
  INVESTIGATING --> PENDING_APPROVAL: propose closure
  PENDING_APPROVAL --> CLOSED: supervisor approves
  PENDING_APPROVAL --> INVESTIGATING: supervisor returns
  CLOSED --> [*]
```

## 25.3 Investigation flow

```mermaid
flowchart LR
  A[Alert in queue] --> B[Claim]
  B --> C[Read evidence and history]
  C --> D{Explained innocently?}
  D -->|Yes| E[Propose false positive]
  D -->|Needs work| F[Open case]
  F --> G[Graph, notes, evidence]
  G --> H[Optional restriction request]
  G --> I[Propose outcome]
  E --> J[Supervisor if HIGH or CRITICAL]
  I --> K[Supervisor approves or returns]
```

The case owner is the creating investigator; a supervisor may reassign by assigning its alerts. Only the owner pins evidence and proposes closure.

# 26. Dashboard Requirements

Every metric takes an inclusive date period in IST. Ratios with a zero denominator show "not available".

| KPI | Calculation | Dashboard |
|---|---|---|
| Total customers | Customer profiles existing at period end | Management |
| Transactions and value | Count and sum of posted transactions in period | Monitoring |
| Daily transaction volume | The above per IST day | Monitoring |
| Alerts created | Alerts created in period | Operations |
| Alert rate | Alerts created ÷ transactions evaluated in period | Operations |
| Suspicious transactions | Distinct contributing transactions of alerts closed CONFIRMED_SIMULATED in period | Management |
| Open alerts by level | Non-closed alerts now, grouped by level | Operations, Investigator |
| Alert age | Now minus creation of non-closed alerts; median and 90th percentile | Operations |
| Time to disposition | Close minus creation for alerts closed in period; median | Management |
| False-positive share | Alerts closed FALSE_POSITIVE ÷ alerts closed in period | Management |
| Rule productivity | Per rule: closed-confirmed alerts containing it ÷ closed alerts containing it | Rules |
| Investigator workload | Non-closed alerts and cases per assignee | Operations |
| High-risk customers | Customers whose current rating is HIGH | Risk |
| Risk distribution | Customers by current rating; alerts by level | Risk |
| Frozen accounts | Accounts with DEBIT or FULL restriction now, shown separately | Operations |
| Evaluation lag | Evaluation completion minus posting; 95th percentile | System |
| Synthetic recall | Injected scenarios alerted ÷ injected, per typology | Coverage |

False-positive share is not the statistical false-positive rate, which needs true negatives and is measured only on labelled synthetic data.

| Dashboard | Users | Charts and why |
|---|---|---|
| Operations | Supervisor, Investigator | Open alerts by level (what needs work), alert age distribution (backlog), workload bars (balance) |
| My work | Investigator | Assigned alerts and cases ordered by priority |
| Management | Supervisor | Alert trend, disposition mix, time to disposition |
| Risk | Supervisor, Investigator | Rating distribution with drill-down |
| Monitoring and system | Supervisor, Admin (system only) | Volume trend; queue depth and evaluation lag |

# 27. UX and Navigation Specification

## 27.1 Navigation

{{include 04_Stage4_Product_Blueprint.md|## 10. Navigation and scope|table}}

## 27.2 Pages

| Page | Users | Content, filters and actions | Empty and error states |
|---|---|---|---|
| Sign in / Register | Public | Forms with inline validation; password length meter | Generic credential error; throttle countdown |
| Overview | Customer | Account cards, recent activity, restriction notice | "Make or receive your first transaction" |
| Account detail | Customer | Balance, history table; date, type, amount filters; statement download | No matches with clear-filters action |
| Transfer | Customer | Source, payee, amount, purpose; review step; receipt | Field errors; rejection reason; safe retry with same key |
| Beneficiaries | Customer | List, add, remove with confirmation | Prompt to add first payee |
| Profile | Customer | Own details and declaration | Load error with retry |
| Cash counter | Teller | Customer search, account choice, amount, reference, confirmation | No customer found |
| My work | Investigator | Assigned alerts and cases, ages | "No assigned work" with link to queue |
| Alert queue | Investigator, Supervisor | Table: level, score, customer, rules, age, status, assignee; filters; claim | "No alerts match" |
| Alert detail | Investigator, Supervisor | Header with score, level, floor note; rule cards; transaction timeline; customer panel; checklist; related alerts; replay; disposition; escalate | Stale version prompts reload |
| Customer 360 | Investigator, Supervisor | Profile, rating factors and history, accounts, transactions, alerts, cases | Sections load independently |
| Case workspace | Investigator, Supervisor | Summary, alerts, timeline, notes, evidence, restriction request, closure, report | Closed cases are read-only |
| Network view | Investigator, Supervisor | Graph, depth and date controls, side panel, cycle highlight, table alternative | No transfers; truncation banner |
| Approvals | Supervisor | Pending requests with before and after values; approve or return | "Nothing awaiting you" |
| Dashboards | Per section 26 | Tiles, charts, period filter, drill-down | Per-tile loading and error |
| Rules | Admin, Supervisor | Rules, active parameters, version history, draft editor with schema validation | Invalid value explanations |
| Rule lab | Admin, Supervisor | Backtest setup, progress, added/removed alerts, coverage matrix | Failed run message |
| Audit | Supervisor | Event table, filters, verify chain | Verification failure banner |
| Staff users | Admin | List, create, disable | Duplicate email error |
| System health | Admin | Queue depth, lag, failed tasks, retry | "All tasks processed" |

## 27.3 Interaction, responsive and accessibility standards

| Topic | Expectation |
|---|---|
| Loading | Skeletons for tables and tiles; buttons disable while submitting |
| Success | Confirmation message with reference identifier |
| Errors | Plain language, next step and request identifier; no stack traces |
| Tables | Server pagination, sortable columns, filters preserved in the URL without personal data |
| Money and time | Indian digit grouping; times shown in IST |
| Risk display | Level shown as text and icon, never colour alone |
| Destructive or privileged actions | Confirmation showing the effect |
| Responsive | Customer pages usable from 360 px; staff pages designed for 1280 px and usable from 1024 px |
| Accessibility | Target WCAG 2.2 AA for customer pages and the alert workflow: keyboard operation, focus order, labels, contrast; graph has a table alternative |
| Visual style | Dense, calm enterprise layout; persistent "Educational prototype" banner |

# 28. Data Model

Conventions: UUID primary key `id`; `created_at` in UTC; money as BIGINT paise; mutable workflow rows carry `version`.

## 28.1 Entities

{{include 05_Stage5_Architecture.md|## 7. Data model|table}}

## 28.2 Purpose, relationships and retention

| Entities | Purpose | Relationships | Validation | Retention consideration |
|---|---|---|---|---|
| users, sessions | Identity and sessions | One user, many sessions; at most one customer profile | Enumerated role and status | Expired sessions may be purged after 30 days |
| customers, customer_risk_history | Profile, declaration and rating over time | Customer to accounts, beneficiaries, ratings | Turnover not negative | History kept for explanation |
| accounts, beneficiaries | Balances, restrictions, payees | Internal contra accounts have no customer | Unique numbers | Accounts are closed, not deleted |
| transactions, ledger_entries, idempotency_keys | Money movement and safety | Each transaction has two entries | Positive amounts | Immutable; corrections would be new entries |
| outbox_tasks | Guaranteed evaluation | One per transaction and affected customer | Attempts bounded | Completed tasks may be archived |
| aml_rules, aml_rule_versions | Configurable detection | Rule has many versions | Type schema | Never deleted |
| evaluations, evaluation_results | What the engine saw and decided | Per transaction and customer; one result per rule | Score range | Required for replay |
| alerts, alert_evaluations | Work items grouping evaluations | Many evaluations per alert | State machine | Kept with evaluations |
| cases, case_alerts, case_events, evidence_items | Investigation record | Case to many alerts and events | Single customer | Append-only parts never edited |
| approvals | Four-eyes record | Points to target by kind and identifier | Different decider | Permanent |
| backtest_runs, backtest_hits | Rule experiments | Run to hits | Period limits | May be purged |
| audit_log | Accountability | References actors and resources by identifier | Hash chain | Permanent in prototype |
| anomaly_scores (P2) | Advisory scores | Customer, day, model | Percentile 0–100 | Replaceable |

A real system would need a legally determined retention schedule; this prototype defines none.

The chain is: **transaction → evaluation (per affected customer) → evaluation results (per rule) → alert (many evaluations) → case (many alerts)**. Risk data is stored only in monitoring tables.

## 28.3 Relationships

{{mermaid 7}}

# 29. API Specification

{{include 05_Stage5_Architecture.md|## 8. API|table}}
| POST /auth/change-password | Any signed in | currentPassword, newPassword | 204, other sessions revoked | 400, 401 |
| GET /backtests | A, S | page | list of runs | |
| GET /rules/:id/versions | S, A | | version history | 404 |
| GET /analytics/coverage | S, A | | typology by rule matrix | |

Rule types cannot be created through the API.

## 29.1 Validation and error codes

| Rule | Detail |
|---|---|
| Unknown body fields | Rejected, except that a supplied role at registration is ignored |
| Amounts | `amountPaise` integer; decimals and strings rejected |
| Dates | ISO 8601; ranges validated |
| Business rejection codes | INSUFFICIENT_FUNDS, RESTRICTED, PAYMENT_NOT_COMPLETED, LIMIT, ACCOUNT_LIMIT |
| Conflict codes | STALE_VERSION, DUPLICATE, IDEMPOTENCY_MISMATCH, ALREADY_PENDING |

## 29.2 Examples

{{include 05_Stage5_Architecture.md|## 8. API|fences}}

```json
POST /api/v1/approvals/ap17/decision
{ "decision": "RETURN", "reason": "Please attach the source of the second inflow.", "version": 1 }

200 OK
{ "id": "ap17", "status": "RETURNED", "decidedAt": "2026-12-02T11:02:00Z" }
```

```json
422 Unprocessable Entity
{ "error": { "code": "INSUFFICIENT_FUNDS", "message": "The account does not have enough balance.",
             "details": [], "requestId": "req-8c1f" } }
```
