# Stage 3: Product Direction Comparison

**Date:** 2 December 2026. Feature IDs refer to [Stage 2](02_Stage2_Feature_Exploration.md).
**Status:** recommendation awaiting approval. Team size, deadline and stack constraints are still unknown.

## 1. Directions

All four keep the PRD's identity: retail banking, explainable monitoring, human review and audit. All use synthetic data.

### D1. Advanced Rule-Based AML Monitoring Platform

| Aspect | Definition |
|---|---|
| Concept | The current PRD made correct and deep: ledger, versioned rules, case workflow, backtesting |
| Users | Customer, investigator, supervisor, rule administrator |
| Problem | Alerts that cannot be explained, reproduced or safely tuned |
| Features | A1–A7, A9, A10; B1–B7, B14; core F and I; J1–J4 |
| Innovation | Backtesting and replay |
| Architecture | React; Node/Express modular monolith with background evaluation worker; one database |
| Data | Own synthetic generator |
| AI/ML | None; statistical baselines only |
| Difficulty | Medium |
| Capstone fit | High and safe |
| Demo | Edit a rule, backtest, approve, see changed alerts |
| Risks | May be judged conventional; no ML or network story |
| Deliverables | Application, rule engine tests, scenario scorecard, documentation |

### D2. AI-Assisted Financial Crime Risk Intelligence Platform

| Aspect | Definition |
|---|---|
| Concept | Rules plus anomaly detection, explainability and network analytics as the centrepiece |
| Users | Investigator, risk analyst, model owner |
| Problem | Unusual behaviour that fixed rules miss |
| Features | Core banking and alerts; B1–B10; C1; E (including community detection); drift monitoring |
| Innovation | Hybrid rule, anomaly and graph indicators |
| Architecture | D1 plus Python/FastAPI scoring service and model versioning |
| Data | Richer generator; external benchmark (R5) |
| AI/ML | Isolation Forest, comparison models, attribution, evaluation harness |
| Difficulty | High |
| Capstone fit | Strong academically if the evaluation is honest |
| Demo | A case rules miss and the model ranks highly |
| Risks | Circular synthetic evaluation; weak explanations; thin banking and workflow if time runs short |
| Deliverables | Application, model service, model card, evaluation report |

### D3. Unified Banking, AML, Fraud and Investigation Platform

| Aspect | Definition |
|---|---|
| Concept | Everything in one platform |
| Users | Customer, fraud analyst, AML investigator, supervisor, administrator |
| Problem | Fragmented fraud and AML signals |
| Features | Nearly all of Stage 2, including a fraud module with device and session signals and real-time holds |
| Innovation | Shared case management across fraud and AML |
| Architecture | Multiple services, inline fraud decisions plus asynchronous AML |
| Data | Transaction, session and device simulation |
| AI/ML | Several models |
| Difficulty | Very high |
| Capstone fit | Poor unless the team is large and time is long |
| Demo | Broad but likely shallow |
| Risks | Unfinished integration, superficial modules, weak testing |
| Deliverables | Two detection stacks and a larger test burden |

### D4. Evidence-Led AML Investigation Platform (recommended)

| Aspect | Definition |
|---|---|
| Concept | Every alert is a reproducible evidence package that an investigator can explore, challenge and act on |
| Users | Customer, teller (simulated), investigator, supervisor, rule administrator |
| Problem | A score without evidence, context or accountability does not support a defensible decision |
| Features | D1 scope plus fund-flow graph with bounded cycle and fan-in/out detection (B8, B9, E) |
| Innovation | Evidence snapshots, replay, backtesting, flow graph, measured detection scorecard |
| Architecture | React; Node/Express modular monolith; evaluation worker with reliable hand-off; one database; optional isolated Python scoring job |
| Data | Own seeded generator with labelled typologies |
| AI/ML | **Optional gated stretch:** C1 only, advisory, never added to rule score |
| Difficulty | Medium to high |
| Capstone fit | High: depth with a shippable core |
| Demo | Suspicious ring → explained alert → graph → case → supervisor-approved freeze → audit verification → backtest |
| Risks | Graph UI consuming time; temptation to start ML early |
| Deliverables | Application, scorecard, graph analysis, documentation; model card only if ML passes its gate |

## 2. Comparison

Scores are team-independent judgments, 1 (weak) to 5 (strong). For effort, 5 means least effort.

