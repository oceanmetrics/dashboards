import { describe, expect, it } from 'vitest'
import { cursorAt, cursorFromT, cursorLabel, edgeIndex, nearestIndex, readout, resolve, sameCursor, stepIndex, tFromCursor, valueText } from './cursor.ts'

const years = (from: number, n: number) => Array.from({ length: n }, (_, i) => `${from + i}-01-01`)
const months = (y: number, from: number, n: number) => Array.from({ length: n }, (_, i) => `${y + Math.floor((from - 1 + i) / 12)}-${String(((from - 1 + i) % 12) + 1).padStart(2, '0')}-01`)
const all = (n: number) => Array(n).fill(true)

describe('the cursor in the hash', () => {
  it('reads a year, a month and a day, and nothing else', () => {
    expect(cursorFromT('2016')).toEqual({ t: '2016-01-01', grain: 'year' })
    expect(cursorFromT('2016-07')).toEqual({ t: '2016-07-01', grain: 'month' })
    expect(cursorFromT('2016-07-15')).toEqual({ t: '2016-07-15', grain: 'day' })
    expect(cursorFromT(null)).toBeNull()
    expect(cursorFromT('')).toBeNull()
    expect(cursorFromT('2016-13')).toBeNull()
    expect(cursorFromT('2003-2012')).toBeNull()
  })
  it('writes a cursor back at its grain; a decade is its first year', () => {
    expect(tFromCursor({ t: '2016-01-01', grain: 'year' })).toBe('2016')
    expect(tFromCursor({ t: '2016-07-01', grain: 'month' })).toBe('2016-07')
    expect(tFromCursor({ t: '2016-07-15', grain: 'day' })).toBe('2016-07-15')
    expect(tFromCursor({ t: '2010-01-01', grain: 'decade' })).toBe('2010')
    expect(cursorFromT(tFromCursor(cursorAt('2016-07-01', 'month')))).toEqual(cursorAt('2016-07-01', 'month'))
  })
  it('names the same period only at the same grain', () => {
    expect(sameCursor(cursorAt('2016-01-01', 'year'), { t: '2016-01-01', grain: 'year' })).toBe(true)
    expect(sameCursor(cursorAt('2016-01-01', 'year'), cursorAt('2016-01-01', 'month'))).toBe(false)
    expect(sameCursor(null, null)).toBe(true)
    expect(sameCursor(null, cursorAt('2016-01-01', 'year'))).toBe(false)
  })
  it('says the date in the status package\'s period words', () => {
    expect(cursorLabel(cursorAt('2016-01-01', 'year'))).toBe('2016')
    expect(cursorLabel(cursorAt('2016-07-01', 'month'))).toBe('2016-07')
    expect(cursorLabel(cursorAt('2010-01-01', 'decade'))).toBe('the 2010s')
  })
})

describe('where a cursor stands on a series of its own grain', () => {
  const ys = years(2010, 10)
  it('the same grain: the period itself', () => {
    expect(resolve(ys, all(10), 'year', cursorFromT('2016'))).toEqual({ i: 6, kind: 'at' })
  })
  it('a finer cursor: the period that holds it (a month on a yearly record, a day on a monthly one)', () => {
    expect(resolve(ys, all(10), 'year', cursorFromT('2016-07'))).toEqual({ i: 6, kind: 'at' })
    expect(resolve(months(2016, 1, 12), all(12), 'month', cursorFromT('2016-07-15'))).toEqual({ i: 6, kind: 'at' })
    expect(resolve(['2000-01-01', '2010-01-01', '2020-01-01'], all(3), 'decade', cursorFromT('2016-07'))).toEqual({ i: 1, kind: 'at' })
  })
  it('a coarser cursor: the first period inside it with a value, as the Map reads a year', () => {
    const ms = months(2016, 1, 12)
    expect(resolve(ms, all(12), 'month', cursorFromT('2016'))).toEqual({ i: 0, kind: 'at' })
    const has = [false, false, ...all(10)]
    expect(resolve(ms, has, 'month', cursorFromT('2016'))).toEqual({ i: 2, kind: 'at' })
  })
  it('a coarser cursor over a record that starts inside it: the record\'s first period in it', () => {
    expect(resolve(months(2016, 3, 10), all(10), 'month', cursorFromT('2016'))).toEqual({ i: 0, kind: 'at' })
  })
  it('a gap in the record: that period, with no value', () => {
    const has = all(10)
    has[6] = false
    expect(resolve(ys, has, 'year', cursorFromT('2016'))).toEqual({ i: 6, kind: 'gap' })
  })
  it('outside the record: its nearest end with a value', () => {
    expect(resolve(ys, all(10), 'year', cursorFromT('1990'))).toEqual({ i: 0, kind: 'first' })
    expect(resolve(ys, all(10), 'year', cursorFromT('2026-11'))).toEqual({ i: 9, kind: 'last' })
    const has = [...all(8), false, false]
    expect(resolve(ys, has, 'year', cursorFromT('2030'))).toEqual({ i: 7, kind: 'last' })
  })
  it('inside a record that is not on a complete grid but on none of its periods: the nearest period with a value', () => {
    const ps = ['2010-01-01', '2011-01-01', '2015-01-01', '2016-01-01']
    expect(resolve(ps, all(4), 'year', cursorFromT('2012'))).toEqual({ i: 1, kind: 'nearest' })
    expect(resolve(ps, all(4), 'year', cursorFromT('2014-06'))).toEqual({ i: 2, kind: 'nearest' })
  })
  it('nothing to stand on: no cursor, the all grain, an empty record or one without a value', () => {
    expect(resolve(ys, all(10), 'year', null)).toBeNull()
    expect(resolve(['2010-01-01'], [true], 'all', cursorFromT('2016'))).toBeNull()
    expect(resolve([], [], 'year', cursorFromT('2016'))).toBeNull()
    expect(resolve(ys, Array(10).fill(false), 'year', cursorFromT('2016'))).toBeNull()
  })
})

