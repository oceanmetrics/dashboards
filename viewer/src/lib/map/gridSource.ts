// the `grid` slot's data: a `SliceSource` (`@oceanmetrics/engine` `sliceSource`) over the polygons of the places the map
// draws. this module is the lazy engine chunk: gridKind.ts `import()`s it the first time a grid slot asks for a slice, so
// DuckDB-WASM, Apache Arrow, the mask (turf), the GeoParquet reader and its codecs never reach the entry or the map chunk.
// DuckDB runs in its own Web Worker on self-hosted bundles (`?url`, as obis-hex `src/lib/engine/bundles.ts`: the mvp and eh
// wasm and worker files from this origin, no CDN, never a blob worker), booted once a page, on the first slice.
import * as duckdb from '@duckdb/duckdb-wasm'
import ehWasm from '@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url'
import ehWorker from '@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url'
import mvpWasm from '@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm?url'
import mvpWorker from '@duckdb/duckdb-wasm/dist/duckdb-browser-mvp.worker.js?url'
import { Engine, connectBrowser, fetchTimeAxis, fetchTimeExtent, lobeAxes, lobeMasks, patientFetch, pickStep, placeLobes, sliceCache, sliceSource, toDataset, wkbToGeoJSON } from '@oceanmetrics/engine'
import type { Lobe, SliceCache, SliceSource, StepPick, TimeAxis } from '@oceanmetrics/engine'
import { asyncBufferFromUrl, parquetMetadataAsync, parquetReadObjects } from 'hyparquet'
import { compressors } from 'hyparquet-compressors'
import type { Geometry } from 'geojson'
import { MAX_LOBE_CELLS, MAX_SLICE_CELLS } from './gridLayer.ts'
import { axisSteps, budgetLobes, placesParquetUrl } from './gridSlice.ts'
import type { PlaceCells, SlicePlace, Stage } from './gridLayer.ts'
import { groupsFor, rowsToPlaces } from './placeGeometry.ts'
import { anomalyRows, meanRows } from './gridAnomaly.ts'
import { axisWindow } from './gridStep.ts'
import { layerSteps } from './layerSteps.ts'
import type { LayerSteps } from './layerSteps.ts'
import type { SliceCell } from '@oceanmetrics/map'
import type { GeoPlace, MetaLike } from './placeGeometry.ts'

// every ERDDAP request of the slice asks again when the mirror drops it (@oceanmetrics/engine `patientFetch`:
// a network error, a 404 "unknown datasetID", a 429 or a 5xx is asked again, six tries). the engine's requests pass a url string.
// each try that failed is told to `onstage` (the Map's waiting line says the server is asked again), and with `done` the end of
// the last request in flight (the slice's values are in: the browser cuts them to the places)
function erddapFetch(onstage?: (s: Stage) => void, done = false): typeof fetch {
  let open = 0
  return ((input, init) => {
    open++
    return patientFetch(String(input), init, { onRetry: r => onstage?.({ what: 'retry', attempt: r.attempt, tries: r.tries, reason: r.reason }) })
      .finally(() => { if (--open === 0 && done) onstage?.({ what: 'compute', engine: !booted }) })
  }) as typeof fetch
}
const plainFetch = erddapFetch()

// ---- the engine: one DuckDB-WASM a page, in its worker ----

let engine: Engine | null = null
let booted = false
const theEngine = () => (engine ??= (() => {
  const e = new Engine(() => connectBrowser(duckdb, {
    mvp: { mainModule: mvpWasm, mainWorker: mvpWorker },
    eh: { mainModule: ehWasm, mainWorker: ehWorker },
  }))
  e.ready.then(() => { booted = true }, () => {})
  return e
})())

// the dataset's live time extent, asked once a page (every batch of places of a slot reads the same)
const extents = new Map<string, Promise<{ start: string; end: string } | null>>()
function extentOf(baseUrl: string, datasetId: string, fetchFn: typeof fetch) {
  const k = `${baseUrl}|${datasetId}`
  let p = extents.get(k)
  if (!p) {
    p = fetchTimeExtent(baseUrl, datasetId, undefined, { fetchFn }).catch(() => null)
    extents.set(k, p)
    // a server that did not say is asked again by the next batch
    p.then(x => { if (!x) extents.delete(k) })
  }
  return p
}

// ---- the polygons, read once a place ----

