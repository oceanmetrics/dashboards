"""scripts/stats_unit.sh, the compare gate of requests.yml (ledger 2026-10-24, week 1), run against fakes: `uv run om-extract
run` writes a unit's three stats files from a synthetic table, `uv run om-extract compare` and `uv run python` are the
real ones, curl serves a published file (or a 404, or a 500) and om-publish records its calls. Asserted: a PASS is
published and a FAIL is not; no published file is the first publish; an outage of the storage host refuses; the daily
loop retries a failing compute, skips it, lists it and publishes nothing of it; and the workflow wires the gate before
the upload, and the daily job to the 36 parity units."""
import datetime as dt
import json
import os
import subprocess
import sys
from pathlib import Path

import pyarrow as pa
import pyarrow.parquet as pq
import pytest
import yaml

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "scripts" / "stats_unit.sh"
WF = yaml.safe_load((ROOT / ".github" / "workflows" / "requests.yml").read_text())
ON = WF.get("on", WF.get(True))
RUN, DAILY = WF["jobs"]["run"], WF["jobs"]["daily"]
D = [dt.date(2026, 10, d) for d in (20, 21, 22, 23)]


def stats(dates=D, bump=0.0):
  return pa.table({"date": pa.array(dates, pa.date32()), "n": pa.array([6] * len(dates), pa.int64()),
                   "mean": pa.array([10.0 * d.day * (1 + bump) for d in dates], pa.float64()),
                   "max": pa.array([10.0 * d.day + 1 for d in dates], pa.float64()),
                   "place_id": pa.array(["ONMS:CINMS"] * len(dates), pa.string())})


FAKE_UV = f"""#!/bin/sh
# fake uv: `run om-extract run` writes the unit from $FAKE_ENGINE (or fails while $FAKE_FAIL_FILE counts down);
# `run om-extract compare` and `run python` are the real ones
[ "$1" = run ] && shift
[ "$1" = --group ] && shift 2
if [ "$1" = om-extract ] && [ "$2" = run ]; then
  echo "$REQ_PLACE" >> "$FAKE_LOG.compute"
  echo "$*" >> "$FAKE_LOG.args"
  if [ -n "${{FAKE_FAIL:-}}" ] && echo "$REQ_PLACE" | grep -Eq "$FAKE_FAIL"; then echo "HTTP 503 from PacIOOS" >&2; exit 1; fi
  if [ -n "${{FAKE_GONE:-}}" ] && echo "$REQ_DATASET" | grep -Eq "$FAKE_GONE"; then
    echo "error: 404 Not Found from ERDDAP: Error {{" >&2
    echo "error:     message=\"Not Found: Currently unknown datasetID=$REQ_DATASET\";" >&2; exit 1
  fi
  while [ $# -gt 0 ]; do [ "$1" = --stats-dir ] && sd=$2; shift; done
  d="$sd/$REQ_DATASET/$REQ_VARIABLE"; mkdir -p "$d" "$sd/items"
  cp "$FAKE_ENGINE" "$d/$REQ_PLACE.parquet"; echo "$FAKE_PROV" > "$d/$REQ_PLACE.provenance.json"
  echo '{{}}' > "$sd/items/x.json"
  exit 0
fi
if [ "$1" = om-extract ] && [ "$2" = stats-collection ]; then
  echo "$*" >> "$FAKE_LOG.collection"
  [ -n "${{FAKE_COLL_FAIL:-}}" ] && {{ echo "error: HTTP 503 from the storage host" >&2; exit 1; }}
  while [ $# -gt 0 ]; do [ "$1" = --out ] && o=$2; shift; done
  mkdir -p "$o"; echo '{{}}' > "$o/collection.json"; echo png > "$o/stats.thumb.png"
  exit 0
fi
if [ "$1" = om-extract ] && [ "$2" = compare ] && [ -n "${{FAKE_COMPARE:-}}" ]; then
  # an engine `old` (no --accept-mask: the call is logged and the installed one compares) or `new` (it passes a unit that
  # is in the list it is given, when the published provenance is beside the published file), whatever is installed
  if [ "$3" = --help ]; then
    echo "  --allow-newer"; [ "$FAKE_COMPARE" != old ] && echo "  --accept-mask LIST"
    [ "$FAKE_COMPARE" = filled ] && echo "  --allow-filled DAYS"; exit 0
  fi
  echo "$*" >> "$FAKE_LOG.compare"
  # `filled`: an engine with --allow-filled (om-extract 0.7.1); the call is logged and it passes
  if [ "$FAKE_COMPARE" = filled ]; then echo "verdict: PASS -> filled"; exit 0; fi
  if [ "$FAKE_COMPARE" = new ]; then
    prov="${{4%.parquet}}.provenance.json"
    while [ $# -gt 0 ]; do [ "$1" = --accept-mask ] && list=$2; shift; done
    if [ -s "$prov" ] && grep -q "^$REQ_DATASET	$REQ_VARIABLE	$REQ_PLACE	" "$list"; then echo "verdict: PASS -> listed"; exit 0; fi
    echo "verdict: FAIL -> differs"; echo "  n not exact"; exit 1
  fi
fi
if [ "$1" = om-extract ]; then shift; exec {sys.executable} -c 'import sys; from om_extract.cli import main; sys.exit(main(sys.argv[1:]))' "$@"; fi
if [ "$1" = python ]; then shift; exec {sys.executable} "$@"; fi
exit 9
"""

FAKE_CURL = """#!/bin/sh
# fake curl: -o FILE gets $FAKE_REF when $FAKE_CODE is 200; -w prints the code; a provenance is $FAKE_REF_PROV, or a 404
while [ $# -gt 0 ]; do case "$1" in -o) out=$2; shift ;; esac; url=$1; shift; done
echo "$url" >> "$FAKE_LOG.curl"
case "$url" in *.provenance.json) [ -n "$FAKE_REF_PROV" ] && echo "$FAKE_REF_PROV" > "$out" && exit 0; exit 22 ;; esac
[ "$FAKE_CODE" = 200 ] && cp "$FAKE_REF" "$out"
[ "$FAKE_CODE" = 200 ] || echo 'not found' > "$out"
printf '%s' "$FAKE_CODE"
"""


