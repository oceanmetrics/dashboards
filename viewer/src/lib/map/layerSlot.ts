// the layer slot: one raster, grid or hexagon layer drawn under the places of the Map, at the period `t` the hash shares
// with every view. the contract lives in `@oceanmetrics/map` (`slot.ts`, moved there from this file for build week 2):
// a slot is a small object (mount, update, unmount, legend) made by the factory its kind registers. this file only
// re-exports it, so the app imports one path and hash.ts (the entry) takes the key codec without the providers (the
// package has no side effects, so only what is named here is bundled). the hash key is `layer=<kind>:<id>[:<variable>]`
// (`layer=grid:dhw_5km:CRW_SST`); Day 6's `erddap:` links parse as `grid:` and are written back as `grid:`.
//
// the viewer adds kinds of its own beside the package's (`VIEWER_KINDS`): `cmems`, Copernicus Marine's own WMTS tiles
// (cmemsKind.ts, 2026-12-20). the package's codec knows only its kinds, so the key codec here reads a viewer kind with the
// package's rules for the id and the variable, and hands every other key to the package as it is.
import { formatLayerKey as formatKey, parseLayerKey as parseKey } from '@oceanmetrics/map'
import type { LayerSpec as PackageSpec, SlotKind } from '@oceanmetrics/map'

export {
  carryLayers, isPartFill, isSlotLayer, registerSlotKind, SLOT_KIND_ALIASES, SLOT_KINDS, SLOT_PREFIX,
  slotBeforeId, slotFor,
} from '@oceanmetrics/map'
export type { LayerSlot, LegendSpec, SlotFactory, SlotKind, SlotOptions } from '@oceanmetrics/map'

/** the kinds this viewer registers itself, beside the package's */
export const VIEWER_KINDS = ['cmems'] as const
export type ViewerKind = (typeof VIEWER_KINDS)[number]

/** what the hash's `layer` names: a kind (the package's or the viewer's), the dataset id, and the variable */
export interface LayerSpec extends Omit<PackageSpec, 'kind'> { kind: SlotKind | ViewerKind }

/** `grid:dhw_5km:CRW_SST` or `cmems:<dataset>:<variable>` -> { kind, id, variable }; null for anything the codecs refuse */
export function parseLayerKey(s: string | null | undefined): LayerSpec | null {
  const k = s?.split(':')[0]
  if (k && (VIEWER_KINDS as readonly string[]).includes(k)) {
    const p = parseKey(`grid${s!.slice(k.length)}`)
    return p ? { ...p, kind: k as ViewerKind } : null
  }
  return parseKey(s)
}

/** the key of a spec, under its kind's own name */
export const formatLayerKey = (spec: LayerSpec): string => formatKey(spec as PackageSpec)
