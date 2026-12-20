// the report spec (plan §6): chosen places × chosen indicators in a chosen layout. plain functions, no DOM, so the
// viewer and the Node figure export (SanctuaryWatch, Phase 4) read a spec the same way. the selection rules themselves
// (matchPlaces, expandPlaces, matchIndicators, expandIndicators, seriesLeads, the pi px ii ix keys) live in
// @oceanmetrics/catalog/report since catalog 0.5.0, shared with the alerts Worker; import them from there.
// - selections are rules, never expanded lists. places: `*`, `coll:<slug>`, `set:<id>` (a place set: its groups), or a
//   place_id. indicators: `*` (each series' lead), `all` (every indicator), `cat:<term>`, `series:<id>` (its lead),
//   `series:<id>:*` (every member), or an id. each untick goes in `exclude`. a live report picks up what is published
//   later; `as_of` (a manifest version) marks a frozen one.
// - the places and indicators of the spec ARE the selection of the whole viewer (the Matrix, Map, Report and Place views
//   write the same pi, px, ii and ix keys); the other keys belong to the Report.
// - in a URL the spec is flat, readable keys (`pi`, `px`, `ii`, `ix`, `ctx`, `layout`, `status`, `recent`, `base`,
//   `grain`, `from`, `to`, `split`, `ys`, `asof`, `title`); defaults are left out, so the default spec writes nothing.
// - the order of the places and indicators (`order`, src/report/order.ts) is shared like the selection: `ps pg po` for the places and
//   `is ig io` for the indicators (a sort key, grouping off, a custom id list); the default (groups A-Z, items A-Z) writes nothing.
// - `ys=free` gives each Small multiples panel its own y axis (the default is one axis shared by a row). `ctx` (context
//   extents) is still read so an old link does not break, but no layout shows it.
// - the layouts (LAYOUTS below): Cards and Scorecard, Small multiples (one sparkline-sized chart per place for each of up to
//   3 indicators), Quad plot (indicators or places as points: recent trend against recent mean, in SD units, ≤ 30), Map sheet
//   (one indicator as a choropleth with a time slider) and Dossier (paged for print: figure, caption, method, citation and
//   Reproduce for every place and indicator). every report also carries a locator map (except the Map sheet, which is one).
import type { Grain, MethodId, Status, Trend } from '@oceanmetrics/status'
import { DEFAULT_RULES, rulesFromParams, rulesParams } from '@oceanmetrics/catalog/report'
import type { PlaceLike } from '@oceanmetrics/catalog/report'
import { DEFAULT_ORDER, isDefaultOrder, orderFromParams, orderParams } from './order.ts'
import type { OrderSpec } from './order.ts'

export type Layout = 'cards' | 'scorecard' | 'small-multiples' | 'quad' | 'map-sheet' | 'dossier'
export type Depth = 'skim' | 'swim' | 'dive'
export const LAYOUT_IDS: Layout[] = ['cards', 'scorecard', 'small-multiples', 'quad', 'map-sheet', 'dossier']
const METHODS: MethodId[] = ['iea-sd', 'names-pct', 'values']
const GRAINS: Grain[] = ['all', 'decade', 'year', 'month', 'day']

export interface ReportSpec {
  places: { include: string[]; exclude: string[]; context: boolean }
  indicators: { include: string[]; exclude: string[] }
  /** the order of the places and the indicators: shared by every view with the selection (src/report/order.ts) */
  order: OrderSpec
  layout: Layout
  /** sections, when a fix split an over-budget report: one per place or one per category; null = one report */
  split: 'place' | 'category' | null
  /** Small multiples: one y axis for the panels of an indicator (shared) or one each (free) */
  yaxis: 'shared' | 'free'
  style: { status: MethodId; recent: number; baseline: [number, number] | null }
  time: { grain: Grain; from: number | null; to: number | null }
  depth: Depth
  as_of: string | null
  title: string | null
}

export const DEFAULT_SPEC: ReportSpec = {
  places: { ...structuredClone(DEFAULT_RULES.places), context: false },
  indicators: structuredClone(DEFAULT_RULES.indicators),
  order: DEFAULT_ORDER,
  layout: 'cards',
  split: null,
  yaxis: 'shared',
  style: { status: 'iea-sd', recent: 5, baseline: null },
  time: { grain: 'year', from: null, to: null },
  depth: 'swim',
  as_of: null,
  title: null,
}

// ---- the URL form ----

const int = (v: string | undefined) => (v != null && /^-?\d+$/.test(v) ? Number(v) : null)

