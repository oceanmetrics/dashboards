// the one sentence above the Map that says what is drawn (audit 2026-12-19: the map started below five strips of controls
// and a heading of dots): the metric and how the places are coloured, which places and when, then the layer under them and
// its day, or the two periods of the compare mode. plain words from what the Map already knows; MapView only shows it.

export interface MapSentence {
  /** the metric's title ("Sea surface temperature (CRW, 5 km)") */
  metric: string
  /** how the places are coloured, in lower case ("status", "departure from its mean") */
  mode: string
  /** the places chosen ("National Marine Sanctuaries") and how many of them are mapped (have a row for the metric) */
  places: string
  n: number
  /** the period the places are read at ("2025 (latest)"), null before it is known */
  period: string | null
  /** the layer under the places, by its name in the select, and when its slice is ("17 Dec 2026") */
  layer?: string | null
  layerAt?: string | null
  /** the compare mode: the second period (left of the swipe), and the difference per cell */
  then?: string | null
  anom?: boolean
}

/**
 * "Sea surface temperature (CRW, 5 km) by status for National Marine Sanctuaries (15 places mapped), 2025 (latest). Under the places:
 * sea surface temperature, daily (Coral Reef Watch, 5 km), 17 Dec 2026." With compare on, the layer's two periods (right and
 * left of the swipe) or their difference per cell; with no layer, that there is none
 */
export function mapSentence(s: MapSentence): string {
  const n = s.n ? ` (${s.n} place${s.n === 1 ? '' : 's'} mapped)` : ''
  const first = `${s.metric.replace(/\.$/, '')} by ${s.mode} for ${s.places}${n}${s.period ? `, ${s.period}` : ''}.`
  if (!s.layer) return `${first} No layer under the places.`
  const name = s.layer.charAt(0).toLowerCase() + s.layer.slice(1)
  const at = s.layerAt ?? 'its latest step'
  const under = !s.then ? `${name}, ${at}` : s.anom ? `${name}, ${s.then} minus ${at} per cell` : `${name}, ${at} right of the swipe and ${s.then} left of it`
  return `${first} Under the places: ${under}.`
}
