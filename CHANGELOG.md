# Changelog

Ocean Metrics Dashboards (`oceanmetrics/dashboards`): the catalog builders (Python, `om-indicators`) and the viewer
(`package.json`), versioned together. The catalog itself is versioned by its manifest (`indicators.json` `version`).

## 0.2.0 (2026-12-20)

- **A daily metric is one day behind its source.** The erddap-places adapter writes `day` rows for a daily record (a step of
  one day or less): the last 365 days, each day's area-weighted value as published (with its cell SD; class shares for a
  categorical one), so the last row is the source's last day. Month and year rows stay complete periods only. The Place
  view's cards offer the days next to the months.
- **Data through.** Every coverage row carries `through` and `through_grain`: the latest period with a value at any grain of
  that place and metric. A Matrix cell says "data through 2026-12-18" as its tooltip and in its accessible name; a card
  after its unit; the drawer after the span of record.
- **Ended series.** Coverage marks a series `ended` when its `through` is more than 365 days, 12 months, 3 years or 1 decade
  (at the grain of `through`) before the build date (`coverage:build --as-of`, default today). Cells say "· ended", the
  metric picker tags an ended metric, and the Matrix leaves out a metric whose series have ended at every place on display
  with a value, unless "Show metrics without values here" is on or the metric was named by hand.
- **Coverage in parts.** The coverage builder also writes `coverage/index.json` and, per group, `coverage/coll=<group>/slim.parquet`
  and `full.parquet`; `publish_catalog.sh` publishes them and `om-ind validate` checks them against the table. The Matrix's
  first load reads the index and the slim files of the groups on display instead of the whole table: 622 kB instead of
  2,460 kB for the default Matrix. A catalog without the parts is read whole, as before.
- `viewer/scripts/first-load.mjs` measures the bytes of the first load from a built viewer and a catalog folder.
- The budget of all JS except the map chunk is 216 kB (was 214).

## 0.1.0

- The catalog builders, the Matrix, Map, Report, Place and Embed views, as deployed until 2026-12-20.
