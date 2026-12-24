# Changelog

The viewer's version is `package.json`'s; the Python package (`pyproject.toml`) has its own and changes only when its code does.

## 0.11.10 (2026-12-24)

- **The Data menu item stays in the top bar.** It was missing here while the site's other pages showed it
  (`@oceanmetrics/nav` ^0.7.0, whose default items now include it).

## 0.11.9 (2026-12-24)

- **More numbers on the colour bar** (asked for by Frank Muller-Karger): the layer's bar on the Map labels its ends and its
  middle on a phone, and the quarters too on a larger screen, five values in all, fewer only when they would not fit in the
  legend's width (`@oceanmetrics/map` ^0.10.3).

## 0.11.8 (2026-12-23)

- **One control for the layer's colours, the same in every app** (Ben: "We need consistency across apps"; Frank Muller-Karger had
  asked whether the scale under the SST was rescaled every day: it was, and that stays the default). A click or a tap on the
  layer's colours under the Map opens `@oceanmetrics/map` 0.10.2's `<om-ramp>` chooser, as on the places pages and in the Atlas: the
  palettes and Reversed, then the **colour scale**, each choice with its numbers and where they come from, carried in the hash as
  `scale`:
  - **This day** (or This month; the default, no key): the slice's own range, in a compare the union of both periods, as before.
  - **This place, whole record** (`scale=place`): the lowest and highest daily cell value over the whole record of the places
    drawn, from their published statistics (the footer of each place's statistics file, one range request, read when the chooser
    opens). With several places drawn it is the union of their records ("the 3 places drawn (2 more have no published statistics)").
  - **Whole dataset** (`scale=dataset`): the dataset's range as its ERDDAP states it.
  - **Custom** (`scale=<min>:<max>`): two numbers, filled with the range drawn now and checked before they apply.

  A fixed choice holds the scale across days and months, and in a compare both periods draw on it. Cells beyond it take its end
  colours, and the line under the colours says how many do. Under the difference (`anom=1`) the colour scale's choices are disabled
  and say why: the difference keeps its own scale, centred on zero. Choosing another layer keeps the mode but drops a custom pair.
- **Copernicus Marine's tiles**: the same chooser offers their server's range (Whole dataset, the default) and Custom, which their
  server then draws over (`scale=<min>:<max>`, `CmemsSlot.setRange`; the hash keeps only a custom pair for a `cmems:` layer).
- The rules, the words, the chooser and the reads are `@oceanmetrics/map` 0.10.2's (`/ramp`, `/scale`, `/scale/read`, and
  `parseScale`/`formatScale` from `/layers` for the hash), shared with the places pages and the Atlas; the earlier ids of a place
  come from `@oceanmetrics/places/alias` (`earlierPlaceIds`, places 0.8.5). None is copied here. `map/scaleState.ts` (plain TS,
  tested) only hands the chooser its state and reads the ranges. `@oceanmetrics/catalog` 0.8.3 and `@oceanmetrics/places-ui` 0.3.3
  take places ^0.8.0, so the app keeps one places copy.
- Keyboard: Tab reaches the colours, Enter opens the chooser, Tab and Enter on a colour scale choice set it (the history entry is
  replaced) and the focus comes back to the colours; Esc closes it (`keys.mjs`). On a phone a tap opens it.
- Reversed turns the layer's own palette round (map 0.10.1): with no `pal` it did nothing; now `CRW_SST` gives `pal=thermal_r`.
- The colours open their chooser whichever loads first (map 0.10.2): Svelte sets a defined element's property from `choose=""`,
  which 0.10.1 read as false, so the chooser did not open when the element was defined before the legend rendered.
- Size budget: one new lazy line, **range JS** ≤ 11 kB (8.3 kB: the scale's state, the chooser's own colour scale section that
  `<om-ramp>` loads, the words they share and the statistics reader). The hash's read of the key costs the entry 0.4 kB (107.9 of
  110). All JS but the map is 221.5 of 223 kB on a laptop (220.9 on main); scale JS 9.4 of 10. No budget was raised.

## 0.11.7 (2026-12-22)

