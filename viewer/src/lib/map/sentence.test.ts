import { describe, expect, it } from 'vitest'
import { mapSentence } from './sentence.ts'

const BASE = { metric: 'Sea surface temperature (CRW, 5 km)', mode: 'status', places: 'National Marine Sanctuaries', n: 18, period: '2025 (latest)' }
const CRW = 'Sea surface temperature, daily (Coral Reef Watch, 5 km)'

describe('the sentence that says what the Map draws (audit 2026-12-19: one sentence where five strips were)', () => {
  it('the metric, how the places are coloured, which places and when, and that no layer is under them', () => {
    expect(mapSentence(BASE)).toBe('Sea surface temperature (CRW, 5 km) by status for National Marine Sanctuaries (18 places mapped), 2025 (latest). No layer under the places.')
  })
  it('the layer under the places by its name, and its day', () => {
    expect(mapSentence({ ...BASE, layer: CRW, layerAt: '17 Dec 2026, its last step' }))
      .toBe('Sea surface temperature (CRW, 5 km) by status for National Marine Sanctuaries (18 places mapped), 2025 (latest). Under the places: sea surface temperature, daily (Coral Reef Watch, 5 km), 17 Dec 2026, its last step.')
  })
  it('compare: the two periods, right and left of the swipe; the difference: the second minus the first per cell', () => {
    const c = { ...BASE, layer: CRW, layerAt: '2024-07' , then: '2016-07' }
    expect(mapSentence(c)).toMatch(/Under the places: sea surface temperature, daily \(Coral Reef Watch, 5 km\), 2024-07 right of the swipe and 2016-07 left of it\.$/)
    expect(mapSentence({ ...c, anom: true })).toMatch(/Under the places: sea surface temperature, daily \(Coral Reef Watch, 5 km\), 2016-07 minus 2024-07 per cell\.$/)
  })
  it('one place, a title that ends in a period, no period yet, a layer before its day', () => {
    expect(mapSentence({ ...BASE, metric: 'Precipitation.', places: 'Florida Keys', n: 1, period: null, layer: CRW }))
      .toBe('Precipitation by status for Florida Keys (1 place mapped). Under the places: sea surface temperature, daily (Coral Reef Watch, 5 km), its latest step.')
  })
})
