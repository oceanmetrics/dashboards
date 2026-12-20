# the coverage table against schema/coverage.schema.json (om_indicators.schema): one test per rule. the values
# contract's own tests moved to oceanmetrics/extract tests/test_contract.py with om_extract.contract.
import json

import pyarrow as pa
import pyarrow.parquet as pq

from om_indicators import schema as c

IND = "erddap:dhw_5km:CRW_SST:mean"


# coverage ----
def cov_row(**kw):
  base = {"place_id": "NMS:A", "place_name": "Alpha", "coll": "places", "indicator": IND, "time_grain": "year",
          "t0": "2006-01-01", "t1": "2020-01-01", "n_periods": 15, "last_time": "2020-01-01", "last_value": 9.0,
          "last_class": None, "status_method": "iea-sd", "status": "above", "trend": "up", "recent_mean": 7.0,
          "recent_from": "2016-01-01", "recent_to": "2020-01-01", "lt_mean": 2.3, "lt_sd": 3.5, "why": None,
          "sentence": "x", "spark": "[]"}
  return {**base, **kw}


def test_coverage_rows_validate(tmp_path):
  p = tmp_path / "coverage.parquet"
  pq.write_table(pa.Table.from_pylist([cov_row(), cov_row(time_grain="month", status_method=None, status=None, trend=None)]), p)
  assert c.validate_coverage(p) == []


def test_coverage_status_needs_a_method_and_unique_keys(tmp_path):
  p = tmp_path / "coverage.parquet"
  pq.write_table(pa.Table.from_pylist([cov_row(status_method=None), cov_row(status_method=None)]), p)
  assert c.validate_coverage(p) == [
    f"{p}: row 0: a status or trend without a status_method",
    f"{p}: row 1: duplicate (coll, place_id, indicator, time_grain) ('places', 'NMS:A', '{IND}', 'year')",
    f"{p}: row 1: a status or trend without a status_method"]


def test_coverage_status_words(tmp_path):
  p = tmp_path / "coverage.parquet"
  pq.write_table(pa.Table.from_pylist([cov_row(status="good")]), p)
  assert c.validate_coverage(p) == [f"{p}: row 0: status: 'good' is not one of ['above', 'within', 'below', None]"]


def test_coverage_lat_lon_are_optional_and_bounded(tmp_path):
  """lat and lon (the centre of the place's bbox, for ordering by position) may be absent, null, or inside the globe."""
  p = tmp_path / "coverage.parquet"
  pq.write_table(pa.Table.from_pylist([cov_row(), cov_row(place_id="NMS:B", lat=37.0, lon=-123.0), cov_row(place_id="NMS:C", lat=None, lon=None)]), p)
  assert c.validate_coverage(p) == []
  pq.write_table(pa.Table.from_pylist([cov_row(lat=95.0, lon=181.0)]), p)
  assert c.validate_coverage(p) == [f"{p}: row 0: lat: 95.0 is greater than the maximum of 90", f"{p}: row 0: lon: 181.0 is greater than the maximum of 180"]


def test_coverage_through_and_ended_are_optional_and_typed(tmp_path):
  """through (how far the series goes), its grain and ended may be absent or null; ended is a boolean, the grain a grain."""
  p = tmp_path / "coverage.parquet"
  pq.write_table(pa.Table.from_pylist([cov_row(), cov_row(place_id="NMS:B", through="2026-12-18", through_grain="day", ended=False),
                                       cov_row(place_id="NMS:C", through=None, through_grain=None, ended=None)]), p)
  assert c.validate_coverage(p) == []
  pq.write_table(pa.Table.from_pylist([cov_row(through_grain="week", ended="no")]), p)
  assert c.validate_coverage(p) == [f"{p}: row 0: through_grain: 'week' is not one of ['decade', 'year', 'month', 'day', None]",
                                    f"{p}: row 0: ended: 'no' is not of type 'boolean', 'null'"]


# coverage in parts (src/coverage/parts.ts) ----
SLIM = ["place_id", "coll", "indicator", "time_grain", "last_value"]


