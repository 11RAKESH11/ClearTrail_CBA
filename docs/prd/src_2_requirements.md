# 15. Functional Requirements

Priority: **P0** essential MVP (layer 1), **P1** capstone depth and differentiators (layers 2 and 3), **P2** optional. API paths are relative to `/api/v1`. Test identifiers are defined in the Testing Strategy.

## 15.1 Authentication and access

```req
FR-AUTH-001 | Customer registration | P0 | Public visitor
Description: Create a customer user, profile and first savings account.
Preconditions: None.
Trigger: Visitor submits the registration form.
Behaviour: Creates user with role CUSTOMER, profile with KYC status DECLARED, a savings account with zero balance and an initial risk rating.
Rules: BR-01, BR-02. The response is the same neutral message whether or not the email already exists.
Validation: Email format; password per BR-03; name 2–100 characters; synthetic phone 10 digits; occupation code from the fictional list; declared monthly turnover 0 or more.
Failure: 400 with field errors; 429 when throttled. No partial records.
Acceptance: Given a new email, when valid details are submitted, then user, profile and account are created together. | Given an existing email, when registration is submitted, then the response is indistinguishable and no record changes. | Given a request containing a role field, when processed, then the role is ignored and CUSTOMER is assigned.
Depends: None.
API: POST /auth/register
Tests: TC-AUTH-01, TC-SEC-02
```

```req
FR-AUTH-002 | Sign in and throttling | P0 | All users
Description: Authenticate and issue tokens.
Preconditions: Active user.
Trigger: Credentials submitted.
Behaviour: Issues a 15-minute access token and a rotating refresh token cookie; records the login event.
Rules: BR-04. Errors never reveal whether the email exists.
Validation: Email and password required; password length capped before hashing.
Failure: 401 generic message; 429 after the failure limit.
Acceptance: Given valid credentials, when submitted, then a session is created. | Given 5 failures within 15 minutes, when another attempt is made, then it is refused with 429 even if the password is correct.
Depends: FR-AUTH-001, FR-ADMIN-001.
API: POST /auth/login
Tests: TC-AUTH-02, TC-AUTH-03
```

```req
FR-AUTH-003 | Session refresh and logout | P0 | All users
Description: Rotate refresh tokens and revoke sessions.
Preconditions: Valid refresh cookie.
Trigger: Access token expiry, page reload or logout.
Behaviour: Refresh returns new tokens and invalidates the old refresh token. Logout revokes the session. The absolute session life is 8 hours.
Rules: BR-05. Reuse of a rotated token revokes the whole session family.
Validation: Token hash must match an unexpired, unrevoked session.
Failure: 401 and the client returns to sign in.
Acceptance: Given a rotated refresh token, when it is presented again, then every session in its family is revoked. | Given logout, when refresh is attempted, then 401 is returned.
Depends: FR-AUTH-002.
API: POST /auth/refresh, POST /auth/logout, GET /me
Tests: TC-AUTH-04, TC-SEC-06
```

```req
FR-AUTH-004 | Permission and ownership enforcement | P0 | System
Description: Enforce role permissions and object ownership on every route.
Preconditions: Route has a declared permission.
Trigger: Any authenticated request.
Behaviour: Default deny. Checks permission, then ownership, then serialises with a role-specific schema.
Rules: BR-06, BR-07.
Validation: Identifiers must be well formed.
Failure: 401 unauthenticated; 403 wrong role; 404 for objects the caller does not own.
Acceptance: Given customer A, when requesting customer B's account, then 404 is returned and nothing is disclosed. | Given any role and route pair outside the permission matrix, then access is refused. | Given a customer or teller response, then it contains no risk, alert or case field.
Depends: FR-AUTH-002.
API: All protected routes
Tests: TC-SEC-01, TC-SEC-02, TC-SEC-03
```

## 15.2 Customers and accounts

```req
FR-BANK-001 | Open additional account | P0 | Customer, Teller
Description: Open a savings or current account.
Preconditions: Customer profile exists.
Trigger: Open account action.
Behaviour: Creates an account with a unique number and zero balance.
Rules: BR-08.
Validation: Type is SAVINGS or CURRENT; teller must supply the customer.
Failure: 422 when the account limit is reached.
Acceptance: Given fewer than 5 accounts, when a valid type is requested, then a new account appears. | Given 5 accounts, then the request is rejected with 422.
Depends: FR-AUTH-004.
API: POST /accounts
Tests: TC-BANK-01
```

