import { describe, expect, it } from 'vitest'
import { DEFAULT_LAYER, DEFAULT_LAYER_CHOICE, FALLBACK_LAYER, fallbackLayer, withDefaultLayer } from './startLayer.ts'

const NONE = { value: '', label: 'None' }
const CRW = { value: 'grid:dhw_5km:CRW_SST', label: 'SST (CRW_SST)', group: 'NOAA Coral Reef Watch' }

describe('the Map\'s one-click layer', () => {
  it('is MUR SST, monthly', () => expect(DEFAULT_LAYER).toBe('grid:jplMURSST41mday:sst'))
  it('is added after none when the manifest does not list it', () => {
    expect(withDefaultLayer([NONE, CRW])).toEqual([NONE, DEFAULT_LAYER_CHOICE, CRW])
  })
  it('replaces its "From the link" entry with its name', () => {
    expect(withDefaultLayer([NONE, { value: DEFAULT_LAYER, label: 'jplMURSST41mday (sst)', group: 'From the link' }, CRW]))
      .toEqual([NONE, DEFAULT_LAYER_CHOICE, CRW])
  })
  it('leaves a listed default as the manifest names it', () => {
    const own = { value: DEFAULT_LAYER, label: 'SST (sst)', group: 'MUR' }
    expect(withDefaultLayer([NONE, own, CRW])).toEqual([NONE, own, CRW])
  })
})

describe('the layer offered when the default\'s server does not hold it', () => {
  const MISSING = 'no data: erddap.oceanmetrics.io does not have this dataset right now'
  it('is Coral Reef Watch SST, for the one-click default whose server says the dataset is not there', () => {
    expect(FALLBACK_LAYER).toBe('grid:dhw_5km:CRW_SST')
    expect(fallbackLayer(DEFAULT_LAYER, MISSING)).toBe(FALLBACK_LAYER)
  })
  it('is not offered for any other failure of the default, nor while it draws', () => {
    expect(fallbackLayer(DEFAULT_LAYER, 'no data: erddap.oceanmetrics.io did not answer (HTTP 503 Service Unavailable, 6 tries)')).toBeNull()
    expect(fallbackLayer(DEFAULT_LAYER, null)).toBeNull()
    expect(fallbackLayer(DEFAULT_LAYER, undefined)).toBeNull()
  })
  it('is not offered under another layer, nor under itself', () => {
    expect(fallbackLayer('grid:cmems_salinity:so', MISSING)).toBeNull()
    expect(fallbackLayer(FALLBACK_LAYER, MISSING)).toBeNull()
    expect(fallbackLayer(null, MISSING)).toBeNull()
  })
})