| Criterion | Weight | D1 | D2 | D3 | D4 |
|---|---|---|---|---|---|
| Industry relevance | 15 | 4 | 4 | 4 | 5 |
| Technical depth | 15 | 3 | 5 | 4 | 4 |
| Innovation | 10 | 2 | 4 | 3 | 4 |
| Feasibility | 15 | 5 | 2 | 1 | 4 |
| Academic value | 10 | 3 | 5 | 3 | 4 |
| Demonstration impact | 10 | 3 | 4 | 4 | 5 |
| Development effort | 10 | 5 | 2 | 1 | 3 |
| Data availability | 5 | 5 | 2 | 2 | 4 |
| Scalability | 5 | 4 | 3 | 2 | 4 |
| Fits a limited timeline | 5 | 5 | 2 | 1 | 3 |
| **Weighted total (out of 100)** | **100** | **76** | **70** | **54** | **82** |

**Sensitivity:** with equal weights D4 (40/50) and D1 (39/50) are nearly level. If the deadline is very short, D1 wins. D4's lead depends on there being time for the graph work.

## 3. Effort estimate

These are unvalidated planning estimates. One person-week means about 20 focused hours by one student.

| Work package | Person-weeks |
|---|---|
| Foundation: repository, schema, CI, containers | 3 |
| Authentication, permissions, sessions, audit | 4 |
| Accounts, ledger, transfers, statements, customer UI | 7 |
| Rule engine, versions, evaluations, scoring | 7 |
| Alerts, cases, staff UI | 8 |
| Synthetic generator and scorecard | 3 |
| Dashboards | 3 |
| Testing, hardening, documentation, demo | 7 |
| **Shared core** | **42** |

| Direction | Composition | Total |
|---|---|---|
| D1 | Core 42 + backtesting 3 | about 45 |
| D2 | Core 42 + baselines 4 + model pipeline 10 + explainability 4 + graph analytics 8 | about 68 |
| D3 | Core 42 + backtesting 3 + graph 8 + models 14 + fraud 10 + extra banking and integration 8 | about 85 |
| D4 | Core 42 + backtesting 3 + graph 5 | about 50 |
| D4 with ML stretch | D4 + 7 | about 57 |

| Illustrative capacity (not your team) | Person-weeks | What fits |
|---|---|---|
| 5 people × 4 weeks (the PRD's plan) | 20 | None. Only a heavily cut slice |
| 5 people × 6 weeks | 30 | Reduced MVP (about 28): simple cases, no graph, no backtesting |
| 5 people × 10 weeks | 50 | D4 without ML, with no slack |
| 5 people × 12 weeks | 60 | D4 with ML stretch, thin slack |

**The PRD's four-week plan is unlikely to deliver even the shared core at this level of quality.**

## 4. Recommendation

**Choose D4,** built in layers so that it degrades safely:

| Layer | Content | Gate to start the next layer |
|---|---|---|
| 1 | Ledger, authentication, rules B1–B3, explainable alerts, simple review | Transfer concurrency and scoring scenario tests pass |
| 2 | Versioning, cases, four-eyes, audit chain, rules B4–B7 and B14 | End-to-end case journey passes |
| 3 | Backtesting, flow graph, B8–B9, scorecard | Layers 1–2 stable, with time remaining |
| 4 | Isolation Forest advisory score | Layer 3 complete, a team member owns Python, and the explanation spike succeeds |

**Why not the others:** D1 is deliverable but under-differentiated. D2 stakes the grade on a model that can only be validated against data we generate ourselves. D3 spreads effort across two products.

**What you accept with D4:** the core product ships with no trained ML model. If your mentor or rubric requires AI/ML, layer 4 must become mandatory, which adds about 7 person-weeks and requires cutting elsewhere, most likely part of layer 3.

## 5. Decisions needed before Stage 4

| ID | Question | Default assumption if unanswered |
|---|---|---|
| Q1 | Approve D4? | D4 |
| Q2 | Team size, skills and weekly hours? | Unknown; the final roadmap will be capacity-based |
| Q3 | Submission date? | Unknown |
| Q4 | Is AI/ML mandatory? | No; gated stretch |
| Q5 | Is MongoDB mandated, or may Stage 5 choose PostgreSQL if justified? | Open to evaluation; no change without your approval |
| Q6 | Currency and setting? | INR in a fictional bank, with all thresholds labelled as assumptions |
