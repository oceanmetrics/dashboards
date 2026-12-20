import { describe, expect, it } from 'vitest'
import type { CoverageRow } from '../../../../src/coverage/build.ts'
import type { Indicator, Term } from '../data.ts'
import { endedAt, indexCoverage } from '../matrix.ts'
import { multiIndicatorLabel } from './indicators.ts'
import { DEFAULT_SPEC } from '../../../../src/report/spec.ts'
import { expandIndicators } from '@oceanmetrics/catalog/report'
import { buildIndicatorPickTree, placesWithValue, placesWithValueAnywhere, toggleSelectedIndicators, UNAVAILABLE } from './indicatorsTree.ts'

// a small synthetic manifest: two categories, three series (sst has a lead and a second member), one indicator in no known category
const ind = (o: Partial<Indicator> & { id: string }): Indicator => ({
  title: o.id.toUpperCase(), short: o.id, kind: 'continuous', category: { onms: 'drivers' }, series: o.id, lead: true, ...o,
}) as Indicator
const SST = ind({ id: 'sst', short: 'SST', series: 'sst', series_title: 'Sea surface temperature' })
const SSTM = ind({ id: 'sst_max', short: 'SST max', series: 'sst', series_title: 'Sea surface temperature', lead: false, category: { onms: 'drivers' } })
const CHL = ind({ id: 'chl', short: 'Chlorophyll', category: { onms: 'water-quality' } })
const ODD = ind({ id: 'odd', short: 'Odd', category: { onms: 'unlisted' } })
const NONE = ind({ id: 'none', short: 'Nothing here', category: { onms: 'water-quality' } })
const inds = [SST, SSTM, CHL, ODD, NONE]
const terms: Term[] = [{ id: 'drivers', label: 'Drivers' }, { id: 'water-quality', label: 'Water quality' }]

const row = (place_id: string, indicator: string, last_value: number | null = 1, place_coll = 'places'): CoverageRow => ({
  place_id, place_name: place_id, coll: 'places', place_coll, indicator, time_grain: 'year', t0: '2000-01-01', t1: '2020-01-01', n_periods: 21,
  last_time: '2020-01-01', last_value, last_class: null, status_method: 'iea-sd', status: null, trend: null, recent_mean: null, recent_from: null,
  recent_to: null, lt_mean: null, lt_sd: null, why: null, sentence: 's', spark: '[]',
}) as CoverageRow
const idx = indexCoverage([row('A', 'sst'), row('B', 'sst'), row('A', 'sst_max'), row('A', 'chl'), row('B', 'odd'), row('A', 'none', null)])
const places = idx.places

describe('how many of the places have a value', () => {
  it('counts the places of the selection with a value for each indicator, not those with an empty row', () => {
    const w = placesWithValue(idx, places, inds)
    expect([...w].map(([id, s]) => [id, s.size])).toEqual([['sst', 2], ['sst_max', 1], ['chl', 1], ['odd', 1], ['none', 0]])
    expect([...placesWithValue(idx, [places[0]], inds).get('sst')!]).toEqual(['A'])
  })
})

