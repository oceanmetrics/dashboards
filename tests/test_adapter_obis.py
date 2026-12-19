# the OBIS adapter: the obis-h3 release's exact place indicators -> year, decade and all-years rows. one test per rule,
# exact rows. fixtures are synthetic (made-up numbers in the real column layout of years.parquet / indicators.parquet).
import datetime as dt
import hashlib
import json
import os
import re

import pyarrow as pa
import pyarrow.parquet as pq
import pytest
import requests

from om_indicators import contract as c
from om_indicators.adapters import obis
from om_indicators.outlines import OUTLINE_NOTES

D = dt.date
REL = "v20261012"
INFO_EEZ = {"places": 2, "records_in": 110, "records_out": 50, "records_total": 150, "overlaps": 3}
INFO_HS = {"places": 1, "records_in": 20, "records_out": 130, "records_total": 150, "overlaps": 0}


def yrow(place, eov, year, n, sp, **kw):
  return {"place_id": place, "eov": eov, "year": year, "n": float(n), "sp": sp, "shannon": 1.0, "simpson": 0.5, "es": None,
          "hill_1": 2.0, "hill_2": 3.0, "bp": 0.25, "density": 0.01, **kw}


def irow(place, eov, decade, n, sp, **kw):
  return {"place_id": place, "eov": eov, "decade": decade, "n": float(n), "sp": sp, "shannon": 1.0, "simpson": 0.5, "es": None,
          "hill_1": 2.0, "hill_2": 3.0, "bp": 0.25, "density": 0.01, **kw}


# ids ----
def test_indicator_ids_for_all_taxa_and_each_eov():
  assert obis.indicator_id("species", "all") == "obis:species"
  assert obis.indicator_id("es50", "hardCorals") == "obis:es50:hard-corals"
  assert obis.indicator_id("records", "marineMammals") == "obis:records:marine-mammals"
  assert obis.indicator_id("density", "seaTurtles") == "obis:density:sea-turtles"


def test_unknown_metric_or_eov_raises():
  with pytest.raises(ValueError, match="unknown metric"):
    obis.indicator_id("chao1", "all")
  with pytest.raises(ValueError, match="unknown eov 'plankton'"):
    obis.indicator_id("species", "plankton")


def test_nine_metrics_by_eight_eovs_are_72_distinct_valid_ids():
  ids = obis.all_indicator_ids()
  assert len(ids) == 72 == len(set(ids))
  pattern = c.load_schema("values-row")["properties"]["indicator"]["pattern"]
  assert all(re.match(pattern, i) for i in ids)


# rows ----
def test_year_decade_and_all_rows_with_n_records_and_units():
  years = [yrow("MRGID:1", "all", 2023, 80, 12, es=9.5), yrow("MRGID:1", "all", 2024, 30, 5)]
  inds = [irow("MRGID:1", "all", 2020, 110, 15, es=11.25), irow("MRGID:1", "all", None, 400, 40, es=20.0)]
  rows = obis.place_rows(years, inds, "mr_eez", 2026)
  assert sorted(rows) == sorted(i for i in obis.all_indicator_ids() if i.count(":") == 1)      # eov all only
  base = {"place_id": "MRGID:1", "coll": "mr_eez", "class": None}
  assert rows["obis:species"] == [
    {**base, "indicator": "obis:species", "time_grain": "year", "time": D(2023, 1, 1), "value": 12, "n": 80.0, "sd": None, "unit": "species"},
    {**base, "indicator": "obis:species", "time_grain": "year", "time": D(2024, 1, 1), "value": 5, "n": 30.0, "sd": None, "unit": "species"},
    {**base, "indicator": "obis:species", "time_grain": "decade", "time": D(2020, 1, 1), "value": 15, "n": 110.0, "sd": None, "unit": "species"},
    {**base, "indicator": "obis:species", "time_grain": "all", "time": None, "value": 40, "n": 400.0, "sd": None, "unit": "species"}]
  assert [(r["time_grain"], r["value"], r["n"], r["unit"]) for r in rows["obis:records"]] == [
    ("year", 80.0, 80.0, "records"), ("year", 30.0, 30.0, "records"), ("decade", 110.0, 110.0, "records"), ("all", 400.0, 400.0, "records")]
  assert [r["value"] for r in rows["obis:es50"]] == [9.5, None, 11.25, 20.0]                   # null stays null (n < 50)
  assert {m: rows[f"obis:{m}"][0]["unit"] for m in ("shannon", "simpson", "es50", "hill1", "hill2", "bp", "density")} == {
    "shannon": "1", "simpson": "1", "es50": "species", "hill1": "1", "hill2": "1", "bp": "1", "density": "records km-2"}
  assert rows["obis:hill1"][0]["value"] == 2.0 and rows["obis:hill2"][0]["value"] == 3.0 and rows["obis:bp"][0]["value"] == 0.25


