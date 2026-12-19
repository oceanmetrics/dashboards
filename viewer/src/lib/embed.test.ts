import { describe, expect, it } from 'vitest'
import { appHome, embedHash, parseEmbedHash } from './embed.ts'

describe('the embed hash', () => {
  it('names a card by place and indicator, split at the first bar', () => {
    expect(parseEmbedHash('#card=ONMS:CINMS|erddap:dhw_5km:CRW_SST:mean')).toEqual({
      place: 'ONMS:CINMS', indicator: 'erddap:dhw_5km:CRW_SST:mean', coll: null, method: null, depth: 'swim', vocab: 'onms', still: false,
    })
  })
  it('reads method, depth, vocabulary and collection, and drops what it does not know', () => {
    const s = parseEmbedHash('#card=MRGID:8371|sdg:ER_MRN_MPA&coll=mr_eez&method=names-pct&depth=dive&vocab=eov')
    expect(s).toMatchObject({ coll: 'mr_eez', method: 'names-pct', depth: 'dive', vocab: 'eov' })
    expect(parseEmbedHash('#card=A:1|b&method=anomaly&depth=deep&vocab=x')).toMatchObject({ method: null, depth: 'swim', vocab: 'onms' })
  })
  it('a hash without a card, or with half of one, is null', () => {
    expect(parseEmbedHash('')).toBeNull()
    expect(parseEmbedHash('#card=ONMS:CINMS')).toBeNull()
    expect(parseEmbedHash('#card=|x')).toBeNull()
    expect(parseEmbedHash('#card=a|')).toBeNull()
  })
  it('writes the hash back with only what differs', () => {
    expect(embedHash({ place: 'ONMS:CINMS', indicator: 'erddap:a:b:mean' })).toBe('card=ONMS:CINMS|erddap:a:b:mean')
    const s = { place: 'ONMS:A', indicator: 'i:1', method: 'values' as const, depth: 'skim' as const, vocab: 'names' as const }
    expect(embedHash(s)).toBe('card=ONMS:A|i:1&method=values&depth=skim&vocab=names')
    expect(parseEmbedHash('#' + embedHash(s))).toMatchObject(s)
  })
  it('fig=1 asks for a still figure, and is written back only when set', () => {
    expect(parseEmbedHash('#card=ONMS:A|i:1&fig=1')?.still).toBe(true)
    expect(embedHash({ place: 'ONMS:A', indicator: 'i:1', still: true })).toBe('card=ONMS:A|i:1&fig=1')
    expect(embedHash({ place: 'ONMS:A', indicator: 'i:1', still: false })).toBe('card=ONMS:A|i:1')
  })
  it('regression: an embed written before the one sanctuary collection names the same card (card=NMS:CINMS|…, coll=places)', () => {
    const s = parseEmbedHash('#card=NMS:CINMS|erddap:dhw_5km:CRW_SST:mean&coll=places&fig=1')
    expect(s).toMatchObject({ place: 'ONMS:CINMS', indicator: 'erddap:dhw_5km:CRW_SST:mean', coll: 'noaa_sanctuaries', still: true })
    expect(embedHash({ place: 'NMS:CINMS', indicator: 'erddap:a:b:mean', coll: 'places' })).toBe('card=ONMS:CINMS|erddap:a:b:mean&coll=noaa_sanctuaries')
    // an indicator id is never read as a place id, and other ids stay
    expect(parseEmbedHash('#card=MRGID:8371|NMS:x')).toMatchObject({ place: 'MRGID:8371', indicator: 'NMS:x' })
  })
  it('the app home is one folder up from the embed page, without query or hash', () => {
    expect(appHome('https://oceanmetrics.io/indicators/embed/?theme=dark#card=a|b')).toBe('https://oceanmetrics.io/indicators/')
    expect(appHome('http://localhost:5184/embed/')).toBe('http://localhost:5184/')
  })
})
