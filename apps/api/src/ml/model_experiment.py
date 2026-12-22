"""Train the risk models on simulated banks and compare them with the rules and a z-score.

`tune` uses only the training banks: January to April to train, May to choose settings.
`test` trains with those settings and scores June of banks no model has seen. It refuses to
overwrite an earlier result. The plan is in docs/ml-model-results.md. Never opens a database.
"""

import argparse
import json
import os
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

WORKERS = 4
os.environ.setdefault("OMP_NUM_THREADS", "3")

import numpy as np
import pandas as pd
from sklearn import __version__ as sklearn_version
from sklearn.ensemble import HistGradientBoostingClassifier, IsolationForest
from sklearn.metrics import average_precision_score

FEATURE_VERSION = "daily-1"
SEED = 42
K = 20
AFTERMATH = 30
IST_MS = 330 * 60_000
DAY_MS = 86_400_000


def period(first, last):
    """First and last day, counted from 1 January 1970."""
    epoch = date(1970, 1, 1)
    return (first - epoch).days, (last - epoch).days


TRAIN = period(date(2026, 1, 1), date(2026, 4, 30))
MAY = period(date(2026, 5, 1), date(2026, 5, 31))
JUNE = period(date(2026, 6, 1), date(2026, 6, 30))
# Identifiers and dates are not facts a model may use.
NOT_FEATURES = ["customer_id", "day", "through_seq"]
PATTERNS = (
    "High value", "Burst", "Structuring", "Pass-through", "Dormant reactivation",
    "Spending spike", "Profile mismatch", "Fan-in", "Fan-out", "Circular flow",
)
Z_FORMS = [
    {"log": log, "form": form} for log in (False, True) for form in ("largest", "highest", "overall")
]
FOREST_SETTINGS = [
    {"log": log, "max_samples": samples, "max_features": share}
    for log in (False, True) for samples in (256, 2048) for share in (0.5, 1.0)
]
BOOSTING_SETTINGS = [
    {"learning_rate": rate, "max_leaf_nodes": leaves, "min_samples_leaf": 20, "l2_regularization": l2}
    for rate, l2 in ((0.05, 1.0), (0.1, 10.0)) for leaves in (7, 15, 31)
]


def day_numbers(column):
    return (pd.to_datetime(column) - pd.Timestamp("1970-01-01")).dt.days


class Bank:
    """One simulated bank, with the answers kept apart from the facts."""

    def __init__(self, prefix):
        history = json.loads(Path(f"{prefix}.history.json").read_text(encoding="utf-8"))
        labels = json.loads(Path(f"{prefix}.labels.json").read_text(encoding="utf-8"))
        if (labels["seed"], labels["version"]) != (history["seed"], history["generatorVersion"]):
            raise ValueError("The labels do not belong to this history")
        self.seed = labels["seed"]
        rows = pd.read_csv(f"{prefix}.features.csv")
        rows["day"] = day_numbers(rows["day"])
        self.rows = rows
        self.answers = {}
        self.features = rows.drop(columns=NOT_FEATURES)
        self.customers = sorted(history["profiles"])
        self.look_alikes = {event["customerId"] for event in labels["lookAlikes"]}
        when = {
            txn["id"]: (txn["at"] + IST_MS) // DAY_MS
            for txn in history["transactions"]
        }
        self.events = [
            {
                "pattern": event["typology"], "customer": event["customerId"],
                "helpers": set(event["participantIds"]) - {event["customerId"]},
                "days": {when[txn] for txn in event["transactionIds"]},
            }
            for event in labels["scenarios"]
        ]

    def day_answers(self, without=None):
        """1 suspicious, 0 ordinary, -1 left out, for each row."""
        if without in self.answers:
            return self.answers[without]
        answers = np.zeros(len(self.rows), dtype=int)
        places = self.rows.groupby("customer_id").indices
        days = self.rows["day"].to_numpy()
        for event in self.events:
            for customer in {event["customer"]} | event["helpers"]:
                own = places.get(customer, np.empty(0, dtype=int))
                near = (days[own] >= min(event["days"])) & (days[own] <= max(event["days"]) + AFTERMATH)
                answers[own[near]] = -1
        for event in self.events:
            if event["pattern"] != without:
                own = places[event["customer"]]
                answers[own[np.isin(days[own], list(event["days"]))]] = 1
        self.answers[without] = answers
        return answers

    def month_answers(self, month, only=None):
        """Suspicious customers in the month, and those whose right answer is unclear."""
        first, last = month
        suspicious, others, unclear = set(), set(), set()
        for event in self.events:
            unclear |= event["helpers"]
            if any(first <= day <= last for day in event["days"]):
                (suspicious if only in (None, event["pattern"]) else others).add(event["customer"])
            elif first - AFTERMATH <= max(event["days"]) < first:
                unclear.add(event["customer"])
        return suspicious, (unclear | others) - suspicious


