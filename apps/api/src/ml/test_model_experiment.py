"""Checks the counting rules behind the published results. Run with: python -m unittest"""

import json
import tempfile
import unittest
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd

import model_experiment as experiment

EPOCH = date(1970, 1, 1)


def millis(month, day):
    """Noon in India."""
    return ((date(2026, month, day) - EPOCH).days * 86_400 + 12 * 3_600) * 1_000 - 330 * 60_000


def make_bank(folder):
    """a: June crime with helper h. b: crime ended in May. c: crime in January. d: look-alike."""
    postings = {"a1": (5, 31), "a2": (6, 2), "b1": (5, 20), "c1": (1, 10), "d1": (6, 5)}
    history = {
        "seed": "s", "generatorVersion": "v",
        "profiles": {name: {} for name in "abcdeh"},
        "transactions": [{"id": key, "at": millis(*when)} for key, when in postings.items()],
    }
    def event(pattern, people, txns):
        return {
            "typology": pattern, "customerId": people[0],
            "participantIds": list(people), "transactionIds": txns,
        }
    labels = {
        "seed": "s", "version": "v",
        "scenarios": [
            event("Circular flow", "ah", ["a1", "a2"]), event("Burst", "b", ["b1"]),
            event("High value", "c", ["c1"]),
        ],
        "lookAlikes": [event("Property purchase", "d", ["d1"])],
    }
    rows = [
        ("a", "2026-06-01"), ("a", "2026-06-02"), ("a", "2026-06-20"), ("b", "2026-06-01"),
        ("c", "2026-06-01"), ("d", "2026-06-05"), ("h", "2026-06-02"),
    ]
    prefix = Path(folder) / "bank"
    Path(f"{prefix}.history.json").write_text(json.dumps(history), encoding="utf-8")
    Path(f"{prefix}.labels.json").write_text(json.dumps(labels), encoding="utf-8")
    pd.DataFrame(rows, columns=["customer_id", "day"]).assign(
        through_seq=1, postings=[1, 9, 2, 3, 4, 5, 6]
    ).to_csv(f"{prefix}.features.csv", index=False)
    return experiment.Bank(prefix)


class ExperimentTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.bank = make_bank(folder.name)

    def test_only_facts_reach_the_models(self):
        self.assertEqual(list(self.bank.features), ["postings"])

    def test_top_places_are_shared_between_equal_scores(self):
        scores, truth = np.array([9.0, 5, 5, 5, 1]), np.array([True, True, False, False, True])
        self.assertAlmostEqual(experiment.found_at_k(scores, truth, 2), 1 + 1 / 3)
        self.assertEqual(experiment.found_at_k(scores, truth, 5), 3)

    def test_days_after_an_event_are_left_out_of_training(self):
        # a: aftermath, the event day, aftermath. b: aftermath. c: long past. d: innocent. h: helper.
        self.assertEqual(self.bank.day_answers().tolist(), [-1, 1, -1, -1, 0, 0, -1])

    def test_a_held_out_pattern_is_never_a_training_example(self):
        self.assertEqual(self.bank.day_answers("Circular flow").tolist(), [-1, -1, -1, -1, 0, 0, -1])

    def test_monthly_answers_follow_the_plan(self):
        suspicious, left_out = self.bank.month_answers(experiment.JUNE)
        self.assertEqual((suspicious, left_out), ({"a"}, {"b", "h"}))
        suspicious, left_out = self.bank.month_answers(experiment.JUNE, only="Burst")
        self.assertEqual((suspicious, left_out), (set(), {"a", "b", "h"}))

    def test_a_customer_is_ranked_by_the_highest_day(self):
        days = self.bank.features["postings"].to_numpy(dtype=float)
        scores = experiment.customer_scores(self.bank, experiment.JUNE, days)
        self.assertEqual(scores["a"], 9)
        self.assertEqual(scores["e"], -np.inf)
        values, truth, people = experiment.ranking(self.bank, experiment.JUNE, scores)
        self.assertEqual((list(people), truth.tolist()), (["a", "c", "d", "e"], [True, False, False, False]))
        self.assertEqual(values[0], 9)

    def test_no_gain_when_both_methods_rank_alike(self):
        rng = np.random.default_rng(1)
        scores, truth = rng.random(100), rng.random(100) < 0.2
        self.assertEqual(experiment.difference_interval([(scores, scores, truth)], 50), [0, 0])


if __name__ == "__main__":
    unittest.main()
