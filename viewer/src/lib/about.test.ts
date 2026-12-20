import { describe, expect, it } from 'vitest'
import { ABOUT_KEY, ABOUT_LINE, ABOUT_TITLE, PLACES_HREF, aboutDismissed, setAboutDismissed } from './about.ts'

const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } }

describe('the definition at the top of Dashboards', () => {
  it('says what the app does and links the Places app', () => {
    expect(ABOUT_TITLE).toBe('Dashboards')
    expect(ABOUT_LINE).toMatch(/^Choose places and metrics once/)
    expect(ABOUT_LINE).toContain('It is not an indicator in the sense of a vetted measure')
    expect(PLACES_HREF).toBe('https://oceanmetrics.io/places/')
  })
  it('shows on a first visit, is remembered once dismissed, and comes back when asked', () => {
    const s = memory()
    expect(aboutDismissed(s)).toBe(false)
    setAboutDismissed(true, s)
    expect(s.getItem(ABOUT_KEY)).toBe('hidden')
    expect(aboutDismissed(s)).toBe(true)
    setAboutDismissed(false, s)
    expect(aboutDismissed(s)).toBe(false)
  })
  it('a blocked store never throws: the definition just shows', () => {
    const blocked = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('denied') }, removeItem: () => { throw new Error('denied') } }
    expect(aboutDismissed(blocked)).toBe(false)
    expect(() => setAboutDismissed(true, blocked)).not.toThrow()
    expect(aboutDismissed(null)).toBe(false)
  })
})
