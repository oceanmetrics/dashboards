"""cmems-places adapter: the Copernicus Marine place producer's published output -> values files per indicator x collection.

reads what om_indicators/producers/cmems_place.py published (a maintainer accepted a request with the `run` label) under
indicators/producers/cmems/ of the public bucket (https://storage.oceanmetrics.io/indicators/producers/cmems/):

  index.json                                 every place x indicator published, with the sha256 of its data file
  <dataset>/<var>/<place>/data.parquet       the contract rows of one place (month and year), sd included
  <dataset>/<var>/<place>/provenance.json    how they were made

and writes one values file per (indicator, home collection) at values/indicator=<id>/coll=<coll>/data.parquet, the
places of that pair together, e.g. `cmems:cmems_mod_glo_bgc_my_0.25deg_P1M-m:no3:mean` / `mr_eez`. rules:

  integrity   a data file whose sha256 differs from the index's is an error (a half-published folder), not a skip.
  one file    two producers can hold the same (indicator, coll): eco-indicators' older series of the sanctuaries
              (`noaa_sanctuaries`) and this producer's runs. the values file stays one, and the choice is made place by
              place (`merge_places()`), never for the whole file. the collection is compared in its canonical form
              (`owner_path()`): the producer's rows of the legacy `places` meet eco-indicators' `noaa_sanctuaries`.
                - a place in both: the producer's rows replace the older rows of that place only when its record covers the
                  older one at every time grain the older one has (it starts no later and ends no earlier); else the
                  older rows stay and the summary's `kept` lists the place with the reason. one place and grain is never
                  made of two producers' rows, and a series is never spliced from both.
                - a place only one side has is kept from that side.
                - if the two disagree on the unit or on what the value is (the Copernicus Marine product, `dataset.id`;
                  the metric id fixes the variable and the statistic, both producers take the surface layer), nothing is
                  replaced: the (metric, collection) is listed under `skipped` with the reason, the older file untouched.
                - an older file of another collection (the legacy `places` ids against `noaa_sanctuaries`) is another id
                  space and is left alone, listed under `skipped`.
              the written file keeps the older producer (`provenance.producer` is one producer), the one dataset both
              state (same product id), lists the exact items read from BOTH producers in `sources` (the producer's titled
              "(om_indicators.producers.cmems_place output)") and says in `method` which places each supplied. a file
              this adapter wrote without an older one is rewritten from the folder as before; run twice, a merge gives
              the same file (the decision reads the same rows; only `created` moves).
  names       a place computed under a superseded name (`places`, `NMS:<CODE>`) is read by the erddap-places adapter's
              rule (`entry_names()`, its `unit_names()`): as the canonical place (`ONMS:<CODE>` in `noaa_sanctuaries`,
              with the same sentences in `method`) once the gazetteer index holds it, skipped when the producer
              computed the canonical one too, under its own names before that. so an indicator eco-indicators does not
              write cannot put a sanctuary in the catalog under a second id either. the index is read only when the
              folder holds such a place.
  sources     om:provenance.sources lists the exact producer files read (href, sha256), provenance.dataset the Copernicus
              Marine product as the producer states it.
  no index    a producer folder that does not exist yet is an empty run, not an error (the host answers 404, a bucket host 403).
"""
from __future__ import annotations

import datetime as dt
import hashlib
import re
from collections import defaultdict
from pathlib import Path

from typing import Callable

from om_extract.places import canonical_coll

from om_indicators import __version__, contract
from om_indicators.adapters import erddap_places as ep
from om_indicators.outlines import OUTLINE_NOTES, with_outline_notes
from om_indicators.producers import cmems_place as cp

ADAPTER = "om_indicators.adapters.cmems_places"
GAZETTEER_INDEX = ep._child(ep._join(ep.DEFAULT_BASE, "../"), "index/places_index.parquet")
SOURCE_MARK = "om_indicators.producers.cmems_place output"
MERGE_MARK = " Per place, the record that covers the other is used:"
SV_MARK = "; and "
PATH_RE = re.compile(r"^[A-Za-z0-9_.\-]+/[A-Za-z0-9_.\-]+/[A-Za-z0-9_.\-]+/data\.parquet$")


