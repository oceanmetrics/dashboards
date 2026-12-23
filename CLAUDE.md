# CLAUDE.md

Guidance for Claude Code in `oceanmetrics/dashboards` (until 2026-12-20 `oceanmetrics/indicators`): **Ocean Metrics Dashboards** (the app, named Indicators and then Reports until 2026-12-20; the store folder, manifest, schema fields and hash keys keep `indicators`), any place × any metric × time.
The plan is `~/Github/bbest/notes/om/plans_todo/2026-10-19_indicator-matrix_plan.md` (§1 contract, §2 manifest,
§6 reports and status methods, §8 branding and icons; its "Decisions" sections are settled). The OBIS track is
`2026-10-19_eez-obis-exact_plan.md` (obisindicators, its own repo).

**This repo is public from its first commit.** Never commit secrets, private emails, or internal data: nothing from
`~/data/oceanmetrics/places-internal`, no Marine Regions copies, no PPOW geometry, in code or fixtures. Values tables
(no geometry) are fine; fixtures are synthetic or from public sources.

## Commands

```sh
uv sync --group dev --group brand && npm ci       # npm ci also installs @oceanmetrics/status and @oceanmetrics/catalog (the schemas python reads) from npm
uv run --group dev pytest -q                      # adapters, manifest, coverage, GOOS (must be green to commit)
uv run --group dev pytest -q tests/test_adapter_sdg.py
npm test                                          # vitest: coverage, icons, favicons, viewer (must be green)
npx vitest run src/report/spec.test.ts            # one file
npm run check                                     # svelte-check + tsc
npm run dev                                       # viewer on http://localhost:5181/ (reads catalog/)
node viewer/scripts/shoot.mjs [--only <name>]     # screenshots -> docs/shots/; look at them
node viewer/scripts/shoot.mjs --url https://oceanmetrics.io/dashboards/ --out docs/shots/live   # the deployed site
node viewer/scripts/keys.mjs [--url <site>]       # keyboard: cell -> drawer -> Esc -> focus back; place link -> the places page (new tab); the sort select (ps=below), the pager (page=2), an OBIS fold (unfold=); default matrix (metrics in rows) cell round trip, places-as-rows (#axes=p), remove button -> xp=/xi=; the order: Alt+arrow and the Move buttons, a drag, grouping off, the Order control
npm run icons:paths && npm run icons:build && npm run icons:sheet   # after any change to brand/ sources
```

The catalog build (adapters → manifest → coverage → validate) is in README.md "Commands". The icon set is published by
copying `brand/v1/icons/{om-icons.svg,icons.css,index.html}` to `oceanmetrics.github.io/static/brand/v1/icons/`
(served at https://oceanmetrics.io/brand/v1/icons/) after `npm test` is green; never change a locked glyph.

The platform packages come from npm, never from a sibling checkout: `@oceanmetrics/status` (the status methods; source in
`oceanmetrics/platform`, `packages/status`) and `@oceanmetrics/catalog` (the JSON schemas and the `om-catalog` bin) are
ordinary dependencies in `package.json`, so `npm ci` / `npm install` here picks them up. So are `@oceanmetrics/engine` (the browser engine) and `@oceanmetrics/map` (the map stack). `om_extract.schemas` finds the
values contract's schemas at `node_modules/@oceanmetrics/catalog/schemas` from the working directory, so run Python from the
repo root after `npm install` and set no `OM_SCHEMAS_DIR`. A change to a status method or a schema is made in
`oceanmetrics/platform` and released there; bump the version range here and run `npm install` to take it. The status tests
and the R cross-check of `iea-sd` (`fixtures/ecoidx/`) live there.

In a sandbox set `TMPDIR` to a writable directory or vitest cannot start. `OM_OFFLINE=1` skips tests that read the
published gazetteer over HTTP.

## Architecture

```
producer outputs (published) ──► om_indicators/adapters/*.py ──► contract.write_values() ──► catalog/values/indicator=<id>/coll=<slug>/data.parquet
config/indicators.yml + vocab + producer STAC ──► om_indicators/manifest.py ──► catalog/indicators.json
values + indicators.json ──► src/coverage/build.ts (imports @oceanmetrics/status) ──► catalog/coverage.parquet + catalog/coverage/ (parts.ts: index.json, slim/full per group)
coverage.parquet + the published one ──► src/coverage/changes.ts (@oceanmetrics/catalog/changes) ──► catalog/changes/, catalog/feeds/
indicators.json + coverage.parquet ──► viewer/ (imports @oceanmetrics/status, src/icons/)
```

- **One implementation per status method.** The method lives in `@oceanmetrics/status` (TypeScript, no DOM) in
  `oceanmetrics/platform` (`packages/status`), and nothing else computes a status, trend, sentence or alt text: not this
  repo, not Python. The coverage builder (Node) and the viewer import the package. Its tests, including the R
  cross-check of `iea-sd` against the real ecoidx `PlotTimeSeries()`, are in `platform`; a change to a method is made
  there, not here.
- **How far a series goes and whether it has ended are the coverage builder's** (`seriesThrough`, `ENDED_AFTER`, `markSeries` in
  `src/coverage/build.ts`; `--as-of` dates the rule); the viewer only reads `through`, `through_grain` and `ended`. The Matrix's first load reads
  `coverage/index.json` and the slim file of each group on display (`loadCatalog` with `want`, `groupsOf`), never the whole table; a view that needs
  every row reads `coverage.parquet` (README "Coverage in parts").
