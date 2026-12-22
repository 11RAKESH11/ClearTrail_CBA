# ClearTrail

Retail banking and AML investigation platform: CBA Apprenticeship Group Project.
Team: Rakesh Behera, Nidhi M, Vachan Umesh.

The submitted requirements are in [ClearTrail PRD](docs/ClearTrail_PRD.md). ClearTrail uses fictional identities and simulated rupee transactions.

## Requirements

- Node.js 22 or later
- Docker Desktop (runs PostgreSQL)

## Getting started

```bash
cp .env.example .env     # first time only. Set JWT_SECRET and DEMO_PASSWORD.
npm install
npm run dev              # starts PostgreSQL, applies migrations, runs API, worker and web
```

| Service    | Address                                                           |
| ---------- | ----------------------------------------------------------------- |
| Web app    | http://localhost:5290                                             |
| API        | http://localhost:3290/api/v1                                      |
| PostgreSQL | localhost:5439 (user and password `cleartrail`, development only) |

## Project layout

| Path            | Contents                                                                                             |
| --------------- | ---------------------------------------------------------------------------------------------------- |
| `apps/web`      | React + TypeScript + Vite front end                                                                  |
| `apps/api`      | Express API (`src/server.ts`), evaluation worker (`src/worker.ts`), migrations (`src/db/migrations`) |
| `packages/core` | Shared types, money logic, customer risk calculations and the pure rule evaluator                    |
| `docs`          | Product requirements and design history                                                              |

## Common commands

| Command                 | Purpose                                                          |
| ----------------------- | ---------------------------------------------------------------- |
| `npm run check`         | Lint, type-check, formatting check and all tests                 |
| `npm test`              | All tests; API tests need the database running (`npm run db:up`) |
| `npm run test:coverage` | Runs core and API suites with branch coverage                    |
| `npm run db:migrate`    | Apply pending migrations                                         |
| `npm run db:demo`       | Replace the demo database with fresh story data (see below)      |
| `npm run format`        | Format all files                                                 |

## Demonstration walkthrough

`npm run db:demo` builds 27 fictional customers with a year of history and three months of everyday banking, plus open and closed alerts, cases and approvals. Dates are relative to the day it runs, so run it shortly before a demonstration. Stop `npm run dev` first and allow about two minutes. The new database is checked before it takes over, and the old one is kept as `<name>_previous` until the next run.

All seeded users use `DEMO_PASSWORD` from your development environment. Use separate browser profiles to keep simultaneous sign-ins independent.

| Email                       | Workflow                                                 |
| --------------------------- | -------------------------------------------------------- |
| asha@demobank.test          | Accounts, payees, confirmed transfers and CSV statements |
| teller@demobank.test        | Customer lookup, account opening and cash postings       |
| investigator@demobank.test  | Alert evidence, cases and restriction proposals          |
| investigator2@demobank.test | Second investigator in the demo data                     |
| supervisor@demobank.test    | Approvals, rule activation and audit verification        |
| admin@demobank.test         | Staff access, drafts, backtests and system health        |

1. As the teller, look up Asha Rao and deposit fictional money. As Asha, open a second account and transfer part of the balance. Download a statement from History and statements.
2. Post a cash deposit above ₹10,00,000 to produce an R01 alert. As the investigator, claim the alert, inspect the rule evidence and create a case. Attach evidence and propose closure.
3. As the supervisor, decide the case closure. Verify the audit chain from Audit. An administrator can draft a rule version and compare it against the active configuration in Rule lab.

## Synthetic detection scorecard

Point `DATABASE_URL` at an empty demonstration database and set `DEMO_PASSWORD`. Generate a dataset before seeding any demo customers. The optional volume flags below make a small run for verification.

```bash
npm run data:generate -w @cleartrail/api -- --seed demo --customers 10 --transactions 100 --instances 4 --labels /tmp/cleartrail-labels.json
npm run worker:run -w @cleartrail/api
# In a separate shell with the same DATABASE_URL, after the worker clears the queue.
npm run data:scorecard -w @cleartrail/api -- --labels /tmp/cleartrail-labels.json --coverage-out /tmp/cleartrail-coverage.json
# With DATABASE_URL pointed at a migrated demo app database.
npm run data:scorecard -w @cleartrail/api -- --import-coverage /tmp/cleartrail-coverage.json
```

Use writable paths for both files. The scorecard prints detection rates and misses and exports only aggregate coverage for Rule Lab. Keep the label file separate from application inputs. In PowerShell, use `npm.cmd` for these commands so the argument separator reaches npm.

With volume flags omitted, the default seed creates 500 customers, 800 customer accounts and 100,000 postings. The `--customers` flag sets the number of routine customers in a custom run. To limit the injected mix, use `--typologies` with comma-separated codes such as `high-value,structuring,ring`.

For the HTTPS Compose stack and recovery procedure, see [Demonstration deployment](docs/deployment.md).

The [verification guide](docs/verification.md) covers the automated checks and the reference-size load harness.

The [PRD audit](docs/prd-audit.md) maps the implementation to each functional requirement and records the measured detection results and release gates.

## Conventions

- Money is always an integer number of paise; never use floating-point rupees.
- Times are stored in UTC.
- Never edit a migration that has been applied; add a new one.
- Work on a branch and merge through a reviewed pull request; CI must pass.
