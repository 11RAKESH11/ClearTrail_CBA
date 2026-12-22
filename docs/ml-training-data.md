# Training data for the risk model

The risk model learns from simulated customers. This page explains how that data is made and how it was checked. No real customer data is used.

## Why a second generator

The generator in `apps/api/src/simulation` tests the rules at their exact limits. Its suspicious customers have almost no everyday activity, and each pattern repeats the same amounts. That suits rule testing. A model trained on it could look accurate by spotting nearly empty accounts.

The generator in `apps/api/src/ml` works in this order:

1. Every customer gets an ordinary life for 180 days: income, rent, bills, shopping, transfers to friends, cash and some late-night payments. Amounts depend on occupation and income. A small share of accounts stay unused.
2. Customers are then chosen at random to carry out one of ten suspicious patterns. Amounts, timing and size vary, and about 45% are deliberately subtle.
3. The same number of other customers do something innocent that looks similar.

| Suspicious pattern | Innocent look-alike |
| --- | --- |
| High value | Property purchase |
| Burst | Bill day |
| Structuring | Festival takings |
| Pass-through | Bonus invested |
| Dormant reactivation | Seasonal account |
| Spending spike | Medical emergency |
| Profile mismatch | Vehicle sale |
| Fan-in | Group booking |
| Fan-out | Festival gifts |
| Circular flow | Shared expenses |

A default dataset has 600 customers, about 131,000 transactions, 120 suspicious events and 120 look-alikes. Answers are written to a separate file, so they cannot be used as model inputs by accident.

## Shortcut check

The check hides every labelled event and asks a classifier to find the suspicious customers from their everyday activity alone. A fair dataset scores about 0.5, the same as guessing. A score near 1.0 means the data gives the answer away.

| Dataset | Shortcut score |
| --- | ---: |
| Rule-testing generator, seed `cleartrail-ml-training` | 0.91 |
| New generator, seed `ml-a` | 0.57 |
| New generator, seed `ml-b` | 0.49 |
| New generator, seed `ml-c` | 0.42 |
| New generator, seed `ml-d` | 0.55 |

## Reproduce

Run from the repository root with Python 3.11 or later and scikit-learn installed. The `ml-data` folder is not committed. The command does not overwrite existing files.

```sh
npm run ml:data -w @cleartrail/api -- --seed ml-a --prefix ../../ml-data/a
python apps/api/src/ml/shortcut_check.py --history ml-data/a.history.json --labels ml-data/a.labels.json
```

## Limits

- The team designed the customers, the patterns and the look-alikes. Results on this data do not show how a model would perform at a real bank.
- The shortcut check covers the ten everyday measures it lists. It cannot rule out every possible clue.
- One dataset has only 12 examples of each pattern. Results for a single pattern need several datasets with different seeds.