def setup(tmp_path, engine, ref=None, code=200, fail=""):
  b = tmp_path / "bin"
  b.mkdir()
  for name, text in (("uv", FAKE_UV), ("curl", FAKE_CURL)):
    (b / name).write_text(text)
  (b / "om-publish").write_text(f"#!{sys.executable}\nimport json, os, sys\n"
                                "open(os.environ['FAKE_LOG'] + '.publish', 'a').write(json.dumps(sys.argv[1:]) + '\\n')\n")
  for f in b.iterdir():
    f.chmod(0o755)
  pq.write_table(engine, tmp_path / "engine.parquet")
  if ref is not None:
    pq.write_table(ref, tmp_path / "ref.parquet")
  return {**os.environ, "PATH": f"{b}:{os.environ['PATH']}", "FAKE_ENGINE": str(tmp_path / "engine.parquet"),
          "FAKE_REF": str(tmp_path / "ref.parquet"), "FAKE_CODE": str(code), "FAKE_FAIL": fail,
          "FAKE_PROV": "{}", "FAKE_REF_PROV": "",
          "FAKE_LOG": str(tmp_path / "log"), "OM_PUBLISH": str(b / "om-publish"), "OM_RETRY_WAIT": "0",
          "REQ_PLACE": "ONMS:CINMS", "REQ_COLL": "noaa_sanctuaries", "REQ_DATASET": "dhw_5km", "REQ_VARIABLE": "CRW_SST"}


def sh(env, *args):
  return subprocess.run(["bash", str(SCRIPT), *args], env=env, cwd=ROOT, capture_output=True, text=True)


def published(tmp_path):
  f = tmp_path / "log.publish"
  return [json.loads(x) for x in f.read_text().splitlines()] if f.exists() else []


def unit(tmp_path, env):
  out = tmp_path / "out"
  assert sh(env, "compute", str(out)).returncode == 0
  g = sh(env, "gate", str(out))
  p = sh(env, "publish", str(out))
  return g, p, (out / "compare" / "verdict.txt").read_text().strip()


# ---- one unit: compute, gate, publish ----

def test_a_unit_identical_to_the_published_file_passes_and_is_published(tmp_path):
  g, p, line = unit(tmp_path, setup(tmp_path, stats(), stats()))
  assert g.returncode == 0 and line == "dhw_5km/CRW_SST/ONMS:CINMS verdict: PASS -> exact"
  assert p.returncode == 0 and len(published(tmp_path)) == 1
  assert published(tmp_path)[0][-2:] == ["stats", "gazetteer/stats"]


def test_a_copernicus_marine_unit_is_computed_from_its_own_store_and_an_erddap_one_from_its_collection(tmp_path):
  # 2026-12-22: a Copernicus Marine dataset (cmems_mod_...) is read by `om-extract run --cmems` from Copernicus Marine's
  # STAC and ARCO store, never through an ERDDAP; any other dataset from its gazetteer ERDDAP collection
  cm = "cmems_mod_glo_bgc-car_anfc_0.25deg_P1M-m"
  env = {**setup(tmp_path, stats(), stats()), "REQ_DATASET": cm, "REQ_VARIABLE": "dissic"}
  assert sh(env, "compute", str(tmp_path / "a")).returncode == 0
  assert sh({**env, "REQ_DATASET": "dhw_5km", "REQ_VARIABLE": "CRW_SST"}, "compute", str(tmp_path / "b")).returncode == 0
  first, second = (tmp_path / "log.args").read_text().splitlines()
  assert f"--cmems {cm} " in first and "--collection" not in first and "erddap" not in first
  assert "--collection https://storage.oceanmetrics.io/gazetteer/erddap/dhw_5km/collection.json " in second
  assert "--cmems" not in second


def test_the_daily_job_names_a_copernicus_marine_unit_by_the_copernicus_family(tmp_path):
  cm = "cmems_mod_glo_bgc-car_anfc_0.25deg_P1M-m"
  env = {**setup(tmp_path, stats(), None, code=404), "OM_CADENCE": "all"}
  units = tmp_path / "units.tsv"
  units.write_text(f"place\tcoll\tdataset\tvariable\tcadence\nONMS:MBNMS\tnoaa_sanctuaries\t{cm}\tdissic\tweekly\n")
  r = sh(env, "daily", str(units), str(tmp_path / "daily"))
  job = json.loads((tmp_path / "daily" / f"{cm}_dissic_ONMS-MBNMS" / "job.json").read_text())
  assert job["indicator"] == f"copernicus:{cm}:dissic:mean", r.stdout + r.stderr
  env_lines = (tmp_path / "daily" / f"{cm}_dissic_ONMS-MBNMS" / "job.env").read_text()
  assert "REQ_FAMILY=copernicus" in env_lines


def test_the_keys_of_a_unit_are_built_from_its_own_place_id(tmp_path):
  # the one sanctuary collection (2026-12-19): every key, path and tag of the script comes from REQ_PLACE as it is, so
  # an `ONMS:<CODE>` unit is gated against and published as its own file, never the superseded `NMS:<CODE>` one
  env = {**setup(tmp_path, stats(), stats()), "OM_STORAGE_HOST": "https://store.example"}
  g, p, line = unit(tmp_path, env)
  out = tmp_path / "out"
  assert (out / "gazetteer/stats/dhw_5km/CRW_SST/ONMS:CINMS.parquet").exists()
  assert (out / "compare/reference.txt").read_text().strip() == (
    "reference: https://store.example/gazetteer/stats/dhw_5km/CRW_SST/ONMS:CINMS.parquet")
  assert line.startswith("dhw_5km/CRW_SST/ONMS:CINMS verdict: PASS") and p.returncode == 0
  assert (tmp_path / "log.compute").read_text().split() == ["ONMS:CINMS"]