describe('the indicator tree', () => {
  const withValues = placesWithValue(idx, places, inds)
  const base = { indicators: inds, vocab: 'onms' as const, terms, chosen: new Set(['sst', 'chl']), withValues, nPlaces: 2 }
  it('categories in vocabulary order, "Other" last; a series is its lead plus the others under "more"; "n of N places" on each', () => {
    const t = buildIndicatorPickTree(base)
    expect(t.map(c => [c.key, c.state, c.hint, c.children.map(s => s.key)])).toEqual([
      ['drivers', 'checked', '2 of 2 places', ['sst']], ['water-quality', 'checked', '1 of 2 places', ['chl']], ['other', 'unchecked', '1 of 2 places', ['odd']],
    ])
    const sst = t[0].children[0]
    expect([sst.label, sst.state, sst.hint, sst.children.map(l => [l.key, l.state, l.hint]), sst.more.map(l => [l.key, l.state, l.hint])])
      .toEqual(['Sea surface temperature', 'checked', '2 of 2 places', [['sst', 'checked', '2 of 2 places']], [['sst_max', 'unchecked', '1 of 2 places']]])
  })
  it('the order of the Select section orders the categories (A to Z, Other last) and the series in them', () => {
    const t = buildIndicatorPickTree({ ...base, order: { sort: 'az', group: true, custom: [] } })
    expect(t.map(c => c.key)).toEqual(['drivers', 'water-quality', 'other'])
    const onlyWq = buildIndicatorPickTree({ ...base, indicators: [...inds, ind({ id: 'a_first', short: 'A first', category: { onms: 'drivers' } })], withValues: new Map([...withValues, ['a_first', new Set(['A'])]]), order: { sort: 'az', group: true, custom: [] } })
    expect(onlyWq[0].children.map(k => k.key)).toEqual(['a_first', 'sst'])
    // a custom order lists a category first; the vocabulary order is the default of the function
    expect(buildIndicatorPickTree({ ...base, order: { sort: 'custom', group: true, custom: ['g:water-quality'] } }).map(c => c.key)).toEqual(['water-quality', 'drivers', 'other'])
    expect(buildIndicatorPickTree(base).map(c => c.key)).toEqual(['drivers', 'water-quality', 'other'])
  })
  it('an indicator no place has a value for is left out unless it is chosen or "show indicators without values" is on', () => {
    const keys = (o: object) => buildIndicatorPickTree({ ...base, ...o }).flatMap(c => c.children.flatMap(s => [...s.children, ...s.more].map(l => l.key)))
    expect(keys({})).toEqual(['sst', 'sst_max', 'chl', 'odd'])
    // listed, a series no place has a value for comes last, in the fold
    expect(keys({ showEmpty: true })).toEqual(['sst', 'sst_max', 'chl', 'odd', 'none'])
    expect(keys({ chosen: new Set(['none']) })).toContain('none')
  })
  it('IND-12: a series none of the places can have a value for folds under "Not available for these places", closed', () => {
    const t = buildIndicatorPickTree({ ...base, chosen: new Set(['sst', 'none']) })
    expect(t.map(c => [c.key, c.label, c.hint, c.state, c.closed ?? false, c.children.map(k => k.key)])).toEqual([
      ['drivers', 'Drivers', '2 of 2 places', 'checked', false, ['sst']], ['water-quality', 'Water quality', '1 of 2 places', 'unchecked', false, ['chl']],
      ['other', 'Other', '1 of 2 places', 'unchecked', false, ['odd']], [UNAVAILABLE, 'Not available for these places', '0 of 2 places', 'checked', true, ['none']],
    ])
    // one place (the Place view) says "this place"; with no place to count nothing folds
    expect(buildIndicatorPickTree({ ...base, chosen: new Set(['none']), withValues: placesWithValue(idx, [places[0]], inds), nPlaces: 1 }).at(-1)!.label).toBe('Not available for this place')
    expect(buildIndicatorPickTree({ ...base, chosen: new Set(['none']), withValues: new Map(), nPlaces: 0 }).some(c => c.key === UNAVAILABLE)).toBe(false)
  })
  it('IND-12: a category left with only unavailable series is not listed; its series are in the fold', () => {
    const t = buildIndicatorPickTree({ ...base, showEmpty: true, withValues: new Map([...withValues, ['chl', new Set<string>()]]) })
    expect(t.map(c => c.key)).toEqual(['drivers', 'other', UNAVAILABLE])
    expect(t.at(-1)!.children.map(k => k.key)).toEqual(['chl', 'none'])
  })
  it('a series is mixed when only a non-lead is chosen', () => {
    const t = buildIndicatorPickTree({ ...base, chosen: new Set(['sst_max']) })
    expect(t[0].children[0].state).toBe('mixed')
    expect(t[0].state).toBe('unchecked')
  })
  it('a search keeps the leaves it matches, by short title, series title or id', () => {
    const keys = (q: string) => buildIndicatorPickTree({ ...base, query: q }).flatMap(c => c.children.flatMap(s => [...s.children, ...s.more].map(l => l.key)))
    expect(keys('chloro')).toEqual(['chl'])
    expect(keys('surface')).toEqual(['sst', 'sst_max'])
    expect(keys('sst_max')).toEqual(['sst_max'])
    expect(keys('zzz')).toEqual([])
  })
  it('a hint of its own for a leaf (the Place view) leaves the groups with none', () => {
    const t = buildIndicatorPickTree({ ...base, hintOf: i => `h-${i.id}` })
    expect(t[0].hint).toBe('')
    expect(t[0].children[0].hint).toBe('')
    expect(t[0].children[0].children[0].hint).toBe('h-sst')
  })
})

