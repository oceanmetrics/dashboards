// the rules of the `grid` kind that only its lazy chunks use (gridKind.ts, gridSource.ts): the gazetteer's urls of a dataset and
// its places, the cell budget, the step inside the record, the layer's title, credit and unit, and a failure as the legend says
// it. they were gridLayer.ts's until 2026-12-21; moved here so the Map's chunk does not carry them (the Map's own rules, its
// legend lines and choices, stay in gridLayer.ts). plain functions, no MapLibre, no DuckDB.
import { GAZETTEER_STAC, MAX_LOBE_CELLS, MAX_SLICE_CELLS, MISSING_DATASET } from './gridLayer.ts'

export const collectionUrl = (datasetId: string) => `${GAZETTEER_STAC}erddap/${datasetId}/collection.json`
export const placesParquetUrl = (coll: string) => `${GAZETTEER_STAC}${coll}/places.parquet`

export const hostOf = (url: string) => { try { return new URL(url).host } catch { return url } }

/** the cells a box covers on a grid of `step` degrees (both axes), counting a partial cell as one */
export function boxCells(bbox: readonly number[], step: readonly [number, number]): number {
  const [w, s, e, n] = bbox
  const nx = Math.max(1, Math.ceil(Math.abs(e - w) / step[0]))
  const ny = Math.max(1, Math.ceil(Math.abs(n - s) / step[1]))
  return nx * ny
}

/**
 * the lobes the slice asks for, place by place in order, within the budget: a place with a lobe over `lobe` cells is left
 * out whole (half a place would read as the place), and so is a place that would take the running total past `total`; the
 * places left out are named
 */
export function budgetLobes<L extends { bbox: readonly number[] }>(byPlace: readonly { place: string; lobes: readonly L[] }[], step: readonly [number, number],
  limits = { lobe: MAX_LOBE_CELLS, total: MAX_SLICE_CELLS }): { kept: L[]; left: string[]; cells: number } {
  const kept: L[] = []
  const left: string[] = []
  let cells = 0
  for (const { place, lobes } of byPlace) {
    const each = lobes.map(l => boxCells(l.bbox, step))
    const sum = each.reduce((s, c) => s + c, 0)
    if (each.some(c => c > limits.lobe) || cells + sum > limits.total) { left.push(place); continue }
    kept.push(...lobes)
    cells += sum
  }
  return { kept, left, cells }
}

/** a grid's axis steps in degrees [lon, lat] from its STAC `cube:dimensions` (0.05 when not stated) */
export function axisSteps(collection: { 'cube:dimensions'?: Record<string, { step?: number | string | null } | undefined> } | null | undefined): [number, number] {
  const d = collection?.['cube:dimensions'] ?? {}
  const num = (v: unknown) => (typeof v === 'number' && v > 0 ? v : Number(v) > 0 ? Number(v) : 0.05)
  return [num(d.longitude?.step ?? d.lon?.step), num(d.latitude?.step ?? d.lat?.step)]
}

/**
 * the step a slice asks for, inside the dataset's record (erddap-places: "t the window's last day clamped to the dataset's last
 * step"): a day past the record's last step asks for that step, a day before its first for the first; a day inside it, and null
 * (the latest), stay as they are. `clamped` says which end it was moved to. the extent is the server's (`/info`), so a layer
 * whose record ends before the indicator's (IMERG's final run lags by months) still draws its last month instead of failing
 */
export function clampStep(day: string | null, extent: { start: string; end: string } | null): { day: string | null; clamped: 'end' | 'start' | null } {
  if (!day || !extent) return { day, clamped: null }
  const d = day.slice(0, 10), lo = extent.start.slice(0, 10), hi = extent.end.slice(0, 10)
  if (hi && d > hi) return { day: hi, clamped: 'end' }
  if (lo && d < lo) return { day: lo, clamped: 'start' }
  return { day, clamped: null }
}

/** how the slice is drawn: in the browser, from the dataset's own server */
export const gridVia = (host: string) => `grid slice in the browser (DuckDB-WASM) from ERDDAP at ${host}`

/** the layer's title: its variable as the dataset describes it, from the dataset */
export function gridTitle(ds: { title: string }, variable: { name: string; description?: string | null }): string {
  const d = variable.description || variable.name
  return `${d.charAt(0).toUpperCase()}${d.slice(1)} from ${ds.title}`
}

/** the credit line: the layer, the organisations that produce or license it, and where it is read from */
export function gridCredit(title: string, producers: readonly string[], host: string): string {
  return `${title}${producers.length ? ` (${producers.join('; ')})` : ''}, sliced in the browser from ERDDAP at ${host}`
}

/** the producers and licensors of a STAC collection */
export function producersOf(collection: { providers?: { name?: string; roles?: string[] }[] } | null | undefined): string[] {
  return (collection?.providers ?? []).filter(p => p.name && p.roles?.some(r => r === 'producer' || r === 'licensor')).map(p => p.name as string)
}

/** the unit as the legend says it: Celsius in any spelling, and Kelvin (the engine converts it), as °C */
export function unitLabel(unit: string | null | undefined): string | null {
  const u = (unit ?? '').trim()
  if (!u || u === '1' || u.toLowerCase() === 'none') return null
  if (/^(c|celsius|deg(ree)?s?_?c(elsius)?|°c|k|kelvin|degree_?k(elvin)?)$/i.test(u)) return '°C'
  return u
}

/**
 * whether a failure says the server does not hold the dataset: ERDDAP's 404 "Currently unknown datasetID", as the engine's
 * ERDDAP error words it or as it reads after the engine's own tries ("HTTP 404 Not Found (unknown datasetID), 6 tries").
 * the mirror answers it for as long as its pointer to the source ERDDAP is down, so asking again from the page does not help
 */
export function datasetMissing(e: unknown): boolean {
  return /unknown datasetID/i.test(String((e as Error)?.message ?? e))
}

/**
 * `run` once more after a pause when it fails (a server that drops one request answers the same one a moment later),
 * unless the failure says the dataset is not there: every try already said so, and a second round only doubles the wait
 * (15.9 s before the legend said anything, measured 2026-12-19)
 */
export async function retryOnce<T>(run: () => Promise<T>, pauseMs: number, wait: (ms: number) => Promise<unknown> = ms => new Promise(r => setTimeout(r, ms))): Promise<T> {
  try { return await run() } catch (e) {
    if (datasetMissing(e)) throw e
    await wait(pauseMs)
    return run()
  }
}

/**
 * a slice's failure as the legend says it after "no data: ": the host and the status, never the server's HTML page or the
 * whole request url ("erddap.oceanmetrics.io answered HTTP 500 Internal Server Error"); a server without the dataset is
 * said as that (`MISSING_DATASET`), not as a status
 */
export function problemText(e: unknown, host: string): string {
  const m = String((e as Error)?.message ?? e)
  if (datasetMissing(e)) return `${host} ${MISSING_DATASET}`
  const erddap = /^(\d{3})\s*([^:]*?)\s*from ERDDAP/.exec(m)
  if (erddap) return `${host} answered HTTP ${erddap[1]}${erddap[2] ? ` ${erddap[2]}` : ''}`
  const url = /https?:\/\/([^/\s]+)\S*/.exec(m)
  // the status is read outside the url, whose constraints hold numbers of their own ("longitude[(-120.123):1:(...)]")
  const status = url ? /\b(\d{3})\b/.exec(m.replace(url[0], ''))?.[1] : undefined
  if (url) return `${url[1]} did not answer${status ? ` (HTTP ${status})` : ''}`
  return m.length > 160 ? `${m.slice(0, 157)}…` : m
}
