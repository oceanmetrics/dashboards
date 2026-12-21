import { describe, expect, it } from 'vitest'
import type { CoverageRow } from '../../../../src/coverage/build.ts'
import type { Layers } from '../data.ts'
import { placesByCollection, placeUniverse } from '../gazetteerPlaces.ts'
import { indexCoverage } from '../matrix.ts'
import { DEFAULT_SPEC } from '../../../../src/report/spec.ts'
import { applyPickerChange, pickerValue, toggleSetRule } from './placeEntries.ts'
import type { PickerChange } from './placeEntries.ts'

// the selection's rules (pi, px) <-> the entries of <om-place-picker> (place ids, `coll:<slug>` for a whole collection).
// a small synthetic coverage: two sanctuaries, Wells (a NERRS reserve), Pitcairn's EEZ and one high seas area
const row = (o: Partial<CoverageRow>): CoverageRow => ({
  place_id: 'ONMS:A', place_name: 'Alpha National Marine Sanctuary', coll: 'noaa_sanctuaries', place_coll: 'noaa_sanctuaries', indicator: 'sst', time_grain: 'year',
  t0: '2000-01-01', t1: '2020-01-01', n_periods: 21, last_time: '2020-01-01', last_value: 1, last_class: null, status_method: 'iea-sd',
  status: null, trend: null, recent_mean: null, recent_from: null, recent_to: null, lt_mean: null, lt_sd: null, why: null, sentence: 's', spark: '[]', ...o,
})
const idx = indexCoverage([
  row({}),
  row({ place_id: 'ONMS:B', place_name: 'Beta National Marine Sanctuary' }),
  row({ place_id: 'NERRS:WEL', place_name: 'Wells National Estuarine Research Reserve', coll: 'noaa_nerrs', place_coll: 'noaa_nerrs' }),
  row({ place_id: 'MRGID:8439', place_name: 'British Exclusive Economic Zone (Pitcairn)', coll: 'mr_eez', place_coll: 'mr_eez' }),
  row({ place_id: 'FAOHS:21', place_name: 'High seas, Atlantic, Northwest (FAO 21)', coll: 'fao_high_seas', place_coll: 'fao_high_seas', display_id: 'FAO:21' }),
])
const layers: Layers = {
  noaa_sanctuaries: { title: 'NOAA National Marine Sanctuaries', n: 2, geom: 'MultiPolygon' },
  noaa_nerrs: { title: 'NOAA National Estuarine Research Reserves', n: 30, geom: 'MultiPolygon' },
  mr_eez: { title: 'Marine Regions EEZ', n: 285, geom: 'MultiPolygon' },
  fao_high_seas: { title: 'High seas', n: 18, geom: 'MultiPolygon' },
  boem_wind_leases: { title: 'BOEM offshore wind lease outlines', n: 52, geom: 'MultiPolygon' },
}
const gaz = placesByCollection([
  { place_id: 'NERRS:WEL', name: 'Wells', collection: 'noaa_nerrs' }, { place_id: 'NERRS:ACE', name: 'ACE Basin', collection: 'noaa_nerrs' },
  { place_id: 'BOEM:1', name: 'Lease 1', collection: 'boem_wind_leases' }, { place_id: 'BOEM:2', name: 'Lease 2', collection: 'boem_wind_leases' },
])
const universe = placeUniverse(idx, gaz, layers)
const sets = [{ id: 'political', title: 'Ocean by jurisdiction', groups: ['mr_eez', 'fao_high_seas'] }]
const sel = DEFAULT_SPEC.places
const rules = (include: string[], exclude: string[] = []) => ({ include, exclude, context: false })
const change = (added: string[], removed: string[], byCollection: PickerChange['byCollection'] = {}): PickerChange => ({ added, removed, byCollection })

describe('the rules as the picker\'s entries', () => {
  it('a group named whole is one entry, coll:<slug>', () => {
    expect(pickerValue(sel, universe)).toEqual(['coll:noaa_sanctuaries'])
    expect(pickerValue(rules(['coll:noaa_sanctuaries', 'coll:noaa_nerrs']), universe)).toEqual(['coll:noaa_sanctuaries', 'coll:noaa_nerrs'])
  })
  it('a group with a place excluded is its other places, by id', () => {
    expect(pickerValue(rules(['coll:noaa_sanctuaries'], ['ONMS:A']), universe)).toEqual(['ONMS:B'])
  })
  it('places named by id are their ids, in the universe\'s order', () => {
    expect(pickerValue(rules(['NERRS:WEL', 'ONMS:A']), universe)).toEqual(['ONMS:A', 'NERRS:WEL'])
  })
  it('a place set is its groups, each whole; a group the set holds but the rules exclude is left out', () => {
    expect(pickerValue(rules(['set:political']), universe, sets)).toEqual(['coll:mr_eez', 'coll:fao_high_seas'])
    expect(pickerValue(rules(['set:political'], ['coll:fao_high_seas']), universe, sets)).toEqual(['coll:mr_eez'])
  })
  it('all places (*) is every group of the universe, whole', () => {
    expect(pickerValue(rules(['*']), idx.places)).toEqual(['coll:noaa_sanctuaries', 'coll:noaa_nerrs', 'coll:mr_eez', 'coll:fao_high_seas'])
  })
  it('a group or a place the universe does not hold yet (the gazetteer not read) is still an entry', () => {
    expect(pickerValue(rules(['coll:boem_wind_leases']), idx.places)).toEqual(['coll:boem_wind_leases'])
    expect(pickerValue(rules(['BOEM:2']), idx.places)).toEqual(['BOEM:2'])
  })
  it('nothing chosen is no entry', () => {
    expect(pickerValue(rules(['none']), universe)).toEqual([])
  })
  it('regression: the sanctuaries\' old slug and ids are written as the element writes them (coll:noaa_sanctuaries, ONMS:)', () => {
    const before = indexCoverage([row({ place_id: 'NMS:A', coll: 'places', place_coll: 'places' }), row({ place_id: 'NMS:B', coll: 'places', place_coll: 'places' })])
    expect(pickerValue(rules(['coll:places']), before.places)).toEqual(['coll:noaa_sanctuaries'])
    expect(pickerValue(rules(['coll:places'], ['NMS:A']), before.places)).toEqual(['ONMS:B'])
  })
})

