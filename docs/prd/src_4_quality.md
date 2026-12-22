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

{{include 05_Stage5_Architecture.md|## 9. Security model|table}}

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

{{include 05_Stage5_Architecture.md|## 10. Deployment|body-from:### D8}}

| Environment | Use |
|---|---|
| Local developer | Compose database; processes run with reload |
| CI | Lint, types, tests, dependency audit, image build |
| Demonstration | Single Compose host with seeded data and reset script |

# 39. Technology Stack

{{include 05_Stage5_Architecture.md|## 1. Technology stack|table}}

PostgreSQL was chosen over the baseline MongoDB for foreign keys, constraints, explicit row locking and recursive queries. Library versions and licences must be pinned and checked in phase 2.

# 40. Implementation Roadmap

Estimates are unvalidated. One person-week is about 20 focused hours.

{{include 06_Stage6_7_Feasibility_and_Decisions.md|### 1. Revised effort|from-table}}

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

{{include 06_Stage6_7_Feasibility_and_Decisions.md|### 3. Milestones|table}}

**Cut rule:** if M2 is missed, drop layer 3. If M3 is missed, drop dashboards beyond one overview and rules R06–R07.

# 41. Team Workstreams

{{include 06_Stage6_7_Feasibility_and_Decisions.md|### 4. Workstreams|table}}

With four people merge W1 with W2 and share W6. Optional ML needs a named Python owner. Names and allocations are to be added when the team is confirmed.

# 42. Risks and Dependencies

Likelihood and impact are 1–5; severity is their product.

{{include 06_Stage6_7_Feasibility_and_Decisions.md|### 6. Risk register|table}}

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

{{include 06_Stage6_7_Feasibility_and_Decisions.md|### Decisions|table}}

DEC-08 to DEC-10 are working assumptions rather than approvals.