def test_newer_days_pass_the_gate(tmp_path):
  g, p, line = unit(tmp_path, setup(tmp_path, stats(), stats(D[:3])))
  assert g.returncode == 0 and "PASS -> exact; 1 newer date(s) after the published 2026-10-22 (2026-10-23" in line
  assert p.returncode == 0 and len(published(tmp_path)) == 1


def test_a_sum_1e10_off_passes_and_1e8_off_is_refused_and_not_published(tmp_path):
  g, p, line = unit(tmp_path, setup(tmp_path, stats(bump=1e-10), stats()))
  assert g.returncode == 0 and "within the criterion" in line
  t2 = tmp_path / "b"
  t2.mkdir()
  g, p, line = unit(t2, setup(t2, stats(bump=1e-8), stats()))
  assert g.returncode == 1 and line.startswith("dhw_5km/CRW_SST/ONMS:CINMS verdict: FAIL -> differs") and "mean: max rel" in line
  assert p.returncode == 1 and "no PASS from the gate" in p.stderr and published(t2) == []


def test_a_missing_middle_day_is_refused(tmp_path):
  g, p, line = unit(tmp_path, setup(tmp_path, stats([D[0], D[1], D[3]]), stats()))
  assert g.returncode == 1 and published(tmp_path) == []
  assert line == ("dhw_5km/CRW_SST/ONMS:CINMS verdict: FAIL -> differs: "
                  "1 key(s) only in the published file (first ['2026-10-22'])")


def test_no_published_file_is_the_first_publish(tmp_path):
  g, p, line = unit(tmp_path, setup(tmp_path, stats(), None, code=404))
  assert g.returncode == 0 and line == ("dhw_5km/CRW_SST/ONMS:CINMS verdict: PASS -> first publish (no published file; "
                                        "the engine's 4 rows)")
  assert len(published(tmp_path)) == 1


def test_a_storage_host_error_refuses(tmp_path):
  g, p, line = unit(tmp_path, setup(tmp_path, stats(), stats(), code=503))
  assert g.returncode == 1 and published(tmp_path) == []
  assert line.startswith("dhw_5km/CRW_SST/ONMS:CINMS verdict: FAIL -> the published file could not be read (HTTP 503")


def test_publish_refuses_anything_but_one_whole_unit(tmp_path):
  env = setup(tmp_path, stats(), stats())
  out = tmp_path / "out"
  sh(env, "compute", str(out))
  assert sh(env, "gate", str(out)).returncode == 0
  (out / "gazetteer/stats/items/x.json").unlink()
  p = sh(env, "publish", str(out))
  assert p.returncode == 1 and "not one whole unit" in p.stderr and published(tmp_path) == []


# ---- the accept list of the mask fix (om-extract 0.6.8): used when the engine has --accept-mask, the pin is the switch ----

MASK_LIST = ROOT / "config" / "mask_changes_2026-12.tsv"
HOST = "https://storage.oceanmetrics.io/gazetteer/stats/dhw_5km/CRW_SST"


def mask_lines():
  rows = [l.split("\t") for l in MASK_LIST.read_text().splitlines() if l and not l.startswith("#")]
  return rows[0], rows[1:]


def log(tmp_path, name):
  f = tmp_path / f"log.{name}"
  return f.read_text().splitlines() if f.exists() else []


def test_an_engine_without_accept_mask_is_called_exactly_as_before(tmp_path):
  # ONMS:FGBNMS is listed, and is refused all the same: an older pin behaves as it did
  env = {**setup(tmp_path, stats(bump=1e-3), stats()), "FAKE_COMPARE": "old", "REQ_PLACE": "ONMS:FGBNMS"}
  g, p, line = unit(tmp_path, env)
  out = tmp_path / "out"
  assert log(tmp_path, "compare") == [
    f"om-extract compare {out}/gazetteer/stats/dhw_5km/CRW_SST/ONMS:FGBNMS.parquet {out}/compare/published.parquet "
    f"--allow-newer --json {out}/compare/compare.json"]
  assert log(tmp_path, "curl") == [f"{HOST}/ONMS:FGBNMS.parquet"]
  assert g.returncode == 1 and "verdict: FAIL -> differs" in line and published(tmp_path) == []


def test_an_engine_with_accept_mask_gets_the_list_and_the_published_provenance_and_a_listed_unit_is_published(tmp_path):
  env = {**setup(tmp_path, stats(bump=1e-3), stats()), "FAKE_COMPARE": "new", "REQ_PLACE": "ONMS:FGBNMS",
         "FAKE_REF_PROV": '{"mask_cells": 49}'}
  g, p, line = unit(tmp_path, env)
  assert f"--allow-newer --accept-mask {SCRIPT.parent}/../config/mask_changes_2026-12.tsv --json" in log(tmp_path, "compare")[0]
  assert log(tmp_path, "curl") == [f"{HOST}/ONMS:FGBNMS.parquet", f"{HOST}/ONMS:FGBNMS.provenance.json"]
  assert json.loads((tmp_path / "out/compare/published.provenance.json").read_text()) == {"mask_cells": 49}
  assert g.returncode == 0 and line == "dhw_5km/CRW_SST/ONMS:FGBNMS verdict: PASS -> listed"
  assert p.returncode == 0 and len(published(tmp_path)) == 1


def test_an_unlisted_unit_is_refused_with_the_list(tmp_path):
  env = {**setup(tmp_path, stats(bump=1e-3), stats()), "FAKE_COMPARE": "new", "FAKE_REF_PROV": '{"mask_cells": 215}'}
  g, p, line = unit(tmp_path, env)                                    # ONMS:CINMS gains no cell
  assert g.returncode == 1 and line == "dhw_5km/CRW_SST/ONMS:CINMS verdict: FAIL -> differs: n not exact"
  assert published(tmp_path) == []


def test_a_listed_unit_without_a_published_provenance_is_refused(tmp_path):
  env = {**setup(tmp_path, stats(bump=1e-3), stats()), "FAKE_COMPARE": "new", "REQ_PLACE": "ONMS:FGBNMS"}
  g, p, line = unit(tmp_path, env)
  assert g.returncode == 1 and not (tmp_path / "out/compare/published.provenance.json").exists() and published(tmp_path) == []