def test_regression_the_snapshot_year_is_dropped_as_a_year_but_kept_in_its_decade():
  years = [yrow("MRGID:1", "all", 2025, 50, 8), yrow("MRGID:1", "all", 2026, 7, 3)]
  inds = [irow("MRGID:1", "all", 2020, 57, 9)]
  rows = obis.place_rows(years, inds, "mr_eez", 2026)["obis:records"]
  assert [(r["time_grain"], r["time"], r["value"]) for r in rows] == [
    ("year", D(2025, 1, 1), 50.0), ("decade", D(2020, 1, 1), 57.0)]


def test_each_eov_gets_its_own_indicators_and_nan_becomes_null():
  years = [yrow("MRGID:1", "seabirds", 2000, 10, 4, simpson=float("nan")), yrow("MRGID:1", "all", 2000, 99, 20)]
  rows = obis.place_rows(years, [], "mr_eez", 2026)
  assert rows["obis:records:seabirds"][0]["value"] == 10.0 and rows["obis:records"][0]["value"] == 99.0
  assert rows["obis:simpson:seabirds"][0]["value"] is None


def test_rows_validate_against_the_contract():
  years = [yrow("MRGID:1", "fish", 2000, 10, 4)]
  inds = [irow("MRGID:1", "fish", 1990, 10, 4), irow("MRGID:1", "fish", None, 10, 4)]
  for ind, rows in obis.place_rows(years, inds, "mr_eez", 2026).items():
    assert c.validate_rows(rows) == [], ind


# the overlap rule ----
def test_overlap_note_states_the_rule_with_the_numbers_of_release_json():
  assert obis.overlap_note("mr_eez", INFO_EEZ) == (
    "a record counts in every place whose polygon contains it (Marine Regions joint regimes overlap their parties' 200 NM "
    "zones; 3 locations fall in more than one place, adding 10 to a sum of the place totals in mr_eez); totals across places therefore exceed the distinct records "
    "and are never summed")
  assert "no overlaps in mr_high_seas" in obis.overlap_note("mr_high_seas", INFO_HS)


def test_method_names_the_exact_point_in_polygon_and_the_eov_seeds():
  m = obis.method("mr_eez", INFO_EEZ, "2026-10-11")
  assert m.startswith("exact point-in-polygon on the OBIS snapshot of 2026-10-11")
  assert "IOOS Marine Life Data Network taxonomy seeds" in m and "never summed" in m and "snapshot year 2026 is incomplete" in m