```req
FR-BANK-002 | View accounts and balances | P0 | Customer, Investigator, Supervisor
Description: Show permitted accounts, balances and restriction state.
Preconditions: Authenticated.
Trigger: Overview or account page.
Behaviour: Customers see their own accounts. Staff see detail for investigation.
Rules: BR-07. A restriction is described neutrally to the customer.
Validation: Account identifier.
Failure: 404.
Acceptance: Given a restricted account, when its owner views it, then the text states it is restricted and to contact the bank, with no reason.
Depends: FR-AUTH-004.
API: GET /accounts, GET /accounts/:id
Tests: TC-BANK-02, TC-SEC-03
```

```req
FR-BANK-003 | Customer profile | P0 | Customer, Teller, Investigator, Supervisor
Description: Show profile data according to role.
Preconditions: Profile exists.
Trigger: Profile or customer page.
Behaviour: Returns profile and accounts. Risk rating and history only for investigator and supervisor.
Rules: BR-07.
Validation: Identifier.
Failure: 404.
Acceptance: Given a teller, when viewing a customer, then no risk data is returned. | Given an investigator, then rating, factors and history are shown.
Depends: FR-AUTH-004, FR-RISK-003.
API: GET /customers/:id, GET /customers/:id/risk
Tests: TC-BANK-03, TC-SEC-03
```

```req
FR-BANK-004 | Beneficiaries | P0 | Customer
Description: Add, list and remove payees.
Preconditions: Authenticated customer.
Trigger: Beneficiary page.
Behaviour: Stores payee name, account number and fictional bank code. Removal does not alter past transactions.
Rules: BR-09.
Validation: Internal bank code requires an existing account; name 2–100 characters; number 8–18 digits.
Failure: 409 duplicate; 422 unknown internal account or own source account.
Acceptance: Given a valid payee, when saved, then it can be selected for transfer. | Given a duplicate, then 409 is returned.
Depends: FR-AUTH-004.
API: GET /beneficiaries, POST /beneficiaries, DELETE /beneficiaries/:id
Tests: TC-BANK-04
```

```req
FR-BANK-005 | Staff customer search | P0 | Teller, Investigator, Supervisor
Description: Find customers by name, account number or rating.
Preconditions: Staff role.
Trigger: Search.
Behaviour: Paged results with masked account numbers. Rating filter and column hidden from tellers.
Rules: BR-07. Searches by investigators are audited.
Validation: Query 2–100 characters; page size up to 100.
Failure: 400; 403 for customers.
Acceptance: Given a teller, when searching, then results show no rating and a rating filter is refused.
Depends: FR-AUTH-004.
API: GET /customers
Tests: TC-BANK-05, TC-SEC-01
```

## 15.3 Transactions

```req
FR-TXN-001 | Transfer and payment | P0 | Customer
Description: Move money to an own account, an internal beneficiary or a simulated external payee.
Preconditions: Owned source account; sufficient balance; no outgoing restriction.
Trigger: Confirmed transfer.
Behaviour: Atomically posts the transaction, two balancing ledger entries, balances, evaluation tasks, audit event and idempotency result.
Rules: BR-10 to BR-14.
Validation: Integer paise from 1 to the per-transaction maximum; source differs from target; purpose code from the allowed list (PAYROLL is not selectable).
Failure: 422 with reason code INSUFFICIENT_FUNDS, RESTRICTED or LIMIT; a restricted recipient yields the neutral code PAYMENT_NOT_COMPLETED. Nothing is posted.
Acceptance: Given balance ₹5,000, when transferring ₹6,000, then 422 and balances unchanged. | Given a valid transfer, then source debit equals target credit and a receipt is returned without AML data. | Given a database failure mid-posting, then no partial record remains.
Depends: FR-BANK-004.
API: POST /transfers
Tests: TC-TXN-01, TC-TXN-02, TC-TXN-05
```

