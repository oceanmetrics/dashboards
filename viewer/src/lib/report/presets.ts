// named report specs for the builder's "Start from" menu. they live here until instances land (instance.json holds
// them then, plan §6). a preset is the shared selection (places and indicators, as for every view) plus a layout and a title.
// it is offered only when it expands to at least one place and one indicator, so the OBIS one appears once OBIS indicators are published.
import { DEFAULT_SPEC } from '../../../../src/report/spec.ts'
import { expandIndicators, expandPlaces, sameRules, SANCTUARIES_RULE } from '@oceanmetrics/catalog/report'
import type { ReportSpec } from '../../../../src/report/spec.ts'
import type { IndicatorLike, PlaceLike, PlaceSetLike } from '@oceanmetrics/catalog/report'

export interface Preset {
  id: string
  label: string
  spec: ReportSpec
}

const preset = (id: string, label: string, spec: Pick<ReportSpec, 'places' | 'indicators' | 'layout'>): Preset => ({
  id, label, spec: { ...DEFAULT_SPEC, ...spec, title: label },
})
const places = (...include: string[]): ReportSpec['places'] => ({ include, exclude: [], context: false })
const indicators = (...include: string[]): ReportSpec['indicators'] => ({ include, exclude: [] })

export const PRESETS: Preset[] = [
  preset('sanctuary-condition', 'Sanctuary condition', { places: places(SANCTUARIES_RULE), indicators: indicators('*'), layout: 'scorecard' }),
  preset('cinms', 'One sanctuary: Channel Islands', { places: places('ONMS:CINMS'), indicators: indicators('*'), layout: 'cards' }),
  preset('climate', 'Climate drivers and water quality', {
    places: places(SANCTUARIES_RULE), indicators: indicators('cat:drivers-pressures', 'cat:water-quality'), layout: 'scorecard',
  }),
  preset('obis', 'Biodiversity (OBIS)', { places: places('coll:mr_eez'), indicators: indicators('series:obis-all:*'), layout: 'scorecard' }),
  preset('response', 'Response (SDG 14)', { places: places('coll:mr_eez'), indicators: indicators('cat:response'), layout: 'scorecard' }),
]

/** the presets that expand to something in this catalog */
export function availablePresets(all: Preset[], inds: IndicatorLike[], placesList: PlaceLike[], sets: readonly PlaceSetLike[] = []): Preset[] {
  return all.filter(p => expandPlaces(p.spec.places, placesList, sets).length > 0 && expandIndicators(p.spec.indicators, inds).length > 0)
}

/** the preset a spec is, if it is exactly one (the builder's select shows it); the place rules are compared through the alias (`coll:places` is the sanctuaries' preset too) */
export function presetOf(spec: ReportSpec, all: Preset[] = PRESETS): Preset | null {
  return all.find(p => sameRules(p.spec, spec) && p.spec.places.context === spec.places.context && p.spec.layout === spec.layout) ?? null
}