def test_an_engine_with_allow_filled_gets_the_dataset_s_filled_days_and_an_older_one_does_not(tmp_path):
  # om-extract 0.7.1: Coral Reef Watch's 1996-04-03 (config/filled_days.tsv) may be added inside the published window
  env = {**setup(tmp_path, stats(), stats()), "FAKE_COMPARE": "filled", "FAKE_REF_PROV": '{"mask_cells": 215}'}
  unit(tmp_path, env)
  assert " --allow-filled 1996-04-03 --json " in log(tmp_path, "compare")[0]
  (tmp_path / "log.compare").unlink()
  unit(tmp_path, {**env, "REQ_DATASET": "sst_mon", "REQ_VARIABLE": "sst"})     # a dataset the list does not name
  assert "--allow-filled" not in log(tmp_path, "compare")[0]
  (tmp_path / "log.compare").unlink()
  unit(tmp_path, {**env, "FAKE_COMPARE": "new"})                                # an engine without the option
  assert "--allow-filled" not in log(tmp_path, "compare")[0]


def test_compute_refetches_the_filled_days_only_when_asked(tmp_path):
  env = setup(tmp_path, stats(), stats())
  assert sh(env, "compute", str(tmp_path / "a")).returncode == 0
  assert sh({**env, "OM_REFETCH_FILLED": "true"}, "compute", str(tmp_path / "b")).returncode == 0
  assert sh({**env, "OM_REFETCH_FILLED": "true", "REQ_DATASET": "sst_mon"}, "compute", str(tmp_path / "c")).returncode == 0
  plain, asked, other = (tmp_path / "log.args").read_text().splitlines()
  assert "--refetch" not in plain and " --refetch 1996-04-03 " in asked and "--refetch" not in other


def test_the_filled_days_list_names_dhw_5km_s_1996_04_03():
  rows = [l.split("\t") for l in (ROOT / "config/filled_days.tsv").read_text().splitlines() if l and not l.startswith("#")]
  assert rows == [["dataset", "days"], ["dhw_5km", "1996-04-03"]]


def test_a_first_publish_gets_no_list(tmp_path):
  env = {**setup(tmp_path, stats(), None, code=404), "FAKE_COMPARE": "new", "REQ_PLACE": "ONMS:FGBNMS"}
  unit(tmp_path, env)
  assert "--first-publish --allow-newer --json" in log(tmp_path, "compare")[0] and len(log(tmp_path, "curl")) == 1


@pytest.mark.skipif("--accept-mask" not in subprocess.run(
  [sys.executable, "-m", "om_extract.cli", "compare", "--help"], capture_output=True, text=True).stdout,
  reason="the pinned om-extract has no --accept-mask (before 0.6.9)")
def test_with_the_pinned_engine_the_listed_change_passes_once_and_any_other_change_is_refused(tmp_path):
  # dhw_5km at the Flower Garden Banks: 49 cells of weight 13.45 before the fix, 66 of 15.24 after it, data in every cell
  def sst(n, w, mean):
    k = len(D)
    return pa.table({"date": pa.array(D, pa.date32()), "n": pa.array([n] * k, pa.int64()),
                     "mean": pa.array([mean] * k, pa.float64()), "min": pa.array([23.0] * k, pa.float64()),
                     "max": pa.array([25.0] * k, pa.float64()), "weight_sum": pa.array([w] * k, pa.float64()),
                     "place_id": ["ONMS:FGBNMS"] * k, "dataset_id": ["dhw_5km"] * k, "variable": ["CRW_SST"] * k})
  old, new = sst(49, 13.449806722970292, 24.1), sst(66, 15.238255134007744, 24.0)
  def run(name, engine, ref, cells_new, cells_old):
    d = tmp_path / name
    d.mkdir()
    env = {**setup(d, engine, ref), "REQ_PLACE": "ONMS:FGBNMS", "FAKE_PROV": json.dumps({"mask_cells": cells_new}),
           "FAKE_REF_PROV": json.dumps({"mask_cells": cells_old})}
    return unit(d, env)[2].removeprefix("dhw_5km/CRW_SST/ONMS:FGBNMS verdict: "), len(published(d))
  assert run("listed", new, old, 66, 49) == (
    "PASS -> the mask change accepted by the list (49 -> 66 cells, weight 13.4498 -> 15.2383)", 1)
  assert run("again", new, new, 66, 66) == ("PASS -> exact", 1)
  line, n = run("other", sst(66, 15.238255134007744, 23.9), new, 66, 66)
  assert n == 0 and line.startswith("FAIL -> differs: mean: max rel") and "the published file's provenance says 66" in line


def test_the_list_has_the_22_changed_units_of_the_parity_units_each_with_the_mask_of_its_place_and_dataset():
  # 91 units from 2026-12-20; the 69 of the USF cmems_* re-serves left with their units on 2026-12-22 (the Copernicus
  # Marine series are first publishes under Copernicus Marine's ids)
  head, rows = mask_lines()
  assert head == ["dataset", "variable", "place", "cells_old", "cells_new", "weight_sum_old", "weight_sum_new", "dates_filled"]
  # the days a unit's new file may add (om-extract 0.6.11): Coral Reef Watch's 1996-04-03, which the published files of
  # five sanctuaries lack, on the ten dhw_5km lines and no other
  filled = {(r[0], r[1], r[2]) for r in rows if r[7]}
  assert {r[7] for r in rows if r[7]} == {"1996-04-03"}
  assert filled == {("dhw_5km", v, f"ONMS:{p}") for v in ("CRW_SST", "CRW_BAA") for p in ("FGBNMS", "GFNMS", "HIHWNMS", "MBNMS", "NMSAS")}
  rows = [r[:7] for r in rows]
  _, units = unit_rows()
  listed = [(r[2], r[0], r[1]) for r in rows]
  cadence = {(u[0], u[2], u[3]): u[4] for u in units}
  assert len(rows) == 22 and len(set(listed)) == 22 and set(listed) <= set(cadence)
  assert not any(ds.startswith("cmems_") for _, ds, _ in listed)
  by = [cadence[u] for u in listed]
  assert (by.count("daily"), by.count("weekly"), by.count("monthly")) == (10, 2, 10)
  assert {p.removeprefix("ONMS:") for p, _, _ in listed} == {"CHNMS", "FGBNMS", "GFNMS", "HIHWNMS", "MBNMS", "NMSAS", "PMNM"}
  mask = {}
  for ds, _, place, *m in rows:
    assert mask.setdefault((ds, place), m) == m                        # one mask per place and dataset
    assert 0 < int(m[0]) < int(m[1]) and 0 < float(m[2]) < float(m[3])   # cells and weight gained, never lost
  # every variable of a listed place and dataset is listed
  assert {u for u in cadence if (u[1], u[0]) in mask} == set(listed)
  assert mask[("dhw_5km", "ONMS:HIHWNMS")] == ["230", "233", "122.4570307210492", "122.8655121086066"]


