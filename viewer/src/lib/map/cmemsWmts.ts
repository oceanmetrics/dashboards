// Copernicus Marine's WMTS (https://wmts.marine.copernicus.eu/teroWmts, KVP only, no login, CORS open), in plain functions:
// the capabilities of a product (one request, 10 to 16 kB gzip, every dataset of the product with its layers, styles, value
// range, time and elevation), the tile url template for MapLibre, the GetLegend answer as a ramp, and a clicked value
// (GetFeatureInfo, whose GeoJSON point comes back [lat, lon]). no MapLibre and no DOM: the capabilities are read with regular
// expressions, so the tests run in node. measured 2026-12-20 (README "Copernicus Marine tiles").
export const WMTS_URL = 'https://wmts.marine.copernicus.eu/teroWmts'
export const WMTS_HOST = 'wmts.marine.copernicus.eu'

/** one layer of the capabilities: `<product>/<dataset with version>/<variable>` */
export interface WmtsLayer {
  id: string
  product: string
  /** with its version suffix (`cmems_mod_glo_phy_my_0.083deg_P1M-m_202311`) */
  dataset: string
  variable: string
  /** the default style (`cmap:thermal`) */
  style: string
  min: number | null
  max: number | null
  units: string | null
  /** the months of the time dimension, ascending ("1993-01" ...) */
  months: string[]
  /** the default elevation (the top level of a 3-D variable, negative metres); null without one */
  elevation: number | null
}

export const capabilitiesUrl = (product: string) => `${WMTS_URL}/${product}?service=WMTS&request=GetCapabilities`

const tag = (s: string, name: string) => new RegExp(`<${name}>([^<]*)</${name}>`).exec(s)?.[1] ?? null
const numOr = (v: string | null) => (v != null && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null)

/** the months of a time dimension: its `Value`s, a list of instants or a `start/end/P1M` range */
export function monthsOf(values: readonly string[]): string[] {
  const out = new Set<string>()
  for (const v of values) {
    const r = /^(\d{4})-(\d{2})[^/]*\/(\d{4})-(\d{2})[^/]*\/P1M$/.exec(v)
    if (r) {
      for (let y = +r[1], m = +r[2]; y < +r[3] || (y === +r[3] && m <= +r[4]); m === 12 ? (y++, (m = 1)) : m++) out.add(`${y}-${String(m).padStart(2, '0')}`)
    } else if (/^\d{4}-\d{2}-01T[^/]*$/.test(v)) out.add(v.slice(0, 7))
  }
  return [...out].sort()
}

/**
 * the layers of a variable in a product's capabilities whose dataset (its version suffix dropped) is one of `datasets`: the
 * monthly datasets a key can draw from (the multi-year one and its interim twin). a dataset listed in several versions keeps
 * its latest
 */
export function layersOf(xml: string, variable: string, datasets: readonly string[]): WmtsLayer[] {
  const out = new Map<string, WmtsLayer>()
  for (const m of xml.matchAll(/<Layer\b[^>]*>([\s\S]*?)<\/Layer>/g)) {
    const body = m[1]
    const id = tag(body, 'ows:Identifier')
    const bits = id?.split('/') ?? []
    if (bits.length !== 3 || bits[2] !== variable) continue
    const family = bits[1].replace(/_\d{6}$/, '')
    if (!datasets.includes(family)) continue
    const dims = [...body.matchAll(/<Dimension>([\s\S]*?)<\/Dimension>/g)].map(d => d[1])
    const dim = (name: string) => dims.find(d => tag(d, 'ows:Identifier') === name) ?? null
    const time = dim('time')
    const elev = dim('elevation')
    const styles = [...body.matchAll(/<Style\b([^>]*)>\s*<ows:Identifier>([^<]+)<\/ows:Identifier>/g)]
    const style = styles.find(s => /isDefault="true"/.test(s[1]))?.[2] ?? styles[0]?.[2] ?? ''
    const layer: WmtsLayer = {
      id: id!, product: bits[0], dataset: bits[1], variable, style,
      min: numOr(tag(body, 'MinimumValue')), max: numOr(tag(body, 'MaximumValue')), units: tag(body, 'Unit'),
      months: time ? monthsOf([...time.matchAll(/<Value>([^<]*)<\/Value>/g)].map(v => v[1])) : [],
      elevation: elev ? numOr(tag(elev, 'Default')) : null,
    }
    const had = out.get(family)
    if (!had || had.dataset < layer.dataset) out.set(family, layer)
  }
  return [...out.values()]
}

const enc = encodeURIComponent

/** the tile url template of a layer at a month (EPSG:3857, 256-px PNG); the elevation is the layer's default, its top level */
export function tileTemplate(layer: Pick<WmtsLayer, 'id' | 'style'>, time: string): string {
  return `${WMTS_URL}?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${enc(layer.id)}&STYLE=${enc(layer.style)}&FORMAT=image%2Fpng`
    + `&TILEMATRIXSET=EPSG%3A3857&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&TIME=${enc(time)}`
}

