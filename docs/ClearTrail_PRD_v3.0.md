# ClearTrail: Retail Banking and AML Investigation Platform

**Product Requirements Document, version 3.0, 2 December 2026**

# 1. Document Control

| Field | Value |
|---|---|
| Document | ClearTrail: Retail Banking and AML Investigation Platform, Product Requirements Document |
| Version | 3.0 |
| Status | Draft for mentor review. Architecture decisions DEC-00 to DEC-07 and DEC-11 approved |
| Supersedes | Retail Banking & AML Transaction Monitoring PRD v2.0 (10 September 2026) |
| Date | 2 December 2026 |
| Audience | Project team, mentor, industry and academic reviewers |
| Classification | Educational prototype. Synthetic data only |

> **Important.** ClearTrail is an educational prototype for a fictional institution, "Demo Bank". It is not a Commonwealth Bank of Australia system. Every threshold, score and rule in this document is a project assumption. None is a bank policy, a regulatory reporting threshold or legal advice, and nothing here claims regulatory compliance.

# 2. Revision History

| Version | Date | Change |
|---|---|---|
| 2.0 | 10 September 2026 | Project baseline |
| 3.0 | 2 December 2026 | Direction D4 adopted. Ledger with counterparties, versioned rules, severity floors, case workflow, four-eyes approvals, flow graph, backtesting, PostgreSQL, TypeScript, testable requirements |

## 2.1 What changed from v2.0

| Area | v2.0 | v3.0 | Reason |
|---|---|---|---|
| Alerting | Score 61 or more only | Score 61 or more, or a rule with an "always alert" floor | High-value, structuring and frequency scenarios could not alert on their own as v2.0 intended |
| Structuring points | 30 | 50 | Same |
| Location risk | 0–20 points | Removed | No trustworthy data source |
| Transactions | One account | Source, target and balancing ledger entries | Money flows must be traceable |
| Rules | One threshold field | Typed parameters in immutable versions | Reproducible alerts |
| Review | Single review call | Alert and case state machines with approval | Accountability |
| Roles | Customer, Employee, Admin | Customer, Teller, Investigator, Supervisor, Admin | Segregation of duties |
| Database | MongoDB | PostgreSQL | Ledger integrity |
| Hashing | bcrypt | Argon2id | Long passphrase support |
| Language | JavaScript | TypeScript | Shared types and earlier error detection |

# 3. Executive Summary

ClearTrail is a web-based retail banking prototype with an Anti-Money Laundering (AML) monitoring and investigation capability. Customers manage accounts and move simulated money. A background engine evaluates every posted transaction against versioned rules. Each alert is an evidence package showing the rule version used, the values observed, the thresholds applied and the contributing transactions. Investigators explore related money movement, build cases and propose decisions that a second person approves. Rule owners backtest changes before activating them. Privileged actions are written to a tamper-evident audit chain.

The product is delivered in layers so that it remains coherent if capacity is short: a correct working MVP (layer 1), a complete investigation platform (layer 2), then backtesting and network analysis (layer 3). One advisory machine-learning model is an optional fourth layer. The planning estimate for layers 1 to 3 is about 62 person-weeks, or 75 with 20% contingency. Team size and submission date are not yet known.

ClearTrail demonstrates engineering behaviour on synthetic data. It makes no claim of real-world money laundering detection accuracy.

# 4. Product Overview

| Item | Definition |
|---|---|
| Product name | ClearTrail (working name; trademark and domain availability not checked). Alternatives considered: TraceLedger, EvidenceFlow |
| Category | Educational retail banking and AML investigation platform |
| Business context | A fictional retail bank, Demo Bank, operating in rupees with simulated customers, cash counter and external banks |
| Value proposition | Investigators see why activity was flagged, what supports it and where the money went. Rule owners see the effect of a change before it applies |
| Positioning | A defensible prototype of monitoring and investigation, as opposed to a transaction table with a risk label |

# 5. Background and Business Context

The v2.0 baseline established the identity this version keeps: authenticated banking, rule-based monitoring, explainable scoring, human review and audit. Assessment of that baseline found that its demonstration scenarios did not alert on their own, transactions had no counterparty, alerts could not be reproduced, risk fields could reach customers and the investigation workflow was a single review action.

Public industry material informs the direction without defining obligations for this project. The Wolfsberg Group's August 2025 announcement on monitoring innovation names transition and validation, balancing model risk with financial crime risk, and explainability as pillars [S3]. ClearTrail reflects these as backtesting before activation, advisory-only machine learning and stored explanations.

# 6. Problem Statement

| Question | Answer |
|---|---|
| Problem | Monitoring produces flags that are hard to explain, reproduce, connect and act on responsibly |
| Why it matters | Decisions that affect customers need evidence and accountability. Opaque or noisy alerts waste investigator time |
| Who experiences it | Investigators, supervisors, rule owners and, indirectly, customers |
| Current limitations | A score without evidence; no view of related accounts; rule edits with unknown effect; one person able to decide and act |
| Proposed solution | Correct ledger, versioned rules, evidence-backed alerts, case workflow, flow graph, backtesting, approvals and verifiable audit |
| Expected outcome | A demonstrable and testable chain from a banking transaction to an accountable human decision |

# 7. Product Vision and Mission

**Vision.** Every alert can be explained, reproduced, investigated and accounted for.

**Mission.** Demonstrate, with honest limits, the complete path from banking activity to an auditable human decision.

# 8. Product Objectives

All targets are educational prototype targets.

| ID | Objective | Measure | Target |
|---|---|---|---|
| OBJ-1 | Every posted transaction is evaluated | Posted transactions with a completed evaluation per affected customer, after the queue drains | 100% |
| OBJ-2 | Alerts are explainable | Alerts with rule version, observed value, threshold, points and contributing transactions | 100% |
| OBJ-3 | Alerts are reproducible | Replayed evaluations matching the stored result | 100% |
| OBJ-4 | Evaluation is timely | 95th percentile from posting to evaluation at 5 transactions per second | ≤ 5 s |
| OBJ-5 | Access is enforced | Failures in the role and ownership test matrix | 0 |
| OBJ-6 | Money stays consistent | Ledger imbalance after the concurrency test | ₹0.00 |
| OBJ-7 | Changes are accountable | Privileged actions present in a verifiable audit chain | 100% |
| OBJ-8 | Detection is measured | Injected synthetic scenarios, in implemented typologies, that alert | ≥ 95% |
| OBJ-9 | Noise is reported | Share of normal synthetic customers receiving an alert | Measured and published; provisional ceiling 5% |

OBJ-8 mainly verifies correct implementation, because the team designs both the generator and the rules. Evasive variants are reported separately, including those missed.

# 9. Product Scope

| Area | In scope |
|---|---|
| Banking | Registration, simulated KYC declaration, savings and current accounts, beneficiaries, teller cash deposits and withdrawals, internal transfers, simulated external payments, history, CSV statements, account restrictions |
| Monitoring | Nine rules, customer risk rating, stored evaluations, alert deduplication and prioritisation |
| Investigation | Queue, assignment, disposition, cases, notes, evidence snapshots, approvals, simulation report |
| Intelligence | Replay, backtesting, rule coverage, bounded flow graph |
| Governance | Five roles, four-eyes approvals, hash-chained audit, dashboards |
| Tooling | Seeded synthetic generator and detection scorecard |
| Optional | Isolation Forest advisory score, staff TOTP, in-app notifications, shadow rules, PDF export, fraud sequence signals, transaction reversal |

# 10. Out of Scope

| Excluded | Reason |
|---|---|
| Real Commonwealth Bank or other bank systems and data | Not available and not appropriate |
| Real payment rails, cards, UPI or SWIFT | Simulation only |
| Sanctions and PEP screening, regulatory report filing | Requires verified lists, law and operational approval |
| Automatic blocking or holding caused by an AML score | Decision DEC-06 |
| Real-time fraud prevention platform | Second product |
| Supervised fraud models, graph neural networks, deep learning | No valid labels; disproportionate |
| Graph database, microservices, streaming platform | Not justified at this scale |
| Mobile apps, multi-currency, multi-bank, cryptocurrency | Outside objectives |
| Compliance certification or legal advice | Never claimed |

# 11. Stakeholders

| Stakeholder | Interest | Involvement |
|---|---|---|
| Project team | Build and defend the product | All phases |
| Mentor | Scope, quality and feasibility | Approves milestones |
| Industry and academic reviewers | Credibility and engineering depth | Evaluate demonstration and documents |
| Simulated customers | Safe banking and privacy | Represented by personas and tests |
| Simulated bank staff | Efficient, accountable work | Represented by personas and user acceptance testing |

# 12. User Personas

| Persona | Goal | Pain addressed | Prototype role |
|---|---|---|---|
| Asha, customer | Bank safely and see history | Unclear failures | CUSTOMER |
| Ravi, teller | Record simulated cash deposits and withdrawals | Cash needs a channel | TELLER |
| Meera, investigator | Decide quickly with evidence | Scores without context | INVESTIGATOR |
| Joseph, supervisor | Approve closures, restrictions and rules | No independent check | SUPERVISOR |
| Farah, rule administrator | Tune rules safely and manage staff users | Blind rule edits | ADMIN |

Roles are separated so that no person can both propose and approve the same sensitive action. A user holds exactly one role.

# 13. User Stories

| ID | Story | Requirements |
|---|---|---|
| US-C1 | As a customer, I want to register and sign in securely so that only I use my profile | FR-AUTH-001, FR-AUTH-002 |
| US-C2 | As a customer, I want to see only my accounts and transactions so that my data stays private | FR-BANK-002, FR-TXN-005 |
| US-C3 | As a customer, I want to transfer money to a saved beneficiary and never pay twice by mistake | FR-BANK-004, FR-TXN-001, FR-TXN-003 |
| US-C4 | As a customer, I want a statement for a date range | FR-TXN-006 |
| US-T1 | As a teller, I want to post cash transactions with a reference so that cash activity is traceable | FR-TXN-002 |
| US-T2 | As a teller, I want to find a customer without seeing risk information | FR-BANK-005 |
| US-I1 | As an investigator, I want a prioritised queue so that urgent alerts come first | FR-CASE-001, FR-CASE-002 |
| US-I2 | As an investigator, I want each rule's observed value and threshold so that I can justify my decision | FR-RISK-002 |
| US-I3 | As an investigator, I want to follow funds to related accounts | FR-NET-001 |
| US-I4 | As an investigator, I want to group alerts into a case with notes and evidence | FR-CASE-004, FR-CASE-005 |
| US-I5 | As an investigator, I want to request an account restriction with a reason | FR-CASE-007 |
| US-S1 | As a supervisor, I want to approve or return proposals so that no one acts alone | FR-CASE-006 |
| US-S2 | As a supervisor, I want to verify the audit chain so that tampering is detectable | FR-AUDIT-003 |
| US-S3 | As a supervisor, I want operational metrics so that I can manage workload | FR-ANALYTICS-001 |
| US-A1 | As a rule administrator, I want to change rule values without code | FR-ADMIN-002 |
| US-A2 | As a rule administrator, I want to backtest a draft so that I know its effect | FR-LAB-001 |
| US-A3 | As an administrator, I want to manage staff users | FR-ADMIN-001 |
| US-A4 | As an administrator, I want to see failed evaluations and retry them | FR-ADMIN-003 |
| US-D1 | As a developer, I want reproducible synthetic scenarios and a scorecard | FR-SIM-001, FR-SIM-002 |

# 14. Product Differentiators

| Differentiator | What a reviewer can observe |
|---|---|
| Evidence snapshots and replay | Rerun a stored evaluation and obtain the identical result |
| Backtesting before approval | Alerts added and removed by a draft rule |
| Fund-flow graph | A circular movement highlighted with amounts and times |
| Four-eyes and tamper-evident audit | Self-approval refused; an edited audit row detected |
| Measured detection scorecard | Recall, noise and missed evasive variants on labelled synthetic data |

# 15. Functional Requirements

Priority: **P0** essential MVP (layer 1), **P1** capstone depth and differentiators (layers 2 and 3), **P2** optional. API paths are relative to `/api/v1`. Test identifiers are defined in the Testing Strategy.

## 15.1 Authentication and access

### FR-AUTH-001 Customer registration

| Attribute | Specification |
|---|---|
| Priority and actor | P0; Public visitor |
| Description | Create a customer user, profile and first savings account. |
| Preconditions | None. |
| Trigger | Visitor submits the registration form. |
| Expected behaviour | Creates user with role CUSTOMER, profile with KYC status DECLARED, a savings account with zero balance and an initial risk rating. |
| Business rules | BR-01, BR-02. The response is the same neutral message whether or not the email already exists. |
| Input validation | Email format; password per BR-03; name 2–100 characters; synthetic phone 10 digits; occupation code from the fictional list; declared monthly turnover 0 or more. |
| Failure behaviour | 400 with field errors; 429 when throttled. No partial records. |
| Acceptance criteria | Given a new email, when valid details are submitted, then user, profile and account are created together.<br>Given an existing email, when registration is submitted, then the response is indistinguishable and no record changes.<br>Given a request containing a role field, when processed, then the role is ignored and CUSTOMER is assigned. |
| Dependencies | None. |
| API | POST /auth/register |
| Tests | TC-AUTH-01, TC-SEC-02 |

### FR-AUTH-002 Sign in and throttling

