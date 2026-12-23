// the viewer's size budget (README "Size budget"): gzip sizes of the built JS and CSS. raise a budget only with the
// reason written in the README. the Map view's chunk and the shared MapCanvas chunk (MapLibre, pmtiles and the map components, with MapLibre's own
// stylesheet) is loaded only when the Map is opened, so it has its own budget and the rest of the app keeps its own. the
// lazy engine chunk (gridSource.ts: @oceanmetrics/engine, Apache Arrow, the mask, the GeoParquet codecs; loaded when a
// grid slot asks for its first slice) has its own line too, and so does the lazy Copernicus Marine chunk (the cmems kind's slot,
// rules and WMTS requests, loaded when a Copernicus Marine layer is first chosen on the Map; 2026-12-20; since viewer 0.6.0 the
// package's `@oceanmetrics/map/cmems` slot and requests through cmemsLazy.ts, while the Map's chunk holds its list of layers), and the
// Map's Copy picture (picture.ts, loaded on the first press; 2026-12-20), and the grid kind of the layer slot (gridKind.ts, loaded
// with the first grid layer; 2026-12-21), and the layer's own steps with the time bar (LayerTime.svelte and <om-timebar>, loaded
// with the first grid layer; 2026-12-21), and the place picker (<om-place-picker> in its lazy panel, its map and the gazetteer client;
// 2026-12-21). outside every line, and printed: DuckDB-WASM's worker scripts
// and wasm (fetched by the engine's worker), the workers (.mjs), and the map package's COG protocol chunks (on the first
// cog:// request, which no kind registered here makes). the report's Download (exportRun.ts, src/report/export/, and the
// `docx` and `qrcode-generator` libraries they import()) has its own line too: it loads only when a file is asked for. chunks
// are told apart by Vite's manifest (build.manifest): a chunk belongs to a lazy root when only that root's static imports
// reach it. the libraries of the Download must never be in the static closure of a page or of the Report view (checked below).
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

