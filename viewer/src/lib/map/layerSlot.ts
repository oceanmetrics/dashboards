// the layer slot: one raster, grid or hexagon layer drawn under the places of the Map, at the period `t` the hash shares
// with every view. the contract lives in `@oceanmetrics/map` (`slot.ts`, moved there from this file for build week 2):
// a slot is a small object (mount, update, unmount, legend) made by the factory its kind registers. this file only
// re-exports it, so the app imports one path and hash.ts (the entry) takes the key codec without the providers (the
// package has no side effects, so only what is named here is bundled). the hash key is `layer=<kind>:<id>[:<variable>]`
// (`layer=grid:dhw_5km:CRW_SST`, `layer=cmems:cmems_mod_glo_phy_my_0.083deg_P1M-m:so`); Day 6's `erddap:` links parse as
// `grid:` and are written back as `grid:`. since map 0.4.0 the package's codec reads `cmems:` keys itself (the viewer read
// them with a codec of its own from 2026-12-20 until viewer 0.6.0); the kind is the package's `@oceanmetrics/map/cmems`.
export {
  carryLayers, formatLayerKey, isPartFill, isSlotLayer, parseLayerKey, registerSlotKind, SLOT_KIND_ALIASES, SLOT_KINDS, SLOT_PREFIX,
  slotBeforeId, slotFor,
} from '@oceanmetrics/map'
export type { LayerSlot, LayerSpec, LegendSpec, SlotFactory, SlotKind, SlotOptions } from '@oceanmetrics/map'
