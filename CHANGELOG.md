# Changelog

The viewer's version is `package.json`'s; the Python package (`pyproject.toml`) has its own and changes only when its code does.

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
