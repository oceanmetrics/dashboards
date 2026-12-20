// loading: the manifest (indicators.json) and the coverage table. nothing else is needed for the Matrix: coverage carries
// each place's name, so no gazetteer file is read. the Matrix's first load reads coverage/index.json and the slim file of
// each group its selection shows (src/coverage/parts.ts), not the whole coverage.parquet; a group's full file, or the whole
// table, is read when a view asks for it (`loadGroups`, `loadAll`). plain functions, tested without a browser.
import { parquetReadObjects } from 'hyparquet'
import type { CoverageRow } from '../../../src/coverage/build.ts'
import { groupOf, PARTS_FORMAT, PARTS_INDEX } from '../../../src/coverage/parts.ts'
import type { CoverageParts } from '../../../src/coverage/parts.ts'
import { store } from '../../../src/storage.ts'
import { canonicalColl, canonicalPlaceId, SANCTUARIES_COLL } from '@oceanmetrics/catalog/report'
import type { RuleSet } from '@oceanmetrics/catalog/report'
import type { Grain, MethodId } from '@oceanmetrics/status'

export type VocabId = 'onms' | 'names' | 'eov'
export const VOCAB_IDS: VocabId[] = ['onms', 'names', 'eov']

export interface Term {
  id: string
  label: string
  group?: string
  /** an icon name from src/icons (onms-*, eov-*); the NaMES themes have none */
  glyph?: string
}

export interface Vocab {
  title: string
  source?: string
  credit?: string
  note?: string
  terms: Term[]
}

export interface Provider {
  name: string
  roles: string[]
  url?: string
}

export interface Indicator {
  id: string
  title: string
  short: string
  description?: string
  unit?: string
  unit_label?: string
  decimals?: number
  kind: 'continuous' | 'categorical'
  classes?: Record<string, string>
  /** categorical: the classes are ordered (alert levels), so the map ramps them instead of giving each a hue */
  ordinal?: boolean
  category: Partial<Record<VocabId, string>>
  series: string
  series_title?: string
  /** the quantity measured, shared across producers (`sst`, `ph`); not the ERDDAP variable, which is in the id */
  variable?: string
  lead: boolean
  preferred?: boolean
  min_periods: number
  status_grain: Grain
  status_method: MethodId | 'anomaly' | 'stacked'
  recent: number
  time_grains: Grain[]
  time_range?: [string, string]
  method: { kind: string; summary: string; code?: string }
  producer: { name: string; url?: string; catalog?: string }
  dataset: {
    id: string
    /** the STAC collection id in the gazetteer (`erddap/<id>`), the name erddap-places gives the dataset in a link */
    collection?: string
    title: string
    stac?: string
    via?: string
    providers: Provider[]
    license?: string
    citation?: string | null
    doi?: string | null
  }
  license?: string
  citation?: string
  collections: { coll: string; places: number; rows: number; path: string; time_range?: [string, string] }[]
}

/** a named list of place groups (gazetteer collections) offered as one choice (config/place_sets.yml; `set:<id>` in a link) */
export interface PlaceSet {
  id: string
  title: string
  /** the gazetteer collections, in the order the pickers list them */
  groups: string[]
  note?: string
}

export interface Manifest {
  version: string
  contract?: string
  created?: string
  vocabularies: Record<VocabId, Vocab>
  indicators: Indicator[]
  /** absent in a manifest built before 2026-10-20 */
  place_sets?: PlaceSet[]
}

export interface Catalog {
  /** absolute base URL, with a trailing slash */
  base: string
  manifest: Manifest
  /** the coverage rows read so far: every row (coverage.parquet), or those of the groups in `parts.loaded` */
  coverage: CoverageRow[]
  /** the coverage in parts (coverage/index.json), when the catalog has them and the loader read them; absent: `coverage` is the whole table */
  parts?: LoadedParts | null
}

/** what of the coverage in parts is read */
export interface LoadedParts {
  index: CoverageParts
  /** the groups whose rows are in `coverage`, with the slim columns or all of them */
  loaded: ReadonlyMap<string, 'slim' | 'full'>
  /** the whole coverage.parquet is in: every group, every column */
  all: boolean
}

