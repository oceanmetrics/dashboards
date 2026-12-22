"""erddap-places adapter: published daily place statistics -> day, month and year contract rows.

reads the STAC collection `gazetteer/stats` (one item per dataset x variable x place, each pointing at a parquet of
daily rows) and writes one values file per (dataset, variable) through `contract.write_values()`. indicators:

  (a Copernicus Marine dataset, `cmems_mod_...`, read by om-extract from Copernicus Marine's own ARCO store: the family
  `copernicus:` in place of `erddap:`, the dataset described by Copernicus Marine's STAC: `dataset_doc()`)
  continuous variable   erddap:<dataset>:<variable>:mean    value = mean_wt (area-weighted daily mean), unit = STAC unit,
                                                            sd = the cell SD (`sd` of the stats file) where the month is one
                                                            time step (monthly datasets), else null
  categorical variable  erddap:<dataset>:<variable>:share   one row per (period, class), value = area-weighted share
                                                            (frac_area) of the place in that class, unit "1"

period rules (each one a named function below, each tested):

  native step    `native_step()`: the median difference in days between consecutive distinct dates of the file.
                 "monthly or coarser" means a step of 28 days or more (`MONTHLY_STEP`).
  month rows     `month_rows()`: value = mean of the non-null step values whose date falls in the month, n = how many.
                 a month is written only when it is COMPLETE (`month_is_complete()`): every month with a value when the
                 step is monthly or coarser; otherwise the record must cover the whole month, i.e. the file's first
                 date <= month start + (step - 1) days and its last date >= month end - (step - 1) days. so the running
                 current month and a backfill's partial first month are dropped. a month with no value gets no row.
  sd             the stats files carry `sd`, the SD across the mask cells of each time step. a month that is one time step
                 (n = 1: monthly datasets) keeps it, one to one. a month of several steps (daily, 8-day) and every year get
                 null: an SD of step means is not the SD across cells. categorical indicators have none.
  year rows      `year_rows()`: only for years with all 12 month rows; value = mean of the 12 monthly values (each month
                 weighs the same), n = sum of the monthly n.
  day rows       `day_rows()`: only for a DAILY record (`is_daily()`: a native step of one day; an 8-day composite or a
                 monthly value is not a day), the days of the last `DAY_WINDOW` (365) days of the record, the window
                 ending on the file's last date: each day with a value as it is, n = 1, sd = that day's cell SD. so the
                 last row of a daily metric is its source's last day, while the month rows wait for the month to end;
                 the whole record stays in the month and year rows (a full daily record would make a values file of
                 15,000 days per place, which the viewer reads whole).
  categorical    `class_month_rows()` / `class_year_rows()`: the same rules per class; a class absent on a step counts 0
                 that step (month) or that month (year), and a (period, class) whose share is 0 over the whole period
                 gets no row. the shares of a period sum to 1. `class_day_rows()`: the day rule per class, each day's
                 shares as they are (a class with no share that day gets no row).
  time           the first day of the period (`contract.period_start`), time_grain 'day' / 'month' / 'year'.
  collection     an Item names its place by its own `gazetteer:collection` and place id (`item_coll()`); the
                 sanctuaries are `noaa_sanctuaries`, ids `ONMS:<CODE>` (`COLL`).
  names          `unit_names()`: the one sanctuary collection replaced `places` / `NMS:<CODE>` on 2026-12-19, and the
                 stats still hold Items under the old names (a statistic whose dataset its server no longer serves
                 cannot be recomputed under the new key yet). decided per unit (dataset, variable, place), never per
                 place, against the gazetteer index:
                 - superseded: a legacy Item (`NMS:X` in `places`) whose canonical twin (`ONMS:X` in
                   `noaa_sanctuaries`) is published for the same dataset and variable is skipped and named; the twin
                   is read.
                 - carried: a legacy Item with no twin, of a place the index holds under its canonical names, is read
                   AS that place: its rows are written `ONMS:X` under `noaa_sanctuaries`, the provenance lists the
                   legacy Item itself (its own href) and says in one sentence that the statistic was computed under
                   the place's earlier id (`carried_note()`). a place whose outline changed since
                   (om_indicators/outlines.py: Florida Keys) also gets its outline sentence, as the eco and obis
                   adapters write it; a place whose outline is the same gets none. named in the summary (`carried`).
                 - before the cut (the index does not hold the canonical place) a legacy Item is read under `places`
                   and its own id, as it always was.
                 - retired: an Item whose place the index lists under neither name is skipped and named.
                 so a sanctuary is in the catalog once, under one id, whichever of its units are re-keyed.
  pending        `earlier_items()`: the stats collection links the Items of the engine's units alone (om-extract
                 `stats-collection`), and those name the places as the gazetteer does now, so a unit not recomputed
                 yet is no link but an entry of `erddap-places:pending`, and the Item of the place's earlier id,
                 still in the store, is linked no more. for each pending unit that Item is read where it is there
                 (`items/<dataset>_<variable>_NMS-<CODE>.json`; none is not an error) and then goes through `names`
                 like a linked one: carried. the pending units of which no Item was read, under either id, are
                 named in the summary (`pending`).

files with no rows (Monitor NMS, the Great Lakes on ocean products) yield no rows; `run()` lists them in its summary.
the pure period logic works on in-memory lists, apart from the I/O (`Fetcher`, `run`).
"""
from __future__ import annotations

