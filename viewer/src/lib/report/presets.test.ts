// the "Start from" presets: the sanctuaries by the package's rule, and a catalog or a spec under the superseded names
import { describe, expect, it } from 'vitest'
import { SANCTUARIES_RULE } from '@oceanmetrics/catalog/report'
import { DEFAULT_SPEC } from '../../../../src/report/spec.ts'
import { availablePresets, presetOf, PRESETS } from './presets.ts'

const IND = [{ id: 'sst', series: 'sst', lead: true, category: {} }]
const by = (id: string) => PRESETS.find(p => p.id === id)!

describe('the report presets', () => {
  it('the sanctuaries\' presets name the one sanctuary collection and a place of it by its id', () => {
    expect(by('sanctuary-condition').spec.places.include).toEqual([SANCTUARIES_RULE])
    expect(by('climate').spec.places.include).toEqual(['coll:noaa_sanctuaries'])
    expect(by('cinms').spec.places.include).toEqual(['ONMS:CINMS'])
    expect(JSON.stringify(PRESETS)).not.toMatch(/coll:places|"NMS:/)
  })
  it('a preset is offered when it expands to a place and an indicator of the catalog', () => {
    const now = [{ id: 'ONMS:CINMS', coll: 'noaa_sanctuaries' }, { id: 'ONMS:FKNMS', coll: 'noaa_sanctuaries' }]
    expect(availablePresets(PRESETS, IND, now).map(p => p.id)).toEqual(['sanctuary-condition', 'cinms'])
    expect(availablePresets(PRESETS, IND, [{ id: 'MRGID:1', coll: 'mr_eez' }]).map(p => p.id)).toEqual([])
    expect(availablePresets(PRESETS, [], now)).toEqual([])
  })
  it('regression: a catalog from before the one sanctuary collection (places, NMS ids) is offered the same presets', () => {
    const before = [{ id: 'NMS:CINMS', coll: 'places' }, { id: 'NMS:FKNMS', coll: 'places' }]
    expect(availablePresets(PRESETS, IND, before).map(p => p.id)).toEqual(['sanctuary-condition', 'cinms'])
  })
  it('presetOf: the preset a spec is exactly; its place rules are compared through the alias', () => {
    expect(presetOf(by('sanctuary-condition').spec)?.id).toBe('sanctuary-condition')
    const old = { ...DEFAULT_SPEC, places: { include: ['coll:places'], exclude: [], context: false }, layout: 'scorecard' as const }
    expect(presetOf(old)?.id).toBe('sanctuary-condition')
    expect(presetOf({ ...DEFAULT_SPEC, places: { include: ['NMS:CINMS'], exclude: [], context: false }, layout: 'cards' })?.id).toBe('cinms')
    // not with another layout, an exclusion or another indicator rule
    expect(presetOf({ ...old, layout: 'cards' })).toBeNull()
    expect(presetOf({ ...old, places: { ...old.places, exclude: ['NMS:CINMS'] } })).toBeNull()
    expect(presetOf({ ...old, indicators: { include: ['all'], exclude: [] } })).toBeNull()
  })
})
