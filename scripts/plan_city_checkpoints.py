"""Plan open city checkpoints and stage private copies. No downloads from the CLI."""
from __future__ import annotations

import argparse
import ast
import json
import math
import re
import tempfile
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path

import numpy as np

from artifact_pipeline.build_global_cities_layer import (
    APPLICABILITY_YEARS, DEFAULT_NOTEBOOK, TRAINING_YEARS,
    city_sinu_tile_counts, is_myd14a1_year_boundary_overlap, load_city_registry,
)

YEARS = TRAINING_YEARS + APPLICABILITY_YEARS
DRIVE = Path("/content/drive/MyDrive/the_third_eye_export/_tile_checkpoints")
PRIORITY = ("h17v05", "h08v05")
SENSORS = ("aqua", "viirs")
KEYS = ("aqua_present", "viirs_present", "D_aqua", "O_aqua", "D_viirs", "O_viirs",
        "O_common", "D_aqua_common", "D_viirs_common")


def expected_tiles():
    result = defaultdict(dict)
    for city, meta in load_city_registry().items():
        for tag, pixels in city_sinu_tile_counts(meta["bbox"]).items():
            result[tag][city] = pixels
    return dict(sorted(result.items(), key=lambda item: (
        PRIORITY.index(item[0]) if item[0] in PRIORITY else len(PRIORITY), item[0])))


def _unique(pairs):
    obj = {}
    for key, val in pairs:
        if key in obj:
            raise ValueError("duplicate JSON key")
        obj[key] = val
    return obj


def _read(path, tag, year):
    raw = json.loads(path.read_text(encoding="utf-8-sig"), object_pairs_hook=_unique)
    if not isinstance(raw, dict) or not raw:
        raise ValueError("empty or invalid checkpoint")
    if "checkpoint_schema_version" not in raw:
        if "cities" in raw:
            raise ValueError("unversioned wrapper")
        return 1, raw
    version = raw["checkpoint_schema_version"]
    if type(version) is not int or version not in (1, 2) or raw.get("tile_tag") != tag:
        raise ValueError("invalid schema or tile")
    if raw.get("year") != year or (year is not None and type(raw.get("year")) is not int):
        raise ValueError("year mismatch")
    if version == 2 and any(raw.get(s + "_dates_deduplicated") is not True for s in SENSORS):
        raise ValueError("unverified v2 sensor deduplication flags")
    if not isinstance(raw.get("cities"), dict) or not raw["cities"]:
        raise ValueError("invalid cities")
    return version, raw["cities"]


def _counts(raw, pixels):
    if not isinstance(raw, dict) or any(type(raw.get(k)) is not int or raw[k] < 0 for k in KEYS):
        raise ValueError("invalid count or missing field")
    for sensor in SENSORS:
        flag = raw[sensor + "_present"]
        d, o = raw["D_" + sensor], raw["O_" + sensor]
        if flag > 1 or not d <= o <= flag * pixels:
            raise ValueError("invalid coverage or count")
        if not raw["D_" + sensor + "_common"] <= min(raw["O_common"], d) or raw["O_common"] > o:
            raise ValueError("invalid common support")
    return {k: raw[k] for k in KEYS}


def _year_rows(data, year, pixels, version):
    if not isinstance(data, dict):
        raise ValueError("malformed city")
    rows = {}
    for key, vals in data.items():
        if not key.startswith(str(year)):
            continue  # mixed-year container: no out-of-scope count access
        if date.fromisoformat(key).isoformat() != key:
            raise ValueError("invalid day")
        if version == 1 and is_myd14a1_year_boundary_overlap(year, key[5:]):
            # Ambiguous Aqua overlap. Keep only VIIRS if it independently validates.
            if not isinstance(vals, dict):
                raise ValueError("malformed legacy row")
            vals = dict(vals, aqua_present=0, D_aqua=0, O_aqua=0, O_common=0,
                        D_aqua_common=0, D_viirs_common=0)
        rows[key] = _counts(vals, pixels)
    return rows


def _wrapper(tag, cities, year=None):
    payload = dict(checkpoint_schema_version=2, tile_tag=tag,
                   aqua_dates_deduplicated=True, viirs_dates_deduplicated=True,
                   deduplicated_by=["tile_tag", "date_iso"], cities=cities)
    if year is not None:
        payload["year"] = year
    return payload


def write_json(path, obj):
    with Path(path).open("x", encoding="utf-8") as stream:
        json.dump(obj, stream, allow_nan=False, ensure_ascii=False, separators=(",", ":"))


