"""the authoritative read of what is published: one object straight from the store, through the one publisher.

a build that diffs or merges against what it last published (the coverage the change feed is diffed against, the
requested-items list a run adds to) reads the store itself and not a host in front of it: `om-publish.sh get <key>`
(oceanmetrics/platform `scripts/om-publish.sh`: the publisher's own credentials, no cache, R2 unless OM_STORE says s3;
this module sets nothing about the store). public inputs that are not diffed (a producer's files, the gazetteer) are
read over https from the storage host instead (`om_extract.storage.storage_url`).

  get(key)            the stored bytes of one object
  get(key, dest)      the object written to `dest` (a file path), which is returned
  read(loc)           `get` of a `store:<key>` location (what a command-line default names)
  NotPublished        the store holds no such object (om-publish exit 4): not published yet, the caller says what then
  StoreError          anything else (no publisher, no credentials, the network): the build stops. never a reason to
                      read a cached or older copy from somewhere else

  python -m om_indicators.store get <key> [<dest>]    exit 0, 4 (not published yet) or 1; without <dest> the bytes go
                                                      to stdout
"""
from __future__ import annotations

import argparse
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Callable

from om_indicators.publish import om_publish_path

#: a location that names an object of the store by its key, e.g. `store:indicators/requests/items.json`
SCHEME = "store:"
#: om-publish.sh's exit code for `get` of a key the store does not hold
NOT_PUBLISHED = 4


class NotPublished(LookupError):
  """the store holds no object at this key: it is not published (yet)"""


class StoreError(RuntimeError):
  """the store could not be read (not the same as an absent object)"""


def is_store(loc: str) -> bool:
  return str(loc).startswith(SCHEME)


def key_of(loc: str) -> str:
  """the key of a `store:<key>` location"""
  key = str(loc)[len(SCHEME):] if is_store(loc) else ""
  if not key or key.startswith("/") or key.endswith("/"):
    raise ValueError(f"not a store location (store:<key>): {loc!r}")
  return key


def get(key: str, dest: Path | str | None = None, run: Callable = subprocess.run, publisher: str | None = None):
  """the object `key` as the store holds it now: its bytes, or with `dest` the file written there (returned as a Path).
  raises NotPublished when the store has no such object and StoreError on any other failure."""
  try:
    p = publisher or om_publish_path()
  except FileNotFoundError as e:
    raise StoreError(f"cannot read {key} from the store: {e}") from e
  with tempfile.TemporaryDirectory(prefix="om-store-") as tmp:
    # always to a file of our own first: a failed read leaves nothing at `dest`
    got = Path(tmp) / "object"
    try:
      r = run([p, "get", key, str(got)], capture_output=True, text=True)
    except OSError as e:
      raise StoreError(f"cannot read {key} from the store: {p}: {e}") from e
    if r.returncode == NOT_PUBLISHED:
      raise NotPublished(f"not published: {key} ({p} get: exit {NOT_PUBLISHED})")
    if r.returncode != 0 or not got.is_file():
      why = (r.stderr or "").strip().splitlines()[-3:]
      raise StoreError(f"cannot read {key} from the store: {p} get exited {r.returncode}"
                       + (": " + " | ".join(why) if why else ""))
    data = got.read_bytes()
  if dest is None:
    return data
  dest = Path(dest)
  dest.parent.mkdir(parents=True, exist_ok=True)
  tmp_dest = dest.with_name(dest.name + ".part")
  tmp_dest.write_bytes(data)
  tmp_dest.replace(dest)
  return dest


def read(loc: str, **kw) -> bytes:
  """the bytes of a `store:<key>` location"""
  return get(key_of(loc), **kw)


def main(argv: list[str] | None = None) -> int:
  ap = argparse.ArgumentParser(prog="python -m om_indicators.store", description="read one published object straight from the store")
  sub = ap.add_subparsers(dest="cmd", required=True)
  g = sub.add_parser("get", help="one object to a file, or to stdout; exit 4 when it is not published yet")
  g.add_argument("key", help="the object's key from the bucket root, like indicators/coverage.parquet")
  g.add_argument("dest", nargs="?", type=Path, help="the file to write (default: stdout)")
  a = ap.parse_args(argv)
  try:
    out = get(a.key, a.dest)
  except NotPublished as e:
    print(e, file=sys.stderr)
    return NOT_PUBLISHED
  except StoreError as e:
    print(f"error: {e}", file=sys.stderr)
    return 1
  if a.dest is None:
    sys.stdout.buffer.write(out)
  else:
    print(f"{a.key} -> {out} ({out.stat().st_size} B, from the store)", file=sys.stderr)
  return 0


if __name__ == "__main__":
  sys.exit(main())
