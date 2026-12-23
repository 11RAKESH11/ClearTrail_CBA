# Data pipeline for the risk model and the ring finder

The pipeline turns posted transactions into daily facts about each customer. The risk model gives those days a score, and the ring finder looks for groups who pass the same money along. The pipeline does not create alerts, change rule scores or restrict accounts.

## Steps

1. **Extract.** Find customers with postings that have not been processed, and read their history.
2. **Transform.** Calculate one row for each customer and active day, in India time.
3. **Check.** Compare the result with the bank's own records.
4. **Load.** Save the rows in `customer_daily_features`.
5. **Score.** Give each new row a score from the approved Isolation Forest, and save it in `anomaly_scores`.
6. **Find rings.** Look for fraud rings in all payments, and save them in `rings`, `ring_members` and `ring_handovers`.
7. **Record.** Save the outcome and the counts in `pipeline_runs`, including failed runs.

Calculating, checking, saving, scoring and finding rings happen in one database transaction. If a check fails, nothing from that run is saved and the earlier rows stay as they were.

## Commands

Run from the repository root.

```sh
npm run pipeline            # new postings only
npm run pipeline -- --full  # calculate everything again
```

`npm run dev` also runs the pipeline in the background. It looks for new postings every 15 seconds. If it stops or fails, banking, rules and alerts carry on. The app then shows new scores as not available, and the Fraud rings page shows when payments were last checked. `npm run db:demo` also runs it on the demonstration data it builds.

## Data checks

| Check | What must be true |
| --- | --- |
| No missing postings | Each customer's posting numbers run from 1 without gaps |
| No future dates | No posting is dated in the future |
| Valid numbers | Every calculated value is a real number |
| All customers covered | Every customer with postings has rows |
| Every posting counted once | Saved rows add up to the customer's number of postings |
| Balances match | Money in minus money out, with refunds, equals the customer's account balances |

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

A [refund](fraud-reports.md) is made by the bank, so it does not count as the customer's activity. It only changes how much money there was to spend.

`feature_version` is stored with every row. It must change whenever a calculation changes, so that rows calculated in different ways are not mixed. Refunds needed no new version: there were none before, so every earlier row stays the same.

## Scores in the app

- An alert shows the score of the most unusual day among the days of its own transactions, with the three facts that raised it most.
- The score runs from 0 to 100. It is the share of customer days in the simulated training banks (May) with a lower score.
- A fact's effect is how far the score falls when that fact is given its usual value.
- Investigators can sort the alert queue by the score. The usual order stays the default.
- The score never creates an alert, changes a rule score or restricts an account. `apps/api/test/alert-score.test.ts` runs the same banking day with the scorer on and off and checks that rule results, alerts and accounts are identical (TC-ML-01).

The model file is `apps/api/src/ml/model/isolation-forest-1.json.gz`. The app reads it without Python, and a test checks that its scores match scikit-learn. `apps/api/src/ml/export_model.py` makes the file, and only for a model that passed its test. See [test plan and results](ml-model-results.md).

## Fraud rings in the app

The **Fraud rings** page is for investigators and supervisors. It lists the groups the finder found, the strongest first.

- **What it shows.** Who paid whom, every payment behind the group, how likely each step is to be an accident, and which customers have never had an alert. The words for the strength come from the practice banks. See [what the strength means](ring-finder-results.md#what-the-strength-means).
- **Reviews.** An investigator chooses an outcome and writes a reason. The review covers the payments that were in the ring at that moment. When a payment joins later, the ring goes back to "To review" and the earlier reviews stay. A review is refused if the ring changed while it was being read.
- **Evidence.** An investigator can pin a ring to their own case about any customer in it. The case keeps a copy of the ring as it was. There is no case for a whole ring, because a case is about one customer.
- **It is advice only.** The finder never creates an alert, changes a score or restricts an account. `apps/api/test/rings.test.ts` compares alerts, cases, risk ratings and accounts before and after finding and reviewing a ring. `apps/api/test/model.test.ts` checks that no rule, posting or approval code uses the finder.

The pipeline finds the groups again at every run, so it has to recognise the ones it has already saved:

| What the finder sees | What happens to the saved ring |
| --- | --- |
| A group that shares a payment with it | It is the same ring. It keeps its reviews and is updated if payments were added |
| A group that shares no payment with any ring | A new ring is saved |
| One group with payments from two rings | The larger ring goes on. The other one points to it, and its reviews are shown there too |
| Nothing, because its payments are now too old | The ring stays as it was |

## Training data

The same calculation code prepares the simulated training data, so the model sees facts worked out in the same way in training and in the bank. See [Training data for the risk model](ml-training-data.md) for how to make a dataset.

```sh
npm run ml:features -w @cleartrail/api -- --prefix ../../ml-data/a
```

## Limits

- The background pipeline runs with `npm run dev`. The Docker demonstration does not start it, so scores and rings there need `npm run pipeline` run by the database owner.
- For a customer with new postings it reads the full history again. This keeps results exact and suits a project of this size. A large bank would need stored running totals.
- The ring finder reads every payment at each run. It needs about 0.2 seconds for 130,000 payments, without the time to read them. A large bank would have to look at recent payments only.
- The restricted database user in `docker/demo` can read scores and rings and add reviews. It cannot change a score, a ring or a saved review.