import calendar
import datetime as dt
import json
import math
import os
import re
import statistics
import subprocess
import time as _time
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any, Callable, Iterable, Sequence

import pyarrow.parquet as pq
import requests
from om_extract.readers.arco import is_cmems
from om_extract.places import LEGACY_COLLECTION, SANCTUARIES_COLLECTION, SUPERSEDED_AUTHORITIES, canonical_coll, canonical_place_id
from om_extract.stac import item_id
from om_extract.storage import storage_host_from_env, storage_url

from om_indicators import __version__, contract, manifest, store
from om_indicators.outlines import with_outline_notes

# the producer's published stats on the storage host (OM_STORAGE overrides the host): public inputs read over https, not
# diffed against. the host reads the store on every request for these keys (only immutable keys are kept at its edge)
DEFAULT_BASE = storage_url("gazetteer/stats/collection.json", host=storage_host_from_env())
# the storage host limits keyless reads per client and minute (429 with Retry-After): how often a read waits as told
# before it gives up, and the longest single wait in seconds
LIMIT_WAITS = 3
LIMIT_WAIT_MAX = 90.0
# the sanctuaries' collection, `noaa_sanctuaries` (om_extract.places states it; `places` until 2026-12-19): the default
# of the row functions below
COLL = SANCTUARIES_COLLECTION
MONTHLY_STEP = 28.0
# a record whose native step is one day is daily: its last DAY_WINDOW days are written as day rows as well
DAILY_STEP = 1.0
DAY_WINDOW = 365
PRODUCER = {"name": "erddap-places", "url": "https://github.com/oceanmetrics/erddap-places", "version": None}
LICENSE = "CC-BY-4.0"
ADAPTER = "om_indicators.adapters.erddap_places"
METHOD = ("month = mean of the non-null daily (or native-step) area-weighted values in a calendar month, written only when "
          "the record covers the whole month; year = mean of the 12 monthly values, written only for years with all 12 "
          f"months; day (daily datasets only) = each day's area-weighted value as published, for the last {DAY_WINDOW} days of "
          "the record, so the last row is the source's last day. categorical indicators apply the same rules to the area "
          "share of each class.")


# periods (pure) ----
def native_step(dates: Iterable[dt.date]) -> float:
  """median difference in days between consecutive distinct dates (1.0 when there are fewer than two dates)."""
  ds = sorted(set(dates))
  if len(ds) < 2:
    return 1.0
  return float(statistics.median((b - a).days for a, b in zip(ds, ds[1:])))


def is_monthly_or_coarser(step: float) -> bool:
  return step >= MONTHLY_STEP


def is_daily(step: float) -> bool:
  """a record whose native step is one day (a 2-day gap here and there does not move the median)."""
  return step <= DAILY_STEP


def day_window(dates: Iterable[dt.date], window: int = DAY_WINDOW) -> tuple[dt.date, dt.date] | None:
  """(first, last) day of the day rows of a record with these dates: the last `window` days ending on its last date;
  None when the record is not daily (or has no dates)."""
  ds = sorted(set(dates))
  if not ds or not is_daily(native_step(ds)) or window < 1:
    return None
  return ds[-1] - dt.timedelta(days=window - 1), ds[-1]


def month_end(month: dt.date) -> dt.date:
  """the last day of the month starting at `month`."""
  return dt.date(month.year, month.month, calendar.monthrange(month.year, month.month)[1])


def month_is_complete(month: dt.date, first: dt.date, last: dt.date, step: float) -> bool:
  """whether a record from `first` to `last` with native `step` covers the month starting at `month`."""
  if is_monthly_or_coarser(step):
    return True
  slack = dt.timedelta(days=step - 1)
  return first <= month + slack and last >= month_end(month) - slack


def _finite(v: Any) -> float | None:
  if v is None:
    return None
  v = float(v)
  return v if math.isfinite(v) else None


def month_rows(series: Iterable[tuple]) -> list[dict]:
  """complete months of a continuous series [(date, value|None) or (date, value|None, sd|None)] -> [{time, value, n, sd}]
  sorted by time. sd is the step's cell SD when the month is one time step (n = 1), else None (an SD of means is not the
  SD across cells)."""
  series = [(t[0], t[1], t[2] if len(t) > 2 else None) for t in series]
  if not series:
    return []
  dates = [d for d, _, _ in series]
  first, last, step = min(dates), max(dates), native_step(dates)
  by_month: dict[dt.date, list[tuple[float, float | None]]] = defaultdict(list)
  for d, v, sd in series:
    v = _finite(v)
    if v is not None:
      by_month[contract.period_start("month", d)].append((v, _finite(sd)))
  return [{"time": m, "value": sum(v for v, _ in vs) / len(vs), "n": float(len(vs)),
           "sd": vs[0][1] if len(vs) == 1 and vs[0][1] is not None and vs[0][1] >= 0 else None}
          for m, vs in sorted(by_month.items()) if month_is_complete(m, first, last, step)]


