// the names a view state carries, through the alias (names.ts): canonical in the hash, the catalog's own in the views
import { describe, expect, it } from 'vitest'
import { CANONICAL, catalogNames, renameRule, renameState } from './names.ts'
import { DEFAULT_STATE, parseHash, serializeHash } from './hash.ts'
import { DEFAULT_SPEC } from '../../../src/report/spec.ts'
import type { ReportSpec } from '../../../src/report/spec.ts'

const spec = (include: string[], exclude: string[] = [], custom: string[] = []): ReportSpec => ({
  ...DEFAULT_SPEC, places: { include, exclude, context: false },
  order: { ...DEFAULT_SPEC.order, places: custom.length ? { sort: 'custom', group: true, custom } : DEFAULT_SPEC.order.places },
})

describe('a place rule under other names', () => {
  it('coll:<slug> and a place id are renamed; *, none and set:<id> name nothing', () => {
    expect(['coll:places', 'NMS:CINMS', '*', 'none', 'set:political', 'coll:mr_eez', 'MRGID:1'].map(r => renameRule(r, CANONICAL)))
      .toEqual(['coll:noaa_sanctuaries', 'ONMS:CINMS', '*', 'none', 'set:political', 'coll:mr_eez', 'MRGID:1'])
  })
})

describe('renameState', () => {
  it('renames the place, the group, the open cell, the place rules and the custom place order', () => {
    const s = { ...DEFAULT_STATE, place: 'NMS:FKNMS', coll: 'places', cell: { place: 'NMS:CINMS', indicator: 'a:b' }, spec: spec(['coll:places', 'NMS:A'], ['NMS:B'], ['g:places', 'NMS:B', 'MRGID:1']) }
    const out = renameState(s, CANONICAL)
    expect([out.place, out.coll, out.cell]).toEqual(['ONMS:FKNMS', 'noaa_sanctuaries', { place: 'ONMS:CINMS', indicator: 'a:b' }])
    expect(out.spec.places).toEqual({ include: ['coll:noaa_sanctuaries', 'ONMS:A'], exclude: ['ONMS:B'], context: false })
    expect(out.spec.order.places).toEqual({ sort: 'custom', group: true, custom: ['g:noaa_sanctuaries', 'ONMS:B', 'MRGID:1'] })
    // nothing else moves, and the input is not modified
    expect(out.spec.indicators).toBe(s.spec.indicators)
    expect(out.spec.order.indicators).toBe(s.spec.order.indicators)
    expect([s.place, s.spec.places.include]).toEqual(['NMS:FKNMS', ['coll:places', 'NMS:A']])
  })
  it('is the same object when nothing is renamed, or when there are no names to apply', () => {
    const s = { ...DEFAULT_STATE, place: 'ONMS:FKNMS', coll: 'noaa_sanctuaries', spec: spec(['coll:mr_eez'], ['MRGID:2']) }
    expect(renameState(s, CANONICAL)).toBe(s)
    expect(renameState(DEFAULT_STATE, CANONICAL)).toBe(DEFAULT_STATE)
    const old = { ...DEFAULT_STATE, place: 'NMS:FKNMS' }
    expect(renameState(old, null)).toBe(old)
  })
  it('an indicator id is never renamed, even one that looks like a place id', () => {
    const s = { ...DEFAULT_STATE, ind: 'NMS:x', cell: { place: 'MRGID:1', indicator: 'NMS:y' }, spec: { ...DEFAULT_SPEC, indicators: { include: ['NMS:z'], exclude: [] } } }
    expect(renameState(s, CANONICAL)).toBe(s)
  })
  it('reads a state with only some of the named keys (the embed\'s card)', () => {
    expect(renameState({ place: 'NMS:CINMS', indicator: 'a:b', coll: null }, CANONICAL)).toEqual({ place: 'ONMS:CINMS', indicator: 'a:b', coll: null })
  })
})

