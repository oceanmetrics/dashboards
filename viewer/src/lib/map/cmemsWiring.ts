// the Map's wiring of Copernicus Marine's own tiles, the `cmems` kind of `@oceanmetrics/map/cmems` (map 0.4.0). the viewer had its
// own copy of the kind (cmemsKind.ts, cmemsLayer.ts, cmemsWmts.ts and cmemsChoices.ts, 11 layers) from 2026-12-20 until viewer
// 0.6.0; the package took it over, with 30 layers of four products, depths and the tile equivalent of every grid USF removed. the
// kind itself (the slot, the WMTS requests, the legend's rules) is a lazy chunk that MapView registers by import(); this module is
// what the Map needs before any tile is drawn, in plain functions: the key a hash `layer` draws (an old link to a removed USF grid,
// `layer=grid:cmems_salinity:so`, draws its tile equivalent: `gridToCmems`), the patch that rewrites such a link, the menu of
// "Layer under the map", and the depth choices of a 3-D layer (the hash's `lvl`, metres down, with a cmems layer only).
import { gridToCmems, isCmemsLayer, withCmemsChoices } from '@oceanmetrics/map/cmems'
import { parseScale } from '@oceanmetrics/map/layers'
export { isCmemsLayer, SERVER_DRAWN_LINE } from '@oceanmetrics/map/cmems'
import type { ViewState } from '../hash.ts'
import type { Place } from '../matrix.ts'
import { unionBoxes } from './bounds.ts'
import type { Box4 } from './bounds.ts'
import { withoutGone } from './gridExtents.ts'
import type { LayerChoice } from './gridLayer.ts'
import type { MapPart } from './parts.ts'

// ---- the layer drawn, and the old links ----

/** the key the Map draws for a hash `layer`: the tile equivalent of a removed USF grid (`grid:` or `erddap:`), else the key itself */
export const drawnLayer = (layer: string | null): string | null => (layer ? gridToCmems(layer) ?? layer : null)

/**
 * the patch that rewrites an old link to a removed USF grid as its tile equivalent (the palette goes with it: the server draws
 * the tiles in its own colours); null for any other key. it changes neither the view nor `t2`, so the App writes it with
 * `replace` (hash.ts `historyStep`): Back does not return to the dead link
 */
export function redirectPatch(layer: string | null): Pick<ViewState, 'layer' | 'pal'> | null {
  const k = layer ? gridToCmems(layer) : null
  return k ? { layer: k, pal: null } : null
}

/**
 * the patch of a layer chosen in the menu: a depth asked carries over to another Copernicus Marine layer (its nearest level), not
 * to any other; the colour scale's mode carries over (the place's record and the dataset's range are each layer's own), a custom
 * pair does not (its numbers are the last variable's)
 */
export const choosePatch = (value: string, scale: string | null = null): Pick<ViewState, 'layer'> & Partial<Pick<ViewState, 'layerDepth' | 'scale'>> => ({
  ...(isCmemsLayer(value) ? { layer: value } : { layer: value || null, layerDepth: null }),
  ...(parseScale(scale).mode === 'custom' ? { scale: null } : {}),
})

// ---- the menu ----

/**
 * "Layer under the map": the grids of the metrics (gridLayer.ts `layerChoices`) less those that have a tile equivalent (they open
 * it: the link's would only redirect) and less those whose server no longer holds them (gridExtents.ts), then the Copernicus
 * Marine tile layers grouped by product (`withCmemsChoices`: one of them is never also "From the link"). With the box of the
 * places drawn (`menuBox`), Copernicus Marine's sea-ice layers only where sea ice can occur (map 0.4.3, the rule the places
 * pages read too); the layer the link names is kept
 */
export function layerMenu(choices: readonly LayerChoice[], gone: ReadonlySet<string> | null, layer: string | null, box: Box4 | null = null): LayerChoice[] {
  return withoutGone(withCmemsChoices(choices.filter(c => !gridToCmems(c.value)), { box, current: layer }), gone, layer)
}

/**
 * the box of the places the Map draws, for the menu's sea-ice rule: each part's own extent, or for a part that draws only the
 * chosen places of its group the centres of those places (a place's `lat`/`lon`, the centre of its bbox); a part whose chosen
 * places have no centre, or a derived part, counts by its own extent (loose: never hide a layer a place may need). null when
 * nothing is drawn (the menu then offers every layer)
 */
export function menuBox(parts: readonly Pick<MapPart, 'home' | 'only' | 'derived'>[], places: readonly Pick<Place, 'id' | 'lat' | 'lon'>[]): Box4 | null {
  const at = new Map(places.map(p => [p.id, p]))
  const boxes: Box4[] = parts.map(part => {
    if (!part.only || part.derived) return part.home.bbox as Box4
    const pts = part.only.map(id => at.get(id))
    if (!pts.length || pts.some(p => p?.lat == null || p?.lon == null)) return part.home.bbox as Box4
    return unionBoxes(pts.map(p => [p!.lon!, p!.lat!, p!.lon!, p!.lat!] as Box4))!
  })
  return unionBoxes(boxes)
}

// ---- depths ----

/** a depth in the hash and the select: metres down, two decimals at most ("0.49", "1062.44") */
export const depthKey = (d: number): string => String(Math.round(d * 100) / 100)

/** a depth in words: two decimals near the surface, one to 100 m, whole metres below */
export function depthWords(d: number): string {
  const v = Math.abs(d)
  return `${v < 10 ? v.toFixed(2) : v < 100 ? v.toFixed(1) : v.toFixed(0)} m`
}

/**
 * the depth select of a 3-D layer: its top level first (the value '', no `lvl` in the hash), then every level it lists; none
 * (an empty list) for a layer with one level or none, which gets no select
 */
export function depthChoices(depths: readonly number[]): LayerChoice[] {
  if (depths.length < 2) return []
  return [...depths].sort((x, y) => x - y).map((d, i) => (i === 0 ? { value: '', label: `${depthWords(d)} (top level)` } : { value: depthKey(d), label: depthWords(d) }))
}

/** the select's value for the depth drawn: '' at the top level (or none), else the level's key */
export const depthValue = (drawn: number | null, depths: readonly number[]): string =>
  (drawn == null || !depths.length || depthKey(drawn) === depthKey(Math.min(...depths)) ? '' : depthKey(drawn))

/** the patch of a depth chosen: '' is the top level (no `lvl` in the hash) */
export const depthPatch = (value: string): Pick<ViewState, 'layerDepth'> => ({ layerDepth: value === '' ? null : Number(value) })