def day_rows(series: Iterable[tuple], window: int = DAY_WINDOW) -> list[dict]:
  """the day rows of a continuous series [(date, value|None) or (date, value|None, sd|None)] -> [{time, value, n, sd}]
  sorted by time: for a daily record (`day_window()`), each day of the window with a finite value as it is, n = 1 and
  sd = the day's cell SD (a missing or negative one is None). a record that is not daily gives none."""
  series = [(t[0], t[1], t[2] if len(t) > 2 else None) for t in series]
  span = day_window((d for d, _, _ in series), window)
  if span is None:
    return []
  out = {}
  for d, v, sd in series:
    v, sd = _finite(v), _finite(sd)
    if v is not None and span[0] <= d <= span[1]:
      out[d] = {"time": d, "value": v, "n": 1.0, "sd": sd if sd is not None and sd >= 0 else None}
  return [out[d] for d in sorted(out)]


def year_rows(months: Iterable[dict]) -> list[dict]:
  """years with all 12 month rows -> [{time, value, n, sd}]; value = mean of the monthly values, n = sum of monthly n,
  sd None (an SD of monthly means is not the cell SD)."""
  by_year: dict[int, list[dict]] = defaultdict(list)
  for m in months:
    by_year[m["time"].year].append(m)
  return [{"time": dt.date(y, 1, 1), "value": sum(m["value"] for m in ms) / 12, "n": sum(m["n"] for m in ms),
           "sd": None}
          for y, ms in sorted(by_year.items()) if len({m["time"].month for m in ms}) == 12]


def class_month_rows(rows: Iterable[tuple[dt.date, str, float | None]],
                     steps: Iterable[dt.date] | None = None) -> list[dict]:
  """complete months of a categorical series [(date, class, share)] -> [{time, class, value, n}].
  the steps of the file are `steps` (default: the distinct dates of `rows`); a class absent on a step counts 0 there,
  and a (month, class) whose share is 0 over the month gets no row. n = the steps of the month."""
  rows = list(rows)
  step_dates = sorted(set(steps if steps is not None else (d for d, _, _ in rows)))
  if not step_dates:
    return []
  first, last, step = step_dates[0], step_dates[-1], native_step(step_dates)
  steps_in: dict[dt.date, set[dt.date]] = defaultdict(set)
  for d in step_dates:
    steps_in[contract.period_start("month", d)].add(d)
  total: dict[tuple[dt.date, str], float] = defaultdict(float)
  for d, cls, share in rows:
    share = _finite(share)
    if share is not None:
      total[(contract.period_start("month", d), str(cls))] += share
  out = []
  for (m, cls), s in sorted(total.items()):
    if s == 0 or not month_is_complete(m, first, last, step):
      continue
    out.append({"time": m, "class": cls, "value": s / len(steps_in[m]), "n": float(len(steps_in[m]))})
  return out


def class_day_rows(rows: Iterable[tuple[dt.date, str, float | None]], steps: Iterable[dt.date] | None = None,
                   window: int = DAY_WINDOW) -> list[dict]:
  """the day rows of a categorical series [(date, class, share)] -> [{time, class, value, n}] sorted by (time, class):
  for a daily record (its steps are `steps`, default the dates of `rows`; `day_window()`), each class's share of each day
  of the window as it is, n = 1; a (day, class) whose share is 0 or null gets no row. a record that is not daily gives
  none."""
  rows = list(rows)
  span = day_window(steps if steps is not None else (d for d, _, _ in rows), window)
  if span is None:
    return []
  total: dict[tuple[dt.date, str], float] = defaultdict(float)
  for d, cls, share in rows:
    share = _finite(share)
    if share is not None and span[0] <= d <= span[1]:
      total[(d, str(cls))] += share
  return [{"time": d, "class": cls, "value": s, "n": 1.0} for (d, cls), s in sorted(total.items()) if s != 0]


def class_year_rows(months: Iterable[dict]) -> list[dict]:
  """years with all 12 months -> [{time, class, value, n}]: per class the mean of the 12 monthly shares (a class missing
  from a month counts 0), omitted when 0 over the year; n = sum of the monthly n."""
  month_n: dict[dt.date, float] = {}
  total: dict[tuple[int, str], float] = defaultdict(float)
  for m in months:
    month_n[m["time"]] = m["n"]
    total[(m["time"].year, m["class"])] += m["value"]
  out = []
  for (y, cls), s in sorted(total.items()):
    ms = [t for t in month_n if t.year == y]
    if len(ms) == 12 and s != 0:
      out.append({"time": dt.date(y, 1, 1), "class": cls, "value": s / 12, "n": sum(month_n[t] for t in ms)})
  return out


# contract rows (pure) ----
def continuous_rows(place_id: str, indicator: str, unit: str, series: Iterable[tuple],
                    coll: str = COLL, window: int = DAY_WINDOW) -> list[dict]:
  """day (a daily record's last `window` days), month and year contract rows of one place's continuous series."""
  series = list(series)
  months = month_rows(series)
  out = []
  for grain, rs in (("day", day_rows(series, window)), ("month", months), ("year", year_rows(months))):
    out += [{"place_id": place_id, "coll": coll, "indicator": indicator, "time_grain": grain, "time": r["time"],
             "class": None, "value": r["value"], "n": r["n"], "sd": r["sd"], "unit": unit} for r in rs]
  return out


