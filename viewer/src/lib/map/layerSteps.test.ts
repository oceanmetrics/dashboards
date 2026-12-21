import { describe, expect, it } from 'vitest'
import { toTimeAxis } from '@oceanmetrics/engine'
import { layerSteps, stepForm, stepT } from './layerSteps.ts'

// small synthetic axes as ERDDAP lists them: a daily record at noon with a missing day, a monthly record held at mid-month
// with a missing month, a yearly one, and a sub-daily one (two steps a day)
const DAILY = toTimeAxis(['2024-07-13', '2024-07-14', '2024-07-15', '2024-07-17'].map(d => `${d}T12:00:00Z`))
const MONTHLY = toTimeAxis(['2024-05-16', '2024-06-16', '2024-07-16', '2024-09-16'].map(d => `${d}T00:00:00Z`))
const YEARLY = toTimeAxis(['2021-07-01', '2022-07-01', '2023-07-01'].map(d => `${d}T00:00:00Z`))
const SIXHOURLY = toTimeAxis(['2024-07-14T18:00:00Z', '2024-07-15T00:00:00Z', '2024-07-15T06:00:00Z', '2024-07-15T12:00:00Z', '2024-07-16T00:00:00Z'])

describe('the layer\'s own steps (the Map\'s ◀ ▶ and Latest)', () => {
  it('a record is written by the day, the month or the year as its spacing goes (an 8-day record by the day)', () => {
    expect([1, 8, 30.4, 365].map(stepForm)).toEqual(['day', 'day', 'month', 'year'])
    expect(['day', 'month', 'year'].map(f => stepT('2024-07-16', f as 'day'))).toEqual(['2024-07-16', '2024-07', '2024'])
  })

  it('a day of a daily record: the step drawn is that day, and ◀ ▶ are the days either side the record holds (a missing day skipped)', () => {
    expect(layerSteps(DAILY, '2024-07-15')).toEqual({ day: '2024-07-15', t: '2024-07-15', prev: '2024-07-14', next: '2024-07-17', last: false, form: 'day', spacing: 'daily' })
  })

  it('the latest (null) is the record\'s last step: nothing after it', () => {
    expect(layerSteps(DAILY, null)).toMatchObject({ day: '2024-07-17', prev: '2024-07-15', next: null, last: true })
  })

  it('the first step has nothing before it', () => {
    expect(layerSteps(DAILY, '2024-07-13')).toMatchObject({ prev: null, next: '2024-07-14', last: false })
  })

  it('a month of a monthly record held at mid-month draws that month\'s step, and ◀ ▶ write months (a missing month skipped)', () => {
    expect(layerSteps(MONTHLY, '2024-07')).toEqual({ day: '2024-07-16', t: '2024-07', prev: '2024-06', next: '2024-09', last: false, form: 'month', spacing: 'monthly' })
  })

  it('regression: a month on a daily record draws its first day (an existing t=2024-07 link), and ▶ is the day after it', () => {
    const july = toTimeAxis(['2024-06-30', '2024-07-01', '2024-07-02'].map(d => `${d}T12:00:00Z`))
    expect(layerSteps(july, '2024-07')).toMatchObject({ day: '2024-07-01', prev: '2024-06-30', next: '2024-07-02' })
  })

  it('a yearly record writes years', () => {
    expect(layerSteps(YEARLY, '2022')).toMatchObject({ day: '2022-07-01', prev: '2021', next: '2023', form: 'year' })
  })

  it('two steps on one day are one move: ◀ ▶ go to the nearest step whose day differs', () => {
    expect(layerSteps(SIXHOURLY, '2024-07-15')).toMatchObject({ day: '2024-07-15', prev: '2024-07-14', next: '2024-07-16', form: 'day' })
  })

  it('a period past the record stands on its last step; not a date, or an empty axis, is null', () => {
    expect(layerSteps(DAILY, '2026-01-01')).toMatchObject({ day: '2024-07-17', last: true, next: null })
    expect(layerSteps(DAILY, 'soon')).toBeNull()
    expect(layerSteps(toTimeAxis([]), null)).toBeNull()
  })
})
