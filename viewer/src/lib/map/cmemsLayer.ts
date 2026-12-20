// the `cmems` kind of the layer slot, its rules in plain functions: Copernicus Marine's own map tiles (its public WMTS, drawn
// by its server for the whole ocean) under the places, for the monthly datasets of the two products the owner chose
// (2026-12-20): the Global Ocean Physics Reanalysis (GLOBAL_MULTIYEAR_PHY_001_030) and the Global Ocean Biogeochemistry
// Hindcast (GLOBAL_MULTIYEAR_BGC_001_029). here: the curated layers, the month a period draws, the dataset (multi-year `my`
// or interim `myint`) that holds it, the legend line and the credit. the WMTS requests and their answers (capabilities, tile
// and legend urls, a clicked value) are cmemsWmts.ts; the slot itself (a MapLibre raster source) is cmemsKind.ts, a lazy chunk
// loaded when a cmems layer is first chosen. no MapLibre here.
//
// what server-drawn tiles cannot do: they are not cut to the places, their colour range is the server's (fixed per layer in
// its capabilities; COLORSCALERANGE and VMIN/VMAX are ignored, measured 2026-12-20), and there is no slice in the browser, so
// Compare, Difference and Palette are off for this kind (`SERVER_DRAWN_LINE`), said where those controls sit.
import { latLonText } from './gridLayer.ts'
import type { LayerChoice } from './gridLayer.ts'

export const CMEMS_KIND = 'cmems'
export const WMTS_URL = 'https://wmts.marine.copernicus.eu/teroWmts'
export const WMTS_HOST = 'wmts.marine.copernicus.eu'

export interface CmemsProduct {
  id: string
  title: string
  doi: string
  /** the multi-year monthly dataset, without its version suffix: the id of the hash key (`cmems:<dataset>:<variable>`) */
  dataset: string
  /** the grid step in degrees (both axes) */
  step: number
  group: string
}

/** the two products, as their STAC and capabilities name them (read 2026-12-20) */
export const CMEMS_PRODUCTS: readonly CmemsProduct[] = [
  { id: 'GLOBAL_MULTIYEAR_PHY_001_030', title: 'Global Ocean Physics Reanalysis', doi: '10.48670/moi-00021', dataset: 'cmems_mod_glo_phy_my_0.083deg_P1M-m', step: 1 / 12, group: 'Copernicus Marine physics reanalysis, monthly' },
  { id: 'GLOBAL_MULTIYEAR_BGC_001_029', title: 'Global Ocean Biogeochemistry Hindcast', doi: '10.48670/moi-00019', dataset: 'cmems_mod_glo_bgc_my_0.25deg_P1M-m', step: 0.25, group: 'Copernicus Marine biogeochemistry hindcast, monthly' },
]

export interface CmemsVariable {
  dataset: string
  variable: string
  /** plain words */
  label: string
  /** the unit as the legend says it */
  units: string
  /** where the tile draws it: the top level of a 3-D variable (the capabilities' default elevation), the sea floor, or a 2-D field */
  level: 'surface' | 'floor' | 'field'
}

const PHY = CMEMS_PRODUCTS[0].dataset
const BGC = CMEMS_PRODUCTS[1].dataset
/** the curated layers, each one the capabilities of the monthly dataset offer (checked 2026-12-20; a 3-D one draws its top level) */
export const CMEMS_VARIABLES: readonly CmemsVariable[] = [
  { dataset: PHY, variable: 'thetao', label: 'Sea water temperature', units: '°C', level: 'surface' },
  { dataset: PHY, variable: 'so', label: 'Salinity', units: 'PSU', level: 'surface' },
  { dataset: PHY, variable: 'zos', label: 'Sea surface height', units: 'm', level: 'field' },
  { dataset: PHY, variable: 'mlotst', label: 'Mixed layer depth', units: 'm', level: 'field' },
  { dataset: PHY, variable: 'bottomT', label: 'Bottom temperature', units: '°C', level: 'floor' },
  { dataset: BGC, variable: 'chl', label: 'Chlorophyll', units: 'mg/m³', level: 'surface' },
  { dataset: BGC, variable: 'o2', label: 'Dissolved oxygen', units: 'mmol/m³', level: 'surface' },
  { dataset: BGC, variable: 'no3', label: 'Nitrate', units: 'mmol/m³', level: 'surface' },
  { dataset: BGC, variable: 'po4', label: 'Phosphate', units: 'mmol/m³', level: 'surface' },
  { dataset: BGC, variable: 'ph', label: 'pH', units: '', level: 'surface' },
  { dataset: BGC, variable: 'nppv', label: 'Net primary production', units: 'mg C/m³/day', level: 'surface' },
]