describe('a tick is a change of the selection\'s rules', () => {
  const known = terms.map(t => t.id)
  const star = DEFAULT_SPEC.indicators
  const ids = (sel: typeof star) => expandIndicators(sel, inds).map(i => i.id)
  const tree = buildIndicatorPickTree({ indicators: inds, vocab: 'onms', terms, chosen: new Set(['sst', 'chl', 'odd', 'none']), withValues: placesWithValue(idx, places, inds), nPlaces: 2 })
  it('a leaf off is excluded when the leads rule still holds it (ix); on again it comes back', () => {
    const off = toggleSelectedIndicators(star, inds, 'onms', known, { kind: 'indicator', key: 'chl' }, false)
    expect(off).toEqual({ include: ['*'], exclude: ['chl'] })
    expect(ids(off)).toEqual(['sst', 'odd', 'none'])
    expect(toggleSelectedIndicators(off, inds, 'onms', known, { kind: 'indicator', key: 'chl' }, true)).toEqual(star)
  })
  it('a non-lead on joins include by id; a series off takes its lead out', () => {
    expect(toggleSelectedIndicators(star, inds, 'onms', known, { kind: 'indicator', key: 'sst_max' }, true)).toEqual({ include: ['*', 'sst_max'], exclude: [] })
    expect(toggleSelectedIndicators(star, inds, 'onms', known, { kind: 'series', key: 'sst' }, false)).toEqual({ include: ['*'], exclude: ['sst'] })
  })
  it('a category off excludes its series; on again brings them back', () => {
    const off = toggleSelectedIndicators(star, inds, 'onms', known, { kind: 'category', key: 'water-quality' }, false)
    expect(ids(off)).toEqual(['sst', 'odd'])
    expect(ids(toggleSelectedIndicators(off, inds, 'onms', known, { kind: 'category', key: 'water-quality' }, true))).toEqual(['sst', 'chl', 'odd', 'none'])
  })
  it('a tick on the fold of the unavailable series ticks each of its series', () => {
    const fold = buildIndicatorPickTree({ indicators: inds, vocab: 'onms', terms, chosen: new Set(['sst', 'chl', 'odd', 'none']), withValues: placesWithValue(idx, places, inds), nPlaces: 2 }).at(-1)!
    expect(fold.key).toBe(UNAVAILABLE)
    const off = toggleSelectedIndicators(star, inds, 'onms', known, fold, false)
    expect(off).toEqual({ include: ['*'], exclude: ['none'] })
    expect(ids(toggleSelectedIndicators(off, inds, 'onms', known, fold, true))).toEqual(['sst', 'chl', 'odd', 'none'])
  })
  it('with every indicator (all) a leaf off is excluded; the tree nodes carry the keys the ticks read', () => {
    const all = { include: ['all'], exclude: [] as string[] }
    expect(ids(toggleSelectedIndicators(all, inds, 'onms', known, { kind: 'indicator', key: 'sst_max' }, false))).toEqual(['sst', 'chl', 'odd', 'none'])
    expect(tree[0].children[0].key).toBe('sst')
  })
})

describe('the button', () => {
  it('multi label: count, vocabulary, and "main metrics only" when on, in plain words (IND-16)', () => {
    expect(multiIndicatorLabel(11, 'onms', true)).toBe('11 metrics · Sanctuary report sections · main metrics only')
    expect(multiIndicatorLabel(1, 'eov', false)).toBe('1 metric · Essential ocean variables')
  })
})

describe('the Map lists indicators by the places that have a value anywhere', () => {
  it('counts a place once however many rows it has, and leaves out an indicator with only empty rows', () => {
    const w = placesWithValueAnywhere([row('A', 'sst'), row('A', 'sst'), row('B', 'sst', 1, 'mr_eez'), row('A', 'none', null)])
    expect([...w].map(([id, s]) => [id, [...s]])).toEqual([['sst', ['A', 'B']]])
  })
  it('narrowed to the places of the selection', () => {
    const w = placesWithValueAnywhere([row('A', 'sst'), row('B', 'sst'), row('B', 'chl')], r => r.place_id === 'B')
    expect([...w].map(([id, s]) => [id, [...s]])).toEqual([['sst', ['B']], ['chl', ['B']]])
  })
})

describe('an ended metric in the picker', () => {
  const ended = (place_id: string, indicator: string, through: string, e: boolean): CoverageRow => ({ ...row(place_id, indicator), through, through_grain: 'month', ended: e })
  const ix = indexCoverage([ended('A', 'sst', '2023-12-01', true), ended('B', 'sst', '2023-11-01', true), ended('A', 'chl', '2023-01-01', true), ended('B', 'chl', '2026-11-01', false)])
  it('is one whose series have all ended at the places chosen that have a value, with how far the latest goes', () => {
    expect([...endedAt(ix, ix.places, [SST, CHL])]).toEqual([['sst', 'data through 2023-12, ended']])
    expect([...endedAt(ix, ix.places.filter(p => p.id === 'A'), [SST, CHL])]).toEqual([['sst', 'data through 2023-12, ended'], ['chl', 'data through 2023-01, ended']])
  })
  it('is tagged after its count', () => {
    const t = buildIndicatorPickTree({ indicators: [SST, CHL], vocab: 'onms', terms, chosen: new Set(), withValues: placesWithValue(ix, ix.places, [SST, CHL]), nPlaces: 2, ended: endedAt(ix, ix.places, [SST, CHL]) })
    expect(t.flatMap(c => c.children.map(s => s.children[0].hint))).toEqual(['2 of 2 places · data through 2023-12, ended', '2 of 2 places'])
  })
})
