// the grids their server no longer holds, left out of "Layer under the map". the gazetteer measures every ERDDAP grid it lists
// and publishes what each answered (`index/grid_extents.json`, gazetteer/grid_extent.py): a grid whose server answered ERDDAP's
// 404 "Currently unknown datasetID" in `grids.<dataset>.error` is not offered, any of its variables (2026-12-21: the ten CMEMS grids
// USF took down failed when chosen). any other error (a timeout, the certificate of dhw_5km's server) leaves the grid offered, and
// so does a grid the file does not name; a layer the link names stays. no file, a failed answer or one that is not JSON leaves the
// menu as it was. the rule is the places page's (oceanmetrics/places `layerControl.ts` `gridBands`, `fits`, places #25). the file is
// read once a page, when the Map first draws its menu (MapView.svelte), never in the entry.
import { store } from '../../../../src/storage.ts'
import { parseLayerKey } from './layerSlot.ts'
import type { LayerChoice } from './gridLayer.ts'

export const GRID_EXTENTS_URL = store('gazetteer/index/grid_extents.json')

/** ERDDAP's answer for a dataset it does not hold */
const UNKNOWN_DATASET = /Currently unknown datasetID/

/** the ids of the grids whose server answered that it does not hold them; null when the document is not that file */
export function goneGrids(doc: unknown): Set<string> | null {
  const grids = (doc as { grids?: unknown } | null)?.grids
  if (!grids || typeof grids !== 'object') return null
  const out = new Set<string>()
  for (const [id, g] of Object.entries(grids as Record<string, { error?: unknown } | null>)) if (typeof g?.error === 'string' && UNKNOWN_DATASET.test(g.error)) out.add(id)
  return out
}

/** the menu less every variable of a gone grid; the layer the link names stays (the slot then says its server does not have it) */
export function withoutGone(choices: LayerChoice[], gone: ReadonlySet<string> | null, layer: string | null): LayerChoice[] {
  if (!gone?.size) return choices
  return choices.filter(c => { const s = parseLayerKey(c.value); return !s || s.kind !== 'grid' || !gone.has(s.id) || c.value === layer })
}

/** a reader of the file that asks once (a failure, or no file, is kept too: the menu stays as it was for the page) */
export function goneReader(fetchFn: typeof fetch, url = GRID_EXTENTS_URL): () => Promise<Set<string> | null> {
  let asked: Promise<Set<string> | null> | null = null
  return () => (asked ??= fetchFn(url).then(r => (r.ok ? r.json() : null)).then(goneGrids, () => null))
}

/** the page's reader */
export const loadGoneGrids = goneReader((u, i) => fetch(u, i))
