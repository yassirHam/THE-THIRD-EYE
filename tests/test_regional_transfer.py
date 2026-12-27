import csv
from datetime import date, timedelta
import json

import pytest

from benchmark.run_regional_transfer import PROTOCOL_PATH, ROOT, Support, count, period, read_daily, run
from benchmark import register_transfer, run_regional_transfer, run_sealed_transfer
from pipeline.acquisition import regional_transfer_earthdata as earthdata
from pipeline.acquisition.archive_availability import days_covered
from pipeline.acquisition.regional_transfer_earthdata import REGISTERED_BOUNDS, tile_masks, write_year


def _protocol_and_donors():
    protocol = json.loads(PROTOCOL_PATH.read_text(encoding="utf-8"))
    models = json.loads((ROOT / "benchmark" / "residual_model.json").read_text(encoding="utf-8"))
    return protocol, [models["by_region"][region] for region in protocol["shared_donor_ids"]]


def _synthetic_days(protocol):
    daily = {}
    for year in protocol["training_years"] + protocol["evaluation_years"]:
        day = date(year, 1, 1)
        while day.year == year:
            daily[day] = {
                "aqua": Support(1, 1000, day.month + year % 2, 800),
                "viirs": Support(1, 1000, day.month * 2, 900),
            }
            day += timedelta(days=1)
    return daily


def test_transfer_uses_earlier_local_training_and_common_eligible_months():
    protocol, donors = _protocol_and_donors()
    daily = _synthetic_days(protocol)
    daily[date(2025, 1, 1)]["viirs"] = Support(0, 0, 0, 0)
    qualification = run(daily, 1000, protocol, donors, qualification_only=True)
    assert qualification["status"] == "eligible_for_evaluation"
    assert qualification["eligible_evaluation_months"] == 47
    assert "cases" not in qualification
    assert "methods" not in qualification
    result = run(daily, 1000, protocol, donors)
    assert result["status"] == "evaluated"
    assert result["eligible_evaluation_months"] == 47
    assert result["excluded_months"] == {"2025-01": ["viirs_missing_file"]}
    assert result["local_model"]["training_years"] == [2016, 2017, 2018]
    card = result["evidence_card"]
    for metrics in result["methods"].values():
        assert metrics["correct"] + metrics["wrong"] + metrics["withheld"] == 47
        assert metrics["intervals_95"]["mae"][0] <= metrics["mae"] <= metrics["intervals_95"]["mae"][1]
    assert card["correct"] == result["methods"]["shared_residual"]["correct"]
    assert card["case_month"] in {case["month"] for case in result["cases"]}
    assert result["repair"]["distinct_months"] == 47
    assert result["repair"]["mask_trials"] == 47 * 3
    assert result["repair"]["observed_mask_status"] == "no_qualifying_training_outage"
    for trial in result["repair"]["trials"]:
        assert all(len(block) == 3 for block in trial["candidate_blocks"])
        assert trial["choice_mattered"] in {"helped", "tied", "worse"}

    for day, values in daily.items():
        if day.year == 2022:
            aqua = values["aqua"]
            values["aqua"] = Support(aqua.files, aqua.processed, 0, aqua.usable)
    rescored = run(daily, 1000, protocol, donors)
    assert rescored["local_model"] == result["local_model"]
    for original, changed in zip(result["cases"], rescored["cases"], strict=True):
        assert original["baseline_rate"] == changed["baseline_rate"]
        assert original["predictions"]["shared_residual"]["rate"] == changed["predictions"]["shared_residual"]["rate"]
        assert original["predictions"]["local_residual"]["direction"] == changed["predictions"]["local_residual"]["direction"]


def test_insufficient_overlap_does_not_generate_a_card():
    protocol, donors = _protocol_and_donors()
    daily = _synthetic_days(protocol)
    for day in daily:
        if day.year in (2022, 2023):
            daily[day]["viirs"] = Support(1, 999, 0, 500)
    result = run(daily, 1000, protocol, donors)
    assert result["status"] == "insufficient_overlap"
    assert result["eligible_evaluation_months"] == 24
    assert result["excluded_months"]["2022-01"] == ["viirs_incomplete_footprint"]
    assert result["evidence_card"] is None


def test_observed_repair_mask_comes_from_training_dates_only():
    protocol, donors = _protocol_and_donors()
    daily = _synthetic_days(protocol)
    for day in (2, 3, 4, 5, 10, 11, 12, 19, 20, 21):
        daily[date(2017, 2, day)]["viirs"] = Support(0, 0, 0, 0)
        daily[date(2022, 1, day)]["viirs"] = Support(0, 0, 0, 0)
    repair = run(daily, 1000, protocol, donors)["repair"]
    assert repair["observed_mask"]["source_month"] == "2017-02"
    assert repair["observed_mask"]["blocks"] == ((2, 3, 4), (10, 11, 12), (19, 20, 21))
    assert repair["distinct_months"] == 47
    assert repair["mask_trials"] == 47 * 4
    assert all(trial["month"] != "2022-01" for trial in repair["trials"])