# ---- the daily loop ----

def units_tsv(tmp_path, places=("ONMS:CINMS", "ONMS:MBNMS", "ONMS:OCNMS")):
  f = tmp_path / "units.tsv"
  f.write_text("# a comment\nplace\tcoll\tdataset\tvariable\n"
               + "".join(f"{p}\tnoaa_sanctuaries\tdhw_5km\tCRW_SST\n" for p in places))
  return f


def test_daily_publishes_every_passing_unit(tmp_path):
  env = {**setup(tmp_path, stats(), stats(D[:3])), "PUBLISH": "true"}
  r = sh(env, "daily", str(units_tsv(tmp_path)), str(tmp_path / "daily"))
  assert r.returncode == 0, r.stdout + r.stderr
  assert len(published(tmp_path)) == 3
  pub = (tmp_path / "daily/published.txt").read_text().split()
  assert pub == ["dhw_5km/CRW_SST/ONMS:CINMS", "dhw_5km/CRW_SST/ONMS:MBNMS", "dhw_5km/CRW_SST/ONMS:OCNMS"]
  assert "- published (PASS): 3" in (tmp_path / "daily/summary.md").read_text()


def test_daily_dry_run_publishes_nothing(tmp_path):
  env = {**setup(tmp_path, stats(), stats()), "PUBLISH": "false"}
  r = sh(env, "daily", str(units_tsv(tmp_path)), str(tmp_path / "daily"))
  assert r.returncode == 0 and published(tmp_path) == []
  assert "- PASS, not published (a dry run): 3" in r.stdout
  # regression (run 40058284122): an empty list was one newline, so the catalog step ran and found no items list
  assert (tmp_path / "daily/published.txt").read_text() == ""


def test_daily_retries_a_failing_compute_then_skips_and_lists_it_and_publishes_nothing_of_it(tmp_path):
  env = {**setup(tmp_path, stats(), stats(), fail="MBNMS"), "PUBLISH": "true", "OM_TRIES": "4"}
  r = sh(env, "daily", str(units_tsv(tmp_path)), str(tmp_path / "daily"))
  assert r.returncode == 0, r.stdout + r.stderr                      # an outage is a warning, not a red run
  tries = (tmp_path / "log.compute").read_text().split()
  assert tries.count("ONMS:MBNMS") == 4 and tries.count("ONMS:CINMS") == 1 and tries.count("ONMS:OCNMS") == 1
  assert "retry 3 of 3" in r.stdout and "::warning::skipped (not published): dhw_5km/CRW_SST/ONMS:MBNMS" in r.stdout
  assert "- skipped (compute failed, a PacIOOS outage?; not published): 1\n  - `dhw_5km/CRW_SST/ONMS:MBNMS`" in r.stdout
  assert len(published(tmp_path)) == 2 and not (tmp_path / "daily/dhw_5km_CRW_SST_ONMS-MBNMS/unit").exists()


def test_daily_after_a_skip_the_next_unit_gets_one_try_until_one_computes(tmp_path):
  env = {**setup(tmp_path, stats(), stats(), fail="MBNMS|OCNMS"), "PUBLISH": "true", "OM_TRIES": "4"}
  r = sh(env, "daily", str(units_tsv(tmp_path, ("ONMS:MBNMS", "ONMS:OCNMS", "ONMS:CINMS"))), str(tmp_path / "daily"))
  tries = (tmp_path / "log.compute").read_text().split()
  assert tries == ["ONMS:MBNMS"] * 4 + ["ONMS:OCNMS", "ONMS:CINMS"]
  assert r.returncode == 0 and len(published(tmp_path)) == 1


def test_daily_a_dataset_the_erddap_does_not_know_is_tried_once_and_its_later_units_are_passed_over(tmp_path):
  # regression (2026-12-21): the USF ERDDAP dropped the cmems_* datasets; 270 monthly units would each have been an
  # outage, the first with three retries 600 s apart
  env = {**setup(tmp_path, stats(), stats()), "PUBLISH": "true", "OM_TRIES": "4", "FAKE_GONE": "^cmems_salinity$"}
  f = tmp_path / "units.tsv"
  f.write_text("place\tcoll\tdataset\tvariable\n"
               + "".join(f"{p}\tnoaa_sanctuaries\tcmems_salinity\tso\n" for p in ("ONMS:CINMS", "ONMS:MBNMS", "ONMS:OCNMS"))
               + "ONMS:CINMS\tnoaa_sanctuaries\tdhw_5km\tCRW_SST\n")
  r = sh(env, "daily", str(f), str(tmp_path / "daily"))
  assert r.returncode == 0, r.stdout + r.stderr                      # a warning, not a red run
  assert (tmp_path / "log.compute").read_text().split() == ["ONMS:CINMS", "ONMS:CINMS"]   # one try, then the dhw unit
  assert "compute failed, retry" not in r.stdout
  assert "- skipped (the ERDDAP does not know the dataset; not published): 3\n  - `cmems_salinity`: 3 unit(s)" in r.stdout
  assert "::warning::the ERDDAP does not know cmems_salinity" in r.stdout
  assert "- skipped (compute failed, a PacIOOS outage?; not published): 0" in r.stdout
  assert (tmp_path / "daily/published.txt").read_text().split() == ["dhw_5km/CRW_SST/ONMS:CINMS"]


