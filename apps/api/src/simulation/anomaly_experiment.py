"""Evaluate the optional model offline. This script never connects to ClearTrail."""

import argparse
import json
from collections import defaultdict, deque
from datetime import UTC, datetime, timedelta, timezone
from pathlib import Path
from statistics import mean

import numpy as np
from sklearn import __version__ as sklearn_version
from sklearn.ensemble import IsolationForest
from sklearn.metrics import auc, precision_recall_curve
from sklearn.preprocessing import StandardScaler


FEATURE_SCHEMA = "cleartrail-customer-day-v1"
MODEL_VERSION = "isolation-forest-spike-v1"
FEATURES = (
    "outflow_to_baseline", "inflow_to_baseline", "posting_count",
    "counterparty_count", "new_counterparty_share", "pass_through_ratio",
    "near_threshold_count", "cash_share", "off_hours_share", "idle_days",
)
IST = timezone(timedelta(hours=5, minutes=30))


def posting_time(millis):
    return datetime.fromtimestamp(millis / 1000, tz=UTC).astimezone(IST)


def month_number(day):
    return day.year * 12 + day.month


def read_history(path):
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    if data.get("schema") != "cleartrail-model-postings-v1":
        raise ValueError("Unsupported postings schema")
    return data


def prepare_features(history):
    """Build one row per active customer-day using postings through that day."""
    per_customer = defaultdict(lambda: defaultdict(list))
    owners = history["owners"]
    for txn in history["transactions"]:
        when = posting_time(txn["at"])
        source, target = owners.get(txn["source"]), owners.get(txn["target"])
        if source and source == target:
            per_customer[source][when.date()].append((when, 0, 0, None, txn))
            continue
        if source:
            per_customer[source][when.date()].append((when, txn["amountPaise"], 0, target, txn))
        if target:
            per_customer[target][when.date()].append((when, 0, txn["amountPaise"], source, txn))

    rows = []
    for customer, days in sorted(per_customer.items()):
        inflows, outflows = deque(maxlen=30), deque(maxlen=30)
        counterparties = set()
        previous = None
        for day, postings in sorted(days.items()):
            inflow = sum(posting[2] for posting in postings)
            outflow = sum(posting[1] for posting in postings)
            peers = {posting[3] for posting in postings if posting[3]}
            count = len(postings)
            values = (
                outflow / max(1, mean(outflows)) if outflows else 0,
                inflow / max(1, mean(inflows)) if inflows else 0,
                count,
                len(peers),
                len(peers - counterparties) / len(peers) if peers else 0,
                min(inflow, outflow) / inflow if inflow else 0,
                sum(90_000_000 <= item[4]["amountPaise"] <= 100_000_000 for item in postings),
                sum(item[4]["type"] in ("DEPOSIT", "WITHDRAWAL") for item in postings) / count,
                sum(item[0].hour >= 22 or item[0].hour < 6 for item in postings) / count,
                (day - previous).days if previous else 0,
            )
            rows.append(((customer, day), values))
            previous = day
            inflows.append(inflow)
            outflows.append(outflow)
            counterparties.update(peers)
    return rows


def cohort(rows, first, last):
    selected = [(key, values) for key, values in rows if first <= month_number(key[1]) <= last]
    if not selected:
        raise ValueError("The required chronological cohort is empty")
    return [key for key, _ in selected], np.asarray([values for _, values in selected], dtype=float)


def score_with_explanations(model, scaled_training, calibration, samples):
    anomalies = -model.score_samples(samples)
    reference = np.sort(-model.score_samples(calibration))
    percentiles = np.searchsorted(reference, anomalies, side="right") * 100 / len(reference)
    typical = np.median(scaled_training, axis=0)
    highest = int(np.argmax(anomalies))
    row = samples[highest]
    counterfactuals = np.repeat(row[None, :], len(FEATURES), axis=0)
    np.fill_diagonal(counterfactuals, typical)
    effects = anomalies[highest] + model.score_samples(counterfactuals)
    contributions = [
        {"feature": FEATURES[index], "counterfactualScoreChange": float(effects[index])}
        for index in np.argsort(-np.abs(effects))[:3]
    ]
    return anomalies, float(percentiles[highest]), contributions


