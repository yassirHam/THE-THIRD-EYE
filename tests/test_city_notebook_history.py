"""Run only the notebook's bookkeeping and export code. No network or Drive."""
import json
import zipfile
from pathlib import Path

import pytest

NB = Path(__file__).parents[1] / "notebooks" / "THE_THIRD_EYE_City_Checkpoint_Audit_Colab.ipynb"


def test_rerun_invalidates_downstream_and_ignores_stale_reports(tmp_path):
    cells = json.loads(NB.read_text(encoding="utf8"))["cells"]
    source = lambda i: "".join(cells[i]["source"])
    state = dict(AUDIT_OUT_DIR=tmp_path, NEW_REGION_CONFIG={"id": "TEST"}, json=json,
                 PHASE1_DONE=False, inv=None, raw_diag=None, v1_report={"summary": {}},
                 v2_report=None, AUTO_RUN_NEW_REGION_PILOT=False)
    exec(source(2)[source(2).index("ACTION_LOG = []"):source(2).index("def ensure_earthdata_login")], state)
    for phase in ("phase_1", "phase_2"):
        state["ACTION_LOG"].append({"phase": phase})
        state["COMPLETED_PHASES"].add(phase)
    state["ACTION_LOG"].append({"phase": "phase_3", "status": "qualified_and_scored"})
    state["COMPLETED_PHASES"].add("phase_3")
    (tmp_path / "TEST_report.json").write_text("{}")
    for _ in range(2):
        exec(source(8), state)
    exec(source(10), state)
    with zipfile.ZipFile(state["bundle_path"]) as bundle:
        assert set(bundle.namelist()) == {"master_colab_summary.json", "city_direction_audit_summary_only.json"}
        master = json.loads(bundle.read("master_colab_summary.json"))
        assert [r["phase"] for r in master["actions"]] == ["phase_1", "phase_2", "phase_3"]
        assert master["phase_3_qualification"]["status"] == "skipped_by_config"
        assert not master["phase_3_qualification"]["full_scored"]
    state["begin_phase"](2)
    assert state["ACTION_LOG"] == [{"phase": "phase_1"}]
    with pytest.raises(RuntimeError, match="Incomplete"):
        exec(source(10), state)
