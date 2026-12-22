# Stage 4: Recommended Product Blueprint (D4)

**Date:** 2 December 2026. **Direction D4 approved.** Educational prototype using synthetic data only. It is not a Commonwealth Bank of Australia system, and no threshold here is a bank policy, regulatory threshold or legal advice.

**Working assumptions** (from the Stage 3 defaults): team size and deadline unknown; AI/ML not mandatory; currency INR in a fictional bank; database change only with your approval.

## 1. Product identity

| Item | Definition |
|---|---|
| Name options | **ClearTrail** (recommended), TraceLedger, EvidenceFlow. Trademark and domain availability not checked |
| Category | Educational retail banking and AML investigation platform |
| Vision | Every alert can be explained, reproduced, investigated and accounted for |
| Mission | Demonstrate the path from a banking transaction to an auditable human decision |
| Value proposition | Investigators see why activity was flagged, what evidence supports it and where the money went. Rule owners see the effect of a change before activating it |
| Positioning | For capstone evaluators and learners, a defensible prototype of monitoring and investigation, in contrast to a transaction table with a risk label |
| Fictional institution | "Demo Bank" |

**Differentiators:** (1) evidence snapshots with exact replay, (2) rule backtesting before approval, (3) fund-flow graph with bounded cycle detection, (4) four-eyes controls and tamper-evident audit, (5) a measured detection scorecard on labelled synthetic scenarios.

## 2. Problem definition

| Question | Answer |
|---|---|
| Problem | Transaction monitoring produces flags that are hard to explain, reproduce, connect and act on responsibly |
| Why it matters | Decisions that affect customers need evidence and accountability; noisy or opaque alerts waste investigator time |
| Who experiences it | Investigators, supervisors, rule owners and, indirectly, customers |
| Limits of the baseline | See [Stage 1](01_Stage1_PRD_Assessment.md): scenarios that do not alert, no counterparties, no versions, single review action |
| Solution | Correct ledger, versioned rules, evidence-backed alerts, case workflow, flow graph, backtesting |
| Expected outcome | A demonstrable, testable chain from transaction to decision. No claim of real-world detection accuracy |

## 3. Objectives and measures (prototype targets)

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

OBJ-8 mainly verifies correct implementation, because we design both generator and rules. Evasive variants must be reported separately, including those missed.

## 4. Users and personas

| Persona | Goal | Pain addressed | Prototype role |
|---|---|---|---|
| Asha, customer | Bank safely and see history | Unclear failures | CUSTOMER |
| Ravi, teller | Record simulated cash deposits and withdrawals | Cash needs a channel | TELLER |
| Meera, investigator | Decide quickly with evidence | Scores without context | INVESTIGATOR |
| Joseph, supervisor | Approve closures, restrictions and rules | No independent check | SUPERVISOR |
| Farah, rule administrator | Tune rules safely and manage staff users | Blind rule edits | ADMIN |

This expands the PRD's three roles to five so that no single person can both propose and approve (decision DEC-03).

## 5. Modules

| Module | Responsibility |
|---|---|
| Identity and access | Registration, login, sessions, roles, permissions |
| Customer and accounts | Profile, simulated KYC, accounts, restrictions, beneficiaries |
| Payments and ledger | Deposits, withdrawals, transfers, payments, history, statements |
| Monitoring engine | Rules, versions, evaluations, scoring, alert creation |
| Investigation | Alerts, cases, evidence, notes, approvals, reports |
| Network view | Flow graph and bounded pattern detection |
| Rule lab | Drafts, backtests, approval, coverage |
| Analytics | Operational and management metrics |
| Audit | Tamper-evident log and verification |
| Scenario studio | Seeded generator and scorecard (developer tool) |

## 6. Feature priority

| Priority | MoSCoW | Layer | Features |
|---|---|---|---|
| **P0 essential MVP** | Must | 1 | Registration and login; five roles; customers, accounts, beneficiaries; ledger; deposits and withdrawals (teller); transfers and simulated payments; history and CSV statement; rules R01–R03 and customer risk context; stored evaluations; deduplicated explainable alerts; assign, review and disposition; account restriction with approval; basic audit log |
| **P1 capstone depth** | Must | 2 | Versioned rules with maker-checker; cases, evidence, timeline, four-eyes closure; audit hash chain; rules R04–R07; dashboards; scenario generator and scorecard; security hardening |
| **P1 differentiators** | Should | 3 | Backtesting; replay view; flow graph; rules R08–R09; coverage matrix |
| **P2 optional** | Could | 4 | Isolation Forest advisory score; staff TOTP; in-app notifications; shadow rules; PDF export; fraud sequence signals |
| **P3 future** | Won't now | none | Sanctions and PEP screening, regulatory filing, real payment rails, real-time holds, supervised models, graph database |

### Rule catalogue (all values are editable assumptions)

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

R03 replaces the PRD's 30 points with 50. R01 keeps 40.

**Who each rule is evaluated for:** R01–R03 and R05, the initiating customer (the account holder for cash); R04 and R06, the customer whose money is going out, using that day's history; R07, any customer affected by the posting; R08, the receiver for fan-in and the sender for fan-out; R09, the customer whose transfer closes the cycle, with the others listed as related. A large incoming transfer therefore does not raise R01 against the receiver.

### Scoring and alert policy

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

**Customer risk rating** is a separate scorecard, not the alert score: declared occupation category from a fictional list (0–2), account age under 90 days (1), declared turnover above ₹10,00,000 (1), simulated-suspicious case outcome in the last 12 months (3). Total 0–1 LOW, 2–3 MEDIUM, 4 or more HIGH. An investigator may propose an override with a reason, and a supervisor decides it. Protected attributes are never inputs.

**Location risk is removed** until a trusted simulated source exists.

## 7. Action policy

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

## 8. User journeys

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

## 9. User stories

| ID | Story |
|---|---|
| US-C1 | As a customer, I want to see only my accounts and transactions so that my data stays private |
| US-C2 | As a customer, I want a repeated click not to send money twice |
| US-C3 | As a customer, I want a statement for a date range |
| US-T1 | As a teller, I want to post cash transactions with a reference so that cash activity is traceable |
| US-I1 | As an investigator, I want a prioritised queue so that urgent alerts come first |
| US-I2 | As an investigator, I want each rule's observed value and threshold so that I can justify my decision |
| US-I3 | As an investigator, I want to follow funds to related accounts |
| US-S1 | As a supervisor, I want to approve or return proposals so that no one acts alone |
| US-A1 | As a rule administrator, I want to backtest a draft so that I know its effect before activation |
| US-S2 | As a supervisor, I want to verify the audit chain so that tampering is detectable |

## 10. Navigation and scope

| Role | Navigation |
|---|---|
| Customer | Overview, Accounts, Transfer, Beneficiaries, History and statements, Profile |
| Teller | Customer lookup, Cash transaction |
| Investigator | My work, Alert queue, Cases, Customers, Network, Dashboard |
| Supervisor | Approvals, Queue, Cases, Rules, Dashboard, Audit |
| Admin | Rules, Rule lab, Staff users, System health |

**In scope:** the P0 and P1 features above. **Out of scope:** P3, real data or institutions, cryptocurrency, mobile apps, multi-currency, multi-bank, automated AML blocking, and any claim of regulatory compliance.