```req
FR-TXN-002 | Teller cash deposit and withdrawal | P0 | Teller
Description: Simulate cash at a counter.
Preconditions: Teller role; account open.
Trigger: Cash form submitted.
Behaviour: Posts against the internal cash account with a unique reference.
Rules: BR-10 to BR-14.
Validation: Kind DEPOSIT or WITHDRAWAL; amount; reference 4–40 characters.
Failure: 422 insufficient funds or restriction; 409 duplicate key with different body.
Acceptance: Given a debit-frozen account, when a deposit is posted, then it succeeds; when a withdrawal is posted, then it is rejected. | Given a fully frozen account, then both are rejected.
Depends: FR-AUTH-004.
API: POST /cash-transactions
Tests: TC-TXN-03
```

```req
FR-TXN-003 | Idempotent submission | P0 | System
Description: Prevent duplicate posting.
Preconditions: Money-moving request.
Trigger: Request with an Idempotency-Key.
Behaviour: Same user, key and body returns the stored response.
Rules: BR-12.
Validation: Key is a UUID and is required.
Failure: 400 missing key; 409 same key with a different body.
Acceptance: Given 20 concurrent identical requests, then exactly one transaction exists and all successful responses carry its identifier.
Depends: FR-TXN-001.
API: POST /transfers, POST /cash-transactions
Tests: TC-TXN-04
```

```req
FR-TXN-004 | Concurrency safety | P0 | System
Description: Keep balances correct under parallel postings.
Preconditions: Concurrent requests.
Trigger: Posting.
Behaviour: Locks customers then accounts in identifier order; assigns a per-customer sequence.
Rules: BR-11, BR-13.
Validation: Balance is checked after the lock is held.
Failure: Retry on serialisation or deadlock errors up to 3 times, then 500 with nothing posted.
Acceptance: Given 100 concurrent transfers that exceed the balance in total, then no customer balance is negative and the ledger reconciles to zero difference.
Depends: FR-TXN-001.
API: POST /transfers, POST /cash-transactions
Tests: TC-TXN-06
```

```req
FR-TXN-005 | Transaction history and search | P0 | Customer, Teller, Investigator, Supervisor
Description: List and inspect transactions.
Preconditions: Permission for the account or transaction.
Trigger: History or search page.
Behaviour: Filters by date, type and amount; paged; newest first. Staff search spans accounts.
Rules: BR-07. A teller may open only transactions they posted.
Validation: From not after to; page size up to 100.
Failure: 400; 404.
Acceptance: Given a date filter, then only transactions within the inclusive IST dates appear. | Given a customer viewing history, then no AML field is present.
Depends: FR-TXN-001.
API: GET /accounts/:id/transactions, GET /transactions, GET /transactions/:id
Tests: TC-TXN-07, TC-SEC-03
```

```req
FR-TXN-006 | Statement download | P0 | Customer, Investigator, Supervisor
Description: Export a CSV statement.
Preconditions: Permission for the account.
Trigger: Download request.
Behaviour: Opening balance, entries with running balance, closing balance.
Rules: BR-07.
Validation: Range of at most 366 days; cells beginning with a formula character are neutralised.
Failure: 400 invalid range.
Acceptance: Given a period, then opening balance plus entries equals closing balance. | Given a payee name beginning with "=", then the exported cell is inert text.
Depends: FR-TXN-005.
API: GET /accounts/:id/statement
Tests: TC-TXN-08, TC-SEC-05
```

## 15.4 Monitoring engine

```req
FR-AML-001 | Evaluate every posted transaction | P0 | System
Description: Evaluate each posted transaction for every affected customer.
Preconditions: Task committed with the posting.
Trigger: Worker claims a pending task.
Behaviour: Loads active rule versions and history up to the task sequence, evaluates, saves results and any alert in one database transaction.
Rules: BR-15, BR-16.
Validation: Parameters conform to the rule type schema.
Failure: Rollback, backoff and retry; FAILED after 5 attempts and shown in system health.
Acceptance: Given the worker is stopped while postings continue, when it restarts, then every transaction is evaluated exactly once per affected customer. | Given a rule raising an error, then no partial evaluation is saved.
Depends: FR-TXN-001.
API: GET /system/health
Tests: TC-AML-01, TC-AML-02
```

