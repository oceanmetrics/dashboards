import { describe, expect, it } from 'vitest'
import { GRID_TO_CMEMS } from '@oceanmetrics/map/cmems'
import type { CmemsSlot, CmemsSlotOptions } from '@oceanmetrics/map/cmems'
import { historyStep, parseHash, serializeHash } from '../hash.ts'
import { choosePatch, depthChoices, depthPatch, depthValue, depthWords, drawnLayer, isCmemsLayer, layerMenu, menuBox, redirectPatch, SERVER_DRAWN_LINE } from './cmemsWiring.ts'
import { parseLayerKey, registerSlotKind, slotFor } from './layerSlot.ts'

// the Map's wiring of `@oceanmetrics/map/cmems` (map 0.4.0). the kind's own rules (the month drawn, the dataset that holds it, the
// WMTS requests, the legend, the credit, the depths) are tested in the package; these pin what the Map relies on: the old links,
// the menu, the depth choices and the kind as the Map registers it

const PHY = 'cmems_mod_glo_phy_my_0.083deg_P1M-m'
const BGC = 'cmems_mod_glo_bgc_my_0.25deg_P1M-m'
const SO = `cmems:${PHY}:so`

describe('an old link to a grid USF removed', () => {
  it('draws its Copernicus Marine tile equivalent: grid:, erddap: and a key without its only variable', () => {
    expect(drawnLayer('grid:cmems_salinity:so')).toBe(SO)
    expect(drawnLayer('erddap:cmems_salinity:so')).toBe(SO)
    expect(drawnLayer('grid:cmems_salinity')).toBe(SO)
    expect(drawnLayer('grid:cmems_altimetry:tob')).toBe(`cmems:${PHY}:bottomT`)
  })
  it('leaves every other key as it is', () => {
    expect(drawnLayer('grid:dhw_5km:CRW_SST')).toBe('grid:dhw_5km:CRW_SST')
    expect(drawnLayer(SO)).toBe(SO)
    expect(drawnLayer(null)).toBeNull()
    // a removed grid with several variables names none without one
    expect(drawnLayer('grid:cmems_altimetry')).toBe('grid:cmems_altimetry')
  })
  it('every key of GRID_TO_CMEMS opens a layer the menu offers', () => {
    const offered = new Set(layerMenu([{ value: '', label: 'None' }], null, null).map(c => c.value))
    expect(Object.keys(GRID_TO_CMEMS)).toHaveLength(30)
    for (const [k, v] of Object.entries(GRID_TO_CMEMS)) {
      expect(drawnLayer(k)).toBe(v)
      expect(offered.has(v)).toBe(true)
    }
  })
  it('the hash is rewritten in place (replace, not push), the palette with it; any other key is left alone', () => {
    const was = parseHash('#view=map&pi=ONMS:FKNMS&layer=grid:cmems_salinity:so&pal=thermal&t=2024-07')
    const p = redirectPatch(was.layer)
    expect(p).toEqual({ layer: SO, pal: null })
    const next = { ...was, ...p }
    expect(historyStep(was, next)).toBe('replace')
    expect(serializeHash(next)).toBe(`view=map&pi=ONMS:FKNMS&layer=${SO}&t=2024-07`)
    // with compare on in the old link, still a rewrite in place
    const cmp = parseHash('#view=map&layer=erddap:cmems_biogeochem_phyto:chl&t=2024-07&t2=2014-07')
    expect(historyStep(cmp, { ...cmp, ...redirectPatch(cmp.layer) })).toBe('replace')
    expect(redirectPatch('grid:dhw_5km:CRW_SST')).toBeNull()
    expect(redirectPatch(SO)).toBeNull()
    expect(redirectPatch(null)).toBeNull()
  })
})

