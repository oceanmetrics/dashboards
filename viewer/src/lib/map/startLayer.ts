// the Map's empty state (no layer under the map): the "Layer under the map" select with a one-click default beside it,
// and the hint that Compare then opens Then vs Now (Ben 2026-10-23: he could not find the layer or Then vs Now without
// asking). the one-click layer is Coral Reef Watch SST, daily at 5 km, read from PacIOOS: MUR SST monthly, the default until
// 2026-12-20, is read from the oceanmetrics mirror, whose pointer to it drops out for hours (audit 2026-12-19, IND-01), so
// MUR stays a choice of the select, and when its server says it does not hold it the legend offers Coral Reef Watch
// instead. neither start layer needs an indicator in the manifest: both are named here. plain rules; MapView only draws them.
import { saysDatasetMissing } from './gridLayer.ts'
import type { LayerChoice } from './gridLayer.ts'

/** the one-click layer: Coral Reef Watch SST, daily (no `t` of its own: the Map's period, else the dataset's latest day) */
export const DEFAULT_LAYER = 'grid:dhw_5km:CRW_SST'
/** MUR SST, monthly: a choice, no longer the default (its server drops it) */
export const MUR_LAYER = 'grid:jplMURSST41mday:sst'

/** the layers the select always offers, by these names, whatever the manifest lists */
export const START_LAYERS: readonly LayerChoice[] = [
  { value: DEFAULT_LAYER, label: 'Sea surface temperature, daily (Coral Reef Watch, 5 km)', group: 'Sea surface temperature' },
  { value: MUR_LAYER, label: 'Sea surface temperature, monthly (MUR, 1 km)', group: 'Sea surface temperature' },
]
/** the one-click button beside the select */
export const DEFAULT_BUTTON = 'Add SST, latest day'

/** the Compare toggle's hint while no layer is under the map: what it needs, and what it gives */
export const COMPARE_HINT = 'with a layer: Then vs Now'

/**
 * the select's choices with the start layers named and listed right after none: an entry for one of them that the manifest
 * or the link made ("From the link", "SST (CRW_SST)") gives way to the named one
 */
export function withDefaultLayer(choices: readonly LayerChoice[]): LayerChoice[] {
  const start = new Set(START_LAYERS.map(c => c.value))
  const rest = choices.filter(c => !start.has(c.value))
  const i = rest.findIndex(c => c.value === '')
  return [...rest.slice(0, i + 1), ...START_LAYERS, ...rest.slice(i + 1)]
}

/** the layer offered in a failed one's place: Coral Reef Watch SST, daily at 5 km, read from another server than MUR's */
export const FALLBACK_LAYER = DEFAULT_LAYER
export const FALLBACK_LABEL = 'Show Coral Reef Watch SST instead'

/**
 * the other layer to offer under a failed one: only for MUR SST, and only when its server says it does not hold the
 * dataset (the mirror's pointer to MUR drops out for hours; a Retry alone left the Map's first button a dead end)
 */
export function fallbackLayer(layer: string | null | undefined, problem: string | null | undefined): string | null {
  return layer === MUR_LAYER && saysDatasetMissing(problem) ? FALLBACK_LAYER : null
}