| Attribute | Specification |
|---|---|
| Priority and actor | P0; All users |
| Description | Authenticate and issue tokens. |
| Preconditions | Active user. |
| Trigger | Credentials submitted. |
| Expected behaviour | Issues a 15-minute access token and a rotating refresh token cookie; records the login event. |
| Business rules | BR-04. Errors never reveal whether the email exists. |
| Input validation | Email and password required; password length capped before hashing. |
| Failure behaviour | 401 generic message; 429 after the failure limit. |
| Acceptance criteria | Given valid credentials, when submitted, then a session is created.<br>Given 5 failures within 15 minutes, when another attempt is made, then it is refused with 429 even if the password is correct. |
| Dependencies | FR-AUTH-001, FR-ADMIN-001. |
| API | POST /auth/login |
| Tests | TC-AUTH-02, TC-AUTH-03 |

### FR-AUTH-003 Session refresh and logout

| Attribute | Specification |
|---|---|
| Priority and actor | P0; All users |
| Description | Rotate refresh tokens and revoke sessions. |
| Preconditions | Valid refresh cookie. |
| Trigger | Access token expiry, page reload or logout. |
| Expected behaviour | Refresh returns new tokens and invalidates the old refresh token. Logout revokes the session. The absolute session life is 8 hours. |
| Business rules | BR-05. Reuse of a rotated token revokes the whole session family. |
| Input validation | Token hash must match an unexpired, unrevoked session. |
| Failure behaviour | 401 and the client returns to sign in. |
| Acceptance criteria | Given a rotated refresh token, when it is presented again, then every session in its family is revoked.<br>Given logout, when refresh is attempted, then 401 is returned. |
| Dependencies | FR-AUTH-002. |
| API | POST /auth/refresh, POST /auth/logout, GET /me |
| Tests | TC-AUTH-04, TC-SEC-06 |

### FR-AUTH-004 Permission and ownership enforcement

| Attribute | Specification |
|---|---|
| Priority and actor | P0; System |
| Description | Enforce role permissions and object ownership on every route. |
| Preconditions | Route has a declared permission. |
| Trigger | Any authenticated request. |
| Expected behaviour | Default deny. Checks permission, then ownership, then serialises with a role-specific schema. |
| Business rules | BR-06, BR-07. |
| Input validation | Identifiers must be well formed. |
| Failure behaviour | 401 unauthenticated; 403 wrong role; 404 for objects the caller does not own. |
| Acceptance criteria | Given customer A, when requesting customer B's account, then 404 is returned and nothing is disclosed.<br>Given any role and route pair outside the permission matrix, then access is refused.<br>Given a customer or teller response, then it contains no risk, alert or case field. |
| Dependencies | FR-AUTH-002. |
| API | All protected routes |
| Tests | TC-SEC-01, TC-SEC-02, TC-SEC-03 |

## 15.2 Customers and accounts

### FR-BANK-001 Open additional account

| Attribute | Specification |
|---|---|
| Priority and actor | P0; Customer, Teller |
| Description | Open a savings or current account. |
| Preconditions | Customer profile exists. |
| Trigger | Open account action. |
| Expected behaviour | Creates an account with a unique number and zero balance. |
| Business rules | BR-08. |
| Input validation | Type is SAVINGS or CURRENT; teller must supply the customer. |
| Failure behaviour | 422 when the account limit is reached. |
| Acceptance criteria | Given fewer than 5 accounts, when a valid type is requested, then a new account appears.<br>Given 5 accounts, then the request is rejected with 422. |
| Dependencies | FR-AUTH-004. |
| API | POST /accounts |
| Tests | TC-BANK-01 |

### FR-BANK-002 View accounts and balances

| Attribute | Specification |
|---|---|
| Priority and actor | P0; Customer, Investigator, Supervisor |
| Description | Show permitted accounts, balances and restriction state. |
| Preconditions | Authenticated. |
| Trigger | Overview or account page. |
| Expected behaviour | Customers see their own accounts. Staff see detail for investigation. |
| Business rules | BR-07. A restriction is described neutrally to the customer. |
| Input validation | Account identifier. |
| Failure behaviour | 404. |
| Acceptance criteria | Given a restricted account, when its owner views it, then the text states it is restricted and to contact the bank, with no reason. |
| Dependencies | FR-AUTH-004. |
| API | GET /accounts, GET /accounts/:id |
| Tests | TC-BANK-02, TC-SEC-03 |

### FR-BANK-003 Customer profile

| Attribute | Specification |
|---|---|
| Priority and actor | P0; Customer, Teller, Investigator, Supervisor |
| Description | Show profile data according to role. |
| Preconditions | Profile exists. |
| Trigger | Profile or customer page. |
| Expected behaviour | Returns profile and accounts. Risk rating and history only for investigator and supervisor. |
| Business rules | BR-07. |
| Input validation | Identifier. |
| Failure behaviour | 404. |
| Acceptance criteria | Given a teller, when viewing a customer, then no risk data is returned.<br>Given an investigator, then rating, factors and history are shown. |
| Dependencies | FR-AUTH-004, FR-RISK-003. |
| API | GET /customers/:id, GET /customers/:id/risk |
| Tests | TC-BANK-03, TC-SEC-03 |

### FR-BANK-004 Beneficiaries

| Attribute | Specification |
|---|---|
| Priority and actor | P0; Customer |
| Description | Add, list and remove payees. |
| Preconditions | Authenticated customer. |
| Trigger | Beneficiary page. |
| Expected behaviour | Stores payee name, account number and fictional bank code. Removal does not alter past transactions. |
| Business rules | BR-09. |
| Input validation | Internal bank code requires an existing account; name 2–100 characters; number 8–18 digits. |
| Failure behaviour | 409 duplicate; 422 unknown internal account or own source account. |
| Acceptance criteria | Given a valid payee, when saved, then it can be selected for transfer.<br>Given a duplicate, then 409 is returned. |
| Dependencies | FR-AUTH-004. |
| API | GET /beneficiaries, POST /beneficiaries, DELETE /beneficiaries/:id |
| Tests | TC-BANK-04 |

### FR-BANK-005 Staff customer search

| Attribute | Specification |
|---|---|
| Priority and actor | P0; Teller, Investigator, Supervisor |
| Description | Find customers by name, account number or rating. |
| Preconditions | Staff role. |
| Trigger | Search. |
| Expected behaviour | Paged results with masked account numbers. Rating filter and column hidden from tellers. |
| Business rules | BR-07. Searches by investigators are audited. |
| Input validation | Query 2–100 characters; page size up to 100. |
| Failure behaviour | 400; 403 for customers. |
| Acceptance criteria | Given a teller, when searching, then results show no rating and a rating filter is refused. |
| Dependencies | FR-AUTH-004. |
| API | GET /customers |
| Tests | TC-BANK-05, TC-SEC-01 |

## 15.3 Transactions

### FR-TXN-001 Transfer and payment

| Attribute | Specification |
|---|---|
| Priority and actor | P0; Customer |
| Description | Move money to an own account, an internal beneficiary or a simulated external payee. |
| Preconditions | Owned source account; sufficient balance; no outgoing restriction. |
| Trigger | Confirmed transfer. |
| Expected behaviour | Atomically posts the transaction, two balancing ledger entries, balances, evaluation tasks, audit event and idempotency result. |
| Business rules | BR-10 to BR-14. |
| Input validation | Integer paise from 1 to the per-transaction maximum; source differs from target; purpose code from the allowed list (PAYROLL is not selectable). |
| Failure behaviour | 422 with reason code INSUFFICIENT_FUNDS, RESTRICTED or LIMIT; a restricted recipient yields the neutral code PAYMENT_NOT_COMPLETED. Nothing is posted. |
| Acceptance criteria | Given balance ₹5,000, when transferring ₹6,000, then 422 and balances unchanged.<br>Given a valid transfer, then source debit equals target credit and a receipt is returned without AML data.<br>Given a database failure mid-posting, then no partial record remains. |
| Dependencies | FR-BANK-004. |
| API | POST /transfers |
| Tests | TC-TXN-01, TC-TXN-02, TC-TXN-05 |

### FR-TXN-002 Teller cash deposit and withdrawal

| Attribute | Specification |
|---|---|
| Priority and actor | P0; Teller |
| Description | Simulate cash at a counter. |
| Preconditions | Teller role; account open. |
| Trigger | Cash form submitted. |
| Expected behaviour | Posts against the internal cash account with a unique reference. |
| Business rules | BR-10 to BR-14. |
| Input validation | Kind DEPOSIT or WITHDRAWAL; amount; reference 4–40 characters. |
| Failure behaviour | 422 insufficient funds or restriction; 409 duplicate key with different body. |
| Acceptance criteria | Given a debit-frozen account, when a deposit is posted, then it succeeds; when a withdrawal is posted, then it is rejected.<br>Given a fully frozen account, then both are rejected. |
| Dependencies | FR-AUTH-004. |
| API | POST /cash-transactions |
| Tests | TC-TXN-03 |

### FR-TXN-003 Idempotent submission

| Attribute | Specification |
|---|---|
| Priority and actor | P0; System |
| Description | Prevent duplicate posting. |
| Preconditions | Money-moving request. |
| Trigger | Request with an Idempotency-Key. |
| Expected behaviour | Same user, key and body returns the stored response. |
| Business rules | BR-12. |
| Input validation | Key is a UUID and is required. |
| Failure behaviour | 400 missing key; 409 same key with a different body. |
| Acceptance criteria | Given 20 concurrent identical requests, then exactly one transaction exists and all successful responses carry its identifier. |
| Dependencies | FR-TXN-001. |
| API | POST /transfers, POST /cash-transactions |
| Tests | TC-TXN-04 |

### FR-TXN-004 Concurrency safety

| Attribute | Specification |
|---|---|
| Priority and actor | P0; System |
| Description | Keep balances correct under parallel postings. |
| Preconditions | Concurrent requests. |
| Trigger | Posting. |
| Expected behaviour | Locks customers then accounts in identifier order; assigns a per-customer sequence. |
| Business rules | BR-11, BR-13. |
| Input validation | Balance is checked after the lock is held. |
| Failure behaviour | Retry on serialisation or deadlock errors up to 3 times, then 500 with nothing posted. |
| Acceptance criteria | Given 100 concurrent transfers that exceed the balance in total, then no customer balance is negative and the ledger reconciles to zero difference. |
| Dependencies | FR-TXN-001. |
| API | POST /transfers, POST /cash-transactions |
| Tests | TC-TXN-06 |

### FR-TXN-005 Transaction history and search

| Attribute | Specification |
|---|---|
| Priority and actor | P0; Customer, Teller, Investigator, Supervisor |
| Description | List and inspect transactions. |
| Preconditions | Permission for the account or transaction. |
| Trigger | History or search page. |
| Expected behaviour | Filters by date, type and amount; paged; newest first. Staff search spans accounts. |
| Business rules | BR-07. A teller may open only transactions they posted. |
| Input validation | From not after to; page size up to 100. |
| Failure behaviour | 400; 404. |
| Acceptance criteria | Given a date filter, then only transactions within the inclusive IST dates appear.<br>Given a customer viewing history, then no AML field is present. |
| Dependencies | FR-TXN-001. |
| API | GET /accounts/:id/transactions, GET /transactions, GET /transactions/:id |
| Tests | TC-TXN-07, TC-SEC-03 |

### FR-TXN-006 Statement download

| Attribute | Specification |
|---|---|
| Priority and actor | P0; Customer, Investigator, Supervisor |
| Description | Export a CSV statement. |
| Preconditions | Permission for the account. |
| Trigger | Download request. |
| Expected behaviour | Opening balance, entries with running balance, closing balance. |
| Business rules | BR-07. |
| Input validation | Range of at most 366 days; cells beginning with a formula character are neutralised. |
| Failure behaviour | 400 invalid range. |
| Acceptance criteria | Given a period, then opening balance plus entries equals closing balance.<br>Given a payee name beginning with "=", then the exported cell is inert text. |
| Dependencies | FR-TXN-005. |
| API | GET /accounts/:id/statement |
| Tests | TC-TXN-08, TC-SEC-05 |

## 15.4 Monitoring engine

### FR-AML-001 Evaluate every posted transaction

| Attribute | Specification |
|---|---|
| Priority and actor | P0; System |
| Description | Evaluate each posted transaction for every affected customer. |
| Preconditions | Task committed with the posting. |
| Trigger | Worker claims a pending task. |
| Expected behaviour | Loads active rule versions and history up to the task sequence, evaluates, saves results and any alert in one database transaction. |
| Business rules | BR-15, BR-16. |
| Input validation | Parameters conform to the rule type schema. |
| Failure behaviour | Rollback, backoff and retry; FAILED after 5 attempts and shown in system health. |
| Acceptance criteria | Given the worker is stopped while postings continue, when it restarts, then every transaction is evaluated exactly once per affected customer.<br>Given a rule raising an error, then no partial evaluation is saved. |
| Dependencies | FR-TXN-001. |
| API | GET /system/health |
| Tests | TC-AML-01, TC-AML-02 |

### FR-AML-002 Core rules: high value, frequency, structuring