def _sources(root, tag, report):
    sources = []
    for year in (None, *YEARS):
        path = root / (f"{tag}_{year}.json" if year else f"{tag}.json")
        if not path.exists():
            continue
        try:
            version, cities = _read(path, tag, year)
            sources.append((year, version, cities))
            report.append(dict(file=path.name, schema=version, cities=len(cities)))
        except (OSError, ValueError, RecursionError) as exc:
            report.append(dict(file=path.name, error=type(exc).__name__ if isinstance(exc, OSError) else str(exc)))
    return sources


def _pick(sources, city, year, pixels):
    """Never sum snapshots. Require equal same-version records on overlaps."""
    choices, problems = [], []
    for source_year, version, cities in sources:
        if source_year not in (None, year) or city not in cities:
            continue
        try:
            rows = _year_rows(cities[city], year, pixels, version)
            if rows:
                choices.append((version, rows))
        except ValueError as exc:
            problems.append(str(exc))
    best = max((v for v, _ in choices), default=0)
    result = {}
    for version, rows in choices:
        if version == best:
            if any(k in result and result[k] != v for k, v in rows.items()):
                return 0, {}, problems + ["conflicting snapshots"]
            result.update(rows)
    return best, result, problems


def plan(root, stage=None, *, expected=None, repairs=None):
    """Inventory files by exact names only. Optionally stage filtered, non-overwriting copies."""
    root = Path(root)
    if not root.is_dir():
        raise FileNotFoundError(f"Checkpoint directory missing: {root}")
    if stage is not None:
        stage = Path(stage)
        stage.mkdir(parents=True, exist_ok=False)
    tiles = expected_tiles() if expected is None else expected
    output = dict(years=YEARS, expected_cities=len({c for cities in tiles.values() for c in cities}),
                  expected_tiles=len(tiles), tiles=[], repairs=[])
    for tag, cities in tiles.items():
        files = []
        sources = _sources(root, tag, files)
        merged = defaultdict(dict)
        legacy = False
        record = dict(tile=tag, expected=cities, files=files, years=[])
        for year in YEARS:
            repair = Path(repairs) / f"{tag}_{year}.json" if repairs else None
            candidates = sources
            if repair and repair.is_file():
                version, patched = _read(repair, tag, year)
                if version != 2 or set(patched) != set(cities):
                    raise ValueError("repair requires all expected cities and v2 metadata")
                candidates = [(year, version, patched)]
            missing, old, issues, gaps = [], [], {}, {}
            total = (date(year + 1, 1, 1) - date(year, 1, 1)).days
            for city, pixels in cities.items():
                version, rows, errors = _pick(candidates, city, year, pixels)
                if errors:
                    issues[city] = errors
                if not rows:
                    missing.append(city)
                    continue
                if version == 1:
                    old.append(city)
                    legacy = True
                merged[city].update(rows)
                counts = {s: total - sum(r[s + "_present"] for r in rows.values()) for s in SENSORS}
                if any(counts.values()):
                    gaps[city] = counts
            if candidates is not sources and (missing or issues):
                raise ValueError("invalid replacement tile-year")
            state = "missing" if len(missing) == len(cities) else "partial" if missing else "legacy" if old else "gaps" if gaps else "complete"
            entry = dict(year=year, status=state, missing_cities=missing, legacy_cities=old,
                         missing_sensor_days=gaps, issues=issues, replacement=candidates is not sources)
            record["years"].append(entry)
            if missing or old:
                output["repairs"].append(dict(tile=tag, year=year, reason=state, affected=missing + old))
        record["staged_schema"] = (1 if legacy else 2) if merged else None
        if stage is not None and merged:
            write_json(stage / f"{tag}.json", merged if legacy else _wrapper(tag, merged))
        output["tiles"].append(record)
    return output


def _global_helpers(extra):
    """Use only named pure definitions from the trusted Global notebook, never its runner."""
    names = {"bbox_to_sinu_tiles_and_masks", "tile_bounds_wgs84", "extract_firemask_counts",
             "read_myd14a1_hdf4", "read_vnp14a1_hdf5"}
    constants = {"SINU_R", "SINU_T", "SINU_X0", "SINU_Y0", "TILE_N", "CELL_M"}
    env = {"np": np, "math": math, **extra}
    for cell in json.loads(DEFAULT_NOTEBOOK.read_text(encoding="utf8"))["cells"]:
        src = "".join(cell["source"])
        if cell["cell_type"] != "code" or not any("def " + name + "(" in src for name in names):
            continue
        for node in ast.parse(src).body:
            if ((isinstance(node, ast.FunctionDef) and node.name in names) or
                (isinstance(node, ast.Assign) and isinstance(node.targets[0], ast.Name)
                 and node.targets[0].id in constants)):
                exec(compile(ast.Module([node], []), str(DEFAULT_NOTEBOOK), "exec"), env)
    if not names.issubset(env):
        raise RuntimeError("Global extraction definitions changed")
    return env


