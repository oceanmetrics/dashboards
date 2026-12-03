"""the catalog workflow's change-feed step (build week 5, step 1), read from the YAML: it exists, runs after the build and
before the publish, diffs against the PUBLISHED coverage (read straight from the store through om-publish.sh, never from
the old S3 bucket), and never blocks the catalog; the publish script uploads the change files and feeds after
coverage.parquet and before indicators.json; the requests workflow writes them too. no job sets anything for AWS or
chooses the store."""
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
CATALOG = yaml.safe_load((ROOT / ".github" / "workflows" / "catalog.yml").read_text())
STEPS = CATALOG["jobs"]["catalog"]["steps"]
REQUESTS = yaml.safe_load((ROOT / ".github" / "workflows" / "requests.yml").read_text())
# the published coverage, read from the store (om_indicators/store.py -> `om-publish.sh get`) into the job's temp folder
PREV = '"$RUNNER_TEMP/published_coverage.parquet"'
GET = f"uv run python -m om_indicators.store get indicators/coverage.parquet {PREV}"
DIFF = f"npm run -s changes:build -- catalog --prev {PREV}"


def _at(pred) -> int:
  hits = [i for i, s in enumerate(STEPS) if pred(s)]
  assert len(hits) == 1, f"{len(hits)} steps match"
  return hits[0]


def test_the_change_step_runs_after_the_build_and_before_the_publish():
  build = _at(lambda s: "scripts/build_catalog.sh" in s.get("run", ""))
  changes = _at(lambda s: "changes:build" in s.get("run", ""))
  publish = _at(lambda s: "scripts/publish_catalog.sh" in s.get("run", ""))
  assert build < changes < publish


def test_the_change_step_diffs_against_the_published_coverage_and_never_blocks_the_catalog():
  step = STEPS[_at(lambda s: "changes:build" in s.get("run", ""))]
  assert step.get("continue-on-error") is True
  lines = [l.strip() for l in step["run"].splitlines()]
  # the store's own copy first, then the diff against that file: a failed read (exit 1) or a first build (exit 4) fails
  # the step before the diff, and the step never blocks the catalog
  assert lines.index(GET) + 1 == lines.index(DIFF)
  assert "http" not in step["run"], "the published coverage is not read from a host"
  assert "if" not in step, "the diff runs on every build, published or not"


def test_the_publish_uploads_changes_and_feeds_between_coverage_and_the_manifest():
  pub = (ROOT / "scripts" / "publish_catalog.sh").read_text()
  cov = pub.index('"$OUT/coverage.parquet" "$PREFIX"')
  ch = pub.index('scripts/publish_changes.sh "$OUT"')
  man = pub.index('"$OUT/indicators.json" "$PREFIX"')
  assert cov < ch < man
  assert 'if [ -f "$OUT/changes/latest.json" ]' in pub


def test_publish_changes_writes_latest_json_last_and_deletes_nothing():
  sh = (ROOT / "scripts" / "publish_changes.sh").read_text()
  lines = [l for l in sh.splitlines() if '"$P" $REALLY' in l]
  assert lines[-1].endswith('"$OUT/changes/latest.json" "$PREFIX/changes"')
  assert "--delete" not in sh and "aws s3" not in sh
  assert 'application/atom+xml; charset=utf-8' in sh
  for schema in ("changes-latest", "feeds-index"):
    assert f"om-catalog validate {schema}" in sh


def test_a_request_run_writes_the_change_files_before_its_publish():
  req = yaml.safe_load((ROOT / ".github" / "workflows" / "requests.yml").read_text())
  run = next(s for s in req["jobs"]["run"]["steps"] if s.get("name") == "rebuild and publish the catalog")["run"]
  assert run.index("scripts/build_catalog.sh") < run.index("changes:build") < run.index("scripts/publish_catalog.sh")
  assert _guarded_diff() in _flat(run)


def _flat(run: str) -> str:
  return " ".join(run.replace("\\\n", " ").split())


def _guarded_diff() -> str:
  """the read and the diff as one group whose failure is a warning, so neither a store error nor a first build stops
  the publish that follows"""
  return ("{ " + GET + " && " + DIFF + "; } "
          '|| echo "::warning::the change files were not written; recover them with scripts/backfill_changes.mjs"')


def test_every_rebuild_of_the_requests_workflow_diffs_against_the_store_s_coverage():
  runs = [s["run"] for job in ("run", "daily") for s in REQUESTS["jobs"][job]["steps"]
          if s.get("name") == "rebuild and publish the catalog"]
  assert len(runs) == 2
  for run in runs:
    flat = _flat(run)
    assert flat.count("changes:build") == 1 and _guarded_diff() in flat
    assert flat.index("scripts/build_catalog.sh") < flat.index(GET) < flat.index("scripts/publish_catalog.sh")


def test_no_job_sets_an_aws_variable_or_chooses_the_store():
  # the store is the runner's OM_STORE (set on the host by the owner); the workflows name neither it nor AWS
  for wf in (CATALOG, REQUESTS):
    for name, job in wf["jobs"].items():
      envs = [job.get("env") or {}] + [s.get("env") or {} for s in job["steps"]]
      keys = {k for e in envs for k in e}
      assert not {k for k in keys if k.startswith("AWS_") or k.startswith("OM_STORE") or k == "OM_S3_RETIRED"}, name
      for s in job["steps"]:
        run = s.get("run", "")
        assert "OM_STORE" not in run and "--only-r2" not in run and "--only-s3" not in run, (name, s.get("name"))
        assert "aws " not in run, (name, s.get("name"))


def test_the_jobs_that_read_the_store_have_the_publisher_checked_out():
  for wf, jobs in ((CATALOG, ["catalog"]), (REQUESTS, ["run", "daily"])):
    for j in jobs:
      job = wf["jobs"][j]
      assert job["env"]["OM_PUBLISH"] == "${{ github.workspace }}/.om-platform/scripts/om-publish.sh"
      co = [s for s in job["steps"] if s.get("with", {}).get("repository") == "oceanmetrics/platform"]
      assert len(co) == 1 and "ref" not in co[0]["with"], "platform main, where om-publish.sh has `get`"


def test_the_catalog_job_publishes_through_om_publish_from_a_platform_checkout():
  job = CATALOG["jobs"]["catalog"]
  assert job["env"]["OM_PUBLISH"] == "${{ github.workspace }}/.om-platform/scripts/om-publish.sh"
  co = [s for s in STEPS if s.get("with", {}).get("repository") == "oceanmetrics/platform"]
  assert len(co) == 1 and STEPS.index(co[0]) == 1 and co[0]["with"]["sparse-checkout"] == "scripts/om-publish.sh"
  assert not any("aws s3" in s.get("run", "") for s in STEPS)