/** the groups a load asks for, or every row and column */
export type Want = readonly string[] | 'all'


/** the production default: the catalog on the storage host (src/storage.ts) */
export const PUBLISHED_BASE = store('indicators/')
/** the dev default: the repo's catalog/, served by the dev middleware in vite.config.ts */
export const DEV_BASE = './catalog/'

/** `?data=<base URL>` wins; otherwise the dev folder in dev and the published bucket in a build. Trailing slash always. */
export function resolveDataBase(search: string, dev: boolean): string {
  const q = new URLSearchParams(search).get('data')?.trim()
  const base = q || (dev ? DEV_BASE : PUBLISHED_BASE)
  return base.endsWith('/') ? base : base + '/'
}

/** a (possibly relative) base made absolute against the page */
export function absoluteBase(base: string, page = typeof location !== 'undefined' ? location.href : 'http://localhost/'): string {
  return new URL(base, page).href
}

const NUMERIC: (keyof CoverageRow)[] = ['n_periods', 'last_value', 'recent_mean', 'lt_mean', 'lt_sd']

/** hyparquet returns int64 as bigint: coverage rows carry plain numbers */
export function normalizeRow(r: Record<string, unknown>): CoverageRow {
  const out: Record<string, unknown> = { ...r }
  for (const k of NUMERIC) if (typeof out[k] === 'bigint') out[k] = Number(out[k])
  return out as unknown as CoverageRow
}

/** a coverage file's rows; the error names the file and the base */
async function readCoverage(abs: string, rel: string, fetchFn: typeof fetch): Promise<CoverageRow[]> {
  const res = await fetchFn(abs + rel)
  if (!res.ok) throw new Error(`${rel}: HTTP ${res.status} at ${abs}`)
  return (await parquetReadObjects({ file: await res.arrayBuffer() })).map(normalizeRow)
}

/**
 * the manifest and the coverage. without `want`, the whole coverage.parquet (the Embed, the scripts). with `want`, the
 * catalog's coverage/index.json is read too, and only the slim files of the groups `want` names from it (or the whole table
 * for 'all'); a catalog without the index (built before 2026-12-20, or of another format) gives the whole table.
 */
export async function loadCatalog(base: string, fetchFn: typeof fetch = fetch, want?: (manifest: Manifest, index: CoverageParts) => Want): Promise<Catalog> {
  const abs = absoluteBase(base)
  const [mres, ires] = await Promise.all([fetchFn(abs + 'indicators.json'), want ? fetchFn(abs + PARTS_INDEX).catch(() => null) : null])
  if (!mres.ok) throw new Error(`indicators.json: HTTP ${mres.status} at ${abs}`)
  const manifest = (await mres.json()) as Manifest
  const index = ires?.ok ? ((await ires.json().catch(() => null)) as CoverageParts | null) : null
  const whole = (parts: LoadedParts | null) => readCoverage(abs, 'coverage.parquet', fetchFn).then(coverage => ({ base: abs, manifest, coverage, parts }))
  if (!want || index?.format !== PARTS_FORMAT) return whole(null)
  const groups = want(manifest, index)
  if (groups === 'all') return whole({ index, loaded: new Map(), all: true })
  return loadGroups({ base: abs, manifest, coverage: [], parts: { index, loaded: new Map(), all: false } }, groups, 'slim', fetchFn)
}

/** the groups of `colls` not yet read at `level` (a full read counts for slim) */
export function missingGroups(catalog: Catalog, colls: readonly string[], level: 'slim' | 'full'): string[] {
  const p = catalog.parts
  if (!p || p.all) return []
  const known = new Set(p.index.groups.map(g => g.coll))
  return [...new Set(colls)].filter(c => known.has(c) && p.loaded.get(c) !== 'full' && (level === 'slim' ? !p.loaded.has(c) : true))
}