| Attribute | Specification |
|---|---|
| Priority and actor | P0; System |
| Description | Implement R01, R02 and R03 as specified in the Detection Engine. |
| Preconditions | Active versions seeded. |
| Trigger | Evaluation. |
| Expected behaviour | Records matched flag, observed values, thresholds and contributing transactions for every enabled applicable rule. |
| Business rules | BR-16, BR-17. |
| Input validation | Boundary values exactly as in the rule catalogue. |
| Failure behaviour | As FR-AML-001. |
| Acceptance criteria | Given ₹10,00,000.00, then R01 does not match; given ₹10,00,000.01, then it matches.<br>Given 5 qualifying transactions in 10 minutes, then R02 does not match; the 6th matches.<br>Given a third in-band amount within 7 days, then R03 matches. |
| Dependencies | FR-AML-001. |
| API | None (engine) |
| Tests | TC-AML-03, TC-AML-04, TC-AML-05 |

### FR-AML-003 Behavioural rules

| Attribute | Specification |
|---|---|
| Priority and actor | P1; System |
| Description | Implement R04 pass-through, R05 dormant reactivation, R06 baseline deviation and R07 profile mismatch. |
| Preconditions | Sufficient history where the rule requires it. |
| Trigger | Evaluation. |
| Expected behaviour | As FR-AML-002. R06 reports "insufficient history" and does not match below its minimum. |
| Business rules | BR-16, BR-18. |
| Input validation | Parameter schemas. |
| Failure behaviour | As FR-AML-001. |
| Acceptance criteria | Given fewer than 20 active days, then R06 does not match and says why.<br>Given a PAYROLL credit, then R04 ignores it.<br>Given 179 idle days, then R05 does not match; given 180, it can. |
| Dependencies | FR-AML-002. |
| API | None (engine) |
| Tests | TC-AML-06, TC-AML-07 |

### FR-AML-004 Network rules

| Attribute | Specification |
|---|---|
| Priority and actor | P1; System |
| Description | Implement R08 fan-in or fan-out and R09 circular flow. |
| Preconditions | Counterparty data. |
| Trigger | Evaluation. |
| Expected behaviour | Bounded searches; the cycle path is stored as contributing transactions in order. |
| Business rules | BR-19. |
| Input validation | Cycle length 3–5; window 7 days. |
| Failure behaviour | If the search bound is exceeded the result is marked truncated and the task still completes. |
| Acceptance criteria | Given A to B ₹5,00,000, B to C ₹4,50,000, C to A ₹4,20,000 in order within 7 days, then R09 matches for C.<br>Given the same amounts out of time order, then it does not match. |
| Dependencies | FR-AML-002. |
| API | None (engine) |
| Tests | TC-AML-08, TC-AML-09 |

### FR-AML-005 Alert creation and deduplication

| Attribute | Specification |
|---|---|
| Priority and actor | P0; System |
| Description | Create or extend alerts. |
| Preconditions | Evaluation requires an alert. |
| Trigger | Evaluation saved. |
| Expected behaviour | Attaches to the customer's non-closed alert active within 7 days, otherwise creates one. Alert holds the highest score and level and the union of rules. |
| Business rules | BR-20, BR-21. |
| Input validation | One evaluation links to at most one alert. |
| Failure behaviour | Rolls back with the evaluation. |
| Acceptance criteria | Given ten alerting transactions in an hour, then one alert holds ten evaluations.<br>Given an alert awaiting approval, when new evidence attaches, then the request is cancelled and the alert returns to IN_REVIEW.<br>Given a closed alert, then new activity creates a new alert linked to it. |
| Dependencies | FR-AML-001, FR-RISK-001. |
| API | GET /alerts |
| Tests | TC-AML-10, TC-AML-11 |

### FR-AML-006 Disabled rules

| Attribute | Specification |
|---|---|
| Priority and actor | P1; System |
| Description | A disabled rule version does not evaluate new transactions. |
| Preconditions | Approved version with enabled false. |
| Trigger | Evaluation after activation. |
| Expected behaviour | The rule is omitted; the stored rule set shows it was disabled. Past evaluations are unchanged. |
| Business rules | BR-22. |
| Input validation | None. |
| Failure behaviour | None. |
| Acceptance criteria | Given R02 disabled by approval, when a burst is posted, then no R02 result exists and earlier R02 alerts remain. |
| Dependencies | FR-ADMIN-002. |
| API | None (engine) |
| Tests | TC-AML-12 |

## 15.5 Risk scoring and explanation

### FR-RISK-001 Score and level

| Attribute | Specification |
|---|---|
| Priority and actor | P0; System |
| Description | Calculate score, level and alert requirement. |
| Preconditions | Rule results. |
| Trigger | Evaluation. |
| Expected behaviour | Applies the policy in the Risk Scoring Framework and stores raw points, capped score, context points and floor. |
| Business rules | BR-23, BR-24. |
| Input validation | Integers; score 0–100. |
| Failure behaviour | As FR-AML-001. |
| Acceptance criteria | Given raw points of 130, then score is 100 and raw points 130 is retained.<br>Given no matched rule, then score is 0 regardless of customer rating.<br>Every row of the scoring scenario table passes. |
| Dependencies | FR-AML-002. |
| API | None (engine) |
| Tests | TC-RISK-01 |

### FR-RISK-002 Alert explanation

| Attribute | Specification |
|---|---|
| Priority and actor | P0; Investigator, Supervisor |
| Description | Show why an alert exists. |
| Preconditions | Alert exists. |
| Trigger | Alert detail opened. |
| Expected behaviour | Shows per-rule version, observed value, threshold, points, floor effect, contributing transactions, customer rating at evaluation and the rule's checklist. Access is audited. |
| Business rules | BR-25. |
| Input validation | Identifier. |
| Failure behaviour | 404. |
| Acceptance criteria | Given any alert, then every displayed point is traceable to a stored rule result or context value and their sum equals raw points. |
| Dependencies | FR-AML-005. |
| API | GET /alerts/:id |
| Tests | TC-RISK-02 |

### FR-RISK-003 Customer risk rating and override

| Attribute | Specification |
|---|---|
| Priority and actor | P0; System, Investigator, Supervisor |
| Description | Maintain a transparent customer rating. Computed rating is P0; override and history screen are P1. |
| Preconditions | Profile exists. |
| Trigger | Registration, profile change, case closure, daily recalculation or approved override. |
| Expected behaviour | Stores rating, factors and source as history. |
| Business rules | BR-26. |
| Input validation | Override rating and reason of 10–1000 characters. |
| Failure behaviour | 409 when an override request is already pending. |
| Acceptance criteria | Given factor total 4, then rating is HIGH.<br>Given an override proposed by an investigator, then it applies only after a supervisor approves. |
| Dependencies | FR-CASE-006. |
| API | POST /customers/:id/risk-override |
| Tests | TC-RISK-03 |

### FR-RISK-004 Evaluation replay

| Attribute | Specification |
|---|---|
| Priority and actor | P1; Investigator, Supervisor |
| Description | Reproduce a stored evaluation. |
| Preconditions | Alert with evaluations. |
| Trigger | Replay action. |
| Expected behaviour | Reruns stored versions, context and sequence range without writing; reports match or differences. |
| Business rules | BR-27. |
| Input validation | Identifier. |
| Failure behaviour | A mismatch is reported and audited, never auto-corrected. |
| Acceptance criteria | Given rules changed after the alert, when replayed, then the original result is reproduced. |
| Dependencies | FR-RISK-002. |
| API | GET /alerts/:id/replay |
| Tests | TC-RISK-04 |

## 15.6 Investigation and case management

### FR-CASE-001 Alert queue

| Attribute | Specification |
|---|---|
| Priority and actor | P0; Investigator, Supervisor |
| Description | List and filter alerts. |
| Preconditions | Staff role. |
| Trigger | Queue opened. |
| Expected behaviour | Default order: level, then score, then oldest. Filters: status, level, rule, assignee, customer, dates. |
| Business rules | BR-28. |
| Input validation | Known filter values. |
| Failure behaviour | 400. |
| Acceptance criteria | Given mixed alerts, then CRITICAL precede HIGH and older precede newer at equal level and score. |
| Dependencies | FR-AML-005. |
| API | GET /alerts |
| Tests | TC-CASE-01 |

### FR-CASE-002 Assignment

| Attribute | Specification |
|---|---|
| Priority and actor | P0; Investigator, Supervisor |
| Description | Claim or assign an alert. |
| Preconditions | Alert is not closed. |
| Trigger | Claim or assign. |
| Expected behaviour | Sets assignee and moves NEW to IN_REVIEW. |
| Business rules | BR-29. |
| Input validation | Version required; assignee must be an active investigator. |
| Failure behaviour | 409 stale version or already claimed; 403 investigator assigning another person. |
| Acceptance criteria | Given two investigators claiming together, then one succeeds and one receives 409. |
| Dependencies | FR-CASE-001. |
| API | POST /alerts/:id/assign |
| Tests | TC-CASE-02 |

### FR-CASE-003 Alert disposition

| Attribute | Specification |
|---|---|
| Priority and actor | P0; Assigned investigator |
| Description | Close an alert with a reason. |
| Preconditions | Alert IN_REVIEW and assigned to caller. |
| Trigger | Disposition submitted. |
| Expected behaviour | LOW or MEDIUM closes immediately. HIGH or CRITICAL creates an approval request. |
| Business rules | BR-30. |
| Input validation | FALSE_POSITIVE or INCONCLUSIVE; rationale 20–2000 characters; version. |
| Failure behaviour | 403 not assignee; 409 stale. |
| Acceptance criteria | Given a HIGH alert, when closure is proposed, then status is PENDING_APPROVAL.<br>Given an empty rationale, then 400. |
| Dependencies | FR-CASE-002, FR-CASE-006. |
| API | POST /alerts/:id/disposition |
| Tests | TC-CASE-03 |

### FR-CASE-004 Case creation and grouping

| Attribute | Specification |
|---|---|
| Priority and actor | P1; Investigator, Supervisor |
| Description | Group a customer's alerts into a case. |
| Preconditions | Alerts are IN_REVIEW and belong to one customer. |
| Trigger | Escalate. |
| Expected behaviour | Creates a numbered case, sets alerts ESCALATED and records the timeline. |
| Business rules | BR-31. |
| Input validation | At least one alert; summary 20–2000 characters. |
| Failure behaviour | 409 alert already in a case; 422 mixed customers. |
| Acceptance criteria | Given two alerts of one customer, when escalated, then both link to one case. |
| Dependencies | FR-CASE-002. |
| API | GET /cases, POST /cases, GET /cases/:id, POST /cases/:id/alerts |
| Tests | TC-CASE-04 |

### FR-CASE-005 Notes, evidence and timeline

| Attribute | Specification |
|---|---|
| Priority and actor | P1; Investigator, Supervisor |
| Description | Record the investigation. |
| Preconditions | Case not closed. |
| Trigger | Note or pin. |
| Expected behaviour | Append-only notes; evidence stores a snapshot and its SHA-256; timeline orders all events. |
| Business rules | BR-32. |
| Input validation | Note 1–4000 characters; source type transaction, evaluation or network view. |
| Failure behaviour | 422 closed case; 403 non-owner pinning. |
| Acceptance criteria | Given pinned evidence, when the source view changes later, then the snapshot and hash are unchanged. |
| Dependencies | FR-CASE-004. |
| API | POST /cases/:id/notes, POST /cases/:id/evidence |
| Tests | TC-CASE-05 |

### FR-CASE-006 Approvals and case closure

| Attribute | Specification |
|---|---|
| Priority and actor | P0; Investigator, Supervisor |
| Description | Four-eyes decisions for alert closure, case closure, restrictions, rule versions and rating overrides. Alert closure and restriction approvals are P0. |
| Preconditions | Pending request. |
| Trigger | Request or decision. |
| Expected behaviour | Approval applies the change atomically; return restores the prior state with a reason. |
| Business rules | BR-33, BR-34. |
| Input validation | Decision APPROVE or RETURN; reason required on return; version. |
| Failure behaviour | 403 self-decision; 409 already decided or target changed. |
| Acceptance criteria | Given a requester who is also a supervisor, when they decide their own request, then 403.<br>Given an approved case closure, then the case and its alerts are CLOSED with mapped dispositions. |
| Dependencies | FR-AUTH-004. |
| API | GET /approvals, POST /approvals/:id/decision, POST /cases/:id/closure |
| Tests | TC-CASE-06, TC-CASE-07 |

### FR-CASE-007 Account restriction

| Attribute | Specification |
|---|---|
| Priority and actor | P0; Investigator, Supervisor |
| Description | Request debit freeze, full freeze or removal. |
| Preconditions | Open customer account. |
| Trigger | Restriction request. |
| Expected behaviour | On approval changes the account state and audits it. Takes effect for postings that lock the account afterwards. |
| Business rules | BR-35. |
| Input validation | Target NONE, DEBIT or FULL; reason 20–1000 characters. |
| Failure behaviour | 409 pending request or no change. |
| Acceptance criteria | Given an approved debit freeze, then outgoing transfers are rejected and incoming credits succeed.<br>Given only a request, then the account behaves as before. |
| Dependencies | FR-CASE-006. |
| API | POST /accounts/:id/restriction-requests |
| Tests | TC-CASE-08 |

### FR-CASE-008 Case report

| Attribute | Specification |
|---|---|
| Priority and actor | P1; Investigator, Supervisor |
| Description | Produce an investigation summary. |
| Preconditions | Case exists. |
| Trigger | Report request. |
| Expected behaviour | Assembles facts, timeline, evidence hashes and decisions from stored data using a template. |
| Business rules | BR-36. |
| Input validation | Identifier. |
| Failure behaviour | 404. |
| Acceptance criteria | Given a report, then every page states it is a simulation and not a regulatory filing. |
| Dependencies | FR-CASE-005. |
| API | GET /cases/:id/report |
| Tests | TC-CASE-09 |

