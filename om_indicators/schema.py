"""the indicators app's own schemas in schema/: the manifest (`indicators`) and the coverage table (`coverage`).

the values contract and its schemas (`values-row`, `values-provenance`) are oceanmetrics/extract `om_extract.contract`
and oceanmetrics/platform `packages/catalog/schemas/`; om_indicators.contract re-exports the former.
"""
from __future__ import annotations

import json
from functools import cache
from pathlib import Path

import jsonschema
import pyarrow.parquet as pq

SCHEMA_DIR = Path(__file__).resolve().parent.parent / "schema"


@cache
def load_schema(name: str) -> dict:
  """a schema from schema/<name>.schema.json (`indicators`, `coverage`)"""
  return json.loads((SCHEMA_DIR / f"{name}.schema.json").read_text())


@cache
def _validator(name: str) -> jsonschema.protocols.Validator:
  schema = load_schema(name)
  cls = jsonschema.validators.validator_for(schema)
  cls.check_schema(schema)
  return cls(schema)


# coverage ----
def validate_coverage(path: Path | str) -> list[str]:
  """coverage.parquet: every row against schema/coverage.schema.json, unique (coll, place_id, indicator, time_grain),
  and status / trend only on rows that name a status method."""
  table = pq.read_table(path)
  v = _validator("coverage")
  errors, seen = [], set()
  for i, r in enumerate(table.to_pylist()):
    errors += [f"row {i}: {'.'.join(map(str, e.path)) or 'row'}: {e.message}" for e in v.iter_errors(r)]
    key = (r.get("coll"), r.get("place_id"), r.get("indicator"), r.get("time_grain"))
    if key in seen:
      errors.append(f"row {i}: duplicate (coll, place_id, indicator, time_grain) {key}")
    seen.add(key)
    if (r.get("status") is not None or r.get("trend") is not None) and r.get("status_method") is None:
      errors.append(f"row {i}: a status or trend without a status_method")
  return [f"{path}: {e}" for e in errors]


# coverage in parts ----
def validate_coverage_parts(catalog: Path | str) -> list[str]:
  """coverage/index.json (src/coverage/parts.ts) against coverage.parquet: format 1; every group's slim and full file
  is there, inside coverage/; a slim file has the index's columns only and a full file the table's; each file has the
  group's rows, and the groups' rows add up to the table's; every place of the table is listed once, in its group.
  a catalog without the index (built before 2026-12-20) has nothing to check."""
  root = Path(catalog)
  ix_path, cov_path = root / "coverage" / "index.json", root / "coverage.parquet"
  if not ix_path.exists():
    return []
  ix = json.loads(ix_path.read_text())
  if ix.get("format") != 1:
    return [f"{ix_path}: format {ix.get('format')!r}, expected 1"]
  errors: list[str] = []
  table = pq.read_table(cov_path) if cov_path.exists() else None
  full_cols = table.schema.names if table is not None else None
  listed: dict[str, str] = {}
  total = 0
  for g in ix.get("groups", []):
    coll = g.get("coll", "")
    for kind, cols in (("slim", ix.get("columns")), ("full", full_cols)):
      rel = g.get(kind, "")
      if rel != f"coverage/coll={coll}/{kind}.parquet":
        errors.append(f"group {coll!r}: {kind} is {rel!r}, expected coverage/coll={coll}/{kind}.parquet")
        continue
      path = root / rel
      if not path.exists():
        errors.append(f"group {coll!r}: no {rel}")
        continue
      meta = pq.read_metadata(path)
      names = pq.read_schema(path).names
      if cols is not None and names != list(cols):
        errors.append(f"{rel}: columns {names}, expected {list(cols)}")
      if meta.num_rows != g.get("rows"):
        errors.append(f"{rel}: {meta.num_rows} rows, the index says {g.get('rows')}")
    total += g.get("rows", 0)
    for p in g.get("places", []):
      if p["id"] in listed:
        errors.append(f"place {p['id']!r} is listed in {listed[p['id']]!r} and {coll!r}")
      listed[p["id"]] = coll
  if table is not None:
    if total != table.num_rows:
      errors.append(f"the groups hold {total} rows, coverage.parquet {table.num_rows}")
    places = set(table.column("place_id").to_pylist())
    if places != set(listed):
      errors.append(f"places not in the index: {sorted(places - set(listed))[:5]}; listed but not in the table: {sorted(set(listed) - places)[:5]}")
  return [f"{ix_path}: {e}" for e in errors]