def in_period(bank, days):
    return bank.rows["day"].between(*days).to_numpy()


class Scaler:
    """Fill gaps with the usual value, then measure in standard deviations. Fitted on training only."""

    def __init__(self, features, log):
        self.log = log
        self.middle = features.median()
        values = self._values(features)
        self.mean, self.spread = values.mean(axis=0), values.std(axis=0)
        self.spread[self.spread == 0] = 1

    def _values(self, features):
        values = features.fillna(self.middle).to_numpy(dtype=float)
        return np.log1p(values) if self.log else values

    def __call__(self, features):
        return (self._values(features) - self.mean) / self.spread


def train(method, settings, banks, without=None):
    """Returns a function that turns daily facts into scores. Higher means more suspicious."""
    parts, answers = [], []
    for bank in banks:
        rows = in_period(bank, TRAIN)
        parts.append(bank.features[rows])
        answers.append(bank.day_answers(without)[rows])
        if without:
            hidden = bank.rows["customer_id"][rows].isin(
                {event["customer"] for event in bank.events if event["pattern"] == without}
            ).to_numpy()
            answers[-1] = np.where(hidden, -1, answers[-1])
    features, truth = pd.concat(parts), np.concatenate(answers)
    if method == "gradientBoosting":
        known = truth >= 0
        model = HistGradientBoostingClassifier(
            max_iter=200, early_stopping=False, random_state=SEED, **settings
        ).fit(features[known], truth[known])
        return lambda items: model.decision_function(items)
    if without:
        features = features[truth >= 0]
    scaler = Scaler(features, settings["log"])
    if method == "zScore":
        def z_score(items):
            z = scaler(items)
            return {
                "largest": lambda: np.abs(z).max(axis=1),
                "highest": lambda: z.max(axis=1),
                "overall": lambda: np.sqrt((z**2).mean(axis=1)),
            }[settings["form"]]()
        return z_score
    forest = IsolationForest(
        n_estimators=200, random_state=SEED, n_jobs=3,
        max_samples=settings["max_samples"], max_features=settings["max_features"],
    ).fit(scaler(features))
    def forest_score(items):
        return -forest.score_samples(scaler(items))

    forest_score.forest, forest_score.scaler = forest, scaler
    return forest_score


def customer_scores(bank, month, day_scores):
    """Each customer's highest daily score. Customers with no activity go last."""
    rows = bank.rows.loc[in_period(bank, month), ["customer_id"]].assign(score=day_scores)
    return rows.groupby("customer_id")["score"].max().reindex(bank.customers, fill_value=-np.inf)


def found_at_k(scores, truth, k=K):
    """Suspicious customers in the top K. Customers tied at the edge share the remaining places."""
    if len(scores) <= k:
        return float(truth.sum())
    edge = np.partition(scores, -k)[-k]
    above, tied = scores > edge, scores == edge
    return float(truth[above].sum() + truth[tied].mean() * (k - above.sum()))


def ranking(bank, month, scores, only=None):
    suspicious, left_out = bank.month_answers(month, only)
    kept = scores[~scores.index.isin(left_out)]
    return kept.to_numpy(dtype=float), kept.index.isin(suspicious), kept.index


def day_pr_auc(bank, month, day_scores):
    truth = bank.day_answers()[in_period(bank, month)]
    known = truth >= 0
    return float(average_precision_score(truth[known], day_scores[known]))


