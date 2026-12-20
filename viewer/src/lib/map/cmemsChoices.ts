// the `cmems` kind of the layer slot, what the Map needs before any such layer is drawn: the curated Copernicus Marine layers
// (its own map tiles, drawn by its server for the whole ocean) of the monthly datasets of the two products the owner chose
// (2026-12-20), the Global Ocean Physics Reanalysis (GLOBAL_MULTIYEAR_PHY_001_030) and the Global Ocean Biogeochemistry Hindcast
// (GLOBAL_MULTIYEAR_BGC_001_029); their hash keys (`layer=cmems:<dataset>:<variable>`) and the picker's choices. this module is
// in the Map's chunk; the rest of the kind (cmemsLayer.ts: the month drawn, the legend; cmemsWmts.ts: the requests; cmemsKind.ts:
// the slot) is a lazy chunk, loaded when a cmems layer is first chosen.
//
// what server-drawn tiles cannot do: they are not cut to the places, their colour range is the server's (fixed per layer in
// its capabilities; COLORSCALERANGE and VMIN/VMAX are ignored, measured 2026-12-20), and there is no slice in the browser, so
// Compare, Difference and Palette are off for this kind (`SERVER_DRAWN_LINE`), said where those controls sit.
import type { LayerChoice } from './gridLayer.ts'

export const CMEMS_KIND = 'cmems'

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

/** what the Map says where Compare, Difference and Palette sit when the layer is Copernicus Marine's */
export const SERVER_DRAWN_LINE = 'Compare, Difference and Palette need a layer sliced in the browser; Copernicus Marine draws these tiles on its server, at its own colours.'