def test_missing_export_rows_and_quarantined_dates_fail_closed(tmp_path):
    protocol, _ = _protocol_and_donors()
    source = tmp_path / "daily.csv"
    header = (
        "date,protocol_sha256,footprint_cells,aqua_files,aqua_processed,aqua_d,aqua_o,"
        "viirs_files,viirs_processed,viirs_d,viirs_o\n"
    )
    source.write_text(header + "2020-01-01,hash,1000,1,1000,0,500,1,1000,0,400\n")
    with pytest.raises(ValueError, match="unexpected or duplicate day"):
        read_daily([source], protocol, "hash")
    source.write_text(header + "2016-01-01,hash,1000,1,1000,0,500,0,0,0,0\n")
    with pytest.raises(ValueError, match="Missing export rows"):
        read_daily([source], protocol, "hash")


def test_zero_detections_with_usable_observations_remain_eligible():
    observed = Support(1, 1000, 0, 500)
    assert period([{"aqua": observed, "viirs": observed}], 1000) == (
        {"aqua": (0, 500), "viirs": (0, 500)}, [],
    )
    assert count("1000.0") == 1000
    with pytest.raises(ValueError, match="integer count"):
        count("1000.5")


def test_lp_daac_export_requires_every_registered_tile(tmp_path):
    assert {name: int(mask.sum()) for name, mask in tile_masks(REGISTERED_BOUNDS).items()} == {
        "h30v10": 32778, "h31v10": 9270,
    }
    path = tmp_path / "top_end_daily_2017.csv"
    first, second = "2017-01-01", "2017-01-02"
    left = {first: [10, 2, 8], second: [10, 0, 8]}
    right = {first: [7, 0, 7]}
    write_year(path, 2017, "hash", 17, {
        "aqua": {"left": left, "right": right},
        "viirs": {"left": left, "right": right},
    })
    with path.open(newline="") as stream:
        rows = list(csv.DictReader(stream))
    assert len(rows) == 365
    assert rows[0]["acquisition_route"] == "lp_daac_granules"
    assert [rows[0][f"aqua_{field}"] for field in ("files", "processed", "d", "o")] == [
        "1", "17", "2", "15",
    ]
    assert rows[1]["date"] == second
    assert [rows[1][f"aqua_{field}"] for field in ("files", "processed", "d", "o")] == [
        "0", "0", "0", "0",
    ]


@pytest.mark.parametrize("slug", ["portugal", "greece"])
def test_new_region_keeps_the_first_study_rules(slug, capsys, tmp_path):
    path = ROOT / "benchmark" / "transfer_protocols" / f"{slug}.json"
    draft = json.loads(path.read_text(encoding="utf-8"))
    first, _ = _protocol_and_donors()
    own = {"region", "base_commit", "registration", "frozen_inputs_sha256", "sealed_test"}
    assert {k: v for k, v in draft.items() if k not in own} == {k: v for k, v in first.items() if k not in own}
    assert draft["sealed_test"]["years"] == draft["quarantined_years"] == [2020, 2021]
    assert (draft["sealed_test"]["runs"], draft["sealed_test"]["min_eligible_months"]) == (1, 12)
    bounds, tiles, prefix = earthdata.REGIONS[draft["region"]["id"]]
    assert tuple(draft["region"]["bbox_wsen"]) == bounds and prefix == slug and len(tiles) == 1
    assert all(mask.any() for mask in tile_masks(bounds).values())
    earthdata.main(["--protocol", str(path), "--out", str(tmp_path), "--footprint-only"])
    assert tiles[0] in capsys.readouterr().out


def _draft(tmp_path):
    path = tmp_path / "portugal.json"
    draft = json.loads((ROOT / "benchmark" / "transfer_protocols" / "portugal.json").read_text(encoding="utf-8"))
    draft.update(base_commit=None, frozen_inputs_sha256={},
                 registration={"status": "draft", "registered_by": None, "registered_on": None})
    path.write_text(json.dumps(draft), encoding="utf-8")
    return path


def test_draft_blocks_downloads_and_scores_until_registered(tmp_path, monkeypatch):
    path = _draft(tmp_path)
    with pytest.raises(SystemExit, match="draft"):
        earthdata.main(["--protocol", str(path), "--out", str(tmp_path), "--years", "2016"])
    protocol = register_transfer.register(path, "Reviewer", "abc", "2026-12-27")
    with pytest.raises(SystemExit, match="already registered"):
        register_transfer.register(path, "Reviewer", "abc", "2026-12-28")

    digest = run_regional_transfer.file_digest(path)
    footprint = 1000
    sources = []
    daily = _synthetic_days(protocol)
    for year in protocol["training_years"] + protocol["evaluation_years"]:
        rows = {sensor: {"tile": {day.isoformat(): [s.processed, s.detections, s.usable]
                                  for day, values in daily.items() if day.year == year
                                  for s in [values[sensor]]}} for sensor in ("aqua", "viirs")}
        # A missing VIIRS file has to reach the report as missing, never as zero.
        rows["viirs"]["tile"].pop("2022-07-28", None)
        sources.append(tmp_path / f"portugal_daily_{year}.csv")
        write_year(sources[-1], year, digest, footprint, rows)
    out = tmp_path / "report.json"
    monkeypatch.setattr("sys.argv", ["run", "--protocol", str(path), "--out", str(out), *map(str, sources)])
    run_regional_transfer.main()
    report = json.loads(out.read_text(encoding="utf-8"))
    assert report["status"] == "evaluated" and report["region"]["id"] == "PT-CENTRE-NORTH-V1"
    assert report["excluded_months"] == {"2022-07": ["viirs_missing_file"]}
    assert report["protocol_sha256"] == digest


