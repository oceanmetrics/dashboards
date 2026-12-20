"""the cmems-places adapter: the place producer's published folder -> one values file per indicator x collection.
the folder is made by the producer itself on synthetic grids (tests/cmems_fixture.py), so the two cannot drift."""
import datetime as dt
import json

import pyarrow as pa
import pyarrow.parquet as pq
import pytest

from cmems_fixture import INFO, LAYERS, NO3, box, grid
from om_indicators import contract
from om_indicators.adapters import cmems_places as adapter
from om_indicators.adapters import erddap_places as ep
from om_indicators.outlines import OUTLINE_NOTES, with_outline_notes
from om_indicators.producers import cmems_place as cp

SOURCE = {"kind": "reference", "url": "https://geo.example/wfs?mrgid=5670"}


def make_folder(tmp_path, places=(("MRGID:5670", "mr_eez"), ("MRGID:5671", "mr_eez"))):
  """a published producer folder (files + index.json) for `places`, each computed over the same two-cell polygon"""
  folder = tmp_path / "producer"
  entries = []
  for k, (place, coll) in enumerate(places):
    s = cp.produce(place, coll, NO3, folder, layers=LAYERS, info=lambda ds, v: INFO,
                   geometry=lambda pid, layer: (box(0.5, 0.5, 2.5, 1.5), SOURCE), subset=lambda ds, v, w, s, e: grid(3, depth=0.5057) + k,
                   created=f"2026-10-2{k}T12:00:00Z", commit="abc1234", toolbox_version="2.5.0")
    entries.append(s["entry"])
  cp.publish(folder, entries, dest="s3://bucket/x", base=str(tmp_path / "nothing-published-yet"), run=lambda cmd, check: None)
  return folder


def test_the_places_of_one_indicator_and_collection_become_one_values_file_exact_rows(tmp_path):
  folder = make_folder(tmp_path)
  out = tmp_path / "catalog"
  summary = adapter.run(out, base=str(folder), cache=tmp_path / "cache")
  path = contract.values_path(out, NO3, "mr_eez")
  assert summary["files"] == [{"indicator": NO3, "coll": "mr_eez", "path": str(path), "rows": 6, "places": 2}]
  table, prov = contract.read_values(path)
  rows = sorted(((r["place_id"], r["time"].isoformat(), r["value"], r["n"]) for r in table.to_pylist()))
  assert rows == [("MRGID:5670", "2020-01-01", 11.5, 1.0), ("MRGID:5670", "2020-02-01", 111.5, 1.0), ("MRGID:5670", "2020-03-01", 211.5, 1.0),
                  ("MRGID:5671", "2020-01-01", 12.5, 1.0), ("MRGID:5671", "2020-02-01", 112.5, 1.0), ("MRGID:5671", "2020-03-01", 212.5, 1.0)]
  assert set(table.column("coll").to_pylist()) == {"mr_eez"} and "sd" in table.schema.names
  assert contract.validate_tree(out) == {}


def test_the_provenance_lists_the_exact_producer_files_read_and_states_the_dataset(tmp_path):
  folder = make_folder(tmp_path)
  out = tmp_path / "catalog"
  adapter.run(out, base=str(folder), cache=tmp_path / "cache")
  _, prov = contract.read_values(contract.values_path(out, NO3, "mr_eez"))
  index = json.loads((folder / "index.json").read_text())
  assert [(s["href"], s["checksum"], s["updated"], s["end_datetime"]) for s in prov["sources"]] == [
    (str(folder / e["path"]), e["sha256"], e["created"], "2020-03-01") for e in index["entries"]]
  assert prov["dataset"]["id"] == "GLOBAL_MULTIYEAR_BGC_001_029" and prov["dataset"]["doi"] == "https://doi.org/10.48670/moi-00019"
  assert prov["producer"] == {"name": cp.PRODUCER_NAME, "url": cp.REPO_URL, "version": "abc1234"}
  assert prov["code"]["adapter"] == adapter.ADAPTER and prov["license"] == "CC-BY-4.0"
  assert prov["source_version"] == "2 places computed on request, latest 2026-10-21"
  assert prov["method"] == cp.METHOD


ECO_DATASET = {"id": "GLOBAL_MULTIYEAR_BGC_001_029", "title": "a product", "providers": [{"name": "CMEMS"}], "license": "other"}