# run ----
def make_release(tmp_path, with_place_exact=True, release_in_file=REL, more=None, index=None):
  """a synthetic release under tmp_path and its gazetteer index. `more` adds release collections
  ({coll: (years rows, indicators rows, info)}); `index` replaces the index ({place_id: collection})."""
  root = tmp_path / "obis-h3"
  base = root / REL
  years = {"mr_eez": [yrow("MRGID:1", "all", 2024, 60, 9), yrow("MRGID:1", "all", 2026, 5, 2), yrow("MRGID:2", "all", 2024, 30, 4),
                      yrow("MRGID:1", "mangroves", 2024, 12, 3)],
           "mr_high_seas": [yrow("MRGID:9", "all", 2024, 20, 6)]}
  inds = {"mr_eez": [irow("MRGID:1", "all", None, 75, 10), irow("MRGID:2", "all", None, 35, 4), irow("MRGID:1", "mangroves", None, 12, 3)],
          "mr_high_seas": [irow("MRGID:9", "all", None, 20, 6)]}
  infos = {"mr_eez": INFO_EEZ, "mr_high_seas": INFO_HS}
  for coll, (y, i, info) in (more or {}).items():
    years[coll], inds[coll], infos[coll] = y, i, info
  for coll in years:
    d = base / "place_exact" / f"coll={coll}"
    d.mkdir(parents=True)
    pq.write_table(pa.Table.from_pylist(years[coll], schema=pa.schema([
      ("place_id", pa.string()), ("eov", pa.string()), ("year", pa.int32()), ("n", pa.float64()), ("sp", pa.int32()),
      ("shannon", pa.float64()), ("simpson", pa.float64()), ("es", pa.float64()), ("hill_1", pa.float64()),
      ("hill_2", pa.float64()), ("bp", pa.float64()), ("density", pa.float64())])), d / "years.parquet")
    pq.write_table(pa.Table.from_pylist(inds[coll], schema=pa.schema([
      ("place_id", pa.string()), ("eov", pa.string()), ("decade", pa.int32()), ("n", pa.float64()), ("sp", pa.int32()),
      ("shannon", pa.float64()), ("simpson", pa.float64()), ("es", pa.float64()), ("hill_1", pa.float64()),
      ("hill_2", pa.float64()), ("bp", pa.float64()), ("density", pa.float64())])), d / "indicators.parquet")
  layers = {"place_exact": {"collections": infos}} if with_place_exact else {}
  (base / "release.json").write_text(json.dumps({"release": release_in_file, "obis_snapshot": "2026-10-11", "worms_version": "2026-10-01",
                                                 "built_at": "2026-10-12T11:52:30Z", "layers": layers}))
  (root / "latest.json").write_text(json.dumps({"release": REL, "base": str(base) + "/", "obis_snapshot": "2026-10-11",
                                                "worms_version": "2026-10-01", "built_at": "2026-10-12T11:52:30Z"}))
  index = {"MRGID:1": "mr_eez", "MRGID:2": "mr_eez", "MRGID:9": "mr_high_seas"} if index is None else index
  write_index(tmp_path, index)
  return str(root) + "/"


def write_index(tmp_path, index):
  """the gazetteer index of a test: {place_id: collection}, or a list of (place_id, collection) for a place listed in two"""
  rows = list(index.items()) if isinstance(index, dict) else list(index)
  pq.write_table(pa.table({"place_id": [r[0] for r in rows], "collection": [r[1] for r in rows]}), tmp_path / "places_index.parquet")


def run(tmp_path, root, release=None, **kw):
  return obis.run(tmp_path / "out", release=release, cache=tmp_path / "cache", root=root, index=tmp_path / "places_index.parquet", **kw)


def test_run_writes_a_file_per_indicator_and_collection_and_skips_empty_ones(tmp_path):
  s = run(tmp_path, make_release(tmp_path), release=REL)
  files = {(f["indicator"], f["coll"]): f for f in s["files"]}
  assert ("obis:records", "mr_eez") in files and ("obis:records", "mr_high_seas") in files
  assert ("obis:records:mangroves", "mr_eez") in files and ("obis:records:mangroves", "mr_high_seas") not in files   # no rows, no file
  assert ("obis:records:fish", "mr_eez") not in files
  assert (files[("obis:records", "mr_eez")]["rows"], files[("obis:records", "mr_eez")]["places"]) == (4, 2)
  assert (s["release"], s["obis_snapshot"], s["worms_version"]) == (REL, "2026-10-11", "2026-10-01")


