// the names a view state carries (place ids and collection slugs), read through an alias. plain functions, tested without a browser.
// the gazetteer renamed the sanctuaries' collection (2026-12-19: `places` / `NMS:<CODE>` became `noaa_sanctuaries` /
// `ONMS:<CODE>`), and the alias is @oceanmetrics/catalog's (`canonicalPlaceId`, `canonicalColl`): never copied here.
// - the hash is always read and written in the canonical form (`CANONICAL`, hash.ts): an old link opens the same place.
// - the views compare ids and slugs with the catalog's own (a coverage row's `place_id`, a group's slug). a catalog that
//   still holds a place or a collection only under a superseded name (one built before the cut) is read with
//   `catalogNames()`: the state is put in that catalog's names once, where the hash is read, so nothing downstream
//   compares across the alias. for a catalog of today it is null and the state stays as it is.
import { canonicalColl, canonicalPlaceId } from '@oceanmetrics/catalog/report'
import type { ReportSpec } from '../../../src/report/spec.ts'

export interface Names {
  place: (id: string) => string
  coll: (slug: string) => string
}

/** the names as the gazetteer writes them now */
export const CANONICAL: Names = { place: canonicalPlaceId, coll: canonicalColl }

/** a place rule under other names: `coll:<slug>` or a place id; `*`, `none` and `set:<id>` name nothing that is renamed */
export const renameRule = (rule: string, n: Names): string =>
  rule.startsWith('coll:') ? `coll:${n.coll(rule.slice(5))}` : rule === '*' || rule === 'none' || rule.startsWith('set:') ? rule : n.place(rule)

/** an entry of a custom place order (src/report/order.ts): `g:<collection>` or a place id */
const renameEntry = (e: string, n: Names): string => (e.startsWith('g:') ? `g:${n.coll(e.slice(2))}` : n.place(e))

const renamed = (xs: string[], f: (x: string) => string): string[] => {
  const out = xs.map(f)
  return out.every((x, i) => x === xs[i]) ? xs : out
}

/** what of a view state names a place or a collection */
export interface Named {
  place?: string | null
  coll?: string | null
  cell?: { place: string; indicator: string } | null
  spec?: ReportSpec
}

/**
 * a state with every place id and collection slug it carries through `n`: the place, the Place view's group, the open
 * cell, the selection's place rules (`pi`, `px`) and the custom place order (`po`). the same object when nothing changes.
 */
export function renameState<T extends Named>(s: T, n: Names | null): T {
  if (!n) return s
  const place = s.place ? n.place(s.place) : s.place
  const coll = s.coll ? n.coll(s.coll) : s.coll
  const cell = s.cell && n.place(s.cell.place) !== s.cell.place ? { ...s.cell, place: n.place(s.cell.place) } : s.cell
  let spec = s.spec
  if (spec) {
    const include = renamed(spec.places.include, r => renameRule(r, n))
    const exclude = renamed(spec.places.exclude, r => renameRule(r, n))
    const was = spec.order?.places.custom ?? []
    const custom = renamed(was, e => renameEntry(e, n))
    if (include !== spec.places.include || exclude !== spec.places.exclude || custom !== was) {
      spec = { ...spec, places: { ...spec.places, include, exclude }, ...(custom !== was ? { order: { ...spec.order, places: { ...spec.order.places, custom } } } : {}) }
    }
  }
  return place === s.place && coll === s.coll && cell === s.cell && spec === s.spec ? s : { ...s, place, coll, cell, spec }
}

/**
 * the names of a catalog that holds a place or a collection only under a superseded name: its own id for the canonical
 * one (`ONMS:CINMS` is its `NMS:CINMS`), its own slug likewise. a name the catalog holds in its canonical form, or not
 * at all, is left as it is. null when the catalog needs none (every catalog built since the cut).
 */
export function catalogNames(placeIds: Iterable<string>, colls: Iterable<string>): Names | null {
  const only = (xs: Iterable<string>, canon: (x: string) => string) => {
    const all = new Set(xs), own = new Map<string, string>()
    for (const x of all) { const c = canon(x); if (c !== x && !all.has(c)) own.set(c, x) }
    return own
  }
  const p = only(placeIds, canonicalPlaceId), c = only(colls, canonicalColl)
  if (!p.size && !c.size) return null
  return { place: id => p.get(canonicalPlaceId(id)) ?? id, coll: slug => c.get(canonicalColl(slug)) ?? slug }
}
