// the whole gazetteer's places by name, for the place picker and the Matrix rows of a place no one has computed yet. read from
// the gazetteer's index (index/places_index.parquet, 5 MB) through the page's one client of the gazetteer (`gazetteerClient`,
// @oceanmetrics/places, import()ed on the first need: never in the entry chunk), the first time a group with places that are
// not computed is opened or chosen. the place picker (`<om-place-picker>`) reads through the same client (`pickerClient`), so
// the index is fetched with one GET and decoded once, whichever asks first. plain functions, tested with a synthetic reader.
import { bboxCentre } from '../../../src/coverage/centre.ts'
import { store } from '../../../src/storage.ts'
import { canonicalPlaceId } from '@oceanmetrics/catalog/report'
import type { IndexPlace } from '@oceanmetrics/places'
import type { PlacesClient } from '@oceanmetrics/places-ui'
import type { CoverageIndex, Place } from './matrix.ts'
import type { Layers, PlaceSet } from './data.ts'
import type { PlaceSel } from './selection.ts'

/** the gazetteer's root on this build's storage host (layers.json, the places index and the PMTiles under it) */
export const GAZETTEER_BASE = store('gazetteer/')

type Client = ReturnType<typeof import('@oceanmetrics/places').createClient>
let client: Promise<Client> | null = null

/**
 * the page's one client of the gazetteer: the viewer's reads of the places index and the place picker's go through it, and
 * its `loadIndex` keeps the rows, so the index is fetched once (before viewer 0.8.0 the viewer range-read four columns of it
 * and the picker fetched it whole: 21 requests, 8.5 MB with no HTTP cache). made on the first call (a failure is not kept);
 * `make` is the seam the tests use.
 */
export function gazetteerClient(make: () => Promise<Client> = () => import('@oceanmetrics/places').then(m => m.createClient({ base: GAZETTEER_BASE }))): Promise<Client> {
  if (!client) {
    client = make()
    client.catch(() => { client = null })
  }
  return client
}
export const clearGazetteerClient = () => { client = null }

/**
 * the page's client as `<om-place-picker>` takes it (its `client` property, set before the element connects): a plain object
 * at once, each method waiting for `gazetteerClient()`, so the element reads what the viewer reads and the import stays lazy
 */
export const pickerClient: PlacesClient = {
  listLayers: opts => gazetteerClient().then(c => c.listLayers(opts)),
  loadIndex: () => gazetteerClient().then(c => c.loadIndex()),
  search: (q, opts) => gazetteerClient().then(c => c.search(q, opts)),
  searchWithTotal: (q, opts) => gazetteerClient().then(c => c.searchWithTotal(q, opts)),
}

export type GazetteerPlaces = Map<string, Place[]>

/**
 * the index's rows as places by collection (by name; a row with no id or collection is skipped, a missing name is the id). the
 * centre of a place's bbox (`lat`, `lon`) is the coverage builder's own function, so a place has the same position here as in coverage.
 */
export function placesByCollection(rows: readonly Record<string, unknown>[]): GazetteerPlaces {
  const out: GazetteerPlaces = new Map()
  for (const r of rows) {
    const id = typeof r.place_id === 'string' ? r.place_id : ''
    const coll = typeof r.collection === 'string' ? r.collection : ''
    if (!id || !coll) continue
    const name = typeof r.name === 'string' && r.name ? r.name : id
    if (!out.has(coll)) out.set(coll, [])
    const at = bboxCentre(r.bbox as Parameters<typeof bboxCentre>[0])
    out.get(coll)!.push({ id, name, coll, ...(at ?? {}) })
  }
  for (const list of out.values()) list.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
  return out
}

/** a row of the client's index as `placesByCollection` reads it: the four fields the viewer needs, the bbox `[xmin, ymin, xmax, ymax]` as a box */
export function indexRow(r: IndexPlace): Record<string, unknown> {
  const b = r.bbox
  return { place_id: r.place_id, name: r.name, collection: r.collection, bbox: b ? { xmin: b[0], ymin: b[1], xmax: b[2], ymax: b[3] } : null }
}

/** the index's rows, from the page's one client (the rows the place picker reads too) */
export async function readIndexRows(get: () => Promise<Pick<Client, 'loadIndex'>> = gazetteerClient): Promise<Record<string, unknown>[]> {
  return (await (await get()).loadIndex()).map(indexRow)
}

let cache: Promise<GazetteerPlaces> | null = null

/** the gazetteer's places, read once per page (a failure is not cached); `read` is the seam the tests use */
export function loadGazetteerPlaces(read: () => Promise<Record<string, unknown>[]> = () => readIndexRows()): Promise<GazetteerPlaces> {
  if (!cache) {
    cache = read().then(placesByCollection)
    cache.catch(() => { cache = null })
  }
  return cache
}
export const clearGazetteerPlaces = () => { cache = null }

/** a place of the gazetteer by its id, under either of its ids (`NMS:CINMS` is `ONMS:CINMS`); null when the gazetteer does not hold it */
export function findPlace(gaz: GazetteerPlaces, placeId: string): Place | null {
  const id = canonicalPlaceId(placeId)
  for (const list of gaz.values()) for (const p of list) if (canonicalPlaceId(p.id) === id) return p
  return null
}

/** is this a collection of areas (a polygon layer)? lines and points have no extent to compute over */
export const isPolygonLayer = (geom: string | null | undefined) => !!geom && /polygon/i.test(geom)

/**
 * every place the selection can name: the computed places (the coverage), and the gazetteer's places of the polygon
 * collections that the coverage does not hold. a computed place keeps its coverage name and values collections.
 * a place is one place under either of its ids (`NMS:CINMS` is `ONMS:CINMS`): the gazetteer's copy of a computed place
 * under its other id is not added beside it, and of two gazetteer copies the one with the canonical id is kept.
 */
export function placeUniverse(idx: CoverageIndex, gaz: GazetteerPlaces | null, layers: Layers): Place[] {
  if (!gaz) return idx.places
  const have = new Set(idx.places.map(p => canonicalPlaceId(p.id)))
  const extra = new Map<string, Place>()
  for (const [coll, list] of gaz) {
    if (layers[coll] && !isPolygonLayer(layers[coll].geom)) continue
    for (const p of list) {
      const id = canonicalPlaceId(p.id)
      if (!have.has(id) && (!extra.has(id) || p.id === id)) extra.set(id, p)
    }
  }
  return extra.size ? [...idx.places, ...extra.values()] : idx.places
}

/**
 * does the selection need the gazetteer's places? yes when it names a group that has places the coverage lacks (the
 * gazetteer's count is larger, or nothing of it is computed) or a place the coverage does not know
 */
export function selectionNeedsGazetteer(sel: PlaceSel, idx: CoverageIndex, layers: Layers, sets: readonly PlaceSet[] = []): boolean {
  const groups = new Set<string>()
  for (const r of sel.include) {
    if (r.startsWith('coll:')) groups.add(r.slice(5))
    else if (r.startsWith('set:')) for (const g of sets.find(s => `set:${s.id}` === r)?.groups ?? []) groups.add(g)
    else if (r !== '*' && r !== 'none' && !idx.places.some(p => p.id === r)) return true
  }
  for (const g of groups) {
    const computed = idx.places.filter(p => p.coll === g).length
    const total = layers[g]?.n
    if (layers[g] && (computed === 0 || (total != null && total > computed))) return true
  }
  return false
}