def test_run_default_release_is_latest_json_and_rows_are_exact(tmp_path):
  s = run(tmp_path, make_release(tmp_path))
  assert s["release"] == REL
  t, _ = c.read_values(c.values_path(tmp_path / "out", "obis:species", "mr_eez"))
  assert t.to_pylist() == [
    {"place_id": "MRGID:1", "coll": "mr_eez", "indicator": "obis:species", "time_grain": "all", "time": None, "class": None,
     "value": 10.0, "n": 75.0, "sd": None, "unit": "species"},
    {"place_id": "MRGID:1", "coll": "mr_eez", "indicator": "obis:species", "time_grain": "year", "time": D(2024, 1, 1), "class": None,
     "value": 9.0, "n": 60.0, "sd": None, "unit": "species"},
    {"place_id": "MRGID:2", "coll": "mr_eez", "indicator": "obis:species", "time_grain": "all", "time": None, "class": None,
     "value": 4.0, "n": 35.0, "sd": None, "unit": "species"},
    {"place_id": "MRGID:2", "coll": "mr_eez", "indicator": "obis:species", "time_grain": "year", "time": D(2024, 1, 1), "class": None,
     "value": 4.0, "n": 30.0, "sd": None, "unit": "species"}]                                  # 2026 (the snapshot year) is not a year row


def test_run_provenance_lists_the_release_files_with_checksums(tmp_path):
  root = make_release(tmp_path)
  run(tmp_path, root, release=REL, only=["obis:records"])
  assert c.validate_tree(tmp_path / "out") == {}
  _, p = c.read_values(c.values_path(tmp_path / "out", "obis:records", "mr_eez"))
  assert p["producer"] == {"name": "obisindicators", "url": "https://github.com/marinebon/obisindicators", "version": REL}
  hrefs = [s["href"] for s in p["sources"]]
  assert hrefs == [f"{root}{REL}/release.json", f"{root}{REL}/place_exact/coll=mr_eez/years.parquet",
                   f"{root}{REL}/place_exact/coll=mr_eez/indicators.parquet"]
  with open(f"{root}{REL}/place_exact/coll=mr_eez/years.parquet", "rb") as fh:
    assert p["sources"][1]["checksum"] == "sha256:" + hashlib.sha256(fh.read()).hexdigest()
  assert p["sources"][0]["updated"] == "2026-10-12T11:52:30Z"
  # contract 1.2: release.json is the manifest, the two parquet files are the data; no source has a STAC item
  assert [(s["role"], s["item"]) for s in p["sources"]] == [("manifest", None), ("data", None), ("data", None)]
  assert p["source_version"] == "OBIS snapshot 2026-10-11, WoRMS 2026-10-01, obis-h3 v20261012"
  assert "3 locations fall in more than one place, adding 10 to a sum of the place totals in mr_eez" in p["method"]
  assert p["dataset"]["id"] == "obis" and p["dataset"]["title"] == "OBIS occurrence data" and p["dataset"]["license"] == "various"
  assert p["dataset"]["citation"] == ("OBIS (2026) Ocean Biodiversity Information System. Intergovernmental Oceanographic "
                                      "Commission of UNESCO. https://obis.org")
  assert [(x["name"], x["roles"]) for x in p["dataset"]["providers"]] == [
    ("Ocean Biodiversity Information System (OBIS)", ["producer", "licensor"]), ("obisindicators", ["processor"])]
  assert p["license"] == "CC-BY-4.0" and p["code"]["adapter"] == "om_indicators.adapters.obis"
  _, hs = c.read_values(c.values_path(tmp_path / "out", "obis:records", "mr_high_seas"))
  assert "no overlaps in mr_high_seas" in hs["method"]


def test_reconciliation_all_grain_records_summed_over_places_equal_records_in(tmp_path):
  """the 'all' rows of obis:records add up to the release's records_in for each collection (synthetic release)."""
  run(tmp_path, make_release(tmp_path), release=REL, only=["obis:records"])
  for coll, info in (("mr_eez", {"records_in": 75 + 35}), ("mr_high_seas", {"records_in": 20})):
    t, _ = c.read_values(c.values_path(tmp_path / "out", "obis:records", coll))
    assert sum(r["value"] for r in t.to_pylist() if r["time_grain"] == "all") == info["records_in"]


def test_run_refuses_a_release_without_the_place_exact_layer(tmp_path):
  with pytest.raises(ValueError, match="has no place_exact layer"):
    run(tmp_path, make_release(tmp_path, with_place_exact=False), release=REL)


