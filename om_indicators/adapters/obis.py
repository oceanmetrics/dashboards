"""OBIS adapter: the obis-h3 release's exact place indicators -> year, decade and all-years contract rows.

obisindicators (0.9.0) publishes, into each obis-h3 release, indicators of every place computed from the OBIS
occurrences inside its true polygon (exact point-in-polygon, no H3):

  <root>/latest.json                                   {release, base, obis_snapshot, worms_version, built_at}
  <base>release.json                                   layers.place_exact.collections.<coll> {places, records_in, records_out, records_total, overlaps}
  <base>place_exact/coll=<coll>/years.parquet          place_id, eov, year, n, sp, shannon, simpson, es, hill_1, hill_2, bp, density
  <base>place_exact/coll=<coll>/indicators.parquet     the same with `decade` (NULL = all years)

each (metric, eov) is one indicator, `obis:<metric>` for eov `all` and `obis:<metric>:<eov-slug>` for the seven EOVs
(IOOS Marine Life Data Network seeds), one values file per (indicator, coll):

  metric   column   unit            metric   column    unit
  records  n        records         hill1    hill_1    1
  species  sp       species         hill2    hill_2    1
  shannon  shannon  1               bp       bp        1
  simpson  simpson  1               density  density   records km-2
  es50     es       species

rules (each one a named function below, each tested):

  rows      `place_rows()`: `year` rows (the snapshot's own year is incomplete and is dropped), `decade` rows and one `all`
            row (time null) per place and indicator; n = the records for every metric, so a metric's sample size is
            always the same column; nulls stay null (es where n < 50).
  overlap   a record counts in every place whose polygon contains it, so totals across places exceed the distinct records
            and are never summed. `overlap_note()` states it with the numbers of release.json (the surplus in a sum of place totals =
            records_in + records_out - records_total).
  pin       the release is `latest.json` unless `--release` names one; its files are immutable, cached under
            cache/obis/<release>/, and listed with their sha256 in om:provenance.sources.
  names     a release is cut once and the gazetteer moves on. `release_targets()`: a release collection is written under
            its canonical collection and its places under their canonical ids (om_extract.places: the release's `places`,
            ids `NMS:<CODE>`, is `noaa_sanctuaries`, `ONMS:<CODE>`, since 2026-12-19), and two release collections of one
            canonical collection go into one values file, whose provenance lists every file read. `merge_places()`: a
            place the gazetteer index does not list under its canonical names is retired (skipped, named), and where the
            same canonical place comes from both release collections the canonical collection's rows win and the legacy
            ones are superseded (skipped, named). `renamed_note()` says so in the method of such a file.
  outlines  the release's polygons are those of its day. where the gazetteer's outline has since changed (Florida Keys,
            the 2025 expansion) the values are still those of the older outline: om_indicators/outlines.py holds the
            sentence, appended to the provenance `method` of a values file that holds the place.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json
from collections import defaultdict
from pathlib import Path
from typing import Callable

import pyarrow.parquet as pq
from om_extract.places import canonical_coll, canonical_place_id
from om_extract.storage import storage_host_from_env, storage_url

from om_indicators import __version__, contract
from om_indicators.adapters import erddap_places as ep
from om_indicators.outlines import with_outline_notes

# the obis-h3 releases on the storage host (OM_STORAGE overrides the host): a release folder is immutable, read over https
ROOT = storage_url("obis-h3/", host=storage_host_from_env())
PRODUCER = {"name": "obisindicators", "url": "https://github.com/marinebon/obisindicators"}
LICENSE = "CC-BY-4.0"
ADAPTER = "om_indicators.adapters.obis"
GAZETTEER_INDEX = ep._child(ep._join(ep.DEFAULT_BASE, "../"), "index/places_index.parquet")
CITATION = ("OBIS (2026) Ocean Biodiversity Information System. Intergovernmental Oceanographic Commission of UNESCO. "
            "https://obis.org")

# metric -> (column in the release parquet, unit)
METRICS = {
  "records": ("n", "records"), "species": ("sp", "species"), "shannon": ("shannon", "1"), "simpson": ("simpson", "1"),
  "es50": ("es", "species"), "hill1": ("hill_1", "1"), "hill2": ("hill_2", "1"), "bp": ("bp", "1"),
  "density": ("density", "records km-2"),
}
# the release's eov value -> the slug in the indicator id (None: all taxa)
EOVS = {
  "all": None, "fish": "fish", "hardCorals": "hard-corals", "mangroves": "mangroves", "marineMammals": "marine-mammals",
  "seaTurtles": "sea-turtles", "seabirds": "seabirds", "seagrasses": "seagrasses",
}


def indicator_id(metric: str, eov: str) -> str:
  """obis:<metric> for all taxa, obis:<metric>:<eov-slug> for an EOV (eov as the release writes it, e.g. hardCorals)."""
  if metric not in METRICS:
    raise ValueError(f"unknown metric {metric!r}")
  if eov not in EOVS:
    raise ValueError(f"unknown eov {eov!r} (expected one of {sorted(EOVS)})")
  return f"obis:{metric}" + (f":{EOVS[eov]}" if EOVS[eov] else "")


def all_indicator_ids() -> list[str]:
  return [indicator_id(m, e) for e in EOVS for m in METRICS]


# rows (pure) ----
def place_rows(years: list[dict], indicators: list[dict], coll: str, snapshot_year: int) -> dict[str, list[dict]]:
  """contract rows by indicator id from the rows of years.parquet and indicators.parquet. the snapshot's own year is
  incomplete and dropped; decade rows (decade not null) and the all-years row (decade null) come from `indicators`."""
  out: dict[str, list[dict]] = defaultdict(list)

  def add(r: dict, grain: str, time: dt.date | None) -> None:
    for metric, (col, unit) in METRICS.items():
      out[indicator_id(metric, r["eov"])].append({
        "place_id": r["place_id"], "coll": coll, "indicator": indicator_id(metric, r["eov"]), "time_grain": grain,
        "time": time, "class": None, "value": ep._finite(r[col]), "n": ep._finite(r["n"]), "sd": None,   # records, not cells: no cell SD
        "unit": unit})

  for r in years:
    if r["year"] < snapshot_year:
      add(r, "year", dt.date(r["year"], 1, 1))
  for r in indicators:
    if r["decade"] is None:
      add(r, "all", None)
    else:
      add(r, "decade", dt.date(r["decade"], 1, 1))
  return dict(out)


def overlap_where(coll: str, info: dict) -> str:
  """the overlaps of one release collection, with the numbers of its release.json entry."""
  # records_in counts a record once per place it falls in: the surplus over the distinct records is what the
  # overlaps add to a sum of place totals (a record in three places adds two)
  surplus = info["records_in"] + info["records_out"] - info["records_total"]
  return (f"{info['overlaps']:,} locations fall in more than one place, adding {surplus:,} to a sum of the place totals in {coll}" if info["overlaps"]
          else f"no overlaps in {coll}")


def overlap_note(coll: str, info: dict, *more: tuple[str, dict]) -> str:
  """the double-counting rule with the numbers of release.json's place_exact entry for `coll` (and for each further
  release collection of `more` that the same values file holds rows of)."""
  where = "; ".join(overlap_where(c, i) for c, i in ((coll, info), *more))
  return ("a record counts in every place whose polygon contains it (Marine Regions joint regimes overlap their parties' "
          f"200 NM zones; {where}); totals across places therefore exceed the distinct records and are never summed")


def renamed_note(colls: list[str], target: str, some: bool = False) -> str:
  """what a values file of `target` says when rows of it (`some`: not all of them) come from release collections of
  another name."""
  names = " and ".join(colls)
  return (f"The release holds {'some of ' if some else ''}these places as its collection {names}, under that collection's "
          f"place ids; they are written here under the collection that replaced it in the gazetteer, {target}, and its "
          "place ids (the same places)")


def method(coll: str, info: dict, snapshot: str, *more: tuple[str, dict], target: str | None = None) -> str:
  """the method of a values file whose rows come from the release collection `coll` (and those of `more`), written
  under `target` (default: `coll` itself)."""
  year = snapshot[:4]
  held = [c for c, _ in ((coll, info), *more)]
  renamed = [c for c in held if c != (target or coll)]
  return (f"exact point-in-polygon on the OBIS snapshot of {snapshot}: each place's indicators are computed from the "
          "occurrence records inside its true polygon (no H3 binning), per year, per decade and over all years; EOV "
          "membership follows the IOOS Marine Life Data Network taxonomy seeds. "
          f"{overlap_note(coll, info, *more)}. The snapshot year {year} is incomplete and is not published as a year; the "
          "decade containing it runs to the snapshot date"
          + (f". {renamed_note(renamed, target, some=len(renamed) < len(held))}" if renamed else ""))


# names (pure) ----
def release_targets(colls: list[str]) -> dict[str, list[str]]:
  """the release's place collections by the collection they are written under (its canonical slug), the canonical
  collection of the release first, then the superseded ones: {"noaa_sanctuaries": ["noaa_sanctuaries", "places"]}."""
  out: dict[str, list[str]] = defaultdict(list)
  for c in colls:
    out[canonical_coll(c)].append(c)
  return {t: sorted(cs, key=lambda c: (c != t, c)) for t, cs in sorted(out.items())}


def merge_places(sources: list[tuple[str, set[str]]], listed: Callable[[set[str]], set[str]]) -> tuple[dict[str, dict[str, str]], list[str], list[str]]:
  """which places of each release collection of one target are written. `sources` are (release collection, its place
  ids) in the order of `release_targets()`; `listed(canonical ids)` gives those the gazetteer index lists in the target.
  returns ({release collection: {its place id: the canonical id it is written under}}, retired, superseded), the last
  two as `<release collection>/<its place id>`: a place the index does not list is retired, and a place an earlier
  (canonical) release collection already gave is superseded."""
  keep: dict[str, dict[str, str]] = {}
  retired: list[str] = []
  superseded: list[str] = []
  taken: set[str] = set()
  for coll, ids in sources:
    names = {pid: canonical_place_id(pid) for pid in sorted(ids)}
    have = listed(set(names.values()))
    keep[coll] = {}
    for pid, cid in names.items():
      if cid not in have:
        retired.append(f"{coll}/{pid}")
      elif cid in taken:
        superseded.append(f"{coll}/{pid}")
      else:
        keep[coll][pid] = cid
    # two ids of one release collection never share a canonical id (the alias is a prefix change): each is written once
    taken |= set(keep[coll].values())
  return keep, retired, superseded


def dataset_meta() -> dict:
  """OBIS as provenance.dataset (contract 1.1)."""
  return {
    "id": "obis", "title": "OBIS occurrence data", "via": "https://obis.org",
    "providers": [
      {"name": "Ocean Biodiversity Information System (OBIS)", "roles": ["producer", "licensor"], "url": "https://obis.org"},
      {"name": "obisindicators", "roles": ["processor"], "url": "https://github.com/marinebon/obisindicators"},
    ],
    "license": "various", "citation": CITATION, "doi": None,
  }


# i/o ----
def resolve_release(release: str | None, fetcher: ep.Fetcher, root: str = ROOT) -> tuple[str, str, dict | None]:
  """(release id, its base URL/dir with a trailing slash, latest.json or None when a release was named)."""
  if release:
    return release, ep._child(root, release) + "/", None
  latest = fetcher.read_json(ep._child(root, "latest.json"))
  base = latest["base"]
  return latest["release"], base if base.endswith("/") else base + "/", latest


def _fetch(f: ep.Fetcher, url: str, dest: Path) -> tuple[Path, str]:
  """a local copy of an immutable release file and its sha256."""
  local = ep._local(url)
  if local is not None:
    path = local
  else:
    path = dest
    if not path.exists():
      path.parent.mkdir(parents=True, exist_ok=True)
      tmp = path.with_suffix(path.suffix + ".tmp")
      tmp.write_bytes(f.read_bytes(url))
      tmp.replace(path)
  return path, hashlib.sha256(path.read_bytes()).hexdigest()


def run(out: Path, release: str | None = None, cache: Path = Path("cache/obis"), root: str = ROOT,
        index: str | Path | None = None, only: list[str] | None = None) -> dict:
  """write one values file per (indicator, place collection) of the release's place_exact layer under `out`, each
  release collection under its canonical collection and ids (the header's `names`); `only` limits the run to these
  indicator ids."""
  f = ep.Fetcher(Path(cache))
  rel, base, latest = resolve_release(release, f, root)
  rel_path, rel_sha = _fetch(f, base + "release.json", Path(cache) / rel / "release.json")
  rj = json.loads(rel_path.read_text())
  if rj.get("release") != rel:
    raise ValueError(f"{base}release.json is release {rj.get('release')!r}, expected {rel!r}")
  layer = rj["layers"].get("place_exact")
  if not layer:
    raise ValueError(f"release {rel} has no place_exact layer (obisindicators 0.9.0 publishes it)")
  snapshot = rj["obis_snapshot"]
  src_release = {"href": base + "release.json", "title": f"obis-h3 {rel} release.json", "updated": rj.get("built_at"),
                 "end_datetime": snapshot, "checksum": "sha256:" + rel_sha, "item": None, "role": "manifest"}
  index_path = Path(index) if index else f.cached(GAZETTEER_INDEX, "places_index", None)

  summary: dict = {"files": [], "retired": [], "superseded": [], "release": rel, "obis_snapshot": snapshot,
                   "worms_version": rj.get("worms_version")}
  resolved = 0
  for target, colls in release_targets(list(layer["collections"])).items():
    # every file of the target's release collections is read and listed, whether or not its places are still listed
    srcs, tables = [src_release], {}
    for coll in colls:
      tables[coll] = {}
      for name in ("years", "indicators"):
        url = f"{base}place_exact/coll={coll}/{name}.parquet"
        path, sha = _fetch(f, url, Path(cache) / rel / f"{coll}_{name}.parquet")
        tables[coll][name] = pq.read_table(path).to_pylist()
        srcs.append({"href": url, "title": f"obis-h3 {rel} place_exact {coll} {name}", "updated": None,
                     "end_datetime": snapshot, "checksum": "sha256:" + sha, "item": None, "role": "data"})
    # a release is cut once and the gazetteer moves on: a place the gazetteer no longer lists under its canonical names
    # (the 47 unit rows of noaa_sanctuaries before its 2.0.0, 2026-12-19) is retired, its rows skipped and named in the
    # summary, as the stats adapter does; a place listed more than once still raises
    keep, retired, superseded = merge_places(
      [(coll, {r["place_id"] for rows in tables[coll].values() for r in rows}) for coll in colls],
      lambda ids: ids - ep.resolve_places(index_path, ids, target, retire=True))
    resolved += sum(len(k) for k in keep.values()) + len(superseded)
    summary["retired"] += retired
    summary["superseded"] += superseded
    rows = {name: [{**r, "place_id": keep[coll][r["place_id"]]} for coll in colls for r in tables[coll][name]
                   if r["place_id"] in keep[coll]] for name in ("years", "indicators")}
    if not rows["years"] and not rows["indicators"]:
      continue
    by_ind = place_rows(rows["years"], rows["indicators"], target, int(snapshot[:4]))
    held = [(coll, layer["collections"][coll]) for coll in colls if keep[coll]]
    text = method(*held[0], snapshot, *held[1:], target=target)
    prov = {"producer": {**PRODUCER, "version": rel}, "sources": srcs,
            "source_version": f"OBIS snapshot {snapshot}, WoRMS {rj.get('worms_version')}, obis-h3 {rel}",
            "method": text, "dataset": dataset_meta(),
            "code": {"name": "om-indicators", "version": __version__, "commit": ep._commit(), "adapter": ADAPTER},
            "license": LICENSE, "created": contract.utc_now()}
    for ind in only or all_indicator_ids():
      got = by_ind.get(ind)
      if not got:
        continue
      path = contract.write_values(got, out, {**prov, "method": with_outline_notes(text, {r["place_id"] for r in got})})
      summary["files"].append({"indicator": ind, "coll": target, "path": str(path), "rows": len(got),
                               "places": len({r["place_id"] for r in got})})
  # nothing resolved at all is a broken index or a wrong release, never a retirement
  if not resolved:
    raise ValueError(f"no place of release {rel} is in the gazetteer index {index_path}: nothing written "
                     f"({len(summary['retired'])} place(s) not found)")
  summary["retired"].sort()
  summary["superseded"].sort()
  return summary
