from benchmark.city_method_table import METHODS, OUT, boxes, lowest, render


def test_committed_table_is_current():
    assert OUT.read_text(encoding="utf-8") == render()


def test_table_uses_the_repaired_audit():
    data = [c["eval_2022_2025"] for c in boxes()]
    assert len(data) == 42
    assert abs(sum(s["raw_mae"] for s in data) / 42 - 0.018316) < 1e-6
    assert abs(sum(s["residual_ai_mae"] for s in data) / 42 - 0.022497) < 1e-6


def test_ties_are_shared():
    assert lowest(dict.fromkeys(METHODS, 0.1)) == set(METHODS)