```req
FR-AML-002 | Core rules: high value, frequency, structuring | P0 | System
Description: Implement R01, R02 and R03 as specified in the Detection Engine.
Preconditions: Active versions seeded.
Trigger: Evaluation.
Behaviour: Records matched flag, observed values, thresholds and contributing transactions for every enabled applicable rule.
Rules: BR-16, BR-17.
Validation: Boundary values exactly as in the rule catalogue.
Failure: As FR-AML-001.
Acceptance: Given ₹10,00,000.00, then R01 does not match; given ₹10,00,000.01, then it matches. | Given 5 qualifying transactions in 10 minutes, then R02 does not match; the 6th matches. | Given a third in-band amount within 7 days, then R03 matches.
Depends: FR-AML-001.
API: None (engine)
Tests: TC-AML-03, TC-AML-04, TC-AML-05
```

```req
FR-AML-003 | Behavioural rules | P1 | System
Description: Implement R04 pass-through, R05 dormant reactivation, R06 baseline deviation and R07 profile mismatch.
Preconditions: Sufficient history where the rule requires it.
Trigger: Evaluation.
Behaviour: As FR-AML-002. R06 reports "insufficient history" and does not match below its minimum.
Rules: BR-16, BR-18.
Validation: Parameter schemas.
Failure: As FR-AML-001.
Acceptance: Given fewer than 20 active days, then R06 does not match and says why. | Given a PAYROLL credit, then R04 ignores it. | Given 179 idle days, then R05 does not match; given 180, it can.
Depends: FR-AML-002.
API: None (engine)
Tests: TC-AML-06, TC-AML-07
```

```req
FR-AML-004 | Network rules | P1 | System
Description: Implement R08 fan-in or fan-out and R09 circular flow.
Preconditions: Counterparty data.
Trigger: Evaluation.
Behaviour: Bounded searches; the cycle path is stored as contributing transactions in order.
Rules: BR-19.
Validation: Cycle length 3–5; window 7 days.
Failure: If the search bound is exceeded the result is marked truncated and the task still completes.
Acceptance: Given A to B ₹5,00,000, B to C ₹4,50,000, C to A ₹4,20,000 in order within 7 days, then R09 matches for C. | Given the same amounts out of time order, then it does not match.
Depends: FR-AML-002.
API: None (engine)
Tests: TC-AML-08, TC-AML-09
```

```req
FR-AML-005 | Alert creation and deduplication | P0 | System
Description: Create or extend alerts.
Preconditions: Evaluation requires an alert.
Trigger: Evaluation saved.
Behaviour: Attaches to the customer's non-closed alert active within 7 days, otherwise creates one. Alert holds the highest score and level and the union of rules.
Rules: BR-20, BR-21.
Validation: One evaluation links to at most one alert.
Failure: Rolls back with the evaluation.
Acceptance: Given ten alerting transactions in an hour, then one alert holds ten evaluations. | Given an alert awaiting approval, when new evidence attaches, then the request is cancelled and the alert returns to IN_REVIEW. | Given a closed alert, then new activity creates a new alert linked to it.
Depends: FR-AML-001, FR-RISK-001.
API: GET /alerts
Tests: TC-AML-10, TC-AML-11
```

```req
FR-AML-006 | Disabled rules | P1 | System
Description: A disabled rule version does not evaluate new transactions.
Preconditions: Approved version with enabled false.
Trigger: Evaluation after activation.
Behaviour: The rule is omitted; the stored rule set shows it was disabled. Past evaluations are unchanged.
Rules: BR-22.
Validation: None.
Failure: None.
Acceptance: Given R02 disabled by approval, when a burst is posted, then no R02 result exists and earlier R02 alerts remain.
Depends: FR-ADMIN-002.
API: None (engine)
Tests: TC-AML-12
```

## 15.5 Risk scoring and explanation

```req
FR-RISK-001 | Score and level | P0 | System
Description: Calculate score, level and alert requirement.
Preconditions: Rule results.
Trigger: Evaluation.
Behaviour: Applies the policy in the Risk Scoring Framework and stores raw points, capped score, context points and floor.
Rules: BR-23, BR-24.
Validation: Integers; score 0–100.
Failure: As FR-AML-001.
Acceptance: Given raw points of 130, then score is 100 and raw points 130 is retained. | Given no matched rule, then score is 0 regardless of customer rating. | Every row of the scoring scenario table passes.
Depends: FR-AML-002.
API: None (engine)
Tests: TC-RISK-01
```