const decode = (b: Uint8Array) => wkbToGeoJSON(b) as Geometry
const placeCache = new Map<string, Promise<GeoPlace | null>>()

/** the polygons of `ids` in one gazetteer collection: the row groups that may hold them, then their rows */
async function readCollection(coll: string, ids: string[]): Promise<GeoPlace[]> {
  const file = await asyncBufferFromUrl({ url: placesParquetUrl(coll) })
  const metadata = await parquetMetadataAsync(file)
  const parsers = { geometryFromBytes: decode, geographyFromBytes: decode }
  const rows: Record<string, unknown>[] = []
  for (const g of groupsFor(metadata as unknown as MetaLike, ids)) {
    rows.push(...await parquetReadObjects({ file, metadata, compressors, parsers, columns: ['place_id', 'bbox', 'geometry'], rowStart: g.rowStart, rowEnd: g.rowEnd }))
  }
  return rowsToPlaces(rows, ids, decode)
}

async function readPlaces(places: readonly SlicePlace[]): Promise<GeoPlace[]> {
  const byColl = new Map<string, string[]>()
  for (const p of places) if (!placeCache.has(`${p.coll}/${p.id}`)) byColl.set(p.coll, [...(byColl.get(p.coll) ?? []), p.id])
  for (const [coll, ids] of byColl) {
    const read = readCollection(coll, ids)
    for (const id of ids) {
      const one = read.then(ps => ps.find(p => p.place_id === id) ?? null)
      placeCache.set(`${coll}/${id}`, one)
      one.catch(() => placeCache.delete(`${coll}/${id}`))
    }
  }
  const got = await Promise.all(places.map(p => placeCache.get(`${p.coll}/${p.id}`)!.catch(() => null)))
  return got.filter((p): p is GeoPlace => !!p)
}

// ---- the time axis ----

// the dataset's whole time axis (`@oceanmetrics/engine` `fetchTimeAxis`: every step the server holds, one request, about 40 kB
// gzip for Coral Reef Watch's daily record since 1985), read once a page when the grid kind first asks (after its first slice
// is drawn, so it never stands in the way of that slice). until it is in, a period's step is read from a stretch of the axis
// around it (`axisWindow`), as before. the engine keeps each request's answer by url and forgets a failure
const wholeAxes = new Map<string, TimeAxis>()
const axisKey = (baseUrl: string, datasetId: string) => `${baseUrl}|${datasetId}`
function wholeAxis(baseUrl: string, datasetId: string): Promise<TimeAxis | null> {
  return fetchTimeAxis(baseUrl, datasetId, { fetch: plainFetch }).then(a => { wholeAxes.set(axisKey(baseUrl, datasetId), a); return a }, () => null)
}

/** the slices a batch holds: the step on the map, the steps either side of it, and the last few drawn (the least recent dropped first) */
export const KEEP_SLICES = 6

// ---- the source ----

export interface GridSource {
  source: SliceSource
  /** the batch's slices (`@oceanmetrics/engine` `sliceCache`): a step asked twice is fetched once, shared by the slots of the
   * layer (the step at t, Then, t2 - t), and `prefetch(t)` warms the steps either side of the one drawn */
  slices: SliceCache
  /** places left out of the slice: over the cell budget, or with no polygon in the gazetteer */
  left: string[]
  /** cells per step the slice holds, and how many lobes ask ERDDAP for them */
  cells: number
  lobes: number
  /** the mask's cells per place, in the order the places were sliced */
  perPlace: PlaceCells[]
  /** the dataset's live time extent (null when the server did not say) */
  extent: { start: string; end: string } | null
  /** the step of the record a period draws (`@oceanmetrics/engine` `pickStep` over the server's own time axis: the whole axis once
   * it is in, else a stretch around the period); null when the server gave no extent */
  stepFor(period: string): Promise<StepPick | null>
  /** the dataset's whole time axis: asked on the first call, null when the server did not give it (asked again on the next call) */
  timeAxis(): Promise<TimeAxis | null>
  /** where a period (null: the latest) stands on the whole axis, and the steps either side of it (layerSteps.ts); null until the axis is in */
  stepsAt(period: string | null): LayerSteps | null
  /** `now - then` per cell of `now`, in the engine's SQL (the compare mode's anomaly) */
  anomaly(then: readonly SliceCell[], now: readonly SliceCell[]): Promise<SliceCell[]>
  /** the mean per cell of several slices, in the engine's SQL (a year range's Then) */
  mean(slices: readonly (readonly SliceCell[])[]): Promise<SliceCell[]>
}