def run(out: Path, base: str = cp.PUBLIC_BASE, cache: Path = Path("cache/cmems-places"), index: Path | str | None = None) -> dict:
  """write the values files under `out` from the producer folder at `base` (a URL or a directory); returns a summary.
  `index` is the gazetteer index (default the published one), read only for a place under a superseded name."""
  summary: dict = {"files": [], "skipped": [], "places": 0}
  folder = cp.read_index(base)
  if not folder or not folder.get("entries"):
    return summary
  f = ep.Fetcher(Path(cache))
  for e in folder["entries"]:
    if not PATH_RE.match(e.get("path", "")):
      raise ValueError(f"unexpected producer path {e.get('path')!r} in {base}index.json")
  unit = lambda e: (e["indicator"], "", e["coll"], e["place_id"])                                # noqa: E731
  names, carried, superseded, retired = entry_names(
    [unit(e) for e in folder["entries"]], lambda: Path(index) if index else f.cached(GAZETTEER_INDEX, "places_index", None))
  for key, units in (("carried", carried), ("superseded", superseded), ("retired", retired)):
    if units:
      summary[key] = sorted(f"{ind} {pid}" for ind, _, _, pid in units)
  groups: dict[tuple[str, str], list[dict]] = defaultdict(list)
  for e in folder["entries"]:
    if unit(e) in names:
      groups[(e["indicator"], names[unit(e)][0])].append(e)
  for (ind, coll), entries in sorted(groups.items()):
    older_path = owner_path(out, ind, coll)
    older = read_older(older_path) if older_path else None
    by_place: dict[str, list[dict]] = defaultdict(list)
    rows, sources, latest, was = [], [], None, []
    for e in sorted(entries, key=lambda e: e["place_id"]):
      loc = ep._child(base, e["path"])
      data = f.read_bytes(loc)
      checksum = "sha256:" + _sha256(data)
      if checksum != e["sha256"]:
        raise ValueError(f"{loc} has {checksum}, the index says {e['sha256']}: the producer folder is half published")
      local = Path(cache) / f"{checksum[7:23]}.parquet"
      local.parent.mkdir(parents=True, exist_ok=True)
      local.write_bytes(data)
      table, prov = contract.read_values(local)
      got = table.to_pylist()
      place = e["place_id"]
      if unit(e) in carried:
        # the file is the producer's own; its rows are written under the names the gazetteer gives the place now
        place = names[unit(e)][1]
        got = [{**r, "place_id": place, "coll": coll} for r in got]
        was.append((place, e["place_id"], e["coll"]))
      rows += got
      by_place[place] += got
      sources.append({"href": loc, "title": f"{e['place_id']} {ind} ({SOURCE_MARK})",
                      "updated": e["created"], "end_datetime": e["time_range"][1], "checksum": checksum})
      if latest is None or e["created"] >= latest[0]:
        latest = (e["created"], prov)
    prov = latest[1]
    merged = None
    if older is not None:
      reason = refuse(older, ind, coll, rows, prov)
      if reason:
        summary["skipped"].append(f"{ind} coll={coll}: {reason}")
        continue
      merged = merge_places(older["rows"], by_place)
      kept = [f"{ind} {p}: {why}" for p, why in sorted(merged["kept"].items())]
      if kept:
        summary.setdefault("kept", []).extend(kept)
      taken = merged["taken"]
      if not taken:
        # nothing of the producer's is used: the older file stands as it is
        summary["places"] += len(entries)
        continue
      rows = merged["rows"]
      method = merge_method(older, merged, was)
      provenance = {
        "producer": older["prov"]["producer"], "sources": older["sources"] + sources,
        "source_version": f"{older['source_version']}{SV_MARK}{len(entries)} places computed on request by the place producer, latest {latest[0][:10]}"
                          if older["source_version"] else f"{len(entries)} places computed on request by the place producer, latest {latest[0][:10]}",
        "method": method, "dataset": older["prov"]["dataset"],
        "code": {"name": "om-indicators", "version": __version__, "commit": ep._commit(), "adapter": ADAPTER},
        "license": older["prov"]["license"], "created": contract.utc_now()}
    else:
      method = with_outline_notes(f"{prov['method'].rstrip()} {ep.carried_note(was)}", {now for now, _, _ in was}) if was else prov["method"]
      provenance = {
        "producer": {"name": cp.PRODUCER_NAME, "url": cp.REPO_URL, "version": prov["producer"].get("version")},
        "sources": sources, "source_version": f"{len(entries)} places computed on request, latest {latest[0][:10]}",
        "method": method, "dataset": prov["dataset"],
        "code": {"name": "om-indicators", "version": __version__, "commit": ep._commit(), "adapter": ADAPTER},
        "license": cp.LICENSE, "created": contract.utc_now()}
    path = contract.write_values(rows, out, provenance)
    entry = {"indicator": ind, "coll": coll, "path": str(path), "rows": len(rows), "places": len({r["place_id"] for r in rows})}
    if merged is not None:
      entry["from_producer"], entry["from_older"] = sorted(taken), sorted(merged["from_older"])
    summary["files"].append(entry)
    summary["places"] += len(entries)
  return summary


