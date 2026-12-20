import { describe, expect, it } from 'vitest'
import { parseHash } from './hash.ts'
import { TRY_THESE, tryHref } from './tryThese.ts'

describe('Help → Try these', () => {
  it('is the five views of the shoot script, in order', () => {
    expect(TRY_THESE.map(t => [t.id, tryHref(t, 'https://oceanmetrics.io/dashboards/')])).toEqual([
      ['layer', 'https://oceanmetrics.io/dashboards/#view=map&ind=erddap:dhw_5km:CRW_SST:mean&pi=coll:noaa_sanctuaries&grain=month&t=2024-07&layer=grid:dhw_5km:CRW_SST&place=ONMS:CINMS'],
      ['compare', 'https://oceanmetrics.io/dashboards/#view=map&ind=erddap:dhw_5km:CRW_SST:mean&pi=coll:noaa_sanctuaries&grain=month&t=2024-07&layer=grid:dhw_5km:CRW_SST&place=ONMS:CINMS&t2=2016-07'],
      ['anomaly', 'https://oceanmetrics.io/dashboards/#view=map&ind=erddap:dhw_5km:CRW_SST:mean&pi=coll:noaa_sanctuaries&grain=month&t=2024-07&layer=grid:dhw_5km:CRW_SST&place=ONMS:CINMS&t2=2016-07&anom=1'],
      ['range', 'https://oceanmetrics.io/dashboards/#view=map&ind=erddap:dhw_5km:CRW_SST:mean&pi=ONMS:CINMS&place=ONMS:CINMS&grain=month&t=2024-07&layer=grid:dhw_5km:CRW_SST&t2=2003-2012'],
      ['place', 'https://oceanmetrics.io/dashboards/#view=place&place=ONMS:FKNMS'],
    ])
  })
  it('links on this page by the hash alone', () => {
    expect(tryHref(TRY_THESE[4])).toBe('#view=place&place=ONMS:FKNMS')
  })
  it('every example reads back as the view it names', () => {
    const v = TRY_THESE.map(t => parseHash('#' + t.hash))
    expect(v.map(x => x.view)).toEqual(['map', 'map', 'map', 'map', 'place'])
    expect(v.slice(0, 4).map(x => x.layer)).toEqual(Array(4).fill('grid:dhw_5km:CRW_SST'))
    expect(v.map(x => x.t2 ?? null)).toEqual([null, '2016-07', '2016-07', '2003-2012', null])
    expect(v[2].anom).toBe(true)
    expect(v[4].place).toBe('ONMS:FKNMS')
  })
  it('regression: the same five as they were written before the one sanctuary collection open the same views', () => {
    for (const t of TRY_THESE) {
      const old = t.hash.replaceAll('coll:noaa_sanctuaries', 'coll:places').replaceAll('ONMS:', 'NMS:')
      expect(parseHash('#' + old)).toEqual(parseHash('#' + t.hash))
    }
    expect(TRY_THESE.filter(t => /ONMS:|noaa_sanctuaries/.test(t.hash))).toHaveLength(5)
  })
  it('regression: no example reads MUR SST monthly, whose mirror drops it (IND-01)', () => {
    expect(TRY_THESE.filter(t => /jplMURSST41mday/.test(t.hash))).toEqual([])
  })
  it('has a label each', () => {
    for (const t of TRY_THESE) expect(t.label.length).toBeGreaterThan(5)
  })
})
