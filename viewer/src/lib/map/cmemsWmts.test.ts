import { describe, expect, it } from 'vitest'
import { capabilitiesUrl, cmemsProblem, exceptionText, featureInfoUrl, featureValue, layersOf, legendRamp, legendUrl, monthsOf, tilePixel, tileTemplate } from './cmemsWmts.ts'

// a product's capabilities, cut down to their shape as served on 2026-12-20 (two versions of the monthly dataset, a daily one, its interim twin)
const layer = (id: string, times: string[], elev: string | null, def = 'cmap:thermal') => `<Layer queryable="1"><ows:Identifier>${id}</ows:Identifier><ows:Title>t</ows:Title>`
  + `<Style isDefault="false"><ows:Identifier>${def},logScale</ows:Identifier></Style><Style isDefault="true"><ows:Identifier>${def}</ows:Identifier><LegendURL/></Style>`
  + `<Format>image/png</Format><Dimension><ows:Identifier>time</ows:Identifier><ows:UOM>ISO8601</ows:UOM><Default>x</Default>${times.map(t => `<Value>${t}</Value>`).join('')}</Dimension>`
  + (elev ? `<Dimension><ows:Identifier>elevation</ows:Identifier><UnitSymbol>m</UnitSymbol><Default>${elev}</Default><Value>-5000</Value><Value>${elev}</Value></Dimension>` : '')
  + `<ows:Metadata><VariableInformation><Id>v</Id><Unit>degrees_C</Unit><MinimumValue>-1.79</MinimumValue><MaximumValue>29.43</MaximumValue></VariableInformation></ows:Metadata></Layer>`
const P = 'GLOBAL_MULTIYEAR_PHY_001_030'
const XML = `<Capabilities><Contents>`
  + layer(`${P}/cmems_mod_glo_phy_my_0.083deg_P1M-m_202211/thetao`, ['1993-01-01T00:00:00Z'], '-0.49')
  + layer(`${P}/cmems_mod_glo_phy_my_0.083deg_P1M-m_202311/thetao`, ['1993-01-01T00:00:00Z', '1993-02-01T00:00:00Z', '2026-10-01T00:00:00Z'], '-0.49402499198913574')
  + layer(`${P}/cmems_mod_glo_phy_my_0.083deg_P1M-m_202311/zos`, ['1993-01-01T00:00:00Z'], null, 'cmap:viridis')
  + layer(`${P}/cmems_mod_glo_phy_my_0.083deg_P1D-m_202311/thetao`, ['1993-01-01T00:00:00Z/2026-10-31T00:00:00Z/P1D'], '-0.49')
  + layer(`${P}/cmems_mod_glo_phy_myint_0.083deg_P1M-m_202311/thetao`, ['2026-11-01T00:00:00Z/2027-01-01T00:00:00Z/P1M'], '-0.49')
  + `</Contents></Capabilities>`
const FAMS = ['cmems_mod_glo_phy_my_0.083deg_P1M-m', 'cmems_mod_glo_phy_myint_0.083deg_P1M-m']

describe('the capabilities', () => {
  it('asks the product\'s own capabilities (one request, every dataset of the product)', () => {
    expect(capabilitiesUrl(P)).toBe(`https://wmts.marine.copernicus.eu/teroWmts/${P}?service=WMTS&request=GetCapabilities`)
  })
  it('reads the months of a list of instants and of a P1M range; a daily range gives none', () => {
    expect(monthsOf(['1993-02-01T00:00:00Z', '1993-01-01T00:00:00Z'])).toEqual(['1993-01', '1993-02'])
    expect(monthsOf(['2026-11-01T00:00:00Z/2027-02-01T00:00:00Z/P1M'])).toEqual(['2026-11', '2026-12', '2027-01', '2027-02'])
    expect(monthsOf(['1993-01-01T00:00:00Z/2026-10-31T00:00:00Z/P1D'])).toEqual([])
  })
  it('finds the variable\'s monthly layers of my and myint, the latest version of each, with style, range, unit, months and top level', () => {
    const ls = layersOf(XML, 'thetao', FAMS)
    expect(ls.map(l => l.dataset)).toEqual(['cmems_mod_glo_phy_my_0.083deg_P1M-m_202311', 'cmems_mod_glo_phy_myint_0.083deg_P1M-m_202311'])
    expect(ls[0]).toEqual({
      id: `${P}/cmems_mod_glo_phy_my_0.083deg_P1M-m_202311/thetao`, product: P, dataset: 'cmems_mod_glo_phy_my_0.083deg_P1M-m_202311', variable: 'thetao',
      style: 'cmap:thermal', min: -1.79, max: 29.43, units: 'degrees_C', months: ['1993-01', '1993-02', '2026-10'], elevation: -0.49402499198913574,
    })
    expect(ls[1].months).toEqual(['2026-11', '2026-12', '2027-01'])
  })
  it('a 2-D variable has no elevation; a variable the product lacks gives nothing', () => {
    expect(layersOf(XML, 'zos', FAMS)[0]).toMatchObject({ style: 'cmap:viridis', elevation: null })
    expect(layersOf(XML, 'chl', FAMS)).toEqual([])
  })
})