def test_run_refuses_a_release_json_of_another_release(tmp_path):
  with pytest.raises(ValueError, match="is release 'v1', expected 'v20261012'"):
    run(tmp_path, make_release(tmp_path, release_in_file="v1"), release=REL)


def test_regression_a_place_the_gazetteer_no_longer_lists_is_skipped_and_named(tmp_path):
  # 2026-12-19: noaa_sanctuaries 2.0.0 replaces its 47 unit ids; the frozen release still holds them
  root = make_release(tmp_path)
  pq.write_table(pa.table({"place_id": ["MRGID:1", "MRGID:9"], "collection": ["mr_eez", "mr_high_seas"]}),
                 tmp_path / "places_index.parquet")                                  # MRGID:2 left mr_eez
  s = run(tmp_path, root, release=REL)
  assert s["retired"] == ["mr_eez/MRGID:2"]
  files = {(f["indicator"], f["coll"]): f for f in s["files"]}
  assert (files[("obis:records", "mr_eez")]["rows"], files[("obis:records", "mr_eez")]["places"]) == (2, 1)
  t, _ = c.read_values(c.values_path(tmp_path / "out", "obis:records", "mr_eez"))
  assert {r["place_id"] for r in t.to_pylist()} == {"MRGID:1"}


def test_a_collection_with_no_place_left_writes_no_file(tmp_path):
  root = make_release(tmp_path)
  pq.write_table(pa.table({"place_id": ["MRGID:1", "MRGID:2"], "collection": ["mr_eez", "mr_eez"]}),
                 tmp_path / "places_index.parquet")                                  # mr_high_seas has no place left
  s = run(tmp_path, root, release=REL)
  assert s["retired"] == ["mr_high_seas/MRGID:9"]
  assert {f["coll"] for f in s["files"]} == {"mr_eez"}
  assert not c.values_path(tmp_path / "out", "obis:records", "mr_high_seas").exists()


def test_nothing_retired_is_an_empty_list(tmp_path):
  assert run(tmp_path, make_release(tmp_path), release=REL)["retired"] == []


def test_run_refuses_an_index_that_holds_no_place_of_the_release(tmp_path):
  root = make_release(tmp_path)
  pq.write_table(pa.table({"place_id": ["MRGID:77"], "collection": ["mr_eez"]}), tmp_path / "places_index.parquet")
  with pytest.raises(ValueError, match=r"no place of release v20261012 is in the gazetteer index .* \(3 place\(s\) not found\)"):
    run(tmp_path, root, release=REL)


def test_run_refuses_a_place_listed_twice_in_its_collection(tmp_path):
  root = make_release(tmp_path)
  pq.write_table(pa.table({"place_id": ["MRGID:1", "MRGID:1", "MRGID:2", "MRGID:9"],
                           "collection": ["mr_eez", "mr_eez", "mr_eez", "mr_high_seas"]}), tmp_path / "places_index.parquet")
  with pytest.raises(ValueError, match=r"place_id 'MRGID:1' resolves to 2 rows with collection 'mr_eez'"):
    run(tmp_path, root, release=REL)


# the one sanctuary collection (2026-12-19): the frozen release's names, written under the canonical ones ----
INFO_PL = {"places": 2, "records_in": 90, "records_out": 60, "records_total": 150, "overlaps": 0}
INFO_NS = {"places": 2, "records_in": 47, "records_out": 105, "records_total": 150, "overlaps": 1}
LONG = "ONMS:florida-keys-national-marine-sanctuary"            # one of the 47 unit rows the release's noaa_sanctuaries holds
EEZ = {"MRGID:1": "mr_eez", "MRGID:2": "mr_eez", "MRGID:9": "mr_high_seas"}
CUT = {**EEZ, "ONMS:CINMS": "noaa_sanctuaries", "ONMS:FKNMS": "noaa_sanctuaries"}      # the index after the gazetteer's cut


