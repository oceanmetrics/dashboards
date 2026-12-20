// the coverage table in parts, for a first load that reads only what the first view shows (README "Coverage in parts").
// beside coverage.parquet (every row and column, unchanged for every other reader) the builder writes
//   coverage/index.json                    every group (a place's home collection), its places and its two files; every
//                                          metric's last period and how many of its series have ended
//   coverage/coll=<group>/slim.parquet     the group's rows, only the columns the Matrix reads (SLIM_COLUMNS)
//   coverage/coll=<group>/full.parquet     the group's rows, every column (the drawer's sentence, the Place view, the Report)
// the viewer reads index.json and the slim files of the groups its selection shows, and the rest when a view asks for it.
// plain functions, no Node: the viewer imports the types and the paths.
import type { Grain } from '@oceanmetrics/status'
import { ENDED_AFTER, seriesThrough } from './build.ts'
import type { CoverageRow } from './build.ts'

/** the index of the parts, relative to the catalog base */
export const PARTS_INDEX = 'coverage/index.json'
/** the format of index.json: a reader that finds another number reads coverage.parquet */
export const PARTS_FORMAT = 1

/** the columns of a group's slim file: what the Matrix and its summary read. the rest (t0, t1, the recent and long-term means, the sentence) is in the full file */
export const SLIM_COLUMNS = [
  'place_id', 'place_name', 'coll', 'place_coll', 'display_id', 'lat', 'lon', 'indicator', 'time_grain', 'n_periods', 'last_time',
  'last_value', 'last_class', 'status_method', 'status', 'trend', 'why', 'spark', 'through', 'through_grain', 'ended',
] as const satisfies readonly (keyof CoverageRow)[]

/** a computed place as the index lists it: what the viewer's place list needs before any row of its group is read */
export interface PartPlace {
  id: string
  name: string
  /** the values collections that hold rows of it, sorted */
  colls: string[]
  display_id: string | null
  lat: number | null
  lon: number | null
}

export interface PartGroup {
  /** the group: the home gazetteer collection of its places (`place_coll ?? coll`) */
  coll: string
  /** the files, relative to the catalog base */
  slim: string
  full: string
  rows: number
  places: PartPlace[]
}

export interface PartMetric {
  id: string
  /** the latest last period of the metric at any place, and its grain */
  through: string | null
  through_grain: Grain | null
  /** the places with a dated value, and how many of their series have ended */
  places: number
  ended: number
}

export interface CoverageParts {
  format: number
  manifest_version: string
  created: string
  /** the build date the ended rule was read against */
  as_of: string
  ended_after: Partial<Record<Grain, number>>
  columns: string[]
  groups: PartGroup[]
  metrics: PartMetric[]
}

/** the group of a row: its place's home collection, else its values collection */
export const groupOf = (r: Pick<CoverageRow, 'place_coll' | 'coll'>): string => r.place_coll || r.coll

/** the path of a group's file (a group is a gazetteer slug: lowercase letters, digits and underscores, or it is refused) */
export function partPath(coll: string, kind: 'slim' | 'full'): string {
  if (!/^[a-z0-9_]+$/.test(coll)) throw new Error(`coverage parts: the group ${JSON.stringify(coll)} is not a collection slug`)
  return `coverage/coll=${coll}/${kind}.parquet`
}

/** the rows of each group, in the order of `rows`; the groups sorted by slug */
export function rowsByGroup(rows: readonly CoverageRow[]): Map<string, CoverageRow[]> {
  const by = new Map<string, CoverageRow[]>()
  for (const r of rows) {
    const g = groupOf(r)
    const list = by.get(g)
    if (list) list.push(r)
    else by.set(g, [r])
  }
  return new Map([...by].sort(([a], [b]) => a.localeCompare(b)))
}

/** the places of a group's rows, in the order they first appear (the viewer's place list is built the same way from the rows) */
export function partPlaces(rows: readonly CoverageRow[]): PartPlace[] {
  const out = new Map<string, PartPlace>()
  for (const r of rows) {
    const p = out.get(r.place_id)
    if (!p) out.set(r.place_id, { id: r.place_id, name: r.place_name || r.place_id, colls: [r.coll], display_id: r.display_id ?? null, lat: r.lat ?? null, lon: r.lon ?? null })
    else if (!p.colls.includes(r.coll)) p.colls.push(r.coll)
  }
  for (const p of out.values()) p.colls.sort()
  return [...out.values()]
}

/** every metric's last period at any place, and how many of its series (places with a dated value) have ended; sorted by id */
export function partMetrics(rows: readonly CoverageRow[]): PartMetric[] {
  const series = new Map<string, Map<string, CoverageRow[]>>()
  for (const r of rows) {
    const byPlace = series.get(r.indicator) ?? series.set(r.indicator, new Map()).get(r.indicator)!
    const list = byPlace.get(r.place_id)
    if (list) list.push(r)
    else byPlace.set(r.place_id, [r])
  }
  const out: PartMetric[] = []
  for (const [id, byPlace] of [...series].sort(([a], [b]) => a.localeCompare(b))) {
    const m: PartMetric = { id, through: null, through_grain: null, places: 0, ended: 0 }
    for (const rs of byPlace.values()) {
      const t = seriesThrough(rs)
      if (!t) continue
      m.places++
      if (rs.some(r => r.ended)) m.ended++
      if (!m.through || t.through > m.through) { m.through = t.through; m.through_grain = t.grain }
    }
    out.push(m)
  }
  return out
}

/** index.json for coverage rows that `markSeries` has marked */
export function partsIndex(rows: readonly CoverageRow[], meta: { manifest_version: string; created: string; as_of: string }): CoverageParts {
  const groups = [...rowsByGroup(rows)].map(([coll, rs]) => ({ coll, slim: partPath(coll, 'slim'), full: partPath(coll, 'full'), rows: rs.length, places: partPlaces(rs) }))
  const endedAfter = Object.fromEntries(Object.entries(ENDED_AFTER).filter(([, n]) => Number.isFinite(n))) as Partial<Record<Grain, number>>
  return { format: PARTS_FORMAT, ...meta, ended_after: endedAfter, columns: [...SLIM_COLUMNS], groups, metrics: partMetrics(rows) }
}
