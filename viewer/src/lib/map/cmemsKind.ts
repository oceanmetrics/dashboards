// the `cmems` kind of the layer slot: Copernicus Marine's own map tiles under the places, a MapLibre raster source on its
// public WMTS (ids `slot:cmems`), at the month of the Map's `t`. the factory reads the product's capabilities (one request,
// kept for the page) and picks, month by month, the dataset that holds it (cmemsLayer.ts `pickDataset`: the multi-year one, or
// the interim one that continues it when the capabilities list it); the legend's colours come from the layer's GetLegend. a
// tile the server refuses (or no answer) is said in the legend line, with a Retry. the rules are cmemsLayer.ts and
// cmemsWmts.ts; this file is a lazy chunk, loaded when a cmems layer is first chosen (MapView registers it by import()).
import type { ErrorEvent, Map as MlMap } from 'maplibre-gl'
import type { LayerSlot, SlotFactory, SlotKind } from './layerSlot.ts'
import { CMEMS_KIND, cmemsLayerOf } from './cmemsChoices.ts'
import {
  clickLine, CMEMS_VIA, cmemsCredit, cmemsLegendLine, cmemsTitle, interimOf, levelText, monthOf, monthWords, moveLine, pickDataset, scaleText, TILE_OPACITY,
  tileMaxZoom, wmtsTime,
} from './cmemsLayer.ts'
import type { MonthPick } from './cmemsLayer.ts'
import { capabilitiesUrl, CMEMS_MISSING, cmemsProblem, exceptionText, featureInfoUrl, featureValue, layersOf, legendRamp, legendUrl, tileTemplate, WMTS_HOST } from './cmemsWmts.ts'
import type { WmtsLayer } from './cmemsWmts.ts'

/** a cmems slot with what the Map adds to its legend */
export interface CmemsSlot extends LayerSlot {
  /** tiles drawn by the server: no slice, no compare, no palette */
  serverDrawn: true
  /** the dataset and month drawn for the period asked, and whether it was moved into the record (null before mount) */
  drawn(): MonthPick | null
  /** "at the surface (0.49 m)", "at the sea floor" or nothing */
  level(): string
  /** the colour scale in words (cmemsLayer.ts `scaleText`) */
  scale(): string
  /** ask for the tiles again after a failure */
  retry(): void
  /** the value under a point at the month drawn (GetFeatureInfo); null off the data */
  valueAt(lng: number, lat: number): Promise<{ value: number; units: string | null; lat: number; lon: number } | null>
  /** the legend's line (cmemsLayer.ts `cmemsLegendLine`), with what a month moved into the record says, `asked` being the period asked in words */
  legendLine(asked: string | null): string
  /** the month drawn in words, for under the Period scrubber; null when it was moved into the record, or nothing draws */
  monthText(): string | null
  /** the legend's "Cell:" line for a click, the cell centre in the caller's words (gridLayer.ts `latLonText`) */
  valueLine(lng: number, lat: number, centre: (lat: number, lon: number) => string): Promise<string>
}

export const SOURCE_ID = 'slot:cmems'

// one capabilities document a product, for the page (a failure is not kept: a retry asks again); kept per fetch function,
// so a test's fake server never answers for another's
const caps = new WeakMap<typeof fetch, Map<string, Promise<string>>>()
const pageFetch: typeof fetch = (u, i) => fetch(u, i)
async function getText(url: string, fetchFn: typeof fetch): Promise<string> {
  const r = await fetchFn(url)
  const body = await r.text()
  if (!r.ok) throw new Error(exceptionText(body, r.status))
  return body
}
function loadCaps(product: string, fetchFn: typeof fetch): Promise<string> {
  let byProduct = caps.get(fetchFn)
  if (!byProduct) caps.set(fetchFn, (byProduct = new Map()))
  let p = byProduct.get(product)
  if (!p) {
    p = getText(capabilitiesUrl(product), fetchFn)
    byProduct.set(product, p)
    p.catch(() => byProduct.delete(product))
  }
  return p
}