```req
FR-RISK-002 | Alert explanation | P0 | Investigator, Supervisor
Description: Show why an alert exists.
Preconditions: Alert exists.
Trigger: Alert detail opened.
Behaviour: Shows per-rule version, observed value, threshold, points, floor effect, contributing transactions, customer rating at evaluation and the rule's checklist. Access is audited.
Rules: BR-25.
Validation: Identifier.
Failure: 404.
Acceptance: Given any alert, then every displayed point is traceable to a stored rule result or context value and their sum equals raw points.
Depends: FR-AML-005.
API: GET /alerts/:id
Tests: TC-RISK-02
```

```req
FR-RISK-003 | Customer risk rating and override | P0 | System, Investigator, Supervisor
Description: Maintain a transparent customer rating. Computed rating is P0; override and history screen are P1.
Preconditions: Profile exists.
Trigger: Registration, profile change, case closure, daily recalculation or approved override.
Behaviour: Stores rating, factors and source as history.
Rules: BR-26.
Validation: Override rating and reason of 10–1000 characters.
Failure: 409 when an override request is already pending.
Acceptance: Given factor total 4, then rating is HIGH. | Given an override proposed by an investigator, then it applies only after a supervisor approves.
Depends: FR-CASE-006.
API: POST /customers/:id/risk-override
Tests: TC-RISK-03
```

```req
FR-RISK-004 | Evaluation replay | P1 | Investigator, Supervisor
Description: Reproduce a stored evaluation.
Preconditions: Alert with evaluations.
Trigger: Replay action.
Behaviour: Reruns stored versions, context and sequence range without writing; reports match or differences.
Rules: BR-27.
Validation: Identifier.
Failure: A mismatch is reported and audited, never auto-corrected.
Acceptance: Given rules changed after the alert, when replayed, then the original result is reproduced.
Depends: FR-RISK-002.
API: GET /alerts/:id/replay
Tests: TC-RISK-04
```

## 15.6 Investigation and case management

```req
FR-CASE-001 | Alert queue | P0 | Investigator, Supervisor
Description: List and filter alerts.
Preconditions: Staff role.
Trigger: Queue opened.
Behaviour: Default order: level, then score, then oldest. Filters: status, level, rule, assignee, customer, dates.
Rules: BR-28.
Validation: Known filter values.
Failure: 400.
Acceptance: Given mixed alerts, then CRITICAL precede HIGH and older precede newer at equal level and score.
Depends: FR-AML-005.
API: GET /alerts
Tests: TC-CASE-01
```

```req
FR-CASE-002 | Assignment | P0 | Investigator, Supervisor
Description: Claim or assign an alert.
Preconditions: Alert is not closed.
Trigger: Claim or assign.
Behaviour: Sets assignee and moves NEW to IN_REVIEW.
Rules: BR-29.
Validation: Version required; assignee must be an active investigator.
Failure: 409 stale version or already claimed; 403 investigator assigning another person.
Acceptance: Given two investigators claiming together, then one succeeds and one receives 409.
Depends: FR-CASE-001.
API: POST /alerts/:id/assign
Tests: TC-CASE-02
```

```req
FR-CASE-003 | Alert disposition | P0 | Assigned investigator
Description: Close an alert with a reason.
Preconditions: Alert IN_REVIEW and assigned to caller.
Trigger: Disposition submitted.
Behaviour: LOW or MEDIUM closes immediately. HIGH or CRITICAL creates an approval request.
Rules: BR-30.
Validation: FALSE_POSITIVE or INCONCLUSIVE; rationale 20–2000 characters; version.
Failure: 403 not assignee; 409 stale.
Acceptance: Given a HIGH alert, when closure is proposed, then status is PENDING_APPROVAL. | Given an empty rationale, then 400.
Depends: FR-CASE-002, FR-CASE-006.
API: POST /alerts/:id/disposition
Tests: TC-CASE-03
```

