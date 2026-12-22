# ClearTrail verification

The automated checks cover the banking ledger, worker recovery, alert evidence, maker-checker approvals, case reports, replay, and rules. All test data is synthetic. The requirements and acceptance criteria are in the [submitted PRD](ClearTrail_PRD.md).

## Repeatable checks

Run the checks from the repository root after starting the development database.

```sh
npm run db:up
npm run check
npm run build -w @cleartrail/web
npm audit --audit-level=high --omit=dev
```

Measured branch coverage was 88.88% for ledger posting, 90.71% for the main evaluator, and 78.30% across the API and backend services included in coverage. CI enforces the PRD minimums for those areas.

The reference-size performance harness requires an empty local PostgreSQL database named `cleartrail_perf_<suffix>`. Set `PERF_DATABASE_URL` to that database before running the harness. It creates a synthetic fixture with 500 customers, 800 accounts and 100,000 posted transactions, exercises 20 concurrent sessions, and checks reconciliation and the account lookup plans.

```sh
npx tsx apps/api/src/qa/performance.ts --transactions 100000 --iterations 24
```

For the k6 run, put k6 on the host's PATH and add `--k6` to the same command. The runner uses the same dedicated database and starts the API and worker locally. It assigns each of the 20 virtual users a separate session, checks every response, and fails if an iteration is dropped or any request group exceeds its p95 target. The existing reconciliation and worker timing checks run afterward. [k6 per-user iterations](https://grafana.com/docs/k6/latest/using-k6/scenarios/executors/per-vu-iterations/)

## Recorded load runs

The first local run used 16 logical CPUs and 15.7 GiB of host memory. The repeat pinned the API, worker and PostgreSQL to the same four logical CPUs in a Docker VM with 7.6 GiB of memory. Both runs used the repository load harness with 20 concurrent sessions and 100,000 fixture transactions.

| Measure | Host run p95 | Four-CPU run p95 | PRD target |
| --- | ---: | ---: | ---: |
| Reads | 365 ms | 257 ms | 500 ms |
| Postings | 786 ms | 416 ms | 800 ms |
| Dashboard | 510 ms | 630 ms | 2,000 ms |
| Network graph | 634 ms | 440 ms | 2,000 ms |
| Live evaluation at five submissions per second | 940 ms | 935 ms | 5,000 ms |

In both runs, the ledger reconciled to zero, all queued evaluations finished, and both account lookup plans used the expected indexes.

The separate k6 run on the 16-logical-CPU development host completed 480 of 480 iterations against 100,000 fixture transactions. Its p95 results were 108 ms for reads, 184 ms for postings, 696 ms for dashboards, and 221 ms for graphs. The follow-up reconciliation was zero and all evaluations finished. The formal run on the PRD reference host is still open.

## Browser and recovery

A Chromium browser smoke exercise verified sign-in, declaration updates, account opening and details, transfer review and receipt, transaction history, CSV download, and investigator alert claim. The axe scans found no WCAG A or AA violations in the nine tested views, including profile, declaration and beneficiary screens.

A follow-up Chromium run verified Enter activation for skip navigation, transfer review and confirmation, and alert claim. It checked focus on the review and receipt headings and Escape dismissal of the mobile account detail dialog. All 14 views in that run had zero automated accessibility findings. The independent manual walkthrough remains part of release sign-off.

The rechecked HTTPS demonstration stack passed certificate validation, the frontend content policy, strict request-origin checks, seeded sign-in, a teller deposit and a customer transfer. The latest restore took 7.2 seconds, recovered both postings and matched the external audit checkpoint. [Deployment and restore procedure](deployment.md)

The rehearsal health checker also passed a 15-second smoke test against a fresh HTTPS stack. The full two-hour run remains open.

In a separate recovery test, a worker process was stopped while PostgreSQL blocked its evaluation write. The interrupted transaction left the task pending and saved no partial evaluation. A fresh worker completed it with one evaluation, one alert and the original two ledger entries.

The separate reference-size generator run loaded 100,000 postings and 200,000 ledger entries with zero balance discrepancies. The local demo also imported a completed scorecard with all 20 typology and variant rows.

## Unaided usability trial

Use five participants and a separate synthetic fixture for each. Give each participant customer and investigator sign-ins, then read the following tasks verbatim.

1. Move ₹2,500 from your savings account to your current account. Show where you can find the completed transfer.
2. Open the assigned exercise alert. Identify the transaction that triggered it and explain which rule matched and what evidence supports the match.

Start from sign-in for each task. Record a participant code, completion of each task, and any assistance. Count a participant as successful only if both tasks are completed without prompts or takeovers. The PRD gate is at least four of five successful participants.

The [PRD audit](prd-audit.md) records the detection shortfalls, functional evidence and remaining release sign-off checks. The [optional model card](anomaly-experiment.md) records the experiment and its release-gate result.
