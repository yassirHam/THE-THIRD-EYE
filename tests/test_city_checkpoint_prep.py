import ast
import calendar
import json
from pathlib import Path

import pytest

from benchmark import city_checkpoint_prep as prep
from benchmark import city_direction_audit as audit

REPO_ROOT = Path(__file__).resolve().parents[1]


def _make_tile_rows(years=(2016, 2017, 2018, 2020, 2021, 2022), fire_years=(2016, 2017, 2018, 2022)):
    rows = {}
    for y in years:
        for m in range(1, 5):
            for d in range(1, calendar.monthrange(y, m)[1] + 1):
                fire = int(d == 1 and y in fire_years)
                rows[f"{y}-{m:02d}-{d:02d}"] = {
                    "aqua_present": 1,
                    "viirs_present": 1,
                    "D_aqua": fire * (2 if y == 2022 else 1),
                    "O_aqua": 800,
                    "D_viirs": fire,
                    "O_viirs": 800,
                }
    return rows


def test_inspect_and_export_open_strips_sealed_years_and_feeds_direction_audit(tmp_path):
    cohort = json.loads(prep.SOURCE.read_text(encoding="utf-8"))["cities"]
    h17v05_cities = [c for c in cohort if c["tiles"] == ["h17v05"]]
    assert len(h17v05_cities) >= 7

    src = tmp_path / "drive_ckpts"
    dst = tmp_path / "open_only"
    src.mkdir()

    # Write a legacy v1 bare checkpoint containing sealed 2020-2021 keys
    rows = _make_tile_rows()
    tile_payload = {c["city_id"]: rows for c in h17v05_cities}
    src_file = src / "h17v05.json"
    original_text = json.dumps(tile_payload)
    src_file.write_text(original_text, encoding="utf-8")

    # 1. Inspect reports v1 legacy + sealed keys + zero modification
    info = prep.inspect_checkpoints(src)
    assert info["n_tiles_present"] == 1
    assert info["n_tiles_v1_legacy"] == 1
    assert info["tiles"]["h17v05"]["has_sealed_2020_2021_keys"] is True
    assert info["tiles"]["h17v05"]["needs_jan_v2_refresh"] is True
    assert src_file.read_text(encoding="utf-8") == original_text

    # 2. Export-open strips all 2020-2021 keys and leaves source untouched
    exp = prep.export_open_only_checkpoints(src, dst)
    assert exp["n_tiles_exported"] == 1
    assert exp["exported_tiles"] == ["h17v05"]
    assert exp["sealed_2020_2021_day_rows_stripped"] > 0
    assert src_file.read_text(encoding="utf-8") == original_text

    # 3. Direct city_direction_audit succeeds on the sanitized open-only dir
    audit_report = audit._audit(h17v05_cities, dst)
    assert audit_report["source"] == "local_open_checkpoints"
    assert audit_report["summary"]["n_unavailable"] == 0
    assert audit_report["summary"]["n_direction_scored"] > 0
    # Reject identical src == dst
    with pytest.raises(ValueError, match="must differ"):
        prep.export_open_only_checkpoints(src, src)


def test_diagnose_raw_only_folds_identifies_loyo_and_zero_detection_causes(tmp_path):
    cohort = json.loads(prep.SOURCE.read_text(encoding="utf-8"))["cities"]
    raw_h17 = [c for c in cohort if c["status"] == "raw_only" and c["tiles"] == ["h17v05"]]
    assert len(raw_h17) >= 3

    open_dir = tmp_path / "open"
    open_dir.mkdir()

    # City 0: zero detections in either sensor across 2016-2018
    # City 1: detections only in 2016 -> leaving 2016 out yields zero detections (loyo_fold_zero_detection)
    # City 2: Aqua detections only, zero VIIRS detections -> single_sensor_detections_only
    c0_rows = _make_tile_rows(years=(2016, 2017, 2018), fire_years=())
    c1_rows = _make_tile_rows(years=(2016, 2017, 2018), fire_years=(2016,))
    c2_rows = _make_tile_rows(years=(2016, 2017, 2018), fire_years=(2016, 2017, 2018))
    for r in c2_rows.values():
        r["D_viirs"] = 0

    payload = {
        "checkpoint_schema_version": 2,
        "tile_tag": "h17v05",
        "aqua_dates_deduplicated": True,
        "viirs_dates_deduplicated": True,
        "cities": {
            raw_h17[0]["city_id"]: c0_rows,
            raw_h17[1]["city_id"]: c1_rows,
            raw_h17[2]["city_id"]: c2_rows,
        },
    }
    (open_dir / "h17v05.json").write_text(json.dumps(payload), encoding="utf-8")

    diag = prep.diagnose_raw_only_folds(open_dir)
    by_id = {c["city_id"]: c for c in diag["cities"]}
    assert by_id[raw_h17[0]["city_id"]]["cause"] == "no_detections_either_sensor"
    assert by_id[raw_h17[1]["city_id"]]["cause"] == "loyo_fold_zero_detection"
    assert by_id[raw_h17[1]["city_id"]]["failed_loyo_holdout_years"] == [2016]
    assert by_id[raw_h17[2]["city_id"]]["cause"] == "single_sensor_detections_only"


def test_unified_colab_notebook_syntax_and_guardrails():
    nb_path = REPO_ROOT / "notebooks" / "THE_THIRD_EYE_City_Checkpoint_Audit_Colab.ipynb"
    assert nb_path.is_file()
    nb = json.loads(nb_path.read_text(encoding="utf-8"))
    code_cells = ["".join(c["source"]) for c in nb["cells"] if c["cell_type"] == "code"]
    assert len(code_cells) == 5
    for src in code_cells:
        ast.parse(src)
    joined = "\n".join(code_cells)
    assert "AUTO_REPAIR_LEGACY_V1_JAN = True" in joined
    assert "AUTO_RUN_NEW_REGION_PILOT = True" in joined
    assert "ensure_earthdata_login" in joined
    assert "export_open_only_checkpoints" in joined
    assert "diagnose_raw_only_folds" in joined
    assert "OPEN_YEARS = [2016, 2017, 2018, 2019, 2022, 2023, 2024, 2025]" in joined
    assert 'pilot_qual.get("status") == "eligible_for_evaluation"' in joined
    assert "tile_masks_for_bbox" in joined
    assert "rte.tile_masks(" not in joined
    assert "the_third_eye_colab_audit_bundle.zip" in joined
    assert (REPO_ROOT / "docs" / "CITY_COVERAGE_REVIEW.md").is_file()
    assert (REPO_ROOT / "docs" / "CITY_CHECKPOINT_COLAB.md").is_file()
    assert (REPO_ROOT / "docs" / "CITY_DIRECTION_AUDIT.md").is_file()