def categorical_rows(place_id: str, indicator: str, rows: Iterable[tuple[dt.date, str, float | None]],
                     steps: Iterable[dt.date] | None = None, coll: str = COLL, window: int = DAY_WINDOW) -> list[dict]:
  """day (a daily record's last `window` days), month and year contract rows of one place's categorical series (unit '1')."""
  rows = list(rows)
  steps = list(steps) if steps is not None else None
  months = class_month_rows(rows, steps)
  out = []
  for grain, rs in (("day", class_day_rows(rows, steps, window)), ("month", months), ("year", class_year_rows(months))):
    out += [{"place_id": place_id, "coll": coll, "indicator": indicator, "time_grain": grain, "time": r["time"],
             "class": r["class"], "value": r["value"], "n": r["n"], "sd": None, "unit": "1"} for r in rs]
  return out


def table_rows(table: Any, place_id: str, indicator: str, unit: str, categorical: bool, coll: str = COLL) -> list[dict]:
  """contract rows of one stats parquet (arrow table with the published columns)."""
  if categorical:
    recs = table.select(["date", "class", "frac_area"]).to_pylist()
    steps = [r["date"] for r in recs]
    return categorical_rows(place_id, indicator, [(r["date"], str(int(r["class"])), r["frac_area"]) for r in recs], steps, coll)
  # `sd` is the SD across the mask cells of each step; a file written before erddap-places added it has none
  cols = ["date", "mean_wt"] + (["sd"] if "sd" in table.schema.names else [])
  recs = table.select(cols).to_pylist()
  return continuous_rows(place_id, indicator, unit, [(r["date"], r["mean_wt"], r.get("sd")) for r in recs], coll)


def read_extra_items(loc: str) -> list[str]:
  """the requested items list (a JSON list of hrefs) from a path, a URL or `store:<key>` (the published list straight
  from the store, om_indicators/store.py: what a build that adds to the list, or reads it right after publishing it,
  must use); a list that is not published yet is an empty list, any other failure of the store is an error"""
  if store.is_store(loc):
    try:
      data = json.loads(store.read(loc))
    except store.NotPublished:
      return []
  elif _is_url(loc) and not loc.startswith("file://"):
    try:
      with urllib.request.urlopen(loc, timeout=60) as r:
        data = json.loads(r.read())
    except urllib.error.HTTPError as e:
      if e.code in (403, 404):     # a bucket host answers 403 for a key that does not exist
        return []
      raise
  else:
    data = json.loads(Path(loc.removeprefix("file://")).read_text())
  if not isinstance(data, list) or not all(isinstance(x, str) for x in data):
    raise ValueError(f"{loc}: expected a JSON list of item hrefs")
  return data


def item_coll(item: dict) -> str:
  """the gazetteer collection of an item's place: its own `gazetteer:collection`. an Item that names none was written
  before erddap-places stated it (2026-10-20), when every computed place was in `places`: it reads as `places`, the
  legacy collection, whatever the sanctuaries' collection is now"""
  c = item.get("properties", {}).get("gazetteer:collection") or LEGACY_COLLECTION
  if not re.fullmatch(r"[a-z0-9_]+", c):
    raise ValueError(f"item {item.get('id')!r} names a malformed collection {c!r}")
  return c


def item_unit(item: dict) -> tuple[str, str, str, str]:
  """(dataset, variable, collection, place_id) of an item: the unit it is the statistics of"""
  p = item["properties"]
  return p["erddap-places:dataset_id"], p["erddap-places:variable"], item_coll(item), p["erddap-places:place_id"]


Unit = tuple[str, str, str, str]


def canonical_names(coll: str, place_id: str) -> tuple[str, str]:
  """(collection, place_id) as the gazetteer names the place now"""
  return canonical_coll(coll), canonical_place_id(place_id)


def unit_names(units: Iterable[Unit], listed: set[tuple[str, str]]) -> tuple[dict[Unit, tuple[str, str]], set[Unit], set[Unit], set[Unit]]:
  """how each unit (dataset, variable, collection, place_id) is read, given the (collection, place_id) pairs the
  gazetteer index lists: (names, carried, superseded, retired).

  - a legacy unit (its collection or place id is a superseded name: `places`, `NMS:<CODE>`) whose canonical names
    (`noaa_sanctuaries`, `ONMS:<CODE>`) the index lists is `superseded` when the unit of those names is among `units`
    too (the twin is read), else `carried`: read under the canonical names.
  - any other unit is read under its own names when the index lists them, else `retired`. so a legacy unit is read
    under its own names while the index does not hold the canonical place (before the cut), and a twin whose place
    the index does not list supersedes nothing.

  `names` maps every unit that is read to the (collection, place_id) its rows are written under. two units that
  would be written as the same one (two legacy spellings of a place with no canonical Item) raise."""
  have = set(units)
  names: dict[Unit, tuple[str, str]] = {}
  carried: set[Unit] = set()
  superseded: set[Unit] = set()
  retired: set[Unit] = set()
  for u in sorted(have):
    ds, var, coll, pid = u
    own, canon = (coll, pid), canonical_names(coll, pid)
    if canon != own and canon in listed:
      if (ds, var, *canon) in have:
        superseded.add(u)
      else:
        carried.add(u)
        names[u] = canon
    elif own in listed:
      names[u] = own
    else:
      retired.add(u)
  written: dict[tuple, Unit] = {}
  for u in sorted(names):
    key = (u[0], u[1], *names[u])
    if key in written:
      raise ValueError(f"the items of {written[key][3]!r} ({written[key][2]}) and {u[3]!r} ({u[2]}) are both "
                       f"{names[u][1]!r} for {u[0]}/{u[1]}: one unit, two items")
    written[key] = u
  return names, carried, superseded, retired