```req
FR-CASE-004 | Case creation and grouping | P1 | Investigator, Supervisor
Description: Group a customer's alerts into a case.
Preconditions: Alerts are IN_REVIEW and belong to one customer.
Trigger: Escalate.
Behaviour: Creates a numbered case, sets alerts ESCALATED and records the timeline.
Rules: BR-31.
Validation: At least one alert; summary 20–2000 characters.
Failure: 409 alert already in a case; 422 mixed customers.
Acceptance: Given two alerts of one customer, when escalated, then both link to one case.
Depends: FR-CASE-002.
API: GET /cases, POST /cases, GET /cases/:id, POST /cases/:id/alerts
Tests: TC-CASE-04
```

```req
FR-CASE-005 | Notes, evidence and timeline | P1 | Investigator, Supervisor
Description: Record the investigation.
Preconditions: Case not closed.
Trigger: Note or pin.
Behaviour: Append-only notes; evidence stores a snapshot and its SHA-256; timeline orders all events.
Rules: BR-32.
Validation: Note 1–4000 characters; source type transaction, evaluation or network view.
Failure: 422 closed case; 403 non-owner pinning.
Acceptance: Given pinned evidence, when the source view changes later, then the snapshot and hash are unchanged.
Depends: FR-CASE-004.
API: POST /cases/:id/notes, POST /cases/:id/evidence
Tests: TC-CASE-05
```

```req
FR-CASE-006 | Approvals and case closure | P0 | Investigator, Supervisor
Description: Four-eyes decisions for alert closure, case closure, restrictions, rule versions and rating overrides. Alert closure and restriction approvals are P0.
Preconditions: Pending request.
Trigger: Request or decision.
Behaviour: Approval applies the change atomically; return restores the prior state with a reason.
Rules: BR-33, BR-34.
Validation: Decision APPROVE or RETURN; reason required on return; version.
Failure: 403 self-decision; 409 already decided or target changed.
Acceptance: Given a requester who is also a supervisor, when they decide their own request, then 403. | Given an approved case closure, then the case and its alerts are CLOSED with mapped dispositions.
Depends: FR-AUTH-004.
API: GET /approvals, POST /approvals/:id/decision, POST /cases/:id/closure
Tests: TC-CASE-06, TC-CASE-07
```

```req
FR-CASE-007 | Account restriction | P0 | Investigator, Supervisor
Description: Request debit freeze, full freeze or removal.
Preconditions: Open customer account.
Trigger: Restriction request.
Behaviour: On approval changes the account state and audits it. Takes effect for postings that lock the account afterwards.
Rules: BR-35.
Validation: Target NONE, DEBIT or FULL; reason 20–1000 characters.
Failure: 409 pending request or no change.
Acceptance: Given an approved debit freeze, then outgoing transfers are rejected and incoming credits succeed. | Given only a request, then the account behaves as before.
Depends: FR-CASE-006.
API: POST /accounts/:id/restriction-requests
Tests: TC-CASE-08
```

```req
FR-CASE-008 | Case report | P1 | Investigator, Supervisor
Description: Produce an investigation summary.
Preconditions: Case exists.
Trigger: Report request.
Behaviour: Assembles facts, timeline, evidence hashes and decisions from stored data using a template.
Rules: BR-36.
Validation: Identifier.
Failure: 404.
Acceptance: Given a report, then every page states it is a simulation and not a regulatory filing.
Depends: FR-CASE-005.
API: GET /cases/:id/report
Tests: TC-CASE-09
```

## 15.7 Network analysis and rule lab

```req
FR-NET-001 | Fund-flow graph | P1 | Investigator, Supervisor
Description: Explore money movement around an account.
Preconditions: Account has transfers.
Trigger: Open network view.
Behaviour: Nodes are accounts; edges aggregate count, total and first and last time. Shared beneficiary and phone links are drawn distinctly. Cycle paths from R09 are highlighted.
Rules: BR-19, BR-37.
Validation: Depth 1–3; range up to 90 days; at most 150 nodes.
Failure: Returns a truncated flag and asks the user to narrow filters.
Acceptance: Given the demonstration ring, then the three accounts and directed edges appear with amounts matching the ledger. | Given more than 150 nodes, then truncation is stated.
Depends: FR-TXN-005.
API: GET /network/accounts/:id
Tests: TC-NET-01
```