def _granules(results, product, collection, tag, year):
    pattern = re.compile(rf"{product}\.A{year}(\d{{3}})\.{tag}\.{collection}\.\d+\.(?:hdf|h5)", re.I)
    by_date = {}
    for granule in results:
        for url in granule.data_links():
            filename = url.split("?")[0].split("/")[-1]
            match = pattern.fullmatch(filename)
            if not match:
                continue
            start = date(year, 1, 1) + timedelta(days=int(match[1]) - 1)
            if start.year != year:
                raise ValueError("invalid day of year")
            if start in by_date and by_date[start][0] != filename:
                raise ValueError("ambiguous duplicate granule date")
            by_date[start] = (filename, granule)
            break
    if not by_date:
        raise RuntimeError(f"No exact {product} granules for {tag} {year}")
    return sorted(by_date.items())


def retrieve(report, tag, year, destination, *, consent=False):
    """Rebuild one planned tile-year from scratch. Only called by explicit opt-in."""
    if consent is not True or type(year) is not int or year not in YEARS:
        raise ValueError("explicit consent and one open audit year required")
    if not any(r["tile"] == tag and r["year"] == year for r in report["repairs"]):
        raise ValueError("not in current repair plan")
    pixels = expected_tiles()[tag]
    path = Path(destination) / f"{tag}_{year}.json"
    if path.exists():
        raise FileExistsError(path)
    import earthaccess
    import h5py
    from pyhdf.SD import SD, SDC
    helpers = _global_helpers({"SD": SD, "SDC": SDC, "h5py": h5py})
    tile = int(tag[1:3]), int(tag[4:])
    registry = load_city_registry()
    masks = {c: helpers["bbox_to_sinu_tiles_and_masks"](registry[c]["bbox"])[tile] for c in pixels}
    if any(int(mask.sum()) != pixels[c] for c, mask in masks.items()):
        raise ValueError("footprint mismatch")
    rows = {c: defaultdict(lambda: dict.fromkeys(KEYS, 0)) for c in pixels}
    aqua = {}
    seen = set()
    if not earthaccess.login(strategy="interactive", persist=False).authenticated:
        raise RuntimeError("Earthdata authentication failed")
    for sensor, product, collection, reader in (
        ("aqua", "MYD14A1", "061", "read_myd14a1_hdf4"),
        ("viirs", "VNP14A1", "002", "read_vnp14a1_hdf5"),
    ):
        results = earthaccess.search_data(short_name=product, version=collection,
            bounding_box=helpers["tile_bounds_wgs84"](*tile),
            temporal=(f"{year}-01-01", f"{year}-12-31"))
        files = _granules(results, product, collection, tag, year)
        print(product, len(files), "exact granules")
        for i in range(0, len(files), 8):
            batch = files[i:i+8]
            with tempfile.TemporaryDirectory() as tmp:
                earthaccess.download([g for _, (_, g) in batch], local_path=tmp, threads=2)
                for start, (filename, _) in batch:
                    fm, qa = helpers[reader](Path(tmp) / filename)
                    if fm is None or qa is None or fm.shape != qa.shape or fm.shape[-2:] != (1200, 1200):
                        raise ValueError("unexpected FireMask/QA arrays")
                    fm, qa = fm.reshape(-1, 1200, 1200), qa.reshape(-1, 1200, 1200)
                    if not 1 <= len(fm) <= (8 if sensor == "aqua" else 1):
                        raise ValueError("unexpected daily slice count")
                    for offset, layer in enumerate(fm):
                        day = start + timedelta(days=offset)
                        if day.year != year:
                            continue
                        key = day.isoformat()
                        if (sensor, key) in seen:
                            raise ValueError("overlapping granules")
                        seen.add((sensor, key))
                        for cid, mask in masks.items():
                            d, o, usable, fire = helpers["extract_firemask_counts"](layer[mask], qa[offset][mask])
                            row = rows[cid][key]
                            row[sensor + "_present"] = 1
                            row["D_" + sensor], row["O_" + sensor] = d, o
                            if sensor == "aqua":
                                aqua[cid, key] = usable, fire
                            elif (cid, key) in aqua:
                                ua, fa = aqua.pop((cid, key))
                                common = ua & usable
                                row.update(O_common=int(common.sum()), D_aqua_common=int((fa & common).sum()),
                                           D_viirs_common=int((fire & common).sum()))
    for cid in rows:
        _year_rows(rows[cid], year, pixels[cid], 2)
    path.parent.mkdir(parents=True, exist_ok=True)
    write_json(path, _wrapper(tag, rows, year))
    return path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--stage", type=Path)
    parser.add_argument("--report", type=Path)
    opts = parser.parse_args()
    result = plan(opts.root, opts.stage)
    if opts.report:
        write_json(opts.report, result)
    else:
        print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