/**
 * the catalog with the rows of these groups (read at `level`) in place of what it held of them; the rows of other groups stay.
 * pure, so a read that lands after another merges into the catalog of the moment: slim rows never replace a group read in full,
 * and nothing replaces the whole table.
 */
export function withGroups(catalog: Catalog, rows: ReadonlyMap<string, CoverageRow[]>, level: 'slim' | 'full'): Catalog {
  const p = catalog.parts
  const take = new Map([...rows].filter(([c]) => !(level === 'slim' && p?.loaded.get(c) === 'full')))
  if (!p || p.all || !take.size) return catalog
  const loaded = new Map(p.loaded)
  for (const c of take.keys()) loaded.set(c, level)
  const coverage = [...catalog.coverage.filter(r => !take.has(groupOf(r))), ...[...take.values()].flat()]
  return { ...catalog, coverage, parts: { ...p, loaded } }
}

/** the rows of these groups at `level`, read from their files (only those not read yet; a group not in the index is skipped) */
export async function fetchGroups(catalog: Catalog, colls: readonly string[], level: 'slim' | 'full', fetchFn: typeof fetch = fetch): Promise<Map<string, CoverageRow[]>> {
  const groups = catalog.parts?.index.groups ?? []
  const need = missingGroups(catalog, colls, level)
  return new Map(await Promise.all(need.map(async c => [c, await readCoverage(catalog.base, groups.find(g => g.coll === c)![level], fetchFn)] as const)))
}

/** the catalog with these groups read at `level` */
export async function loadGroups(catalog: Catalog, colls: readonly string[], level: 'slim' | 'full', fetchFn: typeof fetch = fetch): Promise<Catalog> {
  return withGroups(catalog, await fetchGroups(catalog, colls, level, fetchFn), level)
}

/** the whole coverage.parquet in place of the parts a catalog read (`fetchAll` reads it, `withAll` merges it) */
export const fetchAll = (catalog: Catalog, fetchFn: typeof fetch = fetch): Promise<CoverageRow[]> => readCoverage(catalog.base, 'coverage.parquet', fetchFn)
export const withAll = (catalog: Catalog, coverage: CoverageRow[]): Catalog =>
  !catalog.parts || catalog.parts.all ? catalog : { ...catalog, coverage, parts: { ...catalog.parts, all: true } }

/**
 * the groups a place selection shows, from the index: `coll:<slug>` its group (a superseded slug is its collection's; a slug no
 * group has, the groups of the places whose values collections hold it), `set:<id>` its groups, a place id the group that lists
 * it (none for a place no one has computed: the index lists every place with a coverage row). `*` needs every group.
 */
export function groupsOf(sel: Pick<RuleSet, 'include'>, index: Pick<CoverageParts, 'groups'>, sets: readonly PlaceSet[] = []): Want {
  const out = new Set<string>()
  const have = new Set(index.groups.map(g => g.coll))
  for (const r of sel.include) {
    if (r === '*') return 'all'
    if (r === 'none') continue
    if (r.startsWith('set:')) {
      for (const g of sets.find(s => `set:${s.id}` === r)?.groups ?? []) out.add(canonicalColl(g))
    } else if (r.startsWith('coll:')) {
      const slug = canonicalColl(r.slice(5))
      if (have.has(slug)) out.add(slug)
      else for (const g of index.groups) if (g.places.some(p => p.colls.some(c => canonicalColl(c) === slug))) out.add(g.coll)
    } else {
      const id = canonicalPlaceId(r)
      for (const g of index.groups) if (g.places.some(p => canonicalPlaceId(p.id) === id)) out.add(g.coll)
    }
  }
  return [...out].filter(c => have.has(c))
}

/**
 * short titles for the gazetteer collections places are grouped by (a place's `place_coll`); the gazetteer's own layer
 * titles are long ("... (200 NM)") and fill in the rest. the sanctuaries are one collection, `noaa_sanctuaries` (ids
 * `ONMS:<CODE>`); a catalog built before 2026-12-19 holds them as `places` (ids `NMS:<CODE>`), which reads as the same
 * group through the alias (`groupTitle`, `groupRank`), never by a second entry here.
 */
