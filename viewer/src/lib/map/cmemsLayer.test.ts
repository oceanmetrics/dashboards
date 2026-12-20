import { CMEMS_PRODUCTS, CMEMS_VARIABLES } from './cmemsChoices.ts'
import {
  clickLine, CMEMS_VIA, cmemsCredit, cmemsLegendLine, cmemsTitle, datasetRole, interimOf, levelText, monthOf, monthWords, moveLine, pickDataset, scaleText, tileMaxZoom, wmtsTime,
} from './cmemsLayer.ts'

const PHY = 'cmems_mod_glo_phy_my_0.083deg_P1M-m'

describe('the month a period draws', () => {
  it('a month is itself, a day its month, a year its January, none the latest', () => {
    expect(monthOf('2024-07')).toBe('2024-07')
    expect(monthOf('2024-07-15')).toBe('2024-07')
    expect(monthOf('2024')).toBe('2024-01')
    expect(monthOf(null)).toBeNull()
    expect(monthOf('latest')).toBeNull()
  })
  it('says a month in words and as the WMTS TIME', () => {
    expect(monthWords('2026-06')).toBe('Jun 2026')
    expect(wmtsTime('2026-06')).toBe('2026-06-01T00:00:00Z')
  })
})

describe('the dataset that holds the month (my or myint)', () => {
  const my = { id: 'x_my_0.25deg_P1M-m_202406', months: ['1993-01', '1993-02', '2021-05', '2021-06'] }
  const myint = { id: 'x_myint_0.25deg_P1M-m_202406', months: ['2021-06', '2021-07', '2026-10'] }
  it('tells the two apart by id, and names the interim twin', () => {
    expect([datasetRole(my.id), datasetRole(myint.id), datasetRole('x_anfc_y')]).toEqual(['my', 'myint', null])
    expect(interimOf(PHY)).toBe('cmems_mod_glo_phy_myint_0.083deg_P1M-m')
  })
  it('a month held by one is drawn from it; by my when both hold it', () => {
    expect(pickDataset('1993-02', [myint, my])).toEqual({ dataset: my.id, month: '1993-02', clamped: null })
    expect(pickDataset('2021-07', [my, myint])).toEqual({ dataset: myint.id, month: '2021-07', clamped: null })
    expect(pickDataset('2021-06', [myint, my])).toEqual({ dataset: my.id, month: '2021-06', clamped: null })
  })
  it('none is the latest month of all', () => {
    expect(pickDataset(null, [my, myint])).toEqual({ dataset: myint.id, month: '2026-10', clamped: null })
    expect(pickDataset(null, [my])).toEqual({ dataset: my.id, month: '2021-06', clamped: null })
  })
  it('a month after every record draws the last; before every record the first', () => {
    expect(pickDataset('2026-12', [my, myint])).toEqual({ dataset: myint.id, month: '2026-10', clamped: 'end' })
    expect(pickDataset('1990-07', [my, myint])).toEqual({ dataset: my.id, month: '1993-01', clamped: 'start' })
  })
  it('a month between the records draws the latest month before it', () => {
    expect(pickDataset('2000-03', [my, myint])).toEqual({ dataset: my.id, month: '1993-02', clamped: 'gap' })
  })
  it('no record with a month: null', () => {
    expect(pickDataset('2000-01', [{ id: 'a_my_b', months: [] }])).toBeNull()
  })
  it('says a moved month in words', () => {
    expect(moveLine('Dec 2026', '2026-10', 'end')).toBe('Dec 2026 is past the record of this layer: its last month, Oct 2026, is drawn')
    expect(moveLine('1990', '1993-01', 'start')).toBe('1990 is before the record of this layer: its first month, Jan 1993, is drawn')
    expect(moveLine('Mar 2000', '1993-02', 'gap')).toBe('Mar 2000 is not in the record of this layer: the month before it, Feb 1993, is drawn')
  })
})

describe('the tiles, the legend and the credit', () => {
  it('asks tiles down to a pixel per cell plus one zoom: 6 for 1/12°, 4 for 0.25°', () => {
    expect(tileMaxZoom(1 / 12)).toBe(6)
    expect(tileMaxZoom(0.25)).toBe(4)
    expect(tileMaxZoom(10)).toBe(2)
    expect(tileMaxZoom(0.0001)).toBe(10)
  })
  const thetao = CMEMS_VARIABLES[0], phy = CMEMS_PRODUCTS[0]
  it('titles the layer in plain words with its product, and credits Copernicus Marine with the DOI', () => {
    expect(cmemsTitle(thetao, phy)).toBe('Sea water temperature, Global Ocean Physics Reanalysis')
    expect(cmemsCredit(phy)).toBe('E.U. Copernicus Marine Service Information; Global Ocean Physics Reanalysis; https://doi.org/10.48670/moi-00021; tiles from Copernicus Marine\'s WMTS')
  })
  it('says where the variable is drawn', () => {
    expect(levelText('surface', -0.49402499198913574)).toBe('at the surface (0.49 m)')
    expect(levelText('surface', null)).toBe('at the surface')
    expect(levelText('floor', null)).toBe('at the sea floor')
    expect(levelText('field', -1)).toBe('')
  })
  it('says the colour scale and where it was read', () => {
    expect(scaleText({ style: 'cmap:thermal', min: -1.7936, max: 29.439, units: '°C', from: 'GetLegend' })).toBe('colours cmap:thermal from -1.79 to 29.4 °C, fixed by Copernicus Marine (GetLegend)')
    expect(scaleText({ style: 'cmap:matter', min: 0, max: 13.37, units: 'mg C/m³/day', from: 'GetLegend' })).toBe('colours cmap:matter from 0 to 13.4 mg C/m³/day, fixed by Copernicus Marine (GetLegend)')
    expect(scaleText({ style: 'cmap:algae', min: 0.00263, max: 0.6619, units: 'mg/m³', from: 'capabilities' })).toBe('colours cmap:algae from 0.0026 to 0.66 mg/m³, fixed by Copernicus Marine (capabilities)')
  })
  it('the legend line: the month drawn, the level, the honest line on the tiles, the scale; loading until the month is known; the problem', () => {
    expect(cmemsLegendLine({ title: 'T', month: '2026-06', level: 'at the surface (0.49 m)', scale: 'colours c', problem: null }))
      .toBe(`Layer: T at Jun 2026 · at the surface (0.49 m) · ${CMEMS_VIA} · colours c`)
    expect(cmemsLegendLine({ title: 'T', month: null, level: '', scale: '', problem: null })).toBe(`Layer: T · ${CMEMS_VIA} · loading…`)
    expect(cmemsLegendLine({ title: 'T', month: '2026-06', level: '', scale: '', problem: 'no data: x' })).toBe(`Layer: T at Jun 2026 · ${CMEMS_VIA} · no data: x`)
    expect(CMEMS_VIA).toBe('tiles drawn by Copernicus Marine for the whole ocean, not cut to the places')
  })
  it('the clicked value: value, unit, month, cell centre and source', () => {
    expect(clickLine({ value: 0.10692733526229858 }, '24.75° N, 82.25° W', 'mg/m³', '2026-06')).toBe('Cell: 0.11 mg/m³ in Jun 2026 · 24.75° N, 82.25° W (Copernicus Marine GetFeatureInfo)')
    expect(clickLine({ value: 8.0512 }, '1.00° S, 10.00° E', '', '2026-06')).toBe('Cell: 8.05 in Jun 2026 · 1.00° S, 10.00° E (Copernicus Marine GetFeatureInfo)')
  })
})