```req
FR-LAB-001 | Rule backtesting | P1 | Admin, Supervisor
Description: Compare draft rules with active rules over history.
Preconditions: Draft or pending versions.
Trigger: Run backtest.
Behaviour: Runs in the worker; reports alerts added, removed and unchanged, and per-rule match counts.
Rules: BR-38.
Validation: At most 90 days and 100,000 transactions.
Failure: 422 over limit; run marked FAILED with a message.
Acceptance: Given a backtest, then no alert, evaluation or customer record is created or changed. | Given a draft identical to active, then no differences are reported.
Depends: FR-ADMIN-002.
API: GET /backtests, POST /backtests, GET /backtests/:id
Tests: TC-LAB-01
```

```req
FR-LAB-002 | Rule coverage view | P1 | Admin, Supervisor
Description: Show which synthetic typologies each rule covers and where gaps remain.
Preconditions: Scorecard run exists.
Trigger: Coverage page.
Behaviour: Matrix of typology by rule with detected and missed counts, labelled synthetic.
Rules: BR-39.
Validation: None.
Failure: Empty state when no scorecard exists.
Acceptance: Given a typology no rule detects, then it is shown as a gap.
Depends: FR-SIM-002.
API: GET /analytics/coverage
Tests: TC-LAB-02
```

## 15.8 Analytics, administration, audit and tooling

```req
FR-ANALYTICS-001 | Operations overview | P1 | Investigator, Supervisor
Description: Show KPIs and trends as defined in Dashboard Requirements.
Preconditions: Staff role.
Trigger: Dashboard opened or period changed.
Behaviour: Values computed from persisted data; each tile links to the underlying list.
Rules: BR-40.
Validation: Period up to 366 days; scope all or mine.
Failure: Per-tile error state; no stale values presented as current.
Acceptance: Given the fixture dataset, then every KPI equals its hand-calculated value. | Given no data, then a "no data" state, not zero percent, is shown for ratios.
Depends: FR-CASE-003.
API: GET /analytics/overview
Tests: TC-ANL-01
```

```req
FR-ANALYTICS-002 | Rule productivity | P1 | Supervisor, Admin
Description: Report alerts and outcomes per rule.
Preconditions: Dispositioned alerts.
Trigger: Rules analytics opened.
Behaviour: Alerts, dispositioned count, suspicious share and false-positive share per rule and version.
Rules: BR-40.
Validation: Period.
Failure: Ratios with zero denominators show "not available".
Acceptance: Given an alert with two rules, then it counts once for each rule and the view says counts overlap.
Depends: FR-CASE-006.
API: GET /analytics/rules
Tests: TC-ANL-02
```

```req
FR-ADMIN-001 | Staff user management | P0 | Admin
Description: Create, list and disable staff users.
Preconditions: Seeded first admin and supervisor.
Trigger: Admin action.
Behaviour: Creates a user with one staff role and a one-time initial password that must be changed. Disabling revokes sessions.
Rules: BR-02, BR-41.
Validation: Unique email; role TELLER, INVESTIGATOR, SUPERVISOR or ADMIN.
Failure: 409 duplicate; 409 disabling oneself or the last active supervisor or admin.
Acceptance: Given a disabled user, then their refresh fails immediately and their access token is refused.
Depends: FR-AUTH-004.
API: GET /admin/users, POST /admin/users, PATCH /admin/users/:id, POST /auth/change-password
Tests: TC-ADM-01
```

```req
FR-ADMIN-002 | Rule configuration with maker-checker | P1 | Admin, Supervisor
Description: Change or disable rules without code changes.
Preconditions: Rule type exists.
Trigger: New version saved and submitted.
Behaviour: Creates an immutable draft; submission requests approval; approval activates it and retires the previous version.
Rules: BR-22, BR-33, BR-42.
Validation: Parameters against type schema; points 0–100; floor and policy values; baseVersion.
Failure: 400 invalid; 409 based on an outdated version.
Acceptance: Given an approved change, then subsequent evaluations use it without redeployment. | Given the author as approver, then 403.
Depends: FR-CASE-006.
API: GET /rules, GET /rules/:id/versions, POST /rules/:id/versions, POST /rule-versions/:id/submit
Tests: TC-ADM-02
```

