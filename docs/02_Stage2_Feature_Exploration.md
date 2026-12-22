# Stage 2: Comprehensive Idea Exploration

**Date:** 2 December 2026. Builds on [Stage 1](01_Stage1_PRD_Assessment.md).
All thresholds are illustrative educational assumptions. Nothing here is CBA policy, a regulatory threshold or legal advice.

**Legend.** Effort: S (under 1 person-week), M (1–3), L (more than 3). Signal: **Core** (needed for a credible product), **Diff** (differentiator), **Opt** (optional), **Later** (consider architecturally, do not build). Signals are provisional; formal priority comes in Stage 4.

---

## 1. Research findings that shape the catalogue

All sources accessed 2 December 2026. "Read" means the page text was retrieved. "Summary" means only a search result summary was seen, so verify before citing in the final PRD.

| ID | Finding | Source | Depth | Effect on design (our proposal) |
|---|---|---|---|---|
| R1 | FATF Recommendation 21 concerns tipping-off: disclosure that a suspicious transaction report or related information is being filed is to be prohibited | [CFATF copy of R.21](https://cfatf-gafic.org/documents/fatf-40r/387-fatf-recommendation-21-tipping-off-and-confidentiality) | Summary; FATF's own page returned 403 | Customer APIs never expose risk, alert or case data |
| R2 | Wolfsberg (July 2024) treats monitoring for suspicious activity as wider than automated transaction monitoring and encourages using data on which routines are productive | [Wolfsberg statement copy](https://www.moneylaunderingnews.com/wp-content/uploads/sites/12/2024/07/Wolfsberg-Group-MSA-Statement-for-publication.pdf) | Summary | Customer context and rule-productivity analytics |
| R3 | Wolfsberg (27 August 2025) names three pillars for innovation: transition and validation; balancing model risk with financial crime risk; explainability to show transparency in coverage and effectiveness | [Wolfsberg news](https://wolfsberg-group.org/news/the-wolfsberg-group-publishes-its-second-statement-on-effective-monitoring-for-suspicious-activity) | Read (announcement only) | Backtest before rule changes; ML beside rules, validated and explained |
| R4 | AUSTRAC says reformed AML/CTF program requirements are risk-based and outcomes-oriented, effective 31 March 2026 | [AUSTRAC](https://www.austrac.gov.au/update-austracs-regulatory-expectations-implementation-amlctf-reforms) | Summary; guidance page timed out | Risk-based configuration. No compliance claim |
| R5 | IBM's synthetic AML data carries a laundering tag per transaction; data licence CDLA-Sharing-1.0 | [IBM/AML-Data](https://github.com/IBM/AML-Data), [paper](https://arxiv.org/abs/2306.16424) | Repository read | Candidate external benchmark |
| R6 | SAML-D: synthetic, 12 features, 28 typologies | [Bournemouth record](https://eprints.bournemouth.ac.uk/40982/), [Kaggle](https://www.kaggle.com/datasets/berkanoztas/synthetic-transaction-monitoring-dataset-aml) | Summary; **licence not verified** | Candidate typology reference |
| R7 | PaySim is simulated mobile-money fraud data; its balance columns can let models take shortcuts | [arXiv 2512.13040](https://arxiv.org/pdf/2512.13040) | Summary; licence not verified | Poor fit for AML; not recommended |
| R8 | OWASP API Security Top 10 (2023) ranks broken object level authorization first; property-level authorization is API3 | [OWASP API Security](https://owasp.org/projects/api-security-project) | Summary | Object and field-level authorization tests |
| R9 | NIST SP 800-63B-4: minimum 15 characters for single-factor passwords, 8 when part of MFA; no forced periodic change; failed attempts must be rate limited | [NIST](https://pages.nist.gov/800-63-4/sp800-63b.html) | Read (rate-limit section not reached) | Password and throttling requirements |
| R10 | TreeSHAP can be applied to Isolation Forest with adaptation | [ESANN 2025](https://esann.org/sites/default/files/proceedings/2025/ES2025-163.pdf) | Summary | Prove explainability in a spike before promising SHAP |
| R11 | MongoDB documentation differs across versions on `$graphLookup` memory and disk spill | [MongoDB docs](https://www.mongodb.com/docs/manual/reference/operator/aggregation/graphLookup/) | Summary | Bound graph depth and time window in any database |

**Not verified:** the Indian ₹10 lakh cash reporting figure. The PRD's threshold resembles it, but the search did not confirm the rule text. Keep the threshold labelled as an assumption.

## 2. Feature catalogue

### A. Core retail banking

| ID | Feature | Value | Effort | Feasibility | Signal |
|---|---|---|---|---|---|
| A1 | Registration, login, profile | Entry point and identity | S | High | Core |
| A2 | Simulated KYC onboarding (occupation, expected monthly turnover, verification status) | Gives AML a declared baseline to compare against | M | High | Core |
| A3 | Multiple accounts and types (savings, current) | Enables cross-account behaviour | S | High | Core |
| A4 | Ledger with balanced debit and credit entries | Correct balances; traceable flows | M | High | Core |
| A5 | Internal transfers with counterparty | Foundation for flow analysis | M | High | Core |
| A6 | Deposits and withdrawals via simulated teller channel | Realistic cash typologies | S | High | Core |
| A7 | Beneficiary management | Shared-payee and new-payee signals | M | High | Core |
| A8 | Simulated external payments (fictional bank codes) | Fan-out beyond the bank | S | High | Opt |
| A9 | History and downloadable statements | Expected customer capability | S | High | Core |
| A10 | Account states (active, debit-frozen, fully frozen, closed) | Precise investigative action | S | High | Core |
| A11 | Transaction limits | Preventive control, separate from AML | S | High | Opt |
| A12 | Scheduled transfers | Recurring behaviour | M | High | Later |
| A13 | Reversal by compensating entry | Shows ledger integrity | M | Medium | Opt |
| A14 | In-app notifications (never AML content) | Usability | S | High | Opt |
| A15 | Customer activity history | Transparency and fraud context | S | High | Opt |

### B. AML detection methods

Types: **Rule** (fixed condition), **Stat** (comparison with a computed baseline), **Graph** (algorithm over relationships), **ML** (trained model).

#### B1. High-value transaction (Rule, S, Core)
- **Behaviour / why:** a single large movement; may be inconsistent with the customer's means.
- **Data / logic:** amount, type; `amount > threshold`, threshold optionally per customer risk band.
- **Limits:** many legitimate large payments; trivially avoided by splitting.
- **Explanation:** "₹12,00,000 exceeds the configured ₹10,00,000 by ₹2,00,000."

#### B2. Transaction frequency and velocity (Rule, S, Core)
- **Behaviour / why:** bursts of activity that may move funds before anyone reacts.
- **Data / logic:** timestamps, direction; count or sum in a rolling window `> N`.
- **Limits:** merchants and payroll accounts trip it.
- **Explanation:** count, window and the contributing transactions.

#### B3. Structuring / smurfing (Rule, M, Core)
- **Behaviour / why:** several amounts just under a threshold, suggesting avoidance.
- **Data / logic:** amounts in a band such as 90–100% of threshold; at least K in D days and combined sum above threshold; evaluated per customer across accounts.
- **Limits:** adversaries can go below the band; coincidences occur.
- **Explanation:** each in-band transaction, the aggregate and the band.

#### B4. Rapid movement of funds / pass-through (Rule, M, Diff)
- **Behaviour / why:** money arrives and mostly leaves quickly, typical of mule accounts.
- **Data / logic:** credits and debits; outflow within H hours `≥ p%` of a qualifying inflow, retained balance low.
- **Limits:** bill payment after salary; needs salary exclusions or a higher floor.
- **Explanation:** inflow, matched outflows, elapsed time, percentage.

#### B5. Dormant account reactivation (Rule, S, Diff)
- **Behaviour / why:** long-idle account suddenly moves significant value.
- **Data / logic:** days since last customer-initiated activity `> D` and value `> V`.
- **Limits:** seasonal or savings accounts.
- **Explanation:** last activity date, idle days, new activity.

#### B6. Deviation from customer baseline (Stat, M, Diff)
- **Behaviour / why:** sudden change in volume or size compared with the same customer's history.
- **Data / logic:** trailing 90-day daily totals; robust score using median and median absolute deviation; minimum history and minimum absolute value; define fallback when deviation is zero.
- **Limits:** cold start; slow drift is learned as normal.
- **Explanation:** "Today's outflow is 8 times the 90-day median."

#### B7. Declared-profile mismatch (Rule, S, Diff)
- **Behaviour / why:** actual turnover far exceeds what the customer declared at onboarding.
- **Data / logic:** 30-day credits `> m × expected turnover`.
- **Limits:** declarations go stale or are false.
- **Explanation:** declared against observed.

#### B8. Many counterparties: fan-in and fan-out (Rule/Graph, M, Diff)
- **Behaviour / why:** collection or dispersal hubs.
- **Data / logic:** distinct senders or receivers in a window `> N`, optionally combined with B4.
- **Limits:** landlords, small businesses, clubs.
- **Explanation:** counterparty list and totals.

#### B9. Circular fund movement (Graph, L, Diff)
- **Behaviour / why:** funds return to origin through intermediaries, possibly layering.
- **Data / logic:** time-ordered path A→…→A, length ≤ 5, within D days, amounts retained within tolerance.
- **Limits:** family or group transfers; cost grows fast without bounds; only sees in-bank links.
- **Explanation:** highlighted path with amounts and times.

#### B10. Connected entities and cross-account aggregation (Graph, M, Diff)
- **Behaviour / why:** activity split among linked customers to stay below thresholds.
- **Data / logic:** link by shared synthetic phone, address or beneficiary; aggregate B1–B3 across the group.
- **Limits:** households and employers create innocent links.
- **Explanation:** why entities are linked, plus group total.

#### B11. Unusual transaction sequences (Rule, M, Opt)
- **Behaviour / why:** ordered patterns such as new beneficiary then large transfer, or cash deposit then immediate transfer.
- **Data / logic:** ordered event match within a window.
- **Limits:** only finds sequences someone wrote down.
- **Explanation:** event timeline.

#### B12. Unusual cash deposit and withdrawal behaviour (Rule/Stat, S, Opt)
- **Behaviour / why:** heavy cash use inconsistent with profile.
- **Data / logic:** cash share and cash value against threshold or baseline.
- **Limits:** cash-based occupations.
- **Explanation:** cash share and comparison.

#### B13. Geographic anomaly (Rule, M, Opt)
- **Behaviour / why:** activity from unexpected or configured higher-risk locations.
- **Data / logic:** needs a trusted source. Only a simulated branch or channel code is defensible here.
- **Limits:** client-supplied location is spoofable; country lists raise fairness and accuracy concerns.
- **Explanation:** location, history, configured fictional list.

#### B14. Customer risk-based monitoring (Rule, M, Core)
- **Behaviour / why:** higher-risk profiles warrant tighter thresholds.
- **Data / logic:** transparent scorecard (declared profile, account age, confirmed past cases) producing LOW/MEDIUM/HIGH; selects threshold sets.
- **Limits:** feedback loops; protected attributes must be excluded.
- **Explanation:** factor-by-factor scorecard and history.

#### Engine capabilities these methods need

| Capability | Why | Effort | Signal |
|---|---|---|---|
| Time-window aggregation (rolling, per account/customer/group) | Used by B2–B10 | M | Core |
| Typed, configurable rule parameters | Replaces the single `threshold` | M | Core |
| Rule versioning and evaluation records | Reproducible alerts | M | Core |
| Severity plus score, with force-alert option | Fixes the Stage 1 scoring defect | S | Core |
| Rule combinations (bounded bonus, no free-form expression language) | Joint signals | M | Opt |
| Alert deduplication and grouping by customer and pattern window | Controls alert floods | M | Core |
| Alert prioritisation (severity, value, age, customer risk) | Orders work | S | Core |

### C. AI and machine learning

| Technique | Problem it could solve | Data need | Verdict | Reason |
|---|---|---|---|---|
| Robust statistical baselines | Behaviour change | Account history | **Use** | Explainable; not ML, and must not be called ML |
| Isolation Forest | Unusual customer-days that no rule names | Unlabelled features | **Candidate (one model)** | Cheap and trainable; scores mean "unusual", not "laundering" |
| Local Outlier Factor | Same | Same | Compare offline only | Useful benchmark; weaker fit for scoring new data and explaining |
| Supervised classifier (gradient boosting) | Alert prioritisation | Labels | Offline experiment only | Labels would be our own synthetic rules or generator, so results are circular |
| Clustering and peer groups | Compare with similar customers | Many profiles | Later | Clusters on synthetic customers mostly recover the generator |
| Time-series and sequence models | Temporal patterns | Long dense histories | Reject | Data and explanation burden |
| Graph neural networks | Network typologies | Large labelled graphs | Reject | Disproportionate; weak explainability |
| SHAP or feature attribution | Explain a model score | Trained model | Use with the model, after a spike (R10) | Fallback: feature deviation from baseline, labelled as not causal |
| False-positive reduction model | Suppress noise | Real dispositions | Reject | No real investigator labels; suppression risks hiding activity |
| Drift monitoring | Detect input shift | Feature history | Opt | Simple distribution comparison if a model ships |
| LLM case narrative | Draft summaries | Case facts | Opt, later | Fabrication risk and external data flow; templated narrative is safer |

#### C1. Isolation Forest specification (candidate)

| Item | Definition |
|---|---|
| Problem | Surface unusual customer-days that rules do not cover |
| Inputs | Daily outflow and inflow ratios to own baseline, transaction count, distinct counterparties, new-counterparty share, pass-through ratio, near-threshold count, cash share, off-hours share, days since previous activity |
| Output | Anomaly percentile 0–100 against a reference set, plus top deviating features |
| Training data | Synthetic history, mostly normal; no labels used for fitting |
| Dataset | Own seeded generator (primary); IBM data (R5) only as a separate offline benchmark because its schema differs |
| Approach | scikit-learn; time-ordered split; versioned model and feature set |
| Inference | Scheduled batch per customer-day, in Python; failure never blocks transactions or rules |
| Evaluation | Precision@K, recall of injected scenarios, PR-AUC, false-positive rate, comparison with rules only and a simple z-score; hold out at least one typology and a different generator seed |
| Explainability | Feature deviations; SHAP if the spike succeeds |
| Limits | Synthetic-only validity; unusual is not criminal; sensitive to feature choice |
| Effort | L (about 5–8 person-weeks including generator work and evaluation) |
| Integration | Shown as a separate indicator and used for queue ordering. **Never added to the rule score,** which avoids double counting |

### D. Fraud signals

| Signal | Belongs to | Effort | Signal |
|---|---|---|---|
| Failed login bursts | Security and fraud | S | Core (as a security control) |
| New device or session | Fraud | M | Opt |
| New beneficiary then large transfer | Both; implement once as B11 | S | Opt |
| Transfer soon after password or profile change | Fraud (account takeover) | S | Opt |
| Abnormal amount | Both; reuse B6 | none extra | Reuse |
| Abnormal timing | Weak alone; use as a feature | S | Opt |
| Real-time step-up or hold | Fraud prevention | M | Later |

Fraud protects the customer from someone else and often needs action before posting. AML examines whether the customer's own money movement is suspicious and usually runs after posting. A full fraud module is a second product.

### E. Graph intelligence

| Feature | Value | Effort | Signal |
|---|---|---|---|
| Account-to-account flow view, bounded hops and dates | Investigator sees related money movement | M | Diff |
| Shared beneficiary and shared attribute links | Finds connections | S | Diff |
| Bounded cycle detection (B9) | Layering demonstration | M | Diff |
| Fan-in/fan-out metrics (B8) | Hub detection | S | Diff |
| Community detection | Suspicious clusters | M | Opt |
| Relationship-based risk propagation | Spreads risk | L | Later; creates guilt by association that is hard to explain |

**Representation:** nodes are accounts, customers and beneficiaries; edges are aggregated transfers (count, sum, first and last time) and attribute links.

| Option | For | Against |
|---|---|---|
| Existing database plus application-side traversal | No new infrastructure; adequate at prototype volume with bounds | Hand-written algorithms |
| PostgreSQL recursive queries | Strong consistency and graph-like queries in one store | Needs a database change; complex SQL |
| Dedicated graph database (e.g. Neo4j) | Expressive traversal and algorithms | Second datastore, synchronisation, more to deploy and learn |

**Recommendation:** no graph database. Visualisation candidate: Cytoscape.js (graph-specific); alternative React Flow (better for diagrams than analysis). Licences and versions to be confirmed in Stage 5.

### F. Investigation and case management

| Feature | Effort | Signal |
|---|---|---|
| Alert inbox with filters, priority and age | M | Core |
| Assignment and personal work queue | S | Core |
| Alert detail with evidence, history and customer profile | M | Core |
| Alert and case state machines | M | Core |
| Case grouping several alerts | M | Core |
| Notes and immutable timeline | S | Core |
| Escalation to supervisor; four-eyes closure and freeze approval | M | Diff |
| Disposition codes (false positive, suspicious, inconclusive) with mandatory rationale | S | Core |
| Evidence pinning with snapshot | M | Diff |
| Investigation report export marked "simulation, not a regulatory filing" | S | Diff |
| Service-level timers | S | Opt |

### G. Explainable risk intelligence

| Question the screen answers | Mechanism | Signal |
|---|---|---|
| Why flagged, which rules, how much each | Stored evaluation with rule version, observed value, threshold, points, cap applied | Core |
| What behaviour was unusual | Baseline comparison (B6, B7) | Diff |
| What is related | Contributing transactions and counterparties | Core |
| Why is the customer high risk | Scorecard factors and history | Core |
| What to check next | Static per-rule checklist, not generated advice | Diff |

Keep four indicators separate: **transaction/pattern score**, **customer risk rating**, **network indicators**, and **anomaly percentile** (if built). Account risk is derived from these and not scored again.

### H. Dashboards and metrics

| KPI | Calculation | Signal |
|---|---|---|
| Open alerts by severity | Count with non-terminal status, grouped | Core |
| Alert rate | Alerts created ÷ transactions evaluated, per period | Core |
| Alert age | Now minus creation, open alerts; median and 90th percentile | Core |
| Time to disposition | Closure minus creation, closed alerts; median | Core |
| False-positive share | False-positive dispositions ÷ all dispositioned alerts | Core |
| Rule productivity | Alerts with the rule later judged suspicious ÷ dispositioned alerts containing it | Diff |
| Investigator workload | Open assigned alerts and cases per user | Opt |
| Evaluation lag | Evaluation completion minus posting; 95th percentile | Diff |
| Synthetic scenario recall | Injected scenarios alerted ÷ injected scenarios | Diff |

"False-positive share" is not the statistical false-positive rate, which needs true negatives and is only measurable on labelled synthetic data. Role views (operations, investigator, management) should reuse these metrics.

### I. Security, governance and audit

| Capability | Effort | Signal |
|---|---|---|
| Permission-based RBAC with object and field checks | M | Core |
| Password policy aligned with R9, adaptive hashing, throttling | S | Core |
| Short-lived access token, rotating refresh token, logout and revocation | M | Core |
| Schema validation, rate limits, security headers | S | Core |
| Maker-checker for rule activation | M | Diff |
| Hash-chained audit log with verification; tamper-evident, not immutable | M | Diff |
| Role-based masking | S | Core |
| TOTP multi-factor for staff | M | Opt |
| Field-level encryption, backup/restore script, retention policy | S–M | Opt |
| Security monitoring and SIEM export | M | Later |

### J. Additional innovations

| ID | Idea | Business value | Feasibility / dependencies | Effort |
|---|---|---|---|---|
| J1 | **Rule backtesting:** replay a draft rule on history and compare alert changes | Safer tuning (aligns with R3) | High; needs versioning and deterministic evaluation | M |
| J2 | **Typology scenario studio:** seeded generator with ground-truth labels | Repeatable demo and measurable results | High; needs ledger | M |
| J3 | **Detection scorecard:** recall and noise per rule and typology | Evidence instead of claims | High; needs J2 | S |
| J4 | **Alert replay:** reconstruct exactly what the engine saw | Auditability | High; needs evaluation snapshots | S |
| J5 | **Rule coverage matrix:** typology × rule, showing gaps | Honest coverage discussion | High | S |
| J6 | **Time-slider on the flow graph** | Makes layering visible | Medium; needs graph view | M |
| J7 | **Champion/challenger shadow rules** | Test live without alerting | Medium; extends J1 | M |
| J8 | **Disposition quality sampling** by supervisor | Reviewer accountability | High | S |

## 3. What deliberately stays out

Real payment rails, real customer data, sanctions or PEP screening against real lists, regulatory report filing, biometric or document KYC, cryptocurrency, microservices, a streaming platform, a graph database, and deep learning.