def test_daily_a_refused_unit_is_a_red_run_and_the_others_still_publish(tmp_path):
  env = {**setup(tmp_path, stats([D[0], D[1], D[3]]), stats()), "PUBLISH": "true"}
  r = sh(env, "daily", str(units_tsv(tmp_path, ("ONMS:CINMS",))), str(tmp_path / "daily"))
  assert r.returncode == 1 and published(tmp_path) == [] and "- refused (FAIL, not published): 1" in r.stdout


def test_daily_filter_and_check_job(tmp_path):
  env = {**setup(tmp_path, stats(), stats()), "PUBLISH": "true", "UNITS_FILTER": "OCNMS"}
  r = sh(env, "daily", str(units_tsv(tmp_path, ("ONMS:CINMS", "ONMS:OCNMS", "bad place;"))), str(tmp_path / "daily"))
  assert r.returncode == 0 and (tmp_path / "log.compute").read_text().split() == ["ONMS:OCNMS"]
  env["UNITS_FILTER"] = "bad"
  r = sh(env, "daily", str(units_tsv(tmp_path, ("bad place;",))), str(tmp_path / "daily2"))
  assert r.returncode == 1 and "a malformed unit" in r.stdout


# ---- the stats collection after the daily units (the engine's since 2026-10-24) ----

def test_collection_rebuilds_from_this_runs_published_items_and_publishes_it_last_no_cache_with_history(tmp_path):
  env = {**setup(tmp_path, stats(), stats(D[:3])), "PUBLISH": "true"}
  tsv = units_tsv(tmp_path)
  assert sh(env, "daily", str(tsv), str(tmp_path / "daily")).returncode == 0
  # one unit of the three was not published (a refusal, say): its Item is not read in place of the host's
  pub = tmp_path / "daily/published.txt"
  pub.write_text("\n".join(pub.read_text().split()[:2]) + "\n")
  n = len(published(tmp_path))
  r = sh(env, "collection", str(tsv), str(tmp_path / "daily"), str(tmp_path / "coll"))
  assert r.returncode == 0, r.stdout + r.stderr
  call = (tmp_path / "log.collection").read_text().split()
  assert call[:5] == ["om-extract", "stats-collection", "--units", str(tsv), "--out"]
  items = [call[i + 1] for i, a in enumerate(call) if a == "--items"]
  assert items == [str(tmp_path / f"daily/dhw_5km_CRW_SST_ONMS-{p}/unit/gazetteer/stats/items") for p in ("CINMS", "MBNMS")]
  last = published(tmp_path)[n:]
  assert last == [["--really", "--cache-control", "no-cache", "--keep-history", "--include", "collection.json",
                   "--include", "stats.thumb.png", "--last", "collection.json", str(tmp_path / "coll/stats"),
                   "gazetteer/stats"]]


def test_a_failed_collection_rebuild_publishes_nothing(tmp_path):
  env = {**setup(tmp_path, stats(), stats()), "FAKE_COLL_FAIL": "1"}
  r = sh(env, "collection", str(units_tsv(tmp_path)), str(tmp_path / "daily"), str(tmp_path / "coll"))
  assert r.returncode != 0 and "503" in r.stderr and published(tmp_path) == []


def test_the_daily_catalog_step_rebuilds_the_collection_before_the_catalog_and_after_the_units():
  names = [s.get("name", "") for s in DAILY["steps"]]
  assert names.index("the parity units, each computed, gated and published on PASS") < names.index("rebuild and publish the catalog")
  run = steps(DAILY)["rebuild and publish the catalog"]["run"]
  i = run.index("scripts/stats_unit.sh collection scripts/parity_units.tsv out/daily out/collection")
  assert i < run.index("scripts/build_catalog.sh") and i < run.index("add-item")


def cadence_tsv(tmp_path, cadences=("daily", "weekly", "monthly")):
  f = tmp_path / "units.tsv"
  places = ("ONMS:CINMS", "ONMS:MBNMS", "ONMS:OCNMS")
  f.write_text("place\tcoll\tdataset\tvariable\tcadence\n"
               + "".join(f"{p}\tnoaa_sanctuaries\tdhw_5km\tCRW_SST\t{c}\n" for p, c in zip(places, cadences)))
  return f


def computed(tmp_path):
  f = tmp_path / "log.compute"
  return f.read_text().split() if f.exists() else []


def test_daily_runs_a_unit_only_on_its_cadence_days_a_week_on_mondays_a_month_on_the_1st(tmp_path):
  # CINMS daily, MBNMS weekly, OCNMS monthly; the day is the UTC date (OM_TODAY in a test)
  env = {**setup(tmp_path, stats(), stats()), "PUBLISH": "true"}
  for today, want in (("2026-11-04", ["ONMS:CINMS"]),                          # a Wednesday, not the 1st
                      ("2026-11-02", ["ONMS:CINMS", "ONMS:MBNMS"]),              # a Monday
                      ("2026-11-01", ["ONMS:CINMS", "ONMS:OCNMS"]),              # the 1st, a Sunday
                      ("2027-02-01", ["ONMS:CINMS", "ONMS:MBNMS", "ONMS:OCNMS"])):  # the 1st and a Monday
    (tmp_path / "log.compute").unlink(missing_ok=True)
    r = sh({**env, "OM_TODAY": today}, "daily", str(cadence_tsv(tmp_path)), str(tmp_path / f"d{today}"))
    assert r.returncode == 0, r.stdout + r.stderr
    assert computed(tmp_path) == want, today
    assert f"- not due on {today}: {3 - len(want)}" in (tmp_path / f"d{today}/summary.md").read_text()


