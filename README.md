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

All seeded users use `DEMO_PASSWORD` from your development environment. The addresses below can be changed in `.env`, see `.env.example`. Use separate browser profiles to keep simultaneous sign-ins independent.

| Email                       | Workflow                                                 |
| --------------------------- | -------------------------------------------------------- |
| asha@demobank.test          | Accounts, payees, confirmed transfers and CSV statements |
| teller@demobank.test        | Customer lookup, account opening and cash postings       |
| investigator@demobank.test  | Alert evidence, cases and restriction proposals          |
| investigator2@demobank.test | Second investigator in the demo data                     |
| supervisor@demobank.test    | Approvals, rule activation and audit verification        |
| admin@demobank.test         | Staff access, drafts, backtests and system health        |

Everybody signs in on the same page. Its two sides, Customer and Bank staff, only change what the page says: what somebody may see and do is decided by the role that the server keeps with the account. After signing in, the Overview page tells each person what to do first.

1. As the teller, look up Asha Rao on the Overview page and deposit fictional money. As Asha, open a second account and transfer part of the balance. Download a statement from History and statements.
2. Post a cash deposit above ₹10,00,000 to produce an R01 alert. As the investigator, claim the alert, inspect the rule evidence and create a case. Attach evidence and propose closure.
3. As the supervisor, decide the case closure. Verify the audit chain from Audit. An administrator can draft a rule version and compare it against the active configuration in Rule lab.
4. As Priya (`priya@demobank.test`), open Accounts and view the details of the savings account to see its full number. As Asha, add that number as a beneficiary under another name. ClearTrail warns that the name does not match the account.
5. As the investigator, open Dashboard to see how much money moved each day and which days raised an alert. Most figures open the list behind them. Then open Fraud rings to follow money that went round a circle of three customers. Open an alert to see its ML score.
6. Keep the investigator's Alert queue open in one window. In a second window beside it, transfer ₹75,000 from Asha's savings account to the saved payee Farhan Ali. ClearTrail warns that this is unusual for her and asks one question. Answer it and choose Pay anyway. Within about five seconds, a message appears in the investigator's window, the bell counts one more and Asha is in the queue. Her alert shows the warning and her answer.
7. As Asha, open that payment from the Overview page and choose Report this payment, then "I did not make this payment". Leave the lock ticked and send it. The bell rings again, this time about Farhan Ali. Open the alert and request a freeze. As the supervisor, approve it in Approvals. Farhan (`farhan@demobank.test`) can no longer send the money on. Asha's account is locked too, and the same alert has the button to request an unlock.
8. As the investigator, open the alert again and choose Request refund to Asha Rao. As the supervisor, approve it in Approvals. Asha's payment now says Refunded, and the ₹75,000 is back in her account, even though it is still locked.
9. As Priya, open the menu under her name and choose Two-step sign-in. Connect an authenticator app on your phone and save the recovery codes. Then be the thief: in another browser profile, type Priya's email and password, and stop at the code. Sign out as Priya and sign in again with a new code from the phone. ClearTrail asks whether the other attempt was hers. At the end, look up Priya as the teller and choose Customer lost their phone, so that her password alone is enough again.

## Additional features

| Feature                                      | What it does                                                         | Where to see it                                |
| -------------------------------------------- | -------------------------------------------------------------------- | ---------------------------------------------- |
| [ML score](docs/ml-model-results.md)         | Shows how unusual a customer's day was, and why                      | Each alert, as the investigator or supervisor  |
| [Fraud rings](docs/ring-finder-results.md)   | Finds groups of customers who pass the same money along              | Fraud rings, as the investigator or supervisor |
| [Payee name check](docs/payee-name-check.md) | Warns a customer when the name they typed does not fit the account   | Beneficiaries and Transfer, as a customer      |
| [Payment warnings](docs/payment-warnings.md) | Warns a customer before a payment that is unusual for them           | Transfer, as a customer                        |
| [Live alerts](docs/live-alerts.md)           | Shows staff a new alert within about five seconds, without a reload  | The bell, as the investigator or supervisor    |
| [Fraud reports](docs/fraud-reports.md)       | Lets a customer report a payment. Staff can then refund what is left | The details of a payment, as a customer        |
| [Two-step sign-in](docs/two-step-sign-in.md) | Asks for a code from the phone, so a stolen password is not enough   | The menu under your name, as anybody           |
| Start pages                                  | Tell each person what to do first, such as the most serious alert    | Overview, as anybody                           |

The first four only advise, and live alerts only announce. None of them creates an alert, blocks a payment or restricts an account. A fraud report does more: it raises an alert, and customers can lock their own accounts with it. Freezing anybody else's account, or refunding money from it, still takes two members of staff.

`npm run dev` calculates the ML score and the rings in the background, in the [data pipeline](docs/ml-data-pipeline.md). The Model results page shows how both were tested, including a model that failed.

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