## 15.7 Network analysis and rule lab

### FR-NET-001 Fund-flow graph

| Attribute | Specification |
|---|---|
| Priority and actor | P1; Investigator, Supervisor |
| Description | Explore money movement around an account. |
| Preconditions | Account has transfers. |
| Trigger | Open network view. |
| Expected behaviour | Nodes are accounts; edges aggregate count, total and first and last time. Shared beneficiary and phone links are drawn distinctly. Cycle paths from R09 are highlighted. |
| Business rules | BR-19, BR-37. |
| Input validation | Depth 1–3; range up to 90 days; at most 150 nodes. |
| Failure behaviour | Returns a truncated flag and asks the user to narrow filters. |
| Acceptance criteria | Given the demonstration ring, then the three accounts and directed edges appear with amounts matching the ledger.<br>Given more than 150 nodes, then truncation is stated. |
| Dependencies | FR-TXN-005. |
| API | GET /network/accounts/:id |
| Tests | TC-NET-01 |

### FR-LAB-001 Rule backtesting

| Attribute | Specification |
|---|---|
| Priority and actor | P1; Admin, Supervisor |
| Description | Compare draft rules with active rules over history. |
| Preconditions | Draft or pending versions. |
| Trigger | Run backtest. |
| Expected behaviour | Runs in the worker; reports alerts added, removed and unchanged, and per-rule match counts. |
| Business rules | BR-38. |
| Input validation | At most 90 days and 100,000 transactions. |
| Failure behaviour | 422 over limit; run marked FAILED with a message. |
| Acceptance criteria | Given a backtest, then no alert, evaluation or customer record is created or changed.<br>Given a draft identical to active, then no differences are reported. |
| Dependencies | FR-ADMIN-002. |
| API | GET /backtests, POST /backtests, GET /backtests/:id |
| Tests | TC-LAB-01 |

### FR-LAB-002 Rule coverage view

| Attribute | Specification |
|---|---|
| Priority and actor | P1; Admin, Supervisor |
| Description | Show which synthetic typologies each rule covers and where gaps remain. |
| Preconditions | Scorecard run exists. |
| Trigger | Coverage page. |
| Expected behaviour | Matrix of typology by rule with detected and missed counts, labelled synthetic. |
| Business rules | BR-39. |
| Input validation | None. |
| Failure behaviour | Empty state when no scorecard exists. |
| Acceptance criteria | Given a typology no rule detects, then it is shown as a gap. |
| Dependencies | FR-SIM-002. |
| API | GET /analytics/coverage |
| Tests | TC-LAB-02 |

## 15.8 Analytics, administration, audit and tooling

### FR-ANALYTICS-001 Operations overview

| Attribute | Specification |
|---|---|
| Priority and actor | P1; Investigator, Supervisor |
| Description | Show KPIs and trends as defined in Dashboard Requirements. |
| Preconditions | Staff role. |
| Trigger | Dashboard opened or period changed. |
| Expected behaviour | Values computed from persisted data; each tile links to the underlying list. |
| Business rules | BR-40. |
| Input validation | Period up to 366 days; scope all or mine. |
| Failure behaviour | Per-tile error state; no stale values presented as current. |
| Acceptance criteria | Given the fixture dataset, then every KPI equals its hand-calculated value.<br>Given no data, then a "no data" state, not zero percent, is shown for ratios. |
| Dependencies | FR-CASE-003. |
| API | GET /analytics/overview |
| Tests | TC-ANL-01 |

### FR-ANALYTICS-002 Rule productivity

| Attribute | Specification |
|---|---|
| Priority and actor | P1; Supervisor, Admin |
| Description | Report alerts and outcomes per rule. |
| Preconditions | Dispositioned alerts. |
| Trigger | Rules analytics opened. |
| Expected behaviour | Alerts, dispositioned count, suspicious share and false-positive share per rule and version. |
| Business rules | BR-40. |
| Input validation | Period. |
| Failure behaviour | Ratios with zero denominators show "not available". |
| Acceptance criteria | Given an alert with two rules, then it counts once for each rule and the view says counts overlap. |
| Dependencies | FR-CASE-006. |
| API | GET /analytics/rules |
| Tests | TC-ANL-02 |

### FR-ADMIN-001 Staff user management

| Attribute | Specification |
|---|---|
| Priority and actor | P0; Admin |
| Description | Create, list and disable staff users. |
| Preconditions | Seeded first admin and supervisor. |
| Trigger | Admin action. |
| Expected behaviour | Creates a user with one staff role and a one-time initial password that must be changed. Disabling revokes sessions. |
| Business rules | BR-02, BR-41. |
| Input validation | Unique email; role TELLER, INVESTIGATOR, SUPERVISOR or ADMIN. |
| Failure behaviour | 409 duplicate; 409 disabling oneself or the last active supervisor or admin. |
| Acceptance criteria | Given a disabled user, then their refresh fails immediately and their access token is refused. |
| Dependencies | FR-AUTH-004. |
| API | GET /admin/users, POST /admin/users, PATCH /admin/users/:id, POST /auth/change-password |
| Tests | TC-ADM-01 |

### FR-ADMIN-002 Rule configuration with maker-checker

| Attribute | Specification |
|---|---|
| Priority and actor | P1; Admin, Supervisor |
| Description | Change or disable rules without code changes. |
| Preconditions | Rule type exists. |
| Trigger | New version saved and submitted. |
| Expected behaviour | Creates an immutable draft; submission requests approval; approval activates it and retires the previous version. |
| Business rules | BR-22, BR-33, BR-42. |
| Input validation | Parameters against type schema; points 0–100; floor and policy values; baseVersion. |
| Failure behaviour | 400 invalid; 409 based on an outdated version. |
| Acceptance criteria | Given an approved change, then subsequent evaluations use it without redeployment.<br>Given the author as approver, then 403. |
| Dependencies | FR-CASE-006. |
| API | GET /rules, GET /rules/:id/versions, POST /rules/:id/versions, POST /rule-versions/:id/submit |
| Tests | TC-ADM-02 |

### FR-ADMIN-003 System health and retry

| Attribute | Specification |
|---|---|
| Priority and actor | P1; Admin |
| Description | See evaluation backlog and recover failures. |
| Preconditions | Admin role. |
| Trigger | Health page or retry. |
| Expected behaviour | Shows queue depth, oldest pending age and failed tasks; retry resets a failed task. |
| Business rules | BR-15. |
| Input validation | Task must be FAILED. |
| Failure behaviour | 409 otherwise. |
| Acceptance criteria | Given a failed task whose cause is fixed, when retried, then one evaluation is produced. |
| Dependencies | FR-AML-001. |
| API | GET /system/health, POST /system/tasks/:id/retry |
| Tests | TC-AML-02 |

### FR-AUDIT-001 Audit recording

| Attribute | Specification |
|---|---|
| Priority and actor | P0; System |
| Description | Record security and business events. |
| Preconditions | Auditable action. |
| Trigger | Events listed in Logging, Monitoring and Auditability. |
| Expected behaviour | Writes actor, action, resource, time, request identifier and safe metadata in the same database transaction as the change. |
| Business rules | BR-43. |
| Input validation | No passwords, tokens or full account numbers. |
| Failure behaviour | If the audit write fails, the action fails. |
| Acceptance criteria | Given each privileged action in the test list, then exactly one matching event exists. |
| Dependencies | None. |
| API | None (internal) |
| Tests | TC-AUD-01, TC-SEC-07 |

### FR-AUDIT-002 Audit viewing

| Attribute | Specification |
|---|---|
| Priority and actor | P1; Supervisor |
| Description | Search audit events. |
| Preconditions | Supervisor role. |
| Trigger | Audit page. |
| Expected behaviour | Paged list filtered by actor, action, resource and date. |
| Business rules | BR-43. |
| Input validation | Filters. |
| Failure behaviour | 403 other roles. |
| Acceptance criteria | Given an investigator, then access is refused. |
| Dependencies | FR-AUDIT-001. |
| API | GET /audit-events |
| Tests | TC-AUD-02 |

### FR-AUDIT-003 Audit chain verification

| Attribute | Specification |
|---|---|
| Priority and actor | P1; Supervisor |
| Description | Detect modification or gaps. |
| Preconditions | Hash chain. |
| Trigger | Verify action. |
| Expected behaviour | Recomputes the chain, compares with the externally exported head hash when supplied and reports the first bad sequence. |
| Business rules | BR-44. |
| Input validation | None. |
| Failure behaviour | A failed verification is prominently shown and logged. |
| Acceptance criteria | Given a row altered directly in the database, then verification reports its sequence.<br>Given tail rows deleted and an earlier exported head, then verification fails. |
| Dependencies | FR-AUDIT-001. |
| API | POST /audit/verify |
| Tests | TC-AUD-03 |

### FR-SIM-001 Synthetic scenario generator

| Attribute | Specification |
|---|---|
| Priority and actor | P1; Developer |
| Description | Produce reproducible customers, history and labelled scenarios. |
| Preconditions | Empty or reset demonstration database. |
| Trigger | Command line run with a seed. |
| Expected behaviour | Loads data through a seed-only loader; labels are written to a separate file that the application never reads. |
| Business rules | BR-45. |
| Input validation | Seed, volumes and scenario mix. |
| Failure behaviour | Aborts without partial load. |
| Acceptance criteria | Given the same seed and version, then generated data and labels are identical. |
| Dependencies | FR-TXN-001. |
| API | None (command line) |
| Tests | TC-SIM-01 |

### FR-SIM-002 Detection scorecard

| Attribute | Specification |
|---|---|
| Priority and actor | P1; Developer |
| Description | Compare alerts with generator labels. |
| Preconditions | Generated data fully evaluated. |
| Trigger | Scorecard run. |
| Expected behaviour | Reports recall by typology and variant, share of normal customers alerted, precision and evaluation latency. |
| Business rules | BR-39, BR-45. |
| Input validation | Labels match the dataset version. |
| Failure behaviour | Refuses to run with a non-empty queue. |
| Acceptance criteria | Given a run, then missed evasive variants are listed, not omitted. |
| Dependencies | FR-SIM-001. |
| API | None (command line; results imported for coverage view) |
| Tests | TC-SIM-02 |

### FR-ML-001 Advisory anomaly score (optional)

| Attribute | Specification |
|---|---|
| Priority and actor | P2; Investigator |
| Description | Show an Isolation Forest percentile per customer-day. |
| Preconditions | Entry gate passed. |
| Trigger | Scheduled batch. |
| Expected behaviour | Writes percentile and contributing features; shown separately and usable as a queue sort. |
| Business rules | BR-46. |
| Input validation | Feature schema and model version match. |
| Failure behaviour | Batch failure leaves rules and banking unaffected and shows score as unavailable. |
| Acceptance criteria | Given the scorer is disabled, then rule scores and alerts are identical to when it is enabled. |
| Dependencies | FR-SIM-001. |
| API | GET /alerts/:id |
| Tests | TC-ML-01 |

# 16. Feature Prioritisation

| Priority | MoSCoW | Layer | Features |
|---|---|---|---|
| **P0 essential MVP** | Must | 1 | Registration and login; five roles; customers, accounts, beneficiaries; ledger; deposits and withdrawals (teller); transfers and simulated payments; history and CSV statement; rules R01–R03 and customer risk context; stored evaluations; deduplicated explainable alerts; assign, review and disposition; account restriction with approval; basic audit log |
| **P1 capstone depth** | Must | 2 | Versioned rules with maker-checker; cases, evidence, timeline, four-eyes closure; audit hash chain; rules R04–R07; dashboards; scenario generator and scorecard; security hardening |
| **P1 differentiators** | Should | 3 | Backtesting; replay view; flow graph; rules R08–R09; coverage matrix |
| **P2 optional** | Could | 4 | Isolation Forest advisory score; staff TOTP; in-app notifications; shadow rules; PDF export; fraud sequence signals |
| **P3 future** | Won't now | none | Sanctions and PEP screening, regulatory filing, real payment rails, real-time holds, supervised models, graph database |

Rule codes in this table and later: R01–R07 and R08–R09 are specified in the AML Detection Engine. Every P0 item is a Must; P1 contains both Musts (layer 2) and Shoulds (layer 3).

# 17. Business Rules