/** a spec from the decoded key/value pairs of a URL (unknown or malformed values fall back to the default) */
export function specFromParams(kv: Map<string, string>, depth: Depth = DEFAULT_SPEC.depth): ReportSpec {
  const d = DEFAULT_SPEC
  const rules = rulesFromParams(kv)
  const layout = kv.get('layout') as Layout
  const status = kv.get('status') as MethodId
  const grain = kv.get('grain') as Grain
  const recent = int(kv.get('recent'))
  const base = /^(\d{4})-(\d{4})$/.exec(kv.get('base') ?? '')
  return {
    places: { ...rules.places, context: kv.get('ctx') === '1' },
    indicators: rules.indicators,
    order: orderFromParams(kv),
    layout: LAYOUT_IDS.includes(layout) ? layout : d.layout,
    split: kv.get('split') === 'place' || kv.get('split') === 'category' ? (kv.get('split') as 'place' | 'category') : null,
    yaxis: kv.get('ys') === 'free' ? 'free' : d.yaxis,
    style: {
      status: METHODS.includes(status) ? status : d.style.status,
      recent: recent != null && recent >= 2 && recent <= 50 ? recent : d.style.recent,
      baseline: base && Number(base[1]) <= Number(base[2]) ? [Number(base[1]), Number(base[2])] : null,
    },
    time: { grain: GRAINS.includes(grain) ? grain : d.time.grain, from: int(kv.get('from')), to: int(kv.get('to')) },
    depth,
    as_of: kv.get('asof') || null,
    title: kv.get('title') || null,
  }
}

/** the spec's keys and values for a URL, in a fixed order, defaults left out (depth is the view's shared key) */
export function specParams(s: ReportSpec): [string, string][] {
  const d = DEFAULT_SPEC
  const rules = rulesParams({ places: s.places, indicators: s.indicators })
  const axis = (keys: string[]) => rules.filter(([k]) => keys.includes(k))
  const out: [string, string][] = [...axis(['pi', 'px'])]
  if (s.places.context) out.push(['ctx', '1'])
  out.push(...axis(['ii', 'ix']))
  out.push(...orderParams(s.order ?? d.order))
  if (s.layout !== d.layout) out.push(['layout', s.layout])
  if (s.style.status !== d.style.status) out.push(['status', s.style.status])
  if (s.style.recent !== d.style.recent) out.push(['recent', String(s.style.recent)])
  if (s.style.baseline) out.push(['base', `${s.style.baseline[0]}-${s.style.baseline[1]}`])
  if (s.time.grain !== d.time.grain) out.push(['grain', s.time.grain])
  if (s.time.from != null) out.push(['from', String(s.time.from)])
  if (s.time.to != null) out.push(['to', String(s.time.to)])
  if (s.split) out.push(['split', s.split])
  if (s.yaxis !== d.yaxis) out.push(['ys', s.yaxis])
  if (s.as_of) out.push(['asof', s.as_of])
  if (s.title) out.push(['title', s.title])
  return out
}

/** the canonical report.json text: keys in the spec's order, two-space indent */
export function specJson(s: ReportSpec): string {
  // the default order is left out, so a report that never set one keeps the id (and the file) it had before the order existed
  if (!s.order || isDefaultOrder(s.order)) {
    const { order: _order, ...rest } = s
    return JSON.stringify(rest, null, 2)
  }
  return JSON.stringify(s, null, 2)
}

/**
 * the report id: a short hash (FNV-1a, 48 bits as 12 hex digits) of the canonical spec with the manifest version,
 * the same construction as a cell's configuration hash. stable, deterministic, not cryptographic.
 */
