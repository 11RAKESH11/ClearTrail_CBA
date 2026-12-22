"""Write the approved Isolation Forest to a file the application can read without Python.

Trains exactly as the confirmation test did, so the exported model is the one that passed.
Also writes sample rows with their scikit-learn scores, which a test compares with the application.
"""

import argparse
import base64
import gzip
import json
from pathlib import Path

import numpy as np
from sklearn import __version__ as sklearn_version
from sklearn.ensemble._iforest import _average_path_length

import model_experiment as experiment

MODEL_VERSION = "isolation-forest-1"
SAMPLES = 40


def packed(values, kind):
    return base64.b64encode(np.asarray(values, dtype=kind).tobytes()).decode("ascii")


def pack_forest(forest):
    """Nodes are stored depth first, so the left branch always follows its parent.

    `split` holds the column to test, or -1 at the end of a path. `value` holds the split point,
    or the path length at the end. Split points are rounded down to 32 bits, which cannot change
    a comparison because scikit-learn compares 32-bit inputs.
    """
    starts, split, right, value = [], [], [], []
    for tree, columns in zip(forest.estimators_, forest.estimators_features_, strict=True):
        nodes, start = tree.tree_, len(split)
        starts.append(start)
        depth = np.zeros(nodes.node_count)
        for node in range(nodes.node_count):
            left, other = nodes.children_left[node], nodes.children_right[node]
            if left == -1:
                split.append(-1)
                right.append(0)
                value.append(depth[node] + _average_path_length(nodes.n_node_samples[[node]])[0])
                continue
            if left != node + 1:
                raise ValueError("The tree is not stored depth first")
            depth[left] = depth[other] = depth[node] + 1
            threshold = np.float32(nodes.threshold[node])
            if threshold > nodes.threshold[node]:
                threshold = np.nextafter(threshold, np.float32(-np.inf))
            split.append(int(columns[nodes.feature[node]]))
            right.append(start + int(other))
            value.append(threshold)
    return {
        "starts": packed(starts, "<i4"), "split": packed(split, "<i1"),
        "right": packed(right, "<i4"), "value": packed(value, "<f4"),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--training", nargs="+", required=True)
    parser.add_argument("--confirmation", required=True, help="result of the passed confirmation")
    parser.add_argument("--output", required=True, help="model file, ending in .json.gz")
    parser.add_argument("--samples", required=True, help="sample rows for the comparison test")
    args = parser.parse_args()
    result = json.loads(Path(args.confirmation).read_text(encoding="utf-8"))
    banks = [experiment.Bank(prefix) for prefix in args.training]
    if result["candidate"] != "isolationForest" or not result["passed"]:
        raise ValueError("Only a model that passed its test may be exported")
    if result["trainingSeeds"] != [bank.seed for bank in banks]:
        raise ValueError("These are not the banks the approved model was trained on")

    score = experiment.train("isolationForest", result["settings"]["isolationForest"], banks)
    forest, scaler = score.forest, score.scaler
    may = experiment.pd.concat(
        [bank.features[experiment.in_period(bank, experiment.MAY)] for bank in banks]
    )
    may_scores = score(may)
    denominator = len(forest.estimators_) * _average_path_length(np.array([forest.max_samples_]))[0]
    model = {
        "modelVersion": MODEL_VERSION, "featureVersion": experiment.FEATURE_VERSION,
        "sklearnVersion": sklearn_version, "columns": list(may.columns),
        # Gaps are filled with the usual value, then log(1 + x), then standard deviations.
        "typical": scaler.middle.tolist(), "mean": scaler.mean.tolist(),
        "spread": scaler.spread.tolist(), "denominator": float(denominator),
        # Scores of ordinary months in the training banks, used to turn a score into a percentile.
        "reference": np.quantile(may_scores, np.linspace(0, 1, 1_001)).tolist(),
        "forest": pack_forest(forest),
    }
    Path(args.output).parent.mkdir(parents=True, exist_ok=True)
    Path(args.output).write_bytes(gzip.compress(json.dumps(model).encode("utf-8"), 9, mtime=0))

    order = np.argsort(may_scores, kind="stable")
    chosen = order[np.linspace(0, len(order) - 1, SAMPLES).astype(int)]
    rows = may.iloc[chosen].astype(object).where(may.iloc[chosen].notna(), None)
    samples = [
        {"facts": row, "score": float(may_scores[index])}
        for row, index in zip(rows.to_dict("records"), chosen, strict=True)
    ]
    Path(args.samples).write_text(json.dumps(samples, indent=1) + "\n", encoding="utf-8")
    print(json.dumps({
        "modelVersion": MODEL_VERSION, "trees": len(forest.estimators_),
        "nodes": sum(tree.tree_.node_count for tree in forest.estimators_),
        "kilobytes": round(Path(args.output).stat().st_size / 1024),
    }))


if __name__ == "__main__":
    main()