def eco_row(place, time, value, grain="month", unit="mmol m-3", coll="noaa_sanctuaries"):
  return {"place_id": place, "coll": coll, "indicator": NO3, "time_grain": grain, "time": time, "class": None,
          "value": value, "n": 1.0, "unit": unit}


def eco_file(out, rows=None, coll="noaa_sanctuaries", dataset=ECO_DATASET):
  """a values file as eco-indicators writes it for the sanctuaries, before the producer's adapter runs"""
  rows = rows if rows is not None else [eco_row("ONMS:B", dt.date(2020, 1, 1), 1.0, "year", coll=coll)]
  eco_prov = {"producer": {"name": "noaa-onms/eco-indicators", "url": "https://example.org/eco"}, "sources": [{"href": "https://example.org/x"}],
              "method": "the eco-indicators rows", "source_version": "eco at abc", "dataset": dataset,
              "code": {"name": "om-indicators", "version": "0", "adapter": "eco"}, "created": "2026-10-20T00:00:00Z", "license": "CC-BY-4.0"}
  return contract.write_values(rows, out, eco_prov)


def months(place, first, last, value=1.0, coll="noaa_sanctuaries"):
  """month rows of `place` from month `first` to `last` of 2020 (inclusive), the older producer's"""
  return [eco_row(place, dt.date(2020, m, 1), value, coll=coll) for m in range(first, last + 1)]


def ids_values(path):
  table, prov = contract.read_values(path)
  return sorted((r["place_id"], r["time_grain"], r["time"].isoformat(), r["value"]) for r in table.to_pylist()), prov


def frozen(monkeypatch):
  monkeypatch.setattr(contract, "utc_now", lambda: "2026-12-20T00:00:00Z")


# the producer's ONMS:A (k=0) has month rows 2020-01..03, values 11.5, 111.5, 211.5
def test_a_place_only_the_producer_has_is_added_beside_the_older_places(tmp_path):
  folder = make_folder(tmp_path, places=(("ONMS:A", "noaa_sanctuaries"), ("MRGID:5670", "mr_eez")))
  out = tmp_path / "catalog"
  eco_file(out)
  summary = adapter.run(out, base=str(folder), cache=tmp_path / "cache")
  path = contract.values_path(out, NO3, "noaa_sanctuaries")
  assert summary["skipped"] == [] and "kept" not in summary
  merged = [f for f in summary["files"] if f["coll"] == "noaa_sanctuaries"]
  assert merged == [{"indicator": NO3, "coll": "noaa_sanctuaries", "path": str(path), "rows": 4, "places": 2,
                     "from_producer": ["ONMS:A"], "from_older": ["ONMS:B"]}]
  rows, prov = ids_values(path)
  assert rows == [("ONMS:A", "month", "2020-01-01", 11.5), ("ONMS:A", "month", "2020-02-01", 111.5), ("ONMS:A", "month", "2020-03-01", 211.5),
                  ("ONMS:B", "year", "2020-01-01", 1.0)]
  assert contract.validate_tree(out) == {}


def test_a_place_in_both_takes_the_producers_rows_when_its_record_covers_the_older_one_at_each_grain(tmp_path):
  # older: month 2020-02..03 (inside the producer's 01..03) -> the producer's rows replace all of the place's older rows
  folder = make_folder(tmp_path, places=(("ONMS:A", "noaa_sanctuaries"),))
  out = tmp_path / "catalog"
  eco_file(out, months("ONMS:A", 2, 3, value=-5.0) + months("ONMS:B", 1, 2))
  summary = adapter.run(out, base=str(folder), cache=tmp_path / "cache")
  rows, _ = ids_values(contract.values_path(out, NO3, "noaa_sanctuaries"))
  assert rows == [("ONMS:A", "month", "2020-01-01", 11.5), ("ONMS:A", "month", "2020-02-01", 111.5), ("ONMS:A", "month", "2020-03-01", 211.5),
                  ("ONMS:B", "month", "2020-01-01", 1.0), ("ONMS:B", "month", "2020-02-01", 1.0)]
  assert "kept" not in summary and summary["files"][0]["from_producer"] == ["ONMS:A"]


@pytest.mark.parametrize("older,why", [
  ([eco_row("ONMS:A", dt.date(2019, 12, 1), -5.0)] + months("ONMS:A", 1, 3, -5.0),
   "the producer's month record starts 2020-01-01, after the older one's 2019-12-01"),
  (months("ONMS:A", 1, 3, -5.0) + [eco_row("ONMS:A", dt.date(2020, 4, 1), -5.0)],
   "the producer's month record ends 2020-03-01, before the older one's 2020-04-01"),
  (months("ONMS:A", 1, 3, -5.0) + [eco_row("ONMS:A", dt.date(2020, 1, 1), -5.0, "year")],
   "the producer has no year rows, the older record has them")],
  ids=["starts later", "ends earlier", "lacks a grain the older has"])