def test_daily_with_cadence_all_runs_every_unit_whatever_the_day(tmp_path):
  env = {**setup(tmp_path, stats(), stats()), "PUBLISH": "false", "OM_TODAY": "2026-11-04", "OM_CADENCE": "all"}
  r = sh(env, "daily", str(cadence_tsv(tmp_path)), str(tmp_path / "daily"))
  assert r.returncode == 0 and computed(tmp_path) == ["ONMS:CINMS", "ONMS:MBNMS", "ONMS:OCNMS"]


def test_daily_a_unit_without_a_cadence_column_is_daily(tmp_path):
  env = {**setup(tmp_path, stats(), stats()), "PUBLISH": "false", "OM_TODAY": "2026-11-04"}
  r = sh(env, "daily", str(units_tsv(tmp_path)), str(tmp_path / "daily"))
  assert r.returncode == 0 and len(computed(tmp_path)) == 3


def test_daily_an_unknown_cadence_is_a_malformed_unit_and_a_red_run(tmp_path):
  env = {**setup(tmp_path, stats(), stats()), "PUBLISH": "true", "OM_TODAY": "2026-11-01"}
  r = sh(env, "daily", str(cadence_tsv(tmp_path, ("daily", "hourly", "monthly"))), str(tmp_path / "daily"))
  assert r.returncode == 1 and computed(tmp_path) == ["ONMS:CINMS", "ONMS:OCNMS"]
  assert "dhw_5km/CRW_SST/ONMS:MBNMS (an unknown cadence: hourly)" in r.stdout
  env["OM_CADENCE"] = "sometimes"
  r = sh(env, "daily", str(cadence_tsv(tmp_path)), str(tmp_path / "daily2"))
  assert r.returncode == 2 and "OM_CADENCE" in r.stderr


# ---- the workflow ----

def steps(job):
  return {s.get("name", s.get("uses", "")): s for s in job["steps"]}


def test_the_gate_runs_after_the_compute_and_before_the_upload_which_needs_its_pass():
  names = [s.get("name", "") for s in RUN["steps"]]
  i_compute = names.index("compute the place (om-extract, the chunked engine and its stats item)")
  i_gate = names.index("the compare gate (om-extract compare against the published file)")
  i_up = names.index("upload the stats files (publish mode and the gate's PASS only)")
  assert i_compute < i_gate < i_up
  gate = RUN["steps"][i_gate]
  assert gate["id"] == "gate" and "scripts/stats_unit.sh gate out" in gate["run"] and "exit 1" in gate["run"]
  assert "steps.gate.outputs.verdict == 'PASS'" in RUN["steps"][i_up]["if"]
  assert "--allow-newer" in SCRIPT.read_text() and "om-extract compare" in SCRIPT.read_text()
  # the comparison is an artifact, uploaded whatever the verdict
  art = next(s for s in RUN["steps"] if s.get("with", {}).get("name") == "compare")
  assert art["if"].startswith("always()") and art["with"]["path"] == "out/compare/"


def test_a_test_reference_reaches_the_gate_and_never_publishes():
  inputs = ON["workflow_dispatch"]["inputs"]
  assert inputs["reference_version"]["default"] == ""
  s = steps(RUN)
  assert s["the compare gate (om-extract compare against the published file)"]["env"]["REF_VERSION"] == "${{ inputs.reference_version }}"
  stats_step = s["list the stats files and decide the mode (OM_STATS_PUBLISH, or the dispatch's publish)"]
  assert stats_step["env"]["REF_VERSION"] == "${{ inputs.reference_version }}"
  assert 'echo "reference_version is set (a test of the gate): a dry run, whatever publish says"\n  mode=dry-run' in stats_step["run"]


def test_the_daily_job_runs_the_parity_units_at_0930_on_the_quick_runner_one_at_a_time():
  assert ON["schedule"] == [{"cron": "30 9 * * *"}]
  assert DAILY["if"] == "github.event_name == 'schedule' || (github.event_name == 'workflow_dispatch' && inputs.daily)"
  assert DAILY["runs-on"] == ["self-hosted", "macmini-quick"]
  # the 1st of a month runs the 306 monthly units after the 36 daily ones (about 30 s each from the chunk store, run
  # 40060392665: 18 units in 10 min), so the job gets 10 h, not 5 (ledger week 6)
  assert DAILY["timeout-minutes"] == 600
  assert DAILY["concurrency"] == RUN["concurrency"] == {"group": "requests-run", "cancel-in-progress": False}
  u = next(s for s in DAILY["steps"] if s.get("id") == "units")
  assert 'if grep -q . out/daily/published.txt' in u["run"]
  assert "scripts/stats_unit.sh daily scripts/parity_units.tsv out/daily" in u["run"]
  assert u["env"]["PUBLISH"] == "${{ github.event_name == 'schedule' || inputs.publish }}"
  # the schedule runs the units due that day; a dispatch every unit unless it asks for `due` (ledger week 6)
  assert u["env"]["OM_CADENCE"] == "${{ github.event_name == 'schedule' && 'due' || inputs.cadence }}"
  cad = ON["workflow_dispatch"]["inputs"]["cadence"]
  assert cad["type"] == "choice" and cad["options"] == ["all", "due"] and cad["default"] == "all"
  assert next(s for s in DAILY["steps"] if s.get("with", {}).get("name") == "compare-daily")["if"] == "always()"
  # the run job does not take the daily dispatch
  assert "!inputs.daily" in RUN["if"]
  for s in DAILY["steps"]:
    assert "${{" not in s.get("run", ""), s.get("name")


# the sanctuaries series the engine takes from erddap-places (ledger week 6, 2026-10-24), each with its cadence: the 17
# monthly series of the USF re-serves (frozen upstreams, 2023-12 to 2025-09) run monthly, seascapes (8-day) weekly
NMS18 = {"ONMS:CBNMS", "ONMS:CHNMS", "ONMS:CINMS", "ONMS:FGBNMS", "ONMS:FKNMS", "ONMS:GFNMS", "ONMS:GRNMS", "ONMS:HIHWNMS",
         "ONMS:LONMS", "ONMS:MBNMS", "ONMS:MBPR", "ONMS:MNMS", "ONMS:NMSAS", "ONMS:OCNMS", "ONMS:PMNM", "ONMS:SBNMS", "ONMS:TBNMS",
         "ONMS:WSCNMS"}
