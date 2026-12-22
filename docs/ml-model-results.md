# Risk model: test plan and results

**Outcome:** two tests were run. Gradient boosting, the first candidate, failed. Isolation Forest, named in advance for a second test on new banks, passed. It may be shown in the app as advice only.

## Test plan

This section was written before any model was trained.

**Question.** Can a model put genuinely suspicious customers nearer the top of a work list than a simple statistical method can?

**Data.** Simulated banks made by the [training data generator](ml-training-data.md), each with 600 customers.

| Use | Banks | Months |
| --- | --- | --- |
| Training | `stage3-train-1` to `stage3-train-4` | January to April |
| Choosing settings | The same four banks | May |
| Final test, run once | `stage3-test-1` to `stage3-test-6` | June |

The models never see the test banks before the final test.

**Methods compared**

1. The nine existing rules, ranked by rule score. Equal scores share their places.
2. Z-score: how far the day is from the average, in standard deviations. Its form is chosen on May, so it gets the same chance as the models.
3. Isolation Forest, which learns what is unusual without using answers.
4. Gradient boosting, which learns from labelled examples.

Methods 2 to 4 use the same daily facts.

**Measure.** Each customer's score for June is their highest daily score. For each test bank, the measure is how many of the top 20 customers carried out a suspicious pattern in June. This is precision at 20. One place per customer matches how an investigator works through a list.

**How customers are counted**

- A customer is suspicious in June if any posting of their labelled event falls in June.
- Innocent look-alikes count as innocent.
- Customers are left out if they only helped in someone else's circular flow, or if their own event ended in the 30 days before June. For them the right answer is unclear.

**Pass mark.** The model that did best on May is the candidate. It passes only if both are true:

1. Its average precision at 20 is higher than the z-score's, and the 95% interval for the difference is above zero.
2. It finds patterns it was never trained on. Each of the ten patterns is left out of training in turn. The candidate's average share of those customers found in the top 20 must be higher than the z-score's.

If it fails, the result is published and the score stays out of the app.

**Also reported, but not part of the pass mark**

- How well each method sorts only the customers the rules already flagged. This is the job the score would have in the app.
- How many innocent look-alikes reach the top 20.
- How many suspicious customers the rules missed but a model placed in the top 20.
- Precision-recall AUC over customer-days, which the PRD asks for.

## Results

The final test was run once, on 22 December 2026. The full output is in [ml-model-results.json](ml-model-results.json).

**Decision: gradient boosting, the candidate, did not pass. The score stayed out of the app after this test.**

| Pass mark | Result |
| --- | --- |
| Beats the z-score at the top 20 | Met. 57.5% against 43.3%; the 95% interval for the gain is 5 to 20 points |
| Beats the z-score on patterns it was never trained on | Not met. 63% found against 79% |

### All methods on the six test banks

| Method | Precision at 20 | Suspicious customers found, of 85 | Look-alikes in the top 20 | Customer-day PR-AUC |
| --- | ---: | ---: | ---: | ---: |
| Nine rules | 35.9% | 43 | 6.0 | 0.313 |
| Z-score | 43.3% | 52 | 9.7 | 0.367 |
| Isolation Forest | 50.8% | 61 | 7.7 | 0.525 |
| Gradient boosting | 57.5% | 69 | 6.7 | 0.679 |

A perfect list would score 70.8%, because the banks had 14 suspicious customers on average and the list has 20 places. The rules row uses the rule score as a ranking, with equal scores sharing places. The rules flagged 503 customers in all, including 73 of the 85.

Sorting only the customers the rules had flagged gave 35.9% for rule score, 44.2% for z-score, 50.8% for Isolation Forest and 54.2% for gradient boosting.

### Patterns left out of training

Share of customers found in the top 20 when the pattern was left out of training.

| Pattern | Customers | Z-score | Isolation Forest | Gradient boosting |
| --- | ---: | ---: | ---: | ---: |
| High value | 9 | 100% | 89% | 100% |
| Burst | 7 | 100% | 100% | 71% |
| Structuring | 9 | 100% | 100% | 78% |
| Pass-through | 10 | 70% | 100% | 80% |
| Dormant reactivation | 6 | 67% | 100% | 0% |
| Spending spike | 10 | 90% | 100% | 80% |
| Profile mismatch | 7 | 14% | 14% | 43% |
| Fan-in | 7 | 86% | 86% | 14% |
| Fan-out | 9 | 100% | 100% | 100% |
| Circular flow | 11 | 64% | 64% | 64% |
| **Average** | | **79%** | **85%** | **63%** |

## What the first test showed