def test_a_place_in_both_keeps_the_older_rows_when_the_producer_does_not_cover_them_and_says_why(tmp_path, older, why):
  folder = make_folder(tmp_path, places=(("ONMS:A", "noaa_sanctuaries"), ("ONMS:C", "noaa_sanctuaries")))
  out = tmp_path / "catalog"
  eco_file(out, older)
  summary = adapter.run(out, base=str(folder), cache=tmp_path / "cache")
  rows, prov = ids_values(contract.values_path(out, NO3, "noaa_sanctuaries"))
  # ONMS:A stays the older's, whole: never a splice; ONMS:C (the producer only) is added
  assert {(r[0], r[3]) for r in rows if r[0] == "ONMS:A"} == {("ONMS:A", -5.0)}
  assert [r for r in rows if r[0] == "ONMS:C"] == [("ONMS:C", "month", "2020-01-01", 12.5), ("ONMS:C", "month", "2020-02-01", 112.5), ("ONMS:C", "month", "2020-03-01", 212.5)]
  assert summary["kept"] == [f"{NO3} ONMS:A: {why}"]
  assert summary["files"][0]["from_older"] == ["ONMS:A"] and summary["files"][0]["from_producer"] == ["ONMS:C"]


def test_when_the_producer_covers_no_place_it_does_not_have_the_older_file_stands_as_it_is(tmp_path):
  folder = make_folder(tmp_path, places=(("ONMS:A", "noaa_sanctuaries"),))
  out = tmp_path / "catalog"
  eco_path = eco_file(out, months("ONMS:A", 1, 4, -5.0))
  before = eco_path.read_bytes()
  summary = adapter.run(out, base=str(folder), cache=tmp_path / "cache")
  assert eco_path.read_bytes() == before and summary["files"] == [] and len(summary["kept"]) == 1


@pytest.mark.parametrize("kw,why", [
  ({"rows": [eco_row("ONMS:A", dt.date(2020, 1, 1), 1.0, unit="mg m-3")]},
   "not merged, the unit differs: ['mg m-3'] in the older file, ['mmol m-3'] from the producer"),
  ({"dataset": {**ECO_DATASET, "id": "OTHER_PRODUCT"}},
   "not merged, the dataset differs: OTHER_PRODUCT in the older file, GLOBAL_MULTIYEAR_BGC_001_029 from the producer")],
  ids=["unit", "dataset"])
def test_when_the_unit_or_the_value_differs_nothing_is_replaced_and_the_file_is_listed_under_skipped(tmp_path, kw, why):
  folder = make_folder(tmp_path, places=(("ONMS:A", "noaa_sanctuaries"), ("ONMS:C", "noaa_sanctuaries")))
  out = tmp_path / "catalog"
  eco_path = eco_file(out, **kw)
  before = eco_path.read_bytes()
  summary = adapter.run(out, base=str(folder), cache=tmp_path / "cache")
  assert summary["skipped"] == [f"{NO3} coll=noaa_sanctuaries: {why}"] and summary["files"] == []
  assert eco_path.read_bytes() == before


def test_the_merged_provenance_keeps_the_sources_of_both_producers_one_dataset_and_names_the_places_of_each(tmp_path, monkeypatch):
  frozen(monkeypatch)
  folder = make_folder(tmp_path, places=(("ONMS:A", "noaa_sanctuaries"), ("ONMS:C", "noaa_sanctuaries")))
  out = tmp_path / "catalog"
  eco_file(out, months("ONMS:A", 2, 3, -5.0) + months("ONMS:B", 1, 2) + months("ONMS:C", 1, 4, -7.0))
  adapter.run(out, base=str(folder), cache=tmp_path / "cache")
  _, prov = contract.read_values(contract.values_path(out, NO3, "noaa_sanctuaries"))
  index = json.loads((folder / "index.json").read_text())
  assert prov["sources"][0] == {"href": "https://example.org/x"}
  assert [(s["href"], s["checksum"]) for s in prov["sources"][1:]] == [(str(folder / e["path"]), e["sha256"]) for e in index["entries"]]
  assert all(adapter.SOURCE_MARK in s["title"] for s in prov["sources"][1:])
  assert prov["producer"] == {"name": "noaa-onms/eco-indicators", "url": "https://example.org/eco"}
  assert prov["dataset"] == ECO_DATASET and prov["code"]["adapter"] == adapter.ADAPTER and prov["created"] == "2026-12-20T00:00:00Z"
  assert prov["method"] == ("the eco-indicators rows Per place, the record that covers the other is used: "
                            f"from the place producer ({cp.PRODUCER_NAME}) ONMS:A; from noaa-onms/eco-indicators ONMS:B, ONMS:C.")
  assert prov["source_version"] == "eco at abc; and 2 places computed on request by the place producer, latest 2026-10-21"
  assert contract.validate_tree(out) == {}


