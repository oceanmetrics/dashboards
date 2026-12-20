# Ocean Metrics Dashboards: the published catalog

Any place × any metric × time, as values only (no geometry). Built daily by
[oceanmetrics/dashboards](https://github.com/oceanmetrics/dashboards) from what the producers publish; shown by the
app at https://oceanmetrics.io/dashboards/. This folder is https://storage.oceanmetrics.io/indicators/ (CORS open,
Range requests served).

- `indicators.json`: the manifest: every metric, its category tags (ONMS sections, NaMES themes, GOOS EOVs),
  series, method, dataset, licence, citation and the place collections it covers.
- `coverage.parquet`: place × indicator × grain: time range, periods, last value, sparkline, the default status
  and trend relative to the place's own record, how far the series goes (`through`, `through_grain`: the latest
  period with a value at any grain) and whether it has ended (`ended`: more than 365 days, 12 months, 3 years or 1
  decade before the build date, at the grain of `through`).
- `coverage/index.json` and `coverage/coll=<group>/{slim,full}.parquet`: the same table in parts, one group (the
  place's home gazetteer collection) a file: `full` has every column, `slim` the columns a Matrix cell needs. The
  index lists each group's places, row count and files, and each metric's last period and ended places. The app reads
  the slim files of the groups on display first.
- `values/indicator=<id>/coll=<gazetteer collection>/data.parquet`: the contract rows (`place_id, coll, indicator,
  time_grain, time, class, value, n, unit`), with their provenance as JSON in the Parquet metadata (`om:provenance`).

```sql
SELECT place_id, time, value
FROM read_parquet('https://storage.oceanmetrics.io/indicators/values/indicator=erddap:dhw_5km:CRW_SST:mean/coll=noaa_sanctuaries/data.parquet')
WHERE time_grain = 'year' ORDER BY place_id, time;
```

- `changes/<YYYY-MM-DD>.json` and `.parquet`: what changed in a day's build, one row per place × metric
  (`kind`: `status` when the status word changed, `new` for a first value, `period` for a later period), with the
  sentence feeds and mails use; `changes/latest.json`: when the catalog was last checked, the last day with a change and
  the last 30 change files. Schemas `changes-row` and `changes-latest` in `@oceanmetrics/catalog`.
- `feeds/`: Atom feeds of the changes: `all.xml`, `coll=<collection>.xml`, `set=<place set>.xml` and
  `place=<place id>.xml` (e.g. `feeds/place=ONMS:CINMS.xml`), listed in `feeds/index.json`. Statuses are relative to each
  place's own record, never better or worse. The National Marine Sanctuaries are the collection `noaa_sanctuaries` with ids
  `ONMS:<CODE>` since 2026-12-19 (`places` and `NMS:<CODE>` before): a file or a feed under the old names is no longer
  written.
- `producers/cmems/`: the Copernicus Marine place producer's own output (`index.json`, and `<dataset>/<variable>/<place>/`
  with `data.parquet` and `provenance.json`), for the places a maintainer accepted from a request. It is not the catalog: the
  daily build reads it into `values/`, and the catalog sync never deletes it.

Values are CC BY 4.0; credit the upstream providers as each metric's `citation` says. The folder, the manifest and the columns keep the name `indicator(s)` from the time before 2026-12-20, when the app was called Indicators; a metric is one dataset summarised over one place, through time, not a vetted indicator. Place ids are those of the
[Ocean Metrics gazetteer](https://storage.oceanmetrics.io/gazetteer/).
