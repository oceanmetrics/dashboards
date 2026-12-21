import { describe, expect, it } from 'vitest'
import { barRecord, barStatus, barT, recordPlace, stepWords } from './layerTime.ts'

const row = (time: string | null, value: number | null, o: { grain?: string; sd?: number | null; class?: string | null } = {}) =>
  ({ time_grain: o.grain ?? 'year', time, value, ...('sd' in o ? { sd: o.sd } : {}), class: o.class ?? null })

describe('the layer\'s own time under the map (LayerTime.svelte)', () => {
  it('a step is said as a day, a month or a year, as the hash writes it on the layer', () => {
    expect(['2024-07-15', '2024-07', '2024'].map(stepWords)).toEqual(['15 Jul 2024', '2024-07', '2024'])
  })

  it('the bar shows the selected place; with none, the one place the map draws (a link with pi= and no place=); else none', () => {
    const one = [{ placeId: 'ONMS:FKNMS' }], two = [{ placeId: 'ONMS:FKNMS' }, { placeId: 'ONMS:CINMS' }]
    expect([recordPlace('ONMS:CINMS', two), recordPlace(null, one), recordPlace(null, two), recordPlace(null, [])]).toEqual(['ONMS:CINMS', 'ONMS:FKNMS', null, null])
  })

  it('the record is the place\'s rows at the map\'s grain with a date and a value, oldest first, the SD where the file has one', () => {
    const rows = [row('2025-01-01', 27.0, { sd: 0.4 }), row('2024-01-01', 26.9), row('2024-07-01', 30.1, { grain: 'month' }), row(null, 1), row('2023-01-01', null)]
    expect(barRecord(rows, 'year')).toEqual({ rows: [{ date: '2024-01-01', value: 26.9 }, { date: '2025-01-01', value: 27.0, sd: 0.4 }], categorical: false })
    expect(barRecord(rows, 'month')!.rows).toEqual([{ date: '2024-07-01', value: 30.1 }])
  })

  it('a record of classes is not charted (the bar says so); a place with no rows has no record', () => {
    expect(barRecord([row('2024-01-01', 0.4, { class: 'coral' })], 'year')).toEqual({ rows: [], categorical: true })
    expect(barRecord(undefined, 'year')).toBeNull()
  })

  it('the bar\'s status: reading, no series for the place, classes, or none (the chart)', () => {
    expect(barStatus(true, null)).toBe('loading')
    expect(barStatus(false, null)).toBe('none')
    expect(barStatus(false, { rows: [], categorical: false })).toBe('none')
    expect(barStatus(false, { rows: [], categorical: true })).toBe('categorical')
    expect(barStatus(false, { rows: [{ date: '2024-01-01', value: 1 }], categorical: false })).toBeNull()
  })

  it('a date the bar sends is written at the record\'s grain; Latest (null) leaves t out', () => {
    expect([barT('2024-07-16', 'day'), barT('2024-07-16', 'month'), barT('2024-07-16', 'year'), barT('2010-01-01', 'decade'), barT(null, 'year')])
      .toEqual(['2024-07-16', '2024-07', '2024', '2010', null])
  })

  it('regression: a day of a daily layer puts the cursor of a yearly record on its own year, not on the nearer 1 January after it', () => {
    // 16 Jul 2024 is 169 days from 1 Jan 2025 and 197 from 1 Jan 2024: the bar snapped a day to 2025
    expect(barT('2024-07-16', 'year')).toBe('2024')
  })
})