def test_running_the_adapter_twice_gives_the_same_file(tmp_path, monkeypatch):
  frozen(monkeypatch)
  folder = make_folder(tmp_path, places=(("ONMS:A", "noaa_sanctuaries"), ("ONMS:C", "noaa_sanctuaries")))
  out = tmp_path / "catalog"
  path = eco_file(out, months("ONMS:A", 2, 3, -5.0) + months("ONMS:B", 1, 2) + months("ONMS:C", 1, 4, -7.0))
  first_summary = adapter.run(out, base=str(folder), cache=tmp_path / "cache")
  first = path.read_bytes()
  second_summary = adapter.run(out, base=str(folder), cache=tmp_path / "cache")
  assert path.read_bytes() == first
  assert {k: v for k, v in second_summary.items()} == {k: v for k, v in first_summary.items()}


def test_with_no_producer_folder_published_the_older_file_is_byte_for_byte_untouched(tmp_path):
  out = tmp_path / "catalog"
  path = eco_file(out, months("ONMS:A", 1, 3) + months("ONMS:B", 1, 3))
  before = path.read_bytes()
  assert adapter.run(out, base=str(tmp_path / "nothing"), cache=tmp_path / "cache") == {"files": [], "skipped": [], "places": 0}
  assert path.read_bytes() == before and [p.name for p in path.parent.parent.parent.rglob("*.parquet")] == ["data.parquet"]


def test_a_file_this_adapter_wrote_without_an_older_one_is_rewritten_from_the_folder_as_before(tmp_path, monkeypatch):
  frozen(monkeypatch)
  folder = make_folder(tmp_path)
  out = tmp_path / "catalog"
  adapter.run(out, base=str(folder), cache=tmp_path / "cache")
  path = contract.values_path(out, NO3, "mr_eez")
  first = path.read_bytes()
  summary = adapter.run(out, base=str(folder), cache=tmp_path / "cache")
  assert path.read_bytes() == first and summary["skipped"] == [] and summary["files"][0]["rows"] == 6 and "from_producer" not in summary["files"][0]


def test_the_sanctuaries_legacy_collection_places_meets_the_older_noaa_sanctuaries_file(tmp_path):
  # the producer's rows under `places` / NMS:A are read as ONMS:A in noaa_sanctuaries (once the index holds it), then merged
  folder = make_folder(tmp_path, places=(("NMS:A", "places"),))
  out = tmp_path / "catalog"
  path = eco_file(out, months("ONMS:A", 2, 3, -5.0) + months("ONMS:B", 1, 2))
  summary = adapter.run(out, base=str(folder), cache=tmp_path / "cache", index=gazetteer_index(tmp_path, AFTER))
  rows, prov = ids_values(path)
  assert [r[3] for r in rows if r[0] == "ONMS:A"] == [11.5, 111.5, 211.5] and not contract.values_path(out, NO3, "places").exists()
  assert summary["files"][0]["from_producer"] == ["ONMS:A"] and summary["carried"] == [f"{NO3} NMS:A"]
  assert ep.carried_note([("ONMS:A", "NMS:A", "places")]) in prov["method"]


