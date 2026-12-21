import { describe, expect, it } from 'vitest'
import { goneGrids, goneReader, withoutGone } from './gridExtents.ts'
import type { LayerChoice } from './gridLayer.ts'

// a small grid_extents.json as the gazetteer writes it: a grid its server does not hold, one behind a certificate error, one
// that timed out, one read well
const DOC = { generated: '2026-12-21T09:22:57Z', grids: {
  cmems_salinity: { dataset_id: 'cmems_salinity', error: 'HTTP 404: Not Found: Currently unknown datasetID=cmems_salinity', variables: {} },
  dhw_5km: { dataset_id: 'dhw_5km', error: '<urlopen error [SSL: CERTIFICATE_VERIFY_FAILED] certificate verify failed>', variables: {} },
  jplMURSST41mday: { dataset_id: 'jplMURSST41mday', error: '(last): HTTP 500: Internal Server Error: There was a (temporary?) problem.', variables: {} },
  IMERG_monthly_global_precip: { dataset_id: 'IMERG_monthly_global_precip', variables: { precipitation: { bands: [[-180, -60, 180, 60]] } } },
} }
const MENU: LayerChoice[] = [
  { value: '', label: 'None' },
  { value: 'grid:dhw_5km:CRW_SST', label: 'SST (CRW_SST)', group: 'Coral Reef Watch' },
  { value: 'grid:cmems_salinity:so', label: 'Salinity (so)', group: 'CMEMS salinity' },
  { value: 'grid:cmems_salinity:sos', label: 'Surface salinity (sos)', group: 'CMEMS salinity' },
  { value: 'grid:jplMURSST41mday:sst', label: 'SST (sst)', group: 'MUR monthly' },
  { value: 'grid:IMERG_monthly_global_precip:precipitation', label: 'Precipitation', group: 'IMERG' },
  { value: 'cmems:cmems_mod_glo_phy_my_0.083deg_P1M-m:thetao', label: 'Temperature', group: 'Copernicus Marine tiles' },
]
const values = (cs: LayerChoice[]) => cs.map(c => c.value)

describe('the grids their server no longer holds (index/grid_extents.json)', () => {
  it('a grid whose server answered "Currently unknown datasetID" is gone; any other error, or none, is not', () => {
    expect([...goneGrids(DOC)!]).toEqual(['cmems_salinity'])
  })

  it('a document that is not that file is no file', () => {
    for (const x of [null, undefined, 'x', 3, {}, { grids: 3 }, { grids: null }]) expect(goneGrids(x)).toBeNull()
  })

  it('every variable of a gone grid leaves the menu; a grid with another error stays, and so do none and the Copernicus Marine tiles', () => {
    expect(values(withoutGone(MENU, goneGrids(DOC), null))).toEqual(['', 'grid:dhw_5km:CRW_SST', 'grid:jplMURSST41mday:sst', 'grid:IMERG_monthly_global_precip:precipitation', 'cmems:cmems_mod_glo_phy_my_0.083deg_P1M-m:thetao'])
  })

  it('the layer the link names stays in the menu, though its grid is gone (its slot says the server does not have it)', () => {
    expect(values(withoutGone(MENU, goneGrids(DOC), 'grid:cmems_salinity:so'))).toContain('grid:cmems_salinity:so')
    expect(values(withoutGone(MENU, goneGrids(DOC), 'grid:cmems_salinity:so'))).not.toContain('grid:cmems_salinity:sos')
  })

  it('no file (or nothing gone): the menu exactly as it was', () => {
    expect(withoutGone(MENU, null, null)).toBe(MENU)
    expect(withoutGone(MENU, new Set(), null)).toBe(MENU)
  })

  it('the file is read once a page; not published, a failed answer or not JSON is no file', async () => {
    const asked: string[] = []
    const answer = (status: number, body: string) => (async (u: string | URL | Request) => { asked.push(String(u)); return new Response(body, { status }) }) as typeof fetch
    const ok = goneReader(answer(200, JSON.stringify(DOC)), 'https://store.example/grid_extents.json')
    expect([...(await ok())!]).toEqual(['cmems_salinity'])
    await ok()
    expect(asked).toEqual(['https://store.example/grid_extents.json'])
    expect(await goneReader(answer(404, 'Not Found'))()).toBeNull()
    expect(await goneReader(answer(200, '<html>not json</html>'))()).toBeNull()
    expect(await goneReader((async () => { throw new TypeError('Failed to fetch') }) as typeof fetch)()).toBeNull()
  })
})
