# Data pipeline for the risk model

The pipeline turns posted transactions into daily facts about each customer. The risk model will read these facts. The pipeline does not create alerts, change rule scores or restrict accounts.

## Steps

1. **Extract.** Find customers with postings that have not been processed, and read their history.
2. **Transform.** Calculate one row for each customer and active day, in India time.
3. **Check.** Compare the result with the bank's own records.
4. **Load.** Save the rows in `customer_daily_features`.
5. **Score.** Give each new row a score from the approved Isolation Forest, and save it in `anomaly_scores`.
6. **Record.** Save the outcome and the counts in `pipeline_runs`, including failed runs.

Calculating, checking, saving and scoring happen in one database transaction. If a check fails, nothing from that run is saved and the earlier rows stay as they were.

## Commands

Run from the repository root.

```sh
npm run pipeline            # new postings only
npm run pipeline -- --full  # calculate everything again
```

`npm run dev` also runs the pipeline in the background. It looks for new postings every 15 seconds. If it stops or fails, banking, rules and alerts carry on, and the app shows the score as not available. `npm run db:demo` scores the demonstration data it builds.

## Data checks

| Check | What must be true |
| --- | --- |
| No missing postings | Each customer's posting numbers run from 1 without gaps |
| No future dates | No posting is dated in the future |
| Valid numbers | Every calculated value is a real number |
| All customers covered | Every customer with postings has rows |
| Every posting counted once | Saved rows add up to the customer's number of postings |
| Balances match | Money in minus money out equals the customer's account balances |

## Daily facts

| Group | Facts |
| --- | --- |
| The day | Number of postings, money in, money out, cash in, largest amount |
| People | Senders, receivers, first-time counterparties, counterparties over 3 days |
| Timing | Night postings (10 pm to 6 am), most postings within 10 minutes, days since last activity |
| Movement | Share of available money spent, share of 3-day income already sent on |
| Recent totals | Money in and out over 7 days, cash deposits over 7 days |
| Compared with normal | 30-day income against declared turnover, today against the customer's usual day |

Each fact uses only that day and earlier days. Rule results, alerts, labels and names are never included. A comparison is left empty when there is too little history to make it.

`feature_version` is stored with every row. It must change whenever a calculation changes, so that rows calculated in different ways are not mixed.

## Scores in the app

- An alert shows the score of the most unusual day among the days of its own transactions, with the three facts that raised it most.
- The score runs from 0 to 100. It is the share of customer days in the simulated training banks (May) with a lower score.
- A fact's effect is how far the score falls when that fact is given its usual value.
- Investigators can sort the alert queue by the score. The usual order stays the default.
- The score never creates an alert, changes a rule score or restricts an account. `apps/api/test/alert-score.test.ts` runs the same banking day with the scorer on and off and checks that rule results, alerts and accounts are identical (TC-ML-01).

The model file is `apps/api/src/ml/model/isolation-forest-1.json.gz`. The app reads it without Python, and a test checks that its scores match scikit-learn. `apps/api/src/ml/export_model.py` makes the file, and only for a model that passed its test. See [test plan and results](ml-model-results.md).

## Training data

The same calculation code prepares the simulated training data, so the model sees facts worked out in the same way in training and in the bank. See [Training data for the risk model](ml-training-data.md) for how to make a dataset.

```sh
npm run ml:features -w @cleartrail/api -- --prefix ../../ml-data/a
```

## Limits

- The background pipeline runs with `npm run dev`. The Docker demonstration does not start it, so scores there need `npm run pipeline` run by the database owner.
- For a customer with new postings it reads the full history again. This keeps results exact and suits a project of this size. A large bank would need stored running totals.
- The restricted database user in `docker/demo` can read scores but cannot write them.
