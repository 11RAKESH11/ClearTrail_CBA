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

{{include 04_Stage4_Product_Blueprint.md|## 3. Objectives and measures|table}}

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

{{include 04_Stage4_Product_Blueprint.md|## 4. Users and personas|table}}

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