| ID | Rule |
|---|---|
| BR-01 | Public registration creates only customers |
| BR-02 | A user has one role; emails are unique ignoring case |
| BR-03 | Passwords: at least 15 characters for all users, at least 64 accepted, no composition or periodic-change rules |
| BR-04 | 5 failed logins for an account within 15 minutes block further attempts for 15 minutes; a per-IP limit also applies |
| BR-05 | Access token 15 minutes; refresh rotation; 8-hour absolute session |
| BR-06 | Access is denied unless a permission grants it |
| BR-07 | Customers see only their own objects; customers and tellers never receive risk, evaluation, alert or case data |
| BR-08 | At most 5 open accounts per customer |
| BR-09 | A beneficiary is unique per customer by bank code and account number |
| BR-10 | Money is stored as integer paise; one currency, INR; per transaction maximum ₹50,00,000 |
| BR-11 | Every posting has two equal and opposite ledger entries; customer balances never fall below zero |
| BR-12 | Money-moving requests require an idempotency key, retained for the life of the prototype data |
| BR-13 | Timestamps are server UTC; business days are calendar days in Asia/Kolkata |
| BR-14 | DEBIT restriction blocks outgoing movement; FULL blocks all movement |
| BR-15 | Posting never waits for or fails because of monitoring; tasks retry up to 5 times |
| BR-16 | Evaluation uses only history up to the triggering transaction's per-customer sequence |
| BR-17 | "Customer-initiated" means transfers, payments and cash transactions of that customer's accounts |
| BR-18 | PAYROLL purpose and channel can be set only by the system or seed loader |
| BR-19 | Cycle search: length 3–5, 7 days, time-ordered, each hop at least ₹50,000 and 80–100% of the previous hop |
| BR-20 | A new alerting evaluation joins the customer's non-closed alert active in the last 7 days |
| BR-21 | Closed alerts are never reopened |
| BR-22 | Rule versions are immutable; one active version per rule; disabling is a new approved version |
| BR-23 | Score = minimum of 100 and matched points plus context points; context applies only when a rule matched |
| BR-24 | Level is the higher of score band and floor; alert if score is 61 or more or an "always" rule matched |
| BR-25 | Explanations are produced only from stored results |
| BR-26 | Rating factors: fictional occupation category 0–2; account age under 90 days 1; declared monthly turnover above ₹10,00,000 1; simulated-suspicious case in 12 months 3. Totals 0–1 LOW, 2–3 MEDIUM, 4+ HIGH. No protected attributes |
| BR-27 | Replay never writes monitoring data |
| BR-28 | Queue priority is level, score, age |
| BR-29 | Concurrent edits are detected by version number |
| BR-30 | Closing a HIGH or CRITICAL alert needs supervisor approval |
| BR-31 | A case holds alerts of one customer; an alert belongs to at most one case |
| BR-32 | Notes, timeline and evidence are append-only |
| BR-33 | A requester can never decide their own request |
| BR-34 | A suspicious outcome is possible only through an approved case; case outcomes: SUSPICIOUS_SIMULATED, NOT_SUSPICIOUS, INCONCLUSIVE. Closed alerts map to CONFIRMED_SIMULATED, FALSE_POSITIVE or INCONCLUSIVE respectively |
| BR-35 | No restriction is applied or removed without approval; monitoring never restricts accounts |
| BR-36 | Reports are labelled simulations |
| BR-37 | Attribute links are context only and add no points |
| BR-38 | Backtests are read-only with respect to operational data |
| BR-39 | Synthetic results are always labelled as synthetic |
| BR-40 | Every metric uses the definition in Dashboard Requirements |
| BR-41 | At least one active admin and one active supervisor always exist; admins cannot read alerts or cases |
| BR-42 | A new rule type requires a code change and review; there is no free-form rule language |
| BR-43 | The application database role can insert and read audit records but not update or delete them |
| BR-44 | The latest audit hash is exported outside the database at least daily during demonstrations |
| BR-45 | Generator labels are never visible to rules or models at inference |
| BR-46 | The anomaly score never changes rule score, level, alert creation or account state |

# 18. End-to-End Workflows

| ID | Journey | Main path | Key failure paths |
|---|---|---|---|
| J-01 | Register and sign in | Register → profile and KYC declaration → account opened → sign in | Weak password, duplicate email (non-revealing response), throttled login |
| J-02 | Account overview | Balances → recent activity → statement | No accounts; restricted account notice |
| J-03 | Make a transfer | Choose account and beneficiary → review → confirm → receipt | Insufficient funds, restricted, duplicate submit returns original result |
| J-04 | View history | Filter by date and type → detail → export | Empty result |
| J-05 | Transaction raises alert | Posting → background evaluation → alert or attach to open alert | Evaluation retry; failure visible to operations |
| J-06 | Review alert | Queue → claim → evidence → disposition or escalate | Already claimed; stale version |
| J-07 | Investigate | Case → related transactions and graph → pin evidence → notes | Graph limit reached, narrow filters |
| J-08 | Escalate and close | Propose outcome → supervisor approves or returns | Same person cannot approve |
| J-09 | Restrict account | Request with reason → approval → effect → audit | Conflicting pending request |
| J-10 | Change a rule | Draft → backtest → submit → approve → active | Invalid parameters; draft based on old version |
| J-11 | Management analytics | Filter period → metrics → drill into list | No data for period |

| Action | Who | Automatic? |
|---|---|---|
| Reject: validation, insufficient funds, restricted account, limit | System | Yes, preventive banking controls |
| Raise alert | Engine | Yes |
| Hold or block because of AML score | Nobody in this scope | **Never** |
| Debit freeze, full freeze, unfreeze | Investigator requests, a different supervisor approves | No |
| Close a HIGH or CRITICAL alert | Investigator proposes, supervisor approves | No |
| Close case | Investigator proposes, supervisor approves | No |
| Activate, change or disable a rule | Admin proposes, supervisor approves | No |
| Customer notice of restriction | System, neutral wording with no AML reason | Yes |

## 18.1 Transaction lifecycle

```mermaid
stateDiagram-v2
  [*] --> Requested
  Requested --> Rejected: validation, funds, restriction, limit
  Requested --> Posted: atomic commit
  Posted --> Reversed: compensating entry, optional
  Rejected --> [*]
```

Evaluation status is tracked separately on the outbox task: PENDING, DONE, or FAILED after 5 attempts.

Reversal by compensating entry is an optional P2 feature and has no API in this version.

## 18.2 Notification and audit flow

Notifications are optional (P2). The only mandatory customer notice is the neutral restriction text on the account page. Audit events are written inside the same database transaction as the action they describe, so an action cannot exist without its record.

# 19. System Architecture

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

```mermaid
flowchart TB
  UI[React web app] -->|HTTPS REST| API[Express API]
  API --> DB[(PostgreSQL)]
  W[Evaluation and backtest worker] --> DB
  ML[Optional Python batch scorer] -.-> DB
```

The API and worker communicate only through the database. Notifications, if built, are rows read by the UI.

# 20. Component Architecture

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

| Outcome | Meaning | AML involvement |
|---|---|---|
| Accepted (posted) | Passed banking controls and committed | Evaluated afterwards |
| Rejected | Failed validation, funds, restriction or limit | None; reason audited |
| Held | Not implemented. Monitoring never holds money | None |
| Alerted after posting | Posted and later flagged | Human review decides next steps |

# 22. AML Detection Engine

## 22.0 Evaluation sequence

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

## 22.1 Rule catalogue

All values are editable assumptions.

| Code | Rule | Default trigger | Points | Alert policy | Layer |
|---|---|---|---|---|---|
| R01 | High value | Amount > ₹10,00,000 | 40 | Always, floor HIGH | 1 |
| R02 | High frequency | More than 5 customer-initiated transactions in 10 minutes, including the current one | 25 | By score | 1 |
| R03 | Structuring | At least 3 amounts from ₹9,00,000 to ₹10,00,000 inclusive, same direction, in 7 days; current one in band | 50 | Always, floor HIGH | 1 |
| R04 | Pass-through | Within 24 h of a non-salary credit ≥ ₹2,00,000, outflows ≥ 80% of it | 35 | Always, floor MEDIUM | 2 |
| R05 | Dormant reactivation | No customer-initiated activity for 180 days, then ≥ ₹1,00,000 | 30 | Always, floor MEDIUM | 2 |
| R06 | Baseline deviation (statistical) | Daily outflow robust deviation ≥ 5 and ≥ ₹50,000; needs 20 active days in 90 | 25 | By score | 2 |
| R07 | Profile mismatch | 30-day credits > 3 × declared monthly turnover and ≥ ₹1,00,000 | 20 | By score | 2 |
| R08 | Fan-in or fan-out | At least 10 distinct counterparties in one direction in 24 h | 30 | Always, floor MEDIUM | 3 |
| R09 | Circular flow | Time-ordered cycle of 3–5 accounts within 7 days; each hop ≥ ₹50,000 and 80–100% of the previous | 50 | Always, floor HIGH | 3 |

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

1. `score = min(100, sum of triggered rule points + context points)`.
2. Context points come from customer risk (LOW 0, MEDIUM 10, HIGH 20) and apply **only if at least one rule triggered**.
3. Score bands: 0–30 LOW, 31–60 MEDIUM, 61–80 HIGH, 81–100 CRITICAL (integers).
4. `level = higher of score band and the highest floor among triggered rules`.
5. An alert is raised if score ≥ 61 or any triggered rule has policy "Always".
6. The screen shows score and level, and says when a floor raised the level.

| Test scenario | Calculation | Level | Alert |
|---|---|---|---|
| R01 only, low-risk customer | 40 | HIGH (floor) | Yes |
| R03 only, low-risk customer | 50 | HIGH (floor) | Yes |
| R02 only, low-risk customer | 25 | LOW | No |
| R02 only, high-risk customer | 25 + 20 = 45 | MEDIUM | No |
| R02 + R03 | 75 | HIGH | Yes |
| R01 + R02, medium-risk (PRD example) | 40 + 25 + 10 = 75 | HIGH | Yes |
| R01 + R02, high-risk | 40 + 25 + 20 = 85 | CRITICAL | Yes |
| R06 + R07, medium-risk | 25 + 20 + 10 = 55 | MEDIUM | No |
| No rule, high-risk customer | 0 | LOW | No |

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

| Item | Definition |
|---|---|
| Problem | Surface unusual customer-days that rules do not cover |
| Inputs | Daily outflow and inflow ratios to own baseline, transaction count, distinct counterparties, new-counterparty share, pass-through ratio, near-threshold count, cash share, off-hours share, days since previous activity |
| Output | Anomaly percentile 0–100 against a reference set, plus top deviating features |
| Training data | Synthetic history, mostly normal; no labels used for fitting |
| Dataset | Own seeded generator (primary); IBM data [S5] only as a separate offline benchmark because its schema differs |
| Approach | scikit-learn; time-ordered split; versioned model and feature set |
| Inference | Scheduled batch per customer-day, in Python; failure never blocks transactions or rules |
| Evaluation | Precision@K, recall of injected scenarios, PR-AUC, false-positive rate, comparison with rules only and a simple z-score; hold out at least one typology and a different generator seed |
| Explainability | Feature deviations; SHAP if the spike succeeds |
| Limits | Synthetic-only validity; unusual is not criminal; sensitive to feature choice |
| Effort | L (about 5–8 person-weeks including generator work and evaluation) |
| Integration | Shown as a separate indicator and used for queue ordering. **Never added to the rule score,** which avoids double counting |

```mermaid
flowchart TB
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

Features and metrics are defined in the table above. Split by time, fit preprocessing on training data only, keep labels out of features, hold out one typology and one generator seed. The score never changes rule score, level or alert creation. **Entry gate:** layer 3 done, a Python owner, and an explanation spike showing per-score feature contributions. **Release gate:** beats a z-score baseline on precision at K for held-out scenarios; otherwise report the negative result and do not ship it in the queue.

| Technique | Decision |
|---|---|
| Local Outlier Factor | Offline comparison only |
| Supervised classifier | Offline experiment only; labels are our own construction |
| Clustering, drift monitoring | Later or optional |
| Sequence models, graph neural networks, false-positive suppression | Rejected |
| Language-model narratives | Not in scope; reports are templated |

# 25. Investigation and Case Management

## 25.1 Alert states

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
flowchart TB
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

| Role | Navigation |
|---|---|
| Customer | Overview, Accounts, Transfer, Beneficiaries, History and statements, Profile |
| Teller | Customer lookup, Cash transaction |
| Investigator | My work, Alert queue, Cases, Customers, Network, Dashboard |
| Supervisor | Approvals, Queue, Cases, Rules, Dashboard, Audit |
| Admin | Rules, Rule lab, Staff users, System health |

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

#### Banking and processing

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
```

#### Monitoring and investigation

