"""cmems-places adapter: the Copernicus Marine place producer's published output -> values files per indicator x collection.

reads what om_indicators/producers/cmems_place.py published (a maintainer accepted a request with the `run` label) under
indicators/producers/cmems/ of the public bucket (https://storage.oceanmetrics.io/indicators/producers/cmems/):

  index.json                                 every place x indicator published, with the sha256 of its data file
  <dataset>/<var>/<place>/data.parquet       the contract rows of one place (month and year), sd included
  <dataset>/<var>/<place>/provenance.json    how they were made

and writes one values file per (indicator, home collection) at values/indicator=<id>/coll=<coll>/data.parquet, the
places of that pair together, e.g. `cmems:cmems_mod_glo_bgc_my_0.25deg_P1M-m:no3:mean` / `mr_eez`. rules:

  integrity   a data file whose sha256 differs from the index's is an error (a half-published folder), not a skip.
  one owner   a (indicator, coll) whose values file already exists in the catalog under construction belongs to the
              adapter that wrote it (eco-indicators owns `noaa_sanctuaries`, the sanctuaries): it is listed under
              `skipped` and left alone, so the producer can never overwrite another producer's values. the collection is
              compared in its canonical form (`owner_path()`): the producer's rows of the sanctuaries' legacy collection
              `places` are skipped too once eco-indicators wrote `noaa_sanctuaries`.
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

import hashlib
import re
from collections import defaultdict
from pathlib import Path

from typing import Callable

from om_extract.places import canonical_coll

from om_indicators import __version__, contract
from om_indicators.adapters import erddap_places as ep
from om_indicators.outlines import with_outline_notes
from om_indicators.producers import cmems_place as cp

ADAPTER = "om_indicators.adapters.cmems_places"
GAZETTEER_INDEX = ep._child(ep._join(ep.DEFAULT_BASE, "../"), "index/places_index.parquet")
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
    if owner_path(out, ind, coll) is not None:
      summary["skipped"].append(f"{ind} coll={coll}: the values file exists already, written by another adapter")
      continue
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
      if unit(e) in carried:
        # the file is the producer's own; its rows are written under the names the gazetteer gives the place now
        place = names[unit(e)][1]
        got = [{**r, "place_id": place, "coll": coll} for r in got]
        was.append((place, e["place_id"], e["coll"]))
      rows += got
      sources.append({"href": loc, "title": f"{e['place_id']} {ind} (om_indicators.producers.cmems_place output)",
                      "updated": e["created"], "end_datetime": e["time_range"][1], "checksum": checksum})
      if latest is None or e["created"] >= latest[0]:
        latest = (e["created"], prov)
    prov = latest[1]
    method = with_outline_notes(f"{prov['method'].rstrip()} {ep.carried_note(was)}", {now for now, _, _ in was}) if was else prov["method"]
    provenance = {
      "producer": {"name": cp.PRODUCER_NAME, "url": cp.REPO_URL, "version": prov["producer"].get("version")},
      "sources": sources, "source_version": f"{len(entries)} places computed on request, latest {latest[0][:10]}",
      "method": method, "dataset": prov["dataset"],
      "code": {"name": "om-indicators", "version": __version__, "commit": ep._commit(), "adapter": ADAPTER},
      "license": cp.LICENSE, "created": contract.utc_now()}
    path = contract.write_values(rows, out, provenance)
    summary["files"].append({"indicator": ind, "coll": coll, "path": str(path), "rows": len(rows),
                             "places": len({r["place_id"] for r in rows})})
    summary["places"] += len(entries)
  return summary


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