describe('"Layer under the map"', () => {
  const grids = [
    { value: '', label: 'None' },
    { value: 'grid:dhw_5km:CRW_SST', label: 'SST (CRW_SST)', group: 'Coral Reef Watch' },
    { value: 'grid:cmems_salinity:so', label: 'Salinity (so)', group: 'CMEMS salinity' },
    { value: 'grid:gone_one:x', label: 'Gone (x)', group: 'Gone' },
  ]
  it('offers the grids, less those with a tile equivalent and those whose server no longer holds them, then the tiles by product', () => {
    const out = layerMenu(grids, new Set(['gone_one']), null)
    expect(out.slice(0, 2).map(c => c.value)).toEqual(['', 'grid:dhw_5km:CRW_SST'])
    expect(out.some(c => c.value.startsWith('grid:cmems_') || c.value === 'grid:gone_one:x')).toBe(false)
    const tiles = out.filter(c => isCmemsLayer(c.value))
    expect(tiles).toHaveLength(30)
    expect([...new Set(tiles.map(c => c.group))]).toEqual([
      'Copernicus Marine Global Ocean Physics Reanalysis, monthly', 'Copernicus Marine Global Ocean Biogeochemistry Hindcast, monthly',
      'Copernicus Marine Global Ocean Physics Analysis and Forecast, monthly', 'Copernicus Marine Global Ocean Biogeochemistry Analysis and Forecast, monthly',
    ])
    expect(tiles.find(c => c.value === SO)).toEqual({ value: SO, label: 'Salinity (PSU)', group: 'Copernicus Marine Global Ocean Physics Reanalysis, monthly' })
    expect(tiles.find(c => c.value === `cmems:${BGC}:chl`)?.label).toBe('Total Chlorophyll (mg/m³)')
  })
  it('a tile layer the link names is listed once, under its product, never also "From the link"', () => {
    const out = layerMenu([{ value: '', label: 'None' }, { value: SO, label: 'x', group: 'From the link' }], null, SO)
    expect(out.filter(c => c.value === SO)).toEqual([{ value: SO, label: 'Salinity (PSU)', group: 'Copernicus Marine Global Ocean Physics Reanalysis, monthly' }])
  })
  it('the colour scale\'s mode carries over to another layer, a custom pair does not (viewer 0.11.8)', () => {
    expect(choosePatch('grid:jplMURSST41mday:sst', 'place')).toEqual({ layer: 'grid:jplMURSST41mday:sst', layerDepth: null })
    expect(choosePatch('grid:jplMURSST41mday:sst', 'dataset')).toEqual({ layer: 'grid:jplMURSST41mday:sst', layerDepth: null })
    expect(choosePatch('grid:jplMURSST41mday:sst', '20:30')).toEqual({ layer: 'grid:jplMURSST41mday:sst', layerDepth: null, scale: null })
  })
  it('a depth carries over to another tile layer, not to a grid or to none', () => {
    expect(choosePatch(`cmems:${PHY}:thetao`)).toEqual({ layer: `cmems:${PHY}:thetao` })
    expect(choosePatch('grid:dhw_5km:CRW_SST')).toEqual({ layer: 'grid:dhw_5km:CRW_SST', layerDepth: null })
    expect(choosePatch('')).toEqual({ layer: null, layerDepth: null })
  })
  it('says why Compare and Difference are off for the tiles (map 0.5.0: their palettes are Copernicus Marine\'s)', () => {
    expect(SERVER_DRAWN_LINE).toMatch(/^Compare and Difference need a layer sliced in the browser/)
  })
})

describe('the depth of a 3-D layer', () => {
  const depths = [0.494, 47.37, 109.7, 1062.44, 5727.92]
  it('offers the top level first (no depth in the hash), then every level the layer lists, in metres', () => {
    expect(depthChoices([109.7, 0.494, 5727.92])).toEqual([
      { value: '', label: '0.49 m (top level)' }, { value: '109.7', label: '110 m' }, { value: '5727.92', label: '5728 m' },
    ])
    expect(depthChoices([0.494])).toEqual([])
    expect(depthChoices([])).toEqual([])
    expect([depthWords(0.494), depthWords(47.37), depthWords(1062.44)]).toEqual(['0.49 m', '47.4 m', '1062 m'])
  })
  it('the select shows the level drawn; the top level is the empty value', () => {
    expect(depthValue(109.7, depths)).toBe('109.7')
    expect(depthValue(0.494, depths)).toBe('')
    expect(depthValue(null, depths)).toBe('')
    expect(depthValue(null, [])).toBe('')
  })
  it('a level chosen goes in the hash as metres down; the top level takes it out', () => {
    expect(depthPatch('1062.44')).toEqual({ layerDepth: 1062.44 })
    expect(depthPatch('')).toEqual({ layerDepth: null })
  })
})