describe('a change of the picker as the rules', () => {
  it('a whole collection chosen joins as coll:<slug>; dropped, it leaves (nothing left is none)', () => {
    expect(applyPickerChange(sel, change(['coll:noaa_nerrs'], []), universe)).toEqual(rules(['coll:noaa_sanctuaries', 'coll:noaa_nerrs']))
    expect(applyPickerChange(sel, change([], ['coll:noaa_sanctuaries']), universe)).toEqual(rules(['none']))
  })
  it('a place of a whole collection unticked: the collection stays one rule and the place is excluded (px)', () => {
    const ch = change(['ONMS:B'], ['coll:noaa_sanctuaries'], { noaa_sanctuaries: { all: false, ids: ['ONMS:B'] } })
    const next = applyPickerChange(sel, ch, universe)
    expect(next).toEqual(rules(['coll:noaa_sanctuaries'], ['ONMS:A']))
    // and back as the element has it
    expect(pickerValue(next, universe)).toEqual(['ONMS:B'])
    // Choose all again: the collection is whole, the exclude gone
    expect(applyPickerChange(next, change(['coll:noaa_sanctuaries'], ['ONMS:B'], { noaa_sanctuaries: { all: true, ids: [] } }), universe)).toEqual(sel)
  })
  it('a whole collection set place by place when the universe does not hold all its places: it leaves and its places join by id', () => {
    const eez = rules(['coll:mr_eez'])
    const ch = change(['MRGID:1', 'MRGID:2'], ['coll:mr_eez'], { mr_eez: { all: false, ids: ['MRGID:1', 'MRGID:2'] } })
    expect(applyPickerChange(eez, ch, universe)).toEqual(rules(['MRGID:1', 'MRGID:2']))
  })
  it('a place joins and leaves by id; a place no one has computed can be chosen', () => {
    const plus = applyPickerChange(sel, change(['NERRS:ACE'], []), universe)
    expect(plus).toEqual(rules(['coll:noaa_sanctuaries', 'NERRS:ACE']))
    expect(applyPickerChange(plus, change([], ['NERRS:ACE']), universe)).toEqual(sel)
    expect(applyPickerChange(rules(['none']), change(['BOEM:2'], []), universe)).toEqual(rules(['BOEM:2']))
  })
  it('a collection a place set holds, dropped as a chip: the set stays and the collection is excluded', () => {
    expect(applyPickerChange(rules(['set:political']), change([], ['coll:fao_high_seas']), universe, sets)).toEqual(rules(['set:political'], ['coll:fao_high_seas']))
  })
  it('regression: on a catalog from before the cut, the element\'s canonical names are written as the catalog\'s own (places, NMS:)', () => {
    const before = indexCoverage([row({ place_id: 'NMS:A', coll: 'places', place_coll: 'places' }), row({ place_id: 'NMS:B', coll: 'places', place_coll: 'places' })])
    const old = rules(['coll:places'])
    const ch = change(['ONMS:B'], ['coll:noaa_sanctuaries'], { noaa_sanctuaries: { all: false, ids: ['ONMS:B'] } })
    expect(applyPickerChange(old, ch, before.places)).toEqual(rules(['coll:places'], ['NMS:A']))
    expect(applyPickerChange(old, change([], ['coll:noaa_sanctuaries']), before.places)).toEqual(rules(['none']))
  })
})

describe('the place sets above the picker', () => {
  it('a place set is one rule (set:<id>); off it leaves; an unknown set changes nothing', () => {
    const on = toggleSetRule(sel, universe, 'set:political', true, sets)
    expect(on).toEqual(rules(['coll:noaa_sanctuaries', 'set:political']))
    expect(toggleSetRule(on, universe, 'set:political', false, sets)).toEqual(sel)
    expect(toggleSetRule(sel, universe, 'set:nope', true, sets)).toBe(sel)
  })
})
