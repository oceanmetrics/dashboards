"""om_indicators/store.py, the authoritative read of what is published, against a fake om-publish on PATH (platform
scripts/om-publish.sh `get <key> <dest>`: 0 and the file when the store holds the key, 4 when it does not, 1 when the
store cannot be read): found, not published yet, an error, and the callers' rule for each (the requested-items list is
empty when it is not published yet; an error is never read as "nothing there")."""
import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

from om_indicators import requests as rq
from om_indicators import store
from om_indicators.adapters import erddap_places as ep

ROOT = Path(__file__).resolve().parent.parent

# a fake om-publish: the store is the folder FAKE_STORE (a key is a path under it), every call is logged, FAKE_FAIL
# makes every read fail as a store that cannot be reached does
FAKE = r'''#!/usr/bin/env python3
import json, os, shutil, sys
a = sys.argv[1:]
open(os.environ["OM_PUBLISH_LOG"], "a").write(json.dumps(a) + "\n")
if a[:1] != ["get"] or len(a) != 3:
  sys.exit("om-publish (fake): only `get <key> <dest>` is expected, got " + repr(a))
if os.environ.get("FAKE_FAIL"):
  print("om-publish get: could not read r2:bucket/" + a[1], file=sys.stderr)
  sys.exit(1)
src = os.path.join(os.environ["FAKE_STORE"], a[1])
if not os.path.isfile(src):
  print("om-publish get: no object " + a[1] + " in r2:bucket", file=sys.stderr)
  sys.exit(4)
shutil.copyfile(src, a[2])
'''


@pytest.fixture
def fake(tmp_path, monkeypatch):
  """a fake om-publish on PATH, named by OM_PUBLISH as the workflows name the real one; returns (store folder, log)"""
  bin_ = tmp_path / "bin"
  bin_.mkdir()
  exe = bin_ / "om-publish"
  exe.write_text(FAKE.replace("#!/usr/bin/env python3", f"#!{sys.executable}"))
  exe.chmod(0o755)
  held = tmp_path / "held"
  (held / "indicators" / "requests").mkdir(parents=True)
  log = tmp_path / "calls.jsonl"
  log.write_text("")
  monkeypatch.setenv("PATH", f"{bin_}{os.pathsep}{os.environ['PATH']}")
  monkeypatch.setenv("OM_PUBLISH", str(exe))
  monkeypatch.setenv("OM_PUBLISH_LOG", str(log))
  monkeypatch.setenv("FAKE_STORE", str(held))
  monkeypatch.delenv("FAKE_FAIL", raising=False)
  return held, log


def calls(log: Path) -> list[list[str]]:
  return [json.loads(l) for l in log.read_text().splitlines()]


# get ----
def test_get_returns_the_stored_bytes_and_asks_the_publisher_for_that_key_alone(fake):
  held, log = fake
  (held / "indicators" / "coverage.parquet").write_bytes(b"PAR1\x00stored")
  assert store.get("indicators/coverage.parquet") == b"PAR1\x00stored"
  (c,) = calls(log)
  assert c[:2] == ["get", "indicators/coverage.parquet"] and len(c) == 3, "one `get <key> <dest>`, no store option"


def test_get_to_a_file_writes_it_whole_and_returns_the_path(fake, tmp_path):
  held, _ = fake
  (held / "indicators" / "coverage.parquet").write_bytes(b"PAR1")
  dest = tmp_path / "out" / "published_coverage.parquet"
  assert store.get("indicators/coverage.parquet", dest) == dest
  assert dest.read_bytes() == b"PAR1" and [p.name for p in dest.parent.iterdir()] == ["published_coverage.parquet"]


def test_a_key_the_store_does_not_hold_is_not_published_and_writes_nothing(fake, tmp_path):
  dest = tmp_path / "published_coverage.parquet"
  with pytest.raises(store.NotPublished, match="indicators/coverage.parquet"):
    store.get("indicators/coverage.parquet", dest)
  assert not dest.exists()


def test_any_other_failure_is_a_store_error_never_not_published(fake, tmp_path, monkeypatch):
  held, _ = fake
  (held / "indicators" / "coverage.parquet").write_bytes(b"PAR1")
  monkeypatch.setenv("FAKE_FAIL", "1")
  dest = tmp_path / "published_coverage.parquet"
  with pytest.raises(store.StoreError, match=r"exited 1: om-publish get: could not read r2:bucket/indicators/coverage.parquet"):
    store.get("indicators/coverage.parquet", dest)
  assert not dest.exists()
  assert not issubclass(store.StoreError, store.NotPublished) and not issubclass(store.NotPublished, store.StoreError)


def test_a_missing_publisher_is_a_store_error(fake, monkeypatch, tmp_path):
  monkeypatch.setenv("OM_PUBLISH", str(tmp_path / "no-such-om-publish.sh"))
  with pytest.raises(store.StoreError, match="om-publish.sh not found"):
    store.get("indicators/coverage.parquet")


def test_a_publisher_that_exits_0_without_the_file_is_a_store_error(fake):
  ok = lambda cmd, **kw: subprocess.CompletedProcess(cmd, 0, "", "")
  with pytest.raises(store.StoreError, match="exited 0"):
    store.get("indicators/coverage.parquet", run=ok)


