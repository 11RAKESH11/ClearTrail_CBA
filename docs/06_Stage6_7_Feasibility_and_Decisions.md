# Stage 6: Implementation Feasibility, and Stage 7: Decision Review

**Date:** 2 December 2026. Estimates are unvalidated planning figures. One person-week is about 20 focused hours by one student.

## Stage 6: Feasibility

### 1. Revised effort

Bottom-up estimating from the Stage 5 design gives **about 62 person-weeks for D4, not the 50 quoted in Stage 3.** The earlier figure under-counted foundation work, the approval and case workflow, and testing, security and documentation.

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

### 2. Phase plan

| Phase | Deliverables | Depends on | Main risk | Done when |
|---|---|---|---|---|
| 1 | Approved PRD, API contract, backlog | Stage 7 decisions | Late scope change | Sign-off |
| 2 | Repository, CI, migrations, Compose | 1 | Tooling time | Clean checkout runs with one command |
| 3 | Login, sessions, permissions | 2 | Token handling errors | Role and ownership matrix passes |
| 4 | Ledger, transfers, cash, statements | 3 | Concurrency bugs | Concurrent and duplicate tests reconcile to zero |
| 5 | Evaluator, rules, versions, worker | 4 | Window boundary errors | Boundary tests pass for each rule |
| 6 | Scoring, floors, risk scorecard | 5 | Miscalibration | Stage 4 scenario table passes |
| 7 | Queue, detail, disposition, dedup, restriction requests with approval | 6 | Alert floods | Burst produces one alert; journey J-09 passes |
| 8 | Cases, evidence, case closure approvals | 7 | State machine gaps | Journeys J-07 and J-08 pass |
| 10 | Metrics and dashboards | 7, 8 | Wrong definitions | Values match hand-calculated fixtures |
| Generator | Seeded data, labels, scorecard | 5 | Unrealistic data | Reproducible from a seed |
| 11 | Hardening, audit chain verification | 8 | Left too late | Security checklist passes |
| Layer 3 | Backtest, replay view, graph, R08–R09 | Layers 1–2 | Graph UI overrun | Demo ring detected and displayed |
| 9 (stretch) | Features, model, evaluation, model card | Layer 3, gates | Weak results | Release gate decision recorded |
| 12–14 | End-to-end tests, deployment, documents, rehearsal | All | Compression at the end | Two clean rehearsals |

### 3. Milestones

| Milestone | Share of schedule (guide) | Evidence |
|---|---|---|
| M1 Foundations | 25% | Login and a correct transfer |
| M2 First explained alert | 50% | Layer 1 end to end |
| M3 Investigation complete | 75% | Four-eyes case closure, scorecard |
| M4 Differentiators, then freeze | 90% | Graph and backtest |
| M5 Submission | 100% | Rehearsed demo, final documents |

**Cut rule:** if M2 is missed, drop layer 3. If M3 is missed, drop dashboards beyond one overview and rules R06–R07.

### 4. Workstreams

| Workstream | Scope | Skills |
|---|---|---|
| W1 Platform and security | Foundation, auth, audit, CI, deployment | Node, security |
| W2 Banking and ledger | Accounts, posting, statements | SQL, concurrency |
| W3 Monitoring | Engine, rules, scoring, backtest, generator | TypeScript, testing |
| W4 Investigation backend and network | Alerts, cases, approvals, graph queries | SQL, state machines |
| W5 Frontend | All interfaces and dashboards | React, accessibility |
| W6 Quality and documentation (shared) | Test strategy, demo, reports | All |

With four people merge W1 with W2 and share W6. Optional ML needs a named Python owner.

### 5. Data requirements

| Need | Source | Volume (prototype) |
|---|---|---|
| Customers and accounts | Seeded generator | 500 customers, about 800 accounts |
| History | Seeded generator | 6 months, about 100,000 transactions |
| Normal behaviour | Salary, rent, bills, routine transfers, plus innocent look-alikes (one large purchase, busy merchant) | Majority |
| Suspicious scenarios | One generator per rule, including evasive variants | At least 20 instances per typology |
| External benchmark (stretch only) | IBM synthetic data, subject to licence review | Separate experiment |

### 6. Risk register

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

### 7. Verdict

D4 is feasible **only with about 75 person-weeks of capacity including contingency.** Layers 1–2 (about 65) already make a strong capstone without the graph or backtesting. Layer 1 alone (about 39) is a correct, working MVP.

## Stage 7: Decision review

### Decisions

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

### Open questions that change the final PRD

1. How many people are on the team, with what skills and weekly hours?
2. What is the submission date?
3. Does your mentor require MongoDB, or an AI/ML component?

### If you do not answer

Stage 8 will record DEC-01 to DEC-07 and DEC-11 as accepted **only if you approve them**, keep DEC-08 to DEC-10 as labelled assumptions, and write a capacity-based roadmap with no invented team or dates.

### Not yet verified

- Mermaid diagrams have not been render-tested.
- Library versions and licences have not been checked.
- Argon2id and bcrypt statements come from general knowledge, not a source read for this project.
- Several research sources were seen only as search summaries (see Stage 2).