export const GROUP_TITLES: Record<string, string> = {
  [SANCTUARIES_COLL]: 'National Marine Sanctuaries',
  noaa_nerrs: 'National Estuarine Research Reserves',
  noaa_marine_monuments: 'Marine National Monuments',
  mr_eez: 'Exclusive Economic Zones',
  fao_high_seas: 'High seas by FAO area',
  fao_major_areas: 'FAO major fishing areas',
  mr_high_seas: 'High seas',
  mpa_inventory: 'Marine protected areas (NOAA inventory)',
  protectedseas_mpa: 'Marine protected areas (ProtectedSeas)',
}
/** the groups in the order the Matrix lists them: sanctuaries first, then the other protected areas, then the Marine Regions ones */
export const GROUP_ORDER = [SANCTUARIES_COLL, 'noaa_nerrs', 'noaa_marine_monuments', 'mpa_inventory', 'protectedseas_mpa', 'mr_eez', 'fao_high_seas', 'mr_high_seas']
/** a group's short title; a superseded slug has the title of the collection that replaced it */
export const groupTitle = (coll: string): string | undefined => GROUP_TITLES[coll] ?? GROUP_TITLES[canonicalColl(coll)]
/** a group's place in GROUP_ORDER (a superseded slug has its collection's); one that is not listed sorts after them */
export const groupRank = (coll: string): number => {
  const at = GROUP_ORDER.indexOf(canonicalColl(coll))
  return at < 0 ? 1e9 : at
}

export const LAYERS_URL = store('gazetteer/index/layers.json')
export const GAZETTEER_URL = 'https://oceanmetrics.io/places/'

/** a gazetteer collection: its title and its number of places */
export interface Layer {
  title: string
  n: number | null
  /** the geometry type of the layer's places ("MultiPolygon", "Point"); null when layers.json does not say */
  geom: string | null
}
export type Layers = Record<string, Layer>

/** gazetteer layers.json -> { slug: { title, n } }; anything unreadable gives {} */
export function parseLayers(json: unknown): Layers {
  const out: Layers = {}
  const layers = (json as { layers?: { slug?: string; collection?: string; title?: string; n?: number; geom_type?: string }[] } | null)?.layers
  if (!Array.isArray(layers)) return out
  for (const l of layers) {
    const slug = l.collection ?? l.slug
    if (slug) out[slug] = { title: l.title ?? slug, n: typeof l.n === 'number' ? l.n : null, geom: typeof l.geom_type === 'string' ? l.geom_type : null }
  }
  return out
}

/** a group's short title, else the gazetteer's title, else the slug; a place set (`set:<id>`) has its own title */
export function collTitle(coll: string, layers: Layers = {}, sets: readonly PlaceSet[] = []): string {
  return sets.find(s => `set:${s.id}` === coll)?.title ?? groupTitle(coll) ?? layers[coll]?.title ?? coll
}

/** a collection in the gazetteer's places browser */
export const gazetteerHref = (coll: string) => `${GAZETTEER_URL}?layers=${encodeURIComponent(coll)}`
/** a place's record page on the places site, the front door of a place: https://oceanmetrics.io/places/p/<id> (colons kept) */
export const placesPageHref = (placeId: string) => `${GAZETTEER_URL}p/${encodeURIComponent(placeId).replace(/%3A/gi, ':')}`
/** a place in the gazetteer's places browser (the ids keep their colons, as the browser writes them) */
export const gazetteerPlaceHref = (coll: string, placeId: string) =>
  `${gazetteerHref(coll)}&place=${encodeURIComponent(placeId).replace(/%3A/gi, ':')}`

/** optional: the gazetteer's layers (titles and counts); a network failure is not an error */
export async function loadLayers(fetchFn: typeof fetch = fetch): Promise<Layers> {
  try {
    const r = await fetchFn(LAYERS_URL)
    return r.ok ? parseLayers(await r.json()) : {}
  } catch {
    return {}
  }
}