export const cmemsKind: SlotFactory = async (spec, opts) => {
  const fetchFn = opts.fetch ?? pageFetch
  const found = cmemsLayerOf(spec)
  if (!found) throw new Error(`${spec.id}${spec.variable ? `:${spec.variable}` : ''} is not one of the Copernicus Marine layers offered here`)
  const { product, variable } = found
  let xml: string
  try { xml = await loadCaps(product.id, fetchFn) } catch (e) { throw new Error(cmemsProblem(e)) }
  const layers = layersOf(xml, variable.variable, [product.dataset, interimOf(product.dataset)])
  if (!layers.some(l => l.months.length)) throw new Error(`${WMTS_HOST} ${CMEMS_MISSING}`)
  const byId = new Map(layers.map(l => [l.dataset, l]))
  const records = layers.map(l => ({ id: l.dataset, months: l.months }))
  const title = cmemsTitle(variable, product)
  const maxzoom = tileMaxZoom(product.step)
  // the colours of each layer drawn, from its GetLegend (null when it did not answer: the range is then the capabilities')
  const ramps = new Map<string, Promise<ReturnType<typeof legendRamp>>>()
  const rampOf = (l: WmtsLayer) => {
    let p = ramps.get(l.id)
    if (!p) {
      p = fetchFn(legendUrl(l)).then(r => (r.ok ? r.json() : null)).then(j => legendRamp(j)).catch(() => null)
      ramps.set(l.id, p)
    }
    return p
  }

  let map: MlMap | null = null
  let pick: MonthPick | null = null
  let problem: string | null = null
  let ramp: Awaited<ReturnType<typeof legendRamp>> = null
  let before: string | null = null
  const changed = () => opts.onchange?.()
  const layerNow = () => (pick ? byId.get(pick.dataset)! : null)

  function choose(t: string | null) {
    pick = pickDataset(monthOf(t), records)
    const l = layerNow()
    if (!l) return
    void rampOf(l).then(r => { if (layerNow() === l) { ramp = r; changed() } })
  }
  const tiles = () => { const l = layerNow(); return l && pick ? [tileTemplate(l, wmtsTime(pick.month))] : [] }
  // a tile the server refused, or no answer: said once in the legend, until the next period or a retry
  const onError = (e: ErrorEvent & { sourceId?: string }) => {
    if (e.sourceId !== SOURCE_ID || problem) return
    problem = `no data: ${cmemsProblem(e.error)}`
    changed()
  }
  function add(m: MlMap) {
    m.addSource(SOURCE_ID, { type: 'raster', tiles: tiles(), tileSize: 256, maxzoom })
    m.addLayer({ id: SOURCE_ID, type: 'raster', source: SOURCE_ID, paint: { 'raster-opacity': TILE_OPACITY, 'raster-resampling': 'nearest', 'raster-fade-duration': 0 } }, before && m.getLayer(before) ? before : undefined)
  }
  function remove(m: MlMap) {
    if (m.getLayer(SOURCE_ID)) m.removeLayer(SOURCE_ID)
    if (m.getSource(SOURCE_ID)) m.removeSource(SOURCE_ID)
  }

  const slot: CmemsSlot = {
    id: `${CMEMS_KIND}:${product.dataset}:${variable.variable}`,
    kind: CMEMS_KIND as SlotKind,
    title,
    credit: cmemsCredit(product),
    serverDrawn: true,
    mount(m, beforeId, t) {
      map = m
      before = beforeId
      problem = null
      choose(t)
      add(m)
      m.on('error', onError)
      changed()
    },
    update(t) {
      choose(t)
      problem = null
      const src = map?.getSource(SOURCE_ID) as { setTiles?: (t: string[]) => void } | undefined
      src?.setTiles?.(tiles())
      changed()
    },
    unmount(m) {
      m.off('error', onError)
      remove(m)
      map = null
    },
    retry() {
      if (!map) return
      problem = null
      remove(map)
      add(map)
      changed()
    },
    legend() {
      const l = layerNow()
      return {
        title, t: pick ? `${pick.month}-01` : null, via: CMEMS_VIA, problem, units: variable.units || null,
        ramp: ramp ? { min: ramp.min, max: ramp.max, colors: ramp.colors } : null,
        stats: l?.min != null && l.max != null ? { minimum: l.min, maximum: l.max } : null,
      }
    },
    drawn: () => pick,
    level: () => levelText(variable.level, layerNow()?.elevation ?? null),
    scale() {
      const l = layerNow()
      if (!l) return ''
      if (ramp) return scaleText({ style: l.style, min: ramp.min, max: ramp.max, units: variable.units, from: 'GetLegend' })
      return l.min != null && l.max != null ? scaleText({ style: l.style, min: l.min, max: l.max, units: variable.units, from: 'capabilities' }) : ''
    },
    async valueAt(lng, lat) {
      const l = layerNow()
      if (!l || !pick) return null
      const r = await fetchFn(featureInfoUrl(l, wmtsTime(pick.month), lng, lat, maxzoom))
      return r.ok ? featureValue(await r.json()) : null
    },
    legendLine(asked) {
      const line = cmemsLegendLine({ title, month: pick?.month ?? null, level: slot.level(), scale: slot.scale(), problem })
      return pick?.clamped && asked ? `${line} · ${moveLine(asked, pick.month, pick.clamped)}` : line
    },
    monthText: () => (pick && !pick.clamped && !problem ? monthWords(pick.month) : null),
    async valueLine(lng, lat, centre) {
      const month = pick?.month
      try {
        const v = month ? await slot.valueAt(lng, lat) : null
        return v && month ? clickLine(v, centre(v.lat, v.lon), variable.units, month) : 'Cell: no value here (land, or outside the record)'
      } catch { return `Cell: ${WMTS_HOST} did not answer` }
    },
  }
  return slot
}
