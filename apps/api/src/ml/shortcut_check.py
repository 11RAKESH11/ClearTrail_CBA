"""Check whether synthetic data gives suspicious customers away without their suspicious activity.

Every labelled event is hidden first. A classifier then tries to pick out the suspicious customers
from what is left: their everyday activity. A fair dataset scores about 0.5, the same as guessing.
A score near 1.0 means a model could look accurate without learning any suspicious pattern.
"""

import argparse
import json
from collections import defaultdict
from pathlib import Path

import numpy as np
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import StratifiedKFold, cross_val_predict

DAY_MS = 86_400_000
FEATURES = (
    "postings", "active_days", "total_in", "total_out", "median_amount", "largest_amount",
    "cash_share", "first_day", "last_day", "accounts",
)


def read_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def everyday_features(history, labels):
    owners = history["owners"]
    events = labels["scenarios"] + labels["lookAlikes"] + labels.get("groups", [])
    hidden = {txn for event in events for txn in event["transactionIds"]}
    last = max(txn["at"] for txn in history["transactions"])
    accounts = defaultdict(int)
    for customer in owners.values():
        accounts[customer] += 1
    postings = defaultdict(list)
    for txn in history["transactions"]:
        if txn["id"] in hidden:
            continue
        source, target = owners.get(txn["source"]), owners.get(txn["target"])
        day = (txn["at"] - last) // DAY_MS
        cash = txn["type"] in ("DEPOSIT", "WITHDRAWAL")
        for customer in {source, target} - {None}:
            postings[customer].append((day, txn["amountPaise"], customer == target, cash))

    customers = sorted(accounts)
    rows = []
    for customer in customers:
        own = postings[customer]
        amounts = [amount for _, amount, _, _ in own] or [0]
        days = [day for day, _, _, _ in own] or [-1_000]
        rows.append((
            len(own), len(set(days)), sum(p[1] for p in own if p[2]),
            sum(p[1] for p in own if not p[2]), np.median(amounts), max(amounts),
            sum(p[3] for p in own) / max(1, len(own)), min(days), max(days), accounts[customer],
        ))
    return customers, np.asarray(rows, dtype=float)


def read_bank(history_file, labels_file):
    history, labels = read_json(history_file), read_json(labels_file)
    if labels["seed"] != history["seed"] or labels["version"] != history["generatorVersion"]:
        raise ValueError("The labels do not belong to this history")
    return history, labels


def shortcut_score(features, truth):
    """How well a classifier finds the wanted customers: 0.5 is guessing, 1.0 is always right."""
    model = RandomForestClassifier(n_estimators=300, min_samples_leaf=3, random_state=42, n_jobs=4)
    folds = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
    guesses = cross_val_predict(model, features, truth, cv=folds, method="predict_proba")[:, 1]
    strongest = np.argsort(-model.fit(features, truth).feature_importances_)[:3]
    return round(float(roc_auc_score(truth, guesses)), 3), [FEATURES[i] for i in strongest]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--history", required=True)
    parser.add_argument("--labels", required=True)
    args = parser.parse_args()
    history, labels = read_bank(args.history, args.labels)
    customers, features = everyday_features(history, labels)
    suspicious = {event["customerId"] for event in labels["scenarios"]}
    truth = np.asarray([customer in suspicious for customer in customers], dtype=int)
    score, strongest = shortcut_score(features, truth)
    print(json.dumps({
        "generatorVersion": labels["version"], "seed": labels["seed"],
        "customers": len(customers), "suspiciousCustomers": int(truth.sum()),
        "shortcutScore": score,
        "medianEverydayPostings": {
            "suspicious": float(np.median(features[truth == 1, 0])),
            "others": float(np.median(features[truth == 0, 0])),
        },
        "strongestClues": strongest,
    }, indent=2))


if __name__ == "__main__":
    main()
