"""no executed code reads or writes the old S3 bucket (the bucket is frozen, then deleted: R2 is the only store).

every tracked file that is not a test, a doc or a lock file is scanned for the S3 hosts, the bucket's name, an `s3://`
url and the aws cli's S3 commands. the bucket is reached through oceanmetrics/platform scripts/om-publish.sh alone
(writes, and the authoritative reads of om_indicators/store.py) and read publicly at the storage host
(`om_extract.storage.storage_url`, `src/storage.ts`). a reference that must remain is in ALLOWED with its reason and
the exact number of lines it may take, so a new one in the same file still fails."""
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# what names S3: a host of the bucket (path-style or virtual-hosted), the bucket itself, an s3:// url, `aws s3 ...` and
# `aws s3api ...` however the command is spelled (a shell line, an argument list)
# (the cli is matched in lower case, as a command is typed: the words "AWS" and "S3" in a comment are not a call)
S3 = re.compile(r"(?i:amazonaws\.com|oceanmetrics\.io-public|s3://)|\baws\b.{0,40}?\bs3(api)?\b|\bs3api\b")

# path -> (matching lines allowed, why the reference remains)
ALLOWED = {
  "scripts/stats_unit.sh": (
    3, "REF_VERSION, a maintainer's manual test of the compare gate against an S3 object VERSION id (requests.yml "
       "`reference_version`; it never publishes). R2 keeps no object versions, so it has no counterpart: it works "
       "until the bucket is deleted and goes with it"),
  "scripts/backfill_changes.mjs": (
    5, "the change-feed backfill, run by hand: it diffs the S3 object VERSIONS of coverage.parquet, history that only "
       "the old bucket holds. the copies since the R2 writes are under indicators/_history/<date>/; a backfill from "
       "those is a rewrite to do before the bucket is deleted"),
  "viewer/seed/template.html": (
    1, "a citation of OBIS's own open-data bucket (s3://obis-open-data/), not the Ocean Metrics store"),
}

DOCS = (".md",)
LOCKS = {"package-lock.json", "uv.lock"}


def is_executed(path: str) -> bool:
  """tracked files that run or configure a run: not tests (tests/, *.test.*, fixtures), not docs (*.md, docs/), not locks"""
  p = Path(path)
  if p.name in LOCKS or p.suffix in DOCS or p.parts[0] in ("tests", "docs"):
    return False
  return ".test." not in p.name and "fixtures" not in p.parts


def tracked() -> list[str]:
  out = subprocess.run(["git", "ls-files", "-z"], cwd=ROOT, capture_output=True, text=True, check=True).stdout
  return [f for f in out.split("\0") if f]


def hits() -> dict[str, list[str]]:
  found: dict[str, list[str]] = {}
  for f in tracked():
    if not is_executed(f) or not (ROOT / f).is_file():
      continue
    try:
      text = (ROOT / f).read_text(encoding="utf-8")
    except UnicodeDecodeError:
      continue                     # an image, a font
    lines = [f"{i}: {l.strip()[:160]}" for i, l in enumerate(text.splitlines(), 1) if S3.search(l)]
    if lines:
      found[f] = lines
  return found


def test_the_pattern_names_every_way_the_bucket_was_reached():
  for line in ("https://s3.us-east-1.amazonaws.com/oceanmetrics.io-public/indicators/coverage.parquet",
               "https://oceanmetrics.io-public.s3.amazonaws.com/x", "BUCKET=oceanmetrics.io-public",
               "aws s3 cp a s3://bucket/a", "aws s3 sync . s3://b/", "aws s3api get-object --bucket b",
               "aws --region us-east-1 s3 ls", "aws('s3api', 'list-object-versions')", '["aws", "s3api", "list-objects-v2"]'):
    assert S3.search(line), line
  for line in ("https://storage.oceanmetrics.io/indicators/coverage.parquet", "both stores, R2 then S3",
               '"$OM_PUBLISH" get indicators/coverage.parquet', "an S3 version id", "paws3", "rows3 = draws3(x)",
               "the host's AWS profile writes S3"):
    assert not S3.search(line), line


def test_tests_docs_and_locks_are_not_scanned_and_code_is():
  for f in ("tests/test_store.py", "README.md", "scripts/bucket_README.md", "docs/paper/x.qmd", "uv.lock",
            "viewer/src/lib/map/pick.test.ts", "tests/fixtures/a.json"):
    assert not is_executed(f), f
  for f in (".github/workflows/catalog.yml", "scripts/build_catalog.sh", "om_indicators/requests.py", "package.json",
            "viewer/src/lib/data.ts", "src/coverage/changes.ts", "viewer/seed/src/obis_mock.py", ".gitignore"):
    assert is_executed(f), f


def test_no_executed_code_names_the_s3_bucket_or_calls_aws_s3():
  found = hits()
  new = {f: ls for f, ls in found.items() if f not in ALLOWED}
  assert not new, "S3 is retired: read the store with om_indicators/store.py or the storage host over https\n" + \
    "\n".join(f"{f}:{l}" for f, ls in new.items() for l in ls)


def test_an_allowed_file_keeps_exactly_the_references_its_reason_covers():
  found = hits()
  for f, (n, why) in ALLOWED.items():
    assert why.strip() and len(why) > 40, f"{f}: an allowed reference states its reason"
    assert len(found.get(f, [])) == n, f"{f}: {len(found.get(f, []))} matching lines, {n} allowed ({why})\n" + \
      "\n".join(found.get(f, []))