- A page left open over a deploy reloads itself once into the new build when it next loads a part whose file the deploy
  removed, instead of failing: the Map stayed on "Loading the map..." with a 404 for the old `MapView` chunk until a hard
  refresh (seen 2026-12-22). Both entries, the viewer and the embed route, call `@oceanmetrics/nav/fresh`
  `reloadOnStaleChunks()` (nav ^0.6.0) before they mount; it never reloads twice within a minute. The MBON instance gets
  it too (it is not the bar).

## 0.11.6 (2026-12-22)

- The compare swipe's rules come from `@oceanmetrics/map/compare` (`@oceanmetrics/map` ^0.7.0), shared with the Atlas, and the
  viewer's copies are gone (`swipeLayers.ts` and the swipe part of `compare.ts`, with their tests): the placement of the scissor
  pairs, the scissor box, the handle's fraction, keys and slider words. No change in behaviour: Then left, Now right, the same
  keys (arrows 5 %, Shift 1 %, PageUp/PageDown 25 %, Home/End) and the same words.
- `@oceanmetrics/map` 0.5.2 -> 0.7.0 also brings 0.6.0's Copernicus Marine slot (products registered at run time, daily layers),
  which the Map's own list does not use yet.
- Size budget: cmems JS 6 -> 7 kB (6,347 B: the growth is map 0.6.0's, README "Size budget"). All JS but the map 220.6 of 223 kB.

## 0.11.5 (2026-12-22)

- `@oceanmetrics/nav` 0.5.1: a redraw of the top bar (a theme change, for one) keeps its phone menu open and the search field's
  text and focus.

## 0.11.4 (2026-12-22)

- **The top bar's "Search places" suggests places as you type** (`@oceanmetrics/nav` 0.5.0), from the gazetteer's index
  through the place picker's client: the name, its layer and its id, at most 8, one per place. The arrows and Enter, or a
  click, open the place's page on the places site; Enter with nothing chosen searches there as before. A lazy chunk
  loaded after the first paint, with its own size line (`suggest JS`, 2.2 kB gzip of 3); the entry grew 0.3 kB (107.3 of 110).
- Size budget: all JS except the map chunk 221 -> 223 kB (CI read 221.2 kB with the wiring and stopped the first deploy of 0.11.4).

## 0.11.3 (2026-12-22)

- `@oceanmetrics/map` 0.5.2: the Map's colour scale keeps its colours in Windows high contrast (forced colors) and in
  print, where browsers otherwise drop background colours; its edge and marker take the system's colours.

## 0.11.2 (2026-12-22)

- An old link to a Copernicus Marine metric opens it. The 15 metrics were `erddap:cmems_*` ids (USF's ERDDAP) until
  2026-12-21 and are `copernicus:<dataset>:<variable>:mean` since 0.10.0. A link that names one by its old id, in the open
  cell, the Map's metric, the selection (`ii`, `ix`) or the custom order (`io`), now reads it under its new id and writes
  that id back (`names.ts` `RENAMED_METRICS`, regression `old-copernicus-links`). A catalog's own names leave metric ids
  alone. JS but map 219.8 of 221 kB.

## 0.11.1 (2026-12-22)

- `@oceanmetrics/map` 0.5.1: the line of a Copernicus Marine layer names its palette in words ("viridis, reversed", not
  the server's style `cmap:viridis,inverse`) and says the range is the one Copernicus Marine sets, no longer that its
  colours are fixed.

## 0.11.0 (2026-12-22)

- **One colour scale, with the palette chosen on it.** The Map's layer scale is `@oceanmetrics/map` 0.5.0's `<om-ramp>`, the
  same element as on the places pages and the Atlas. The bar has ticks under its ends with the low and high values and the
  units. A click on it opens the palettes: first those that suit the layer (its own, then viridis, cividis, plasma, magma,
  inferno and gray for a magnitude), then **All palettes**, with a **Reversed** switch. The new colours fade in. The choice
  is the hash's `pal=` as before, so old links keep their palette. The Palette select is gone; its rule `rampChoices` went with it.
- **Copernicus Marine's tiles take a palette too**, of the 19 its server draws, reversed by its `inverse` option
  (`CmemsSlot.palettes`, `setRamp`). The layer's own palette is read from the slot before `pal=` is given to it.
  `SERVER_DRAWN_LINE` now names Compare and Difference only.
- Size: the scale has a line of its own, **scale JS** ≤ 10 kB (8.2 kB: the element and the ramps as data, which every
  map root shares). The map JS reads 325.3 kB (327.8). Nothing was raised.
- **The catalog build no longer reads USF IMaRS's re-serves of Copernicus Marine** (`erddap_places.is_usf_reserve`,
  `drop_usf_reserves`). Items such as `cmems_altimetry` are still on the requests list and in the store, which is right:
  they are never deleted. But they wrote `erddap:cmems_altimetry:*` values, metrics that config no longer has since the
  `copernicus:` family replaced them, and the manifest refused the catalog after run 50933699611 (270 units published,
  all PASS). They are skipped and named in the summary (`usf_reserves`). The Python package (`om-indicators`) goes to 0.3.1.
  The test fixtures' stand-in datasets `cmems_phy` and `cmems_bgc` are now `coastal_phy` and `coastal_bgc`.

## 0.10.2 (2026-12-22)

- **Sea ice only where it can occur, on the Map too.** "Layer under the map" offers Copernicus Marine's nine sea-ice
  fields only when the places drawn reach 35 N or 50 S, the rule the places pages use (`@oceanmetrics/map` 0.4.3,
  `withCmemsChoices(choices, { box, current })`). The box is `cmemsWiring.ts` `menuBox`: a whole group by its extent, a
  group drawn in part by the centres of the places chosen (by its extent when one has no centre, and always for a
  derived group), so the Florida Keys alone get none and the sanctuaries all nine. A sea-ice layer a link names is kept.

## 0.10.1 (2026-12-22)

- A dispatched request for a Copernicus Marine dataset (`cmems_mod_...`) names its metric `copernicus:<dataset>:<variable>:mean`,
  as the daily job does since 0.10.0 (`requests.yml`; the step's jq is run by a test).
- **Coral Reef Watch's 3 April 1996 can reach the published files.** Nine sanctuaries' `dhw_5km` files (both variables)
  lack it: their chunks were fetched before the ERDDAP served that day. `config/filled_days.tsv` names it;
  `stats_unit.sh gate` hands it to `om-extract compare --allow-filled` (om-extract 0.7.1), so a fresh fetch that adds it
  passes, and the daily dispatch's `refetch_filled` input (`OM_REFETCH_FILLED`, never the schedule) has `compute` fetch
  again the chunks that hold it (`--refetch`), once.

## 0.10.0 (2026-12-22)

- **The 15 Copernicus Marine series come from Copernicus Marine again.** Salinity, bottom temperature, mixed layer
  depth, pH, DIC, pCO2, oxygen, nitrate, phosphate, silicate, iron, chlorophyll, phytoplankton, zooplankton and primary
  production at the 18 sanctuaries came from USF IMaRS's ERDDAP re-serves, which USF dropped on 2026-12-21. Their 270
  units are now computed by om-extract 0.7.0 from Copernicus Marine's own STAC and ARCO Zarr stores (`--cmems`), with no
  ERDDAP: the same rule, mask and SQL, the surface level, the analysis-forecast record ended 15 days before the run
  (2021-10 to 2026-11 for the monthly ones; the daily physics to 15 days ago), weekly. Florida Keys gets them for the
  first time under its NOAA outline.
- **The metric ids change**: `erddap:cmems_salinity:so:mean` is `copernicus:cmems_mod_glo_phy-so_anfc_0.083deg_P1M-m:so:mean`,
  and so on for the 15 (`config/indicators.yml`); a saved link to an old id finds no metric. The `copernicus` family
  (`manifest.PRODUCERS`: om-extract, the dataset cited by Copernicus Marine's line, described by Copernicus Marine's STAC)
  is read by the same adapter. The shorts say "2021–" where they said "2021–25".
- The accept list of the mask fix keeps 22 lines: the 69 USF units left with their units. The Python package
  (`om-indicators`) goes to 0.3.0 (the family, `manifest.copernicus_dataset()`, `erddap_places.dataset_doc()`,
  `requests.job_family()`).

## 0.9.1 (2026-12-21)

- **Papahanaumokuakea's grid slice shows on the national map.** `@oceanmetrics/map` 0.4.2 never simplifies a grid slot's
  cells away (MapLibre's default tolerance dropped every 0.05 degree cell of a place far from the frame at zoom 2.6, so the
  monument was blank until one zoom step in).
- `@oceanmetrics/catalog` 0.8.2 (one copy of `@oceanmetrics/places` in the bundle) and `@oceanmetrics/places-ui` 0.3.2 (the
  place picker's pager stays in reach on a phone). Sizes: JS but map 219.2 of 221 kB, map JS 327.5 kB.

## 0.9.0 (2026-12-21)

Several places, one cursor (audit 2026-12-19): one time cursor for every chart of a Report.

- **One date on every chart of a Report.** Pointing at a date on any chart of the Cards (swimmer and diver), Small multiples or
  Dossier layout draws a rule at that date on every chart, with each series' value there; the bar above the charts says the date
  once. A series with no period at that date reads its nearest period of its own grain and says which (its own period, the
  record's first or last, or "no value" for a gap).
- **Pin the date.** A click, a tap or Enter pins it as the hash's `t`, the period the Map reads too, so a link keeps it and the Map
  opens on it; Esc or **Clear the date** unpins. A pin replaces the history entry, as the Map's steps do.
- **By keys and screen reader.** Every chart is a slider (Tab reaches it; ← → step, Home and End, Enter pins, Esc unpins), its value
  text says the date, the value and whether it is pinned, and a pin or an unpin is announced. Help ▾ → Keyboard shortcuts lists the keys.
- **Embeds too.** A card embed (`embed/#card=…`) has the cursor on its chart, pinned as its own `t=` (new embed key), which the link
  back to the app carries. A still figure (`fig=1`) has none.
- A pin changes no value read: the Report's layouts do not reload their values when `t` changes.

## 0.8.0 (2026-12-21)

The place picker takes `@oceanmetrics/places-ui` `^0.3.1` and `@oceanmetrics/places` `^0.7.0` (now a dependency of its own).

- **One place search for every app.** The picker's search ranks places as the places page does: the best match first, and one typo
  forgiven (`montery` finds Monterey Bay). A near miss comes after every true match.
- **The search says how many places match in all** ("8 of 22 places" for `montery`), counting only the places the picker offers.
- **A whole collection is lit on the picker's map.** With the EEZs chosen whole (`coll:mr_eez`), every EEZ on the map is drawn as chosen,
  as every row of the table is ticked. Before, the map showed none of them as chosen.
- **The map beside the table is the height of the pane.** The table scrolls in its own box beside it, with its header and the pager in
  view. On a phone the map is a band above the table, and fills it on a short screen too (it no longer keeps a height of 12rem of its
  own, which cut its bottom off). The viewer's own rule for the map's pane (a sticky map with a height of its own) is gone: the element
  does it.
- **The gazetteer's places index is read once.** The viewer and the picker read it through one client, so it is one request of 5.3 MB
  whichever of them asks first. Before, opening a collection in the picker made 21 requests for it (the viewer's 20 range requests for
  four columns and the picker's whole file): 8.5 MB with the browser's cache off, and the file decoded twice. A link that chooses a
  collection with places nobody has computed (`pi=coll:mr_eez`) now reads the whole file when it opens (5.3 MB in one request, where it
  read 2.9 MB in 20), and opening the picker after it reads nothing more.

## 0.7.0 (2026-12-21)

The place picker is `@oceanmetrics/places-ui`'s `<om-place-picker>` (`@oceanmetrics/places-ui` `^0.2.0`), the one the Atlas uses (audit
IND-11: the place picker was a list of names and ids with no map; the Dashboards part of PLT-01).

- **A map in the place picker.** A collection's places are a table beside a map of them: a click on the map chooses a place, the place
  under the pointer lights its row, and the map frames the collection when it opens. A collection the gazetteer has no tiles for
  draws nothing, and the table still chooses. On a phone the map is a band above the table.
- **The collections by theme** (Protection, Habitat, Energy, Boundaries, ...), each with its number of places and its kind of place; one
  search over places and collections; a collection's places with a filter, Chosen only, Choose all and Choose none, 100 a page, with
  each place's area; the chosen places as chips with ×.
- **A whole collection is one choice.** Choose all chooses the collection as one entry and one chip ("All 285 of Marine Regions Exclusive
  Economic Zones"): the rule `coll:<slug>`, as before. Unticking one of its places keeps the collection and leaves that place out
  (`px=`). Places chosen one by one are their ids. At most 300 entries; a whole collection counts as one.
- **On the map.** On the Map view, the collections the map draws carry the mark "on the map" in the picker.
- **Place sets** stay ticks of their own, above the picker ("Ocean by jurisdiction"); their collections show as whole collections in it.
- **Keys.** The picker opens with the focus on the selection's first collection; Enter opens it, Shift+Tab reaches the search box, ArrowDown
  goes from the search box to the first hit, Enter or Space chooses it; Esc clears the search first, then closes the panel. Tab stays in
  the panel through the element's own controls. Typing `l` in the picker's search box on the Map no longer turns the compare mode on.
- **The Place view's picker** is the same element: the collections with a computed place, and a choice opens that place.
- Old links read as before: `pi=coll:places`, `NMS:` ids, `set:` rules, and the old keys (`colls`, `xp`, `coll`) are the same selection.
- Removed: the place tree and its rules (`pick/placesTree.ts`), which the element replaces. The gazetteer's places are still read by the
  viewer the first time the picker reads its index, for the Matrix's rows of places nobody has computed.

## 0.6.0 (2026-12-21)

- **Copernicus Marine's tiles come from `@oceanmetrics/map` 0.4.0** (`@oceanmetrics/map/cmems`). The viewer's own copy of the
  `cmems` kind is gone (`cmemsKind.ts`, `cmemsLayer.ts`, `cmemsWmts.ts`, `cmemsChoices.ts` and their tests, now the package's).
  The kind still loads lazily, with the first such layer. The key codec is the package's again: it reads `cmems:` keys itself.
- **30 tile layers, grouped by product.** "Layer under the map" offers the layers of four products: the Physics Reanalysis and
  Biogeochemistry Hindcast (multi-year, from 1993), and the Physics and Biogeochemistry Analysis and Forecast. There were 11
  layers. They are listed after the grids of the metrics. The labels are the names in the capabilities, with the units in
  words, for example "Salinity (PSU)".
- **An old link to a grid that USF removed opens its tile equivalent.** `layer=grid:cmems_salinity:so`, or any other key in the
  package's `GRID_TO_CMEMS` (an `erddap:` key works too), draws the Copernicus Marine layer of the same quantity. The hash is
  rewritten in place (`replace`), so Back does not return to the dead link. A grid of the metrics that has a tile equivalent is
  no longer offered next to it.
- **Depth.** A 3-D layer has a **Depth** select: its top level first, then every level it lists. The hash keeps the level as
  `lvl=<metres>`, which is read only on the Map with a `cmems:` layer. It is a key of its own because `depth=` is the reading
  depth (`skim|swim|dive`) that every view shares. The listed level nearest `lvl` is drawn, and the legend says so ("at 110 m
  depth"). Changing the depth moves the tiles of the same layer. The level carries over to another Copernicus Marine layer.
- **Marks on the time bar** (`@oceanmetrics/timebar` `^0.2.0`). The time bar under the Map marks the record high, the record low
  and the latest value of the selected place's record. The marks differ in shape, not in colour. Each mark is a button that moves
  the map to its date, as a move of the cursor does.
- As before, the legend names the layer and the month drawn. The credit line is the package's ("E.U. Copernicus Marine Service
  Information; <product>; <DOI>; tiles from Copernicus Marine's WMTS"). Compare stays off for these tiles and says why.
- **Size.** The map chunk's budget goes from 330 to 332 kB. The Map's chunk now holds the package's list of 30 layers and the
  legend rules that come with it: 328.9 kB on a laptop, about 330.4 kB on CI. The slot and its requests stay a lazy chunk
  (`cmems JS`, 3.5 kB) through `cmemsLazy.ts`. README "Size budget" has the details.

## 0.5.0 (2026-12-21)

- **Days on the Map.** A grid layer now steps through its own record. Under the Period, a row shows the step on the map,
  with ◀ for the step before, ▶ for the step after, and **Latest**. A daily layer such as Coral Reef Watch SST
  (`layer=grid:dhw_5km:CRW_SST`) is written as a day, `t=2024-07-15`. A monthly layer is written as a month, `t=2024-08`, as
  the Period writes it. A missing day or month is skipped. The legend names the step that is drawn. A `t=2024-07` link
  still draws 1 July and colours the places by the same period as before.
- **Stepping is instant.** After each slice, the steps either side of it are fetched in the background, one request at a
  time, so ◀ and ▶ draw from memory. The slice cache is now `@oceanmetrics/engine`'s `sliceCache` (engine 0.2.0), the same
  rules as before: a step asked twice is fetched once, and Compare and Difference share it.
- **The time bar under the Map** (`@oceanmetrics/timebar` 0.1.0). With a grid layer, the selected place's record of the
  map's metric is charted under the map, with its cursor at the map's date. When the map draws only one place, that place
  is used. Moving the cursor, the arrow keys, Play, Latest, Record high and Record low all move the map. Play waits for each
  step to be drawn. The bar uses the values the Map has already read and makes no request of its own. It loads only with
  a grid layer.
- **A layer its server no longer holds is not offered.** "Layer under the map" leaves out every variable of a grid
  whose ERDDAP answered "Currently unknown datasetID" when the gazetteer last measured it (`index/grid_extents.json`,
  `error`). Today that is the ten CMEMS grids that USF took down, which failed when chosen. Any other failure, such as a
  timeout or a certificate error, leaves the grid offered. A layer the link names stays in the menu. Without the file,
  the menu is as before.

## 0.4.1 (2026-12-21)

- **Engine 0.2.0 and catalog 0.8.1** (`@oceanmetrics/engine` `^0.2.0`, `@oceanmetrics/catalog` `^0.8.1`). A map layer whose
  server does not hold the dataset now fails in one request, not after six (about 8 s). A citation without its own Values
  clause now says "Values: Ocean Metrics Dashboards".

## 0.4.0 (2026-12-21)

The data rows of the audit (IND-06, IND-07, IND-13 and a daily metric one day behind its source). The Python package
(`om-indicators`, `pyproject.toml`) goes to 0.2.0 with them: the adapter, the coverage parts' validation and `om-ind validate`.

- **A daily metric is one day behind its source.** The erddap-places adapter writes `day` rows for a daily record (a step of
  one day or less): the last 365 days, each day's area-weighted value as published (with its cell SD; class shares for a
  categorical one), so the last row is the source's last day. Month and year rows stay complete periods only. A metric's
  row in the Place view offers the days next to the months.
- **Data through (IND-06).** Every coverage row carries `through` and `through_grain`: the latest period with a value at any
  grain of that place and metric. A Matrix cell says "data through 2026-12-18" as its tooltip and in its accessible name, a
  card after its unit.
- **Ended series (IND-07).** Coverage marks a series `ended` when its `through` is more than 365 days, 12 months, 3 years or
  1 decade (at the grain of `through`) before the build date (`coverage:build --as-of`, default today). Cells say "· ended",
  the metric picker tags an ended metric, and the Matrix leaves out a metric whose series have ended at every place on
  display with a value (the bar's sentence counts them), unless the metrics without values are shown or the metric was
  named by hand.
- **Coverage in parts (IND-13).** The coverage builder also writes `coverage/index.json` and, per group,
  `coverage/coll=<group>/slim.parquet` and `full.parquet`; `publish_catalog.sh` publishes them and `om-ind validate` checks
  them against the table. The Matrix's first load reads the index and the slim files of the groups on display instead of
  the whole table: 622 kB instead of 2,460 kB for the default Matrix. A catalog without the parts is read whole, as before.
- `viewer/scripts/first-load.mjs` measures the bytes of the first load from a built viewer and a catalog folder.

## 0.3.0 (2026-12-21)

The Map's audit rows (round 1).

- **A one-click layer that stays up (IND-01).** "Add SST, latest day" draws Coral Reef Watch SST (`grid:dhw_5km:CRW_SST`, PacIOOS) at
  its latest day; MUR monthly (the oceanmetrics mirror, which drops it at times) stays in the select by name, and when its server
  says the dataset is unknown the legend offers Coral Reef Watch instead. The Try these examples use Coral Reef Watch too.
- **One sentence, one bar, the map first (IND-09).** "Sea surface temperature (CRW, 5 km) by status for National Marine Sanctuaries
  (15 places mapped), 2025 (latest). Under the places: sea surface temperature, daily (Coral Reef Watch, 5 km), 19 Dec 2026, its last
  step." The controls are one bar of selects (By month, year or decade; Colour by; Method; the layer; Palette; Compare), the
  Period scrubber is under the map, and on a phone the controls fold behind one button.
- **The places are sliced as they are seen (IND-14).** The selected place first, then the places in view as they come into view;
  the legend says how many wait. The Florida Keys with Coral Reef Watch draws in 3 to 6 s, not after every sanctuary.
- **Copy picture.** A button on the map copies the map with its sentence, legend and credit line as one PNG (or saves it where the
  browser cannot copy a picture).
- **The map says what it waits on.** "Layer: asking pae-paha.pacioos.hawaii.edu for 19 Dec 2026 · 3 s…", the outlines, the grid
  around the places, a retry and its try, the engine starting, the record of the metric.
- **A link that names a day reads cleanly.** `grain=day&t=2026-12-01` draws the places at that month (or the latest when the record
  ends before it) and the layer at that day; the Period handle no longer jumps to the first period.

## 0.2.0 (2026-12-20)

The audit rows of the Dashboards viewer.

- **One place page, map first (IND-02).** The Place view leads with the place's page in Places (`/places/p/<id>/`, the map and
  everything known there) and the same place on the Dashboards Map.
- **The Matrix says itself in one sentence (IND-08).** "11 of 20 metrics have values for these 18 places, latest 2025. Cells, relative
  to each metric's own record: 11 above, 94 within, 12 below, 19 without a status." The legend moved into a "How to read a cell" popover
  with short help; the toolbar, the legend strip and the second count are gone. "Show the 9 without values" toggles `empty=1`.
- **A place lists a row per metric (IND-10).** Grouped by section, with the card's own words (value, period, spark, status, trend);
  a click opens the whole card under the row, and only then reads its values file.
- **The metric picker folds what cannot have data (IND-12).** Series that none of the chosen places has go last, closed, under "Not
  available for these places".
- **A wrong place link says so (IND-15).** `#view=place&place=<id>` for an id the gazetteer does not hold: "`<id>` is not a place in the
  gazetteer", with a search of the places. A place the gazetteer holds but no metric covers links to its page in Places. An unknown
  `ind=` says it is not in the catalog.
- **Plain words for jargon (IND-16).** "Main metric of each series only" (was "Leads only"), "Group by" with the three vocabularies by
  name and source, "Time step" (was grain), the status methods as Mean ± 1 SD, Percentiles and Values only, the detail levels as Value
  only, With the recent record and With the source. Each metric's unit says its time step and the length of its status window on
  hover; the chart's key says what the recent window is compared with.
- **Phone layout.** At 390 px the Select section's labels sit beside their buttons, the Matrix's headers leave out the move buttons
  (Alt and an arrow still move one), the Place view's rows put the status under the title, and the key and the pickers are sheets.
- **A tour for meetings.** `#tour=meeting:1` (Help ▾ → "A tour for meetings") steps through six views with Back and Next in a bar
  above the page; `tour=<id>:<n>` is a new hash key, written last.
- The size budget of all JS but the map is 218 kB (was 214): README "Size budget".