def tune(banks):
    chosen = {}
    grids = {"zScore": Z_FORMS, "isolationForest": FOREST_SETTINGS, "gradientBoosting": BOOSTING_SETTINGS}
    for method, grid in grids.items():
        def attempt(settings, method=method):
            score = train(method, settings, banks)
            precision, area = [], []
            for bank in banks:
                days = score(bank.features[in_period(bank, MAY)])
                values, truth, _ = ranking(bank, MAY, customer_scores(bank, MAY, days))
                precision.append(found_at_k(values, truth) / K)
                area.append(day_pr_auc(bank, MAY, days))
            return {
                "settings": settings, "precisionAt20": round(float(np.mean(precision)), 4),
                "dayPrAuc": round(float(np.mean(area)), 4),
            }

        with ThreadPoolExecutor(WORKERS) as pool:
            tried = list(pool.map(attempt, grid))
        tried.sort(key=lambda item: (-item["precisionAt20"], -item["dayPrAuc"]))
        chosen[method] = {**tried[0], "tried": tried}
    models = ("gradientBoosting", "isolationForest")
    candidate = max(models, key=lambda name: (chosen[name]["precisionAt20"], chosen[name]["dayPrAuc"]))
    return {
        "featureVersion": FEATURE_VERSION, "sklearnVersion": sklearn_version,
        "trainingSeeds": [bank.seed for bank in banks], "candidate": candidate, "methods": chosen,
    }


def rule_scores(prefix, bank, month):
    """Highest rule score per customer-day, and the customers the rules would have alerted on."""
    rules = pd.read_csv(f"{prefix}.rules.csv")
    rules["day"] = day_numbers(rules["day"])
    rows = bank.rows.loc[in_period(bank, month), ["customer_id", "day"]]
    matched = rows.merge(rules, how="left", on=["customer_id", "day"], validate="one_to_one")
    alerted = set(matched.loc[matched["alert"] == 1, "customer_id"])
    return matched["score"].fillna(0).to_numpy(dtype=float), alerted


def difference_interval(pairs, repeats=2_000):
    """95% interval for the gain in precision at K, drawing customers again within each bank."""
    rng = np.random.default_rng(SEED)
    gains = np.zeros(repeats)
    for first, second, truth in pairs:
        for i in range(repeats):
            pick = rng.integers(0, len(truth), len(truth))
            gains[i] += found_at_k(first[pick], truth[pick]) - found_at_k(second[pick], truth[pick])
    return [round(float(v), 4) for v in np.percentile(gains / (K * len(pairs)), [2.5, 97.5])]