describe('the kind as the Map registers it (lazily, from the package)', () => {
  const P = 'GLOBAL_MULTIYEAR_PHY_001_030'
  const XML = `<Capabilities><Contents><Layer queryable="1"><ows:Identifier>${P}/${PHY}_202406/so</ows:Identifier>`
    + `<Style isDefault="true"><ows:Identifier>cmap:haline</ows:Identifier></Style>`
    + `<Dimension><ows:Identifier>time</ows:Identifier><Value>2024-06-01T00:00:00Z</Value><Value>2024-07-01T00:00:00Z</Value></Dimension>`
    + `<Dimension><ows:Identifier>elevation</ows:Identifier><Default>-0.49402499198913574</Default><Value>-5727.9169921875</Value><Value>-109.72930145263672</Value><Value>-0.49402499198913574</Value></Dimension>`
    + `<VariableInformation><Name>Salinity</Name><Unit>1e-3</Unit><MinimumValue>30</MinimumValue><MaximumValue>40</MaximumValue></VariableInformation></Layer></Contents></Capabilities>`
  const fetchFake = (async (u: string) => (u.includes('GetCapabilities') ? new Response(XML) : new Response('', { status: 500 }))) as unknown as typeof fetch
  function fakeMap() {
    const sources = new Map<string, { tiles: string[]; setTiles(t: string[]): void }>()
    const m = {
      addSource: (id: string, s: { tiles: string[] }) => { const src = { ...s, setTiles(t: string[]) { src.tiles = t } }; sources.set(id, src) },
      addLayer: () => {}, getLayer: () => undefined, getSource: (id: string) => sources.get(id), on: () => {}, off: () => {},
    }
    return { m, sources }
  }
  it('an old link\'s key makes a server-drawn slot of the tile equivalent, with the package\'s credit, at the depth of the hash', async () => {
    registerSlotKind('cmems', (spec, opts) => import('@oceanmetrics/map/cmems').then(k => k.cmemsKind(spec, opts)))
    const opts: CmemsSlotOptions = { fetch: fetchFake, depth: 100 }
    const s = (await slotFor(parseLayerKey(drawnLayer('grid:cmems_salinity:so'))!, opts)) as CmemsSlot
    expect([s.serverDrawn, s.kind, s.id]).toEqual([true, 'cmems', SO])
    expect(s.credit).toBe('E.U. Copernicus Marine Service Information; Global Ocean Physics Reanalysis; https://doi.org/10.48670/moi-00021; tiles from Copernicus Marine\'s WMTS')
    const { m, sources } = fakeMap()
    s.mount(m as never, null, '2024-07')
    expect(sources.get('slot:cmems')!.tiles[0]).toMatch(/TIME=2024-07-01T00%3A00%3A00Z&ELEVATION=-109.72930145263672$/)
    expect(depthChoices(s.depths()).map(c => c.label)).toEqual(['0.49 m (top level)', '110 m', '5728 m'])
    expect(depthValue(s.depth(), s.depths())).toBe('109.73')
    expect(s.legendLine('Jul 2024')).toMatch(/^Layer: Salinity, Global Ocean Physics Reanalysis at Jul 2024 · at 110 m depth · tiles drawn by Copernicus Marine/)
    // the depth select moves it without a new slot; the top level takes ELEVATION away
    s.update({ depth: null })
    expect(sources.get('slot:cmems')!.tiles[0]).not.toContain('ELEVATION')
    expect(depthValue(s.depth(), s.depths())).toBe('')
  })
})


describe('sea ice only where it can occur (map 0.4.3)', () => {
  const ICE = new Set(['siconc', 'sithick', 'usi', 'vsi', 'sialb', 'siage', 'ist', 'sivelo', 'sisnthick'])
  const ice = (out: { value: string }[]) => out.filter(c => isCmemsLayer(c.value) && ICE.has(c.value.split(':')[2])).length
  const SANCT = { home: { bbox: [-172, -14.6, -82, 47.9] }, only: null, derived: false }          // the sanctuaries, whole
  const FK_ONLY = { home: { bbox: [-172, -14.6, -82, 47.9] }, only: ['ONMS:FKNMS'], derived: false } // one of them, chosen
  const PLACES = [{ id: 'ONMS:FKNMS', lat: 24.6, lon: -81.6 }, { id: 'ONMS:OCNMS', lat: 47.9, lon: -124.9 }]

  it('the box is a whole group\'s extent, or the centres of the places chosen in a group', () => {
    expect(menuBox([SANCT] as never, PLACES)).toEqual([-172, -14.6, -82, 47.9])
    expect(menuBox([FK_ONLY] as never, PLACES)).toEqual([-81.6, 24.6, -81.6, 24.6])
    expect(menuBox([{ ...FK_ONLY, only: ['ONMS:FKNMS', 'ONMS:OCNMS'] }] as never, PLACES)).toEqual([-124.9, 24.6, -81.6, 47.9])
    expect(menuBox([], PLACES)).toBeNull()
  })
  it('a chosen place with no centre, or a derived part, counts by its group\'s extent (never hide what a place may need)', () => {
    expect(menuBox([{ ...FK_ONLY, only: ['ONMS:XX'] }] as never, PLACES)).toEqual(SANCT.home.bbox)
    expect(menuBox([{ ...FK_ONLY, derived: true }] as never, PLACES)).toEqual(SANCT.home.bbox)
  })
  it('the Florida Keys alone get no sea-ice layer; the sanctuaries, or no box, get all nine', () => {
    const none = [{ value: '', label: 'None' }]
    expect(ice(layerMenu(none, null, null, menuBox([FK_ONLY] as never, PLACES)))).toBe(0)
    expect(ice(layerMenu(none, null, null, menuBox([SANCT] as never, PLACES)))).toBe(9)
    expect(ice(layerMenu(none, null, null))).toBe(9)
  })
  it('a sea-ice layer the link names is kept at the Florida Keys', () => {
    const SICONC = 'cmems:cmems_mod_glo_phy_my_0.083deg_P1M-m:siconc'
    const out = layerMenu([{ value: '', label: 'None' }], null, SICONC, menuBox([FK_ONLY] as never, PLACES))
    expect(out.filter(c => c.value === SICONC)).toHaveLength(1)
    expect(ice(out)).toBe(1)
  })
})