const DIST = new URL('../viewer/dist/assets/', import.meta.url).pathname
// cssReport is the Report view's own lazy styles (its layouts and the two maps it holds), budgeted apart so the rest keeps its 15 kB
// jsRest was 200 kB until 2026-10-23: raised to 205 kB for the shared card rules of @oceanmetrics/catalog and the Matrix's summary, sorts,
// fold and pager (README "Size budget"), and to 210 kB on 2026-10-23 for the shared bar's lazy chunk (@oceanmetrics/nav, 4.9 kB; README "Size budget"),
// and to 212 kB on 2026-10-23 for Help -> Try these and the Map tab's subtitle (finding the map's features; README "Size budget")
// and to 214 kB on 2026-12-20 for the report's Download menu, the Reports definition and the split the cmems kind made (README "Size budget")
// cmems JS raised 6 -> 7 kB on 2026-12-22 (viewer 0.11.6): map 0.5.2 -> 0.7.0 for the swipe; the chunk's growth is map 0.6.0's (README "Size budget")
// and to 218 kB on 2026-12-20 for the audit rows of the viewer (the Place view's rows, the Matrix's sentence and key, the tour, the
// gazetteer lookup of a wrong place link and the plain help: 215.8 kB, plus CI's 1.6 kB; README "Size budget"), and to 219 kB on
// 2026-12-21 for engine 0.2.0 and catalog 0.8.1 (viewer 0.4.1: 218.0 kB on CI), and to 221 kB on 2026-12-21 for the Report's one
// time cursor (viewer 0.9.0: 218.9 kB locally, 219.8 kB on CI with SanctuaryWatch's live data the same hour; README "Size budget")
// jsExport (2026-12-20): the report's Download, HTML and Word with the QR of the permalink (README "Size budget")
// jsPicture (2026-12-20): the Map's Copy picture (picture.ts: the map, its legend and credit as one PNG), loaded on the first press
// jsGrid (2026-12-21): the grid kind of the layer slot (gridKind.ts: batches, stages, compare), loaded with the first grid layer
// jsMap was 330 kB until 2026-12-21: raised to 332 kB for map 0.4.0's Copernicus Marine list in the Map's chunk (viewer 0.6.0: the
// catalog of 30 layers with GRID_TO_CMEMS, and the package's legend rules, which its choices import; 328.9 kB on a laptop, and CI
// read 1.5 kB more than a laptop on this line at viewer 0.5.0; README "Size budget")
// jsTime (2026-12-21): the layer's own steps and the time bar under the Map (LayerTime.svelte and @oceanmetrics/timebar's
// <om-timebar>, about 11.6 kB of it), loaded with the first grid layer
// jsPicker (2026-12-21, viewer 0.7.0): the place picker, @oceanmetrics/places-ui's <om-place-picker> in its panel (PlacePanel.svelte,
// loaded on the first open), the picker's map (PickerMap.svelte; MapLibre stays in the map chunk) and the gazetteer client the
// element import()s when it connects (@oceanmetrics/places, with hyparquet's codecs, which the engine's chunk loads too). since viewer
// 0.8.0 that client is the viewer's own (gazetteerPlaces.ts, the element's `client`), so a link that needs the gazetteer's places loads it too
// jsScale (2026-12-22, viewer 0.11.0): the layer's colour scale, @oceanmetrics/map 0.5.0's <om-ramp> (rampDefine, 5.5 kB, import()ed when a
// layer is drawn) and the ramps as data (ramps, 2.8 kB), which every map root shares and which sat in the map chunk until the element
// imported it too
// jsSuggest (2026-12-22, 0.11.4): the bar's place suggestions (lib/navSuggest.ts with @oceanmetrics/nav 0.5.0's `./suggest`, loaded
// after the first paint; 2.2 kB). without its line JS but map read 222.8 kB of 221; no other line raised
// jsRest 221 -> 223 kB on 2026-12-22 (0.11.4): the bar's suggestions wiring in the entry (+0.3 kB; the module itself has its own line)
// read 220.6 kB on a laptop and 221.2 in CI, and the deploy stopped; 223 keeps CI's 1.6 kB of room (README "Size budget")
// jsRange (2026-12-23, viewer 0.11.8): the colour scale under the Map's layer, its state (map/scaleState.ts, what <om-ramp>'s
// chooser is handed, with `@oceanmetrics/map/scale`'s rules and words, import()ed with the first layer that has a scale) and the reader of a place's statistics
// (`@oceanmetrics/map/scale/read`, import()ed when a fixed mode needs it, and its ZSTD codec, import()ed only for a column read);
// what the reader shares with the place picker's client and the engine (fzstd) stays on the picker's line. with map 0.10.0 the
// chooser's own colour scale section (rampScaleMenu.js, import()ed by <om-ramp>) and the words it shares with the state count here
// too: 8.3 kB measured, budget 11 kB (about 1.3 times; a new line of this change, no budget raised)
const BUDGET = { jsRange: 11_000, jsSuggest: 3_000, jsEntry: 110_000, jsRest: 223_000, jsMap: 332_000, jsEngine: 160_000, jsCmems: 7_000, jsExport: 140_000, jsPicture: 3_000, jsGrid: 6_000, jsTime: 16_000, jsPicker: 105_000, jsScale: 10_000, css: 15_000, cssMap: 15_000, cssReport: 8_000 }   // bytes, gzip