def test(banks, prefixes, unseen, choice):
    if {bank.seed for bank in banks} & {bank.seed for bank in unseen}:
        raise ValueError("Test banks must not be training banks")
    methods = ("zScore", "isolationForest", "gradientBoosting")
    settings = {name: choice["methods"][name]["settings"] for name in methods}
    scorers = {name: train(name, settings[name], banks) for name in methods}
    summary = {name: [] for name in ("rules", *methods)}
    ranked = {name: [] for name in summary}
    queue = []
    for prefix, bank in zip(prefixes, unseen, strict=True):
        days, alerted = rule_scores(prefix, bank, JUNE)
        by_day = {"rules": days}
        by_day |= {name: score(bank.features[in_period(bank, JUNE)]) for name, score in scorers.items()}
        for name, day_scores in by_day.items():
            values, truth, people = ranking(bank, JUNE, customer_scores(bank, JUNE, day_scores))
            ranked[name].append((values, truth))
            flagged = people.isin(alerted)
            found = found_at_k(values, truth)
            summary[name].append({
                "precisionAt20": found / K, "recallAt20": found / int(truth.sum()),
                "dayPrAuc": day_pr_auc(bank, JUNE, day_scores),
                "lookAlikesInTop20": found_at_k(values, people.isin(bank.look_alikes) & ~truth),
                "missedByRulesFound": found_at_k(values, truth & ~flagged),
                "flaggedOnlyPrecisionAt20": found_at_k(values[flagged], truth[flagged]) / K,
            })
        queue.append({
            "customersRanked": len(truth), "suspicious": int(truth.sum()),
            "flaggedByRules": int(flagged.sum()),
            "suspiciousFlaggedByRules": int((flagged & truth).sum()),
        })

    def leave_out(job):
        """Train without one pattern, then look for only that pattern in the test banks."""
        pattern, name = job
        score = train(name, settings[name], banks, without=pattern)
        found = total = 0
        for bank in unseen:
            day_scores = score(bank.features[in_period(bank, JUNE)])
            values, truth, _ = ranking(
                bank, JUNE, customer_scores(bank, JUNE, day_scores), only=pattern
            )
            found += found_at_k(values, truth)
            total += int(truth.sum())
        return found, total

    jobs = [(pattern, name) for pattern in PATTERNS for name in methods]
    held_out, cases = {name: {} for name in methods}, {}
    with ThreadPoolExecutor(WORKERS) as pool:
        for (pattern, name), (found, total) in zip(jobs, pool.map(leave_out, jobs), strict=True):
            held_out[name][pattern] = round(found / total, 4) if total else None
            cases[pattern] = total

    candidate = choice["candidate"]
    averages = {
        name: {key: round(float(np.mean([bank[key] for bank in rows])), 4) for key in rows[0]}
        for name, rows in summary.items()
    }
    unseen_average = {name: round(float(np.mean([x for x in v.values() if x is not None])), 4) for name, v in held_out.items()}
    interval = {
        f"{name} minus {other}": difference_interval([
            (first[0], second[0], first[1])
            for first, second in zip(ranked[name], ranked[other], strict=True)
        ])
        for name in ("isolationForest", "gradientBoosting") for other in ("zScore", "rules")
    }
    first = averages[candidate]["precisionAt20"] > averages["zScore"]["precisionAt20"] and (
        interval[f"{candidate} minus zScore"][0] > 0
    )
    second = unseen_average[candidate] > unseen_average["zScore"]
    return {
        "synthetic": True, "featureVersion": FEATURE_VERSION, "sklearnVersion": sklearn_version,
        "trainingSeeds": choice["trainingSeeds"], "testSeeds": [bank.seed for bank in unseen],
        "candidate": candidate, "passed": bool(first and second),
        "passMark": {"beatsZScoreAt20": bool(first), "beatsZScoreOnUnseenPatterns": bool(second)},
        "settings": settings, "averages": averages, "gainInterval95": interval,
        "unseenPatternRecallAt20": {"average": unseen_average, "cases": cases, **held_out},
        "banks": queue, "precisionAt20ByBank": {
            name: [round(bank["precisionAt20"], 4) for bank in rows] for name, rows in summary.items()
        },
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stage", choices=("tune", "test"))
    parser.add_argument("--training", nargs="+", required=True, help="prefixes of the training banks")
    parser.add_argument("--unseen", nargs="+", default=[], help="prefixes of the test banks")
    parser.add_argument("--settings", required=True, help="written by tune, read by test")
    parser.add_argument(
        "--candidate", choices=("isolationForest", "gradientBoosting"),
        help="name the candidate for a confirmation test instead of using the best on May",
    )
    parser.add_argument("--output", help="where test writes its result")
    args = parser.parse_args()
    if args.stage == "test" and (not args.unseen or not args.output):
        parser.error("test needs --unseen and --output")
    if args.stage == "test" and Path(args.output).exists():
        parser.error("That result already exists. The final test is run once.")
    banks = [Bank(prefix) for prefix in args.training]
    if args.stage == "tune":
        result, target = tune(banks), args.settings
    else:
        choice = json.loads(Path(args.settings).read_text(encoding="utf-8"))
        if choice["trainingSeeds"] != [bank.seed for bank in banks]:
            raise ValueError("The settings were chosen on different training banks")
        if args.candidate:
            choice["candidate"] = args.candidate
        result, target = test(banks, args.unseen, [Bank(p) for p in args.unseen], choice), args.output
    with Path(target).open("x", encoding="utf-8") as file:
        file.write(json.dumps(result, indent=2) + "\n")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