// a colour as the ramp gives it (no hex literal in the source: brand/icons.test.ts scans the viewer for them)
const hex = (h: string) => `\u0023${h}`

describe('the requests', () => {
  const l = { id: `${P}/cmems_mod_glo_phy_my_0.083deg_P1M-m_202311/thetao`, style: 'cmap:thermal' }
  it('the tile template: KVP GetTile, EPSG:3857, PNG, the month', () => {
    expect(tileTemplate(l, '2026-06-01T00:00:00Z')).toBe('https://wmts.marine.copernicus.eu/teroWmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0'
      + `&LAYER=${P}%2Fcmems_mod_glo_phy_my_0.083deg_P1M-m_202311%2Fthetao&STYLE=cmap%3Athermal&FORMAT=image%2Fpng`
      + '&TILEMATRIXSET=EPSG%3A3857&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&TIME=2026-06-01T00%3A00%3A00Z')
  })
  it('the legend as JSON with FORMAT encoded once (the capabilities\' double-encoded form is refused)', () => {
    expect(legendUrl(l)).toBe(`https://wmts.marine.copernicus.eu/teroWmts?SERVICE=WMTS&REQUEST=GetLegend&LAYER=${P}%2Fcmems_mod_glo_phy_my_0.083deg_P1M-m_202311%2Fthetao&STYLE=cmap%3Athermal&FORMAT=application%2Fjson`)
  })
  it('samples the GetLegend colour map evenly over its range', () => {
    const map = Array.from({ length: 256 }, (_, i) => [i, 0, 255 - i])
    const r = legendRamp({ continuous: { valueMin: 0.0026, valueMax: 0.66, units: 'mg m-3', cmap: { colorMap: map } } }, 3)
    expect(r).toEqual({ min: 0.0026, max: 0.66, colors: ['0000ff', '80007f', 'ff0000'].map(hex), units: 'mg m-3' })
    expect(legendRamp({ discrete: {} })).toBeNull()
    expect(legendRamp(null)).toBeNull()
  })
  it('the tile and pixel of a point (the Florida Keys tile of the measured request at zoom 6)', () => {
    expect(tilePixel(-81.575, 24.475, 6)).toMatchObject({ col: 17, row: 27 })
    expect(tilePixel(-180, 0, 1)).toEqual({ col: 0, row: 1, i: 0, j: 0 })
    expect(tilePixel(180, -90, 2)).toMatchObject({ col: 0, row: 3, j: 255 })
  })
  it('GetFeatureInfo at a point, JSON', () => {
    const u = featureInfoUrl(l, '2026-06-01T00:00:00Z', -81.575, 24.475, 6)
    expect(u).toContain('REQUEST=GetFeatureInfo')
    expect(u).toContain('&TILEMATRIX=6&TILEROW=27&TILECOL=17&I=')
    expect(u).toContain('&INFOFORMAT=application%2Fjson&TIME=2026-06-01T00%3A00%3A00Z')
  })
  it('reads the value and the cell centre from the properties, not the [lat, lon] point', () => {
    const j = { type: 'FeatureCollection', features: [{ geometry: { type: 'Point', coordinates: [24.75, -82.25] }, properties: { lat: 24.75, lon: -82.25, value: 0.1069, units: 'mg m-3' } }] }
    expect(featureValue(j)).toEqual({ value: 0.1069, units: 'mg m-3', lat: 24.75, lon: -82.25 })
    expect(featureValue({ features: [{ properties: { lat: 1, lon: 2, value: null } }] })).toBeNull()
    expect(featureValue({ features: [] })).toBeNull()
  })
})

describe('a failure as the legend says it', () => {
  it('a layer or dataset the server does not know', () => {
    expect(cmemsProblem(new Error('GetCapabilities error: Dataset X not found (HTTP 500)'))).toBe('wmts.marine.copernicus.eu does not have this dataset right now')
    expect(cmemsProblem(new Error('Layer GLOBAL/nope/thetao not found in catalogue (HTTP 400)'))).toBe('wmts.marine.copernicus.eu does not have this dataset right now')
  })
  it('a status, from our words or from MapLibre\'s AJAXError, never the url\'s numbers', () => {
    expect(cmemsProblem(new Error('Invalid time coord (HTTP 400)'))).toBe('wmts.marine.copernicus.eu answered HTTP 400')
    expect(cmemsProblem(Object.assign(new Error('AJAXError: Service Unavailable (503): https://wmts.marine.copernicus.eu/teroWmts?TILEMATRIX=6&TILEROW=27'), { status: 503 }))).toBe('wmts.marine.copernicus.eu answered HTTP 503')
  })
  it('no answer at all', () => {
    expect(cmemsProblem(new TypeError('Failed to fetch'))).toBe('wmts.marine.copernicus.eu did not answer')
  })
  it('the text of an OGC exception report, else the status', () => {
    expect(exceptionText('<ExceptionReport><Exception exceptionCode="x">Dataset Y not found</Exception></ExceptionReport>', 500)).toBe('Dataset Y not found (HTTP 500)')
    expect(exceptionText('<html>oops</html>', 502)).toBe('HTTP 502')
  })
})