def read_older(path: Path) -> dict | None:
  """the values file already in the catalog under construction, split into what an earlier run of this adapter wrote and
  what another producer did: None when this adapter wrote it without a merge (it is rewritten from the folder); else
  {rows, prov, coll, sources (the older producer's own), source_version and method (as the older producer stated them,
  without what a merge appended)}. a merged file read again gives the same older record, so a second run decides the same."""
  table, prov = contract.read_values(path)
  if prov and prov.get("code", {}).get("adapter") == ADAPTER and MERGE_MARK not in prov["method"]:
    return None
  prov = prov or {}
  method = (prov.get("method") or "").split(MERGE_MARK)[0]
  for note in OUTLINE_NOTES.values():
    method = method.replace(" " + note, "")
  rows = table.to_pylist()
  return {"rows": rows, "prov": prov, "coll": rows[0]["coll"] if rows else None, "method": method.rstrip(),
          "sources": [s for s in prov.get("sources", []) if SOURCE_MARK not in (s.get("title") or "")],
          "source_version": (prov.get("source_version") or "").split(SV_MARK)[0]}


def refuse(older: dict, ind: str, coll: str, rows: list[dict], prov: dict) -> str | None:
  """why the producer's rows cannot be merged into the older file at all (nothing is replaced), or None. the two must hold
  the same collection (one id space), the same unit and the same Copernicus Marine product; the metric id fixes the variable
  and the statistic, and both producers take the surface layer, which neither file records."""
  p = older["prov"]
  if not p.get("dataset"):
    return "not merged, the older file states no dataset"
  if older["coll"] != coll:
    return f"not merged, the older file is of collection {older['coll']} and the producer's places are of {coll} (another id space)"
  units = ({r["unit"] for r in older["rows"]}, {r["unit"] for r in rows})
  if units[0] != units[1]:
    return f"not merged, the unit differs: {sorted(units[0])} in the older file, {sorted(units[1])} from the producer"
  if p["dataset"]["id"] != prov["dataset"]["id"]:
    return f"not merged, the dataset differs: {p['dataset']['id']} in the older file, {prov['dataset']['id']} from the producer"
  return None


def spans(rows: list[dict]) -> dict[str, tuple[dt.date, dt.date]]:
  """grain -> (first, last) time of the rows"""
  out: dict[str, tuple[dt.date, dt.date]] = {}
  for r in rows:
    lo, hi = out.get(r["time_grain"], (r["time"], r["time"]))
    out[r["time_grain"]] = (min(lo, r["time"]), max(hi, r["time"]))
  return out