def sanctuaries(canonical=()):
  """the release as it is: `places` holds the sanctuaries as NMS:<CODE>, `noaa_sanctuaries` a retired long id (and the
  rows of `canonical`, for a release that already holds a place under its canonical id)."""
  return {
    "places": ([yrow("NMS:CINMS", "all", 2024, 50, 8), yrow("NMS:FKNMS", "all", 2024, 40, 7), yrow("NMS:CINMS", "mangroves", 2024, 3, 1)],
               [irow("NMS:CINMS", "all", None, 50, 8), irow("NMS:FKNMS", "all", None, 40, 7), irow("NMS:CINMS", "mangroves", None, 3, 1)],
               INFO_PL),
    "noaa_sanctuaries": ([yrow(LONG, "all", 2024, 44, 5), *(yrow(p, "all", 2024, n, sp) for p, n, sp in canonical)],
                         [irow(LONG, "all", None, 44, 5), *(irow(p, "all", None, n, sp) for p, n, sp in canonical)], INFO_NS)}


def test_release_targets_are_the_canonical_collections_with_the_canonical_release_collection_first():
  assert obis.release_targets(["places", "mr_eez", "noaa_sanctuaries"]) == {
    "mr_eez": ["mr_eez"], "noaa_sanctuaries": ["noaa_sanctuaries", "places"]}
  assert obis.release_targets(["places"]) == {"noaa_sanctuaries": ["places"]}           # a release with the legacy one alone
  assert obis.release_targets([]) == {}


def test_merge_places_keeps_a_listed_place_under_its_canonical_id():
  keep, retired, superseded = obis.merge_places([("places", {"NMS:A", "NMS:B"})], lambda ids: ids)
  assert keep == {"places": {"NMS:A": "ONMS:A", "NMS:B": "ONMS:B"}} and retired == [] and superseded == []


def test_merge_places_retires_a_place_the_index_does_not_list_under_its_canonical_id():
  keep, retired, superseded = obis.merge_places([("noaa_sanctuaries", {LONG}), ("places", {"NMS:A", "NMS:B"})],
                                                lambda ids: ids & {"ONMS:A"})
  assert keep == {"noaa_sanctuaries": {}, "places": {"NMS:A": "ONMS:A"}}
  assert retired == [f"noaa_sanctuaries/{LONG}", "places/NMS:B"] and superseded == []


def test_merge_places_the_canonical_collections_place_wins_and_the_legacy_one_is_superseded():
  keep, retired, superseded = obis.merge_places([("noaa_sanctuaries", {"ONMS:A"}), ("places", {"NMS:A", "NMS:B"})], lambda ids: ids)
  assert keep == {"noaa_sanctuaries": {"ONMS:A": "ONMS:A"}, "places": {"NMS:B": "ONMS:B"}}
  assert retired == [] and superseded == ["places/NMS:A"]


def test_run_writes_the_releases_places_collection_as_noaa_sanctuaries_and_onms_ids(tmp_path):
  s = run(tmp_path, make_release(tmp_path, more=sanctuaries(), index=CUT), release=REL)
  files = {(f["indicator"], f["coll"]): f for f in s["files"]}
  assert not [k for k in files if k[1] == "places"] and not c.values_path(tmp_path / "out", "obis:records", "places").exists()
  assert (files[("obis:records", "noaa_sanctuaries")]["rows"], files[("obis:records", "noaa_sanctuaries")]["places"]) == (4, 2)
  t, _ = c.read_values(c.values_path(tmp_path / "out", "obis:species", "noaa_sanctuaries"))
  assert t.to_pylist() == [
    {"place_id": "ONMS:CINMS", "coll": "noaa_sanctuaries", "indicator": "obis:species", "time_grain": "all", "time": None,
     "class": None, "value": 8.0, "n": 50.0, "sd": None, "unit": "species"},
    {"place_id": "ONMS:CINMS", "coll": "noaa_sanctuaries", "indicator": "obis:species", "time_grain": "year", "time": D(2024, 1, 1),
     "class": None, "value": 8.0, "n": 50.0, "sd": None, "unit": "species"},
    {"place_id": "ONMS:FKNMS", "coll": "noaa_sanctuaries", "indicator": "obis:species", "time_grain": "all", "time": None,
     "class": None, "value": 7.0, "n": 40.0, "sd": None, "unit": "species"},
    {"place_id": "ONMS:FKNMS", "coll": "noaa_sanctuaries", "indicator": "obis:species", "time_grain": "year", "time": D(2024, 1, 1),
     "class": None, "value": 7.0, "n": 40.0, "sd": None, "unit": "species"}]
  # the 47 unit rows the release's own noaa_sanctuaries holds are retired by name, never aliased
  assert s["retired"] == [f"noaa_sanctuaries/{LONG}"] and s["superseded"] == []
  assert c.validate_tree(tmp_path / "out") == {}