REEF4 = {"ONMS:FKNMS", "ONMS:HIHWNMS", "ONMS:NMSAS", "ONMS:PMNM"}
MONTHLY = [("IMERG_monthly_global_precip", "precipitation"), ("moda_npp_mo_glob", "npp")]
# the 15 Copernicus Marine variables (2026-12-22): read from Copernicus Marine's own ARCO stores under its dataset ids
# (om-extract --cmems, no ERDDAP), weekly; until then the USF IMaRS re-serves (cmems_salinity ...), monthly
USF_TO_CM = {'cmems_salinity': 'cmems_mod_glo_phy-so_anfc_0.083deg_P1M-m', 'cmems_altimetry': 'cmems_mod_glo_phy_anfc_0.083deg_P1D-m', 'cmems_biogeochem_carbon': 'cmems_mod_glo_bgc-car_anfc_0.25deg_P1M-m', 'cmems_biogeochem_co2': 'cmems_mod_glo_bgc-co2_anfc_0.25deg_P1M-m', 'cmems_biogeochem_nutrients': 'cmems_mod_glo_bgc-nut_anfc_0.25deg_P1M-m', 'cmems_biogeochem_phyto': 'cmems_mod_glo_bgc-pft_anfc_0.25deg_P1M-m', 'cmems_biogeochem_pp': 'cmems_mod_glo_bgc-bio_anfc_0.25deg_P1M-m', 'cmems_biogeochem_zoo': 'cmems_mod_glo_bgc-plankton_anfc_0.25deg_P1M-m'}
COPERNICUS = [(USF_TO_CM[ds], v) for ds, v in (
  ("cmems_salinity", "so"), *(("cmems_biogeochem_nutrients", v) for v in ("fe", "no3", "po4", "si")),
  ("cmems_biogeochem_phyto", "chl"), ("cmems_biogeochem_phyto", "phyc"), ("cmems_biogeochem_pp", "nppv"),
  ("cmems_biogeochem_pp", "o2"), ("cmems_biogeochem_carbon", "dissic"), ("cmems_biogeochem_carbon", "ph"),
  ("cmems_biogeochem_co2", "spco2"), ("cmems_biogeochem_zoo", "zooc"), ("cmems_altimetry", "mlotst"),
  ("cmems_altimetry", "tob"))]
SERIES_CADENCE = {("dhw_5km", "CRW_SST"): "daily", ("dhw_5km", "CRW_BAA"): "daily",
                  **{s: "monthly" for s in MONTHLY}, **{s: "weekly" for s in COPERNICUS},
                  ("noaa_aoml_seascapes_8day", "CLASS"): "weekly"}


def unit_rows():
  rows = [l.split("\t") for l in (ROOT / "scripts/parity_units.tsv").read_text().splitlines()
          if l and not l.startswith("#")]
  return rows[0], rows[1:]


def test_the_parity_units_are_the_sanctuaries_by_each_series_the_engine_owns_with_its_cadence():
  head, units = unit_rows()
  assert head == ["place", "coll", "dataset", "variable", "cadence"]
  assert all(len(u) == 5 for u in units) and len({tuple(u[:4]) for u in units}) == len(units)
  assert {u[1] for u in units} == {"noaa_sanctuaries"}
  series = {(u[2], u[3]) for u in units}
  # the series move one by one (week 6): each one in the TSV is a known one, with its cadence; dhw_5km (week 1) and
  # IMERG (the first of week 6) are there
  assert len(SERIES_CADENCE) == 20 and series <= set(SERIES_CADENCE)
  assert {("dhw_5km", "CRW_SST"), ("dhw_5km", "CRW_BAA"), ("IMERG_monthly_global_precip", "precipitation")} <= series
  for ds, var in series:
    mine = [u for u in units if (u[2], u[3]) == (ds, var)]
    want = REEF4 if ds == "noaa_aoml_seascapes_8day" else NMS18
    assert {u[0] for u in mine} == want, (ds, var)
    assert {u[4] for u in mine} == {SERIES_CADENCE[(ds, var)]}, (ds, var)


def test_regression_every_parity_unit_is_named_by_the_one_sanctuary_collection():
  # 2026-12-19: the units are `ONMS:<CODE>` in `noaa_sanctuaries`, never the superseded `NMS:<CODE>` in `places`, so
  # the daily job computes, gates and publishes under the canonical key and the stats collection links those Items
  from om_extract.places import canonical_coll, canonical_place_id, default_coll
  _, units = unit_rows()
  assert {u[0] for u in units} == NMS18 and all(p.startswith("ONMS:") for p in NMS18)
  for place, coll, *_ in units:
    assert (canonical_place_id(place), canonical_coll(coll)) == (place, coll) and default_coll(place) == coll


def test_the_units_keep_their_order_series_by_series_and_cinms_first():
  # the cut changed the names only: the same 346 lines in the same order (dhw_5km first, CINMS its first place)
  _, units = unit_rows()
  assert len(units) == 346 and units[0] == ["ONMS:CINMS", "noaa_sanctuaries", "dhw_5km", "CRW_SST", "daily"]
  assert [u[0] for u in units[:3]] == ["ONMS:CINMS", "ONMS:CBNMS", "ONMS:CHNMS"]


def test_the_dhw_5km_units_are_the_36_daily_ones_of_week_1():
  _, units = unit_rows()
  dhw = [u for u in units if u[2] == "dhw_5km"]
  assert len(dhw) == 36 and {u[4] for u in dhw} == {"daily"}
  for p in NMS18:
    assert sorted(u[3] for u in dhw if u[0] == p) == ["CRW_BAA", "CRW_SST"]