```req
FR-ADMIN-003 | System health and retry | P1 | Admin
Description: See evaluation backlog and recover failures.
Preconditions: Admin role.
Trigger: Health page or retry.
Behaviour: Shows queue depth, oldest pending age and failed tasks; retry resets a failed task.
Rules: BR-15.
Validation: Task must be FAILED.
Failure: 409 otherwise.
Acceptance: Given a failed task whose cause is fixed, when retried, then one evaluation is produced.
Depends: FR-AML-001.
API: GET /system/health, POST /system/tasks/:id/retry
Tests: TC-AML-02
```

```req
FR-AUDIT-001 | Audit recording | P0 | System
Description: Record security and business events.
Preconditions: Auditable action.
Trigger: Events listed in Logging, Monitoring and Auditability.
Behaviour: Writes actor, action, resource, time, request identifier and safe metadata in the same database transaction as the change.
Rules: BR-43.
Validation: No passwords, tokens or full account numbers.
Failure: If the audit write fails, the action fails.
Acceptance: Given each privileged action in the test list, then exactly one matching event exists.
Depends: None.
API: None (internal)
Tests: TC-AUD-01, TC-SEC-07
```

```req
FR-AUDIT-002 | Audit viewing | P1 | Supervisor
Description: Search audit events.
Preconditions: Supervisor role.
Trigger: Audit page.
Behaviour: Paged list filtered by actor, action, resource and date.
Rules: BR-43.
Validation: Filters.
Failure: 403 other roles.
Acceptance: Given an investigator, then access is refused.
Depends: FR-AUDIT-001.
API: GET /audit-events
Tests: TC-AUD-02
```

```req
FR-AUDIT-003 | Audit chain verification | P1 | Supervisor
Description: Detect modification or gaps.
Preconditions: Hash chain.
Trigger: Verify action.
Behaviour: Recomputes the chain, compares with the externally exported head hash when supplied and reports the first bad sequence.
Rules: BR-44.
Validation: None.
Failure: A failed verification is prominently shown and logged.
Acceptance: Given a row altered directly in the database, then verification reports its sequence. | Given tail rows deleted and an earlier exported head, then verification fails.
Depends: FR-AUDIT-001.
API: POST /audit/verify
Tests: TC-AUD-03
```

```req
FR-SIM-001 | Synthetic scenario generator | P1 | Developer
Description: Produce reproducible customers, history and labelled scenarios.
Preconditions: Empty or reset demonstration database.
Trigger: Command line run with a seed.
Behaviour: Loads data through a seed-only loader; labels are written to a separate file that the application never reads.
Rules: BR-45.
Validation: Seed, volumes and scenario mix.
Failure: Aborts without partial load.
Acceptance: Given the same seed and version, then generated data and labels are identical.
Depends: FR-TXN-001.
API: None (command line)
Tests: TC-SIM-01
```

```req
FR-SIM-002 | Detection scorecard | P1 | Developer
Description: Compare alerts with generator labels.
Preconditions: Generated data fully evaluated.
Trigger: Scorecard run.
Behaviour: Reports recall by typology and variant, share of normal customers alerted, precision and evaluation latency.
Rules: BR-39, BR-45.
Validation: Labels match the dataset version.
Failure: Refuses to run with a non-empty queue.
Acceptance: Given a run, then missed evasive variants are listed, not omitted.
Depends: FR-SIM-001.
API: None (command line; results imported for coverage view)
Tests: TC-SIM-02
```

```req
FR-ML-001 | Advisory anomaly score (optional) | P2 | Investigator
Description: Show an Isolation Forest percentile per customer-day.
Preconditions: Entry gate passed.
Trigger: Scheduled batch.
Behaviour: Writes percentile and contributing features; shown separately and usable as a queue sort.
Rules: BR-46.
Validation: Feature schema and model version match.
Failure: Batch failure leaves rules and banking unaffected and shows score as unavailable.
Acceptance: Given the scorer is disabled, then rule scores and alerts are identical to when it is enabled.
Depends: FR-SIM-001.
API: GET /alerts/:id
Tests: TC-ML-01
```

# 16. Feature Prioritisation

{{include 04_Stage4_Product_Blueprint.md|## 6. Feature priority|table}}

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