def test_regression_the_outline_note_of_a_place_the_producer_now_supplies_leaves_the_method(tmp_path):
  # eco's method carries the Florida Keys old-outline sentence; once today's run supplies ONMS:FKNMS it is no longer true
  folder = make_folder(tmp_path, places=(("ONMS:FKNMS", "noaa_sanctuaries"),))
  out = tmp_path / "catalog"
  path = eco_file(out, months("ONMS:FKNMS", 2, 3, -5.0) + months("ONMS:B", 1, 2))
  prov0 = contract.read_values(path)[1]
  # as eco writes it: the sentence is appended to the method
  contract.write_values(contract.read_values(path)[0].to_pylist(), out,
                        {k: v for k, v in {**prov0, "method": with_outline_notes(prov0["method"], {"ONMS:FKNMS"})}.items() if k not in ("contract", "rows")})
  assert OUTLINE_NOTES["ONMS:FKNMS"] in contract.read_values(path)[1]["method"]
  adapter.run(out, base=str(folder), cache=tmp_path / "cache")
  assert OUTLINE_NOTES["ONMS:FKNMS"] not in contract.read_values(path)[1]["method"]
  # and when the producer does not cover it, the older rows stay on the old outline and the sentence stays
  folder2 = make_folder(tmp_path / "two", places=(("ONMS:FKNMS", "noaa_sanctuaries"), ("ONMS:C", "noaa_sanctuaries")))
  out2 = tmp_path / "catalog2"
  eco_file(out2, months("ONMS:FKNMS", 1, 4, -5.0))
  p2 = contract.values_path(out2, NO3, "noaa_sanctuaries")
  prov2 = contract.read_values(p2)[1]
  contract.write_values(contract.read_values(p2)[0].to_pylist(), out2,
                        {k: v for k, v in {**prov2, "method": with_outline_notes(prov2["method"], {"ONMS:FKNMS"})}.items() if k not in ("contract", "rows")})
  adapter.run(out2, base=str(folder2), cache=tmp_path / "cache2")
  assert contract.read_values(p2)[1]["method"].endswith(OUTLINE_NOTES["ONMS:FKNMS"])


def gazetteer_index(tmp_path, rows):
  """a gazetteer index of (place_id, collection) rows"""
  path = tmp_path / "places_index.parquet"
  pq.write_table(pa.table({"place_id": [r[0] for r in rows], "collection": [r[1] for r in rows]}), path)
  return path


BEFORE = [("NMS:A", "places"), ("NMS:FKNMS", "places")]
AFTER = [("ONMS:A", "noaa_sanctuaries"), ("ONMS:FKNMS", "noaa_sanctuaries")]


def test_regression_the_producers_legacy_places_rows_do_not_put_the_sanctuaries_in_the_catalog_twice(tmp_path):
  # the one sanctuary collection (2026-12-19): eco-indicators writes coll=noaa_sanctuaries now. before the cut the gazetteer
  # holds NMS:A under `places`, another id space than eco's ONMS:*: that file is left alone (listed under skipped) and no
  # coll=places file appears beside it
  folder = make_folder(tmp_path, places=(("NMS:A", "places"), ("MRGID:5670", "mr_eez")))
  out = tmp_path / "catalog"
  eco_path = eco_file(out)
  before = eco_path.read_bytes()
  summary = adapter.run(out, base=str(folder), cache=tmp_path / "cache", index=gazetteer_index(tmp_path, BEFORE))
  assert summary["skipped"] == [f"{NO3} coll=places: not merged, the older file is of collection noaa_sanctuaries and the producer's places are of places (another id space)"]
  assert [f["coll"] for f in summary["files"]] == ["mr_eez"] and eco_path.read_bytes() == before
  assert not contract.values_path(out, NO3, "places").exists()


def test_regression_a_legacy_place_of_an_indicator_no_other_adapter_wrote_is_read_as_the_canonical_place(tmp_path):
  # an indicator eco-indicators does not write has no owner file to stop it: the producer's `places` rows went to
  # coll=places, a second id for the sanctuary. once the index holds the canonical place they are read as it, and say so
  folder = make_folder(tmp_path, places=(("NMS:A", "places"), ("NMS:FKNMS", "places"), ("MRGID:5670", "mr_eez")))
  out = tmp_path / "catalog"
  summary = adapter.run(out, base=str(folder), cache=tmp_path / "cache", index=gazetteer_index(tmp_path, AFTER))
  assert summary["carried"] == [f"{NO3} NMS:A", f"{NO3} NMS:FKNMS"] and "superseded" not in summary and "retired" not in summary
  assert sorted((f["coll"], f["places"]) for f in summary["files"]) == [("mr_eez", 1), ("noaa_sanctuaries", 2)]
  assert not contract.values_path(out, NO3, "places").exists() and contract.validate_tree(out) == {}
  table, prov = contract.read_values(contract.values_path(out, NO3, "noaa_sanctuaries"))
  assert {(r["place_id"], r["coll"]) for r in table.to_pylist()} == {("ONMS:A", "noaa_sanctuaries"), ("ONMS:FKNMS", "noaa_sanctuaries")}
  # the producer's own files are the sources; the method says what they are, and for Florida Keys on which outline
  index = json.loads((folder / "index.json").read_text())
  assert [s["href"] for s in prov["sources"]] == [str(folder / e["path"]) for e in index["entries"] if e["coll"] == "places"]
  note = ep.carried_note([("ONMS:A", "NMS:A", "places"), ("ONMS:FKNMS", "NMS:FKNMS", "places")])
  assert prov["method"] == f"{cp.METHOD} {note} {OUTLINE_NOTES['ONMS:FKNMS']}"
  _, eez = contract.read_values(contract.values_path(out, NO3, "mr_eez"))
  assert eez["method"] == cp.METHOD