describe('moving the cursor on one chart', () => {
  const has = [true, false, true, true, false]
  it('a pointer stands on the nearest period with a value', () => {
    expect(nearestIndex([0, 10, 20, 30, 40], has, 9)).toBe(0)
    expect(nearestIndex([0, 10, 20, 30, 40], has, 12)).toBe(2)
    expect(nearestIndex([0, 10, 20, 30, 40], has, 99)).toBe(3)
    expect(nearestIndex([0, 10], [false, false], 5)).toBe(-1)
  })
  it('an arrow key steps over gaps and stays at either end', () => {
    expect(stepIndex(has, 0, 1)).toBe(2)
    expect(stepIndex(has, 3, 1)).toBe(3)
    expect(stepIndex(has, 2, -1)).toBe(0)
    expect(stepIndex(has, 0, -1)).toBe(0)
    expect(stepIndex(has, -1, 1)).toBe(0)
    expect(stepIndex(has, -1, -1)).toBe(3)
  })
  it('Home and End go to the first and last value', () => {
    expect(edgeIndex(has, 'first')).toBe(0)
    expect(edgeIndex(has, 'last')).toBe(3)
    expect(edgeIndex([false], 'last')).toBe(-1)
  })
})

describe('a series\' words at the cursor', () => {
  const c = cursorFromT('2016')!
  it('its value alone when its period is the cursor\'s', () => {
    expect(readout({ i: 6, kind: 'at' }, '2016-01-01', 'year', '26.1 °C', c)).toBe('26.1 °C')
  })
  it('its own period when that differs (a monthly record under a year, a year under a month)', () => {
    expect(readout({ i: 0, kind: 'at' }, '2016-01-01', 'month', '24.2 °C', c)).toBe('24.2 °C (2016-01)')
    expect(readout({ i: 6, kind: 'at' }, '2016-01-01', 'year', '26.1 °C', cursorFromT('2016-07')!)).toBe('26.1 °C (2016)')
  })
  it('a gap says so', () => {
    expect(readout({ i: 6, kind: 'gap' }, '2016-01-01', 'year', null, c)).toBe('no value')
    expect(readout({ i: 6, kind: 'gap' }, '2016-01-01', 'year', null, cursorFromT('2016-07')!)).toBe('no value (2016)')
  })
  it('the record\'s nearest end says which end it is, a nearest period that it is the nearest', () => {
    expect(readout({ i: 9, kind: 'last' }, '2019-01-01', 'year', '27.0 °C', cursorFromT('2026-11')!)).toBe("27.0 °C (2019, the record's last)")
    expect(readout({ i: 0, kind: 'first' }, '2010-01-01', 'year', '25.0 °C', cursorFromT('1990')!)).toBe("25.0 °C (2010, the record's first)")
    expect(readout({ i: 1, kind: 'nearest' }, '2011-01-01', 'year', 'No Stress 82%', cursorFromT('2012')!)).toBe('No Stress 82% (2011, the nearest)')
  })
  it('a value is said with its unit in the status package\'s number words', () => {
    expect(valueText(26.08, 1, '°C')).toBe('26.1 °C')
    expect(valueText(-0.5, 2, '')).toBe('−0.50')
    expect(valueText(null, 1, '°C')).toBeNull()
  })
})