def test_catalogue_day_count_follows_each_product_span():
    aqua = days_covered("aqua", ["MYD14A1.A2022361.h17v04.061.2022369000000.hdf"], 2022)
    assert sorted(day.day for day in aqua) == [27, 28, 29, 30, 31]
    assert len(days_covered("viirs", ["VNP14A1.A2022001.h17v04.002.2022002000000.h5"], 2022)) == 1


def _yearly_tables(folder, protocol, digest, years):
    daily = _synthetic_days({"training_years": [], "evaluation_years": years})
    for year in years:
        rows = {sensor: {"tile": {day.isoformat(): [s.processed, s.detections, s.usable]
                                  for day, values in daily.items() if day.year == year
                                  for s in [values[sensor]]}} for sensor in ("aqua", "viirs")}
        write_year(folder / f"portugal_daily_{year}.csv", year, digest, 1000, rows)


def test_sealed_years_open_once_and_only_after_the_published_open_report(tmp_path, monkeypatch):
    path = _draft(tmp_path)
    published = {}
    monkeypatch.setattr(run_sealed_transfer, "committed", published.get)
    out = tmp_path / "sealed.json"
    download = ["--protocol", str(path), "--out", str(tmp_path), "--years", "2020", "2021"]
    score = ["run", "--protocol", str(path), "--prefix", "portugal", "--tables", str(tmp_path), "--out", str(out)]

    def closed(reason):
        with pytest.raises(SystemExit, match=reason):
            earthdata.main(download)
        monkeypatch.setattr("sys.argv", score)
        with pytest.raises(SystemExit, match=reason):
            run_sealed_transfer.main()
        assert not out.exists()

    closed("draft")
    protocol = register_transfer.register(path, "Reviewer", "abc", "2026-12-27")
    digest = run_regional_transfer.file_digest(path)
    closed("Commit the open report")
    # Mixing open and sealed years in one download is refused too.
    with pytest.raises(ValueError, match="registered protocol and its years"):
        earthdata.main([*download[:-2], "2016", "2020"])

    opened = protocol["training_years"] + protocol["evaluation_years"]
    _yearly_tables(tmp_path, protocol, digest, opened)
    report_path = tmp_path / "open.json"
    monkeypatch.setattr("sys.argv", ["run", "--protocol", str(path), "--out", str(report_path),
                                     *(str(tmp_path / f"portugal_daily_{year}.csv") for year in opened)])
    run_regional_transfer.main()
    report = json.loads(report_path.read_text(encoding="utf-8"))
    name = run_sealed_transfer.report_name("portugal")
    for change, reason in (({"protocol_sha256": "x"}, "another version"), ({"status": "insufficient_overlap"}, "did not qualify")):
        published[name] = json.dumps({**report, **change}).encode()
        closed(reason)

    _yearly_tables(tmp_path, protocol, digest, [2020, 2021])
    monkeypatch.setattr("sys.argv", score)
    # A model changed after the open report is not scored.
    published[name] = json.dumps({**report, "local_model": {**report["local_model"], "a_h": 9.0}}).encode()
    with pytest.raises(SystemExit, match="model differs"):
        run_sealed_transfer.main()
    assert not out.exists()

    published[name] = json.dumps(report).encode()
    run_sealed_transfer.main()
    sealed = json.loads(out.read_text(encoding="utf-8"))
    assert (sealed["status"], sealed["split"], sealed["eligible_evaluation_months"]) == ("evaluated", "sealed_2020_2021", 24)
    assert sealed["evaluation_years"] == [2020, 2021] and {case["year"] for case in sealed["cases"]} == {2020, 2021}
    assert sealed["local_model"] == report["local_model"] and sealed["primary_method"] == "local_residual"
    assert sealed["repair"] == {"status": "not_run"}
    with pytest.raises(SystemExit, match="runs once"):
        run_sealed_transfer.main()
    out.unlink()
    published[run_sealed_transfer.report_name("portugal", sealed=True)] = b"{}"
    closed("already published")


def test_first_study_keeps_2020_and_2021_closed(tmp_path):
    with pytest.raises(SystemExit, match="no sealed test"):
        earthdata.main(["--protocol", str(PROTOCOL_PATH), "--out", str(tmp_path), "--years", "2020"])
