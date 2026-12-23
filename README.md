# Ocean Metrics Dashboards (`oceanmetrics/dashboards`)

**Dashboards** (https://oceanmetrics.io/dashboards/; named Indicators, then Reports, until 2026-12-20; this repo was `oceanmetrics/indicators`) is a place where you can create a custom dashboard of places and metrics: choose them once, then see them together as a matrix, a map or a report you can save, share, embed and watch for changes. One place and everything measured there is its page in [Places](https://oceanmetrics.io/places/).

## Words

A **metric** is one dataset summarised over one place, through time (sea surface temperature in Florida Keys, monthly mean). An **indicator** is only a measure a group has vetted, which may combine datasets, calculations and reference points; a metric is not one. The app says Dashboards and metric. The **Report** view and its downloads keep their name. UN SDG indicators, ONMS condition report sections, EOV and NaMES names, and the repositories `eco-indicators` and `obisindicators` keep the word indicator because it is theirs. The machine names still say `indicator`: the store folder `https://storage.oceanmetrics.io/indicators/`, `indicators.json`, `values/indicator=<id>/`, the schema fields, the hash keys (`ii`, `ix`, `is`, `ig`, `io`, `ind`), ids, and the `om_indicators` package, because published files, saved links and other programs depend on them.

Any place, any metric, over time. A **value contract** shared by every producer of place-based ocean metrics,
a **manifest** of what exists, a **coverage** table of what has been computed where (with a default status and trend),
and a **viewer** that shows the matrix of places × metrics. Places come from the
[Ocean Metrics gazetteer](https://oceanmetrics.io/places/) (`place_id`); values come from the producers that already
compute them:

| producer | metrics | places | adapter |
|---|---|---|---|
| [erddap-places](https://github.com/oceanmetrics/erddap-places) precomputed stats | ERDDAP grids: SST, bleaching alerts, chlorophyll, pH, O₂, nutrients, NPP, precipitation, Seascapes ... | NOAA sanctuaries (gazetteer collection `noaa_sanctuaries`) and requested places | `om_indicators/adapters/erddap_places.py`: daily → day rows (the last 365 days of a daily record, each as published, so the last row is the source's last day), complete month and year rows. A statistic still published under a sanctuary's earlier id (`NMS:<CODE>` in `places`: its dataset's server no longer serves it, so it cannot be recomputed yet) is read as the same place, `ONMS:<CODE>`, once the gazetteer index holds it (whether the stats collection still links its Item or lists the unit as pending), and the file's `method` says so (for Florida Keys also that it is on the outline from before the 2025 expansion); the `ONMS:` statistic of the same dataset and variable replaces it when there is one. A sanctuary is in the catalog under one id |
| `oceanmetrics/places` `proto/eez_indicators` | UN SDG 14 series (14.5.1, 14.1.1, 14.6.1) | Marine Regions EEZs (`mr_eez`) | `om_indicators/adapters/sdg.py`: latest year |
| [noaa-onms/eco-indicators](https://github.com/noaa-onms/eco-indicators) | Copernicus Marine long records (1993- physics, 1997- ocean colour and plankton types) | NOAA sanctuaries (`noaa_sanctuaries`) | `om_indicators/adapters/eco_indicators.py`: monthly means → month and year rows |
| `om_indicators/producers/cmems_place.py` (this repo; run by a maintainer on a request; the computation is om-extract's Copernicus Marine reader, `om_extract/readers/copernicus.py`) | The same Copernicus Marine products, for one place at a time: surface-layer monthly means | Any gazetteer place whose polygon can be fetched (vector collections, the Marine Regions EEZs), e.g. the Albanian EEZ | `om_indicators/adapters/cmems_places.py`: the producer's published folder → month and year rows |
| [obisindicators](https://github.com/marinebon/obisindicators) `obis-h3` release | OBIS records, richness, Shannon, Simpson, ES(50), Hill, Berger-Parker, density, by year, decade and EOV | Marine Regions EEZs, the high seas and the high seas by FAO major fishing area (`mr_eez`, `mr_high_seas`, `fao_high_seas`) | `om_indicators/adapters/obis.py`: exact point-in-polygon metrics |

The values are derived tables (no geometry). Code is MIT; values are CC BY 4.0 with the upstream credit carried in
the manifest.

## The contract

One row per (place, metric, period), in `values/indicator=<id>/coll=<slug>/data.parquet`, with the file's
provenance as JSON in its Parquet key-value metadata under `om:provenance`. The contract (1.2.0: the columns, the
provenance fields, what changed from 1.1 and why 1.1 files stay valid) is documented in
[oceanmetrics/extract](https://github.com/oceanmetrics/extract) README "Contract". The validator, writer and reader are
`om_extract.contract` (every adapter calls `contract.write_values()`; `om_indicators/contract.py` re-exports it); the
schemas are `values-row` and `values-provenance` in [oceanmetrics/platform](https://github.com/oceanmetrics/platform)
`packages/catalog/schemas/`. Until extract's next release the dependency is a git source
(`[tool.uv.sources]` in `pyproject.toml`), and the schemas resolve from `node_modules/@oceanmetrics/catalog/schemas`
(the npm package `@oceanmetrics/catalog`, installed by `npm install`; no environment variable is needed).

```sql
-- every SST value for every sanctuary, straight from the bucket (published daily)
SELECT place_id, time, value FROM read_parquet(
  'https://storage.oceanmetrics.io/indicators/values/indicator=erddap:dhw_5km:CRW_SST:mean/coll=noaa_sanctuaries/data.parquet')
WHERE time_grain = 'year' ORDER BY place_id, time;
```

## Layout

| path | language | what |
|---|---|---|
| `schema/` | JSON Schema | the manifest (`indicators`) and `coverage` (`om_indicators/schema.py`); the values contract's schemas are in `platform` |
| `config/` | YAML | `indicators.yml` (categories, series, lead, preferred, kind, min_periods), the vocabularies, and `place_sets.yml` (named lists of place groups: the manifest's `place_sets`) |
| `om_indicators/` | Python (uv) | producer adapters (writing through `om_extract.contract`), manifest builder, coverage check, CLI `om-ind` |
| `tests/` | pytest | one test per rule, exact-row fixtures |
| `src/coverage/` | TypeScript (Node) | values → `coverage.parquet`; `changes.ts`: the change files and Atom feeds (`@oceanmetrics/catalog/changes`) |
| `@oceanmetrics/status` | TypeScript (package) | the status methods (`iea-sd`, `names-pct`, `values`): the **only** implementation, used by the coverage builder and the viewer. It lives in https://github.com/oceanmetrics/platform (`packages/status`, with its tests and the R cross-check against ecoidx) and comes from npm: `npm install` here picks it up, and a change to a status method is made in `oceanmetrics/platform` and released there, then taken here by bumping the version range |
| `brand/` | Python, Node | icon pipeline (MDI by export name + generated glyphs + traced GOOS EOV glyphs), themes, favicons |
| `assets/goos-eov/` | PNG, WebP | the GOOS EOV badges, unmodified (see its `SOURCE.md`) |
| `viewer/` | Svelte 5 + Vite | the Matrix view on `indicators.json` + `coverage.parquet`, with `@marinebon/ui`; one selection (the Select section: places, metrics) shared by the Matrix, Map and Report views; places as rows with `#axes=p`, remove places or metrics with the x on a header (`px=`, `ix=`) and tick them back in a picker |
| `catalog/` | (git-ignored) | build output, published to `indicators/` of the bucket (both stores, `om-publish.sh`) |

## Commands

```sh
uv sync --group dev --group brand && npm ci   # npm ci also installs @oceanmetrics/status and @oceanmetrics/catalog (the schemas python reads) from npm
uv sync --group dev --group cmems            # the cmems group (Copernicus Marine Toolbox, xarray, shapely, NetCDF backends) is only for the place producer and its tests
uv run --group dev pytest -q                 # adapters, manifest, coverage, GOOS badges and traced glyphs
npm test                                     # coverage, icons, favicons, viewer (the status tests are in oceanmetrics/platform)
npm run check                                # svelte-check + tsc

# compute one place of a Copernicus Marine metric (a maintainer, on the Mac mini; see "Requests")
uv run --group cmems python -m om_indicators.producers.cmems_place --place MRGID:5670 --coll mr_eez --indicator cmems:cmems_mod_glo_bgc_my_0.25deg_P1M-m:no3:mean [--check] [--publish]

# build the catalog from what the producers have published
uv run om-ind erddap-places --out catalog    # gazetteer/stats -> the last 365 days of a daily record, complete month and year rows
uv run om-ind sdg --values ../places/proto/eez_indicators/data/values.json --out catalog
uv run om-ind eco-indicators --out catalog   # noaa-onms/eco-indicators at the latest commit of data/copernicus.csv (--ref <sha> pins one)
uv run om-ind cmems-places --out catalog     # places a maintainer accepted from a request (the Copernicus Marine place producer's published folder)
uv run om-ind obis --out catalog             # the latest obis-h3 release's place_exact layer (--release v20261012 pins one)
uv run om-ind manifest --out catalog         # catalog/indicators.json
npm run coverage:build -- catalog            # catalog/coverage.parquet and catalog/coverage/ (statuses from `@oceanmetrics/status`; place_coll from the gazetteer index, see `--gazetteer-index`, `--layers`; `--as-of YYYY-MM-DD` dates the ended rule, default today)
uv run om-ind validate catalog               # every values file, coverage.parquet and coverage/index.json against the schemas
node viewer/scripts/first-load.mjs --catalog catalog [--mbps 10]   # the bytes of the Matrix's first load from a built viewer and a catalog folder (README "Coverage in parts")
npm run changes:build -- catalog             # catalog/changes/<date>.{json,parquet}, changes/latest.json, feeds/*.xml: the build against the published coverage (--prev, --published <url|folder|none>, --date)
node --experimental-strip-types scripts/backfill_changes.mjs [out] [--publish]   # the past change files from the old S3 bucket's coverage.parquet versions (AWS profile; only while that bucket exists)

npm run dev                                  # the viewer on http://localhost:5181/, reading catalog/
node viewer/scripts/shoot.mjs                # screenshots -> docs/shots/ (both themes, both brands, 390 px)

# brand: icons and favicons (no path or colour typed by hand)
uv run --group brand brand/eov_trace.py --task all   # GOOS badges -> WebP, traced eov- glyphs, review sheet
python3 brand/glyphs.py                      # bespoke glyphs from primitives -> brand/glyphs/bespoke.json
npm run icons:paths && npm run icons:build   # src/icons/icon-paths.ts; brand/v1/icons/{om-icons.svg, icons.css, index.html}
npm run icons:sheet                          # contact sheet screenshots -> docs/shots/icons_*.png
node brand/build-favicons.mjs                # brand/favicons/{oceanmetrics,mbon}/ incl. head.html to paste verbatim
```

## Matrix view

Metrics are the rows and places the columns. Places are grouped by their **home gazetteer collection** (`place_coll` in
`coverage.parquet`: the first of the place's collections in the gazetteer's `layers.json` order, else the values `coll`;
build flags `--gazetteer-index <file|URL|none>` and `--layers <file|URL|none>`, `OM_OFFLINE=1` uses the cached copies
under `cache/gazetteer/`). A place in two values collections (e.g. a requested place also in a precomputed set) is one place; each
cell reads the values file of its own coverage row. Each group says how many of its places are computed of the
gazetteer's total and links to it (a group nothing is computed for also links to a request, and a group of more than 300 places lists the
first 300 and says how to narrow it). Opens on the National Marine Sanctuaries (the `noaa_sanctuaries` collection, ids `ONMS:<CODE>`; until 2026-12-19 they were the collection `places` with ids `NMS:<CODE>`, and a link, a rule or a catalog that still says so reads as the same places through the alias of `@oceanmetrics/catalog/report`). A metric with no value for
any place on display is hidden, unless none has a value (places no one has computed yet: all stay, so each empty cell can be asked for).
A place of a **derived** gazetteer layer (the high seas by FAO area, `fao_high_seas`, which has no geometry of its own) also carries `display_id` in `coverage.parquet`: its index `source_id` (`FAO:21`), the id of the feature of the layer that draws it (`fao_major_areas`); null for any other place.
Every row also carries `lat` and `lon`, the centre of the place's bbox in the gazetteer index (`src/coverage/centre.ts`: the index writes the bbox of a place that crosses the antimeridian with its east beyond 180, so the longitude is unwrapped before the middle is taken, then put back in -180..180; 4 decimals; null when the index has no bbox). They order places north to south and west to east ("Order" below); the places picked from the whole gazetteer get the same centre from the same function.

**The selection** is one object, shared by the Matrix, Map, Report and Place views, chosen in the **Select section** above the view tabs (every view
but the Place view's body; the Place view carries it in its hash and its links). It is the report spec's own `places` and `indicators` rules
(`src/report/spec.ts`; `viewer/src/lib/selection.ts`), written as hash keys:
- `pi` / `px`: the places included and excluded: `coll:<slug>` (a gazetteer collection), `set:<id>` (a place set: its groups), a place id, or `*`
  (every computed place). Default `coll:noaa_sanctuaries` (the sanctuaries, `SANCTUARIES_RULE`), written as nothing. Every key that carries a place id or a
  collection slug (`place`, `coll`, `cell`, `pi`, `px`, `po`, the old `colls` and `xp`) is read and written in its canonical form: `place=NMS:FKNMS` opens
  `ONMS:FKNMS` and `pi=coll:places` is the default (`viewer/src/lib/names.ts`; on a catalog built before the cut the state is put into that catalog's own names after it loads).
- `ii` / `ix`: the metrics included and excluded: `*` (each series' lead; the default, written as nothing), `all` (every metric),
  `cat:<term>`, `series:<id>` (its lead), `series:<id>:*`, or an id.
- the order: `ps pg po is ig io` (see "The order" below).
- shared by every view: `vocab`, `depth`, `axes=p` (places as rows; the old `axes=t` reads as the default), `empty=1` (show the metrics without values),
  `t` (the period, `2024`, `2024-07` or `2024-07-15`; none = the latest). One `t` drives the Map, the layer under it and, with the period scrubber of build week 3
  (2026-11-13 to 11-19), the Matrix; the Report's time cursor reads and pins it (below); the Matrix and the Place view carry it untouched, so it survives a switch of views.
- Matrix only: `q` (a place search that narrows the selection; the Matrix's bar shows it as a chip), `cell` (an open drawer: `place|indicator`), `page` (the page of
  the grid, 60 places a page; 1 is left out) and `unfold` (the OBIS series shown open: series ids, `unfold=obis-fish`).
- **Old links still open on the same places and metrics** (read when the hash is parsed, dropped on the next write): `colls=a,b` is `pi=coll:a,coll:b`
  (`set:` stays), `xp` is `px`, `xi` is `ix`, `ai` joins `ii` beside `*`, `leads=0` is `ii=all`, and a Map link's `coll=<slug>` is `pi=coll:<slug>`
  with its `ind` joined to `ii`. A Report link's `pi=*` keeps meaning every place.
- `tour=<id>:<n>` (2026-12-20): a step of a **tour for meetings** (`viewer/src/lib/tour.ts`): a short list of views, each a hash, stepped through
  with Back and Next in a bar above the page (`TourBar.svelte`), always written last so a step's own keys read as they are. Help ▾ → "A tour for
  meetings" starts the one tour, `meeting` (six views: the Matrix, a cell, a place's rows, the Map by status, a layer under a place, the Report's
  Scorecard); "End the tour" keeps the view and drops the key. A link with `#tour=meeting:3` opens a meeting on that step.

**The Select section** (`SelectBar.svelte`) holds the two pickers and, on the Map and the Report, a line of what is chosen ("National Marine Sanctuaries · 18 places × 24 metrics"; the Matrix says it in its own sentence).
The pickers (`viewer/src/lib/pick/`, one component each for every view; their rules are in `places.ts` / `placeEntries.ts` and
`indicators.ts` / `indicatorsTree.ts`, tested; the panels load on the first open). Each is a button that says what is selected
and opens a popover (a full-width sheet at 600 px and below; Esc closes it and focus returns to the button, Tab stays inside, through a
custom element's shadow root too, arrow keys move through the list). A tick is a change of the rules (`report/tree.ts`).
- **Places** (`multi` in the Select section, `place` in the Place view; since viewer 0.7.0): `@oceanmetrics/places-ui`'s `<om-place-picker>`
  (`PlacePanel.svelte`): **every polygon collection of the gazetteer** (`layers.json`; lines and points are not offered), computed or not,
  grouped by theme with its number of places; one search over places and collections; a collection's places as a table (filter, Chosen
  only, Choose all, Choose none, 100 a page) beside a **map** of them (`PickerMap.svelte`, bound by `bindPickerMap`: a click chooses a
  place, the place under the pointer lights its row; a collection the gazetteer has no PMTiles for draws nothing, and
  the table still chooses; since viewer 0.8.0 a collection chosen whole is lit on it, and the map's pane is the element's own: beside
  the table the pane's height, with the table scrolling beside it, on a phone a band above the table); the chosen places and whole
  collections as chips. The search ranks as the places page does (one typo forgiven) and says "N of total". The element reads the
  gazetteer through the viewer's one client of `@oceanmetrics/places` (`pickerClient` in `gazetteerPlaces.ts`: `layers.json` when it
  opens, `index/places_index.parquet` on the first search or collection opened), the client the viewer reads the gazetteer's places
  with, so the index is fetched once (one GET) for both. **Choose all is the whole
  collection** (`choose-all="collection"`): one chip and the rule `coll:<slug>`; unticking one of its places keeps the rule and excludes
  the place (`px`). Places chosen one by one are their ids; at most 300 entries (a whole collection is one). The rules and the element's
  entries are turned into each other by `placeEntries.ts` (`pickerValue`, `applyPickerChange`); the element keeps no selection of its own.
  The **place sets** are ticks above the element (the element has none), each with a line of what it combines; a set's groups are whole
  collections in the element. On the Map, the selection's groups carry the mark **on the map** (`drawn`). The picker opens with the focus on
  its start entry, the selection's first group (`focus-slug`); Shift+Tab reaches its search box. In the Place view it offers the collections
  with a computed place, and a choice opens that place. A place with no value is a row (or column) of "not computed yet" cells with the ways
  forward below.
- **Metrics** (`multi` in the Select section, `single` in the Map and the Place view): a search, the vocabulary switch (ONMS, NaMES, GOOS EOVs),
  "Group by" (Sanctuary report sections, Ecosystem status themes, Essential ocean variables; each says its source on hover), the
  "Main metric of each series only" switch (`*` against `all`) and "show metrics without values here" switch, and the tree category -> series -> metric,
  tri-state at each level, with how many of the places chosen have a value. A series ticks its lead; open it for the others. A series that none of the
  chosen places has (0 of N places) is folded at the end under **Not available for these places** (closed; ticking it ticks each of its series), so the
  tree leads with what can have data (`buildIndicatorPickTree`, `UNAVAILABLE`).

**The order** of the rows and columns is part of the shared selection (`src/report/order.ts`, one tested implementation for the Matrix, the Report's
layouts, the Map's table and the pickers; `ReportSpec.order`), chosen with the **Order** control of the Select section (a button that says
what differs from "A to Z"; its panel loads on the first open) or by moving a header. Hash keys, shared by every view and carried by the tab links;
the defaults write nothing:
- `ps`: the place sort, `az` (default: the groups A-Z by title, the places A-Z by name), `ns` (north to south), `sn`, `we` (west to east), `above`, `below` (the count of the
  place's cells above or below their own record, most first), `recent` (the most recent period with a value first), `custom`. North, south, west and east
  are by the centre of the place's bbox (`lat` and `lon`: coverage rows, and for a place picked from the whole gazetteer the same
  `src/coverage/centre.ts` on the index's bbox; the antimeridian is unwrapped first, so a place across it is centred on the right side); a place with no
  position goes last. `pg=0`: places not grouped, one flat list in which any place can go anywhere (every place north to south across the sanctuaries and the EEZs).
- `is`: the metric sort, `az` (default: grouped by the vocabulary's categories, the groups A-Z by label with "Other" last, the metrics A-Z by short title),
  `vocab` (the vocabulary's own term order, a series together with its lead first, then the manifest order), `series` (the groups A-Z, a series together with its
  lead first), `above`, `below` (the count of places above or below, most first), `custom`. `ig=0`: metrics not grouped.
- The **status sorts** (`above`, `below`, `recent`) read a `StatusRank`: the counts of the chosen places by the chosen metrics, from `@oceanmetrics/catalog`
  `rollups` (`selectionRollups`, `statusRank` in `matrix.ts`); a tie is A-Z. The Matrix and the Report pass it (`usesRank`); the Map's table and the pickers have no
  counts and read a status sort as A-Z. The Matrix's two sort selects (below) write `ps` and `is`, so a status sort is shared with the other views like any order.
- `po`, `io`: the custom order, read only with `ps=custom` / `is=custom`: a comma list of ids. A grouped axis may begin with **group entries**, `g:<group id>`
  (`g:places`, `g:mr_eez` for places; `g:<term id>` for metrics, e.g. `g:drivers`), which order the groups; the id entries order the items of each group by their place in
  the list (an item moves only within its group while the axis is grouped). An id the selection does not hold is ignored; an item or group that is not listed follows the listed ones,
  in A-Z, so a new metric or place appears without breaking a custom order. A move writes the shortest list that gives the order (entries that change nothing are dropped:
  moving one place writes one or two ids, `ps=custom&po=ONMS:CINMS`). Choosing another sort key keeps the list in the session, but the URL carries it only for `custom`.
  The default order leaves `order` out of `report.json`, so the ids of reports made before it hold.

To move a header: **drag** a place, metric or group header (row or column, whichever orientation) onto another header of its group (a bar shows the side it would land on;
a header in another group is marked as not droppable); a **group** is dragged by its title onto another group; with grouping off an item goes anywhere. With the keyboard, **Alt+Up/Down**
(rows) or **Alt+Left/Right** (columns) on any control of a header moves it one place, and a plain arrow does on its Move button (the small button that appears on hover and focus; its
neighbours move it by a click or a tap, and are always shown on a touch screen, so a phone can reorder too). On a group header the whole group moves. Each move is announced in a polite live region
("Moved Channel Islands after Chumash Heritage"; "Wells is already first") and focus stays on the control that had it. A move switches that axis to Custom; "Reset the places' order" or
"Reset both" in the Order panel goes back. The metric picker lists its categories and series in the order too. In the Report the places,
the groups and every layout that lists them follow it; the Scorecard and the Cards keep their exceptions-first order only while the axis has the default order, so an order the reader chose is
what they see (`style=values` is the way to a plain A-Z Scorecard). The Map's table is by class, then value, until an order is chosen for the places; then it follows it.

**The summary, the sorts, the fold and the pages** (build week 3; `MatrixBar.svelte` wires the rules of `matrix.ts`). Above the grid **one sentence** says the
selection on display (`barHead`, `barText`; 2026-12-20, audit IND-08: it replaced the toolbar, the legend strip and the Select section's own count): "11 of 20
metrics have values for these 18 places, latest 2025. Cells, relative to each metric's own record: 11 above, 94 within, 12 below, 19 without a status.", from
`@oceanmetrics/catalog` `rollups` over the places (every page) by the metrics shown, with the status glyphs (one cell per place × metric; "without a status" is a
value with no status: no rule, a categorical metric, or too short a record). Beside it "Show the 9 without values" (`empty=1`) and **How to read a cell**, a
popover with the key (`MatrixLegend.svelte`) and short help on the status and its window ("the last 5 years for every metric shown": `windowSummary`), the
trend, the rows and columns, the units (each metric's unit and time step, with `metricHelp` on hover) and the detail levels; Help ▾ → "How to read a cell"
opens it too. Below it the sorts, **Detail** (Value only, With the recent record, With the source: `depth`) and "Places as rows" (`axes=p`). Every place and metric header says the same counts of its own cells (a metric's over every page) and its latest period (a sentence
for a screen reader, glyphs and numbers for the eye), on hover and focus, always on a touch screen. Two native selects, **Sort places** (Name A to Z, Most above,
Most below, Most recent period) and **Sort metrics** (A to Z, Series order leads first, Most above, Most below), write `ps` / `is`; a sort chosen in the Order
control (north to south, custom) shows in them too. **The OBIS fold**: an OBIS series without a status rule (counts of records and species track sampling
effort) with two or more metrics on display is one row (or column), its lead, with a disclosure "Show 8 more of OBIS (fish)" (`foldColumns`, the matrix-wide
counterpart of the package's per-place `foldSeriesWithoutRule`; the rule `foldsInMatrix` uses the package's `STATUS_RULES`); open, the series follows its lead,
together, each member marked at its header's edge. The open series are in the hash, `unfold=obis-fish,obis-all`. **The pages**: the grid shows 60 places a page
(`pageRows`, `PAGE_SIZE`), across their groups (a group cut by a page keeps its head), with Previous and Next links ("places 61 to 120 of 303 · page 2 of 6",
`page=2` in the hash; a page out of range is the nearest). The pages are links, so each is a permalink with the selection and the sort; a new selection, order or
search starts on page 1, a removal or a move keeps the page. The columns (the metrics with a value) are the same on every page. **A place's name** links to
its record page on the places site, `https://oceanmetrics.io/places/p/<id>/` (`placesPageHref`, a new tab), the front door of a place; every cell still opens the
drawer, whose "Open in place view" is the deep Place view.

**The Place view's rows** (2026-12-20, audit IND-10): a place lists its metrics as one row each, grouped by the vocabulary's sections, each series' lead first and
"N more in this series" folded (`MetricRow.svelte`): the title, the value with its unit and period, the spark of the recent record and the status and trend
words of the card (`rowLabel` in `place.ts`, the label a screen reader hears). A row reads nothing: its card (below) opens under it on a click, and only then
reads its values file. The view leads with **the one page of the place**, its page in Places (`placesPageHref`, map first, a new tab; audit IND-02), and the
same place on the Dashboards Map. A place no metric covers is looked up in the gazetteer's index (`findPlace`): one the gazetteer holds links to its page in
Places; one it does not hold says "`<id>` is not a place in the gazetteer" with a search of the places (`placesSearchHref`, audit IND-15). The status methods
are named in words (Mean ± 1 SD, Percentiles, Values only: `METHOD_WORDS`), with the package's note on hover.

**The cards** of the Place view (`IndicatorCard.svelte`) say what the places page's cards say, from the same rules (`@oceanmetrics/catalog` `cardsFor` through
`place.ts` `placeCard`): the title, the status glyph and word, the sentence (coverage's until the browser has computed its own), the method label and note, the
citation with the place clause and a **Reproduce** block (the values url, a DuckDB query for the place, the configuration lines and their hash). Around them the
viewer keeps what only it has: the chart, the grain and method switches, the table, the downloads and the four elements. The values url, the DuckDB one-liner,
the configuration lines and hash (`configHash`: the hash of a known place never changes, `delivery.test.ts` pins the package's two), the citation with the place
clause, the status, trend and method words and the status note are the packages' (`@oceanmetrics/catalog/cards`, `@oceanmetrics/status`), imported wherever the
viewer shows them (the drawer, the Report's dossier and SanctuaryWatch export, the Map).

**Context carried between views:** every link to another view carries the selection and the shared keys (`hash.ts`: `carryOver`); each view keeps its
own keys as it was left. Matrix -> Map opens the metric and place of the last opened cell; Map -> Matrix opens the drawer on the cell of the
selected place; Place -> Map opens the opened metric with the place selected, both added to the selection when it lacks them
(`matrixToMapHref`, `mapToMatrixHref`, `placeToMapHref`).
A cell is a value with its status and trend glyphs, **not computed yet** (open it: compute it now in erddap-places, or
ask for it by a prefilled issue), **no data here** (the metric has a values file for this place's collection, with
nothing for the place), or a dash (**not offered** for this kind of place).

**Data through, and ended series** (2026-12-20). Every coverage row carries how far its series goes, `through` and `through_grain`: the latest
period with a value at any grain of that place and metric, the finer grain on a tie (`seriesThrough` in `src/coverage/build.ts`), so a daily SST
whose card shows the year 2025 says "data through 2026-12-18". A cell says it as its tooltip and in its accessible name, a card (Place view, Report,
Embed) after its unit. A series **has ended** (`ended`, `hasEnded`) when its `through` is more than
`ENDED_AFTER[through_grain]` periods before the period that holds the build date (`--as-of`, default today, UTC): **365 days, 12 months, 3 years or 1
decade**. A monthly series last valued in 2025-09 has ended as of 2026-12-20 (15 months); a yearly one last valued in 2024 has not (2 years), in 2022 it
has (4). A cell of an ended series says "· ended" under its period; the metric picker tags a metric "data through <period>, ended" (`endedAt`) when its series have ended at
every chosen place with a value. **The default display leaves ended metrics out** (`withoutEnded` in `viewer/src/lib/matrix.ts`, after
`withValues`): a metric whose series have ended at every place on display that has a value is hidden, and the bar's one sentence counts it
("9 of 20 metrics have values for these 18 places and 2 more ended", `barHead`). Its switch, "Show the 11 without values or ended"
(`empty=1`, `hiddenWords`), shows them, and a metric named by hand (`ii=<id>`) always stays. The rule is the coverage builder's, not the viewer's: the viewer only reads `ended`.

**Coverage in parts** (2026-12-20). `coverage.parquet` is 1.9 MB, most of it the EEZs' sparklines, and the Matrix opens on the 18 sanctuaries. The
coverage builder also writes `coverage/index.json` (`src/coverage/parts.ts`: per group, `place_coll ?? coll`, its places with their names, collections
and centres, its row count and two files; per metric, how far it goes and at how many places it has ended) and per group
`coverage/coll=<group>/slim.parquet` (the columns a Matrix cell needs, `SLIM_COLUMNS`: no sentence, no record span, no recent or long-term means)
and `full.parquet` (every column). The viewer (`loadCatalog` with `want`, `viewer/src/lib/data.ts`) reads the index and the slim files of the groups
its selection shows (`groupsOf`: `coll:`, `set:`, place ids; `*` is every group); every computed place is known from the index before its rows are read
(`knownPlaces`), so the pickers and the group counts are whole. An opened cell reads its group's full file; the Place, Map and Report views, and a cell
whose metric is not offered for its group, read the whole `coverage.parquet`; another selection reads the slim files it lacks. A catalog without
the index (built before 2026-12-20) is read whole, as before. `om-ind validate` checks that the parts hold every row and place of the table once.
The first load of the default Matrix, measured in headless Chrome against a local build with the text gzipped (`viewer/scripts/first-load.mjs`):
**2,460 kB before (1,917 kB of it `coverage.parquet`), 622 kB after (95 kB of catalog: `indicators.json`, the index and the sanctuaries' slim
file)**; at 10 Mbit/s the cells were drawn in 2.6 to 3.8 s before and 0.8 s after. The EEZs' slim file is 1.43 MB of the table's 1.92.

**From an empty cell** the drawer (and the Place view) offers the way forward, built by `viewer/src/lib/nextSteps.ts`: for an
erddap-places metric **Compute it now in erddap-places** (`<base>erddap-places/?noredirect=1#place=…&dataset=erddap/…&variable=…`; `?noredirect=1` keeps erddap-places from redirecting back here: the dataset is named by its STAC collection id, the manifest's `dataset.collection`, as erddap-places names it; `nextSteps.catalog.test.ts` checks every such link against the published gazetteer) and **Ask to add
it to the catalog** (the repo's `indicator-request.yml` issue form, pre-filled: `place`, `collection`, `indicator`); for a cell
the metric is not offered for, the place groups it is computed for and the request link; for no data, the reason and the
dataset's time range. **Place view** (`#view=place&place=<id>&ind=<indicator>`): the place picker (`place` mode) switches place, keeping the metric when the new place has it, and the metric picker (`single`) jumps to a card; the metric opened comes first under "You
opened" (its card, or a "not computed yet" card with the same ways forward; a metric the catalog does not hold says so), the others follow as rows, and a breadcrumb
`Matrix › <place> › <indicator>` leads back to the Matrix with the drawer open on that cell (`cell=<place>|<indicator>`).

## Report view

`#view=report` lays out the selection (the places and metrics of the Select section: the same rows as the Matrix, in its
orientation); the spec (`src/report/spec.ts`) is in the URL hash, so every report is a permalink, and `report.json` (Export menu)
is the same spec. **Edit** opens the builder: a preset ("Start from" sets the shared selection, the layout and the title), the layout with its panel budget and, over budget, the fixes (switch layout,
split into sections, collapse series to leads), the status method, recent window, baseline and years. The **Context
region** switch is disabled and says what it waits on (the gazetteer recording which places lie inside which); `ctx=1` in
a link is still read. Every layout is drawn (`viewer/src/lib/report/`, the layouts in `layouts/`), at the skimmer,
swimmer and diver levels, with `split` sections, in print, in both themes and at 390 px (wide layouts wrap or page by
section, never scroll sideways):

| layout | what it shows | caps |
|---|---|---|
| **Cards** | the Place view's cards, a tab per category | 3 places, 40 panels |
| **Scorecard** | glyphs and the last value; metrics in rows and places in columns by default (`axes`), one card per row at 390 px | 60 places, 20 metrics |
| **Small multiples** | per metric a row of small charts, one per place (the Place view's chart geometry), each with the place, the status and trend glyphs and the last value; the row shares one y axis (the `Shared y axis` / `Free y axis` toggle, spec key `ys=free`) | 3 metrics x 30 places |
| **Quad plot** | the IEA quad plot: each point is a metric (a plot per place) or a place (a plot per metric; one place or one metric gives one plot) at its recent trend (x) and the departure of its recent mean from its long-term mean (y), in SD units of its own record (`quadPoint()` in `@oceanmetrics/status`); dashed guides at ±1 SD, corner captions worded statistically, a status glyph per point, points without coordinates listed with why, hover tooltip, and the plot as a table | 30 panels |
| **Map sheet** | one metric as a choropleth over the chosen places with a period slider, a colour-by choice, the legend and the table (the Map view's model and canvas; Marine Regions places are drawn by their own WMS) | 1 metric |
| **Dossier** | for each place (a page in print) and metric: the chart, the status sentence as the figure's caption, the method, the citation, and Reproduce (configuration hash, the Place view, the values file, at the diver level the DuckDB query) | paged, none |

Every layout but the Map sheet has a collapsible **locator map** on top: the chosen places outlined and, when the
gazetteer's tiles hold their geometry, the map framed to them (a Marine Regions EEZ is drawn by the publisher's WMS and has
no geometry of ours to frame, so the map keeps its group's extent); the place names show on hover and are listed under it.
The report's maps (and the Map view) frame places the short way round the globe (`unionBoxes()` in `viewer/src/lib/map/bounds.ts`: the Pacific sanctuaries are one box of about 134 degrees centred on the Pacific, not the world), never draw the world twice side by side (MapLibre's world copies are off while the world is narrower than the frame, and a view over the antimeridian keeps them but may not zoom out past one world across the frame), and on the globe a world-scale frame opens on the whole sphere (`globeZoom()` in `viewer/src/lib/map/frame.ts`, from MapLibre's camera model). In the Quad plot, labels are placed by `placeLabels()` so that none overlaps a point's glyph or another label: the nearest free spot among 16 directions at growing distances, a leader line from the point when the label stands off, and a note under the plot when there is no room (the table carries every label). Maps are printed as a picture of themselves, drawn in the light theme when the job starts from Download, PDF (Ctrl-P without
it prints the last picture, in the theme on screen). The MapLibre chunk loads when a map is first shown. The Report shows the places and metrics of the selection
that have a value; cells with no value are listed under the report with a prefilled
GitHub issue. Print (Download, PDF) hides the app chrome, prints the title, permalink and report id with the QR code of the permalink beside them, and uses the light theme.

**Download** (beside Export) makes the report a file, each with the report's title, the date made, the QR code of the permalink
in the header with the link printed beside it, the caption "Statuses are relative to each place's own record, not better or
worse.", an overview table of the report's places and metrics in its own order (metrics in rows by category, or places
in rows, as the Matrix's orientation), the figures by section (per place for Cards and Dossier, per metric for the other
layouts, per section of a split), each with its alt text, its status and trend sentence and its citation from the card model
(`@oceanmetrics/status`, `placeCitation`), per metric the provider, licence, citation and method words, a "How to cite this
report" line with the permalink, and what the file leaves out (the maps, the glyphs, a categorical record's chart):
- **HTML**: one self-contained file (inline CSS, figures as `data:` images, the QR drawn inline, no script, nothing fetched), light, printable.
- **Word (.docx)**: built in the browser with `docx` (coded styles, as the Atlas's report), the overview in tables of at most 6
  place columns, the figures as PNGs (the SVG drawn at 2x in a canvas) two to a row with their alt text.
- **PDF**: the browser's print dialog on the print stylesheet ("choose Save as PDF"), as the Atlas does; no file is written by the app.

**One time cursor** (viewer 0.9.0; the Cards at the swimmer and diver levels, Small multiples and the Dossier): every chart of the
report reads one date. Pointing at a date on any chart draws a rule at that date on every chart, with each series' value there,
and the bar above the charts says the date once ("Date 2016"); a series with no period at that date reads its nearest period of
its own grain, and says which ("26.1 °C (2016-01)" for a monthly record under a year, "(2025, the record's last)" past its end, "no
value" for a gap). A click (a tap on a phone) pins the date as the hash's `t`, the period the Map reads too (the history entry is
replaced, as for the Map's steps); the bar then says "Pinned" with **Clear the date**. By keys every chart is a slider (`role=slider`,
Tab reaches it): its focus shows the date, ← → (and ↑ ↓) step through the series' periods with a value, Home and End go to its ends,
Enter or Space pins, Esc unpins; the slider's value text says the date, the value and whether it is pinned, and a pin or an unpin
is announced. A rule is solid at a pinned date the series has and dashed under the pointer or away from the date. The rules (the
period a cursor stands on per grain, the words) are `viewer/src/lib/cursor.ts`, tested in `cursor.test.ts`; the places page keeps a
tested copy (`web/src/lib/cursor.ts` in oceanmetrics/places), as the platform has no package for it yet. A `t` from the Map that is
a month or a day reads on the Report's yearly charts as its year. The page's cursor is one state (`cursorState.svelte.ts`, set by the
Report while it is shown), drawn by `CursorLayer.svelte` over each chart with inline styles only (no stylesheet of its own).

The file is named `<slug of the report's title, or its report id>_<YYYY-MM-DD>.html|docx`. The exporters live in
`src/report/export/` (`doc.ts` the plain `ReportDoc` and the file name rule, `qr.ts`, `svgToPng.ts`, `html.ts`, `docx.ts`),
free of viewer imports so they can move to a platform package the Atlas shares; `viewer/src/lib/report/exportDoc.ts` builds the
`ReportDoc` from the report and `exportRun.ts` (loaded on Download) reads the values, draws the PNGs and saves the file.
`docx` (^9.7.1) and `qrcode-generator` (^1.5.2), the Atlas's versions, are reached only through a dynamic `import()`
(`src/report/export/lazy.test.ts` and `scripts/size-budget.mjs` hold that). `node viewer/scripts/export-check.mjs` downloads both
files from a built viewer and checks them.

**Watch these places** (beside Edit and Export; "Watch this place" in the Place view's meta line) opens `https://oceanmetrics.io/alerts/` in a new tab with
the report's own selection rules: `pi`, `px`, `ii`, `ix` (the places always named, the others only when they differ from the default) and the report's `title`
(`watchHref()` in `src/report/watch.ts`, tested on three selections; the layout and style keys are left out, since they do not change what is watched). A selection of
one place id and nothing else is `?place=<id>`, as the Place view's link always is (`watchPlaceHref()`). The form (the site's `static/js/alerts.js`) reads exactly those
keys, so a live report and its subscription pick up what is published later.

**Export, SanctuaryWatch bundle** builds `sanctuarywatch_<place or report id>.zip` in the browser (a store-only ZIP writer,
`src/report/zip.ts`, loaded with the export): for every place x metric whose status is iea-sd or names-pct at the year
grain, a folder `<place>__<indicator>/` with `data.json`, `data.csv`, `settings.json`, `settings.md`, `captions.md`, `alt.txt`,
`figure.svg` (the report's chart with its colours resolved from the light theme's tokens) and `figure.png` (that SVG at
2x), plus one `figures.csv`. The text files are built by `src/report/swBundle.ts`, the same functions
`scripts/sanctuarywatch_bundle.ts` (the daily job) writes with; the pairs left out are listed with why under the report.
**Live SanctuaryWatch files:** the daily catalog job runs `scripts/sanctuarywatch_bundle.ts --coll noaa_sanctuaries --png` and
publishes every sanctuary's files to stable URLs that sites read directly, with no copy step:

```
https://storage.oceanmetrics.io/indicators/sanctuarywatch/index.json                            the places and their index files
https://storage.oceanmetrics.io/indicators/sanctuarywatch/ONMS_FKNMS/index.json                 a place's figures, status and URLs
https://storage.oceanmetrics.io/indicators/sanctuarywatch/ONMS_FKNMS/<place>__<indicator>/data.csv     Date (M/D/YYYY), value, reference lines
https://storage.oceanmetrics.io/indicators/sanctuarywatch/ONMS_FKNMS/<place>__<indicator>/data.json    the Graphic Data plugin's schema
https://storage.oceanmetrics.io/indicators/sanctuarywatch/ONMS_FKNMS/<place>__<indicator>/figure.png   the still card
```

`data.csv` is what fk-esr-info's `CsvQuery` reads (a full URL in the `data` column of its `icons_to_data.csv`); `figure.png` is the
plugin's External image. The `data.csv` header is a contract (`swDataCsv`, pinned in `sanctuarywatch.test.ts`): a change breaks
charts on other sites. The store sends CORS, so a page on any origin can read them.
**Embed:** `<base>embed/#card=<place_id>|<indicator>[&method=][&depth=][&vocab=]` renders one card with no chrome and a link
back to the Place view; `?theme=` and `?brand=` work as in the app, and `main.embed[data-state=done]` marks it drawn.

## Publishing

- **Runners:** the Mac mini has two self-hosted runners of the `oceanmetrics` organisation, and a runner takes one job at a
  time. `macmini` (`~/actions-runner/erddap-places`) holds the long jobs: erddap-places' daily precompute (hours) and the
  monthly obis-h3 release. `macmini-quick` (`~/actions-runner/quick`, label `macmini-quick` only, so no long job lands on
  it) runs this repo's short jobs: the catalog and the request runs, which otherwise waited behind the precompute.
- **Catalog:** `.github/workflows/catalog.yml` runs daily (08:07 UTC) on the self-hosted `macmini-quick` runner:
  `scripts/build_catalog.sh` (erddap-places, eco-indicators, the Copernicus Marine place producer's folder and obis rebuilt from what they publish, the SDG series pulled
  from the published catalog), then `scripts/publish_catalog.sh` publishes to `indicators/` of the bucket (values first, the
  manifest last) through oceanmetrics/platform `scripts/om-publish.sh`, the one publisher: both stores (R2, which the
  storage host serves, then S3), content types by extension, nothing deleted (until 2026-10-23 `values/` was synced with
  `--delete`, which removed nothing in its last 30 days: a values file a build stops writing now stays, unlinked from
  `indicators.json`), and the R2 copies of `coverage.parquet` and `indicators.json` it replaces kept under
  `indicators/_history/<date>/` (R2 has no object versions). The workflows check platform out at `main` and set
  `OM_PUBLISH`; by hand, a platform checkout beside this repo is found (`scripts/om_publish_path.sh`); `--dry-run` runs
  om-publish's dry run (read-only listings of both stores). Tested against a fake om-publish in
  `tests/test_publish_scripts.py`. Read it at https://storage.oceanmetrics.io/indicators/
  (the storage host over R2, with CORS; no redirect since the cutover of 2026-10-23), which the viewer and the builds use.
  A build step that diffs or merges against what is published (the coverage the change feed is diffed against, the
  requested-items list) reads the store itself instead, `om-publish.sh get` through `om_indicators/store.py`
  (`python -m om_indicators.store get <key> [<dest>]`; exit 4 when the key is not published yet, any other failure stops
  the step; tested against a fake om-publish in `tests/test_store.py`). No code here names the old S3 bucket or calls
  `aws s3` (`tests/test_no_s3.py`, with its short allow-list).
  To refresh the SDG series from the places prototype:
  `SDG_VALUES=../places/proto/eez_indicators/data/values.json scripts/build_catalog.sh && scripts/publish_catalog.sh`.
- **Changes and feeds** (build week 5): after the build, the step "change files and feeds" (`npm run changes:build`,
  `src/coverage/changes.ts`) diffs the built `coverage.parquet` against the **published** one (read straight from
  the store before the publish replaces it, `python -m om_indicators.store get indicators/coverage.parquet <file>` then
  `--prev <file>`: the build wipes `catalog/`, and the diff needs what the store holds now) with `@oceanmetrics/catalog/changes` `diffCoverage`: one row per
  place × metric at the card's row whose status word changed (`status`), whose latest period advanced (`period`) or
  that gained its first value (`new`). It writes `catalog/changes/<YYYY-MM-DD>.json` and `.parquet` (only on a day with
  changes; merged with the day's published file, so a re-run adds only what is new), `catalog/changes/latest.json` (every
  build: `checked_at`, the last non-empty day, the last 30 files) and the Atom feeds `catalog/feeds/all.xml`,
  `coll=<slug>.xml`, `set=<id>.xml`, `place=<id>.xml` (every place with a coverage row, an empty feed until its first
  change; the newest 100 entries of the last 30 files; the opening day's `new` rows, 2026-10-20, fold to one "Catalog
  opened" entry per place, `foldOpened`, while its change file keeps every row) with `feeds/index.json`, each validated
  against its schema.
  `scripts/publish_changes.sh` uploads them through om-publish (called by `publish_catalog.sh` after `coverage.parquet`
  and before `indicators.json`; `latest.json` last; nothing deleted). The step is `continue-on-error`: a failure never blocks the
  catalog, and a missed day is recovered from the bucket's object versions with `scripts/backfill_changes.mjs` (the same
  diff over each consecutive pair of `coverage.parquet` versions; `--publish` uploads through `publish_changes.sh`). A
  request run (`requests.yml`) writes them too. The feeds are read at
  `https://storage.oceanmetrics.io/indicators/feeds/<file>` (`application/atom+xml`; the storage Worker serves `.xml` and
  `.atom` keyless). Backfilled on 2026-10-23 over the 16 version pairs since 10-20: 16,871 `new` on 10-20 (15,764 the
  first full build), 1 `status` on 10-21 (NMS:PMNM's CRW SST, a first status: above its own record), 1 `new` on 10-22,
  868 `new` on 10-23 (OBIS `place_exact` for the 18 sanctuaries; 2,664 coverage rows).
  **A renamed place is one place** (the sanctuaries, 2026-12-19: `places` / `NMS:<CODE>` became `noaa_sanctuaries` / `ONMS:<CODE>`): the two tables are
  compared cell by cell through `canonicalPlaceId` / `canonicalColl` (`inLaterNames`), so a rename alone writes no row and a real change across it writes one, under
  the later table's names; a day's re-run does not repeat a row published under the old names (`mergeRenamed`); and the feeds file the last 30 days' rows under the
  names the catalog holds now (`inFeedNames`), so `feeds/place=ONMS:<CODE>.xml` and `feeds/coll=noaa_sanctuaries.xml` carry the history and
  `feeds/place=NMS:<CODE>.xml` and `feeds/coll=places.xml` are no longer written (an entry keeps the id and link it was first published with).
- **Viewer:** `.github/workflows/pages.yml` tests, builds (`VITE_BASE=/dashboards/`) and checks the size budget on
  every push touching the viewer, then deploys to https://oceanmetrics.io/dashboards/.

## Map view

`#view=map` colours one metric over **the places of the selection** (the Select section above the tabs): by its
value (five quantile classes), its departure from the place's own mean (in SD), its status or trend (iea-sd or names-pct, computed by
`@oceanmetrics/status` as of the period shown), the length of its record, or, for a categorical metric, its largest class or the share of
one class. The Period scrubber walks the periods. Hash keys: `ind` (the metric: the hash's when it is in the selection, else the first selected one with
values in the selected places), the selection (`pi`, `px`, `ii`, `ix`), `place` (the place selected), `color` (`value|departure|status|trend|record|class|share`), `t`
(shared by every view: `2024` or `2024-07`; none = each place's latest), `t2` (the second period of the compare mode, shared like `t`, or a year range `2003-2012`; absent = off),
`anom` (`1`: the compare mode draws `t2 - t`), `swipe` (the compare handle, 0..1), `cls` (the class `share` maps), `grain`, `proj` (`globe`; absent = the flat map), `bm` (`carto`: CARTO's own basemap without the GEBCO tiers), `layer`
(the layer under the map, below), `pal` (its palette), `scale` (what the layer's colours stretch over, chosen in their chooser: with a `grid:` layer `place`, `dataset` or `<min>:<max>`, absent = this day; with a `cmems:` layer a custom pair only; viewer 0.11.8), `lvl` (with a `cmems:` layer only: metres down, the level of a 3-D layer; viewer 0.6.0; not `depth`, which is the
reading depth `skim|swim|dive` every view shares) and `method`. The grammar did not change with the packages below.
- **The map stack** is `@oceanmetrics/map` (the slot contract, `setupMapLibre`, the basemap, the ramps, the grid provider) and
  `@oceanmetrics/engine` (the mask, the lobes, the ERDDAP requests, DuckDB-WASM, the slice) on MapLibre 6 (named imports: it has no
  default export). `MapCanvas.svelte` calls `setupMapLibre` once a page with MapLibre's worker module (`maplibre-gl-worker.mjs?worker&url`;
  `vite.config.ts` names worker chunks `.mjs`, which MapLibre 6's `importScriptInWorkers` requires) and registers `pmtiles://` (`setup.ts`:
  one setup a page for every map, given the same three functions each time). Both packages come from npm (`@oceanmetrics/map` ^0.3.1 for the
  cell readout, the counts, the palette and the Retry; `@oceanmetrics/engine` ^0.1.1).
- **The basemap** is CARTO's positron (light) or dark-matter (dark) with the GEBCO 2025 sea floor (colour relief and hillshade), the
  isobaths, the OSM land mask and the GEBCO undersea names, composed by `composeStyle` in both themes (Ben 2026-10-22: the bathymetric
  basemap is global and goes everywhere; the Map, the report's locator and its Map sheet all draw it). The tiers are read through the
  storage rule (`basemapTiles.ts`: `store('basemap/')`, so they follow `DEFAULT_STORAGE_HOST`, `VITE_OM_STORAGE` and `data-om-storage`).
  The map boots on CARTO's own style (`dem: false`: MapLibre schedules no frame while a source fails, so the first paint never waits on
  terrain) and the tiers come on at `load`. `VITE_BASEMAP_DEM=0` at build time keeps CARTO's own style; so does the Map's hash key
  `bm=carto` (`demOn`). The credit line is the style's own attribution (`styleCredit`: "© OpenStreetMap contributors © CARTO; GEBCO
  Compilation Group (2025) GEBCO 2025 Grid; IHO-IOC GEBCO Gazetteer of Undersea Feature Names"; a line another one holds, such as the land
  mask's OSM line, is left out). What is the basemap's is the layer ids of the style set (`basemapLayerIds`):
  `clear()` removes every other layer and source, a click or the pointer tests the others that are not the slot's (`isSlotLayer`), and a
  theme flip is `setStyle(next, { diff: true, transformStyle: carryLayers(id => !basemap.has(id)) })`, which carries the parts and the slot
  into the other theme's style under the layers they sat under; then the slots go back under the land mask. If CARTO does not answer, the
  map draws on a plain `--map-sea` background. **What a first view costs** (2026-10-23, a 1280×800 map at one device pixel, a fresh cache,
  bytes on the wire until idle, the app's own modules; the far tier draws z0-5, core from z6):

  | view | CARTO | GEBCO and OSM tiers | total |
  |---|---|---|---|
  | z2 over the North Pacific (-120, 30) | 76,623 B (5 requests) | 7,919,171 B (45): far 2,598,727, core 2,611,755, contours 1,765,212, land 909,149, names 17,163, regional 17,165 | 7,995,794 B (7.6 MiB) |
  | z8 over the Channel Islands (-119.7, 34.0) | 97,721 B (6) | 1,931,276 B (52): core 1,612,532, contours 120,769, far 105,345, land 40,540, names 34,905, regional 17,185 | 2,028,997 B (1.9 MiB) |

  At z2 core's z0-5 tiles are fetched beside far's (the same tiles twice: the package README's "Known" note), which is about a third
  of the z2 bytes; gating core's layers from z6 in `@oceanmetrics/map` would save it. The regional tier costs only its header and root
  directory (17 kB) outside z9-10.
- **Finding the map's features** (Ben 2026-10-23: he could not find the layer under the map or Then vs Now without asking). With no layer, the
  "Layer under the map" select stands out in a tinted box that says "Add a layer under the map: sea surface temperature, chlorophyll, …", with one
  click to MUR SST at the latest period (`viewer/src/lib/map/startLayer.ts`: `DEFAULT_LAYER` `grid:jplMURSST41mday:sst`, named in the select by
  `withDefaultLayer` since no manifest metric lists it) and the hint that Compare then opens Then vs Now. The Map tab reads "Map" with a small
  "layers · then vs now" at 1280 (left out under 600 px). Help ▾ → **Try these** lists five views in the shoot script's grammar
  (`viewer/src/lib/tryThese.ts` `TRY_THESE`, tested: the layer, Then vs Now, the difference, a ten-year mean as Then, one place); the same five
  are on oceanmetrics.io `/docs/` "Maps" (oceanmetrics.github.io `data/examples.json`): change both together. Shots `map_start_*`,
  `help_try_these_*`. Since the audit's round 1 (2026-12-21, IND-01) the one click is **Coral Reef Watch SST at its latest day**
  (`DEFAULT_LAYER` `grid:dhw_5km:CRW_SST`, PacIOOS; the button "Add SST, latest day" beside the select): MUR monthly comes from the
  oceanmetrics mirror, which drops the dataset at times, and stays a choice ("Sea surface temperature, monthly (MUR, 1 km)"); when it
  answers "unknown dataset" the legend offers Coral Reef Watch instead (`fallbackLayer`). The tinted box is gone (row 2 below).
- **One sentence, one bar, the map first** (audit round 1, IND-09). The Map opens with one sentence of what is drawn (`sentence.ts`
  `mapSentence`: the metric, how the places are coloured, which places and how many are mapped, the period; then the layer under them and
  its day, or the two periods of the compare mode), then one bar of controls (the metric, By month/year/decade, Colour by, Method,
  Class, the layer select, Palette, Compare) as selects, then the map. The Period scrubber sits under the map (the "time strip"), and with a grid layer
  the layer's own steps and the time bar under it (below). Under 600 px the controls fold behind one button ("Map controls: …"), so the map follows
  the sentence. On the frame, beside Flat / Globe and Full screen, **Copy picture** puts the map with the sentence over it and its legend
  (the classes with their counts, the layer's ramp) and the credit line under it, as one PNG, on the clipboard, or saves the file where
  the browser cannot copy one (`picture.ts`, a lazy chunk; the clipboard is asked inside the press, with the picture to come, for
  Safari). Under the buttons the map says what it waits on, as the places page does (`gridLayer.ts` `waitingWords`: the outlines from the
  gazetteer, the grid around the places from `<host>`, the day from `<host>`, a retry and its try, the engine starting, the cut in the
  browser; the seconds after 3 s, shown but not read out), and the record of the metric while it loads. Shots `map_r1_*`.
- **The layer under the map** (`layer=<kind>:<id>[:<variable>]`, e.g. `layer=grid:dhw_5km:CRW_SST`; the "Layer under the map" select beside the
  Period scrubber; Day 6's `layer=erddap:...` links open the same layer and are written back as `grid:`): a **grid slice** of an ERDDAP dataset
  drawn under the places at the step of `t` (the period's first day, `2024-07` -> `2024-07-01`; the dataset's latest step when `t` is
  absent), computed in the browser. `viewer/src/lib/map/layerSlot.ts` re-exports the contract of `@oceanmetrics/map` (a `LayerSlot`: `mount`,
  `update(t)`, `unmount`, `legend`, made by the factory its kind registers); MapCanvas mounts it under the land mask once the tiers are on, so it draws
  over the relief and the isobaths and the coast cuts it (`slotBefore`; on CARTO's own style under the first vector part's fill, else the
  first layer of ours, else the basemap's sea surface), at 0.8 opacity so the relief reads through it (`SLICE_OPACITY`), and its ids start `slot:`. The one kind is `grid` (`gridKind.ts`): `gridSlot`
  (one square per cell of the dataset's own lattice, a ramp from `defaultRampFor`, holes where the step has no data) over the engine's
  `sliceSource`. The dataset is the gazetteer's `erddap/<id>/collection.json` through `toDataset`; the places are the polygon places the map
  draws (`slicePlaces`: every computed place of a vector group, from that group's gazetteer collection; a reference group such as the
  EEZs, drawn by Marine Regions' WMS, and a derived group have no polygon here and are named in the legend). **One slice per place lobe**:
  each place's polygon is read from `<coll>/places.parquet` (`placeGeometry.ts`, range requests on the row groups that hold it), split at
  ±180 (`placeLobes`), and each lobe asks ERDDAP for its own box at the step and is masked by its own place (`lobeMasks`); never one box over
  the union of the places (the sanctuaries' union at 0.05° is about 4.5 million cells a step, their lobes together about 0.2 million).
  A place with a lobe over 250,000 cells a request, or one past 600,000 cells in all, is left out whole and named in the legend
  (Papahānaumokuākea at MUR's 0.01°). **The places are sliced as they are seen** (IND-14, 2026-12-21): the slot starts with none, then
  takes the selected place alone, then the places in view at least `MIN_VIEW_PX` (8 px) across, as MapCanvas reports them after the map
  settles and after each move (`sliceOrder`, `GridLayerSlot.addPlaces`); each batch is prepared once (its outlines, axes and lobes, with
  the cells the batches before it used counted against the 600,000), and a slice is the batches' slices at the step put together, so a
  new batch never asks again for the first. The legend says how many places wait ("14 more places are sliced when they come into
  view"), and their fills stay until their batch is in. The Florida Keys with Coral Reef Watch draws in 3 to 6 s from mount
  (536 cells, one lobe), where every sanctuary took 14 to 17 s. Over the slot the sliced places lose their fill (the slice is masked to them) and keep their class on
  the outline, in the legend and in the table. The legend shows the ramp and a line with the layer's title, its step, how it is drawn
  ("grid slice in the browser (DuckDB-WASM) from ERDDAP at <host>"), its range, and "loading the slice…" until it is in; the credit line
  names the layer, its producers and its server. The select lists the ERDDAP datasets of the manifest's metrics, one entry per variable,
  the shown metric's dataset first.
- **The engine chunk.** `gridSource.ts` is loaded with `import()` the first time a grid slot asks for a slice: `@oceanmetrics/engine`,
  Apache Arrow, the mask (turf), hyparquet's codecs for the gazetteer's ZSTD GeoParquet, and DuckDB-WASM 1.32.0 (pinned exactly, as obis-hex
  and atlas: 1.33 dev builds broke OPFS), whose mvp and eh wasm and worker files are self-hosted through `?url` imports and booted once a page
  in its own Web Worker by `connectBrowser`. None of it is in the entry or the map chunk (README "Size budget"); nor is the grid kind
  itself since 2026-12-21 (`gridKind.ts`, loaded with the first grid layer, its own line in the size budget). A first slice of the
  sanctuaries took 6 to 15 s from mount on 2026-10-23 (MUR monthly at 0.01°, `grid:jplMURSST41mday:sst`, 101,626 cells in 14 lobes, from
  erddap.oceanmetrics.io; 13 to 45 s for MUR daily); a new `t` only refetches the slabs (`update(t)`, 17 to 21 s a step from MUR daily).
  The axes and polygons of a slot are asked once more after 1.5 s when the first try fails (`RETRY_MS`; the mirror
  answered 404 to a lobe's axis request on 2026-10-23, and later "Currently unknown datasetID" for a while). PacIOOS did not answer that night, so the layer shots use the mirror (`shoot.mjs --layer grid:jplMURSST41mday:sst`). Each slice logs its
  time to the console (`[om] grid slice ...`). Where two places' boxes overlap, the engine's `sliceSource` reads the lobes' slabs with
  `SELECT DISTINCT` (engine 0.1.1), so a cell of the overlap is drawn once; the squares of a 0.05° or finer grid have no outline (map 0.2.2).
- **Copernicus Marine's own tiles** (the `cmems` kind, 2026-12-20; `layer=cmems:<dataset>:<variable>`, for example
  `layer=cmems:cmems_mod_glo_phy_my_0.083deg_P1M-m:thetao`): a MapLibre raster source on Copernicus Marine's public WMTS
  (`https://wmts.marine.copernicus.eu/teroWmts`, KVP, EPSG:3857, PNG, no login, CORS open), ids `slot:cmems`, under the land mask like the grid
  slice. Since viewer 0.6.0 the kind is `@oceanmetrics/map/cmems` (map 0.4.0, README "Copernicus Marine tiles" of the package; the viewer's
  own copy, 11 layers, is gone): 30 layers of the monthly datasets of four products, grouped by product in "Layer under the map", the
  multi-year Global Ocean Physics Reanalysis (`GLOBAL_MULTIYEAR_PHY_001_030`, `cmems_mod_glo_phy_my_0.083deg_P1M-m`) and Global Ocean
  Biogeochemistry Hindcast (`GLOBAL_MULTIYEAR_BGC_001_029`, `cmems_mod_glo_bgc_my_0.25deg_P1M-m`), and the Physics and Biogeochemistry Analysis
  and Forecast. A 3-D variable draws its top level, or the listed level nearest the Map's `lvl=` (metres down; the **Depth** select,
  shown for a layer with levels; the legend says "at 110 m depth"). **An old link to a grid USF removed** (`layer=grid:cmems_salinity:so`,
  or any key of the package's `GRID_TO_CMEMS`, `erddap:` too) draws its tile equivalent and the hash is rewritten in place (`replace`, so Back
  does not return to the dead link); a grid of the metrics with a tile equivalent is not offered beside it. The wiring is
  `viewer/src/lib/map/cmemsWiring.ts` (in the Map's chunk, with the package's list of layers); the kind, its rules and its requests are one
  lazy chunk (`cmemsLazy.ts`, which re-exports the package's `cmemsKind`), loaded when such a layer is first drawn. The slot reads the product's capabilities once (one request,
  10 to 16 kB gzip) and draws the month of `t`: a day is its month, a year its January (as the grid kind's `stepDate`); the dataset is the one
  whose time dimension holds that month (`pickDataset`: `my`, or the interim `myint` that continues it, by `my` when both hold it); a month past
  or before every record draws the last or first month and the legend says so. On 2026-12-20 the capabilities listed only `my` for both
  products (1993-01 to 2026-10, 406 months); the `myint` ids answered "not found", so the interim rule is held by tests alone until one
  appears. The colours are the server's (`cmap:thermal`, `cmap:algae`, ...; their range is fixed per layer and the server ignores
  COLORSCALERANGE and VMIN/VMAX), read from `GetLegend` (JSON), else the range from the capabilities, and the legend says which and says
  that the tiles are drawn for the whole ocean, not cut to the places; the places' fills give way to them. Compare, Difference and Palette
  cannot work on server-drawn tiles: the Compare toggle is off with its reason, the Palette select is hidden, `l` says why. A click reads the
  value under it from `GetFeatureInfo` into the legend's Cell line. A tile the server refuses is a "no data:" line with a Retry. The credit is
  "E.U. Copernicus Marine Service Information; <product>; <DOI>" (the citation form of `eco_indicators.py`). The licence and help pages
  of Copernicus Marine need JavaScript and were not read: whether a public site may hot-link the tiles is a question for Copernicus Marine.
- **The Period scrubber** (`TimeScrubber.svelte`, rules in `timeWindow.ts`): `t` is the handle and the right edge of a window
  `[t - w, t]` drawn as a band behind it, `w` defaulting by grain (12 months, 10 years, 3 decades, 30 days). Brush across the track to set
  the window (t is its later end), drag the band or the handle to pan it, the wheel over the track zooms it anchored at t, double-click
  resets it; click sets t; arrows move t, Shift+arrows resize the window, Home/End and PageUp/PageDown jump. A drag asks for the period once,
  on release. The slice always shows the step at t; the window is the view's own (not in the hash) and is what the live series reads once
  it is on the Map (build week 3, 2026-11-13 to 11-19).
- **The layer's own steps** (viewer 0.5.0; `@oceanmetrics/engine` 0.2.0's time axis): once a grid layer's first slice is drawn, the
  dataset's whole time axis is read from its ERDDAP (`fetchTimeAxis`, one request: about 40 kB gzip for Coral Reef Watch's daily record
  since 1985; until it is in, a period's step is read from a stretch of the axis around it, `gridStep.ts` `axisWindow`, as before).
  Under the Period scrubber a row says the step drawn with **◀** the step before and **▶** the step after, both of the layer's own record,
  and **Latest** (`LayerTime.svelte`, rules in `layerSteps.ts`). A daily layer's step is a day in the hash, `t=2024-07-15`; a monthly
  layer's a month, `t=2024-08`, as the scrubber writes it; a yearly one's a year; two steps on one day are one move. The places read the
  period that holds the day (`classes.ts` `readAt`). The step is the engine's `pickStep` (a period draws the first step inside it, so a
  `t=2024-07` link still draws 1 July of a daily layer, and the step said is the step drawn). **The slices** are the engine's
  `sliceCache` (one per batch of places, `gridSource.ts`; it was the viewer's `sliceCache.ts`): a step asked twice is fetched once and
  shared by the slot at `t`, Then and the difference, and after each slice of the slot at `t` the steps either side of it are fetched
  beforehand, one request at a time and only while nothing else is asked for (`prefetch`), so ◀ and ▶ draw from memory (the next day of
  Coral Reef Watch at the Florida Keys drew in 7 ms, 2026-12-21). The latest is asked by the extent's last instant, so it is one slice before and
  after the axis is in. The compare slot fetches nothing beforehand.
- **The time bar** (`@oceanmetrics/timebar` 0.2.0's `<om-timebar>`, registered by `LayerTime.svelte` the first time it shows, so only
  with a grid layer): the selected place's record of the map's metric (the one place drawn when none is selected), read from the values
  file the Map already holds at the map's grain (`layerTime.ts` `barRecord`: no request of its own), with its cursor at `t` said at that
  grain (a day of a daily layer stands in its year on a yearly record). A move of the cursor, its keys, Record high or low, Latest or Play
  set `t` at the record's grain (`barT`; the event is cancelled and the bar follows the hash), and the history entry is replaced, as for
  every change but compare. Play steps on once the map has drawn the step (`drawn`) and stops when the slice failed (`problem`). Since
  0.2.0 (viewer 0.6.0) the bar draws marks on the chart at the record high, the record low and the latest value, by default; each is a
  button that moves the cursor there through the same `om-timebar-change` event, so the Map follows it as it follows a move.
- **A grid its server no longer holds is not offered** (viewer 0.5.0, `gridExtents.ts`): "Layer under the map" leaves out every
  variable of a grid whose ERDDAP answered "Currently unknown datasetID" when the gazetteer last measured it
  (`gazetteer/index/grid_extents.json`, `grids.<dataset>.error`, read once a page when the Map opens; on 2026-12-21 the ten CMEMS
  grids USF took down). Any other error (a timeout, a certificate) leaves the grid offered, a layer the link names stays, and no
  file, a failed answer or one that is not JSON leaves the menu as it was. The rule is the places page's (places #25).
- **Compare: Then vs Now as two slices of one layer** (`compare.ts`; `t2=<period>` in the hash, shared like `t`, absent = off; the
  "Compare" Toggle beside the Period scrubber, its "Compare with" period and the "Difference" Toggle). The layer is drawn at `t` (the
  scrubber's) and a second grid slot of the same layer at `t2` (`gridSlot`'s `instance`, ids `slot:grid@t2`, map 0.2.3) sits just above
  it: **one MapLibre map, two layer groups**, each slot's fill bracketed by two custom layers that set and clear the WebGL scissor
  box, the slot at `t2` left of the swipe handle and the slot at `t` right of it, so neither shows through the other at 0.9 opacity
  (`@oceanmetrics/map/compare` `placeSwipePairs` places the pairs, and the handle's geometry, keys and words are that module's too,
  since viewer 0.11.6 and map 0.7.0, shared with the Atlas; MapLibre 6 uses the scissor only for its debug drawing). That is erddap-places'
  `thenNow/swipe.ts` `clipFor` (a CSS clip of the right-hand map of two synced maps) inside one canvas: a straight screen line on the
  flat map and the globe, nothing re-laid-out while the handle or the camera moves. A `setFilter` on the cells' `lon` was the other
  one-map way and was not taken: it rebuilds every tile of a 100,000-square GeoJSON source each frame, and on the globe a meridian is
  not a screen line. Then (`t2`, usually the earlier) is on the left, Now (`t`) on the right, as in erddap-places; the handle moves by drag
  or by its keys (arrows 5 %, Shift 1 %, Home/End, PageUp/PageDown), and its position is `swipe=` in the hash (0..1, three decimals,
  the middle left out; written on release, not on every frame of a drag), as erddap-places had it. Both slots
  draw on **one colour scale**, the union of the two slices' ranges (a `domain` function and `repaint()`), and share one slice per period
  (the engine's `sliceCache`, one per batch of places: a period asked twice is fetched once; a request is aborted only when no slot waits for it). **`anom=1`** draws
  `t2 - t` per cell, computed in the engine's SQL from the two slices (`gridAnomaly.ts`: both into DuckDB-WASM, `anomalySql`, NULL where
  either period has no data), on the diverging `balance` ramp symmetric about 0; as in erddap-places the swipe is hidden and the
  difference covers the map (the slot at `t` is hidden under it). The legend names both periods ("left of the handle 2016-07 · right
  2024-07 · one colour scale over both periods", or "2016-07 minus 2024-07, per cell · blue lower in 2016-07, red higher"). erddap-places
  pairs a day of the year (`md`) across a climatology and a year; here `t` and `t2` are periods of the layer's grain (a month of MUR
  monthly, a year of a yearly grid), each one step of the dataset, so no day-of-year pairing is needed. Its exceedance pill and the
  anomaly series of the Time strip go with the live series (build week 3).
- **The climatology Then** (build week 2, erddap-places parity row 32): `t2` may be a year range, `t2=2003-2012`, the mean per cell of
  that range's periods at the month of `t` (July 2003 .. July 2012 for `t=2024-07`; the month of the dataset's latest step when `t` is
  absent). One slice per period through the shared slices (the engine's `sliceCache`), at most three at once (`MEAN_CONCURRENCY`: the mirror
  drops requests under parallel load), averaged per cell in the engine's SQL (`gridAnomaly.ts` `meanRows`, `compare.ts` `meanSql`: NULL
  where no period has data). Years outside the dataset's record are left out, and at most 12 periods are averaged (`MAX_MEAN_PERIODS`,
  the first 12 inside the record); a period whose slice fails is left out of the mean and named. The legend says what the mean held:
  "Then: mean of 2003-07..2012-07 (10 periods)", "(12 periods: capped at 12 of 18)", "17 outside the record", "1 failed: 2007-07"; the
  swipe caption says "mean of 2003-07..2012-07". The "Compare with" select offers erddap-places' baselines (1985-2005, 2003-2012) that
  overlap the record and the ten years before `t`; a link may name any range. With `anom=1` the difference is that mean minus `t`.
  The shots `map_wk2_range_*` and `map_wk2_retry*` read IMERG's monthly precipitation in January (`shoot.mjs --only map_wk2_range
  --compare-layer grid:IMERG_monthly_global_precip:precipitation --t 2024-01`): the mirror dropped MUR monthly for most of 2026-10-23.
- **The cell readout** (rows 17, 37): hovering a cell (a tap on a phone) shows a small box beside the pointer and a "Cell:" line in the
  legend with the cell's value, unit and period, the centre and, for a boundary cell, the share inside the place; in the compare mode
  both periods and the difference `t2 - t` (the anomaly's sign). Each slot answers from its own last slice (`GridSlot.cellAt`,
  `@oceanmetrics/map` 0.3.1's `cellLocator` over the dataset's lattice), so both halves of the swipe and the hidden slot under the
  anomaly answer; the words are `gridLayer.ts` `cellReadout`.
- **The cells sliced** (row 19): the legend says "Cells: 101,923 sliced in 14 places (9,163 on a boundary) · with data: 100,982 at
  2024-07, 100,982 at 2016-07" (`cellCountLine`; the mask is counted lobe by lobe in `gridSource.ts`, the slices by `GridSlot.counts()`)
  and "Cells per place" opens a table of each place's cells and boundary cells (`cellRows`); the places left out are named as before.
- **Retry** (row 20): every ERDDAP request of the slice is patient (`gridLayer.ts` `patientFetch`, the places page's: a 404 or a 5xx is
  asked again, six tries, 0.3 s x the try between them), and a slice that still fails reads "no data: erddap.oceanmetrics.io answered
  HTTP 404 Not Found" (`problemText`: the host and the status, never the server's page) with a **Retry** button under the legend line
  that asks for that slice again (`GridSlot.retry()`; the failed slices are not kept, so only they are fetched). A slot whose collection
  did not load is made again.
- **The palette** (rows 30, 82): a "Palette" select beside the layer lists the default (the layer's `defaultRampFor`, thermal for SST)
  and every ramp of `@oceanmetrics/map` by kind, each also reversed (`rampChoices`); `pal=<ramp>[_r]` in the hash (`pal=spectral_r` is
  erddap-places' red = warm Spectral), read only with a layer, absent = the default. The slot and the compare slot repaint without a
  new slice (`GridSlot.setRamp`), the legend's ramp follows; the difference keeps its diverging `balance`.
- **The colour scale** (viewer 0.11.8; a reader asked whether the scale was rescaled every day: it was, and that stays the
  default). A click or a tap on the layer's colours opens `@oceanmetrics/map` 0.10.0's `<om-ramp>` chooser, the same control as on
  the places pages and in the Atlas: the palettes and Reversed, then the colour scale, each choice with its numbers and what it is:
  **This day** (This month on a monthly layer; no key: the slice's own range, in a compare the union of both periods), **This place,
  whole record** (`scale=place`: the lowest and highest daily cell value over the record of the places drawn, from their published
  statistics, read when the chooser opens; with several places drawn the union of their records, said as "the 3 places drawn (2 more
  have no published statistics)"), **Whole dataset** (`scale=dataset`: the ERDDAP's `colorBarMinimum`/`colorBarMaximum`, else
  `actual_range`) and **Custom** (`scale=<min>:<max>`, filled with the range drawn and checked). A fixed mode holds the scale across
  days and months, in a compare for both periods (`gridKind.ts`: the grid kind's `scaleHeld` getter, read by every slot but the
  anomaly; `repaintScale()` when it changes). Cells beyond it take its end colours and the line under the colours says how many.
  Under the difference the colour scale's choices are disabled and say why (its scale stays centred on zero). Another layer keeps
  the mode and drops a custom pair (`cmemsWiring.ts` `choosePatch`). Copernicus Marine's tiles offer their server's range (the
  default) and Custom, which their server draws over (`CmemsSlot.setRange`). `map/scaleState.ts` hands the chooser its state from
  `MapLegend.svelte`; every rule, read and word is `@oceanmetrics/map` 0.10.0's (`/ramp`, `/scale`, `/scale/read`; the hash's
  `parseScale`/`formatScale` from `/layers`), the earlier ids `@oceanmetrics/places/alias`'s `earlierPlaceIds`: none is copied here.
- **The keyboard** (row 58): `l`, erddap-places' lens key, turns the compare mode on (at the default second period) and off, the place
  kept; with no layer under the map it goes to the "Layer under the map" select and says so (`viewer/src/lib/keys.ts`). Help ▾ →
  *Keyboard shortcuts* lists it with the keys of the Period scrubber, the compare handle, the Matrix headers and Esc.
- **The second pass of build week 2** (2026-10-23, erddap-places parity rows 18, 21, 24, 33, 72, 87 and four cosmetic findings; shots
  `map_wk2b_*`): a place selected from a link is **framed by the viewport** (`bounds.ts` `fitPadding`: a margin of 6 % of the frame's
  shorter side, 12 to 64 px, plus the Flat / Globe / Full screen row on top and the scale at the bottom; the fixed 80 px a side left a
  place a third of a 390 px frame) and **the short way round the globe** (`placeBox`: the longitudes of every vertex as points on a
  circle, the box the circle less the widest gap, so Papahanaumokuakea is one box over 180 whether the tiles give it as two features or,
  at zoom 1 on a phone, as one whose ring runs from 177 to -162). **A period outside the layer's record draws its last (or first) step**
  (`gridSlice.ts` `clampStep`, in the shared slices of `gridKind.ts`; `GridLayerSlot.stepOf`), and the legend says so: "2026-08 is
  past the record of this layer: its last step, 2025-09-01, is drawn" (`clampLine`; IMERG's final run ends months before the
  metrics). **Turning compare on or off is a history entry** (`hash.ts` `historyStep`; every other change rewrites the entry), so
  Back returns to the view before it and Forward again, the Map following in place (`keys.mjs`: "Back after compare off", "Forward").
  The cosmetic fixes: the "Compare with" select is 13 rem, so "mean of 2003–2012" reads whole; the difference legend names a year
  range's Then in full once and then "Then" (`compareLegendLine` `secondShort`); the Palette select is hidden under the difference
  (`paletteShown`), which keeps `balance`.
- **Every group of the selection is a layered part** of the map, as a place set is (see below): `viewer/src/lib/map/selection.ts` turns the rules into groups; a group chosen in part
  (places picked by id, or some taken away) is drawn restricted to its chosen places (a vector filter; for a Marine Regions group an SLD filter on the
  MRGIDs, up to 120 of them: past that the whole group is drawn). Excluded places are not drawn and not in the legend or the table.
- **The metric chooser** lists the metrics of the selection that have values here, with how many of the places; "Another metric" opens the
  metric picker of the Select section.
- **Globe and full screen** (the buttons on the map frame, `MapFrameControls.svelte`; rules in `frame.ts`): Flat / Globe sets MapLibre's `globe` projection (`proj=globe` in the hash, honoured by the embed too); every layer kind draws on it: the gazetteer PMTiles, the derived FAO layer, the Marine Regions WMS tiles and the hollow circles. A `--map-sea` colour (the themes) fills what the basemap tiles do not cover (the Arctic cap). **Full screen** uses the Fullscreen API on the wrapper that holds the map, its credit line and the side column (legend, selected place), not MapLibre's control, which takes the canvas alone: the side column floats over the map on the raised `--overlay-*` surface (under the map on a phone). Where the element API is missing (iPhone Safari), the wrapper is expanded to a fixed full-viewport box instead. The button says what it does (Full screen / Exit full screen); Esc and the button leave, and focus stays on the button.
- **Place sets** (`config/place_sets.yml`, the manifest's `place_sets`; `viewer/src/lib/sets.ts`): a named list of place groups offered as one choice above the groups, with a line of what it combines, in the place picker (a tick: the rule `set:<id>`) and in a link as `pi=set:political` (the old `coll=set:political` on the Map and `colls=set:political` in the Matrix read as the same). `political` is **Ocean by jurisdiction**: the EEZs (`mr_eez`) and the high seas by FAO major fishing area (`fao_high_seas`), which together cover the ocean. A record on a shared boundary counts in each place, so place totals are never summed. An `ecological` set (MEOW and PPOW) waits on UNEP-WCMC's permission and has no data here. The Map draws a set by layering its groups, the vector and derived groups first and the reference (WMS) groups on top (`viewer/src/lib/map/parts.ts`), with one legend, one table and one colour scale across all their places; a click answers from the top group down, so an EEZ over a high-seas piece is the EEZ, and open sea is the piece.
- **Derived groups:** a gazetteer layer with `kind: "derived"` (layers.json `display: {via, id_from}`) is drawn as the features of its `via` layer (`fao_major_areas`, PMTiles) whose `place_id` is a place's `display_id`; only those features are drawn, each coloured by the value of its place, and a click selects the place, not the FAO area. An FAO polygon covers its EEZs too: it is drawn under the EEZ WMS, and under a set the WMS fills every EEZ opaque (the places with no class in the no-data tint), so only each area's high-seas part shows. We host no geometry of the Marine Regions layers; the FAO major areas are the gazetteer's own PMTiles.
- **Geometry** is the group's gazetteer collection: vector collections (`noaa_sanctuaries`, `noaa_nerrs`) from the gazetteer's PMTiles, reference
  collections (`mr_eez`) by Marine Regions' own WMS (one request per tile, an SLD plus `ENV`; no Marine Regions geometry is hosted by
  us). Values are read from every values file of the metric that holds places of the group.
- **Members that are not computed** are drawn as faint outlines (`--map-member`) in a vector group (the other 29 reserves beside Wells),
  and below zoom 7, where an outline is too small to see, also as a small hollow circle at the member's label point in the same faint colour;
  clicking one, or opening a link to it, frames it and offers the same ways forward as an empty Matrix cell. A reference group draws
  them in the "no data" class. The legend and "The map as a table" carry every class in words and glyphs, so nothing depends on colour.

## Embeds

`<base>embed/` draws one view without the app's chrome, for iframes on other sites:

- one card: `embed/#card=<place_id>|<indicator>[&method=][&depth=][&t=][&fig=1]` (`fig=1`: a still figure, which the daily job
  saves as `indicators/sanctuarywatch/<place>/<figure>/figure.png`). A card that is not a still figure has the Report's time cursor
  on its chart, its label saying the date and the value; a click or Enter pins it as the embed's own `t` (its hash, rewritten in
  place), which "View in Ocean Metrics Dashboards" carries;
- one map: `embed/#view=map&…` with the Map view's keys, for example the live CoastWatch OBIS for the MBON tools page:

```html
<iframe src="https://oceanmetrics.io/dashboards/embed/?brand=mbon#view=map&ind=obis:species&pi=set:political&grain=decade"
  title="OBIS species richness by EEZ and high-seas area (Ocean Metrics Dashboards)" width="100%" height="900" style="border:0"></iframe>
```

## Requests

Anyone with a GitHub account can ask for a metric the catalog does not hold yet for a place:

1. **In the viewer:** a place picker row under "Not computed yet" asks for a whole collection (the form with the collection only). A cell that reads "not computed yet" is a dataset erddap-places can compute for that place.
   Opening it offers "Compute it now in erddap-places" (the values in your browser only: nothing is saved and the cell
   stays empty) and "Ask to add it to the catalog" (the values join the catalog and the cell fills for everyone), which
   opens the issue form `.github/ISSUE_TEMPLATE/indicator-request.yml` filled in with the place, its collection and the
   indicator. The requester adds a purpose and submits.
2. **Triage, within a minute** (`requests.yml`, `om_indicators/requests.py`): a bot labels the issue and comments why.
   - `auto`: the metric is in the manifest, comes from erddap-places, the place's polygon is published by the
     gazetteer or served one place at a time by its publisher (the Marine Regions EEZs, `raster.feature_url`), and the
     job is under 50 million grid values;
   - `already`: the values exist (a maintainer's `run` label turns it into a refresh, below);
   - `needs-review`: anything else, for a maintainer. Some of these a maintainer can accept with one label, see
     "Accepting a request that needs review" below.
3. **The run, on the Mac mini:** an `auto` request runs by itself while the repository variable `REQUESTS_AUTORUN` is
   `on`, at most `REQUESTS_PER_DAY` (default 10) a day. Otherwise, or past the cap, a maintainer starts it by adding the
   `run` label (only people with triage access can add labels). The one engine computes the place:
   `om-extract run --chunks --stats-dir` (oceanmetrics/extract, since 2026-10-23 in place of erddap-places'
   `precompute.ts`) reads the place from the gazetteer, runs the chunked ERDDAP path over the whole record (the chunk
   store `OM_CHUNKS`, default `~/.cache/oceanmetrics/chunks` on the runner, so a re-run fetches only what it lacks) and
   writes erddap-places' `stats/` layout with its STAC item: `<dataset>/<variable>/<place>.parquet`, its
   `.provenance.json` and `items/<dataset>_<variable>_<place>.json`. What happens next depends on the repository
   variable `OM_STATS_PUBLISH`:
   - **unset (the default) or anything but `publish`: a dry run.** The files are listed in the log and attached to the
     run as the `stats` artifact (a tarball: an artifact cannot hold the `:` of a place id), nothing is uploaded, the
     catalog is not rebuilt, and the bot comments that the values are computed but not published; the issue stays open.
     (The variable is `publish` since Ben accepted the parity criterion, ledger 2026-10-23.)
   - **`publish`:** first the **compare gate** (ledger 2026-10-24; `scripts/stats_unit.sh gate`): the published file of
     the same unit is read from the storage host and `om-extract compare --allow-newer` decides. The order-independent
     columns must be exact and the sums within 1e-9 relative, with the same keys, except the engine's days after the
     published file's last date (the engine caught up); a key only in the published file, or only in the engine's on or
     before that date, fails; no published file is the first publish. The verdict line is in the log and on the run
     page, and the comparison is the `compare` artifact. Only on PASS are the parquet, its provenance and then the item
     uploaded to `gazetteer/stats/` of the bucket (one `om-publish.sh` call, both stores); the item goes on the
     requested-items list, the catalog is rebuilt and published, and the bot comments the Place view link and closes
     the issue. A FAIL stops the run: nothing is uploaded.

   **The mask fix of om-extract 0.6.8, and its switch.** From 0.6.8 the engine weighs the cells an outline only clips,
   which it used to leave out. 91 of the 346 parity units gain cells, so their statistics change on every date and the
   gate would refuse them. `config/mask_changes_2026-12.tsv` lists the 91, each with its cells and weight sum before and
   after, and `stats_unit.sh gate` hands the list to `om-extract compare --accept-mask`: a listed unit passes when its file
   differs from the published one by that change and nothing else (the same dates, only the listed cells and weight
   gained, the published cells still there; the rule and its tests are in oceanmetrics/extract, README "The accept list").
   The verdict says so: `PASS -> the mask change accepted by the list (230 -> 233 cells, ...)`. A line works once, and a unit
   that is not listed is gated as ever. **The switch is the om-extract `rev` in `pyproject.toml`** (and `uv lock`): an
   engine without the option (to 0.6.8) is called exactly as before; 0.6.9 or later brings the new mask and the list
   together, and each listed unit is replaced the next time it is due. When all are, the list does nothing and can go.
   Since 2026-12-22 it has 22 lines: the 69 of the USF `cmems_*` re-serves left with their units (below).

   **The Copernicus Marine series, read from Copernicus Marine (2026-12-22).** The 15 Copernicus Marine variables of the
   sanctuaries (salinity, bottom temperature, mixed layer depth, carbonate system, oxygen, nutrients, plankton and
   production) came from USF IMaRS's ERDDAP re-serves (`cmems_salinity`, `cmems_altimetry`, `cmems_biogeochem_*`), which
   USF dropped on 2026-12-21. Their 270 units in `scripts/parity_units.tsv` now name Copernicus Marine's own dataset ids
   (`cmems_mod_glo_bgc-car_anfc_0.25deg_P1M-m` ...), weekly, and `stats_unit.sh compute` runs `om-extract run --cmems
   <dataset>` for them (om-extract 0.7.0): the dataset of the newest version from Copernicus Marine's STAC, its
   `geoChunked` Zarr store read anonymously over HTTPS, at the surface level, the analysis-forecast record ended 15 days
   before the run; the same rule, mask and SQL as every grid, and no ERDDAP. Their metrics are
   `copernicus:<dataset>:<variable>:mean` (the `copernicus` family of `manifest.PRODUCERS`: om-extract, the dataset cited
   by Copernicus Marine's line), read by the same adapter (`erddap_places.py`: `indicator_id()`, `dataset_doc()`), each
   first published under its new key. The old `erddap:cmems_*` ids are gone with their source; the USF-era files stay in
   the store.

   **Daily.** At 09:30 UTC the `daily` job runs the parity units of `scripts/parity_units.tsv` that are due that day by
   their `cadence` column: `daily` (the 18 sanctuaries × `dhw_5km` CRW_SST and CRW_BAA), `monthly` on the 1st (the
   sanctuaries series taken from erddap-places in build week 6, whose upstreams are monthly and frozen) and `weekly` on
   Mondays (seascapes, 8-day). They go through the same script (`stats_unit.sh daily`), one at a time on `macmini-quick`:
   each is computed (a failing compute, such as a PacIOOS outage, is retried 3 times 10 min apart, then skipped and
   listed; after a skip the next units get one try each until one computes), gated and published on PASS, and the
   catalog is rebuilt once. A refused unit makes the run red; a skipped one is a warning. These files were erddap-places'
   own daily stats run's (14:15 UTC) until 2026-10-24. By hand: `gh workflow run requests.yml -f daily=true -f publish=true`
   runs every unit whatever its cadence (`-f cadence=due` only the units due today; `-f units=CINMS` for a subset, an
   extended regex over the TSV's lines).

   Issue #1 (Wells NERR, precipitation) is the worked example (run by erddap-places before the switch).

   **Refreshing existing values.** A maintainer's `run` label on an `already` ERDDAP request recomputes the place: the
   triage makes the job a new request would get (the label stays `already`, the job has `approvable` and `refresh`
   true), comments "refreshing the existing values", and the run job takes it like an accepted request, with the same
   dry run or `publish` as above. The label counts only when its labeler has write access (the triage step asks the
   collaborators API; a label from anyone else leaves the request `already`). Without the label, or for a Copernicus Marine
   request or a job over the size limit, an `already` request has no job. This is how the 36 existing sanctuary units
   are recomputed through `requests.yml`.

   **Running it without an issue.** `workflow_dispatch` on `requests.yml` runs the same job from inputs `place`, `coll`,
   `dataset`, `variable` (the metric is `erddap:<dataset>:<variable>:mean`, checked like any job) and `publish`
   (default false). It skips the triage and the comment-and-close steps and writes a summary on the run page. `publish`
   true is the dispatch's `OM_STATS_PUBLISH=publish` (upload, requested-items list, catalog rebuild); false is a dry run
   whatever the repository variable says; publishing still needs the gate's PASS. `reference_version` (an S3 version id of
   the published file) tests the gate against that older file instead, and such a run never publishes. For example,
   the sanctuary ONMS:CINMS, sea surface temperature, published:

   ```sh
   gh workflow run requests.yml -R oceanmetrics/metrics -f place=ONMS:CINMS -f coll=noaa_sanctuaries -f dataset=dhw_5km -f variable=CRW_SST -f publish=true
   ```

Requesters are answered on the issue only; no email is sent.

### Accepting a request that needs review

A request for a **Copernicus Marine** metric (`cmems:…`, for example nitrate) at a place outside the sanctuaries is
never run by itself, because the run uses a maintainer's personal Copernicus Marine login. When the place's polygon can be
fetched (a collection published as vector data, or a Marine Regions one such as the EEZs, served one place at a time) and
the job is under 10 million grid values (a 40° × 40° box of the ¼° products), the bot labels it `needs-review` and its
comment says "A maintainer can accept it by adding the `run` label; it runs on Copernicus Marine with the maintainer's
account". Adding the `run` label (people with triage access only) starts the run job on the Mac mini:

1. the check job runs again and the producer is chosen from the checked metric id, never from the issue text;
2. the **Copernicus Marine place producer** (`om_indicators/producers/cmems_place.py`, a thin call into om-extract's
   Copernicus Marine reader, the engine `om-extract run --reader copernicus` runs) fetches the polygon, asks the
   Copernicus Marine Toolbox for the surface layer over the polygon's box (one grid cell of margin; a place across ±180°
   in two windows), averages the cells whose centres fall inside the polygon at every month (the method of
   noaa-onms/eco-indicators, so sanctuary and EEZ values share one method), and writes month and year rows through the
   contract. It publishes the place's Parquet, its `provenance.json` and the merged `index.json` under
   `indicators/producers/cmems/` of the bucket through `om-publish.sh` (not behind `OM_STATS_PUBLISH`: this folder is the
   producer's own, not `gazetteer/stats/`). The windows, the subset, the mean, the rows and the provenance are the
   reader's (`extract_place()`, `build_provenance()`); the producer keeps the request around them (the metric check,
   the polygon, the folder, the index, the upload), and `tests/test_cmems_place_golden.py` holds it to the files it wrote
   before the move, byte for byte (`tests/fixtures/cmems_place/`);
3. the catalog is rebuilt (the `cmems-places` adapter reads that folder into `values/indicator=<id>/coll=<place's
   collection>/`) and published, and the bot comments the Place view link and closes the issue.

Where eco-indicators already wrote the metric's values file (the sanctuaries, `noaa_sanctuaries`), the adapter merges **place by
place** into that one file. For a place in both, the place producer's rows replace the older ones only when its record covers
the older one at every time grain the older one has (it starts no later and ends no earlier); otherwise the older rows stay
and the adapter's summary lists the place under `kept` with the reason. A place only one side has stays from that side, and a
place and grain never mixes two producers' rows. If the two files disagree on the unit or the Copernicus Marine product,
nothing is replaced and the file is listed under `skipped`. The written file keeps the older producer and the one dataset
both state, lists the exact items read from both producers in `om:provenance.sources`, and its `method` names the places
each supplied. Running it twice gives the same file; without a producer folder the older file is not touched.

A request nobody can run this way (a derived collection such as the FAO high seas, a collection with tiles only, a job
over the limit, a sanctuary, whose Copernicus Marine values come from eco-indicators) stays with a maintainer, and a
`run` label on it gets a comment saying so. `REQUESTS_AUTORUN` never starts a Copernicus Marine request. To run one
by hand, on the Mac mini (`uv sync --group cmems` once; the Toolbox login is in `~/.copernicusmarine/`):

```sh
uv run --group cmems python -m om_indicators.producers.cmems_place --place MRGID:5670 --coll mr_eez \
  --indicator cmems:cmems_mod_glo_bgc_my_0.25deg_P1M-m:no3:mean --check      # polygon, windows and job size; no Copernicus call
uv run --group cmems python -m om_indicators.producers.cmems_place --place MRGID:5670 --coll mr_eez \
  --indicator cmems:cmems_mod_glo_bgc_my_0.25deg_P1M-m:no3:mean --publish    # compute and upload
scripts/build_catalog.sh && scripts/publish_catalog.sh                        # then rebuild and publish the catalog
```

## The paper

`node scripts/paper_matrix.mjs` turns the manifest and coverage into the figure and table of what is computed where
(`docs/paper/computed_where.{svg,png,csv}`): one row per metric series, one column per place collection, the places
with values, the years and whether a status is given. It was first made for "Coding Ocean Indicators: Patterns and
People" (PPG-26-197).

## Size budget

`node scripts/size-budget.mjs` after `npm run build`, in gzip: entry JS ≤ 110 kB, all JS except the map chunk ≤ 221 kB (200 until 2026-10-23, 205 until the bar, 210 until Try these, 212 until the Download, 214 until the audit rows, 218 until engine 0.2.0 and catalog 0.8.1),
the map chunk (MapLibre, pmtiles and the map components) ≤ 332 kB (330 until map 0.4.0's Copernicus Marine list), the report's Download (export JS) ≤ 140 kB, the layer's steps and the time bar (time JS) ≤ 16 kB, the place picker (picker JS) ≤ 105 kB, CSS except the map's ≤ 15 kB, the map's CSS ≤ 15 kB.
At the first deploy (2026-10-20) the entry was 86.5 kB and the CSS 6.7 kB. The map chunk has its own budget because
MapLibre is about 230 kB gzip and is loaded only when the Map view is opened. With the two pickers (2026-10-20) the entry is 107.0 kB and the CSS 14.98 kB (107.6 and 15.0 with the place sets: their code is the Map's or lives in the lazy panels, and their rules reuse `om-*` classes): the picker panels and their rules load on the first open, and rules that several components repeated live once in `viewer/src/app.css` as `om-*` classes (gzip is per file, so each copy cost bytes). Nothing was raised for the pickers. With the globe and full screen (2026-10-20) the entry is 108.1 kB (the hash key, three icons and the overlay tokens, which live in the inlined theme files) and the CSS 14.99 kB: the `--map-sea` and `--overlay-*` tokens and the Menu rule are in `brand/themes/*.css` (inlined in the JS), not in the entry CSS. Nothing was raised. With the shared selection and the Select section (2026-10-20) the entry was 109.7 kB and the CSS 14.9 kB before the merge with the globe and the report layouts (the toggling rules of `report/tree.ts` load with the first tick or removal, the gazetteer's index loader and the picker panels on first use; the Tree's look-alike CSS moved rather than grew).  After the three merges of 2026-10-20 (globe, report layouts, shared selection) the entry was 111.3 kB, over budget; the
icon map was 31.5 kB of it, 19.4 kB of that the traced eov- paths, which most views never draw. The generator now writes them
to `src/icons/icon-paths-eov.ts`, loaded the first time an eov- glyph draws, and the entry is 92.6 kB. Raise a budget only with the reason here. Raised to 221 kB on 2026-12-21 for the Report's one time cursor (viewer 0.9.0: 219.8 kB on CI, the deploy of #33 stopped at 219).

With the bar's place suggestions (2026-12-22, viewer 0.11.4) `viewer/src/lib/navSuggest.ts` with `@oceanmetrics/nav/suggest` has a line of
its own, **suggest JS** ≤ 3 kB (2.2 kB, loaded after the first paint). It reaches `@oceanmetrics/places` only through the gazetteer
client's dynamic import: a static import of `layerLabel` moved the package's chunks and read 303.8 kB on the line below. Raised the same day:
**all JS except the map chunk, 221 to 223 kB.** The wiring in the entry (+0.3 kB) read 220.6 kB on a laptop and 221.2 kB in CI, and the deploy
stopped; 223 keeps CI's 1.6 kB of room.

With Copernicus Marine's tiles (2026-12-20) the lazy chunk of the `cmems` kind (`cmemsKind.ts` with its rules and requests, 3.9 kB) has a
line of its own, **cmems JS** ≤ 6 kB, as the engine has: it loads only when a Copernicus Marine layer is chosen. The Map's chunk took the
curated list and the wiring (+0.9 kB, 326.6 of 330), the entry the viewer's own key codec in `layerSlot.ts` (103.1 of 110), the rest 210.3 of 212.
Nothing else was raised.

Raised on 2026-12-20: **all JS except the map chunk, 212 to 214 kB.** The report's Download menu, the Dashboards definition and the `cmems`
kind, merged the same day, read 211.7 kB together on a laptop and 212.2 kB in CI, and the deploy stopped. Of the growth, 0.7 kB is the map
package's key codec (`slot-*`), which the `cmems` kind's lazy chunk now shares with the entry, so the bundler gave it a chunk of its own; it is
counted here because the entry loads it. CI reads up to 1.6 kB more than a laptop on these lines: leave at least that much room before a merge.

Raised on 2026-12-20: **all JS except the map chunk, 214 to 218 kB**, for the audit rows of the viewer (0.2.0): the Place view's rows
(a row per metric, its card on a click: `MetricRow.svelte`, +1.3 kB in the Place view's chunk), the Matrix's one sentence and its key in a
popover (`MatrixBar.svelte`, which took in the old Toolbar), the plain help for units, time steps and the status window, the gazetteer
lookup of a place no metric covers, and the tour for meetings (`tour.ts`, `TourBar.svelte`). Together they read 215.8 kB on a laptop (+4.0;
the entry 105.5 of 110, the CSS 14.9 of 15); 218 keeps CI's 1.6 kB of room. Nothing in the map chunk changed.

With the Map's round 1 (2026-12-21: the sentence and one bar, the places sliced as they are seen, the waiting words, Copy picture)
two lazy chunks have lines of their own, as the `cmems` kind has: **picture JS** ≤ 3 kB (`picture.ts`, 1.7 kB, loaded on the first press
of Copy picture) and **grid kind JS** ≤ 6 kB (`gridKind.ts`, 3.7 kB, loaded with the first grid layer; before, it was in the map chunk).
Moving the grid kind out paid for the rest: the map chunk reads 326.4 kB on a laptop (main 326.7; CI read 328.2 for main), the other JS
215.9 of 218 (main 215.8). Nothing was raised.

With the layer's own steps and the time bar (viewer 0.5.0, 2026-12-21) one more lazy chunk has a line of its own: **time JS** ≤ 16 kB
(`LayerTime.svelte`, the ◀ ▶ Latest of the layer and `@oceanmetrics/timebar`'s `<om-timebar>`, which it registers on first use: 13.5 kB,
11.6 of it the element; loaded with the first grid layer, never on a first load). The component has no stylesheet of its own (the CSS
outside the map is at 14.9 of 15). The grid's rules that only the lazy chunks use (the gazetteer urls, the cell budget, `clampStep`, the
title, credit and unit, `retryOnce` and `problemText`) moved from `gridLayer.ts` (in the map chunk) to `gridSlice.ts` (the grid kind's
chunk, 4.5 of 6), which paid for the Map's lazy import and the gone grids' filter (`gridExtents.ts`): on a laptop the map chunk reads
325.8 kB (main 326.4), the other JS 216.8 (main 217.5), the entry 106.6 (main 107.0). Nothing was raised.

With the place picker as `@oceanmetrics/places-ui`'s `<om-place-picker>` (viewer 0.7.0, 2026-12-21) one more lazy line: **picker JS** ≤ 105 kB.
It is what the picker loads and no page does: its panel with the element (`PlacePanel.svelte`, 16.7 kB, on the first open), the picker's
map (`PickerMap.svelte`, 2.6 kB, the first time a collection's places are shown; MapLibre comes from the map chunk, through
`MapCanvas.svelte`'s module script, because a second importer of `maplibre-gl` made the bundler move it and more into a chunk the pages
share), the gazetteer client the element imports when it connects (`@oceanmetrics/places`, 6.1 kB) and hyparquet's codecs (74.8 kB), which
the client and the engine both load: they count here now, so the engine's line fell from 143.2 to 67.9 kB. 100.3 kB on a laptop. The
panel's few rules are inline or a nested `<style>` (the CSS outside the map stays at 14.89 of 15). The old panel and its tree (1.2 and 0.8
kB) are gone: the other JS reads 215.9 (main 217.4 at viewer 0.6.0), the entry 107.1 (main 106.9: the Popover's Tab through a shadow root),
the map chunk 328.5 (main 328.9). Nothing was raised.

With places-ui 0.3.1 and places 0.7.0 (viewer 0.8.0, 2026-12-21) the **picker JS** reads 101.2 kB on a laptop (100.3 at 0.7.0): the
client's one search (6.7 kB, was 6.1), the element and the map binding (+0.2), and `@oceanmetrics/places/alias` as a chunk of its own
(0.2 kB; `@oceanmetrics/catalog` 0.8.1 still asks for places `^0.6.0`, so its own copy stays in the entry). The viewer reads the places
index through the same client as the element, so its own hyparquet read is gone: the entry reads 106.3 (107.1; Rolldown's runtime
chunk, 0.6 kB, is no longer among the files loaded up front), the other JS 215.4 (215.9). A link that names a collection nobody has computed now loads that client and hyparquet's codecs (81.7 kB, the picker's line)
when it opens. Nothing was raised.

With the one time cursor of the Report and the card embed (viewer 0.9.0, 2026-12-21) the other JS reads 218.9 kB of 219 (215.4 at
0.8.0), the entry 106.4 (106.3), the CSS 14.9 of 15 and the report CSS 5.3 (5.2). The rules (`cursor.ts`), the chart's slider
(`CursorLayer.svelte`) and the bar (`report/CursorBar.svelte`) are in the cards' and the Report's chunks: a lazy chunk of their own was
tried and read 1 kB more (one more shared chunk and its preload). What paid for it: the charts' state is a module-level
`current.cursor` rather than a Svelte context, and the embed sets it where it reads its hash rather than in a `$effect.pre`; each of
those brought one more export of the Svelte runtime chunk, and the renamed imports in every chunk cost 0.3 and 0.6 kB of this line.

With the layer's colour scale as `@oceanmetrics/map` 0.5.0's `<om-ramp>` (viewer 0.11.0, 2026-12-22) one more lazy line: **scale JS** ≤ 10 kB.
It holds the element (`rampDefine`, 5.5 kB, loaded when a layer is drawn) and the ramps as data (`ramps`, 2.8 kB). Every map root
shares the ramps, and they sat in the map chunk until the element imported them too. The map JS reads 325.3 kB (327.8 at viewer 0.10.2),
2.5 kB less: the ramps moved out and the Palette select went (the scale's menu replaces it). Nothing was raised.
Nothing was raised; the line has 0.1 kB left.

With the order (2026-10-20: the ordering rules, the Matrix's drag and drop and keys, the hash keys) the entry is 96.7 kB of 110 (+4.1), the CSS 14.5 kB of 15 (+1.5: the move buttons, the drop bars and the touch rules of the Matrix, the Order control reuses `om-*` classes), the other JS 195.9 kB of 200 (the Order panel, the picker orders and the table order; the map chunk 290.7 kB);
the Order panel (`OrderPanel.svelte`) is a lazy chunk. Nothing was raised.

With the report layouts and maps (2026-10-20) the entry is 107.9 kB (the spec's `ys` key) and nothing in the entry's CSS changed. The
budget script now counts three things differently, and one budget is new: (1) `MapCanvas-*` (MapLibre, pmtiles) and `MapTable-*` count
as the map chunk, because the Map view and the report's two maps share them (MapLibre was inside `MapView-*` before; the map JS is 293.7 kB
of 330 and its CSS 12.2 kB of 15); (2) the Report view's own lazy styles (`ReportView-*`, `LocatorMap-*`, `MapSheet-*`, `PrintableMap-*`)
have a **report CSS** budget of 8 kB, now 4.7 kB (they were 2.1 kB inside the 15 kB "CSS but map", which is now 12.9 kB); the six layouts and
the two maps are new code, loaded only with the report. The other JS (all but the map) is 181.7 kB of 200, the swExport chunk (SVG, PNG, ZIP) 5.7 kB
loaded on Export.

With the layer slot (2026-10-22: `layerSlot.ts`, the `erddap` kind and its protocol, the "Layer under the map" select) the entry is 97.2 kB (the
hash's `layer` codec), the other JS 196.5 kB and the map JS 293.4 kB of 330 (+2.7): the kind's code is in the map chunk, so nothing was lazy-loaded or raised.

With the map packages (2026-10-23: MapLibre 6, `@oceanmetrics/map` with the CARTO basemap and the grid slot, the Period scrubber) the
entry is 97.4 kB (the codec now comes from the package), the other JS 196.8 kB and the map JS 316.3 kB of 330 (+22.9: MapLibre 6 over 5.24,
the package's setup, basemap and grid provider, the grid kind, the scrubber); nothing in the map chunk was lazy-loaded or raised. The engine
is a new lazy chunk with its own line, **engine JS ≤ 160 kB**, now 139.2 kB (`gridSource.ts`: `@oceanmetrics/engine`, Apache Arrow, the mask,
hyparquet's codecs), loaded on the first slice. The budget script tells chunks apart by Vite's manifest (`build.manifest`): a chunk belongs to
a lazy root when only that root's static imports reach it. Outside every line, and printed: DuckDB-WASM's worker scripts (381.3 kB gzip) and
wasm (eh 7.6 MB, mvp 8.7 MB gzip, one of them fetched by the engine's worker), the worker modules (`.mjs`, 147.1 kB: MapLibre's), and the map
package's COG protocol chunks (219.6 kB, requested on the first `cog://`, which no kind registered here makes).

With the compare mode (2026-10-23: `t2`, `anom` and `swipe` in the hash, `compare.ts`, the swipe handle, the kit's Toggle, the slice cache, the
companion slot, the anomaly SQL) the entry is 97.6 kB (+0.2, the hash keys), the other JS 197.0 kB, the map JS 320.0 kB of 330 (+3.6) and the
engine JS 139.5 kB of 160 (+0.3, `gridAnomaly.ts`); nothing was raised.

With the shared cards and the Matrix of build week 3 (2026-10-23) the entry is 102.6 kB of 110 (+5.0) and **the budget of all JS but the map is raised
from 200 to 205 kB**, now 201.8 kB (+4.8 over 197.0). The reason: (1) the viewer's card words, citation with the place clause and Reproduce block now come
from `@oceanmetrics/catalog` 0.3.0 (`cardsFor`, `placeCitation`, `reproduceFor`, `configHash`, `rollups`), the one implementation the places page reads
too; a package module lands whole in one chunk, with every export some chunk uses, so the Drawer's `configHash` in the entry pulls `cardsFor` (the
Place view's) up front with it: +3.4 kB over the copies it replaced, measured with the packages installed and the code unchanged (97.6 -> 100.0 entry,
197.0 -> 200.4 all but the map); (2) the Matrix's summary line, the sort selects, the header counts, the OBIS fold and the pager are entry code (the
Matrix is the first screen): +1.4 kB. Nothing could move to a lazy chunk without moving the Matrix. The CSS is 14.6 kB of 15 (+0.5: the summary bar,
the header counts and the fold button); nothing in the map or the engine changed.

With build week 2's parity rows (2026-10-23: the cell readout, the counts, the Retry, the palette, the year-range Then, `l` and the
Keyboard list) the map JS is 323.9 kB of 330 (+3.9), the engine 139.8 of 160 (+0.3: the patient fetch, the mean), all JS but the map
203.2 of 205 (+1.2: the legend's rows and Retry, `keys.ts` and the Keyboard notice), the entry 103.4 of 110 (+0.7: the Keyboard list),
the CSS but the map 14.8 of 15 (+0.2, the legend's cell table) and the map's CSS 12.5 of 15. Nothing was raised.

The second pass of build week 2 (2026-10-23: the fit by viewport, `placeBox`, the step clamp, the history entry, the cosmetic fixes) adds
0.4 kB to the map JS (324.3 of 330), 0.1 to the entry (103.5 of 110) and to all JS but the map (203.3 of 205); the CSS is unchanged, and the
engine is 140.3 of 160 with engine 0.1.2's `patientFetch` (`c125f2f`), not this pass. Nothing was raised.

With the shared bar (2026-10-23: `<om-nav>` from `@oceanmetrics/nav` 0.1.0, the "Watch these places" links, `OmHeader.svelte` and the inline mark retired) the entry is
101.0 kB of 110, all JS but the map 206.1 kB (was 203.4) and **its budget is raised from 205 to 210 kB**. The reason: the bar's `define` chunk is 4.9 kB gzip and loads
only for the Ocean Metrics instance (`main.ts`: `if (brand !== 'mbon') import('@oceanmetrics/nav/define')`), minus 2.2 kB for the header copy and the mark it replaces.
The alternative, a static import into the entry, would make the MBON instance pay for a bar it never shows. The CSS is unchanged in budget.

With Help -> Try these and the Map tab's "layers · then vs now" (2026-10-23, Ben could not find the layer under the map or Then vs Now
without asking) all JS but the map went from 209.6 to 210.2 kB on the Pages build (209.1 to 209.7 locally), over its 210 kB, and **its budget
is raised to 212 kB**. Trimmed first: the examples carry no sentences in the viewer (their sentences are on oceanmetrics.io `/docs/` "Maps")
and share one hash base, which brought it to 209.5 locally (about 210.0 on Pages), still at the line. The examples are entry code because the
Help menu is on every view; a lazy chunk would count in the same line and gzip worse. The empty-state layer box is the map chunk's (326.3 of 330).

With the report's Download (2026-12-20: HTML, Word and PDF with the QR of the permalink) there is a new line, **export JS ≤ 140 kB**,
now 128.8 kB: `exportRun.ts` and `src/report/export/` (about 9 kB), `qrcode-generator` (7.5 kB) and `docx` (about 112 kB, the
Word writer and the zip it packs with), loaded only when a file is asked for (the QR when Download opens or a print starts). The
alternative, counting them in all JS but the map, would have raised that line by 129 kB for code most readers never load. The
entry is unchanged (102.5 kB), all JS but the map 210.5 kB of 212 (+0.4: the Download menu, the status line and the printed QR in
the Report view's chunk), the CSS unchanged. The script also fails when `docx` or `qrcode-generator` is in the static closure of a
page or of the Report view.

Raised on 2026-12-21: **the map chunk, 330 to 332 kB**, for `@oceanmetrics/map` 0.4.0's Copernicus Marine kind (viewer 0.6.0). The
viewer's own copy of the kind is gone; the Map's chunk now holds what the menu and the old links need before any tile is drawn: the
package's list of 30 layers of four products with `GRID_TO_CMEMS` (about 1.7 kB; the copy listed 11 layers, 0.9 kB), its choices, and its
legend rules, which come along because the choices import `unitText` from the same module (about 1.8 kB; they were in the lazy chunk),
with the Map's wiring and the Depth select (`cmemsWiring.ts`). The map JS reads 328.9 kB on a laptop (325.8 at viewer 0.5.0, +3.1), and
CI read 1.5 kB more than a laptop on this line at viewer 0.5.0 (327.3), so about 330.4 there: 332 leaves CI 1.6 kB of room. The slot and
its WMTS requests stay a lazy chunk, **cmems JS** 3.5 kB of 6 (3.9 before), through `cmemsLazy.ts`: a dynamic import of the package's
entry itself would move nothing out of the Map's chunk, which imports that entry statically too. If the package moves `unitText` out
of `cmemsLayer.ts`, the legend rules can go back to the lazy chunk and this line can come down by about 1.6 kB. The entry is 106.9 kB
(106.6), all JS but the map 217.4 (216.8). Time JS is 15.4 of 16 kB with `@oceanmetrics/timebar` 0.2.0's marks (13.5 at 0.1.0).

Raised on 2026-12-22 (viewer 0.11.6): **cmems JS, 6 to 7 kB.** The swipe's rules moved to `@oceanmetrics/map/compare`, which is
map 0.7.0's, and the viewer went from map 0.5.2 to 0.7.0. The lazy chunk of the `cmems` kind read 4,857 B at 0.5.2 and 6,347 B at
0.7.0, over its 6 kB. Built with map 0.6.0 the chunk is 6,370 B: the growth is 0.6.0's (the slot reads the products registered at
run time and steps a daily layer by day, which the places page's "Add a layer from a URL" uses), and 0.7.0 adds nothing to it. 7 kB
is about 10 % over the measurement. The other lines moved by bytes: the entry 107,277 -> 107,282 B, all JS but the map 220,622 ->
220,627 B (of 223 kB), the map JS 325,284 -> 325,634 B (map 0.7.0 in the Map's chunk, the swipe's placement through the package's `swipeRuns`).

With the colour scale (viewer 0.11.8, 2026-12-23) one more lazy line: **range JS** ≤ 11 kB (8.3 kB on a laptop, about 1.3 times). It
is the scale's state (`map/scaleState.ts`, what `<om-ramp>`'s chooser is handed, loaded with the first layer that has a scale), the
chooser's own colour scale section (`@oceanmetrics/map` 0.10.0's `rampScaleMenu.js`, which `<om-ramp>` `import()`s), the
`@oceanmetrics/map/scale` words they share, and the reader of the places' statistics (`@oceanmetrics/map/scale/read`, loaded when a
fixed mode or the open chooser needs it; its ZSTD codec only for a file read by its columns). fzstd, which the reader shares with the
place picker's client and the engine, stays on the picker's line (102.0); the number format the element shares with the section stays
on scale JS (9.4 of 10). The state is plain TS, so it takes no Svelte helper into the entry, and it has no styles (the chooser's are
the element's). The hash reads the key with the package's own `parseScale` and `formatScale` (`@oceanmetrics/map/layers`, its link
module alone): the entry reads 107.9 kB (107.5 on main), the other JS 221.5 (220.9; map 0.9.0's `GridSlot.outside()` in the chunk the
Map's lazy parts share). Nothing was raised.

## Analytics

Off unless the repository variable **`VITE_GA_ID`** (Settings -> Secrets and variables -> Actions -> Variables) holds a
GA4 measurement id. `pages.yml` passes it to `vite build`; `viewer/src/lib/ga.ts` `gaId()` keeps it only when it matches
`^G-[A-Z0-9]{4,16}$`, and `navAttrs()` (`viewer/src/lib/brand/brand.ts`) sets it on the bar as
`<om-nav data-ga data-ga-keep="view" data-ga-title="Ocean Metrics Dashboards">`. The bar (`@oceanmetrics/nav` >= 0.2.0,
its README "Analytics") loads gtag.js once, with `anonymize_ip`, no Google signals and no ad personalization, and sends a
page_view on load and on each step (pushState, hashchange) with a rebuilt `page_location`: origin + path + the hash's
`view` and nothing else (no place, selection, period or report title). The page_title is fixed because a report's
document title is the reader's own title. The MBON instance (`?brand=mbon`) has no bar and so no analytics, and the
embeds load none. No id is written in the repo. The bar's loader adds 0.8 kB to the lazy nav chunk ("JS but map" 209.0
of 210 kB on 2026-10-23).

- `npm test`: `viewer/src/lib/ga.test.ts` (the id rule, and `scripts/check-ga.mjs` on small dists) and the `navAttrs`
  cases in `brand.test.ts`.
- `npm run check:ga` (after a build; `pages.yml` runs it with `--id "$VITE_GA_ID"`): no page carries a gtag.js script
  tag, and a measurement id is in the bundle exactly when one was given.
- In a browser: places' `web/scripts/ga-e2e.mjs --url <preview>/dashboards/ --id G-TEST000000 --keep view` (this repo has
  no Playwright) checked both builds on 2026-10-23.

The GA4 stream's enhanced measurement "Page changes based on browser history events" must be off (the nav README says why).

## Brand and icons

- **The bar:** the Ocean Metrics instance wears the shared bar of the apps and the site, `<om-nav current="indicators">`
  ([`@oceanmetrics/nav`](https://github.com/oceanmetrics/platform/tree/main/packages/nav) 0.1.0: the mark, the three doors, place search, "What changed" and Docs).
  The lens word, the Help menu, Feedback and the theme toggle sit in its slot; `theme` is the viewer's resolved theme (`navAttrs()` in `viewer/src/lib/brand/brand.ts`),
  "What changed" goes to `https://oceanmetrics.io/alerts/` (the feeds and the subscription form). The element is a lazy chunk (`main.ts`:
  `if (brand !== 'mbon') import('@oceanmetrics/nav/define')`), and the MBON instance keeps the kit's `Header` and never loads it. The earlier copy of the kit's Header
  (`OmHeader.svelte`) and the inline mark are retired.
- **Themes** (`brand/themes/`): `oceanmetrics` maps the [Ocean Metrics brand v1](https://oceanmetrics.io/brand/v1/)
  onto the semantic tokens of [`@marinebon/ui`](https://marinebon.org/ui/) (teal brand, one sun action with dark ink);
  `mbon` is the kit's own tokens. The viewer switches with `?brand=oceanmetrics|mbon` and `?theme=light|dark`.
  Floating panels (the pickers, the drawer, the kit Menu, the full-screen side column) wear `--overlay-bg`, `--overlay-border` and `--overlay-shadow` (defined in both theme files): in dark mode a lighter surface, a visible rim and a deep shadow, so they stand off the page; in light mode the kit's own border and shadow. Text on them stays AA (body 6.3:1 in the Ocean Metrics dark, 8.6:1 in MBON dark).
- **Icons** (111 glyphs in the families `ui- view- el- depth- onms- eov- place- st- tr- cell-`): published at
  [oceanmetrics.io/brand/v1/icons/](https://oceanmetrics.io/brand/v1/icons/) as a `<symbol>` sprite
  (`om-icons.svg`), CSS masks usable from any page (`icons.css`: `<i class="om-i om-i-st-above"></i>`) and the
  contact sheet. Glyphs from `brand/v1/` stay byte-identical (`brand/icons.lock.json`); new ones are additive.
- **Statuses** are statistical, relative to the place's own record: `st-above`, `st-within`, `st-below`, `st-none`
  and `tr-up`, `tr-flat`, `tr-down` differ in shape and read without colour. They are not ONMS condition ratings.
- **Favicons** (`brand/favicons/<theme>/`): an SVG mark, ICO, 16/32 px PNG, apple-touch, maskable icons, an og:image
  and a `head.html` to paste verbatim. MBON publishes only a 48 px favicon, so its larger icons are upscales.

## Credits

- Icons: [Material Design Icons](https://pictogrammers.com/library/mdi/) (Pictogrammers, Apache-2.0), plus glyphs
  generated in `brand/`.
- GOOS EOV badges: Credit: Global Ocean Observing System (GOOS). Used unmodified; see
  [`assets/goos-eov/SOURCE.md`](assets/goos-eov/SOURCE.md). The monochrome `eov-` glyphs are adapted from the GOOS EOV
  icons (Martín Míguez et al. 2026, *Front. Mar. Sci.* 13:1737002, CC BY): traced, monochrome, rescaled.
- `iea-sd` follows the CCIEA convention of `PlotTimeSeries()` in [ecoidx](https://github.com/marinebon/ecoidx).
