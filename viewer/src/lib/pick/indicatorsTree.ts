// the indicator picker panel's rules, in plain functions (loaded with IndicatorPanel.svelte, on the first open): the tree
// category -> series -> indicators over the places of the selection, with how many of those places have a value, and a tick as
// the rules that are the selection (`ii`, `ix`; report/tree.ts does the toggling).
import type { Indicator, Term, VocabId } from '../data.ts'
import { pickRow } from '../matrix.ts'
import type { CoverageIndex, Place } from '../matrix.ts'
import type { Check, TreeNode } from '../report/tree.ts'
import { CAT_OTHER, toggleCategory, toggleIndicator, toggleSeries } from '../report/tree.ts'
import type { IndSel } from '../selection.ts'
import { orderIndicators } from '../../../../src/report/order.ts'
import type { AxisOrder, IndicatorSort } from '../../../../src/report/order.ts'

/** for each indicator, the ids of the given places that have a value for it (the row a Matrix cell would show) */
export function placesWithValue(idx: CoverageIndex, places: Pick<Place, 'id'>[], indicators: Indicator[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>()
  for (const ind of indicators) {
    const have = new Set<string>()
    for (const p of places) if (pickRow(idx, p.id, ind)?.last_value != null) have.add(p.id)
    out.set(ind.id, have)
  }
  return out
}

export interface IndicatorTreeOpts {
  indicators: Indicator[]
  vocab: VocabId
  terms: Term[]
  /** the indicators chosen (multi) or the one shown (single) */
  chosen: ReadonlySet<string>
  /** indicator id -> the places (of the selection) with a value */
  withValues: Map<string, Set<string>>
  /** how many places the selection holds, for "n of N places" */
  nPlaces: number
  /** also list the indicators no place of the selection has a value for */
  showEmpty?: boolean
  /** a search of title, short title, series and id; empty = everything listed */
  query?: string
  /** a hint of its own for a leaf (the Place view: "not computed yet"); the group nodes then carry none */
  hintOf?: (ind: Indicator) => string
  /** the order of the categories and of the series in them (the Select section's); absent = the vocabulary's order */
  order?: AxisOrder<IndicatorSort>
  /** indicator id -> how far its data go, for the indicators whose series have all ended at these places (matrix.ts `endedAt`): tagged "ended" */
  ended?: ReadonlyMap<string, string>
}

const ofPlaces = (n: number, of: number) => `${n} of ${of} places`
/** the key of the node that folds the series no place of the selection can have a value for */
export const UNAVAILABLE = 'unavailable'
/** its label: one place (the Place view) or several */
export const unavailableLabel = (nPlaces: number) => `Not available for ${nPlaces === 1 ? 'this place' : 'these places'}`
const check = (on: number, of: number): Check => (on === 0 ? 'unchecked' : on === of ? 'checked' : 'mixed')

/**
 * the tree of indicators the picker lists: categories in the order given (the vocabulary's by default; "Other" last), each series under its lead's
 * category with its lead as the series' own box and the other members under "more". an indicator is listed when some
 * place of the selection has a value for it, when `showEmpty` is on or when it is chosen already; a search keeps the
 * leaves it matches. a series no place of the selection has a value for (a chosen one, or one `showEmpty` lists) is not
 * offered beside the others: it folds into a last node, "Not available for these places" (`UNAVAILABLE`), closed (audit IND-12).
 */
export function buildIndicatorPickTree(o: IndicatorTreeOpts): TreeNode[] {
  const { indicators, vocab, terms, chosen, withValues, nPlaces } = o
  const needle = (o.query ?? '').trim().toLowerCase()
  const known = new Set(terms.map(t => t.id))
  const has = (i: Indicator) => withValues.get(i.id)?.size ?? 0
  const text = (i: Indicator) => `${i.short} ${i.title} ${i.series_title ?? i.series} ${i.id}`.toLowerCase()
  const listed = indicators.filter(i => (o.showEmpty || has(i) > 0 || chosen.has(i.id)) && (!needle || text(i).includes(needle)))
  const byId = new Map(indicators.map(i => [i.id, i]))
  const bySeries = new Map<string, Indicator[]>()
  for (const i of listed) bySeries.set(i.series, [...(bySeries.get(i.series) ?? []), i])
  const hint = (n: number) => (o.hintOf ? '' : ofPlaces(n, nPlaces))
  const union = (members: Indicator[]) => new Set(members.flatMap(m => [...(withValues.get(m.id) ?? [])])).size
  const leaf = (i: Indicator): TreeNode => ({
    kind: 'indicator', key: i.id, label: i.short, title: i.title, state: chosen.has(i.id) ? 'checked' : 'unchecked',
    hint: (o.hintOf ? o.hintOf(i) : ofPlaces(has(i), nPlaces)) + (o.ended?.has(i.id) ? ` · ended ${o.ended.get(i.id)}` : ''), children: [], more: [],
  })
  const seriesOf = new Map<string, { node: TreeNode; lead: Indicator }>()
  for (const [series, members] of bySeries) {
    const lead = members.find(m => m.lead) ?? members[0]
    const rest = members.filter(m => m !== lead)
    const anyChosen = members.some(m => chosen.has(m.id))
    seriesOf.set(series, {
      lead,
      node: {
        kind: 'series', key: series, label: lead.series_title ?? series, state: chosen.has(lead.id) ? 'checked' : anyChosen ? 'mixed' : 'unchecked',
        hint: hint(union(members)), children: [leaf(lead)], more: rest.map(leaf),
      },
    })
  }
  const out: TreeNode[] = []
  // the leads in the order given, by category: the sort key and the custom order of the Select section (always grouped here: this is a tree of categories)
  const leads = [...seriesOf.values()].map(x => x.lead)
  const groups = orderIndicators(leads, { ...(o.order ?? { sort: 'vocab', custom: [] }), group: true }, vocab, terms)
  const labelOf = new Map<string, string>([...terms.map(t => [t.id, t.label] as [string, string]), [CAT_OTHER, 'Other']])
  const members = (kids: TreeNode[]) => kids.flatMap(k => [...k.children, ...k.more]).map(n => byId.get(n.key)!)
  const node = (key: string, label: string, kids: TreeNode[]): TreeNode => ({
    kind: 'category', key, label, state: check(kids.filter(k => k.children[0].state === 'checked').length, kids.length),
    hint: hint(union(members(kids))), children: kids, more: [],
  })
  const none: TreeNode[] = []
  for (const g of groups) {
    const kids = g.items.map(lead => seriesOf.get(lead.series)!.node)
    // with places to count, a series none of them has a value for goes to the fold
    const have = nPlaces ? kids.filter(k => union(members([k])) > 0) : kids
    none.push(...kids.filter(k => !have.includes(k)))
    if (have.length) out.push(node(g.id, labelOf.get(g.id) ?? g.id, have))
  }
  if (none.length) out.push({ ...node(UNAVAILABLE, unavailableLabel(nPlaces), none), closed: true })
  return out
}

// ---- ticks ----

/**
 * a tick on a node as the selection's rules: a leaf is its id, a series its lead (`series:<id>`; the others are opened by hand),
 * a category `cat:<term>`, the fold of the unavailable ones each of its series. off takes them out and, when another rule still holds
 * them, excludes them (`ix`).
 */
export function toggleSelectedIndicators(
  sel: IndSel, indicators: Indicator[], vocab: VocabId, known: string[], node: Pick<TreeNode, 'kind' | 'key'> & { children?: TreeNode[] }, on: boolean,
): IndSel {
  // the fold of the series not available here: a tick on it is a tick on each of its series
  if (node.key === UNAVAILABLE && node.kind === 'category') return (node.children ?? []).reduce((s, k) => toggleSeries(s, indicators, k.key, on), sel)
  if (node.kind === 'category') return toggleCategory(sel, indicators, vocab, known, node.key, on)
  if (node.kind === 'series') return toggleSeries(sel, indicators, node.key, on)
  return toggleIndicator(sel, indicators, node.key, on)
}

// ---- the Map: which places have values ----

/**
 * indicator id -> the places that have a value for it, from the coverage rows (a row with a class counts too); `keep` narrows
 * the rows to the places of the selection
 */
export function placesWithValueAnywhere<R extends { indicator: string; place_id: string; last_value: number | null; last_class: string | null }>(
  coverage: readonly R[], keep: ((row: R) => boolean) | null = null,
): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>()
  for (const r of coverage) {
    if (r.last_value == null && r.last_class == null) continue
    if (keep && !keep(r)) continue
    const have = out.get(r.indicator) ?? new Set<string>()
    out.set(r.indicator, have.add(r.place_id))
  }
  return out
}