const files = readdirSync(DIST)
const manifest = JSON.parse(readFileSync(join(DIST, '..', '.vite', 'manifest.json'), 'utf8'))
const fileOf = k => manifest[k].file.replace(/^assets\//, '')
// the static closure of a manifest key (its chunk and everything it imports, not what it import()s)
const closure = (k, seen = new Set()) => { if (seen.has(k) || !manifest[k]) return seen; seen.add(k); for (const i of manifest[k].imports ?? []) closure(i, seen); return seen }
const roots = Object.keys(manifest).filter(k => manifest[k].isEntry || manifest[k].isDynamicEntry)
const reachedBy = new Map()   // file -> the roots whose static closure holds it
for (const r of roots) for (const k of closure(r)) { const f = fileOf(k); reachedBy.set(f, [...(reachedBy.get(f) ?? []), r]) }
const onlyFrom = test => f => { const rs = reachedBy.get(f) ?? []; return rs.length > 0 && rs.every(test) }
const isEngine = onlyFrom(r => r.endsWith('src/lib/map/gridSource.ts'))
const isCmems = onlyFrom(r => r.endsWith('src/lib/map/cmemsLazy.ts'))
const isPicture = onlyFrom(r => r.endsWith('src/lib/map/picture.ts'))
const isSuggest = onlyFrom(r => r.endsWith('src/lib/navSuggest.ts'))
// the grid kind's chunk is reached from the engine's chunk too (the rules they share): what only those two reach and is not the engine's
const isGrid = f => !isEngine(f) && onlyFrom(r => /src\/lib\/map\/grid(Kind|Source)\.ts$/.test(r))(f)
// the layer's time under the Map: the LayerTime chunk and the time bar's element, which it import()s
const isTime = onlyFrom(r => /src\/lib\/map\/LayerTime\.svelte$|@oceanmetrics\/timebar\//.test(r))
// the place picker: what only its roots reach, and what they share with the engine alone (hyparquet's codecs: the gazetteer
// client reads the places index with them, the engine its GeoParquet)
const isPickerRoot = r => /src\/lib\/pick\/(PlacePanel|PickerMap)\.svelte$|@oceanmetrics\/places\/dist\//.test(r)
// the colour scale's range: its state (what <om-ramp>'s chooser is handed), the chooser's own colour scale section (map 0.10.0's
// rampScaleMenu.js, which <om-ramp> import()s), the words they share, the statistics reader and its ZSTD codec (import()ed for a column read)
const isRangeRoot = r => /src\/lib\/map\/scaleState\.ts$|@oceanmetrics\/map\/dist\/(scaleRead|parquetCodecs|rampScaleMenu)\.js$/.test(r)
const isRange = onlyFrom(isRangeRoot)
const isPicker = f => (reachedBy.get(f) ?? []).some(isPickerRoot) && onlyFrom(r => isPickerRoot(r) || r.endsWith('src/lib/map/gridSource.ts') || isRangeRoot(r))(f)
const EXPORT_LIBS = /node_modules\/(docx|qrcode-generator)\//
const isExport = onlyFrom(r => /src\/report\/export\/|src\/lib\/report\/exportRun\.ts$/.test(r) || EXPORT_LIBS.test(r))
const isCog = onlyFrom(r => /maplibre-cog-protocol|geotiff/.test(r))
const isDuck = f => f.startsWith('duckdb-')
const gz = f => gzipSync(readFileSync(join(DIST, f)), { level: 9 }).length
// MapCanvas is shared by the Map view and the report's two maps (the locator and the Map sheet), so MapLibre sits in its own chunk;
// MapTable is the Map view's table, which the Map sheet shows too
const isMap = f => f.startsWith('MapView-') || f.startsWith('MapCanvas-') || f.startsWith('MapTable-')
// the colour scale and the ramps as data (@oceanmetrics/map's rampDefine.js and ramps.js, Vite's chunks of the same names)
// (and what the element shares with the colour scale's range alone: the number format, rampNumber.js)
const isScale = f => f.startsWith('rampDefine-') || f.startsWith('ramps-') || (!isRange(f) && (reachedBy.get(f) ?? []).some(r => /@oceanmetrics\/map\/dist\/rampDefine\.js$/.test(r)) && onlyFrom(r => /@oceanmetrics\/map\/dist\/rampDefine\.js$/.test(r) || isRangeRoot(r))(f))
const isReport = f => ['ReportView-', 'LocatorMap-', 'MapSheet-', 'PrintableMap-'].some(p => f.startsWith(p))
const all = files.filter(f => f.endsWith('.js')).map(f => ({ f, gz: gz(f) }))
const outside = all.filter(x => isDuck(x.f) || isCog(x.f))
const js = all.filter(x => !outside.includes(x))
const css = files.filter(f => f.endsWith('.css')).map(f => ({ f, gz: gz(f) }))
const sum = xs => xs.reduce((s, x) => s + x.gz, 0)
// the entry is what index.html loads up front: its module script and its modulepreloads (the viewer has two pages, the
// app and embed/, so Vite splits what they share into chunks of their own). any base: ./assets/ or /indicators/assets/
const html = readFileSync(join(DIST, '..', 'index.html'), 'utf8')
const upfront = new Set([...html.matchAll(/(?:src|href)="[^"]*\/assets\/([^"\/]+\.js)"/g)].map(m => m[1]))
if (!upfront.size) throw new Error('size budget: found no script in viewer/dist/index.html')
const entry = { gz: sum(js.filter(x => upfront.has(x.f))) }
const rows = [
  ['entry JS', entry?.gz ?? 0, BUDGET.jsEntry],
  ['JS but map', sum(js.filter(x => !isMap(x.f) && !isEngine(x.f) && !isCmems(x.f) && !isExport(x.f) && !isPicture(x.f) && !isGrid(x.f) && !isTime(x.f) && !isPicker(x.f) && !isScale(x.f) && !isSuggest(x.f) && !isRange(x.f))), BUDGET.jsRest],
  ['map JS', sum(js.filter(x => isMap(x.f))), BUDGET.jsMap],
  ['engine JS', sum(js.filter(x => isEngine(x.f))), BUDGET.jsEngine],
  ['cmems JS', sum(js.filter(x => isCmems(x.f))), BUDGET.jsCmems],
  ['picture JS', sum(js.filter(x => isPicture(x.f))), BUDGET.jsPicture],
  ['suggest JS', sum(js.filter(x => isSuggest(x.f))), BUDGET.jsSuggest],
  ['grid kind JS', sum(js.filter(x => isGrid(x.f))), BUDGET.jsGrid],
  ['time JS', sum(js.filter(x => isTime(x.f))), BUDGET.jsTime],
  ['picker JS', sum(js.filter(x => isPicker(x.f))), BUDGET.jsPicker],
  ['scale JS', sum(js.filter(x => isScale(x.f))), BUDGET.jsScale],
  ['range JS', sum(js.filter(x => isRange(x.f))), BUDGET.jsRange],
  ['export JS', sum(js.filter(x => isExport(x.f))), BUDGET.jsExport],
  ['CSS but map', sum(css.filter(x => !isMap(x.f) && !isReport(x.f))), BUDGET.css],
  ['report CSS', sum(css.filter(x => isReport(x.f))), BUDGET.cssReport],
  ['map CSS', sum(css.filter(x => isMap(x.f))), BUDGET.cssMap],
]
let over = false
for (const [name, got, max] of rows) {
  const ok = got <= max
  over ||= !ok
  console.log(`${ok ? 'ok  ' : 'OVER'} ${name.padEnd(12)} ${(got / 1000).toFixed(1).padStart(6)} kB gzip (budget ${max / 1000} kB)`)
}
// the Download's libraries are reached only through import(): never in a page's or the Report view's static closure
for (const root of Object.keys(manifest).filter(k => manifest[k].isEntry || k.endsWith('ReportView.svelte'))) {
  const hit = [...closure(root)].filter(k => EXPORT_LIBS.test(k))
  if (hit.length) { over = true; console.log(`OVER ${root} reaches ${hit.join(', ')} statically: import() it`) }
}
// outside every line: what loads only on demand, or in a worker
const kb = n => `${(n / 1000).toFixed(1)} kB`
const raw = f => statSync(join(DIST, f)).size
const wasm = files.filter(f => f.endsWith('.wasm'))
const workers = files.filter(f => f.endsWith('.mjs'))
console.log(`     (not budgeted) DuckDB-WASM workers ${kb(sum(outside.filter(x => isDuck(x.f))))} gzip, wasm ${wasm.map(f => `${f.split('-')[0] + '-' + f.split('-')[1]} ${kb(gz(f))}`).join(', ')} gzip; ` +
  `workers (.mjs) ${kb(workers.reduce((s, f) => s + gz(f), 0))}; COG protocol chunks ${kb(sum(outside.filter(x => isCog(x.f))))} (never requested: no cog slot); raw wasm ${kb(wasm.reduce((s, f) => s + raw(f), 0))}`)
process.exit(over ? 1 : 0)