- Gradient boosting is best at finding the patterns it has been shown. It misses most cases of some new ones, such as Dormant reactivation and Fan-in. In real use, new patterns are the ones a bank cannot give examples of.
- Isolation Forest learns without answers. It did better than the z-score on both measures; the 95% interval for its gain at the top 20 is 2 to 13 points. It was not the candidate, so this is a finding to confirm and not a pass. Confirming it needs new test banks, with Isolation Forest named as the candidate beforehand.
- Every method still puts six or more innocent look-alikes in the top 20. None could replace an investigator.

## Confirmation result

The confirmation was run once, on 22 December 2026. The full output is in [ml-model-confirmation.json](ml-model-confirmation.json).

**Decision: Isolation Forest passed both parts.**

| Pass mark | Result |
| --- | --- |
| Beats the z-score at the top 20 | Met. 64.0% against 56.0%; the 95% interval for the gain is 2.5 to 14.5 points |
| Beats the z-score on patterns left out of training | Met. 81% found against 70% |

| Method | Precision at 20 | Suspicious customers found, of 209 | Look-alikes in the top 20 | Customer-day PR-AUC |
| --- | ---: | ---: | ---: | ---: |
| Nine rules | 49.3% | 99 | 6.2 | 0.285 |
| Z-score | 56.0% | 112 | 7.5 | 0.421 |
| Isolation Forest | 64.0% | 128 | 6.1 | 0.532 |
| Gradient boosting, for reference | 72.5% | 145 | 4.7 | 0.684 |

A perfect list would score 93%. Isolation Forest did better than the z-score on seven banks, the same on one and worse on two. When sorting only the customers the rules had flagged, it scored 61.0% against 49.3% for the rule score.

Share of customers found in the top 20 when the pattern was left out of training:

| Pattern | Customers | Z-score | Isolation Forest | Gradient boosting |
| --- | ---: | ---: | ---: | ---: |
| High value | 26 | 100% | 81% | 100% |
| Burst | 23 | 100% | 100% | 78% |
| Structuring | 23 | 100% | 96% | 91% |
| Pass-through | 16 | 69% | 100% | 100% |
| Dormant reactivation | 21 | 67% | 95% | 0% |
| Spending spike | 13 | 85% | 100% | 85% |
| Profile mismatch | 21 | 0% | 24% | 24% |
| Fan-in | 27 | 52% | 56% | 4% |
| Fan-out | 17 | 100% | 94% | 88% |
| Circular flow | 22 | 32% | 64% | 55% |
| **Average** | | **70%** | **81%** | **62%** |

Gradient boosting again failed on new patterns, which supports the first decision. Isolation Forest is weak on Profile mismatch and Fan-in, so the rules must keep covering those.

## Limits

- Everything here is simulated by the team. The figures do not predict performance at a real bank.
- The training and test banks come from the same generator with different seeds, so they share its habits.
- Each pattern had 6 to 11 customers in the first test and 13 to 27 in the confirmation, so the figures for a single pattern are rough.
- The ranking looks back over a whole month. A live queue would have to rank customers day by day.

## Confirmation plan

This section was written after the first test and before the new test banks were made. It is a second attempt, and it is reported as one.

- **Candidate:** Isolation Forest, named in advance.
- **Unchanged:** the training banks, the settings chosen on May, the daily facts, the way customers are counted, and both parts of the pass mark.
- **New:** ten test banks, `stage3-confirm-1` to `stage3-confirm-10`, scored on June. There are ten instead of six so that the result is more reliable.
- **Run once.** If the candidate fails either part, the score stays out of the app and there is no third attempt on this design.

## Reproduce

Run from the repository root in Bash, with Python 3.11 or later, scikit-learn 1.9.0 and pandas installed. The test refuses to overwrite an existing result.

```sh
for name in train-1 train-2 train-3 train-4 test-1 test-2 test-3 test-4 test-5 test-6; do
  npm run ml:data -w @cleartrail/api -- --seed "stage3-$name" --prefix "../../ml-data/stage3/$name"
  npm run ml:features -w @cleartrail/api -- --prefix "../../ml-data/stage3/$name"
done
for n in 1 2 3 4 5 6; do
  npm run ml:rules -w @cleartrail/api -- --prefix "../../ml-data/stage3/test-$n"
done
cd ml-data/stage3
python ../../apps/api/src/ml/model_experiment.py tune --training train-{1,2,3,4} --settings settings.json
python ../../apps/api/src/ml/model_experiment.py test --training train-{1,2,3,4} --unseen test-{1,2,3,4,5,6} --settings settings.json --output result.json
```

For the confirmation, make `stage3-confirm-1` to `stage3-confirm-10` in the same way, including the rules, and run:

```sh
python ../../apps/api/src/ml/model_experiment.py test --candidate isolationForest --training train-{1,2,3,4} --unseen confirm-{1..10} --settings settings.json --output confirmation.json
```

Each bank needs about 45 MB of disk space.