def earlier_place_ids(place_id: str) -> list[str]:
  """the ids a place had before the gazetteer renamed it (`ONMS:CINMS`: [`NMS:CINMS`]), the inverse of the package's
  `canonical_place_id()`; none for an id that replaced no other."""
  auth, sep, rest = place_id.partition(":")
  return [f"{old}:{rest}" for old, new in sorted(SUPERSEDED_AUTHORITIES.items()) if sep and rest and new == auth]


def is_usf_reserve(dataset_id: str) -> bool:
  """whether a dataset id is one of USF IMaRS's ERDDAP re-serves of Copernicus Marine (`cmems_altimetry`, `cmems_salinity`,
  `cmems_biogeochem_*`): a `cmems_` id that is not Copernicus Marine's own (`is_cmems`: `cmems_mod_...`, `cmems_obs...`)"""
  return dataset_id.startswith("cmems_") and not is_cmems(dataset_id)


def drop_usf_reserves(items: list[tuple[str, dict]]) -> tuple[list[tuple[str, dict]], list[str]]:
  """the Items less those of a USF IMaRS re-serve (`is_usf_reserve`), and the dropped ones as `dataset/variable/place`.
  the `copernicus:` family replaced them on 2026-12-21; their files stay in the store, never deleted"""
  keep, dropped = [], []
  for loc, it in items:
    p = it["properties"]
    if is_usf_reserve(p["erddap-places:dataset_id"]):
      dropped.append(f"{p['erddap-places:dataset_id']}/{p['erddap-places:variable']}/{p['erddap-places:place_id']}")
    else:
      keep.append((loc, it))
  return keep, sorted(dropped)


def earlier_items(collection: dict) -> dict[str, str]:
  """{`items/<id>.json`: `dataset/variable/place`}: for every unit the stats collection lists as pending
  (`erddap-places:pending`: a unit with no Item yet), the Items of the place's earlier ids, relative to the stats
  folder, each with the pending unit it stands for. a pending unit of a place that was never renamed has none."""
  out: dict[str, str] = {}
  for p in collection.get("erddap-places:pending") or []:
    ds, var, pid = p["dataset_id"], p["variable"], p["place_id"]
    for old in earlier_place_ids(pid):
      href = f"items/{item_id(ds, var, old)}.json"
      if not re.fullmatch(r"items/[A-Za-z0-9_.\-]+\.json", href):
        raise ValueError(f"the pending unit {ds}/{var}/{pid} is not an item path under the stats folder: {href!r}")
      out[href] = f"{ds}/{var}/{pid}"
  return out


def read_json_if_there(f: "Fetcher", loc: str) -> dict | None:
  """the JSON at `loc`, or None when nothing is there (no such file; the storage host answers 404, a bucket host
  403). any other failure is raised: an Item that is there and cannot be read is never taken for one that is not."""
  try:
    return f.read_json(loc)
  except FileNotFoundError:
    return None
  except RuntimeError as e:
    if re.search(r"\b(403|404) Client Error\b", str(e)):
      return None
    raise


def carried_note(was: Iterable[tuple[str, str, str]]) -> str:
  """what a values file says of the places whose statistic was published under an earlier id and is read as it was:
  [(the id now, the earlier id, the earlier collection)], one sentence."""
  named = ", ".join(f"{now} (as {old} in {coll})" for now, old, coll in sorted(set(was)))
  return ("The statistics of these places were computed and published under the place's earlier id and are read from "
          f"those files as they are, their rows written under the id the gazetteer gives the place now: {named}.")


# i/o ----
def _is_url(loc: str) -> bool:
  return loc.startswith(("http://", "https://", "file://"))


def _join(file_loc: str, rel: str) -> str:
  """`rel` resolved against the location of a file (an http(s)/file URL or a local path); a trailing '/' is kept."""
  if _is_url(file_loc):
    return urllib.parse.urljoin(file_loc, rel)
  out = os.path.normpath(os.path.join(os.path.dirname(file_loc), rel))
  return out + os.sep if rel.endswith("/") else out


def _child(dir_loc: str, rel: str) -> str:
  """`rel` inside a directory location."""
  if _is_url(dir_loc):
    return urllib.parse.urljoin(dir_loc.rstrip("/") + "/", rel)
  return os.path.normpath(os.path.join(dir_loc, rel))