def test_a_merged_file_lists_every_release_file_read_and_says_the_names_changed(tmp_path):
  root = make_release(tmp_path, more=sanctuaries(), index=CUT)
  run(tmp_path, root, release=REL, only=["obis:records"])
  _, p = c.read_values(c.values_path(tmp_path / "out", "obis:records", "noaa_sanctuaries"))
  base = f"{root}{REL}/place_exact/"
  assert [x["href"] for x in p["sources"]] == [
    f"{root}{REL}/release.json", base + "coll=noaa_sanctuaries/years.parquet", base + "coll=noaa_sanctuaries/indicators.parquet",
    base + "coll=places/years.parquet", base + "coll=places/indicators.parquet"]
  assert [x["role"] for x in p["sources"]] == ["manifest", "data", "data", "data", "data"]
  with open(base + "coll=places/years.parquet", "rb") as fh:
    assert p["sources"][3]["checksum"] == "sha256:" + hashlib.sha256(fh.read()).hexdigest()
  # only `places` gave rows: its overlap numbers, and the sentence on the names
  assert "no overlaps in places" in p["method"] and "noaa_sanctuaries);" not in p["method"]
  assert ("The release holds these places as its collection places, under that collection's place ids; they are written "
          "here under the collection that replaced it in the gazetteer, noaa_sanctuaries, and its place ids (the same places)") in p["method"]
  # a collection that kept its name says nothing of names
  _, eez = c.read_values(c.values_path(tmp_path / "out", "obis:records", "mr_eez"))
  assert "The release holds" not in eez["method"] and eez["method"] == obis.method("mr_eez", INFO_EEZ, "2026-10-11")


def test_the_same_place_from_both_release_collections_is_the_canonical_collections_and_the_legacy_rows_are_named(tmp_path):
  # a later release holds ONMS:CINMS in noaa_sanctuaries and still NMS:CINMS in places: one place, the canonical rows
  root = make_release(tmp_path, more=sanctuaries(canonical=[("ONMS:CINMS", 99, 11)]), index=CUT)
  s = run(tmp_path, root, release=REL)
  assert s["superseded"] == ["places/NMS:CINMS"] and s["retired"] == [f"noaa_sanctuaries/{LONG}"]
  t, p = c.read_values(c.values_path(tmp_path / "out", "obis:records", "noaa_sanctuaries"))
  rows = {(r["place_id"], r["time_grain"]): r["value"] for r in t.to_pylist()}
  assert rows == {("ONMS:CINMS", "all"): 99.0, ("ONMS:CINMS", "year"): 99.0, ("ONMS:FKNMS", "all"): 40.0, ("ONMS:FKNMS", "year"): 40.0}
  # the superseded place's other rows go too: no mangroves file from the legacy NMS:CINMS
  assert not c.values_path(tmp_path / "out", "obis:records:mangroves", "noaa_sanctuaries").exists()
  # rows of both release collections: both overlap numbers, and "some of these places" changed names
  assert "adding 2 to a sum of the place totals in noaa_sanctuaries; no overlaps in places" in p["method"]
  assert "The release holds some of these places as its collection places" in p["method"]


