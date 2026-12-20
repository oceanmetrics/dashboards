import { describe, expect, it } from 'vitest'
import { COL_W, legendCell, PAD, pictureCredit, pictureLegend, pictureName, ROW_H, wrap } from './picture.ts'

// a measure of 10 px a character
const m = (s: string) => s.length * 10

describe('the picture of the map (Copy the picture)', () => {
  it('wraps a sentence at spaces within the width; a word longer than a line stands alone', () => {
    expect(wrap('Sea surface temperature by status', 120, m)).toEqual(['Sea surface', 'temperature', 'by status'])
    expect(wrap('Papahānaumokuākea is', 50, m)).toEqual(['Papahānaumokuākea', 'is'])
    expect(wrap('  ', 50, m)).toEqual([])
  })
  it('lays the legend out in as many columns as the width holds, row by row', () => {
    const w = 2 * PAD + 3 * COL_W
    expect(legendCell(0, w)).toEqual({ x: PAD, y: 0, cols: 3 })
    expect(legendCell(4, w)).toEqual({ x: PAD + COL_W, y: ROW_H, cols: 3 })
    // a phone's width: one column
    expect(legendCell(2, 300)).toEqual({ x: PAD, y: 2 * ROW_H, cols: 1 })
  })
  it('the credit line keeps the map\'s credit and says where and when it was made', () => {
    expect(pictureCredit('Basemap: © CARTO. Places: NOAA.', '2026-12-20'))
      .toBe('Basemap: © CARTO. Places: NOAA. Made with Ocean Metrics Dashboards (oceanmetrics.io/dashboards), 2026-12-20.')
    expect(pictureCredit('', '2026-12-20')).toBe('Made with Ocean Metrics Dashboards (oceanmetrics.io/dashboards), 2026-12-20.')
  })
  it('names the file by the metric and the period, safe for every system', () => {
    expect(pictureName('erddap:dhw_5km:CRW_SST:mean', '2024-07')).toBe('dashboards-map_erddap-dhw_5km-CRW_SST-mean_2024-07.png')
    expect(pictureName('obis:species:fish', null)).toBe('dashboards-map_obis-species-fish_latest.png')
  })
})

describe('the picture\'s legend', () => {
  const model = { legend: [{ k: 0, label: 'Below its own record', count: 2, token: '--a' }, { k: 1, label: 'Within its own record', count: 10, token: '--b' }], noneLabel: 'No value' }
  it('the classes with their colour and count, then "no value" as an outline, then the layer\'s ramp with its ends', () => {
    const l = pictureLegend({ model: model as never, title: 'Legend · Status', colors: ['#1', '#2'], ramp: { min: 12.345, max: 30.61, colors: ['#a', '#b'] }, units: '°C', layer: 'Sea surface temperature, 17 Dec 2026' })
    expect(l).toEqual({
      title: 'Legend · Status',
      rows: [{ color: '#1', label: 'Below its own record (2)' }, { color: '#2', label: 'Within its own record (10)' }, { color: null, label: 'No value' }],
      ramp: { colors: ['#a', '#b'], min: '12.3', max: '30.6 °C', title: 'Layer: Sea surface temperature, 17 Dec 2026' },
    })
  })
  it('no layer: no ramp', () => {
    expect(pictureLegend({ model: model as never, title: 'T', colors: [], ramp: null, units: '', layer: '' }).ramp).toBeNull()
  })
})