def test_a_legacy_place_is_read_under_places_before_the_cut_and_superseded_by_the_canonical_one(tmp_path):
  folder = make_folder(tmp_path, places=(("NMS:A", "places"),))
  out = tmp_path / "before"
  summary = adapter.run(out, base=str(folder), cache=tmp_path / "cache", index=gazetteer_index(tmp_path, BEFORE))
  assert [(f["coll"], f["places"]) for f in summary["files"]] == [("places", 1)] and "carried" not in summary
  assert contract.read_values(contract.values_path(out, NO3, "places"))[1]["method"] == cp.METHOD
  # the producer computed the canonical place too: that one is read, the legacy one is named and skipped
  folder = make_folder(tmp_path / "both", places=(("NMS:A", "places"), ("ONMS:A", "noaa_sanctuaries")))
  out = tmp_path / "after"
  summary = adapter.run(out, base=str(folder), cache=tmp_path / "cache2", index=gazetteer_index(tmp_path, AFTER))
  assert summary["superseded"] == [f"{NO3} NMS:A"] and [(f["coll"], f["places"]) for f in summary["files"]] == [("noaa_sanctuaries", 1)]
  table, prov = contract.read_values(contract.values_path(out, NO3, "noaa_sanctuaries"))
  assert {r["place_id"] for r in table.to_pylist()} == {"ONMS:A"} and prov["method"] == cp.METHOD


def test_the_gazetteer_index_is_not_read_for_a_folder_without_a_superseded_name():
  def never():
    raise AssertionError("the index was read")
  eez, new = (NO3, "", "mr_eez", "MRGID:5670"), (NO3, "", "noaa_sanctuaries", "ONMS:A")
  assert adapter.entry_names([eez, new], never) == ({eez: eez[2:], new: new[2:]}, set(), set(), set())


def test_owner_path_is_the_file_of_the_collection_or_of_its_canonical_slug(tmp_path):
  out = tmp_path / "catalog"
  assert adapter.owner_path(out, NO3, "places") is None and adapter.owner_path(out, NO3, "mr_eez") is None
  eco_path = eco_file(out)
  assert adapter.owner_path(out, NO3, "noaa_sanctuaries") == eco_path and adapter.owner_path(out, NO3, "places") == eco_path
  assert adapter.owner_path(out, NO3, "mr_eez") is None


def test_a_data_file_that_differs_from_the_index_is_a_half_published_folder(tmp_path):
  folder = make_folder(tmp_path)
  e = json.loads((folder / "index.json").read_text())["entries"][0]
  (folder / e["path"]).write_bytes((folder / e["path"]).read_bytes() + b"x")
  with pytest.raises(ValueError, match="half published"):
    adapter.run(tmp_path / "catalog", base=str(folder), cache=tmp_path / "cache")
  assert not contract.values_path(tmp_path / "catalog", NO3, "mr_eez").exists()


def test_a_path_that_leaves_the_producer_folder_is_refused(tmp_path):
  folder = make_folder(tmp_path)
  idx = json.loads((folder / "index.json").read_text())
  idx["entries"][0]["path"] = "../../etc/passwd"
  (folder / "index.json").write_text(json.dumps(idx))
  with pytest.raises(ValueError, match="unexpected producer path"):
    adapter.run(tmp_path / "catalog", base=str(folder), cache=tmp_path / "cache")


def test_a_producer_folder_that_does_not_exist_yet_is_an_empty_run(tmp_path):
  assert adapter.run(tmp_path / "catalog", base=str(tmp_path / "nothing"), cache=tmp_path / "cache") == {"files": [], "skipped": [], "places": 0}
  assert not (tmp_path / "catalog").exists()