/** a batch's place in the slot: the cells its earlier batches hold, and where to say what it is doing */
export interface PrepareOpts {
  /** cells of the slot's earlier batches: this one fits in what they left of MAX_SLICE_CELLS */
  used?: number
  onstage?: (s: Stage) => void
}

/**
 * the slice over the places (one batch of a slot's: the selected place, then the places that come into view): their
 * polygons, one lobe each side of ±180 where a place spans it (`placeLobes`), the lobes within what is left of the cell
 * budget, each lobe's axes from the server, the mask of every lobe by its own place (`lobeMasks`), and the dataset's live
 * time extent (a null `t` is its last step)
 */
export async function prepareGridSource(collection: unknown, variableName: string, places: readonly SlicePlace[], o: PrepareOpts = {}): Promise<GridSource> {
  const ds = toDataset(collection)
  const variable = ds.variables.find(v => v.name === variableName)
  if (!variable) throw new Error(`${ds.id} has no variable ${variableName}`)
  o.onstage?.({ what: 'outlines', n: places.length })
  const geo = await readPlaces(places)
  const missing = places.filter(p => !geo.some(g => g.place_id === p.id)).map(p => p.id)
  const byPlace = geo.map(g => ({ place: g.place_id, lobes: placeLobes({ place_id: g.place_id, geometry: g.geometry }) }))
  const { kept, left } = budgetLobes<Lobe>(byPlace, axisSteps(collection as Parameters<typeof axisSteps>[0]), { lobe: MAX_LOBE_CELLS, total: MAX_SLICE_CELLS - (o.used ?? 0) })
  o.onstage?.({ what: 'axes' })
  const axesFetch = erddapFetch(o.onstage)
  const [axes, extent] = await Promise.all([lobeAxes(ds, kept, { fetch: axesFetch }), extentOf(ds.baseUrl, ds.datasetId, axesFetch)])
  // the mask lobe by lobe (the same cells as all at once), so each place's share is counted: the legend's cells per place
  const cells: ReturnType<typeof lobeMasks>['cells'] = []
  const perPlace: PlaceCells[] = []
  let k = 0
  for (const { place, lobes } of byPlace) {
    if (left.includes(place)) continue
    const pc: PlaceCells = { id: place, cells: 0, boundary: 0 }
    for (let i = 0; i < lobes.length; i++, k++) {
      const m = lobeMasks(ds, [kept[k]], [axes[k]]).cells
      for (const c of m) { cells.push(c); if (c.weight < 1) pc.boundary++ }
      pc.cells += m.length
    }
    perPlace.push(pc)
  }
  const source = sliceSource({ dataset: ds, variable, axes, mask: cells, engine: theEngine(), extent, fetch: erddapFetch(o.onstage, true) })
  const key = axisKey(ds.baseUrl, ds.datasetId)
  // what the slot waits on, said only when the cache asks the server (a step held, or warmed beforehand, is drawn at once)
  const staged: SliceSource = { slice(at, signal) { o.onstage?.({ what: 'slice', day: at ?? extent?.end ?? null }); return source.slice(at, signal) } }
  return {
    source, left: [...left, ...missing], cells: cells.length, lobes: kept.length, perPlace, extent,
    slices: sliceCache(staged, { keep: KEEP_SLICES, axis: wholeAxes.get(key) ?? null }),
    async stepFor(period) {
      if (!extent) return null
      const whole = wholeAxes.get(key)
      if (whole) return pickStep(whole, period)
      const w = axisWindow(period, extent)
      return w ? pickStep(await fetchTimeAxis(ds.baseUrl, ds.datasetId, { ...w, fetch: plainFetch }), period) : null
    },
    timeAxis: () => (extent ? wholeAxis(ds.baseUrl, ds.datasetId) : Promise.resolve(null)),
    stepsAt(period) {
      const whole = wholeAxes.get(key)
      return whole ? layerSteps(whole, period) : null
    },
    anomaly: (then, now) => anomalyRows(theEngine(), then, now),
    mean: slices => meanRows(theEngine(), slices),
  }
}
