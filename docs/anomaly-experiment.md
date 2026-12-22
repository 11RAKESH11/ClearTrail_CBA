# Optional anomaly model card

ClearTrail’s optional Isolation Forest experiment uses version 2.0 synthetic postings and the `cleartrail-customer-day-v1` feature schema. The model version is `isolation-forest-spike-v1`. It uses scikit-learn 1.9.0.

Features use a customer’s prior active-day baseline and current posting, counterparty, pass-through, near-threshold, cash, off-hours and idle-day observations. Training uses months 1–4. Month 5 supplies the reference distribution for percentiles. Month 6 comes from a different generator seed. The labels are opened after inference to measure the held-out circular-flow typology. Counterfactual explanations measure each feature’s effect when replaced with its training median. [Isolation Forest API](https://scikit-learn.org/stable/modules/generated/sklearn.ensemble.IsolationForest.html)

| Held-out result | Isolation Forest | Z-score baseline |
| --- | ---: | ---: |
| Precision at 20 | 0% | 25% |
| Recall at 20 | 0% | 25% |
| Precision-recall AUC | 0.167 | 0.132 |
| False-positive rate at 20 | 1.28% | 0.96% |

The experiment ranked 1,578 active customer-days, including 20 labelled positive days. The precision-at-20 gate failed, so the release contains the offline experiment and uses the existing deterministic rules for the queue, alerts and account workflows.

## Reproduce the run

Run from the repository root with Python 3.11 or later and scikit-learn 1.9.0 installed. Use new output prefixes in a writable folder.

```sh
npx tsx apps/api/src/simulation/model-input-cli.ts --seed cleartrail-ml-training --prefix training
npx tsx apps/api/src/simulation/model-input-cli.ts --seed cleartrail-ml-holdout --prefix held-out
python apps/api/src/simulation/anomaly_experiment.py --training training.history.json --held-out held-out.history.json --labels held-out.labels.json --typology "Circular flow" --k 20
```