def test_before_the_gazetteers_cut_the_releases_places_rows_are_retired_not_written_under_an_id_the_index_lacks(tmp_path):
  # an index that still holds the sanctuaries as `places` / NMS:<CODE> and the 47 unit rows: nothing is written under an
  # ONMS:<CODE> the gazetteer does not list (the gazetteer's cut comes first)
  root = make_release(tmp_path, more=sanctuaries(), index={**EEZ, "NMS:CINMS": "places", "NMS:FKNMS": "places", LONG: "noaa_sanctuaries"})
  s = run(tmp_path, root, release=REL, only=["obis:records"])
  assert s["retired"] == ["places/NMS:CINMS", "places/NMS:FKNMS"]
  t, _ = c.read_values(c.values_path(tmp_path / "out", "obis:records", "noaa_sanctuaries"))
  assert {r["place_id"] for r in t.to_pylist()} == {LONG}


def test_a_file_that_holds_florida_keys_says_its_values_are_of_the_older_outline(tmp_path):
  run(tmp_path, make_release(tmp_path, more=sanctuaries(), index=CUT), release=REL)
  _, p = c.read_values(c.values_path(tmp_path / "out", "obis:records", "noaa_sanctuaries"))
  assert p["method"].endswith(". " + OUTLINE_NOTES["ONMS:FKNMS"])
  assert p["method"] == obis.method("places", INFO_PL, "2026-10-11", target="noaa_sanctuaries") + ". " + OUTLINE_NOTES["ONMS:FKNMS"]
  # the mangroves file holds Channel Islands alone, and the EEZ files no sanctuary: no sentence
  _, m = c.read_values(c.values_path(tmp_path / "out", "obis:records:mangroves", "noaa_sanctuaries"))
  _, eez = c.read_values(c.values_path(tmp_path / "out", "obis:records", "mr_eez"))
  assert "outline" not in m["method"] and "outline" not in eez["method"]


def test_reconciliation_holds_for_a_merged_collection(tmp_path):
  run(tmp_path, make_release(tmp_path, more=sanctuaries(), index=CUT), release=REL, only=["obis:records"])
  t, _ = c.read_values(c.values_path(tmp_path / "out", "obis:records", "noaa_sanctuaries"))
  assert sum(r["value"] for r in t.to_pylist() if r["time_grain"] == "all") == 50 + 40        # the kept places' records


# network ----
def _bucket_reachable() -> bool:
  try:
    return requests.head(obis.ROOT + "latest.json", timeout=10).status_code == 200
  except requests.RequestException:
    return False


@pytest.mark.network
@pytest.mark.skipif(os.environ.get("OM_OFFLINE") == "1", reason="OM_OFFLINE=1")
def test_published_all_grain_records_sum_to_records_in_of_release_json(tmp_path):
  if not _bucket_reachable():
    pytest.skip("bucket unreachable")
  s = obis.run(tmp_path / "out", cache=tmp_path / "cache", only=["obis:records"])
  rj = json.loads((tmp_path / "cache" / s["release"] / "release.json").read_text())
  colls = rj["layers"]["place_exact"]["collections"]
  assert set(colls) >= {"mr_eez", "mr_high_seas"}
  # a release collection is written under its canonical collection (`places` under `noaa_sanctuaries`), without the
  # places the gazetteer no longer lists (retired) or that the canonical collection gave already (superseded)
  for target, sources in obis.release_targets(list(colls)).items():
    gone = [x for x in s["retired"] + s["superseded"] if x.split("/", 1)[0] in sources]
    path = c.values_path(tmp_path / "out", "obis:records", target)
    rows = [r for r in c.read_values(path)[0].to_pylist() if r["time_grain"] == "all"] if path.exists() else []
    assert len(rows) == sum(colls[x]["places"] for x in sources) - len(gone), target
    assert {r["coll"] for r in rows} <= {target}
    if not gone:
      assert sum(r["value"] for r in rows) == sum(colls[x]["records_in"] for x in sources), target
      assert sum(r["n"] for r in rows) == sum(colls[x]["records_in"] for x in sources), target
  assert c.validate_tree(tmp_path / "out") == {}


def test_the_releases_are_read_from_the_storage_host():
  assert obis.ROOT == "https://storage.oceanmetrics.io/obis-h3/"
  assert obis.GAZETTEER_INDEX == "https://storage.oceanmetrics.io/gazetteer/index/places_index.parquet"
