from datetime import date, datetime

import pyarrow as pa
import pyarrow.parquet as pq
import pytest

from benchmark import repair_sensitivity as audit


def test_ties_are_exact_and_keep_the_earliest_policy():
    assert audit.choices([1, 1, 0]) == [0, 1]
    assert audit.choices([1, 1.00000001, 0]) == [1]
    with pytest.raises(ValueError):
        audit.choices([1, float("nan")])
    row = {"before": (0, 0, 0.1), "after": [(0, 1, 0.15), (1, 0, 0.05), (0, 0, 0.1)],
           "maxima": {method: [0, 1] for method in audit.SELECTORS}}
    results = audit.summarize([row])
    assert results["uniform_random"]["correct"] == 0.333333
    for method in audit.SELECTORS:
        assert results[method]["earliest"]["net_gain"] == -1
        assert results[method]["uniform_ties"] == {
            "correct": 0.5, "wrong": 0.5, "mae": 0.1, "net_gain": 0,
        }


def test_choices_ignore_hidden_counts_and_reference_target():
    case = audit.eligible()["GAUL-3218:2025-06"]
    mask = audit.frozen.MASK_PATTERNS[1]
    model, factors = [audit.load(f)["by_region"][case["region_id"]]
                      for f in ("residual_model.json", "factor_registry.json")]
    days = {d: (1, 400000) for d in range(1, 31)}
    first = audit.trial(case, days, mask, model, factors)
    days[10] = (5000, 400000)
    second = audit.trial(dict(case, aqua_d_target=0), days, mask, model, factors)
    assert first["maxima"] == second["maxima"]
    assert first["after"] != second["after"]
    assert first["maxima"]["highest_activity_neighbor"] == [0, 1, 2]


@pytest.mark.parametrize("boundary", [date, datetime])
def test_open_archive_requires_every_date_once_and_matches_counts(tmp_path, boundary):
    cid = "GAUL-3218:2025-06"
    cases = {cid: dict(audit.eligible()[cid], viirs_d=30, viirs_o=3000)}
    rows = [dict(ADM1_CODE=3218, date=boundary(2025, 6, d), D_viirs=1, O_viirs=100)
            for d in range(1, 31)]
    path = tmp_path / "synthetic.parquet"

    def read(records):
        pq.write_table(pa.Table.from_pylist(records), path)
        return audit.read_open(path, cases)

    assert len(read(rows)[cid]) == 30
    with pytest.raises(ValueError, match="Duplicate"):
        read(rows + rows[:1])
    with pytest.raises(ValueError, match="Incomplete"):
        read(rows[1:])
    with pytest.raises(ValueError, match="totals"):
        read([dict(rows[0], D_viirs=2), *rows[1:]])
    with pytest.raises(ValueError, match="Inconsistent"):
        read([dict(rows[0], D_viirs=101), *rows[1:]])


def test_partial_trial_set_cannot_produce_a_pooled_result():
    with pytest.raises(ValueError, match="exactly once"):
        audit.compare([])


def test_public_before_and_after_predictions(monkeypatch):
    results = audit.public_replay_check()["replays"]
    assert sum(r["reproduced_choices"] for r in results.values()) == 15
    assert sorted(r["correct_choices"] for r in results.values()) == [1, 1, 3, 3, 3]
    load = audit.load
    examples = load("equal_budget_repair_results.json")
    first = examples["replay_examples_2024_2025"][0]["candidate_blocks"][0]
    first["after_reveal"]["ai_pred_rate"] += 0.1
    monkeypatch.setattr(audit, "load", lambda name: examples if name.startswith("equal_budget") else load(name))
    with pytest.raises(ValueError, match="prediction mismatch"):
        audit.public_replay_check()


def test_full_pipeline_matches_frozen_selectors_on_synthetic_daily_counts(tmp_path, monkeypatch):
    # Synthetic allocation exercises the pipeline only. It cannot recover the true daily history.
    cases = audit.eligible()
    archive = []
    rows = {}
    for cid, case in cases.items():
        n = case["days_in_period"]
        rows[cid] = []
        for day in range(1, n + 1):
            d, o = [v // n + int(day <= v % n) for v in (case["viirs_d"], case["viirs_o"])]
            archive.append(dict(ADM1_CODE=int(case["region_id"].split("-")[1]),
                                date=date(case["year"], case["month"], day), D_viirs=d, O_viirs=o))
            rows[cid].append(audit.frozen.DailyRow(day, d, o, 0, 0))

    path = tmp_path / "synthetic.parquet"
    pq.write_table(pa.Table.from_pylist(archive), path)
    trials = audit.replay(path)
    expected = audit.frozen.run_equal_budget_repair_experiment(
        rows, list(cases.values()), audit.load("residual_model.json"),
        audit.load("factor_registry.json"), n_random_seeds=1)
    original_load = audit.load
    monkeypatch.setattr(audit, "load", lambda name: expected if name.startswith("equal_budget") else original_load(name))
    summary = audit.compare(trials)
    assert summary["pooled"]["trials"] == 216
    for mask in ("mid_month_9d", "late_month_9d"):
        stats = summary["by_mask"][mask]
        assert stats["highest_activity_neighbor"]["ties"] == 72
        assert stats["highest_activity_neighbor"]["uniform_ties"] == stats["uniform_random"]
    expected["pooled_2022_2025"]["selectors"]["highest_activity_neighbor"]["mae_after"] += 1
    with pytest.raises(ValueError, match="failed to reproduce"):
        audit.compare(trials)
