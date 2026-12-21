import { describe, expect, it } from 'vitest'
import { pickStep as enginePick, toTimeAxis } from '@oceanmetrics/engine'
import { axisWindow, periodDays, periodOf, stepWindow } from './gridStep.ts'

// the step a period draws is `@oceanmetrics/engine`'s `pickStep` since engine 0.2.0 (this file held the viewer's own until then):
// the cases below are the viewer's, held to the engine's rule on the server's instants as given
const pickStep = (steps: readonly string[], t: string) => (steps.length ? enginePick(toTimeAxis(steps), t) : null)

describe('the step a period draws', () => {
  // the monthly MUR record as the server holds it: mid-month instants, and no December 2025
  const MONTHLY = ['2025-10-16', '2025-11-16', '2026-01-16', '2026-02-16', '2026-03-16', '2026-04-16'].map(d => `${d}T00:00:00Z`)
  const DAILY = ['2026-12-14', '2026-12-15', '2026-12-16'].map(d => `${d}T12:00:00Z`)
  const EIGHT = ['2026-06-02', '2026-06-10', '2026-06-18'].map(d => `${d}T00:00:00Z`)

  it('a date stands for its month on a record held by the month, else for itself', () => {
    expect([periodOf('2026-03-01', true), periodOf('2026-03-01', false), periodOf('2026-03-01T12:00:00Z', false)]).toEqual(['2026-03', '2026-03-01', '2026-03-01'])
  })

  it('a period runs from its first day to its last: a year, a month (February by its year), a day', () => {
    expect(['2026', '2026-02', '2024-02', '2026-12', '2026-03-16'].map(periodDays)).toEqual([
      ['2026-01-01', '2026-12-31'], ['2026-02-01', '2026-02-28'], ['2024-02-01', '2024-02-29'], ['2026-12-01', '2026-12-31'], ['2026-03-16', '2026-03-16']])
    expect(periodDays('March')).toBeNull()
  })

  it('reads the time axis from the month before the period to the month after it, in whole months', () => {
    expect(stepWindow('2026-03')).toEqual(['2026-02-01', '2026-04-30'])
    expect(stepWindow('2026-01')).toEqual(['2025-12-01', '2026-02-28'])
    expect(stepWindow('2026')).toEqual(['2025-12-01', '2027-01-31'])
    expect(stepWindow('x')).toBeNull()
  })

  it('every day of a month reads the same stretch, so a step by day asks for the axis once a month and not once a step', () => {
    expect(['2026-12-01', '2026-12-17', '2026-12-31'].map((d) => stepWindow(d))).toEqual([
      ['2026-11-01', '2027-01-31'], ['2026-11-01', '2027-01-31'], ['2026-11-01', '2027-01-31']])
  })

  it('the stretch of a month the record skips holds the step either side of it', () => {
    const [lo, hi] = stepWindow('2025-12')!
    const read = MONTHLY.filter((s) => s.slice(0, 10) >= lo && s.slice(0, 10) <= hi)
    expect(read).toEqual(['2025-11-16T00:00:00Z', '2026-01-16T00:00:00Z'])
    expect(pickStep(read, '2025-12')?.day).toBe('2025-11-16')
  })

  it('regression: March on a record held at mid-month draws March, not the February step that is nearer its first day', () => {
    // the first of March at noon is 13.5 days after 16 Feb and 14.5 before 16 Mar: ERDDAP's nearest step was February
    expect(pickStep(MONTHLY, '2026-03')).toMatchObject({ day: '2026-03-16', at: '2026-03-16T00:00:00Z', inPeriod: true })
    expect(pickStep([...MONTHLY].reverse(), '2026-02')).toMatchObject({ day: '2026-02-16', at: '2026-02-16T00:00:00Z', inPeriod: true })
  })

  it('a month the record skips draws the step nearest its first day, and says it is not in the period', () => {
    expect(pickStep(MONTHLY, '2025-12')).toMatchObject({ day: '2025-11-16', at: '2025-11-16T00:00:00Z', inPeriod: false })
  })

  it('a day draws its own step at the hour the server holds it; a day between steps draws the nearest', () => {
    expect(pickStep(DAILY, '2026-12-15')).toMatchObject({ day: '2026-12-15', at: '2026-12-15T12:00:00Z', inPeriod: true })
    expect(pickStep(EIGHT, '2026-06-13')).toMatchObject({ day: '2026-06-10', at: '2026-06-10T00:00:00Z', inPeriod: false })
    expect(pickStep([], '2026-12-15')).toBeNull()
    expect(pickStep(DAILY, 'soon')).toBeNull()
  })

  it('the stretch read is kept inside the record: an end past it is the record\'s own last (or first) instant, a day inside the whole day', () => {
    const extent = { start: '1985-04-01T12:00:00Z', end: '2026-12-19T12:00:00Z' }
    expect(axisWindow('2024-07-15', extent)).toEqual({ from: '2024-06-01T00:00:00Z', to: '2024-08-31T23:59:59Z' })
    expect(axisWindow('2026-12-01', extent)).toEqual({ from: '2026-11-01T00:00:00Z', to: '2026-12-19T12:00:00Z' })
    expect(axisWindow('1985-04', extent)).toEqual({ from: '1985-04-01T12:00:00Z', to: '1985-05-31T23:59:59Z' })
    expect(axisWindow('June', extent)).toBeNull()
  })
})
