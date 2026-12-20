import { describe, expect, it } from 'vitest'
import { carryOver, DEFAULT_STATE, parseHash, placeHref, serializeHash } from './hash.ts'
import { stepHref, TOURS, tourAt } from './tour.ts'

describe('the tour for meetings', () => {
  const meeting = TOURS.meeting
  it('the link to start is the tour key alone: its first step is the default Matrix', () => {
    expect(meeting.steps[0].hash).toBe('')
    expect(stepHref('meeting', 1)).toBe('#tour=meeting:1')
    const s = parseHash('#tour=meeting:1')
    expect([s.view, s.tour]).toEqual(['matrix', 'meeting:1'])
  })
  it('a short list: every step is a view of its own, and its href round trips through the hash with the tour key last', () => {
    expect(meeting.steps.length).toBeGreaterThanOrEqual(4)
    expect(meeting.steps.length).toBeLessThanOrEqual(8)
    const views = meeting.steps.map((_, i) => {
      const h = stepHref('meeting', i + 1)
      const s = parseHash(h)
      expect(s.tour).toBe(`meeting:${i + 1}`)
      expect(serializeHash(s).endsWith(`tour=meeting:${i + 1}`)).toBe(true)
      expect(parseHash('#' + serializeHash(s))).toEqual(s)
      return [s.view, s.place, s.cell?.place ?? null, s.layer]
    })
    expect(views).toEqual([
      ['matrix', null, null, null], ['matrix', null, 'ONMS:FKNMS', null], ['place', 'ONMS:FKNMS', null, null],
      ['map', null, null, null], ['map', 'ONMS:FKNMS', null, 'cmems:cmems_mod_glo_phy_my_0.083deg_P1M-m:thetao'], ['report', null, null, null],
    ])
  })
  it('tourAt reads the key: the tour, its step and how many; an unknown tour or a step out of range is none', () => {
    const at = tourAt('meeting:3')
    expect([at?.id, at?.step, at?.n, at?.tour.title]).toEqual(['meeting', 3, meeting.steps.length, meeting.title])
    expect(tourAt('meeting:0')).toBeNull()
    expect(tourAt(`meeting:${meeting.steps.length + 1}`)).toBeNull()
    expect(tourAt('nope:1')).toBeNull()
    expect(tourAt(null)).toBeNull()
    expect(stepHref('meeting', 99)).toBe('#')
  })
  it('a malformed key is dropped from the hash', () => {
    expect(parseHash('#tour=Meeting 1').tour).toBeNull()
    expect(serializeHash(parseHash('#view=map&tour=x'))).toBe('view=map')
  })
  it('every link of the app carries the tour, so a presenter can click around and go on', () => {
    const on = { ...DEFAULT_STATE, tour: 'meeting:2' }
    expect(carryOver({ ...DEFAULT_STATE, view: 'map' }, on).tour).toBe('meeting:2')
    expect(placeHref(on, 'ONMS:CINMS')).toBe('#view=place&place=ONMS:CINMS&tour=meeting:2')
    expect(serializeHash({ ...on, tour: null })).toBe('')
  })
})