def not_covered(older: list[dict], new: list[dict]) -> str | None:
  """None when `new` covers `older` at every time grain `older` has (starts no later, ends no earlier); else the first
  reason it does not."""
  have = spans(new)
  for grain, (lo, hi) in sorted(spans(older).items()):
    if grain not in have:
      return f"the producer has no {grain} rows, the older record has them"
    if have[grain][0] > lo:
      return f"the producer's {grain} record starts {have[grain][0]}, after the older one's {lo}"
    if have[grain][1] < hi:
      return f"the producer's {grain} record ends {have[grain][1]}, before the older one's {hi}"
  return None


def merge_places(old_rows: list[dict], by_place: dict[str, list[dict]]) -> dict:
  """place by place: {rows, taken (places whose rows are the producer's, the ones only it has included), from_older,
  kept (place -> why the older rows stayed)}. a place's rows come whole from one side."""
  old: dict[str, list[dict]] = defaultdict(list)
  for r in old_rows:
    old[r["place_id"]].append(r)
  rows, taken, kept, from_older = [], set(), {}, set()
  for place in sorted(set(old) | set(by_place)):
    if place not in by_place:
      rows += old[place]; from_older.add(place)
    elif place not in old:
      rows += by_place[place]; taken.add(place)
    elif (why := not_covered(old[place], by_place[place])) is None:
      rows += by_place[place]; taken.add(place)
    else:
      rows += old[place]; from_older.add(place); kept[place] = why
  return {"rows": rows, "taken": taken, "from_older": from_older, "kept": kept}


def merge_method(older: dict, merged: dict, was: list[tuple[str, str, str]]) -> str:
  """the older producer's method, one sentence naming the places each producer supplied, then the notes the producer's
  carried places and the older places still on an old outline need."""
  taken = sorted(merged["taken"])
  parts = [f"from the place producer ({cp.PRODUCER_NAME}) {', '.join(taken)}"]
  if merged["from_older"]:
    parts.append(f"from {older['prov']['producer']['name']} {', '.join(sorted(merged['from_older']))}")
  text = f"{older['method']}{MERGE_MARK} {'; '.join(parts)}."
  carried = [w for w in was if w[0] in merged["taken"]]
  if carried:
    text += " " + ep.carried_note(carried)
  return with_outline_notes(text, merged["from_older"] | {now for now, _, _ in carried})


def owner_path(out: Path, ind: str, coll: str) -> Path | None:
  """the values file another adapter already wrote for the indicator and this collection, under the collection's own
  slug or its canonical one (`places` is `noaa_sanctuaries`); None when there is none."""
  for c in dict.fromkeys((coll, canonical_coll(coll))):
    path = contract.values_path(out, ind, c)
    if path.exists():
      return path
  return None


def entry_names(units: list[ep.Unit], gazetteer_index: Callable[[], Path]) -> tuple[dict[ep.Unit, tuple[str, str]], set[ep.Unit], set[ep.Unit], set[ep.Unit]]:
  """the erddap-places adapter's `unit_names()` for the producer's entries (indicator, "", collection, place_id): an
  entry under the gazetteer's own names is read as it is, never checked against the index; one under a superseded
  name is carried, superseded, read under its own names or retired by the index, which `gazetteer_index()` gives and
  which is asked for only then."""
  own = {(coll, pid) for _, _, coll, pid in units}
  legacy = {pair for pair in own if ep.canonical_names(*pair) != pair}
  listed = own - legacy
  if legacy:
    listed |= ep.listed_places(gazetteer_index(), legacy | {ep.canonical_names(*pair) for pair in legacy})
  return ep.unit_names(units, listed)


def _sha256(data: bytes) -> str:
  return hashlib.sha256(data).hexdigest()
