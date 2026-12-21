// the lazy chunk of the `cmems` kind: `@oceanmetrics/map/cmems`'s slot and its WMTS requests (map 0.4.0), loaded when a Copernicus
// Marine layer is first drawn (MapView registers it by import(); `cmems JS` in scripts/size-budget.mjs). it is its own module because
// the Map's chunk imports the package's entry statically too (cmemsWiring.ts: the menu and the old links), and a dynamic import of
// that same entry would not move anything out of the Map's chunk (Vite's INEFFECTIVE_DYNAMIC_IMPORT): through this module the
// bundler keeps the slot and the requests apart. nothing else belongs here.
export { cmemsKind } from '@oceanmetrics/map/cmems'