def _local(loc: str) -> Path | None:
  if loc.startswith("file://"):
    return Path(urllib.request.url2pathname(urllib.parse.urlparse(loc).path))
  return None if _is_url(loc) else Path(loc)


def retry_after(value: str | None, default: float = 60.0, most: float = LIMIT_WAIT_MAX) -> float:
  """how long a 429 asks to wait, in seconds: its Retry-After when that is a number of seconds, else `default`; at
  least 1 and at most `most`"""
  try:
    s = float(value) if value is not None else default
  except ValueError:
    s = default
  return min(max(s, 1.0), most)


class Fetcher:
  """reads URLs and local paths politely: a timeout, one retry, at most `workers` requests at once; a 429 (the storage
  host's limit on keyless reads) waits as its Retry-After says, up to LIMIT_WAITS times, without spending the retry;
  data files are cached under `cache` keyed by their published checksum, so a changed `file:checksum` refetches."""

  def __init__(self, cache: Path, timeout: float = 60.0, workers: int = 4, sleep: Callable[[float], None] = _time.sleep):
    self.cache, self.timeout, self.workers, self.sleep = Path(cache), timeout, workers, sleep

  def read_bytes(self, loc: str) -> bytes:
    p = _local(loc)
    if p is not None:
      return p.read_bytes()
    last: Exception | None = None
    attempt = limited = 0
    while attempt < 2:
      try:
        r = requests.get(loc, timeout=self.timeout)
        if r.status_code == 429 and limited < LIMIT_WAITS:
          limited += 1
          self.sleep(retry_after(r.headers.get("Retry-After")))
          continue
        if r.status_code >= 500 and attempt == 0:
          attempt += 1
          self.sleep(1.0)
          continue
        r.raise_for_status()
        return r.content
      except requests.RequestException as e:
        last = e
        if attempt == 0:
          self.sleep(1.0)
        attempt += 1
    raise RuntimeError(f"cannot fetch {loc}: {last}")

  def read_json(self, loc: str) -> dict:
    return json.loads(self.read_bytes(loc))

  def cached(self, loc: str, name: str, checksum: str | None) -> Path:
    """a local copy of `loc`; with a checksum it is kept as <cache>/<name>.<checksum[:16]>.parquet and reused."""
    p = _local(loc)
    if p is not None:
      return p
    dest = self.cache / (f"{name}.{checksum[:16]}.parquet" if checksum else f"{name}.parquet")
    if checksum and dest.exists():
      return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(".tmp")
    tmp.write_bytes(self.read_bytes(loc))
    tmp.replace(dest)
    return dest

  def map(self, fn: Callable, items: Sequence) -> list:
    with ThreadPoolExecutor(max_workers=self.workers) as ex:
      return list(ex.map(fn, items))


def listed_places(index_path: Path, pairs: Iterable[tuple[str, str]]) -> set[tuple[str, str]]:
  """the (collection, place_id) pairs among `pairs` that the gazetteer index lists (exactly once: `resolve_places`)"""
  by_coll: dict[str, set[str]] = defaultdict(set)
  for coll, pid in pairs:
    by_coll[coll].add(pid)
  return {(coll, pid) for coll, pids in sorted(by_coll.items())
          for pid in pids - resolve_places(index_path, pids, coll, retire=True)}


def resolve_places(index_path: Path, place_ids: Iterable[str], coll: str = COLL, retire: bool = False) -> set[str]:
  """every place must be exactly one row with collection `coll` in the gazetteer index, else raise naming it. with
  `retire` (the erddap-places stats, whose collection can still link the items of a place the gazetteer has dropped,
  e.g. MRGID:8439 and PSGID:939 after places 2.0.0, 2026-10-20, until the next stats run), a place with no row is
  returned as retired instead, for its items to be skipped; a place listed more than once still raises."""
  t = pq.read_table(index_path, columns=["place_id", "collection"]).to_pylist()
  count: dict[str, int] = defaultdict(int)
  for r in t:
    if r["collection"] == coll:
      count[r["place_id"]] += 1
  retired: set[str] = set()
  for pid in sorted(set(place_ids)):
    if count[pid] == 0 and retire:
      retired.add(pid)
    elif count[pid] != 1:
      raise ValueError(f"place_id {pid!r} resolves to {count[pid]} rows with collection {coll!r} in the gazetteer index, "
                       "expected exactly 1")
  return retired


def _commit() -> str | None:
  try:
    r = subprocess.run(["git", "rev-parse", "HEAD"], cwd=Path(__file__).resolve().parent, capture_output=True,
                       text=True, timeout=10)
    return r.stdout.strip() or None if r.returncode == 0 else None
  except (OSError, subprocess.SubprocessError):
    return None


def indicator_id(dataset: str, variable: str, categorical: bool) -> str:
  """`erddap:<dataset>:<variable>:mean|share`, or `copernicus:...` for a Copernicus Marine dataset (`is_cmems()`), whose
  statistics om-extract reads from Copernicus Marine's own ARCO store, never through an ERDDAP (om-extract 0.7.0)"""
  fam = "copernicus" if is_cmems(dataset) else "erddap"
  return f"{fam}:{dataset}:{variable}:{'share' if categorical else 'mean'}"