```mermaid
erDiagram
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

# 29. API Specification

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

# 30. Security and Access Control

## 30.1 Permission matrix

| Capability | Customer | Teller | Investigator | Supervisor | Admin |
|---|---|---|---|---|---|
| Own banking | Yes | No | No | No | No |
| Cash posting | No | Yes | No | No | No |
| View any customer and transactions | No | Limited | Yes | Yes | No |
| View risk, alerts, cases | No | No | Yes | Yes | No |
| Assign alerts | No | No | Self | Any | No |
| Dispose alert, own case actions | No | No | Own | No | No |
| Request restriction | No | No | Yes | Yes | No |
| Decide approvals | No | No | No | Not own | No |
| Draft rules | No | No | No | No | Yes |
| Run backtests, view rules | No | No | No | Yes | Yes |
| Audit read and verify | No | No | No | Yes | No |
| Staff users, system health | No | No | No | No | Yes |

## 30.2 Controls

| Control | Design |
|---|---|
| Passwords | Argon2id; minimum 15 characters and no periodic change [S9]; accept at least 64 characters and impose no composition rules (to be verified against NIST) |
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

The password minimum and absence of periodic change follow NIST SP 800-63B-4 [S9]. The maximum length and composition guidance must be verified against the NIST text before final submission. Because staff have no mandatory second factor in the core scope, the 15-character minimum applies to everyone.

## 30.3 Threat analysis

OWASP API Security Top 10 guidance informs the authorization threats [S8].

| Threat | Example | Mitigation | Verified by |
|---|---|---|---|
| Broken object access control | Customer changes an account identifier | Ownership query, 404 | TC-SEC-01 |
| Property-level exposure or mass assignment | Risk fields returned; role set at registration | Allow-list schemas | TC-SEC-02, TC-SEC-03 |
| Privilege escalation, self-approval | Staff approves own request | Permission checks, database check constraint | TC-CASE-06 |
| Account enumeration | Distinct registration or login errors | Neutral responses, throttling | TC-AUTH-01 |
| Injection | SQL, CSV formula, stored script | Parameterised queries, neutralisation, output encoding, CSP | TC-SEC-05 |
| Token theft | Script reads token; replayed refresh | Memory-only access token, HttpOnly cookie, rotation | TC-AUTH-04 |
| Cross-site request forgery | Forged refresh | SameSite=Strict, origin check; other calls use bearer header | TC-SEC-06 |
| Credential stuffing | Repeated logins | Throttling, Argon2id | TC-AUTH-03 |
| Sensitive data exposure | Secrets or numbers in logs | Redaction, masking | TC-SEC-07 |
| Unauthorized account operations | Debit another's account | Source ownership check | TC-SEC-01 |
| Duplicate or replayed transactions | Double submit | Idempotency | TC-TXN-04 |
| Resource exhaustion | Huge graph or backtest | Bounds and rate limits | TC-NET-01, TC-LAB-01 |
| Audit manipulation | Direct row edit or deletion | Insert-only role, hash chain, exported head | TC-AUD-03 |
| Insider disables detection | Silent rule change | Maker-checker, audit, visible version history | TC-ADM-02 |
| Vulnerable dependency | Compromised package | Lockfile, dependency audit in CI | TC-SEC-08 |

## 30.4 Security testing checklist

| Check | Pass condition |
|---|---|
| Role and ownership matrix automated | All combinations behave as specified |
| Customer and teller payload inspection | No monitoring fields |
| Login throttling and generic errors | Verified |
| Refresh reuse and logout | Sessions revoked |
| Injection probes on search, notes, statement | No execution |
| Security headers and CORS | Present and restrictive |
| Secrets scan of repository | Clean |
| Dependency audit | No unaddressed high or critical findings |
| Audit tamper test | Detected |

# 31. Privacy and Governance

| Topic | Requirement |
|---|---|
| Data | Synthetic only. Real names, phone numbers, account numbers or identity documents must not be entered; the registration page says so |
| Minimisation | No government identifiers, biometrics or protected attributes are collected |
| Access | Investigator views of customer detail are audited |
| Confidentiality of monitoring | Customers are never shown monitoring status. FATF Recommendation 21 on tipping-off motivates this [S1]; no compliance claim is made |
| Masking | Account numbers masked in lists; logs carry identifiers, not personal data |
| Explainability | Every alert is traceable to stored rule results |
| Fairness | Rating factors are listed, reviewable and exclude protected attributes; fictional occupation categories are not assertions about real occupations |
| Rule governance | Versioned, approved, backtested before approval from layer 3 |
| Model governance (P2) | Model card, version, evaluation report, release gate |
| External services | No customer data is sent to any external service |

# 32. Non-Functional Requirements

Educational prototype targets, measured on one laptop-class host (4 cores, 16 GB) with the reference dataset of 100,000 transactions.

| ID | Area | Requirement | Verification |
|---|---|---|---|
| NFR-01 | Performance | 95th percentile ≤ 500 ms for reads and ≤ 800 ms for postings with 20 concurrent users | k6 |
| NFR-02 | Performance | Dashboard and graph responses ≤ 2 s at 95th percentile | k6 |
| NFR-03 | Timeliness | Posting to evaluation ≤ 5 s at 95th percentile at 5 transactions per second | Scorecard timestamps |
| NFR-04 | Reliability | No lost or duplicated evaluation across worker restarts | TC-AML-01 |
| NFR-05 | Availability | No uptime commitment. Services restart automatically; a demonstration run of 2 hours has no unplanned restart | Rehearsal log |
| NFR-06 | Consistency | Ledger reconciliation difference zero after all test suites | Reconciliation script |
| NFR-07 | Scalability | Targets hold at 100,000 transactions; hot queries use indexes confirmed by query plans. Larger scale is not claimed | Plan review |
| NFR-08 | Security | All checklist items pass | Section 30.4 |
| NFR-09 | Maintainability | Strict TypeScript; lint clean; ≥ 80% branch coverage for ledger and evaluator, ≥ 60% overall backend | CI |
| NFR-10 | Usability | 4 of 5 trial users complete a transfer, and an alert review, unaided | User acceptance test |
| NFR-11 | Accessibility | No serious or critical automated accessibility findings on customer pages and alert workflow; keyboard walkthrough passes | axe and manual |
| NFR-12 | Auditability | Every listed action audited; chain verifies | TC-AUD-01, TC-AUD-03 |
| NFR-13 | Observability | Every request has an identifier in logs and error responses; queue depth and failures visible | Inspection |
| NFR-14 | Recovery | Daily dump script; restore into an empty environment within 30 minutes; accepted data loss up to 24 hours | One recorded restore |
| NFR-15 | Privacy | No synthetic personal data or secrets in logs | TC-SEC-07 |
| NFR-16 | Portability | Clean checkout to running system with one Compose command after configuring environment values | CI and rehearsal |

# 33. Validation and Edge Cases

| ID | Case | Expected outcome |
|---|---|---|
| E-01 | Zero or negative amount | 400; nothing posted |
| E-02 | Decimal paise or amount above maximum | 400 or 422 LIMIT |
| E-03 | Insufficient balance | 422; nothing posted |
| E-04 | Transfer equal to full balance | Succeeds; balance zero |
| E-05 | Nonexistent or closed account | 404 or 422 |
| E-06 | Frozen source; frozen recipient | RESTRICTED; PAYMENT_NOT_COMPLETED |
| E-07 | Source account of another customer | 404 |
| E-08 | Concurrent transfers draining one account | Only affordable ones succeed |
| E-09 | Opposite transfers between two accounts at once | No deadlock reaches the user |
| E-10 | Duplicate request; same key different body | Original response; 409 |
| E-11 | Client sends a timestamp or risk value | Rejected as unknown field |
| E-12 | Events exactly at window edges | Start edge excluded, triggering instant included |
| E-13 | Day boundary around midnight IST | Assigned by IST date |
| E-14 | Missing declared turnover or history | Rules report insufficient data; no error |
| E-15 | All rules disabled | Evaluation stored with score 0 |
| E-16 | Several rules match | All recorded; score capped at 100 |
| E-17 | Rule changes while tasks are pending | Task uses versions active when evaluated; versions stored |
| E-18 | Worker crashes mid-evaluation | Rolled back and retried once effective |
| E-19 | Burst of alerting transactions | One alert |
| E-20 | New evidence on alert awaiting approval | Approval cancelled |
| E-21 | Two users act on one alert | One succeeds, one STALE_VERSION |
| E-22 | Self-approval | 403 |
| E-23 | Restriction approved during a transfer | Lock order decides; never partial |
| E-24 | Graph or backtest exceeds bound | Truncated or 422 with explanation |

# 34. Acceptance Criteria

Requirement-level criteria are in section 15. Release acceptance:

| Release | Accepted when |
|---|---|
| Layer 1 (MVP) | All P0 acceptance criteria pass; journeys J-01 to J-06 and J-09 work end to end; OBJ-1, OBJ-2, OBJ-5 and OBJ-6 met |
| Layer 2 | Cases, rule versions, audit verification, R04–R07, dashboards and scorecard pass; J-07, J-08, J-11; OBJ-7, OBJ-8 |
| Layer 3 | Backtest, replay, graph, R08–R09 and coverage pass; J-10; OBJ-3 |
| Final submission | Highest completed layer accepted, OBJ-4 and OBJ-9 measured and reported, security checklist passed, two clean rehearsals, known limitations documented |

Objectives that depend on an undelivered layer are reported as not attempted.

# 35. Testing Strategy

| Level | Scope | Tool | When |
|---|---|---|---|
| Unit | Evaluator, scoring, validators, state machines | Vitest | Every commit |
| Integration | Posting to evaluation to alert with a real PostgreSQL | Vitest, containers | Every pull request |
| API | Contract, errors, permission matrix | Supertest | Every pull request |
| Frontend | Components and forms | Vitest, Testing Library | Every pull request |
| End to end | Journeys | Playwright | Main branch |
| Security | Section 30 | Scripts, dependency audit | Layer gates |
| Performance | NFR-01 to NFR-03 | k6 | Layer gates |
| Detection | Scorecard on seeded data | Scenario studio | Layers 2 and 3 |
| ML (P2) | Metrics in section 36 | Python | Release gate |
| Regression | Full automated suite plus golden evaluation fixtures | CI | Every change |
| User acceptance | Persona tasks with volunteers | Script | Before submission |

## 35.1 Test cases

| Test | Scenario and expected result | Evidence |
|---|---|---|
| TC-AUTH-01 | Registration valid, duplicate neutral, weak password refused | API report |
| TC-AUTH-02 | Login success and generic failure | API report |
| TC-AUTH-03 | Sixth attempt after five failures refused | API report |
| TC-AUTH-04 | Refresh rotation, reuse revocation, logout | API report |
| TC-SEC-01 | Permission and ownership matrix | Generated matrix report |
| TC-SEC-02 | Extra role and protected fields ignored or refused | API report |
| TC-SEC-03 | Customer and teller payloads free of monitoring fields | Schema assertion report |
| TC-SEC-05 | SQL, script and CSV formula probes inert | Security report |
| TC-SEC-06 | Cross-origin refresh refused | Security report |
| TC-SEC-07 | Log scan finds no secrets or full numbers | Scan output |
| TC-SEC-08 | Dependency audit in CI (verifies NFR-08, not a functional requirement) | CI output |
| TC-BANK-01 | Account opening and limit | API report |
| TC-BANK-02 | Balances and neutral restriction text | UI screenshot |
| TC-BANK-03 | Profile fields by role | API report |
| TC-BANK-04 | Beneficiary add, duplicate, remove | API report |
| TC-BANK-05 | Search filters by role | API report |
| TC-TXN-01 | Valid transfer balances ledger | Integration report |
| TC-TXN-02 | Insufficient funds, zero, negative, limit | API report |
| TC-TXN-03 | Cash posting under each restriction | Integration report |
| TC-TXN-04 | 20 concurrent duplicates post once; mismatch 409 | Concurrency log |
| TC-TXN-05 | Injected failure leaves nothing | Integration report |
| TC-TXN-06 | 100 concurrent and opposing transfers reconcile | Reconciliation output |
| TC-TXN-07 | History filters and IST boundaries | API report |
| TC-TXN-08 | Statement arithmetic | Fixture comparison |
| TC-AML-01 | Worker stop, crash and restart evaluate exactly once | Integration log |
| TC-AML-02 | Repeated failure becomes FAILED; retry works | Integration log |
| TC-AML-03 | R01 boundary at ₹10,00,000.00 and .01 | Unit report |
| TC-AML-04 | R02 fifth and sixth transaction; window edge | Unit report |
| TC-AML-05 | R03 band edges ₹8,99,999.99, ₹9,00,000, ₹10,00,000; third occurrence | Unit report |
| TC-AML-06 | R04 80% edge, payroll excluded; R05 179 and 180 days | Unit report |
| TC-AML-07 | R06 insufficient history, zero deviation; R07 edges | Unit report |
| TC-AML-08 | R08 ninth and tenth counterparty | Unit report |
| TC-AML-09 | R09 valid ring, wrong order, ratio and length violations | Unit report |
| TC-AML-10 | Burst deduplicated; closed alert not reopened | Integration report |
| TC-AML-11 | Pending approval cancelled by new evidence | Integration report |
| TC-AML-12 | Disabled rule omitted; history unchanged | Integration report |
| TC-RISK-01 | Scoring scenario table and cap | Unit report |
| TC-RISK-02 | Explanation sums to raw points | Integration report |
| TC-RISK-03 | Rating totals and approved override | API report |
| TC-RISK-04 | Replay matches after rule change | Replay output |
| TC-CASE-01 | Queue order and filters | API report |
| TC-CASE-02 | Concurrent claim | Concurrency log |
| TC-CASE-03 | Disposition by level and rationale validation | API report |
| TC-CASE-04 | Case grouping constraints | API report |
| TC-CASE-05 | Append-only notes and stable evidence hash | Integration report |
| TC-CASE-06 | Self-approval refused | API report |
| TC-CASE-07 | Case closure maps alert dispositions | Integration report |
| TC-CASE-08 | Restriction effects before and after approval | End-to-end video |
| TC-CASE-09 | Report content and simulation label | Sample report |
| TC-NET-01 | Ring rendering, totals, truncation | Screenshot and API report |
| TC-LAB-01 | Backtest differences, no side effects, limits | Table checksums |
| TC-LAB-02 | Coverage gaps displayed | Screenshot |
| TC-ANL-01 | KPI fixtures and empty ratios | Fixture comparison |
| TC-ANL-02 | Per-rule overlap counting | Fixture comparison |
| TC-ADM-01 | Staff lifecycle and last-supervisor protection | API report |
| TC-ADM-02 | Rule change, stale base, self-approval, effect without redeploy | End-to-end report |
| TC-AUD-01 | One event per listed action; audit failure blocks action | Integration report |
| TC-AUD-02 | Audit access restricted | API report |
| TC-AUD-03 | Edit and tail deletion detected | Verification output |
| TC-SIM-01 | Same seed gives identical output | File hashes |
| TC-SIM-02 | Scorecard lists misses | Scorecard file |
| TC-ML-01 | Rule outputs identical with scorer on and off | Comparison output |

## 35.2 Data scenarios

| Class | Examples | Expected |
|---|---|---|
| Normal | Salary, rent, bills, routine transfer | No alert |
| Suspicious | Structuring series, ring, pass-through, reactivation | Alert with named rules |
| Borderline | Exactly at thresholds; five transactions; 79% outflow | As rule boundaries state |
| Innocent look-alike | One large property payment; busy merchant | May alert; counted as noise and explained |
| Evasive | Amounts at ₹8,90,000; six-account ring; transfers spaced beyond windows | Expected misses, reported |
| Invalid | Negative amount, frozen account, missing key | Rejected, no ledger entry |

# 36. Dataset and Model Evaluation Strategy

## 36.1 Datasets

| Source | Licence | Fields and labels | Suitability | Limitations and ethics |
|---|---|---|---|---|
| Own seeded generator | Project owned | Matches application schema; scenario labels | Primary | We design both data and detectors; synthetic only |
| IBM AML synthetic data [S5] | Data under CDLA-Sharing-1.0 | Transactions with laundering tag | Separate offline benchmark | Different schema; review licence obligations before use |
| SAML-D [S6] | Not verified | 12 features, 28 typologies (search summary) | Typology reference until licence verified | Synthetic |
| PaySim [S7] | Not verified | Mobile-money fraud labels | Not recommended | Fraud rather than AML; balance leakage |

## 36.2 Generator specification

| Element | Definition |
|---|---|
| Volume | 500 customers, about 800 accounts, 6 months, about 100,000 transactions |
| Normal behaviour | Monthly salary (PAYROLL), rent, bills, routine transfers, spending variation |
| Innocent look-alikes | Large one-off purchase, busy merchant, family transfers, seasonal account |
| Suspicious typologies | High value, burst, structuring, pass-through, dormant reactivation, spike, profile mismatch, fan-in, fan-out, ring |
| Instances | At least 20 per typology, including evasive variants |
| Reproducibility | Seed, generator version and label file hash recorded |

## 36.3 Evaluation (rules now, model if built)

| Metric | Definition |
|---|---|
| Recall | Injected scenarios with an alert on a participating customer ÷ injected, per typology and variant |
| Precision | Alerts touching an injected scenario ÷ all alerts |
| F1 | Harmonic mean of precision and recall |
| False-positive rate | Normal customer-days alerted ÷ all normal customer-days |
| Detection latency | Evaluation completion minus the scenario's completing transaction |
| Model: PR-AUC and precision at K | Ranking quality on customer-days; ROC-AUC reported only alongside PR-AUC |

**Split and leakage (model):** train on months 1–4, tune on month 5, test on month 6; fit scaling on training data; keep labels, scenario identifiers and rule outputs out of features; hold out one typology and one generator seed. **Combination:** rules decide alerts; the model only ranks and informs, so no risk is counted twice. **Release gate:** better precision at K than a z-score baseline on held-out scenarios; otherwise publish the negative result and leave it out of the interface.

**What results may be claimed:** that implemented logic detects the synthetic patterns it was built for, with measured noise. Not that it detects real money laundering.

# 37. Logging, Monitoring and Auditability

| Stream | Content | Notes |
|---|---|---|
| Application logs | Structured JSON: time, level, request identifier, route, status, duration | No bodies, secrets or personal data |
| Engine logs | Task identifier, attempts, duration, error class | |
| Health | Database reachability, queue depth, oldest pending age, failed tasks | Public view shows status only |
| Audit | Login success, failure and lockout; user changes; money posting and rejection; customer search and detail views by investigators; alert, case and evidence actions; approvals; restrictions; rule versions; backtests; audit verification | Hash-chained |

The chain detects edits and gaps. It cannot by itself detect a complete rewrite or truncation of the newest records, which is why the head hash is exported (BR-44). It is tamper-evident, not immutable.

# 38. Deployment Architecture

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

| Environment | Use |
|---|---|
| Local developer | Compose database; processes run with reload |
| CI | Lint, types, tests, dependency audit, image build |
| Demonstration | Single Compose host with seeded data and reset script |

# 39. Technology Stack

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

PostgreSQL was chosen over the baseline MongoDB for foreign keys, constraints, explicit row locking and recursive queries. Library versions and licences must be pinned and checked in phase 2.

# 40. Implementation Roadmap

Estimates are unvalidated. One person-week is about 20 focused hours.

| Phase | Layer 1 | Layer 2 | Layer 3 | Total |
|---|---|---|---|---|
| 1 Requirements and architecture | 3 | | | 3 |
| 2 Database and backend foundation | 4 | | | 4 |
| 3 Authentication and authorization | 3 | 1 | | 4 |
| 4 Banking operations and customer UI | 8 | | | 8 |
| 5 Rule engine and versioning | 4 | 2 | | 6 |
| 6 Risk scoring | 2 | | | 2 |
| 7 Alert management and UI | 4 | | | 4 |
| 8 Investigation and case workflow | | 6 | | 6 |
| 9 AI/ML | | | | 0 (stretch +7) |
| 10 Dashboards | | 3 | | 3 |
| Scenario generator and scorecard | | 3 | | 3 |
| 11 Security hardening | | 3 | | 3 |
| 12 Integration testing | 2 | 2 | | 4 |
| 13 Deployment | | 1 | | 1 |
| 14 Documentation and demonstration | 2 | 1 | | 3 |
| Backtesting and replay view | | | 3 | 3 |
| Flow graph, R08–R09, coverage | | | 5 | 5 |
| **Total** | **32** | **22** | **8** | **62** |

| Scope | Person-weeks | With 20% contingency |
|---|---|---|
| Layer 1 | 32 | 39 |
| Layers 1–2 | 54 | 65 |
| Layers 1–3 (D4) | 62 | 75 |
| D4 plus ML | 69 | 83 |

**Calendar weeks needed for D4 with contingency, at 20 hours per person per week:** 4 people about 19 weeks; 5 people 15; 6 people about 13. Coding assistants may reduce this, but I have not assumed any saving.

## 40.1 Phases

| Phase | Objectives and technical tasks | Effort (pw) | Deliverables | Depends on | Main risk | Done when |
|---|---|---|---|---|---|---|
| 1 Requirements and architecture | Review this PRD, API contract, backlog | 3 | Approved baseline | Decisions | Late change | Sign-off |
| 2 Database and backend foundation | Repository, CI, migrations, Compose, error handling | 4 | Running skeleton | 1 | Tooling time | One-command start |
| 3 Authentication and authorization | Registration, tokens, permissions, staff users | 4 | Secure access | 2 | Token errors | Matrix passes |
| 4 Banking operations | Ledger, transfers, cash, history, statements, customer UI | 8 | Working bank | 3 | Concurrency | Reconciles to zero |
| 5 Rule engine | Evaluator, R01–R07, versions, worker | 6 | Engine | 4 | Boundaries | Rule tests pass |
| 6 Risk scoring | Scoring, floors, rating | 2 | Scores | 5 | Calibration | Scenario table passes |
| 7 Alert management | Queue, detail, disposition, deduplication, restriction approval | 4 | First explained alert | 6 | Alert floods | J-05, J-06, J-09 |
| 8 Investigation workflow | Cases, evidence, closure approval, report | 6 | Case management | 7 | State gaps | J-07, J-08 |
| 9 AI/ML (optional) | Features, model, evaluation, model card | 7 | Advisory score | Layer 3 | Weak results | Gate decision |
| 10 Dashboards | Metrics and charts | 3 | Analytics | 8 | Definitions | Fixtures match |
| Scenario studio | Generator, scorecard | 3 | Measured results | 5 | Unrealistic data | Reproducible |
| 11 Security hardening | Checklist, audit chain verification | 3 | Hardened build | 8 | Left late | Checklist passes |
| Layer 3 differentiators | Backtest and replay (3); graph, R08–R09, coverage (5) | 8 | Differentiators | Layers 1–2 | Graph overrun | Ring shown, backtest works |
| 12 Integration testing | End to end, performance | 4 | Test evidence | All | Compression | Suites pass |
| 13 Deployment | Demonstration environment, restore test | 1 | Deployable build | 12 | Environment drift | Clean rehearsal |
| 14 Documentation and demonstration | Guides, report, rehearsal | 3 | Submission | All | Compression | Two rehearsals |

Totals: 62 person-weeks without phase 9; 69 with it. Testing is also part of every phase.

## 40.2 Milestones

| Milestone | Share of schedule (guide) | Evidence |
|---|---|---|
| M1 Foundations | 25% | Login and a correct transfer |
| M2 First explained alert | 50% | Layer 1 end to end |
| M3 Investigation complete | 75% | Four-eyes case closure, scorecard |
| M4 Differentiators, then freeze | 90% | Graph and backtest |
| M5 Submission | 100% | Rehearsed demo, final documents |

**Cut rule:** if M2 is missed, drop layer 3. If M3 is missed, drop dashboards beyond one overview and rules R06–R07.

# 41. Team Workstreams

| Workstream | Scope | Skills |
|---|---|---|
| W1 Platform and security | Foundation, auth, audit, CI, deployment | Node, security |
| W2 Banking and ledger | Accounts, posting, statements | SQL, concurrency |
| W3 Monitoring | Engine, rules, scoring, backtest, generator | TypeScript, testing |
| W4 Investigation backend and network | Alerts, cases, approvals, graph queries | SQL, state machines |
| W5 Frontend | All interfaces and dashboards | React, accessibility |
| W6 Quality and documentation (shared) | Test strategy, demo, reports | All |

With four people merge W1 with W2 and share W6. Optional ML needs a named Python owner. Names and allocations are to be added when the team is confirmed.

# 42. Risks and Dependencies

Likelihood and impact are 1–5; severity is their product.

| ID | Risk | L | I | Sev | Mitigation | Contingency |
|---|---|---|---|---|---|---|
| RK-01 | Capacity below 62 person-weeks | 4 | 5 | 20 | Confirm team and date now; layered gates | Deliver layers 1–2 or 1 |
| RK-02 | Scope growth | 4 | 4 | 16 | Priority freeze after M1 | Move to P2 |
| RK-03 | Integration left to end | 3 | 5 | 15 | End-to-end slice by M2; CI | Reduce features |
| RK-04 | Ledger concurrency defects | 3 | 5 | 15 | Locks in fixed order, early load tests | Serialise postings |
| RK-05 | Synthetic results look circular | 4 | 3 | 12 | Evasive variants, honest reporting | Present as verification only |
| RK-06 | Unfamiliar technology | 3 | 4 | 12 | One-week spike on SQL, TypeScript | Revert to baseline stack before M1 |
| RK-07 | Graph interface overrun | 3 | 3 | 9 | Bounded view, timebox | Table of paths |
| RK-08 | Access control flaw | 3 | 5 | 15 | Default deny, matrix tests | Block release until fixed |
| RK-09 | ML consumes core time | 3 | 4 | 12 | Entry gate | Drop ML |
| RK-10 | Mistaken for compliance or a bank system | 2 | 4 | 8 | Banner and disclaimers, fictional bank | Remove the offending claim |
| RK-11 | Key person unavailable | 3 | 3 | 9 | Pairing, reviews | Reassign by layer |
| RK-12 | Mentor requires AI after planning | 3 | 4 | 12 | Ask now | Add ML, cut layer 3 items |

| Dependency | Needed by |
|---|---|
| Confirmed team size, skills and submission date | Roadmap commitment |
| Mentor acceptance of PostgreSQL, TypeScript and optional ML | Phase 2 |
| Open-source libraries with acceptable licences | Phase 2 |
| A demonstration machine with containers | Phase 13 |

# 43. Assumptions and Constraints

| ID | Assumption or constraint |
|---|---|
| AS-01 | Team size, skills, weekly hours and submission date are unknown. The roadmap is capacity-based |
| AS-02 | AI/ML is not mandatory (DEC-08). If it is, add about 7 person-weeks and cut elsewhere |
| AS-03 | Currency is INR in the fictional Demo Bank (DEC-09) |
| AS-04 | Name ClearTrail is a working name (DEC-10) |
| AS-05 | All thresholds, points, windows and targets are editable educational assumptions |
| AS-06 | All data is synthetic |
| AS-07 | Single host deployment; no high availability |
| AS-08 | No existing code was found in the project folder on 2 December 2026 |
| AS-09 | Coding-assistant productivity gains are not included in estimates |

## 43.1 Open questions

| Question | Effect |
|---|---|
| What are the team size and weekly capacity? | Which layers are committed |
| What is the submission date? | Milestone dates |
| Does the mentor or rubric require AI/ML? | Whether phase 9 becomes mandatory |

# 44. Success Metrics

Product success is measured by objectives OBJ-1 to OBJ-9 in section 8 and the non-functional targets in section 32. The final report presents, for each: target, measured value, method, dataset version and any shortfall. Detection results are presented per typology with evasive misses and noise.

# 45. Future Enhancements

| Enhancement | Precondition |
|---|---|
| Sanctions and PEP screening | Approved data sources and legal review |
| Real-time fraud holds and step-up authentication | Separate fraud design |
| Device and session fraud signals | Trusted instrumentation |
| Supervised alert prioritisation | Real, governed investigator labels |
| Peer-group and sequence models | Realistic data and validation |
| Dedicated graph store | Measured need |
| Message broker and horizontal scaling | Volume beyond prototype |
| Notifications, scheduled transfers, shadow rules, PDF export | Capacity |

# 46. Glossary

| Term | Meaning |
|---|---|
| Alert | Work item raised from one or more alerting evaluations |
| AML | Anti-Money Laundering |
| Backtest | Replaying draft rules over history without side effects |
| Case | Investigation grouping alerts of one customer |
| Context points | Points from customer rating added only when a rule matched |
| Evaluation | Stored result of applying a rule set to a transaction for a customer |
| Floor | Minimum alert level set by a rule |
| Four-eyes | Requester and approver must differ |
| Idempotency | Repeating a request has no further effect |
| KYC | Know Your Customer; here only a simulated declaration |
| Ledger entry | One side of a balanced posting |
| MAD | Median absolute deviation |
| Outbox | Table of work committed with the business change |
| Paise | Hundredth of a rupee |
| PEP | Politically exposed person |
| RBAC | Role-based access control |
| Replay | Recomputing a stored evaluation to compare |
| Structuring | Splitting amounts to stay below a threshold |
| Typology | A described pattern of suspicious behaviour |

# 47. References

All accessed 2 December 2026. "Read" means page text was retrieved; "summary" means only a search summary was seen and the source must be checked before being relied on. FATF's own Recommendations page refused automated access.

| Ref | Source | Depth |
|---|---|---|
| S1 | FATF Recommendation 21, CFATF copy: https://cfatf-gafic.org/documents/fatf-40r/387-fatf-recommendation-21-tipping-off-and-confidentiality | Summary |
| S2 | Wolfsberg Group statement on effective monitoring, 2024 (copy): https://www.moneylaunderingnews.com/wp-content/uploads/sites/12/2024/07/Wolfsberg-Group-MSA-Statement-for-publication.pdf | Summary |
| S3 | Wolfsberg Group second statement announcement, 27 August 2025: https://wolfsberg-group.org/news/the-wolfsberg-group-publishes-its-second-statement-on-effective-monitoring-for-suspicious-activity | Read |
| S4 | AUSTRAC update on AML/CTF reform expectations: https://www.austrac.gov.au/update-austracs-regulatory-expectations-implementation-amlctf-reforms | Summary |
| S5 | IBM AML-Data repository: https://github.com/IBM/AML-Data and paper https://arxiv.org/abs/2306.16424 | Repository read |
| S6 | SAML-D, Bournemouth University record: https://eprints.bournemouth.ac.uk/40982/ | Summary |
| S7 | Discussion of PaySim limitations: https://arxiv.org/pdf/2512.13040 | Summary |
| S8 | OWASP API Security Project: https://owasp.org/projects/api-security-project | Summary |
| S9 | NIST SP 800-63B-4: https://pages.nist.gov/800-63-4/sp800-63b.html | Read in part |
| S10 | TreeSHAP and Isolation Forest, ESANN 2025: https://esann.org/sites/default/files/proceedings/2025/ES2025-163.pdf | Summary |
| S11 | MongoDB graphLookup documentation: https://www.mongodb.com/docs/manual/reference/operator/aggregation/graphLookup/ | Summary |

Statements about the comparative properties of Argon2id and bcrypt, and about library choices, come from general engineering knowledge and were not separately sourced.

# Appendix A. Demonstration Plan

Preparation: reset to the seeded dataset; sign in each role in a separate browser profile. The seed gives customer Asha (LOW rating) two outgoing transfers of ₹9,50,000 on earlier days within the last 7 days and prepares ring accounts A, B and C (all LOW). So that only the named rules match, these four customers have fewer than 20 active outflow days in the last 90 (R06 reports insufficient history), declared turnover high enough that R07 does not match, and balances funded more than 30 days earlier.

| Step | Action | Expected result |
|---|---|---|
| 1 | Customer makes a ₹2,000 transfer and downloads a statement | Posted; no alert |
| 2 | At least 10 minutes later, customer makes five small transfers and then ₹9,50,000, all within 10 minutes | Sixth qualifying transaction in the window: R02 and R03 match, score 75, HIGH, one alert |
| 3 | Show the customer's own screens | No sign of monitoring |
| 4 | Investigator claims the alert and reads rule cards | Observed values, thresholds, contributing transactions |
| 5 | A to B ₹5,00,000, B to C ₹4,50,000, C to A ₹4,20,000 | B alerts on R04 (35, MEDIUM); C alerts on R04 and R09 (85, CRITICAL) |
| 6 | Open the network view for C | Ring highlighted |
| 7 | Open a case, pin evidence, add a note | Timeline and evidence hash |
| 8 | Request a debit freeze; try to self-approve; supervisor approves | Self-approval refused; freeze applied |
| 9 | Customer C attempts a transfer | Rejected with neutral message |
| 10 | Propose and approve case outcome SUSPICIOUS_SIMULATED | Case and alerts closed |
| 11 | Replay an alert; verify the audit chain; then alter a copy of the database and verify | Match; valid; tampering detected on the copy |
| 12 | Admin drafts R02 limit 8, backtests, submits; supervisor approves | Differences shown before activation; new behaviour without redeploy |
| 13 | Disable R01 through the same approval and post ₹12,00,000 | No R01 result |
| 14 | Show dashboards, scorecard and a missed evasive variant | Metrics reflect the events; limits stated |

Steps 11 to 14 depend on layers 2 and 3; if undelivered they are omitted and said to be.

# Appendix B. Capstone Evaluation

| Question | Answer |
|---|---|
| Innovation | Evidence replay, backtesting, flow graph and honest measurement combined in one workflow. These are known ideas, not new research |
| Industry relevance | Mirrors recognisable concerns: explanation, governance, case handling, safe tuning |
| Technical challenges | Concurrent ledger, reliable asynchronous evaluation, deterministic engine, workflow concurrency, bounded graph search |
| Engineering concepts | Transactions and locking, idempotency, outbox, state machines, authorization, versioning, hashing, testing |
| Why the architecture is defensible | One datastore and two processes meet the targets; each added component would need a measured reason |
| Measurable results | Objectives, load results, reconciliation, permission matrix, scorecard |
| Limitations to state | Synthetic data; no real-world accuracy; no compliance; single host; bounded graph; shared alerts may mix patterns; rules evadable; tamper-evidence has limits |

# Appendix C. Decision Log

| ID | Decision | Recommendation | Alternative and its effect | Status |
|---|---|---|---|---|
| DEC-00 | Product direction | D4 | | **Approved** |
| DEC-01 | Database | PostgreSQL | Keep MongoDB: matches PRD; about 2 extra person-weeks and weaker built-in integrity | **Approved 2026-12-02** |
| DEC-02 | Architecture | Modular monolith plus worker | Microservices: much more effort | **Approved 2026-12-02** |
| DEC-03 | Roles | Five roles with four-eyes | Three roles: less work, but one person can propose and approve | **Approved 2026-12-02** |
| DEC-04 | Password hashing | Argon2id | bcrypt: matches PRD; cap and handle the 72-byte limit | **Approved 2026-12-02** |
| DEC-05 | Scoring | Points plus severity floors; R03 raised to 50 | Original points: headline scenarios stay silent | **Approved 2026-12-02** |
| DEC-06 | AML intervention | Never block or hold automatically | Real-time holds: more states and risk | **Approved 2026-12-02** |
| DEC-07 | Location risk | Remove | Simulated source: extra work, weak value | **Approved 2026-12-02** |
| DEC-08 | AI/ML | Gated stretch | Mandatory: +7 person-weeks, cut elsewhere | Assumed |
| DEC-09 | Currency and setting | INR, fictional "Demo Bank" | AUD: all thresholds must be restated as new assumptions | Assumed |
| DEC-10 | Name | ClearTrail | Any other | Assumed |
| DEC-11 | TypeScript | Adopt | JavaScript: less learning, more runtime errors | **Approved 2026-12-02** |

DEC-08 to DEC-10 are working assumptions rather than approvals.

# Appendix D. Traceability Matrix

| Requirement | Priority | User stories | APIs | Tests |
|---|---|---|---|---|
| FR-AUTH-001 | P0 | US-C1 | POST /auth/register | TC-AUTH-01, TC-SEC-02 |
| FR-AUTH-002 | P0 | US-C1 | POST /auth/login | TC-AUTH-02, TC-AUTH-03 |
| FR-AUTH-003 | P0 | System need | POST /auth/refresh, POST /auth/logout, GET /me | TC-AUTH-04, TC-SEC-06 |
| FR-AUTH-004 | P0 | System need | All protected routes | TC-SEC-01, TC-SEC-02, TC-SEC-03 |
| FR-BANK-001 | P0 | System need | POST /accounts | TC-BANK-01 |
| FR-BANK-002 | P0 | US-C2 | GET /accounts, GET /accounts/:id | TC-BANK-02, TC-SEC-03 |
| FR-BANK-003 | P0 | System need | GET /customers/:id, GET /customers/:id/risk | TC-BANK-03, TC-SEC-03 |
| FR-BANK-004 | P0 | US-C3 | GET /beneficiaries, POST /beneficiaries, DELETE /beneficiaries/:id | TC-BANK-04 |
| FR-BANK-005 | P0 | US-T2 | GET /customers | TC-BANK-05, TC-SEC-01 |
| FR-TXN-001 | P0 | US-C3 | POST /transfers | TC-TXN-01, TC-TXN-02, TC-TXN-05 |
| FR-TXN-002 | P0 | US-T1 | POST /cash-transactions | TC-TXN-03 |
| FR-TXN-003 | P0 | US-C3 | POST /transfers, POST /cash-transactions | TC-TXN-04 |
| FR-TXN-004 | P0 | System need | POST /transfers, POST /cash-transactions | TC-TXN-06 |
| FR-TXN-005 | P0 | US-C2 | GET /accounts/:id/transactions, GET /transactions, GET /transactions/:id | TC-TXN-07, TC-SEC-03 |
| FR-TXN-006 | P0 | US-C4 | GET /accounts/:id/statement | TC-TXN-08, TC-SEC-05 |
| FR-AML-001 | P0 | System need | GET /system/health | TC-AML-01, TC-AML-02 |
| FR-AML-002 | P0 | System need | None (engine) | TC-AML-03, TC-AML-04, TC-AML-05 |
| FR-AML-003 | P1 | System need | None (engine) | TC-AML-06, TC-AML-07 |
| FR-AML-004 | P1 | System need | None (engine) | TC-AML-08, TC-AML-09 |
| FR-AML-005 | P0 | System need | GET /alerts | TC-AML-10, TC-AML-11 |
| FR-AML-006 | P1 | System need | None (engine) | TC-AML-12 |
| FR-RISK-001 | P0 | System need | None (engine) | TC-RISK-01 |
| FR-RISK-002 | P0 | US-I2 | GET /alerts/:id | TC-RISK-02 |
| FR-RISK-003 | P0 | System need | POST /customers/:id/risk-override | TC-RISK-03 |
| FR-RISK-004 | P1 | System need | GET /alerts/:id/replay | TC-RISK-04 |
| FR-CASE-001 | P0 | US-I1 | GET /alerts | TC-CASE-01 |
| FR-CASE-002 | P0 | US-I1 | POST /alerts/:id/assign | TC-CASE-02 |
| FR-CASE-003 | P0 | System need | POST /alerts/:id/disposition | TC-CASE-03 |
| FR-CASE-004 | P1 | US-I4 | GET /cases, POST /cases, GET /cases/:id, POST /cases/:id/alerts | TC-CASE-04 |
| FR-CASE-005 | P1 | US-I4 | POST /cases/:id/notes, POST /cases/:id/evidence | TC-CASE-05 |
| FR-CASE-006 | P0 | US-S1 | GET /approvals, POST /approvals/:id/decision, POST /cases/:id/closure | TC-CASE-06, TC-CASE-07 |
| FR-CASE-007 | P0 | US-I5 | POST /accounts/:id/restriction-requests | TC-CASE-08 |
| FR-CASE-008 | P1 | System need | GET /cases/:id/report | TC-CASE-09 |
| FR-NET-001 | P1 | US-I3 | GET /network/accounts/:id | TC-NET-01 |
| FR-LAB-001 | P1 | US-A2 | GET /backtests, POST /backtests, GET /backtests/:id | TC-LAB-01 |
| FR-LAB-002 | P1 | System need | GET /analytics/coverage | TC-LAB-02 |
| FR-ANALYTICS-001 | P1 | US-S3 | GET /analytics/overview | TC-ANL-01 |
| FR-ANALYTICS-002 | P1 | System need | GET /analytics/rules | TC-ANL-02 |
| FR-ADMIN-001 | P0 | US-A3 | GET /admin/users, POST /admin/users, PATCH /admin/users/:id, POST /auth/change-password | TC-ADM-01 |
| FR-ADMIN-002 | P1 | US-A1 | GET /rules, GET /rules/:id/versions, POST /rules/:id/versions, POST /rule-versions/:id/submit | TC-ADM-02 |
| FR-ADMIN-003 | P1 | US-A4 | GET /system/health, POST /system/tasks/:id/retry | TC-AML-02 |
| FR-AUDIT-001 | P0 | System need | None (internal) | TC-AUD-01, TC-SEC-07 |
| FR-AUDIT-002 | P1 | System need | GET /audit-events | TC-AUD-02 |
| FR-AUDIT-003 | P1 | US-S2 | POST /audit/verify | TC-AUD-03 |
| FR-SIM-001 | P1 | US-D1 | None (command line) | TC-SIM-01 |
| FR-SIM-002 | P1 | US-D1 | None (command line; results imported for coverage view) | TC-SIM-02 |
| FR-ML-001 | P2 | System need | GET /alerts/:id | TC-ML-01 |
