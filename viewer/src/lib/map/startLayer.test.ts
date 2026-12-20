import { describe, expect, it } from 'vitest'
import { DEFAULT_LAYER, FALLBACK_LAYER, fallbackLayer, MUR_LAYER, START_LAYERS, withDefaultLayer } from './startLayer.ts'

const NONE = { value: '', label: 'None' }
const CRW = { value: 'grid:dhw_5km:CRW_SST', label: 'SST (CRW_SST)', group: 'NOAA Coral Reef Watch' }
const DHW = { value: 'grid:dhw_5km:CRW_DHW', label: 'Degree heating week (CRW_DHW)', group: 'NOAA Coral Reef Watch' }

describe('the Map\'s one-click layer (IND-01)', () => {
  it('is Coral Reef Watch SST, daily, read from PacIOOS: never MUR, whose mirror drops it', () => {
    expect(DEFAULT_LAYER).toBe('grid:dhw_5km:CRW_SST')
    expect(DEFAULT_LAYER).not.toBe(MUR_LAYER)
  })
  it('lists both start layers by name right after none, Coral Reef Watch first, MUR kept as a choice', () => {
    expect(withDefaultLayer([NONE, DHW])).toEqual([NONE, ...START_LAYERS, DHW])
    expect(START_LAYERS.map(c => c.value)).toEqual([DEFAULT_LAYER, MUR_LAYER])
  })
  it('the manifest\'s own entry for a start layer gives way to the named one (no "SST (CRW_SST)" twice)', () => {
    expect(withDefaultLayer([NONE, CRW, DHW])).toEqual([NONE, ...START_LAYERS, DHW])
  })
  it('a start layer the link named ("From the link") is listed once, by its name', () => {
    expect(withDefaultLayer([NONE, { value: MUR_LAYER, label: 'jplMURSST41mday (sst)', group: 'From the link' }, CRW]))
      .toEqual([NONE, ...START_LAYERS])
  })
})

describe('the layer offered when MUR\'s server does not hold it', () => {
  const MISSING = 'no data: erddap.oceanmetrics.io does not have this dataset right now'
  it('is Coral Reef Watch SST, for MUR whose server says the dataset is not there', () => {
    expect(FALLBACK_LAYER).toBe('grid:dhw_5km:CRW_SST')
    expect(fallbackLayer(MUR_LAYER, MISSING)).toBe(FALLBACK_LAYER)
  })
  it('is not offered for any other failure of MUR, nor while it draws', () => {
    expect(fallbackLayer(MUR_LAYER, 'no data: erddap.oceanmetrics.io did not answer (HTTP 503 Service Unavailable, 6 tries)')).toBeNull()
    expect(fallbackLayer(MUR_LAYER, null)).toBeNull()
    expect(fallbackLayer(MUR_LAYER, undefined)).toBeNull()
  })
  it('is not offered under another layer, nor under itself', () => {
    expect(fallbackLayer('grid:cmems_salinity:so', MISSING)).toBeNull()
    expect(fallbackLayer(FALLBACK_LAYER, MISSING)).toBeNull()
    expect(fallbackLayer(null, MISSING)).toBeNull()
  })
})