def dataset_doc(read_json: Callable[[str], dict], gazetteer: str, dataset: str) -> dict:
  """the dataset collection an Item's dataset is described by: the gazetteer's `erddap/<dataset>/collection.json`, or for
  a Copernicus Marine dataset the same fields from Copernicus Marine's STAC (om_extract.readers.arco.dataset_collection())"""
  if is_cmems(dataset):
    from om_extract.readers import arco
    return arco.dataset_collection(arco.describe(dataset, lambda url: json.dumps(read_json(url)).encode()))
  return read_json(_child(gazetteer, f"erddap/{dataset}/collection.json"))


def data_location(item_loc: str, item: dict, stats_dir: str) -> str:
  """where an item's parquet is. the asset href, unless it leaves the stats directory (the published items point two
  levels up, at gazetteer/<dataset>/..., which does not exist), then the documented path
  stats/<dataset>/<variable>/<place_id>.parquet."""
  p = item["properties"]
  href = item.get("assets", {}).get("data", {}).get("href")
  if href:
    loc = _join(item_loc, href)
    if loc.startswith(stats_dir):
      return loc
  return _child(stats_dir, f"{p['erddap-places:dataset_id']}/{p['erddap-places:variable']}/{p['erddap-places:place_id']}.parquet")


def run(out: Path, base: str = DEFAULT_BASE, cache: Path = Path("cache/erddap-places"),
        only: list[str] | None = None, extra_items: list[str] | None = None) -> dict:
  """read the published stats and write month and year values files under `out`. `base` is the stats collection.json
  (URL or path); `only` limits the run to ["dataset/variable", ...]; `extra_items` are item hrefs relative to the stats
  folder (`items/<id>.json`) that the collection does not link: the places computed on request, for any public
  gazetteer collection (the indicators request workflow keeps the list). returns a summary."""
  t0 = _time.time()
  base = str(base)
  f = Fetcher(Path(cache))
  stats_dir = _join(base, "./")
  gazetteer = _join(base, "../")
  collection = f.read_json(base)
  links = [lk for lk in collection.get("links", []) if lk.get("rel") == "item"]
  for h in extra_items or []:
    if not re.fullmatch(r"items/[A-Za-z0-9_.\-]+\.json", h):
      raise ValueError(f"an extra item must be items/<id>.json under the stats folder, got {h!r}")
  item_locs = sorted({_join(base, lk["href"]) for lk in links} | {_child(stats_dir, h) for h in extra_items or []})
  link_status = {_join(base, lk["href"]): lk.get("erddap-places:status") for lk in links}
  # the header's `pending`: the Item of a pending unit's earlier id, read where the store still holds it
  earlier = sorted({_child(stats_dir, h) for h in earlier_items(collection)} - set(item_locs))
  waiting = {f"{p['dataset_id']}/{p['variable']}/{p['place_id']}" for p in collection.get("erddap-places:pending") or []}
  if only:
    for s in only:
      if s.count("/") != 1:
        raise ValueError(f"--only expects dataset/variable, got {s!r}")
    prefixes = tuple(s.replace("/", "_") + "_" for s in only)
    item_locs = [loc for loc in item_locs if os.path.basename(loc).startswith(prefixes)]
    earlier = [loc for loc in earlier if os.path.basename(loc).startswith(prefixes)]
    waiting = {tag for tag in waiting if tag.rsplit("/", 1)[0] in only}
  items = f.map(lambda loc: (loc, f.read_json(loc)), item_locs)
  items += [(loc, it) for loc, it in f.map(lambda loc: (loc, read_json_if_there(f, loc)), earlier) if it is not None]
  if only:
    items = [(loc, it) for loc, it in items
             if f"{it['properties']['erddap-places:dataset_id']}/{it['properties']['erddap-places:variable']}" in only]
    for s in only:
      if not any(f"{it['properties']['erddap-places:dataset_id']}/{it['properties']['erddap-places:variable']}" == s
                 for _, it in items):
        raise ValueError(f"--only {s!r} matches no item in {base}")
  # a USF IMaRS re-serve of Copernicus Marine (`cmems_altimetry`, `cmems_salinity`, `cmems_biogeochem_*`) is no longer read:
  # USF dropped them on 2026-12-21 and the `copernicus:` family recomputes those series from Copernicus Marine's own stores.
  # their Items stay in the store and on the requests list, so they are skipped here and named in the summary
  items, usf = drop_usf_reserves(items)
  if not items:
    raise ValueError(f"no items in {base}")

  # places must resolve before anything is fetched or written, each under the names it is read as (the header's
  # `names`): its own, or for a legacy Item with no twin the canonical ones the index holds; an Item whose place the
  # index lists under neither is retired, a legacy Item whose twin is read is superseded (both named in the summary)
  index_path = f.cached(_child(gazetteer, "index/places_index.parquet"), "places_index", None)
  units = {loc: item_unit(it) for loc, it in items}
  pairs = {(coll, pid) for _, _, coll, pid in units.values()}
  names, carried, superseded, retired = unit_names(units.values(), listed_places(index_path, pairs | {canonical_names(*p) for p in pairs}))
  items = [(loc, it) for loc, it in items if units[loc] in names]
  if not items:
    raise ValueError(f"every item in {base} is of a place the gazetteer index no longer lists")
  pending = sorted(waiting - {f"{ds}/{var}/{canonical_place_id(pid)}" for ds, var, _, pid in names})

  datasets = {d: dataset_doc(f.read_json, gazetteer, d)
              for d in sorted({it["properties"]["erddap-places:dataset_id"] for _, it in items})}

  def load(entry: tuple[str, dict]) -> dict:
    loc, it = entry
    p = it["properties"]
    ds, var, pid = p["erddap-places:dataset_id"], p["erddap-places:variable"], p["erddap-places:place_id"]
    asset = it.get("assets", {}).get("data", {})
    path = f.cached(data_location(loc, it, stats_dir), f"{ds}/{var}/{pid.replace(':', '_')}", asset.get("file:checksum"))
    # the file is the Item's own (its place id is its key); the rows are written under the names the unit is read as
    coll, place = names[units[loc]]
    return {"loc": loc, "item": it, "dataset": ds, "variable": var, "place_id": place, "coll": coll, "path": path,
            "item_place": pid, "item_coll": item_coll(it), "carried": units[loc] in carried, "table": pq.read_table(path)}

  loaded = f.map(load, items)
  groups: dict[tuple[str, str, str], list[dict]] = defaultdict(list)
  for e in loaded:
    groups[(e["dataset"], e["variable"], e["coll"])].append(e)

  summary: dict = {"files": [], "empty": [], "partial": [], "items": len(loaded), "unknown_classes": [],
                   "retired": sorted({f"{c}/{pid}" for _, _, c, pid in retired}),
                   "superseded": sorted(f"{ds}/{var}/{pid}" for ds, var, _, pid in superseded),
                   "carried": sorted(f"{ds}/{var}/{pid}" for ds, var, _, pid in carried), "pending": pending,
                   "usf_reserves": usf}
  places_seen: set[str] = set()
  for (ds, var, coll), es in sorted(groups.items()):
    meta = datasets[ds].get("cube:variables", {}).get(var)
    if meta is None:
      raise ValueError(f"variable {var!r} is not in cube:variables of dataset {ds!r}")
    cat = bool(es[0]["item"]["properties"].get("erddap-places:categorical"))
    classes = set(meta.get("erddap-places:classes") or {})
    unit = "1" if cat else meta.get("unit")
    if unit is None:
      raise ValueError(f"variable {var!r} of dataset {ds!r} has no unit in the dataset collection")
    ind = indicator_id(ds, var, cat)
    rows: list[dict] = []
    sources: list[dict] = []
    was: list[tuple[str, str, str]] = []
    for e in sorted(es, key=lambda e: e["loc"]):
      p = e["item"]["properties"]
      # the summary names an item by its own place id (the file it is), the rows by the id they are written under
      tag = f"{ds}/{var}/{e['item_place']}"
      got = table_rows(e["table"], e["place_id"], ind, unit, cat, coll)
      if not got:
        summary["empty"].append(tag)
      else:
        places_seen.add(e["place_id"])
        if e["carried"]:
          was.append((e["place_id"], e["item_place"], e["item_coll"]))
      # an item written before the status existed has none: the collection's link then says
      if (p.get("erddap-places:status") or link_status.get(e["loc"])) == "partial":
        summary["partial"].append(tag)
      if cat and classes:
        bad = sorted({r["class"] for r in got if r["class"] not in classes})
        if bad:
          summary["unknown_classes"].append({"item": tag, "classes": bad})
      rows += got
      # `loc` is the item JSON the collection links (or the requested extra item): the STAC item of this source file,
      # a carried one's own (the legacy Item, as published)
      sources.append({"href": e["loc"], "title": p.get("title"), "updated": p.get("created"),
                      "end_datetime": p.get("end_datetime"),
                      "checksum": e["item"].get("assets", {}).get("data", {}).get("file:checksum"),
                      "item": e["loc"], "role": "data"})
    if not rows:
      continue
    # the original dataset: the same statement the manifest looks up, read from the collection already fetched
    dataset = manifest.provenance_dataset(manifest.erddap_dataset(ds, lambda _url, ds=ds: datasets[ds], gazetteer))
    # a file that holds carried statistics says so, and for a place whose outline changed since, on which outline
    method = with_outline_notes(f"{METHOD} {carried_note(was)}", {now for now, _, _ in was}) if was else METHOD
    prov = {"producer": PRODUCER, "sources": sources, "dataset": dataset,
            "source_version": f"gazetteer/stats updated {collection.get('updated')}", "method": method,
            "code": {"name": "om-indicators", "version": __version__, "commit": _commit(), "adapter": ADAPTER},
            "license": LICENSE, "created": contract.utc_now()}
    path = contract.write_values(rows, out, prov)
    summary["files"].append({"indicator": ind, "coll": coll, "path": str(path), "rows": len(rows),
                             "places": len({r["place_id"] for r in rows})})
  summary["places"] = sorted(places_seen)
  summary["seconds"] = round(_time.time() - t0, 1)
  return summary