def test_store_locations_name_a_key():
  assert store.is_store("store:indicators/requests/items.json") and not store.is_store("https://x/items.json")
  assert store.key_of("store:indicators/requests/items.json") == "indicators/requests/items.json"
  for bad in ("indicators/requests/items.json", "store:", "store:/indicators/x.json", "store:indicators/"):
    with pytest.raises(ValueError, match="not a store location"):
      store.key_of(bad)


# the command line (what the workflows run before the change feed's diff) ----
def cli(*args: str) -> subprocess.CompletedProcess:
  return subprocess.run([sys.executable, "-m", "om_indicators.store", *args], cwd=ROOT, capture_output=True)


def test_cli_get_writes_the_file_and_exits_0(fake, tmp_path):
  held, _ = fake
  (held / "indicators" / "coverage.parquet").write_bytes(b"PAR1")
  dest = tmp_path / "published_coverage.parquet"
  r = cli("get", "indicators/coverage.parquet", str(dest))
  assert r.returncode == 0 and dest.read_bytes() == b"PAR1" and r.stdout == b""
  assert cli("get", "indicators/coverage.parquet").stdout == b"PAR1"


def test_cli_get_exits_4_when_the_key_is_not_published_yet(fake, tmp_path):
  dest = tmp_path / "published_coverage.parquet"
  r = cli("get", "indicators/coverage.parquet", str(dest))
  assert r.returncode == 4 and b"not published: indicators/coverage.parquet" in r.stderr and not dest.exists()


def test_cli_get_exits_1_and_says_why_when_the_store_cannot_be_read(fake, tmp_path, monkeypatch):
  monkeypatch.setenv("FAKE_FAIL", "1")
  dest = tmp_path / "published_coverage.parquet"
  r = cli("get", "indicators/coverage.parquet", str(dest))
  assert r.returncode == 1 and b"error: cannot read indicators/coverage.parquet from the store" in r.stderr
  assert not dest.exists() and r.stdout == b""


# the requested-items list: merged into, so read from the store ----
def test_the_requested_items_list_is_read_from_the_store(fake):
  held, log = fake
  (held / "indicators" / "requests" / "items.json").write_text(json.dumps(["items/ds_sst_NERRS-WEL.json"]))
  assert ep.read_extra_items("store:indicators/requests/items.json") == ["items/ds_sst_NERRS-WEL.json"]
  assert calls(log)[0][:2] == ["get", "indicators/requests/items.json"]


def test_a_requested_items_list_not_published_yet_is_empty(fake):
  assert ep.read_extra_items("store:indicators/requests/items.json") == []


def test_a_store_that_cannot_be_read_is_never_an_empty_requested_items_list(fake, monkeypatch):
  # regression guard: an empty list here would publish the list without the items already on it
  held, _ = fake
  (held / "indicators" / "requests" / "items.json").write_text(json.dumps(["items/a.json"]))
  monkeypatch.setenv("FAKE_FAIL", "1")
  with pytest.raises(store.StoreError):
    ep.read_extra_items("store:indicators/requests/items.json")


def test_add_item_adds_to_the_list_the_store_holds_by_default(fake, tmp_path):
  held, log = fake
  (held / "indicators" / "requests" / "items.json").write_text(json.dumps(["items/ds_sst_NERRS-WEL.json"]))
  job = tmp_path / "job.json"
  job.write_text(json.dumps({"place": "ONMS:CINMS", "coll": "noaa_sanctuaries", "dataset": "dhw_5km", "variable": "CRW_SST",
                             "indicator": "erddap:dhw_5km:CRW_SST:mean"}))
  out = tmp_path / "requested_items.json"
  assert rq.main(["add-item", str(job), "--out", str(out)]) == 0
  assert json.loads(out.read_text()) == ["items/dhw_5km_CRW_SST_ONMS-CINMS.json", "items/ds_sst_NERRS-WEL.json"]
  assert calls(log) == [["get", "indicators/requests/items.json", calls(log)[0][2]]]


def test_add_item_stops_when_the_store_cannot_be_read(fake, tmp_path, monkeypatch):
  monkeypatch.setenv("FAKE_FAIL", "1")
  job = tmp_path / "job.json"
  job.write_text(json.dumps({"place": "ONMS:CINMS", "coll": "noaa_sanctuaries", "dataset": "dhw_5km", "variable": "CRW_SST",
                             "indicator": "erddap:dhw_5km:CRW_SST:mean"}))
  out = tmp_path / "requested_items.json"
  with pytest.raises(store.StoreError):
    rq.main(["add-item", str(job), "--out", str(out)])
  assert not out.exists()


def test_the_build_reads_the_requested_items_from_the_store_unless_told_otherwise():
  sh = (ROOT / "scripts" / "build_catalog.sh").read_text()
  assert '--extra-items "${REQUESTED_ITEMS:-store:indicators/requests/items.json}"' in sh
  assert rq.REQUESTED_ITEMS == "store:indicators/requests/items.json"
