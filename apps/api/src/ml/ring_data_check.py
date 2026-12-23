"""Check that simulated banks with fraud rings are a fair test for the ring finder.

Two questions are asked of banks made with `npm run ml:data -- --rings`:

1. Does everyday activity give ring members away? Every labelled payment is hidden, and a classifier
   tries to find the members from what is left. A fair bank scores about 0.5, the same as guessing.
   Accounts nobody uses are left out, because they can never be in a ring.
2. Does one simple fact about a group, such as its size, tell rings from innocent groups? A score of
   1.0 would mean the ring finder could pass its test without following any money.
"""

import argparse
import json
from collections import Counter

import numpy as np
from sklearn.metrics import roc_auc_score

from shortcut_check import everyday_features, read_bank, shortcut_score

HOUR_MS = 3_600_000
GROUP_FACTS = (
    "members", "transfers between members", "money moved", "largest transfer",
    "days from first to last payment", "usual hours between payments",
)


def group_facts(group, postings, owners):
    payments = [postings[txn] for txn in group["transactionIds"]]
    between = [p["amountPaise"] for p in payments if p["source"] in owners and p["target"] in owners]
    times = sorted(payment["at"] for payment in payments)
    return (
        len(group["memberIds"]), len(between), sum(between), max(between),
        (times[-1] - times[0]) / HOUR_MS / 24, np.median(np.diff(times)) / HOUR_MS,
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--prefix", nargs="+", required=True, help="one for each bank")
    args = parser.parse_args()

    banks, facts, is_ring, kinds = [], [], [], Counter()
    for prefix in args.prefix:
        history, labels = read_bank(f"{prefix}.history.json", f"{prefix}.labels.json")
        rings = [group for group in labels["groups"] if group["ring"]]
        members = {member for ring in rings for member in ring["memberIds"]}
        customers, features = everyday_features(history, labels)
        truth = np.asarray([customer in members for customer in customers], dtype=int)
        in_use = features[:, 0] > 1  # An unused account only has its opening deposit.
        score, _ = shortcut_score(features[in_use], truth[in_use])
        banks.append({
            "seed": labels["seed"], "accountsInUse": int(in_use.sum()), "rings": len(rings),
            "ringMembers": len(members), "innocentGroups": len(labels["groups"]) - len(rings),
            "everydayActivityScore": score,
        })
        postings = {txn["id"]: txn for txn in history["transactions"]}
        for group in labels["groups"]:
            facts.append(group_facts(group, postings, history["owners"]))
            is_ring.append(group["ring"])
            kinds[f"{group['pattern']} ({group['variant']})"] += 1

    # A fact that is lower for rings is as useful as one that is higher, so both count.
    scores = [roc_auc_score(is_ring, column) for column in np.asarray(facts, dtype=float).T]
    print(json.dumps({
        "banks": banks,
        "oneFactScores": {
            fact: round(float(max(score, 1 - score)), 2) for fact, score in zip(GROUP_FACTS, scores)
        },
        "groups": dict(sorted(kinds.items())),
    }, indent=2))


if __name__ == "__main__":
    main()