def compare(test_keys, metrics, history, labels, typology, k):
    if labels["seed"] != history["seed"] or labels["version"] != history["generatorVersion"]:
        raise ValueError("Evaluation labels do not belong to this synthetic history")
    dates = {txn["id"]: posting_time(txn["at"]).date() for txn in history["transactions"]}
    positives, unrelated = set(), set()
    for scenario in labels["scenarios"]:
        customer = scenario["customerId"]
        # Rank the initiating subject's completing day. Other labelled scenario-days
        # are excluded from the held-out test so they cannot count as true negatives.
        dates_for_scenario = {(customer, dates[txn]) for txn in scenario["transactionIds"]}
        if scenario["typology"] == typology:
            positives.add((customer, dates[scenario["transactionIds"][-1]]))
        else:
            unrelated.update(dates_for_scenario)
    indexes = [i for i, key in enumerate(test_keys) if key not in unrelated]
    truth = np.asarray([test_keys[index] in positives for index in indexes], dtype=int)
    if not 0 < truth.sum() < len(truth) or not 1 <= k <= len(truth):
        raise ValueError("The held-out cohort needs positive and negative days and at least K rows")
    results = {}
    for name, scores in metrics.items():
        eligible = scores[indexes]
        selected = np.argsort(-eligible, kind="stable")[:k]
        true_positives = int(truth[selected].sum())
        precision, recall, _ = precision_recall_curve(truth, eligible)
        results[name] = {
            "precisionAtK": true_positives / k,
            "recallAtK": true_positives / int(truth.sum()),
            "prAuc": float(auc(recall, precision)),
            "falsePositiveRateAtK": (k - true_positives) / int((truth == 0).sum()),
        }
    return results, int(truth.sum()), len(truth)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--training", required=True)
    parser.add_argument("--held-out", required=True)
    parser.add_argument("--labels", required=True)
    parser.add_argument("--typology", default="Circular flow")
    parser.add_argument("--k", type=int, default=20)
    args = parser.parse_args()
    training, held_out = read_history(args.training), read_history(args.held_out)
    if training["seed"] == held_out["seed"]:
        raise ValueError("Training and held-out histories require distinct generator seeds")
    train_rows, test_rows = prepare_features(training), prepare_features(held_out)
    first = min(month_number(day) for (_, day), _ in train_rows)
    _, train = cohort(train_rows, first, first + 3)
    _, calibration = cohort(train_rows, first + 4, first + 4)
    test_keys, test = cohort(test_rows, first + 5, first + 5)
    scaler = StandardScaler().fit(train)
    scaled_train, scaled_calibration, scaled_test = map(scaler.transform, (train, calibration, test))
    forest = IsolationForest(random_state=42).fit(scaled_train)
    scores, example_percentile, contributions = score_with_explanations(
        forest, scaled_train, scaled_calibration, scaled_test
    )
    # Labels are first opened after feature generation, fitting, calibration and inference.
    labels = json.loads(Path(args.labels).read_text(encoding="utf-8"))
    results, positives, days = compare(
        test_keys, {"isolationForest": scores, "zScore": np.max(np.abs(scaled_test), axis=1)},
        held_out, labels, args.typology, args.k,
    )
    print(json.dumps({
        "synthetic": True, "modelVersion": MODEL_VERSION, "featureSchema": FEATURE_SCHEMA,
        "sklearnVersion": sklearn_version, "trainingSeed": training["seed"],
        "heldOutSeed": held_out["seed"], "holdoutTypology": args.typology, "k": args.k,
        "evaluatedCustomerDays": days, "positiveCustomerDays": positives, **results,
        "precisionGatePassed": results["isolationForest"]["precisionAtK"] > results["zScore"]["precisionAtK"],
        "examplePercentile": example_percentile, "exampleContributions": contributions,
    }, indent=2))


if __name__ == "__main__":
    main()
