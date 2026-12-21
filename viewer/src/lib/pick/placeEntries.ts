// the place picker's wiring, in plain functions (loaded with PlacePanel.svelte, on the first open). the picker is
// `<om-place-picker>` (`@oceanmetrics/places-ui`); its selection is entries, place ids and `coll:<slug>` for a whole
// collection (`choose-all="collection"`). the selection here is rules (`pi`, `px`: `coll:<slug>`, `set:<id>`, place ids,
// `*`). this file turns the rules into the element's entries, a change of the element into new rules (report/tree.ts does
// the toggling, so a whole collection stays one rule and a place dropped from it is excluded), and gives the place sets,
// which the element does not know, their ticks above it.
import { canonicalColl, canonicalPlaceId, expandPlaces } from '@oceanmetrics/catalog/report'
import type { PlaceSet } from '../data.ts'
import type { Place } from '../matrix.ts'
import type { Check, PlaceSel } from '../report/tree.ts'
import { toggleCollection, togglePlace, toggleSet } from '../report/tree.ts'
import type { SetInfo } from './places.ts'

const WHOLE = 'coll:'
const isRule = (r: string) => r === '*' || r === 'none' || r.startsWith('coll:') || r.startsWith('set:')
const groupsOfSet = (ref: string, sets: readonly PlaceSet[]) => sets.find(s => `set:${s.id}` === ref)?.groups ?? []

/**
 * the rules as the element's entries: a group the rules name whole (`coll:`, a set's groups, `*`) and none of whose places is
 * excluded is `coll:<slug>`; every other chosen place is its id; a place named by id that the universe does not hold yet (a
 * gazetteer place before its index is read) is its id too. slugs and ids are written canonical, as the element writes them.
 */
export function pickerValue(sel: PlaceSel, universe: readonly Place[], sets: readonly PlaceSet[] = []): string[] {
  const all = universe as Place[]
  const on = new Set(expandPlaces(sel, all, sets).map(p => p.id))
  const out = new Set(sel.exclude.flatMap(r => (r.startsWith(WHOLE) ? [r.slice(WHOLE.length)] : r.startsWith('set:') ? groupsOfSet(r, sets) : [])).map(canonicalColl))
  const named: string[] = []
  for (const r of sel.include) {
    const colls = r === '*' ? all.map(p => p.coll) : r.startsWith(WHOLE) ? [r.slice(WHOLE.length)] : r.startsWith('set:') ? groupsOfSet(r, sets) : []
    for (const c of colls.map(canonicalColl)) if (!named.includes(c)) named.push(c)
  }
  const whole = new Set(named.filter(c => !out.has(c) && all.every(p => canonicalColl(p.coll) !== c || on.has(p.id))))
  const ids = all.filter(p => on.has(p.id) && !whole.has(canonicalColl(p.coll))).map(p => canonicalPlaceId(p.id))
  const known = new Set(all.map(p => canonicalPlaceId(p.id)))
  const dropped = new Set(sel.exclude.map(canonicalPlaceId))
  const loose = sel.include.filter(r => !isRule(r)).map(canonicalPlaceId).filter(id => !known.has(id) && !dropped.has(id))
  return [...new Set([...[...whole].map(c => `${WHOLE}${c}`), ...ids, ...loose])]
}

/** what this file reads of the element's `om-place-picker-change` */
export interface PickerChange {
  added: readonly string[]
  removed: readonly string[]
  /** the selection by collection after the change: a whole collection `all`, else the ids of it chosen one by one */
  byCollection: Readonly<Record<string, { all: boolean; ids: readonly string[] }>>
}

/**
 * a change of the element as new rules. a whole collection chosen joins as `coll:<slug>`; dropped, it leaves. a whole
 * collection set place by place again (a place of it unticked) stays one rule and the places left out are excluded (`px`), when
 * the universe holds all its places; else it leaves and its places join by id. a place joins or leaves by id. the element's
 * canonical slugs and ids are written as the universe has them (a catalog from before the sanctuaries' cut keeps `places`).
 */
export function applyPickerChange(sel: PlaceSel, ch: PickerChange, universe: readonly Place[], sets: readonly PlaceSet[] = []): PlaceSel {
  const all = universe as Place[]
  const ownColl = (c: string) => all.find(p => canonicalColl(p.coll) === c)?.coll ?? c
  const ownId = (id: string) => all.find(p => canonicalPlaceId(p.id) === canonicalPlaceId(id))?.id ?? id
  const wholeOf = (e: string) => (e.startsWith(WHOLE) ? canonicalColl(e.slice(WHOLE.length)) : null)
  const kept = new Set<string>()
  let next = sel
  for (const e of ch.removed) {
    const c = wholeOf(e)
    if (!c) { next = togglePlace(next, all, ownId(e), false, sets); continue }
    const keep = new Set((ch.byCollection[c]?.ids ?? []).map(canonicalPlaceId))
    const members = all.filter(p => canonicalColl(p.coll) === c)
    const memberIds = new Set(members.map(p => canonicalPlaceId(p.id)))
    if (keep.size && members.length > keep.size && [...keep].every(id => memberIds.has(id))) {
      for (const p of members) if (!keep.has(canonicalPlaceId(p.id))) next = togglePlace(next, all, p.id, false, sets)
      for (const id of keep) kept.add(id)
    } else next = toggleCollection(next, all, ownColl(c), false, sets)
  }
  for (const e of ch.added) {
    const c = wholeOf(e)
    if (c) next = toggleCollection(next, all, ownColl(c), true, sets)
    else if (!kept.has(canonicalPlaceId(e))) next = togglePlace(next, all, ownId(e), true, sets)
  }
  return next
}

/** a place set's tick: checked when all its places are chosen, mixed when some are */
export function setCheck(s: Pick<SetInfo, 'groups'>, chosen: ReadonlySet<string>): Check {
  const ids = s.groups.flatMap(g => g.places.map(p => p.id))
  const on = ids.filter(id => chosen.has(id)).length
  return on === 0 ? 'unchecked' : on === ids.length ? 'checked' : 'mixed'
}

/** a tick on a place set as the selection's rules (`set:<id>`); an unknown set changes nothing */
export function toggleSetRule(sel: PlaceSel, universe: readonly Place[], ref: string, on: boolean, sets: readonly PlaceSet[] = []): PlaceSel {
  const set = sets.find(s => `set:${s.id}` === ref)
  return set ? toggleSet(sel, universe as Place[], set, on, sets) : sel
}