- **`src/report/` is the report spec** (layout caps and the panel budget, the URL keys, report id), shared by the viewer's Report view and the Node figure job; the selection rules and their expansion (`matchPlaces`, `expandPlaces`, `matchIndicators`, `expandIndicators`, `seriesLeads`, the `pi px ii ix` keys) are `@oceanmetrics/catalog/report` since catalog 0.5.0 (shared with the alerts Worker): import them from there, never copy them back; the tri-state trees, presets and layouts are in `viewer/src/lib/report/`, and the embed route is `viewer/embed/` + `viewer/src/embed.ts`.
- **One time cursor per page** (viewer 0.9.0): the Report (and a card embed) shares one date across its charts. The rules (the
  period a cursor stands on at each series' grain, the words) are `viewer/src/lib/cursor.ts` and nothing else computes them; the
  places page keeps a tested copy in `oceanmetrics/places` `web/src/lib/cursor.ts` (no platform package yet), so a rule changed
  here is changed there in the same week (the copy adds the place page's own rules: `pinTo`, `shownCursor`, `parseSpark`, `sayAt`).
  The page's cursor is `current.cursor` (`cursorState.svelte.ts`: set by the Report while shown and by the embed where it reads its
  hash, never through a svelte context or a `$effect.pre`, each of which adds a runtime export whose renames cost every chunk:
  "JS but map" has 0.1 kB left), pinned as the hash's `t`; the charts
  (`TimeChart`, `SmallChart`, `StackChart`) draw `CursorLayer.svelte` over themselves when there is one, which has inline styles
  only (the CSS budget). The Report's layouts must not reload values when `t` changes: ReportView passes `vocab`, `depth` and `axes`
  through deriveds of their own.
- **`iea-sd` is ported from ecoidx `PlotTimeSeries()`, not `plot_ts()`.** `plot_ts()` compares the recent mean
  itself with 1 SD rather than its departure from the long-term mean (`R/plot.R:167-168`), and its +/− captions are
  reversed. The recent window is the last `recent` rows of the series (NA rows count), the SD is the sample SD, a
  change of exactly 1 SD is not a change.
- **Places are grouped by `place_coll`** (the home gazetteer collection, written by the coverage builder from the
  gazetteer index and `layers.json`), never by the values `coll`. The values file of a cell always comes from its
  coverage row's `coll` (`valuesCollOf()`): a place with rows in two values collections is one place. **The sanctuaries are
  one collection** (Ben 2026-12-19): `noaa_sanctuaries`, ids `ONMS:<CODE>`, 18 places; the default selection is
  `DEFAULT_SPEC.places` (`SANCTUARIES_RULE`, `coll:noaa_sanctuaries`) in `src/report/spec.ts`. The collection `places` and the ids
  `NMS:<CODE>` are superseded names of the same places, and the alias is the packages' alone (`canonicalPlaceId`, `canonicalColl`,
  `canonicalRule`, `samePlaceId`, `SANCTUARIES_COLL` of `@oceanmetrics/catalog/report`; `om_extract.places` in Python): import it, never
  copy it and never write `'places'` or an `NMS:` id as the sanctuaries. Where it is applied: the hash, read and written canonical
  (`viewer/src/lib/names.ts`; `catalogNames` then puts the state into the names of a catalog built before the cut), the group titles
  and order (`groupTitle`, `groupRank` in `data.ts`), the change diff and the feeds (`src/coverage/changes.ts`: `inLaterNames`,
  `mergeRenamed`, `inFeedNames`), the adapters (`unit_names()` in `adapters/erddap_places.py`, decided per unit (dataset, variable, place), never per place:
  a legacy Item with a canonical twin is `superseded`; one without, of a place the gazetteer index holds as `ONMS:<CODE>`, is
  `carried`: read AS that place, rows written `ONMS:<CODE>` under `noaa_sanctuaries`, its own Item in `sources` and one sentence in
  `method`; under `places` only while the index does not hold the canonical place; a unit the stats collection lists as
  `erddap-places:pending` (om-extract `stats-collection` links the Items of the engine's `ONMS:` units alone) is read from the Item of
  the place's earlier id where the store still holds it, `earlier_items()`; the Copernicus producer's entries by the same
  function; OBIS merges a release's two collections into one file) and the request triage (`canonical_place`). **A sanctuary is in
  the catalog once, under one id**, whichever of its units are re-keyed: the manifest refuses values that hold a place under both ids
  (`places_under_two_ids()`). A place whose outline changed since its values were computed (Florida Keys) has one sentence in
  `om_indicators/outlines.py`, appended to the `method` of the values files that hold it (eco-indicators, OBIS, and a carried
  statistic of ours; never a unit recomputed under the `ONMS:` id). Never special-case a place or group from the marinebon API era.
  A place of a **derived** layer (`fao_high_seas`) carries `display_id` (its index `source_id`: the feature of the layer that
  draws it). **Place sets** (`config/place_sets.yml` -> the manifest's `place_sets`; the rule `set:<id>`;
  `viewer/src/lib/sets.ts`) are named lists of groups: the Matrix expands them, the Map layers them. **One selection**
  (`viewer/src/lib/selection.ts`, the Select section above the tabs) is shared by the Matrix, Map, Report and Place views: the report spec's
  own `places` and `indicators` rules, in the hash as `pi`, `px` (place ids, `coll:<slug>`, `set:<id>`; default `coll:noaa_sanctuaries`) and `ii`, `ix`
  (`*` = leads, `all`, `cat:`, `series:`, ids). The old keys (`colls`, `xp`, `xi`, `ai`, `leads`, a Map's `coll`) are read as the same selection on
  parse, and a renamed metric under its new id (`names.ts` `RENAMED_METRICS`: the 15 Copernicus Marine metrics, `erddap:cmems_*` until 2026-12-21, now `copernicus:`). Other hash keys: `q`, `vocab`, `depth`, `cell`, the Matrix's `page` (60 places a page) and `unfold` (the OBIS series opened), `axes=p`, `empty=1`, `t` (shared by every view since 2026-10-22; the Map reads it, the Report's time cursor reads and pins it, the Matrix and the Place view
  carry it), `t2` (the compare mode's second period, shared like `t`), the Map's `anom=1`, `bm=carto`, `pal`, `scale` (the layer's colour scale, chosen in its `<om-ramp>` chooser: a `grid:` layer's `place`, `dataset`, `<min>:<max>`, absent = this day; a `cmems:` layer's custom pair only), `lvl` (a `cmems:` layer's level in metres) and `layer=<kind>:<id>[:<variable>]` (the layer slot, `map/layerSlot.ts`; `grid:dhw_5km:CRW_SST`), and the order `ps pg po is ig io` (README "Matrix view"). The place picker lists every polygon
  collection of the gazetteer; the gazetteer's places are read lazily (`gazetteerPlaces.ts`), never for the default selection, and only
  through the page's one client (`gazetteerClient()`, `@oceanmetrics/places` `createClient` import()ed on first need), which the picker
  takes as its `client` (`pickerClient`): the 5 MB places index is one GET for both. Never read the index a second way (viewer 0.8.0).
- **The cards and the Matrix summary come from `@oceanmetrics/catalog`** (`/cards`; 0.3.0, shared with the places page): `cardsFor` (through `place.ts`
  `placeCard`) gives the Place view's card words, citation with the place clause and Reproduce block; `valuesUrl`, `duckdbSnippet`, `configLines`, `configHash`
  and `placeCitation` are imported wherever the viewer shows them (never copied back: the hash of a known place is pinned in `delivery.test.ts`), and the status,
  trend and method words and the status note are `@oceanmetrics/status`'s. The Matrix's summary line, header counts and status sorts read `rollups`
  (`matrix.ts`: `selectionRollups`, `statusRank`); the OBIS fold (`foldColumns`) uses the package's `STATUS_RULES`; the grid pages at `PAGE_SIZE` (60) with
  `pageRows`. A rule the viewer needs that a place's card needs too belongs in the package (platform), not here.
- **The order of places and metrics** (`src/report/order.ts`, `ReportSpec.order`) is part of the shared selection: sort key, grouping on or off and a custom id list
  per axis (`ps pg po` / `is ig io`; `po`/`io` lead with `g:<group id>` entries). One tested ordering function serves the Matrix (`selectionRows`, `groupColumns`), the Report (`buildReport`), the Map's
  table (`map/tableOrder.ts`) and the pickers; the moves (drag, Alt+arrow) are pure functions there too and `viewer/src/lib/reorder.ts` only wires them to the header cells. `lat`/`lon` (bbox
  centre, `src/coverage/centre.ts`) are the only way places are ordered by position: never recompute them elsewhere. The status sorts (`ps=above|below|recent`,
  `is=series|above|below`) read a `StatusRank` the caller makes from rollups (`usesRank`); without one they read as A-Z. The default order is left out of `report.json`.
- **The Map view** (`viewer/src/lib/map/`): every group of the selection is a layered part (`selection.ts`: a group chosen in part is
  restricted to its places); classes, legends and the table come from `classes.ts` (status and trend
  only through `@oceanmetrics/status`); reference collections (Marine Regions `mr_*`) are drawn by Marine Regions' own WMS
  (`wms.ts`: an SLD plus `ENV`, one request per tile) and never from geometry we host. The map's groups are the selection's (`place_coll ?? coll`, `pick.ts`), read from every values file that holds their places; a group's members that are not
  computed are drawn faint in a vector group, and below zoom 7 also as a small hollow circle (`paint.ts`). Several groups (a **place set**, or any selection) are
  drawn by layering them (`parts.ts`: vector and derived groups first, WMS on top, one legend and scale), a **derived**
  group as the features of its `via` layer matched by `display_id`; a click answers from the top part down. Reference
  geometry (Marine Regions) is never hosted by us, in a set as anywhere: the EEZs stay Marine Regions' own WMS. Under the places sits the **layer slot**
  (`map/layerSlot.ts` re-exports `@oceanmetrics/map`'s contract: one `LayerSlot` per hash `layer`, made by the factory of its kind, ids prefixed `slot:`, mounted under the land mask with the tiers on, else under the first part's fill: `basemapTiles.ts` `slotBefore`);
  the kinds are `grid` and, since 2026-12-20, `cmems` (Copernicus Marine's own WMTS tiles; since viewer 0.6.0 the package's `@oceanmetrics/map/cmems`, map 0.4.0, its slot and requests a lazy chunk through `cmemsLazy.ts` (never `import()` the package entry itself: the Map's chunk imports it statically too), and the package's key codec reads `cmems:` keys; the Map's wiring is `cmemsWiring.ts`: the menu of 30 layers by product, an old `grid:cmems_*` link opened as its tile equivalent (`gridToCmems`, the hash rewritten with `replace`) and the Depth select (the Map's `lvl=<metres>`, with a `cmems:` layer only; `depth=` stays the reading depth skim|swim|dive); server-drawn, so Compare, Difference and Palette are off for it, said in the UI; README "Copernicus Marine's own tiles"). `grid` (`gridKind.ts`: `gridSlot` over `@oceanmetrics/engine` `sliceSource`, one slice per place lobe of the polygon places drawn, each masked by its own place; rules in
  `gridLayer.ts`), and the engine with DuckDB-WASM (1.32.0 exact, self-hosted `?url` bundles) is one lazy chunk (`gridSource.ts`), never in the entry or the map chunk; the grid kind itself (`gridKind.ts`) is a lazy chunk too, and slices in batches: the selected place, then the places in view (`gridLayer.ts` `sliceOrder`, `GridLayerSlot.addPlaces`), never every place at once. The packages replaced the
  provisional ERDDAP WMS kind (`erddap:` links parse as `grid:`). The map runs on **MapLibre 6** (named imports only; worker chunks are `.mjs`, `vite.config.ts`) and boots on CARTO's style through
  `composeStyle(..., { dem: false })` and turns the **GEBCO tiers on at `load` by default** (Ben 2026-10-22: GEBCO goes everywhere; the tiers through `store('basemap/')`,
  `map/basemapTiles.ts`; `VITE_BASEMAP_DEM=0` or the Map's hash `bm=carto` keeps CARTO's own style); after any restyle the slots go back under the land mask (`sinkSlots`). **The `clear()` rule:** what is the basemap's is `basemapLayerIds(style)` of the style set; `clear()` removes
  every other layer and source, a click tests those that are neither the basemap's nor `isSlotLayer`, and a theme flip is `setStyle(next, { diff: true, transformStyle: carryLayers(id => !basemap.has(id)) })`.
  Never key on an id prefix such as `base-`: no CARTO layer has one. **Compare** (`map/compare.ts`, hash `t2` shared like `t`, the Map's `anom=1`): a second grid slot of the same layer at `t2`
  (`companion()` in `gridKind.ts`, ids `slot:grid@t2`) above the first, each slot cut to its side of the swipe (t2 left, t right) by a pair of custom layers that set and clear the
  WebGL scissor (`@oceanmetrics/map/compare` `placeSwipePairs`, `scissorBox`, and the handle's keys and words, since map 0.7.0, shared with the Atlas: never copy them back; one map, never a second canvas or a `setFilter` per frame); both slots on one scale (the union of their ranges), one slice per
  period (the engine's `sliceCache`, which since viewer 0.5.0 also fetches the steps either side of `t`), `t2 - t` in the engine's SQL (`gridAnomaly.ts`); `t` and `t2` are periods of the layer's grain, so erddap-places' `md` has no counterpart. `t2` may also be a year range
  (`2003-2012`): the mean per cell of its periods at the month of `t`, at most `MAX_MEAN_PERIODS` (12) slices, three at once, averaged in the engine's SQL
  (`meanRows`/`meanSql`). Build week 2's other parity rows: the cell readout (`GridSlot.cellAt`, map 0.3.1; words in `gridLayer.ts` `cellReadout`, a box
  beside the pointer and a "Cell:" legend line), the cells sliced in the legend (`cellCountLine`, `cellRows`; the mask counted per place in `gridSource.ts`),
  every ERDDAP request through `patientFetch` and a Retry on a failed slice (`GridSlot.retry()`, `problemText`), the palette (`pal=`, chosen on the
  scale, `@oceanmetrics/map/ramp`'s `<om-ramp>` in `MapLegend.svelte`, Copernicus Marine's tiles too; `GridSlot.setRamp`; the anomaly keeps `balance`), the colour scale (`scale=`, viewer 0.11.8, chosen in `<om-ramp>`'s own chooser, map 0.10.0, one control in every app: this day,
  the default and in a compare the union of both periods; `place`, the union of the records of the places drawn; `dataset`; `<min>:<max>`;
  Copernicus Marine's tiles their server's range or a custom pair, `CmemsSlot.setRange`; `map/scaleState.ts`, plain TS in the lazy `range JS` chunk,
  hands the chooser its `scale-modes`, `scale`, `scale-context`, `scale-note` from `MapLegend.svelte` and reads the ranges when it opens; the held
  domain goes to `gridKind(places, scaleHeld)` for every slot but the anomaly, `repaintScale()` on a change; disabled with the reason under `anom=1`;
  every rule, read and word is `@oceanmetrics/map/scale` and `/scale/read`, never copied here; never a separate scale picker), and `l` for compare on and off (`viewer/src/lib/keys.ts`, Help ▾ → Keyboard shortcuts; update `SHORTCUTS`
  and `keys.mjs` when a key changes). The second pass (`map_wk2b_*`): a selected place is framed with `bounds.ts` `fitPadding` (by the frame's size) over
  `placeBox` (the shortest arc over all its vertices: never a box per feature, which read PMNM as the world at zoom 1); a period outside the layer's
  record slices its last or first step (`clampStep` in `gridSlice.ts`, inside the shared slices; `stepOf`, `clampLine` in the legend); a period inside it slices the step of the layer's own record, asked at the instant the server holds it (`gridStep.ts` `pickStep` over the server's time axis, `GridSource.stepFor`: the first step in the period, which is the month on a `P1M` record and else the day; never the date as ERDDAP rounds it, which drew February for March on a record held at mid-month), and `dayOf` is that step's day; turning compare on or off pushes a
  history entry (`hash.ts` `historyStep`, App's hash effect), everything else replaces it. A hover shot is taken with `Page.captureScreenshot` (puppeteer's screenshot fires a mouseout that clears the readout).
  Every map shares one `setupMapLibre` (`map/setup.ts`); a `$effect` that makes a slot keys on strings
  (`layerKey`, the places' key), never on `view`, which is a new object on every hash change, or a new `t` remakes the slot instead of `update(t)`.
- **The pickers** (`viewer/src/lib/pick/`): one place picker and one metric picker for every view, the rules in plain
  `.ts` (`places.ts`, `placeEntries.ts`, `indicators.ts`, `indicatorsTree.ts`; `placeEntries.ts`, `indicatorsTree.ts` and
  the panels load on the first open, so keep them out of the entry). The place picker's panel is `@oceanmetrics/places-ui`'s
  `<om-place-picker>` (`PlacePanel.svelte`, viewer 0.7.0: a whole collection is one `coll:<slug>` entry, the Map's drawn
  groups marked `drawn`, place sets as checkboxes above it; its map `PickerMap.svelte` takes MapLibre from `MapCanvas.svelte`'s
  module script, never from `maplibre-gl` directly, or the bundler moves MapLibre into a shared chunk; the `picker JS` line of
  the size budget). The element sizes its map pane itself (places-ui 0.3.1: beside the table the pane's height, on a phone a
  band): tune it with `--om-place-picker-map-height` / `--om-place-picker-map-band` on the element, never a `::part(map)` rule
  (viewer 0.8.0 dropped its sticky one). Shared look-alike CSS lives once in `viewer/src/app.css` as `om-*` classes
  (gzip is per file, so a copy in every stylesheet costs): the CSS budget was met that way, not raised.
- **The top bar is `@oceanmetrics/nav`'s `<om-nav current="indicators">`** (npm dependency; Ocean Metrics instance only): the lens word, the Help `Menu`, Feedback and `ThemeToggle` go in its slot, `theme` comes from the
  viewer's resolved theme (`navAttrs()`), `changes-href` is `https://oceanmetrics.io/alerts/`. It is registered by `if (brand !== 'mbon') import('@oceanmetrics/nav/define')` in `main.ts` (a lazy chunk, 4.9 kB; a static
  import would make the MBON instance pay for it, which keeps the kit `Header`). Never copy the bar back into the viewer. Since 0.11.4 the bar's search suggests places as one types: `App.svelte` attaches `@oceanmetrics/nav/suggest` through
  `viewer/src/lib/navSuggest.ts` (lazy, after the first paint) with `pickerClient` and `placesPageHref`; that module imports nothing of the entry and reaches `@oceanmetrics/places` only by
  dynamic import (size lines `suggest JS`, `JS but map`).
- **"Watch these places" / "Watch this place"** link to `https://oceanmetrics.io/alerts/` with the report's own rules (`watchHref()`, `src/report/watch.ts`: `pi px ii ix title`, or `place=<id>` for one place and nothing else) and the Place view's
  `place=<id>` (`watchPlaceHref()`). The keys are the form's (`oceanmetrics.github.io` `static/js/alerts.js`); a change there is a change here, with its tests.
- **Statuses are statistical, never better/worse.** No ONMS colours, no ▲ ▬ ▼; glyphs `st-above|within|below`,
  `tr-up|flat|down` differ in shape, and captions say "relative to its own record".
- **The contract** is `om_extract.contract` (oceanmetrics/extract, a dependency: a git source pinned to a commit in `[tool.uv.sources]` of
  `pyproject.toml`; bump the `rev` and run `uv lock` to take a newer engine) with its schemas `values-row`
  and `values-provenance` in `platform` (`packages/catalog/schemas/`, installed here as `@oceanmetrics/catalog` from npm); `om_indicators/contract.py` only re-exports it,
  so a change to the contract, its rules or its tests is made in extract, never here. Every adapter writes through
  `contract.write_values()`, which validates rows and provenance and refuses to write on any error; contract 1.2.0
  (the `sd` column, a required `provenance.dataset`, `sources[].item` / `role`) reads a file's own `contract`, so
  published 1.1 files stay valid. `schema/` keeps only this repo's own schemas, `indicators` and `coverage`
  (`om_indicators/schema.py`: `load_schema()`, `validate_coverage()`).
- **Adapters read published outputs only** and never change a producer repo. The STAC items stay the provenance:
  each values file lists the exact items/files it read in `om:provenance.sources`.
- **Producers compute, adapters read** (`om_indicators/producers/`). The one producer is `cmems_place.py`, a thin call into
  om-extract's Copernicus Marine reader (`om_extract/readers/copernicus.py`: windows, subset, cell-centre mean, rows,
  provenance; a change to the rule is made in extract, and `tests/test_cmems_place_golden.py` holds the output folder to
  `tests/fixtures/cmems_place/` byte for byte): a maintainer
  accepts a Copernicus Marine request with the `run` label (`requests.yml`; `requests.py` marks it `approvable`, never
  `auto`: it uses a personal Copernicus Marine login) and it computes one gazetteer place (polygon fetched at run time,
  never stored; the Toolbox subset of the surface layer; the mean of the cells whose centres fall inside, as
  eco-indicators' `terra::extract`) and publishes `<dataset>/<var>/<place>/{data.parquet,provenance.json}` plus
  `index.json` under `indicators/producers/cmems/` of the public bucket. The ERDDAP path of `requests.yml` is
  `om-extract run --chunks --stats-dir` (the chunked engine and its stats item, in erddap-places' `stats/` layout); its
  upload to `gazetteer/stats/` runs only when the repository variable `OM_STATS_PUBLISH` is `publish` (`publish` since Ben
  accepted the parity criterion, ledger 2026-10-23; else a dry run with the files as an artifact) AND the compare gate
  passes (ledger 2026-10-24): `scripts/stats_unit.sh gate` reads the published file of the same unit from the storage host and
  runs `om-extract compare --allow-newer` (the criterion on the published window; the engine's days after its last date
  allowed; no published file is the first publish; the 22 units of `config/mask_changes_2026-12.tsv` may change once by the
  mask fix of om-extract 0.6.8, through `--accept-mask`, when the pinned engine has that option: README; the days of
  `config/filled_days.tsv`, a day the server came to serve later such as Coral Reef Watch's 1996-04-03, may be added inside
  the window through `--allow-filled`, and the daily dispatch's `refetch_filled` fetches their chunks again once). A Copernicus Marine
  dataset (`cmems_mod_...`) is computed by `om-extract run --cmems` from Copernicus Marine's own STAC and ARCO store, never
  through an ERDDAP (om-extract 0.7.0; its metrics are `copernicus:<dataset>:<variable>:mean`, the `copernicus` family of
  `manifest.PRODUCERS`, read by the same erddap_places adapter). The `daily` job (09:30 UTC) runs the 346 parity units of
  `scripts/parity_units.tsv` through the same script (`stats_unit.sh daily`: retry, skip and list, publish on PASS);
  the gate's rule lives in om-extract (`parity.gate()`), never here, and `tests/test_stats_unit.py` runs the script on fakes. `adapters/cmems_places.py` reads that
  folder into `values/indicator=<id>/coll=<the place's collection>/`; a (metric, collection) that eco-indicators already wrote (the sanctuaries, `coll=noaa_sanctuaries`; the producer's rows under the old `places` meet it: `owner_path()`, `entry_names()`)
  is merged **place by place** (`merge_places()`), never skipped whole: the producer's rows replace an older place's rows only if its record covers the older one at each time grain the older one has (starts no later, ends no
  earlier), else the older rows stay and the summary's `kept` says why; a place only one side has stays from that side; a place and grain never mixes two producers' rows. A different unit or product, or an older file of
  another collection (the legacy `places` id space), replaces nothing (`skipped`). The file keeps the older producer and the one dataset both state, `sources` lists both producers' items and `method` names each one's places
  (a second run gives the same file); the manifest states the dataset of the
  family's own producer when a metric has files from both. Its scientific stack is the `cmems` dependency group
  (`uv sync --group cmems`), imported inside functions, so the base install and the triage runner stay light.
- **Producers without a STAC state their dataset in `provenance.dataset`** (SDG, `eco_indicators.py` for the Copernicus
  Marine long records at a pinned eco-indicators commit, `obis.py` for the obis-h3 release's `place_exact` layer); the
  manifest prefers it for any family and cites the dataset by its own `citation` line where `PRODUCERS[fam].cite_dataset`.
  OBIS counts a record in every place that contains it: its totals across places are never summed (stated in `method`).
- **The manifest takes titles, units, providers, licences and citations from the producer's STAC**, never typed
  here. `config/indicators.yml` holds only what is ours: category tags (ONMS, NaMES, EOV), series, lead, preferred,
  kind, min_periods, status method and grain.
- **Icons: no path is typed by hand.** MDI comes from `@mdi/js` by export name (`brand/icon-map.json`), bespoke
  glyphs from `brand/glyphs.py` (primitives on the 24-px grid), EOV glyphs from `brand/eov_trace.py` (traced GOOS
  badges). All feed the generated `src/icons/icon-paths.ts`; the sprite, `icons.css` and contact sheet are built
  from it. Earlier glyphs stay byte-identical (`brand/icons.lock.json`).
  The generator writes the map as two parts that `icon-paths.ts` composes: `icon-core.ts` (every family but eov-, loaded
  up front) and `icon-paths-eov.ts` (the traced eov- paths, about 19 kB gzip, loaded the first time an eov- glyph draws:
  `src/icons/eov.svelte.ts`). Viewer code imports `src/icons/index.ts`, never `icon-paths.ts` at run time, or the eov-
  paths return to the first load.
- **GOOS badges are used unmodified** (`assets/goos-eov/`, resized to WebP only), always with "Credit: Global Ocean
  Observing System (GOOS)", never in the Ocean Metrics sprite, never with the GOOS logo.
- **Themes:** `brand/themes/mbon.css` (the kit's tokens as they are) and `oceanmetrics.css` (DESIGN.md mapped onto
  the kit's semantic tokens: teal brand, one sun action with dark ink). Hex values live only in theme and token
  files; components use semantic tokens (`@marinebon/ui` rules). Check both themes and 390 px. Floating panels (pickers, drawer, kit Menu, the full-screen side column) use `--overlay-bg|border|shadow`, never `--bg-surface`+`--border`, so they stand off the page in dark mode; the Map's globe and full-screen rules are in `viewer/src/lib/map/frame.ts` (the full-screen wrapper holds the map AND its legend; the element API where it exists, a fixed expanded box where not). New theme tokens go in the theme files (inlined in the JS), not `app.css`: the entry CSS is at its budget.

## Words

- **Dashboards** is the app (title, nav door, definition). A **metric** is one dataset summarised over one place, through time; an **indicator** is only a measure a group has vetted (UN SDG, ONMS condition report, IEA, GOOS). The **Report** view and its downloads keep their name. The app says "metric" everywhere a reader sees it.
- Machine names keep `indicator` because published files, saved links and other programs depend on them: the store folder `indicators/`, `indicators.json`, `values/indicator=<id>/`, schema fields and `$id`s, hash keys (`ii ix is ig io ind pi`), ids, localStorage keys, analytics events, exported names (`Indicator`, `IndicatorCard`, `indicatorsTree.ts`), CSS classes, config file names, the `om_indicators` package and the nav item's `id`. Issue-form labels that `requests.py` parses (`Indicator`) stay too. Never rename them to match the words.
- Cards' sentences come from `@oceanmetrics/catalog`; until its next release a few still say "indicator" (do not copy them here).

## Conventions

2-space indent, snake_case in Python, camelCase in TypeScript, lowercase comments, `----` section headings in long
files. One test per rule with a small synthetic fixture asserting exact output; a bug fix adds a named regression
test. pytest and vitest must both be green before every commit. The `log` skill records milestones in
`~/Github/bbest/notes/om/`.