export function specId(s: ReportSpec, manifestVersion: string): string {
  const text = specJson({ ...s, depth: DEFAULT_SPEC.depth }) + '\n' + manifestVersion
  let h1 = 0x811c9dc5, h2 = 0x01000193
  for (let i = 0; i < text.length; i++) {
    h1 = Math.imul(h1 ^ text.charCodeAt(i), 16777619) >>> 0
    h2 = Math.imul(h2 ^ text.charCodeAt(i), 2246822519) >>> 0
  }
  return (h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0')).slice(0, 12)
}

// ---- coverage counts ----

/**
 * coverage counts for the tree ("7 of 9 places"): for each indicator, how many of the chosen places have a value at
 * any grain. `rows` are coverage rows (place_id, coll, indicator, last_value).
 */
export function coverageCounts(rows: { place_id: string; indicator: string; last_value: number | null }[], places: PlaceLike[]): Map<string, number> {
  const chosen = new Set(places.map(p => p.id))
  const seen = new Map<string, Set<string>>()
  for (const r of rows) {
    if (r.last_value == null || !chosen.has(r.place_id)) continue
    if (!seen.has(r.indicator)) seen.set(r.indicator, new Set())
    seen.get(r.indicator)!.add(r.place_id)
  }
  return new Map([...seen].map(([ind, s]) => [ind, s.size]))
}

// ---- layouts and the panel budget ----

export interface LayoutInfo {
  title: string
  /** caps on places, indicators and panels (places × indicators); absent = no cap */
  caps: { places?: number; indicators?: number; panels?: number }
  /** laid out for paper, one section after another: never over budget */
  paged?: boolean
}

export const LAYOUTS: Record<Layout, LayoutInfo> = {
  cards: { title: 'Cards', caps: { places: 3, panels: 40 } },
  scorecard: { title: 'Scorecard', caps: { places: 60, indicators: 20 } },
  'small-multiples': { title: 'Small multiples', caps: { places: 30, indicators: 3 } },
  quad: { title: 'Quad plot', caps: { panels: 30 } },
  'map-sheet': { title: 'Map sheet', caps: { indicators: 1 } },
  dossier: { title: 'Dossier', caps: {}, paged: true },
}

export type Fix =
  | { kind: 'layout'; layout: Layout }
  | { kind: 'split'; by: 'place' | 'category'; sections: number }
  | { kind: 'collapse' }

export interface Budget {
  places: number
  indicators: number
  panels: number
  /** which caps are exceeded, e.g. ["places > 3", "panels > 40"] */
  over: string[]
  ok: boolean
  /** the ways out, in order: another layout that fits, sections that fit, collapsing series to their leads */
  fixes: Fix[]
}

function overCaps(layout: Layout, places: number, indicators: number): string[] {
  const c = LAYOUTS[layout].caps
  const over: string[] = []
  if (c.places != null && places > c.places) over.push(`places > ${c.places}`)
  if (c.indicators != null && indicators > c.indicators) over.push(`metrics > ${c.indicators}`)
  if (c.panels != null && places * indicators > c.panels) over.push(`panels > ${c.panels}`)
  return over
}

/**
 * the budget of a layout for a selection. `categories` is how many category sections the indicators fall in, and
 * `nonLeads` whether any chosen indicator is not its series' lead (so collapsing would shrink the selection).
 */
export function budget(layout: Layout, places: number, indicators: number, categories = 1, nonLeads = false): Budget {
  const over = LAYOUTS[layout].paged ? [] : overCaps(layout, places, indicators)
  const fixes: Fix[] = []
  if (over.length) {
    for (const l of LAYOUT_IDS) if (l !== layout && l !== 'dossier' && overCaps(l, places, indicators).length === 0) fixes.push({ kind: 'layout', layout: l })
    if (places > 1 && overCaps(layout, 1, indicators).length === 0) fixes.push({ kind: 'split', by: 'place', sections: places })
    const perCat = Math.ceil(indicators / Math.max(1, categories))
    if (categories > 1 && overCaps(layout, places, perCat).length === 0) fixes.push({ kind: 'split', by: 'category', sections: categories })
    if (nonLeads) fixes.push({ kind: 'collapse' })
  }
  return { places, indicators, panels: places * indicators, over, ok: over.length === 0, fixes }
}

/** "9 places × 12 indicators = 108 panels; Cards shows up to 40" */
export function budgetLine(layout: Layout, b: Budget): string {
  const n = (k: number, w: string) => `${k} ${w}${k === 1 ? '' : 's'}`
  const c = LAYOUTS[layout].caps
  const head = `${n(b.places, 'place')} × ${n(b.indicators, 'metric')} = ${n(b.panels, 'panel')}`
  if (LAYOUTS[layout].paged) return `${head}; ${LAYOUTS[layout].title} pages them all`
  const caps = [c.places != null ? `${c.places} places` : null, c.indicators != null ? `${c.indicators} metrics` : null, c.panels != null ? `${c.panels} panels` : null].filter(Boolean)
  return `${head}; ${LAYOUTS[layout].title} shows up to ${caps.join(' and ')}`
}

// ---- exceptions first ----

/** sort rank of a panel when a status method is on: out-of-range status first, then a trend, then the rest */
export function exceptionRank(status: Status | null | undefined, trend: Trend | null | undefined): number {
  if (status === 'above' || status === 'below') return 0
  if (trend === 'up' || trend === 'down') return 1
  if (status === 'within' || trend === 'flat') return 2
  return 3
}
