import { describe, expect, it } from 'vitest'
import { DEFAULT_SPEC } from './spec.ts'
import type { ReportSpec } from './spec.ts'
import { watchHref, watchPlaceHref } from './watch.ts'

const spec = (p: Partial<Pick<ReportSpec, 'places' | 'indicators' | 'title'>>): ReportSpec => ({ ...DEFAULT_SPEC, ...p })
const q = (h: string) => Object.fromEntries(new URL(h).searchParams)

describe('watchHref', () => {
  it('the default selection names the sanctuaries explicitly, with the report title', () => {
    const h = watchHref(spec({ title: 'Sanctuary condition' }))
    expect(h).toBe('https://oceanmetrics.io/alerts/?pi=coll%3Anoaa_sanctuaries&title=Sanctuary+condition')
  })
  it('rules with excludes and indicator rules carry pi px ii ix, URL-encoded, and no layout or style keys', () => {
    const h = watchHref({
      ...DEFAULT_SPEC, layout: 'scorecard', title: 'Climate & heat',
      places: { include: ['coll:noaa_sanctuaries', 'set:west'], exclude: ['ONMS:FKNMS'], context: false },
      indicators: { include: ['cat:temperature', 'series:sst:*'], exclude: ['sst_x'] },
    })
    expect(q(h)).toEqual({ pi: 'coll:noaa_sanctuaries,set:west', px: 'ONMS:FKNMS', ii: 'cat:temperature,series:sst:*', ix: 'sst_x', title: 'Climate & heat' })
    expect(h).toContain('title=Climate+%26+heat')
    expect(h).not.toContain('layout')
  })
  it('one place id and nothing else is place=<id>', () => {
    expect(watchHref(spec({ places: { include: ['ONMS:CINMS'], exclude: [], context: false } }))).toBe('https://oceanmetrics.io/alerts/?place=ONMS%3ACINMS')
    // not when an indicator rule, an exclude, a group or several ids make it a rule
    expect(q(watchHref(spec({ places: { include: ['ONMS:CINMS'], exclude: [], context: false }, indicators: { include: ['all'], exclude: [] } })))).toEqual({ pi: 'ONMS:CINMS', ii: 'all' })
    expect(q(watchHref(spec({ places: { include: ['ONMS:CINMS', 'ONMS:FKNMS'], exclude: [], context: false } })))).toEqual({ pi: 'ONMS:CINMS,ONMS:FKNMS' })
    expect(q(watchHref(spec({ places: { include: ['coll:noaa_sanctuaries'], exclude: [], context: false } })))).toEqual({ pi: 'coll:noaa_sanctuaries' })
  })
  it('regression: a report or a place under its old names is watched under the new ones (the form and the Worker read either)', () => {
    // the one sanctuary collection: a state in the names of a catalog from before the cut, or a stored spec
    const old = spec({ places: { include: ['coll:places', 'set:west'], exclude: ['NMS:FKNMS'], context: false } })
    expect(q(watchHref(old))).toEqual({ pi: 'coll:noaa_sanctuaries,set:west', px: 'ONMS:FKNMS' })
    expect(q(watchHref(spec({ places: { include: ['coll:places'], exclude: [], context: false } })))).toEqual({ pi: 'coll:noaa_sanctuaries' })
    expect(watchHref(spec({ places: { include: ['NMS:CINMS'], exclude: [], context: false } }))).toBe('https://oceanmetrics.io/alerts/?place=ONMS%3ACINMS')
    expect(watchPlaceHref('NMS:CINMS')).toBe('https://oceanmetrics.io/alerts/?place=ONMS%3ACINMS')
  })
  it('a place page links its own id, named', () => {
    expect(watchPlaceHref('ONMS:CINMS')).toBe('https://oceanmetrics.io/alerts/?place=ONMS%3ACINMS')
    expect(q(watchPlaceHref('ONMS:CINMS', 'Channel Islands'))).toEqual({ place: 'ONMS:CINMS', title: 'Channel Islands' })
  })
})