/** the layer's legend as JSON (the capabilities' own LegendURL double-encodes FORMAT, and the server refuses that form) */
export const legendUrl = (layer: Pick<WmtsLayer, 'id' | 'style'>) => `${WMTS_URL}?SERVICE=WMTS&REQUEST=GetLegend&LAYER=${enc(layer.id)}&STYLE=${enc(layer.style)}&FORMAT=application%2Fjson`

/** a continuous GetLegend answer as a ramp: `n` colours sampled evenly from its colour map, over its value range */
export function legendRamp(json: unknown, n = 9): { min: number; max: number; colors: string[]; units: string | null } | null {
  const c = (json as { continuous?: { valueMin?: number; valueMax?: number; units?: string; cmap?: { colorMap?: number[][] } } })?.continuous
  const map = c?.cmap?.colorMap
  if (!c || !map?.length || !Number.isFinite(c.valueMin) || !Number.isFinite(c.valueMax)) return null
  const hex = (rgb: number[]) => `#${rgb.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join('')}`
  const colors = Array.from({ length: n }, (_, i) => hex(map[Math.round((i * (map.length - 1)) / (n - 1))]))
  return { min: c.valueMin!, max: c.valueMax!, colors, units: c.units ?? null }
}

/** the tile and the pixel in it of a point at zoom `z` (Web Mercator, 256-px tiles; the latitude held inside the projection) */
export function tilePixel(lng: number, lat: number, z: number): { col: number; row: number; i: number; j: number } {
  const n = 2 ** z
  const la = Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI / 180
  const x = ((((lng + 180) % 360) + 360) % 360) / 360 * n
  const y = (1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2 * n
  const col = Math.min(n - 1, Math.floor(x)), row = Math.min(n - 1, Math.floor(y))
  return { col, row, i: Math.min(255, Math.floor((x - col) * 256)), j: Math.min(255, Math.floor((y - row) * 256)) }
}

/** the value of the layer under a point at a month (GetFeatureInfo, JSON), asked at zoom `z` */
export function featureInfoUrl(layer: Pick<WmtsLayer, 'id' | 'style'>, time: string, lng: number, lat: number, z: number): string {
  const p = tilePixel(lng, lat, z)
  return `${WMTS_URL}?SERVICE=WMTS&REQUEST=GetFeatureInfo&VERSION=1.0.0&LAYER=${enc(layer.id)}&STYLE=${enc(layer.style)}&FORMAT=image%2Fpng`
    + `&TILEMATRIXSET=EPSG%3A3857&TILEMATRIX=${z}&TILEROW=${p.row}&TILECOL=${p.col}&I=${p.i}&J=${p.j}&INFOFORMAT=application%2Fjson&TIME=${enc(time)}`
}

/** the value GetFeatureInfo gave, with the cell centre from its properties (its GeoJSON point is [lat, lon], so it is not read); null off the data */
export function featureValue(json: unknown): { value: number; units: string | null; lat: number; lon: number } | null {
  const p = (json as { features?: { properties?: { value?: unknown; units?: string; lat?: number; lon?: number } }[] })?.features?.[0]?.properties
  if (!p || typeof p.value !== 'number' || !Number.isFinite(p.value) || typeof p.lat !== 'number' || typeof p.lon !== 'number') return null
  return { value: p.value, units: p.units ?? null, lat: p.lat, lon: p.lon }
}

/** what the legend says of a server without the layer (the grid kind's words, gridLayer.ts MISSING_DATASET) */
export const CMEMS_MISSING = 'does not have this dataset right now'

/**
 * a failure as the legend says it: the host and the status, never the server's XML; a layer or dataset the server does not
 * know ("... not found") as `CMEMS_MISSING`; a request that got no answer at all as "did not answer"
 */
export function cmemsProblem(e: unknown): string {
  const m = String((e as Error)?.message ?? e)
  if (/not found/i.test(m)) return `${WMTS_HOST} ${CMEMS_MISSING}`
  const status = /(?:HTTP |\()([1-5]\d\d)\b/.exec(m)?.[1] ?? (e as { status?: number })?.status
  if (status) return `${WMTS_HOST} answered HTTP ${status}`
  return `${WMTS_HOST} did not answer`
}

/** the text of an OGC exception report ("Layer ... not found in catalogue"), or the status */
export function exceptionText(body: string, status: number): string {
  const t = /<Exception\b[^>]*>([\s\S]*?)<\/Exception>/.exec(body)?.[1]?.replace(/<[^>]*>/g, '').trim()
  return t ? `${t} (HTTP ${status})` : `HTTP ${status}`
}