describe('catalogNames: a catalog that holds a place or a collection only under a superseded name', () => {
  it('a catalog of today needs none', () => {
    expect(catalogNames(['ONMS:CINMS', 'ONMS:FKNMS', 'MRGID:1'], ['noaa_sanctuaries', 'mr_eez'])).toBeNull()
    expect(catalogNames([], [])).toBeNull()
  })
  it('a catalog from before the cut: the canonical id is its own old one, its slug likewise; other names stay', () => {
    const n = catalogNames(['NMS:CINMS', 'NMS:FKNMS', 'MRGID:1'], ['places', 'mr_eez'])!
    expect(['ONMS:CINMS', 'NMS:CINMS', 'MRGID:1', 'ONMS:NOPE'].map(n.place)).toEqual(['NMS:CINMS', 'NMS:CINMS', 'MRGID:1', 'ONMS:NOPE'])
    expect(['noaa_sanctuaries', 'places', 'mr_eez', 'noaa_nerrs'].map(n.coll)).toEqual(['places', 'places', 'mr_eez', 'noaa_nerrs'])
  })
  it('a name the catalog holds in its canonical form stays canonical, whatever else it holds', () => {
    // the catalog before the cut also held a group noaa_sanctuaries (the retired unit rows): the slug is not rewritten
    const n = catalogNames(['NMS:CINMS', 'ONMS:florida-keys-national-marine-sanctuary'], ['places', 'noaa_sanctuaries'])!
    expect(n.coll('noaa_sanctuaries')).toBe('noaa_sanctuaries')
    expect(n.place('ONMS:CINMS')).toBe('NMS:CINMS')
    // a place under both ids (its old statistic not yet recomputed beside its new values): each id is its own
    const both = catalogNames(['NMS:FKNMS', 'ONMS:FKNMS', 'NMS:CINMS'], ['places', 'noaa_sanctuaries'])!
    expect(['ONMS:FKNMS', 'NMS:FKNMS', 'ONMS:CINMS'].map(both.place)).toEqual(['ONMS:FKNMS', 'NMS:FKNMS', 'NMS:CINMS'])
  })
})

describe('a link, a catalog from before the cut and the next write', () => {
  const old = catalogNames(['NMS:CINMS', 'NMS:FKNMS', 'MRGID:1'], ['places', 'mr_eez'])
  it('regression: #view=place&place=NMS:FKNMS finds the place in an old catalog and in a new one, and writes the same link', () => {
    const read = parseHash('#view=place&place=NMS:FKNMS&coll=places')
    expect(read.place).toBe('ONMS:FKNMS')                                  // a catalog of today: its own id
    const inOld = renameState(read, old)
    expect([inOld.place, inOld.coll]).toEqual(['NMS:FKNMS', 'places'])     // a catalog from before: its own id
    expect(serializeHash(inOld)).toBe(serializeHash(read))
    expect(serializeHash(inOld)).toBe('view=place&place=ONMS:FKNMS&coll=noaa_sanctuaries')
  })
  it('a new link opens on an old catalog: the default selection and a named place are that catalog\'s', () => {
    const s = renameState(parseHash('#pi=coll:noaa_sanctuaries,ONMS:CINMS&px=ONMS:FKNMS&cell=ONMS:CINMS|a:b&ps=custom&po=g:noaa_sanctuaries,ONMS:FKNMS'), old)
    expect(s.spec.places).toEqual({ include: ['coll:places', 'NMS:CINMS'], exclude: ['NMS:FKNMS'], context: false })
    expect(s.cell?.place).toBe('NMS:CINMS')
    expect(s.spec.order.places.custom).toEqual(['g:places', 'NMS:FKNMS'])
    expect(serializeHash(s)).toBe('pi=coll:noaa_sanctuaries,ONMS:CINMS&px=ONMS:FKNMS&ps=custom&po=g:noaa_sanctuaries,ONMS:FKNMS&cell=ONMS:CINMS|a:b')
  })
  it('the default state on an old catalog is that catalog\'s group, and still writes nothing', () => {
    const s = renameState(DEFAULT_STATE, old)
    expect(s.spec.places.include).toEqual(['coll:places'])
    expect(serializeHash(s)).toBe('')
  })
})