// ---- the key ----

export const cmemsKey = (v: Pick<CmemsVariable, 'dataset' | 'variable'>) => `${CMEMS_KIND}:${v.dataset}:${v.variable}`

/** whether a hash `layer` is a Copernicus Marine one (server-drawn tiles) */
export const isCmemsLayer = (layer: string | null | undefined): boolean => !!layer && layer.startsWith(`${CMEMS_KIND}:`)

/** the product and the curated variable a key names; null for anything not in the curated set */
export function cmemsLayerOf(spec: { id: string; variable: string | null }): { product: CmemsProduct; variable: CmemsVariable } | null {
  const product = CMEMS_PRODUCTS.find(p => p.dataset === spec.id)
  const variable = CMEMS_VARIABLES.find(v => v.dataset === spec.id && v.variable === spec.variable)
  return product && variable ? { product, variable } : null
}

// ---- the picker's choices ----

/** one choice per curated layer, named in plain words with its unit, under its product */
export function cmemsChoices(): LayerChoice[] {
  return CMEMS_VARIABLES.map(v => ({ value: cmemsKey(v), label: `${v.label}${v.units ? ` (${v.units})` : ''}`, group: CMEMS_PRODUCTS.find(p => p.dataset === v.dataset)!.group }))
}

/** the select's choices with the curated Copernicus Marine layers after the others; a curated one is never also "From the link" */
export function withCmemsChoices(choices: readonly LayerChoice[]): LayerChoice[] {
  const ours = cmemsChoices()
  const keys = new Set(ours.map(c => c.value))
  return [...choices.filter(c => !(keys.has(c.value) && c.group === 'From the link')), ...ours]
}

// ---- the month drawn ----

const MONTH_WORDS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/**
 * the month a period draws, "YYYY-MM": a month is itself, a day is its month, and a year is its January (the grid kind's
 * `stepDate` draws a year at its first day, so both kinds show the same month); null stays null (the record's latest)
 */
export function monthOf(t: string | null | undefined): string | null {
  if (!t) return null
  const m = /^(\d{4})(?:-(\d{1,2}))?/.exec(t)
  return m ? `${m[1]}-${(m[2] ?? '1').padStart(2, '0')}` : null
}

/** a month in words: "2026-06" -> "Jun 2026" */
export function monthWords(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return `${MONTH_WORDS[m - 1]} ${y}`
}

/** the WMTS `TIME` of a month: "2026-06" -> "2026-06-01T00:00:00Z" (a monthly layer lists each month at its first day) */
export const wmtsTime = (month: string) => `${month}-01T00:00:00Z`

/** one dataset's record: its versioned id and the months it holds, ascending */
export interface DatasetRecord { id: string; months: readonly string[] }

/** the multi-year dataset or the interim one that continues it, from its id */
export const datasetRole = (id: string): 'my' | 'myint' | null => (/_myint_/.test(id) ? 'myint' : /_my_/.test(id) ? 'my' : null)

/** the interim twin of a multi-year dataset id (`..._my_...` -> `..._myint_...`) */
export const interimOf = (id: string) => id.replace('_my_', '_myint_')

/** which dataset draws a month and which month it draws; `clamped` says how a month outside the records was moved */
export interface MonthPick { dataset: string; month: string; clamped: 'end' | 'start' | 'gap' | null }

/**
 * the dataset that holds the month asked and the month drawn. the multi-year (`my`) and interim (`myint`) datasets cover
 * different years: a month held by one is drawn from it (by `my` when both hold it, the consolidated record); none (null)
 * is the latest month of all; a month after every record draws the last month, before every record the first; a month
 * between the records (none holds it) draws the latest month before it. null when no record holds any month
 */
export function pickDataset(month: string | null, records: readonly DatasetRecord[]): MonthPick | null {
  const rs = records.filter(r => r.months.length).sort((a, b) => Number(datasetRole(a.id) === 'myint') - Number(datasetRole(b.id) === 'myint'))
  if (!rs.length) return null
  const last = rs.reduce((b, r) => (r.months.at(-1)! > b.months.at(-1)! ? r : b))
  if (!month) return { dataset: last.id, month: last.months.at(-1)!, clamped: null }
  const holds = rs.find(r => r.months.includes(month))
  if (holds) return { dataset: holds.id, month, clamped: null }
  if (month > last.months.at(-1)!) return { dataset: last.id, month: last.months.at(-1)!, clamped: 'end' }
  const first = rs.reduce((b, r) => (r.months[0] < b.months[0] ? r : b))
  if (month < first.months[0]) return { dataset: first.id, month: first.months[0], clamped: 'start' }
  let best: { dataset: string; month: string } | null = null
  for (const r of rs) for (const m of r.months) if (m < month && (!best || m > best.month)) best = { dataset: r.id, month: m }
  return { ...best!, clamped: 'gap' }
}