def parts_catalog(root, groups=None, slim_extra=False, rows_said=None):
  """a catalog whose coverage.parquet has NMS:A (places) and MRGID:1 (mr_eez), and coverage/ in parts as the builder writes them"""
  rows = [cov_row(), cov_row(place_id="MRGID:1", coll="mr_eez")]
  pq.write_table(pa.Table.from_pylist(rows), root / "coverage.parquet")
  out = []
  for coll in groups or ["mr_eez", "places"]:
    mine = [r for r in rows if r["coll"] == coll]
    d = root / "coverage" / f"coll={coll}"
    d.mkdir(parents=True)
    cols = SLIM + (["sentence"] if slim_extra else [])
    pq.write_table(pa.Table.from_pylist([{k: r[k] for k in cols} for r in mine]), d / "slim.parquet")
    pq.write_table(pa.Table.from_pylist(mine), d / "full.parquet")
    out.append({"coll": coll, "slim": f"coverage/coll={coll}/slim.parquet", "full": f"coverage/coll={coll}/full.parquet",
                "rows": rows_said if rows_said is not None else len(mine), "places": [{"id": r["place_id"]} for r in mine]})
  (root / "coverage" / "index.json").write_text(json.dumps({"format": 1, "columns": SLIM, "groups": out}))
  return root / "coverage" / "index.json"


def test_coverage_parts_that_add_up_to_the_table_validate(tmp_path):
  parts_catalog(tmp_path)
  assert c.validate_coverage_parts(tmp_path) == []


def test_a_catalog_without_coverage_parts_has_nothing_to_check(tmp_path):
  pq.write_table(pa.Table.from_pylist([cov_row()]), tmp_path / "coverage.parquet")
  assert c.validate_coverage_parts(tmp_path) == []


def test_coverage_parts_a_slim_file_has_only_the_slim_columns_and_each_file_the_rows_the_index_says(tmp_path):
  ix = parts_catalog(tmp_path, slim_extra=True, rows_said=2)
  assert c.validate_coverage_parts(tmp_path) == [
    f"{ix}: coverage/coll=mr_eez/slim.parquet: columns {SLIM + ['sentence']}, expected {SLIM}",
    f"{ix}: coverage/coll=mr_eez/slim.parquet: 1 rows, the index says 2",
    f"{ix}: coverage/coll=mr_eez/full.parquet: 1 rows, the index says 2",
    f"{ix}: coverage/coll=places/slim.parquet: columns {SLIM + ['sentence']}, expected {SLIM}",
    f"{ix}: coverage/coll=places/slim.parquet: 1 rows, the index says 2",
    f"{ix}: coverage/coll=places/full.parquet: 1 rows, the index says 2",
    f"{ix}: the groups hold 4 rows, coverage.parquet 2"]


def test_coverage_parts_must_hold_every_place_and_row_of_the_table(tmp_path):
  ix = parts_catalog(tmp_path, groups=["places"])
  assert c.validate_coverage_parts(tmp_path) == [
    f"{ix}: the groups hold 1 rows, coverage.parquet 2",
    f"{ix}: places not in the index: ['MRGID:1']; listed but not in the table: []"]
  (tmp_path / "coverage" / "coll=places" / "full.parquet").unlink()
  assert f"{ix}: group 'places': no coverage/coll=places/full.parquet" in c.validate_coverage_parts(tmp_path)


def test_coverage_parts_of_another_format_are_not_read(tmp_path):
  ix = parts_catalog(tmp_path)
  ix.write_text(json.dumps({"format": 2}))
  assert c.validate_coverage_parts(tmp_path) == [f"{ix}: format 2, expected 1"]


def test_coverage_parts_list_a_place_in_one_group_only(tmp_path):
  ix = parts_catalog(tmp_path)
  data = json.loads(ix.read_text())
  data["groups"][0]["places"].append({"id": "NMS:A"})
  ix.write_text(json.dumps(data))
  assert c.validate_coverage_parts(tmp_path) == [f"{ix}: place 'NMS:A' is listed in 'mr_eez' and 'places'"]