/** what the legend adds when the month asked is not in the record: the grid kind's words (gridLayer.ts `clampLine`), and a gap's */
export function moveLine(asked: string, drawn: string, clamped: 'end' | 'start' | 'gap'): string {
  const d = monthWords(drawn)
  if (clamped === 'end') return `${asked} is past the record of this layer: its last month, ${d}, is drawn`
  if (clamped === 'start') return `${asked} is before the record of this layer: its first month, ${d}, is drawn`
  return `${asked} is not in the record of this layer: the month before it, ${d}, is drawn`
}

// ---- the tiles ----

/**
 * the deepest zoom the tiles are asked at: the first zoom whose 256-px tiles hold a pixel per grid cell, plus one (finer tiles
 * only repeat the cells; MapLibre draws them larger from there). 6 for the 1/12° physics, 4 for the 0.25° biogeochemistry
 */
export function tileMaxZoom(step: number): number {
  const z = Math.ceil(Math.log2(360 / step / 256)) + 1
  return Math.min(10, Math.max(2, z))
}

/** the tiles' opacity over the sea floor, as the grid kind's slice (gridLayer.ts SLICE_OPACITY) */
export const TILE_OPACITY = 0.8

// ---- the legend and the credit ----

/** the layer's title: the variable in plain words, the product */
export const cmemsTitle = (v: CmemsVariable, p: CmemsProduct) => `${v.label}, ${p.title}`

/** how it is drawn, said honestly: the server's tiles, the whole ocean, not cut to the places */
export const CMEMS_VIA = 'tiles drawn by Copernicus Marine for the whole ocean, not cut to the places'

/** the credit line: Copernicus Marine Service, the product and its DOI (the citation form of eco_indicators.py), and where the tiles come from */
export const cmemsCredit = (p: CmemsProduct) => `E.U. Copernicus Marine Service Information; ${p.title}; https://doi.org/${p.doi}; tiles from Copernicus Marine's WMTS`

/** where the variable is drawn: "at the surface (0.49 m)", "at the sea floor", or nothing for a 2-D field */
export function levelText(level: CmemsVariable['level'], depth: number | null): string {
  if (level === 'floor') return 'at the sea floor'
  if (level === 'surface') return `at the surface${depth != null ? ` (${Math.abs(depth).toFixed(2)} m)` : ''}`
  return ''
}

const num = (v: number) => (v === 0 ? '0' : Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : Math.abs(v) >= 0.1 ? v.toFixed(2) : v.toPrecision(2))

/**
 * the colour scale in words: the server's colour map and its fixed range, and where it was read ("GetLegend", the server's
 * own legend; "capabilities" when GetLegend did not answer and only the range is known)
 */
export function scaleText(o: { style: string; min: number; max: number; units: string; from: 'GetLegend' | 'capabilities' }): string {
  return `colours ${o.style} from ${num(o.min)} to ${num(o.max)}${o.units ? ` ${o.units}` : ''}, fixed by Copernicus Marine (${o.from})`
}

/**
 * "Layer: <title> at <month> · <level> · tiles drawn by Copernicus Marine ... · <scale>", then why nothing shows when something
 * went wrong, "loading…" until the capabilities are in
 */
export function cmemsLegendLine(o: { title: string; month: string | null; level: string; scale: string; problem: string | null }): string {
  const bits = [`Layer: ${o.title}${o.month ? ` at ${monthWords(o.month)}` : ''}`, o.level, CMEMS_VIA, o.scale].filter(Boolean)
  return bits.join(' · ') + (o.problem ? ` · ${o.problem}` : o.month ? '' : ' · loading…')
}

/** the value under a click, as the legend's "Cell:" line says it: value and unit at the month, the cell centre, and its source */
export function clickLine(v: { value: number; lat: number; lon: number }, units: string, month: string): string {
  const val = Math.abs(v.value) >= 1000 ? v.value.toFixed(0) : Math.abs(v.value) >= 100 ? v.value.toFixed(1) : Math.abs(v.value) >= 0.1 ? v.value.toFixed(2) : v.value.toPrecision(2)
  return `Cell: ${val}${units ? ` ${units}` : ''} in ${monthWords(month)} · ${latLonText(v.lat, v.lon)} (Copernicus Marine GetFeatureInfo)`
}

/** what the Map says where Compare, Difference and Palette sit when the layer is Copernicus Marine's */
export const SERVER_DRAWN_LINE = 'Compare, Difference and Palette need a layer sliced in the browser; Copernicus Marine draws these tiles on its server, at its own colours.'
