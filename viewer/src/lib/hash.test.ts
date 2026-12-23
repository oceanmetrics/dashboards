import { describe, expect, it } from 'vitest'
import { carryOver, DEFAULT_STATE, groupHref, historyStep, mapHref, mapToMatrixHref, matrixHref, matrixToMapHref, placeToMapHref, parseHash, placeHref, reportHref, scaleFor, serializeHash } from './hash.ts'
import { DEFAULT_SPEC } from '../../../src/report/spec.ts'
import type { ReportSpec } from '../../../src/report/spec.ts'
import type { ViewState } from './hash.ts'

/** a state whose selection is the given rules (everything else the default) */
const sel = (pi?: string[], ii?: string[], px: string[] = [], ix: string[] = []): ReportSpec => ({
  ...DEFAULT_SPEC,
  places: { include: pi ?? DEFAULT_SPEC.places.include, exclude: px, context: false },
  indicators: { include: ii ?? DEFAULT_SPEC.indicators.include, exclude: ix },
})
const st = (o: Partial<ViewState> & { pi?: string[]; ii?: string[]; px?: string[]; ix?: string[] } = {}): ViewState => {
  const { pi, ii, px, ix, ...rest } = o
  return { ...DEFAULT_STATE, ...rest, spec: pi || ii || px || ix ? sel(pi, ii, px, ix) : (rest.spec ?? DEFAULT_SPEC) }
}
const from = { vocab: 'onms' as const, depth: 'swim' as const, axes: 'indicators' as const, showEmpty: false, spec: DEFAULT_SPEC, method: null }

describe('the hash is the view state', () => {
  it('an empty hash is the default state', () => {
    expect(parseHash('')).toEqual(DEFAULT_STATE)
    expect(parseHash('#')).toEqual(DEFAULT_STATE)
  })
  it('the default state serializes to nothing', () => {
    expect(serializeHash(DEFAULT_STATE)).toBe('')
  })
  it('the default selection is the sanctuaries and each series lead, written as nothing', () => {
    expect(DEFAULT_STATE.spec.places).toEqual({ include: ['coll:noaa_sanctuaries'], exclude: [], context: false })
    expect(DEFAULT_STATE.spec.indicators).toEqual({ include: ['*'], exclude: [] })
  })
  it('serializes only what differs from the default, in a fixed key order', () => {
    const s = st({ pi: ['coll:noaa_sanctuaries', 'coll:mr_eez'], ii: ['all'], q: 'florida keys', vocab: 'eov', depth: 'dive', cell: { place: 'ONMS:FKNMS', indicator: 'erddap:dhw_5km:CRW_SST:mean' } })
    expect(serializeHash(s)).toBe('pi=coll:noaa_sanctuaries,coll:mr_eez&ii=all&q=florida%20keys&vocab=eov&depth=dive&cell=ONMS:FKNMS|erddap:dhw_5km:CRW_SST:mean')
  })
  it('round-trips a full state', () => {
    const s = st({ pi: ['coll:mr_eez', 'set:political'], px: ['MRGID:1'], ii: ['*', 'sdg:ER_MRN_MPA'], ix: ['erddap:dhw_5km:CRW_SST:mean'], q: 'a&b=c, d', vocab: 'names', depth: 'skim', cell: { place: 'MRGID:8371', indicator: 'sdg:ER_MRN_MPA' } })
    expect(parseHash('#' + serializeHash(s))).toEqual(s)
  })
  it('round-trips each default-differing key on its own', () => {
    for (const s of [
      st({ vocab: 'eov' }), st({ ii: ['all'] }), st({ depth: 'dive' }), st({ q: 'ré' }), st({ pi: ['coll:noaa_nerrs'] }),
      st({ px: ['ONMS:TBNMS'] }), st({ ix: ['sdg:x'] }), st({ axes: 'places' }), st({ showEmpty: true }),
    ]) expect(parseHash(serializeHash(s))).toEqual(s)
  })
  it('an unknown vocab, depth or a malformed cell falls back to the default', () => {
    const s = parseHash('#vocab=bogus&depth=deep&cell=justaplace')
    expect(s).toEqual(DEFAULT_STATE)
    expect(parseHash('#cell=|ind').cell).toBeNull()
  })
  it('the selection is written in every view that has one: Matrix, Map, Report and Place', () => {
    const pi = ['coll:noaa_nerrs'], ii = ['cat:water-quality']
    expect(serializeHash(st({ pi, ii }))).toBe('pi=coll:noaa_nerrs&ii=cat:water-quality')
    expect(serializeHash(st({ view: 'map', ind: 'a:b', pi, ii }))).toBe('view=map&ind=a:b&pi=coll:noaa_nerrs&ii=cat:water-quality')
    expect(serializeHash(st({ view: 'report', pi, ii }))).toBe('view=report&pi=coll:noaa_nerrs&ii=cat:water-quality')
    expect(serializeHash(st({ view: 'place', place: 'ONMS:A', pi, ii }))).toBe('view=place&place=ONMS:A&pi=coll:noaa_nerrs&ii=cat:water-quality')
  })
  it('a selection written in one view is read back unchanged in another', () => {
    const base = st({ pi: ['set:political', 'ONMS:CINMS'], px: ['MRGID:2'], ii: ['*', 'series:obis-all:*'], ix: ['obis:records'] })
    for (const view of ['matrix', 'map', 'report', 'place'] as const) {
      const s = { ...base, view, place: view === 'place' ? 'ONMS:CINMS' : null }
      const back = parseHash('#' + serializeHash(s))
      expect(back.spec.places).toEqual(base.spec.places)
      expect(back.spec.indicators).toEqual(base.spec.indicators)
    }
  })
  it('the Report\'s own keys are not read outside the Report view', () => {
    expect(parseHash('#view=map&layout=scorecard&title=x').spec).toEqual(DEFAULT_SPEC)
    expect(parseHash('#layout=scorecard&status=values').spec).toEqual(DEFAULT_SPEC)
  })
})

describe('old links read as the same selection (migration on parse)', () => {
  const places = (h: string) => parseHash('#' + h).spec.places
  const inds = (h: string) => parseHash('#' + h).spec.indicators
  it('colls=a,b is pi=coll:a,coll:b; a set: entry stays set:', () => {
    expect(places('colls=places,mr_eez').include).toEqual(['coll:noaa_sanctuaries', 'coll:mr_eez'])
    expect(places('colls=set:political,places').include).toEqual(['set:political', 'coll:noaa_sanctuaries'])
    expect(serializeHash(parseHash('#colls=places,mr_eez&vocab=eov'))).toBe('pi=coll:noaa_sanctuaries,coll:mr_eez&vocab=eov')
  })
  it('xp is px and xi is ix', () => {
    const s = parseHash('#colls=places&xp=NMS:TBNMS,NMS:LONMS&xi=sdg:ER_MRN_MPA')
    expect(s.spec.places).toEqual({ include: ['coll:noaa_sanctuaries'], exclude: ['ONMS:TBNMS', 'ONMS:LONMS'], context: false })
    expect(s.spec.indicators).toEqual({ include: ['*'], exclude: ['sdg:ER_MRN_MPA'] })
    expect(serializeHash(s)).toBe('px=ONMS:TBNMS,ONMS:LONMS&ix=sdg:ER_MRN_MPA')
  })
  it('ai is appended to ii, keeping the leads (*)', () => {
    expect(inds('ai=erddap:dhw_5km:CRW_DHW:mean,sdg:x').include).toEqual(['*', 'erddap:dhw_5km:CRW_DHW:mean', 'sdg:x'])
    expect(serializeHash(parseHash('#ai=erddap:dhw_5km:CRW_DHW:mean'))).toBe('ii=*,erddap:dhw_5km:CRW_DHW:mean')
  })
  it('leads=0 is ii=all', () => {
    expect(inds('leads=0').include).toEqual(['all'])
    expect(serializeHash(parseHash('#colls=places,mr_eez&vocab=eov&leads=0&depth=dive'))).toBe('pi=coll:noaa_sanctuaries,coll:mr_eez&ii=all&vocab=eov&depth=dive')
  })
  it('an old Matrix link opens on the same places and indicators, then writes only the new keys', () => {
    const old = 'colls=places,mr_eez&q=florida&vocab=eov&leads=0&depth=dive&cell=NMS:FKNMS|erddap:dhw_5km:CRW_SST:mean&axes=p&empty=1&xp=NMS:TBNMS&xi=sdg:x'
    const s = parseHash('#' + old)
    expect(s.view).toBe('matrix')
    expect(s.spec.places).toEqual({ include: ['coll:noaa_sanctuaries', 'coll:mr_eez'], exclude: ['ONMS:TBNMS'], context: false })
    expect(s.spec.indicators).toEqual({ include: ['all'], exclude: ['sdg:x'] })
    expect([s.q, s.vocab, s.depth, s.axes, s.showEmpty, s.cell]).toEqual(['florida', 'eov', 'dive', 'places', true, { place: 'ONMS:FKNMS', indicator: 'erddap:dhw_5km:CRW_SST:mean' }])
    expect(serializeHash(s)).toBe('pi=coll:noaa_sanctuaries,coll:mr_eez&px=ONMS:TBNMS&ii=all&ix=sdg:x&q=florida&vocab=eov&depth=dive&cell=ONMS:FKNMS|erddap:dhw_5km:CRW_SST:mean&axes=p&empty=1')
  })
  it('a Map link\'s coll=<group> is pi=coll:<group>; its indicator joins ii (the indicator the link opened on)', () => {
    const s = parseHash('#view=map&ind=obis:species&coll=mr_eez&grain=decade')
    expect(s.view).toBe('map')
    expect(s.spec.places.include).toEqual(['coll:mr_eez'])
    expect(s.spec.indicators.include).toEqual(['*', 'obis:species'])
    expect(s.ind).toBe('obis:species')
    expect(serializeHash(s)).toBe('view=map&ind=obis:species&pi=coll:mr_eez&ii=*,obis:species&grain=decade')
  })
  it('a Map link\'s coll=set:political is pi=set:political, and a values collection slug still resolves as a group rule', () => {
    expect(parseHash('#view=map&ind=obis:species&coll=set:political&grain=decade').spec.places.include).toEqual(['set:political'])
    expect(parseHash('#view=map&ind=a:b&coll=places').spec.places.include).toEqual(['coll:noaa_sanctuaries'])
  })
  it('a Map link of the Place view\'s time (place=, color=, t=) keeps them; its coll is gone from the state', () => {
    const s = parseHash('#view=map&ind=sdg:x&coll=mr_eez&place=MRGID:8371&color=value')
    expect([s.coll, s.place, s.color]).toEqual([null, 'MRGID:8371', 'value'])
    expect(serializeHash(s)).toBe('view=map&ind=sdg:x&pi=coll:mr_eez&ii=*,sdg:x&place=MRGID:8371&color=value')
  })
  it('an old Report link keeps its rules; pi=* still means every place', () => {
    const s = parseHash('#view=report&pi=*&layout=scorecard')
    expect(s.spec.places.include).toEqual(['*'])
    expect(serializeHash(s)).toBe('view=report&pi=*&layout=scorecard')
    const named = parseHash('#view=report&pi=coll:places&layout=scorecard')
    expect(named.spec.places.include).toEqual(['coll:noaa_sanctuaries'])
    expect(serializeHash(named)).toBe('view=report&layout=scorecard')
  })
  it('a link with both the old and the new keys keeps the new ones', () => {
    expect(parseHash('#colls=places&pi=coll:noaa_nerrs').spec.places.include).toEqual(['coll:noaa_nerrs'])
    expect(parseHash('#xp=a:b&px=c:d').spec.places.exclude).toEqual(['c:d', 'a:b'])
  })
  it('regression: the real old permalinks of keys.mjs, shoot.mjs and the README open on the same places and indicators', () => {
    const cases: [string, string[], string[], string[]][] = [
      // [old hash, place include, place exclude, indicator include]
      ['axes=p', ['coll:noaa_sanctuaries'], [], ['*']],
      ['colls=noaa_nerrs,places', ['coll:noaa_nerrs', 'coll:noaa_sanctuaries'], [], ['*']],
      ['colls=set:political&axes=p', ['set:political'], [], ['*']],
      ['xp=NMS:NMSAS,NMS:FKNMS&xi=erddap:IMERG_monthly_global_precip:precipitation:mean', ['coll:noaa_sanctuaries'], ['ONMS:NMSAS', 'ONMS:FKNMS'], ['*']],
      ['cell=NERRS:WEL|sdg:ER_MRN_MPA&colls=places,noaa_nerrs&empty=1', ['coll:noaa_sanctuaries', 'coll:noaa_nerrs'], [], ['*']],
      ['view=map&ind=erddap:dhw_5km:CRW_SST:mean&coll=places', ['coll:noaa_sanctuaries'], [], ['*', 'erddap:dhw_5km:CRW_SST:mean']],
      ['view=map&ind=obis:species&coll=mr_eez', ['coll:mr_eez'], [], ['*', 'obis:species']],
      ['view=map&ind=erddap:IMERG_monthly_global_precip:precipitation:mean&coll=noaa_nerrs&place=NERRS:WEL', ['coll:noaa_nerrs'], [], ['*', 'erddap:IMERG_monthly_global_precip:precipitation:mean']],
      ['view=map&ind=obis:species:fish&coll=mr_eez&grain=decade&t=2010', ['coll:mr_eez'], [], ['*', 'obis:species:fish']],
      ['view=report&pi=coll:places&layout=scorecard&title=Sanctuary%20condition', ['coll:noaa_sanctuaries'], [], ['*']],
      ['view=report&pi=NMS:CINMS&title=One%20sanctuary%3A%20Channel%20Islands', ['ONMS:CINMS'], [], ['*']],
    ]
    for (const [h, pi, px, ii] of cases) {
      const s = parseHash('#' + h)
      expect([h, s.spec.places.include, s.spec.places.exclude, s.spec.indicators.include]).toEqual([h, pi, px, ii])
      // and the next write is stable: the new keys alone read back to the same state
      expect(parseHash('#' + serializeHash(s))).toEqual(s)
    }
  })
})

describe('the Place view hash', () => {
  const place = st({ view: 'place', place: 'ONMS:FKNMS', coll: 'noaa_sanctuaries', vocab: 'eov', depth: 'dive', method: 'names-pct', ind: 'erddap:dhw_5km:CRW_SST:mean' })
  it('writes view first, then place, coll, the selection, the shared keys, method and ind', () => {
    expect(serializeHash(place)).toBe('view=place&place=ONMS:FKNMS&coll=noaa_sanctuaries&vocab=eov&depth=dive&method=names-pct&ind=erddap:dhw_5km:CRW_SST:mean')
    expect(serializeHash({ ...place, spec: sel(['coll:mr_eez'], ['all']) })).toBe('view=place&place=ONMS:FKNMS&coll=noaa_sanctuaries&pi=coll:mr_eez&ii=all&vocab=eov&depth=dive&method=names-pct&ind=erddap:dhw_5km:CRW_SST:mean')
  })
  it('round-trips, and leaves the defaults out', () => {
    expect(parseHash('#' + serializeHash(place))).toEqual(place)
    const bare = st({ view: 'place', place: 'MRGID:8371' })
    expect(serializeHash(bare)).toBe('view=place&place=MRGID:8371')
    expect(parseHash('#view=place&place=MRGID:8371')).toEqual(bare)
  })
  it('a Place view without a place is the matrix, and an unknown method is no override', () => {
    expect(parseHash('#view=place').view).toBe('matrix')
    expect(parseHash('#view=place&place=ONMS:CINMS&method=anomaly').method).toBeNull()
    expect(parseHash('#view=bogus&place=ONMS:CINMS').view).toBe('matrix')
  })
  it('the Matrix keys do not leak into a Place hash, nor the Place keys into a Matrix hash', () => {
    expect(serializeHash({ ...place, q: 'x', cell: { place: 'a:b', indicator: 'c:d' } })).toBe(serializeHash(place))
    expect(serializeHash({ ...DEFAULT_STATE, place: 'ONMS:FKNMS', method: 'values', ind: 'x:y' })).toBe('')
  })
  it('placeHref carries the selection, the vocabulary, the detail level and the method into the place', () => {
    expect(placeHref({ ...from, vocab: 'names' }, 'ONMS:CINMS', 'noaa_sanctuaries')).toBe('#view=place&place=ONMS:CINMS&coll=noaa_sanctuaries&vocab=names')
    expect(placeHref({ ...from, depth: 'dive', method: 'values' }, 'ONMS:CINMS', null, 'sdg:ER_MRN_MPA')).toBe('#view=place&place=ONMS:CINMS&depth=dive&method=values&ind=sdg:ER_MRN_MPA')
    expect(placeHref({ ...from, spec: sel(['coll:mr_eez'], ['all'], [], ['sdg:x']), axes: 'places' }, 'MRGID:8371', 'mr_eez'))
      .toBe('#view=place&place=MRGID:8371&coll=mr_eez&pi=coll:mr_eez&ii=all&ix=sdg:x&axes=p')
  })
  it('matrixHref restores the matrix state it came from with the selection of the Place view, else the Matrix of that selection', () => {
    const came = st({ pi: ['coll:mr_eez'], q: 'dutch', vocab: 'names', ii: ['all'] })
    expect(matrixHref(came, { ...from, vocab: 'names', spec: came.spec })).toBe('#pi=coll:mr_eez&ii=all&q=dutch&vocab=names')
    // the selection changed while in the Place view: the Matrix follows
    expect(matrixHref(came, { ...from, vocab: 'names', spec: sel(['coll:noaa_nerrs'], ['all']) })).toBe('#pi=coll:noaa_nerrs&ii=all&q=dutch&vocab=names')
    expect(matrixHref(null, { ...from, vocab: 'eov', depth: 'dive', spec: sel(['coll:mr_eez']) })).toBe('#pi=coll:mr_eez&vocab=eov&depth=dive')
    expect(matrixHref(place, from)).toBe('#')
  })
  it('groupHref opens the Matrix on one place group, keeping the indicators, vocabulary and detail it is shown in', () => {
    expect(groupHref({ ...from, vocab: 'eov', depth: 'dive' }, 'mr_eez')).toBe('#pi=coll:mr_eez&vocab=eov&depth=dive')
    expect(groupHref(from, 'noaa_sanctuaries')).toBe('#')
    expect(groupHref(from, 'places')).toBe('#')                  // a catalog that still calls the group `places`: the same default
    expect(groupHref({ ...from, spec: sel(['coll:noaa_sanctuaries'], ['all'], ['ONMS:A']) }, 'set:political')).toBe('#pi=set:political&ii=all')
  })
  it('matrixHref with a cell reopens the drawer on it, from the state it came from or from a cold permalink', () => {
    const cell = { place: 'ONMS:CINMS', indicator: 'erddap:dhw_5km:CRW_SST:mean' }
    const came = st({ pi: ['coll:mr_eez'], axes: 'places' })
    expect(matrixHref(came, { ...from, axes: 'places', spec: came.spec }, cell)).toBe('#pi=coll:mr_eez&cell=ONMS:CINMS|erddap:dhw_5km:CRW_SST:mean&axes=p')
    expect(matrixHref(null, from, cell)).toBe('#cell=ONMS:CINMS|erddap:dhw_5km:CRW_SST:mean')
  })
})

describe('the Matrix edit keys (flip, show empty)', () => {
  it('writes the selection, then axes and empty, and round-trips them', () => {
    const s = st({ pi: ['coll:noaa_nerrs'], px: ['ONMS:TBNMS', 'ONMS:LONMS'], ix: ['sdg:ER_MRN_MPA'], ii: ['*', 'erddap:dhw_5km:CRW_DHW:mean'], axes: 'places', showEmpty: true })
    expect(serializeHash(s)).toBe('pi=coll:noaa_nerrs&px=ONMS:TBNMS,ONMS:LONMS&ii=*,erddap:dhw_5km:CRW_DHW:mean&ix=sdg:ER_MRN_MPA&axes=p&empty=1')
    expect(parseHash('#' + serializeHash(s))).toEqual(s)
  })
  it('indicators in rows is the default and leaves axes out; an unknown axes value is the default', () => {
    expect(DEFAULT_STATE.axes).toBe('indicators')
    expect(serializeHash(st({ axes: 'indicators' }))).toBe('')
    expect(parseHash('#axes=sideways').axes).toBe('indicators')
    expect(parseHash('#axes=p').axes).toBe('places')
  })
  it('the old axes=t (the flipped matrix) reads as the default and is dropped on the next write', () => {
    const old = parseHash('#colls=places&axes=t&xp=NMS:TBNMS')
    expect(old.axes).toBe('indicators')
    expect(serializeHash(old)).toBe('px=ONMS:TBNMS')
  })
  it('empty=1 shows the indicators without values; it is absent by default and for any other value', () => {
    expect(parseHash('#empty=1').showEmpty).toBe(true)
    expect(parseHash('#empty=0').showEmpty).toBe(false)
    expect(parseHash('').showEmpty).toBe(false)
    expect(serializeHash(st({ showEmpty: false }))).toBe('')
  })
  it('axes and empty are shared: the Map, Report and Place views carry them', () => {
    expect(serializeHash(st({ view: 'map', ind: 'x:y', axes: 'places', showEmpty: true }))).toBe('view=map&ind=x:y&axes=p&empty=1')
    expect(serializeHash(st({ view: 'report', axes: 'places' }))).toBe('view=report&axes=p')
    expect(serializeHash(st({ view: 'place', place: 'ONMS:A', axes: 'places' }))).toBe('view=place&place=ONMS:A&axes=p')
    expect(parseHash('#view=report&axes=p').axes).toBe('places')
  })
  it('the page and the unfolded series: written after the cell, read back; page 1 and none are left out', () => {
    const s = st({ cell: { place: 'ONMS:A', indicator: 'x:y' }, page: 3, unfold: ['obis-fish', 'obis-all'], ps: undefined } as Partial<ViewState>)
    expect(serializeHash(s)).toBe('cell=ONMS:A|x:y&page=3&unfold=obis-fish,obis-all')
    expect(parseHash('#' + serializeHash(s))).toEqual(s)
    expect(serializeHash(st({ page: 1, unfold: [] }))).toBe('')
  })
  it('a page that is not a whole number is page 1; an unfold list drops blanks and repeats', () => {
    expect(parseHash('#page=two').page).toBe(1)
    expect(parseHash('#page=0').page).toBe(1)
    expect(parseHash('#page=-2').page).toBe(1)
    expect(parseHash('#unfold=obis-fish,,obis-fish').unfold).toEqual(['obis-fish'])
  })
  it('the sort select writes the order keys: ps=below, is=series', () => {
    const s = parseHash('#ps=below&is=series&page=2')
    expect([s.spec.order.places.sort, s.spec.order.indicators.sort, s.page]).toEqual(['below', 'series', 2])
    expect(serializeHash(s)).toBe('ps=below&is=series&page=2')
  })
  it('the page and the unfolded series are the Matrix\'s: no other view reads or writes them', () => {
    expect(parseHash('#view=map&ind=x:y&page=2&unfold=a').page).toBe(1)
    expect(serializeHash({ ...st({ view: 'map', ind: 'x:y' }), page: 2, unfold: ['a'] })).toBe('view=map&ind=x:y')
    expect(serializeHash({ ...st({ view: 'place', place: 'ONMS:A' }), page: 2 })).toBe('view=place&place=ONMS:A')
  })
  it('the Matrix-only keys (q, cell) do not leak into a Place or a Map hash', () => {
    expect(serializeHash({ ...st({ view: 'place', place: 'ONMS:CINMS' }), q: 'x', cell: { place: 'a:b', indicator: 'c:d' } })).toBe('view=place&place=ONMS:CINMS')
    expect(serializeHash({ ...st({ view: 'map', ind: 'x:y' }), q: 'x' })).toBe('view=map&ind=x:y')
  })
})

describe('the Map view hash', () => {
  const map = st({ view: 'map', ind: 'obis:species', pi: ['coll:mr_eez'], color: 'value', t: '2019', vocab: 'eov', depth: 'dive', method: 'names-pct' })
  it('writes view first, then ind, the selection, color, cls, the shared keys (t last of them) and method', () => {
    expect(serializeHash(map)).toBe('view=map&ind=obis:species&pi=coll:mr_eez&color=value&vocab=eov&depth=dive&t=2019&method=names-pct')
    expect(serializeHash({ ...map, color: 'share', cls: 'Tropical Seas', t: null, vocab: 'onms', depth: 'swim', method: null }))
      .toBe('view=map&ind=obis:species&pi=coll:mr_eez&color=share&cls=Tropical%20Seas')
  })
  it('round-trips, and a bare view=map is a Map with nothing chosen yet', () => {
    expect(parseHash('#' + serializeHash(map))).toEqual(map)
    expect(parseHash('#view=map')).toEqual({ ...DEFAULT_STATE, view: 'map' })
    expect(serializeHash({ ...DEFAULT_STATE, view: 'map' })).toBe('view=map')
  })
  it('the grain is a Map key: written after cls, dropped when unknown, never in a Matrix hash', () => {
    const s = st({ view: 'map', ind: 'obis:species:fish', pi: ['coll:mr_eez'], t: '2010', grain: 'decade' })
    expect(serializeHash(s)).toBe('view=map&ind=obis:species:fish&pi=coll:mr_eez&grain=decade&t=2010')
    expect(parseHash('#' + serializeHash(s))).toEqual(s)
    expect(parseHash('#view=map&grain=week').grain).toBeNull()
    expect(serializeHash(st({ grain: 'decade' }))).toBe('')
  })
  it('an unknown color or a malformed period is dropped', () => {
    const s = parseHash('#view=map&ind=a:b&color=rainbow&t=last')
    expect(s.color).toBeNull()
    expect(s.t).toBeNull()
    expect(parseHash('#view=map&t=2024-07').t).toBe('2024-07')
  })
  it('the Map keys do not leak into a Matrix hash', () => {
    expect(serializeHash(st({ color: 'status', cls: 'x', ind: 'a:b', layer: 'grid:dhw_5km:CRW_SST' }))).toBe('')
  })
  it('mapHref carries the selection, the vocabulary, the detail level and the method', () => {
    expect(mapHref({ ...from, vocab: 'eov' }, 'erddap:dhw_5km:CRW_SST:mean', 'status')).toBe('#view=map&ind=erddap:dhw_5km:CRW_SST:mean&color=status&vocab=eov')
    expect(mapHref({ ...from, spec: sel(['coll:mr_eez'], ['all']) }, 'obis:species')).toBe('#view=map&ind=obis:species&pi=coll:mr_eez&ii=all')
  })
  it('the selected place round-trips', () => {
    const s = parseHash('#view=map&ind=sdg:x&pi=coll:mr_eez&place=MRGID:8371&color=value')
    expect([s.view, s.place]).toEqual(['map', 'MRGID:8371'])
    expect(serializeHash(s)).toBe('view=map&ind=sdg:x&pi=coll:mr_eez&place=MRGID:8371&color=value')
    expect(parseHash('#view=map&ind=sdg:x&pi=coll:mr_eez').place).toBeNull()
  })
})

describe('the Report view hash', () => {
  const spec: ReportSpec = { ...DEFAULT_SPEC, places: { include: ['coll:mr_eez'], exclude: ['MRGID:1'], context: false }, indicators: { include: ['cat:water-quality', 'series:sst'], exclude: [] }, layout: 'scorecard', title: 'Sanctuaries, water & heat' }
  it('writes view=report, the spec keys (the selection first), then the shared keys; depth lives in the shared key', () => {
    const s = st({ view: 'report', spec: { ...spec, depth: 'dive' }, depth: 'dive' })
    expect(serializeHash(s)).toBe('view=report&pi=coll:mr_eez&px=MRGID:1&ii=cat:water-quality,series:sst&layout=scorecard&title=Sanctuaries%2C%20water%20%26%20heat&depth=dive')
    expect(parseHash('#' + serializeHash(s))).toEqual(s)
  })
  it('a bare view=report is the default spec; the spec is the default outside the Report view', () => {
    expect(parseHash('#view=report')).toEqual({ ...DEFAULT_STATE, view: 'report' })
    expect(parseHash('#view=map&layout=scorecard').spec).toEqual(DEFAULT_SPEC)
    expect(serializeHash(st({ spec }))).toBe('pi=coll:mr_eez&px=MRGID:1&ii=cat:water-quality,series:sst')
  })
  it('reportHref carries the vocabulary, the depth and the orientation', () => {
    expect(reportHref({ ...from, vocab: 'eov', depth: 'skim', axes: 'places' }, spec)).toBe('#view=report&pi=coll:mr_eez&px=MRGID:1&ii=cat:water-quality,series:sst&layout=scorecard&title=Sanctuaries%2C%20water%20%26%20heat&vocab=eov&depth=skim&axes=p')
  })
})

describe('the context a view switch carries', () => {
  const eez = { ...from, spec: sel(['coll:mr_eez'], ['all'], ['MRGID:1']) }
  it('Matrix to Map opens the indicator and place of the last opened cell, over the same selection', () => {
    expect(matrixToMapHref(eez, { indicator: 'sdg:ER_MRN_MPA', place: 'MRGID:8371' })).toBe('#view=map&ind=sdg:ER_MRN_MPA&pi=coll:mr_eez&px=MRGID:1&ii=all&place=MRGID:8371')
  })
  it('with no cell opened yet it opens the Map on the selection alone, which picks its first indicator', () => {
    expect(matrixToMapHref(from, null)).toBe('#view=map')
    expect(matrixToMapHref({ ...from, depth: 'dive', vocab: 'eov' }, null)).toBe('#view=map&vocab=eov&depth=dive')
  })
  it('Map to Matrix opens the same selection and the cell of the selected place, with the vocabulary and detail', () => {
    expect(mapToMatrixHref({ ...from, spec: sel(['coll:noaa_nerrs']) }, 'erddap:IMERG:precipitation:mean', 'NERRS:WEL')).toBe('#pi=coll:noaa_nerrs&cell=NERRS:WEL|erddap:IMERG:precipitation:mean')
    expect(mapToMatrixHref({ ...from, vocab: 'eov', depth: 'dive' }, 'sdg:x', null)).toBe('#vocab=eov&depth=dive')
    expect(mapToMatrixHref(from, null, null)).toBe('#')
  })
  it('Place to Map opens the same selection and the indicator opened, with the place selected', () => {
    expect(placeToMapHref(from, 'ONMS:FKNMS', 'sdg:x')).toBe('#view=map&ind=sdg:x&place=ONMS:FKNMS')
    expect(placeToMapHref(eez, 'MRGID:8371', null)).toBe('#view=map&pi=coll:mr_eez&px=MRGID:1&ii=all&place=MRGID:8371')
  })
  it('carryOver gives another view\'s state this one\'s selection and shared keys, and keeps its own keys', () => {
    const report = st({ view: 'report', spec: { ...DEFAULT_SPEC, layout: 'scorecard', title: 'T' } })
    const out = carryOver(report, { ...eez, depth: 'dive', axes: 'places' })
    expect(serializeHash(out)).toBe('view=report&pi=coll:mr_eez&px=MRGID:1&ii=all&layout=scorecard&title=T&depth=dive&axes=p')
    const matrix = st({ q: 'abc', cell: { place: 'a:b', indicator: 'c:d' } })
    expect(serializeHash(carryOver(matrix, eez))).toBe('pi=coll:mr_eez&px=MRGID:1&ii=all&q=abc&cell=a:b|c:d')
  })
})

describe('a place set in a link (set:<id>)', () => {
  it('the selection keeps set:political readable and round-trips it, in the Map and the Matrix', () => {
    const map = st({ view: 'map', ind: 'obis:species', pi: ['set:political'], grain: 'decade' })
    expect(serializeHash(map)).toBe('view=map&ind=obis:species&pi=set:political&grain=decade')
    expect(parseHash('#view=map&ind=obis:species&pi=set:political&grain=decade')).toEqual(map)
    expect(mapHref({ ...from, spec: sel(['set:political']) }, 'obis:species')).toBe('#view=map&ind=obis:species&pi=set:political')
    const matrix = st({ pi: ['set:political', 'coll:noaa_sanctuaries'] })
    expect(serializeHash(matrix)).toBe('pi=set:political,coll:noaa_sanctuaries')
    expect(parseHash('#pi=set:political,coll:noaa_sanctuaries')).toEqual(matrix)
  })
  it('regression: an old Map or Matrix link (a group by name) opens on that group and writes the new keys', () => {
    expect(serializeHash(parseHash('#view=map&ind=obis:species&coll=mr_eez&grain=decade'))).toBe('view=map&ind=obis:species&pi=coll:mr_eez&ii=*,obis:species&grain=decade')
    expect(serializeHash(parseHash('#colls=places,mr_eez&vocab=eov'))).toBe('pi=coll:noaa_sanctuaries,coll:mr_eez&vocab=eov')
  })
})

describe('the Map projection (proj)', () => {
  it('proj=globe is a Map key written after grain; the flat map leaves it out; anything else parses to flat', () => {
    // the Map's group is the shared selection (pi), written before the Map's own keys
    const h = 'view=map&ind=obis:species&pi=coll:mr_eez&grain=decade&proj=globe'
    const s: ViewState = parseHash('#' + h)
    expect(s.proj).toBe('globe')
    expect(serializeHash(s)).toBe(h)
    expect(serializeHash({ ...s, proj: null })).toBe('view=map&ind=obis:species&pi=coll:mr_eez&grain=decade')
    // a link written before the shared selection (coll=) still opens on the globe; it is rewritten with pi, and its
    // indicator joins the selection (ii) so the map opens on it
    expect(serializeHash(parseHash('#view=map&ind=obis:species&coll=mr_eez&grain=decade&proj=globe')))
      .toBe('view=map&ind=obis:species&pi=coll:mr_eez&ii=*,obis:species&grain=decade&proj=globe')
    expect(parseHash('#view=map&proj=flat').proj).toBeNull()
    expect(parseHash('#view=map&proj=orthographic').proj).toBeNull()
  })
  it('is never written by the Matrix or the Place view', () => {
    expect(serializeHash({ ...DEFAULT_STATE, proj: 'globe' })).toBe('')
    expect(serializeHash({ ...DEFAULT_STATE, view: 'place', place: 'ONMS:CINMS', proj: 'globe' })).toBe('view=place&place=ONMS:CINMS')
  })
})

describe('t is shared by every view (one period for the Map, its layer and the Report\'s cursor; the Matrix carries it)', () => {
  it('is written in every view when set, last of the shared keys', () => {
    expect(serializeHash(st({ t: '2020' }))).toBe('t=2020')
    expect(serializeHash(st({ t: '2024-07', axes: 'places', vocab: 'eov' }))).toBe('vocab=eov&axes=p&t=2024-07')
    expect(serializeHash(st({ view: 'report', t: '2020' }))).toBe('view=report&t=2020')
    expect(serializeHash(st({ view: 'place', place: 'ONMS:A', t: '2020', ind: 'a:b' }))).toBe('view=place&place=ONMS:A&t=2020&ind=a:b')
    expect(serializeHash(st({ view: 'map', t: '2020' }))).toBe('view=map&t=2020')
  })
  it('is dropped when null, in every view', () => {
    for (const view of ['matrix', 'map', 'report'] as const) expect(serializeHash(st({ view, t: null }))).not.toContain('t=')
    expect(serializeHash(st({ view: 'place', place: 'ONMS:A', t: null }))).toBe('view=place&place=ONMS:A')
  })
  it('round-trips outside the Map, and a malformed period is still dropped', () => {
    expect(parseHash('#t=2024-07').t).toBe('2024-07')
    expect(parseHash('#' + serializeHash(st({ t: '2019', q: 'x' })))).toEqual(st({ t: '2019', q: 'x' }))
    expect(parseHash('#view=report&t=latest').t).toBeNull()
  })
  it('survives a switch of views: Map to Matrix, Matrix to Map, the Place view and carryOver', () => {
    const at = { ...from, t: '2024-07' }
    expect(mapToMatrixHref(at, 'sdg:x', 'ONMS:A')).toBe('#cell=ONMS:A|sdg:x&t=2024-07')
    expect(matrixToMapHref(at, null)).toBe('#view=map&t=2024-07')
    expect(placeHref(at, 'ONMS:A')).toBe('#view=place&place=ONMS:A&t=2024-07')
    expect(serializeHash(carryOver(st({ view: 'map', ind: 'a:b', t: '2010' }), { ...from, t: '2024' }))).toBe('view=map&ind=a:b&t=2024')
    expect(serializeHash(carryOver(st({ view: 'map', ind: 'a:b', t: '2010' }), from))).toBe('view=map&ind=a:b')
  })
})

describe('the layer under the map (layer=<kind>:<id>[:<variable>])', () => {
  it('is a Map key, written after proj, round-tripped with its colons readable', () => {
    const s = st({ view: 'map', ind: 'erddap:dhw_5km:CRW_SST:mean', proj: 'globe', layer: 'grid:dhw_5km:CRW_SST', t: '2024-07' })
    expect(serializeHash(s)).toBe('view=map&ind=erddap:dhw_5km:CRW_SST:mean&proj=globe&layer=grid:dhw_5km:CRW_SST&t=2024-07')
    expect(parseHash('#' + serializeHash(s))).toEqual(s)
    expect(parseHash('#view=map&layer=grid:jplMURSST41mday').layer).toBe('grid:jplMURSST41mday')
  })
  it('a Day 6 link (layer=erddap:...) opens the same layer, written back as grid:', () => {
    expect(parseHash('#view=map&layer=erddap:dhw_5km:CRW_SST').layer).toBe('grid:dhw_5km:CRW_SST')
    expect(serializeHash(parseHash('#view=map&layer=erddap:jplMURSST41mday'))).toBe('view=map&layer=grid:jplMURSST41mday')
  })
  it('an unknown kind or a malformed key is dropped', () => {
    expect(parseHash('#view=map&layer=wms:x:y').layer).toBeNull()
    expect(parseHash('#view=map&layer=grid').layer).toBeNull()
    expect(parseHash('#view=map&layer=grid:a:b:c').layer).toBeNull()
    expect(parseHash('#view=map&layer=grid:a%20b').layer).toBeNull()
  })
})

describe('the compare mode: t2 (shared like t) and anom=1 (the Map\'s)', () => {
  const COMPARE = 'view=map&ind=erddap:dhw_5km:CRW_SST:mean&layer=grid:jplMURSST41mday:sst&t=2024-07&t2=2016-07'
  it('the gate\'s link round-trips: t2 after t, anom after them', () => {
    const s = parseHash('#' + COMPARE)
    expect(s.t).toBe('2024-07')
    expect(s.t2).toBe('2016-07')
    expect(s.anom).toBe(false)
    expect(serializeHash(s)).toBe(COMPARE)
    const a = parseHash('#' + COMPARE + '&anom=1')
    expect(a.anom).toBe(true)
    expect(serializeHash(a)).toBe(COMPARE + '&anom=1')
  })
  it('absent t2 is compare off; anom without t2 is dropped, and a malformed t2 too', () => {
    expect(parseHash('#view=map&t=2024').t2).toBeNull()
    expect(parseHash('#view=map&anom=1').anom).toBe(false)
    expect(serializeHash(parseHash('#view=map&anom=1'))).toBe('view=map')
    expect(parseHash('#view=map&t2=then').t2).toBeNull()
    expect(serializeHash(st({ view: 'map', anom: true }))).toBe('view=map')
  })
  it('swipe: the handle\'s share of the width, three decimals, the middle left out, written only for the swipe (not the anomaly)', () => {
    expect(parseHash('#' + COMPARE + '&swipe=0.35').swipe).toBe(0.35)
    expect(serializeHash(parseHash('#' + COMPARE + '&swipe=0.35'))).toBe(COMPARE + '&swipe=0.35')
    expect(serializeHash(st({ ...parseHash('#' + COMPARE), swipe: 0.123456 }))).toBe(COMPARE + '&swipe=0.123')
    expect(parseHash('#' + COMPARE + '&swipe=0.5').swipe).toBeNull()
    expect(parseHash('#' + COMPARE + '&swipe=7').swipe).toBe(1)
    expect(parseHash('#' + COMPARE + '&swipe=left').swipe).toBeNull()
    expect(serializeHash(parseHash('#' + COMPARE + '&anom=1&swipe=0.35'))).toBe(COMPARE + '&anom=1')
    expect(serializeHash(st({ view: 'map', swipe: 0.3 }))).toBe('view=map')
  })
  it('t2 is written in every view and carried by a switch of views, as t is; anom is the Map\'s alone', () => {
    expect(serializeHash(st({ t: '2024', t2: '2016' }))).toBe('t=2024&t2=2016')
    expect(serializeHash(st({ view: 'report', t2: '2016' }))).toBe('view=report&t2=2016')
    expect(serializeHash(st({ view: 'place', place: 'ONMS:A', t2: '2016', anom: true }))).toBe('view=place&place=ONMS:A&t2=2016')
    const at = { ...from, t: '2024-07', t2: '2016-07' }
    expect(mapToMatrixHref(at, null, null)).toBe('#t=2024-07&t2=2016-07')
    expect(placeHref(at, 'ONMS:A')).toBe('#view=place&place=ONMS:A&t=2024-07&t2=2016-07')
    expect(matrixToMapHref(at, null)).toBe('#view=map&t=2024-07&t2=2016-07')
    expect(serializeHash(carryOver(st({ view: 'map', t2: '2010' }), from))).toBe('view=map')
  })
})

describe('week 2: t2 as a year range, and the layer\'s palette (pal=)', () => {
  const COMPARE = 'view=map&ind=erddap:dhw_5km:CRW_SST:mean&layer=grid:jplMURSST41mday:sst&t=2024-07&t2=2003-2012'
  it('t2=2003-2012 (the mean of its years at the month of t) round-trips, with anom and swipe', () => {
    const s = parseHash('#' + COMPARE)
    expect(s.t2).toBe('2003-2012')
    expect(serializeHash(s)).toBe(COMPARE)
    expect(parseHash('#' + COMPARE + '&anom=1').anom).toBe(true)
    expect(serializeHash(parseHash('#' + COMPARE + '&swipe=0.3'))).toBe(COMPARE + '&swipe=0.3')
  })
  it('a backwards or odd range is no t2', () => {
    expect(parseHash('#view=map&t2=2012-2003').t2).toBeNull()
    expect(parseHash('#view=map&t2=2003-12345').t2).toBeNull()
    expect(parseHash('#view=map&t2=2003-2003').t2).toBe('2003-2003')
  })
  it('pal is the layer\'s: written after layer, read only with a layer, a ramp id or its _r', () => {
    const s = parseHash('#view=map&layer=grid:jplMURSST41mday:sst&pal=spectral_r&t=2024-07')
    expect(s.pal).toBe('spectral_r')
    expect(serializeHash(s)).toBe('view=map&layer=grid:jplMURSST41mday:sst&pal=spectral_r&t=2024-07')
    expect(parseHash('#view=map&pal=viridis').pal).toBeNull()
    expect(parseHash('#view=map&layer=grid:a:b&pal=Viridis').pal).toBeNull()
    expect(serializeHash(st({ view: 'map', pal: 'viridis' }))).toBe('view=map')
  })
})

describe('the colour scale\'s range (scale=, viewer 0.11.8)', () => {
  it('written after pal, read only with a grid layer, by @oceanmetrics/map\'s own read of the link value', () => {
    const s = parseHash('#view=map&layer=grid:dhw_5km:CRW_SST&pal=thermal&scale=place&t=2026-11-15')
    expect(s.scale).toBe('place')
    expect(serializeHash(s)).toBe('view=map&layer=grid:dhw_5km:CRW_SST&pal=thermal&scale=place&t=2026-11-15')
    expect(serializeHash(parseHash('#view=map&layer=grid:dhw_5km:CRW_SST&scale=20:30'))).toBe('view=map&layer=grid:dhw_5km:CRW_SST&scale=20:30')
    expect(parseHash('#view=map&layer=grid:dhw_5km:CRW_SST&scale=dataset').scale).toBe('dataset')
  })
  it('this day, or anything the package does not read, is left out; a typographic minus is read', () => {
    expect(parseHash('#view=map&layer=grid:dhw_5km:CRW_SST&scale=day').scale).toBeNull()
    expect(parseHash('#view=map&layer=grid:dhw_5km:CRW_SST&scale=30:20').scale).toBeNull()
    expect(parseHash('#view=map&layer=grid:dhw_5km:CRW_SST&scale=wide').scale).toBeNull()
    expect(parseHash('#view=map&layer=grid:dhw_5km:CRW_SST&scale=%E2%88%922:30').scale).toBe('-2:30')
  })
  it('no layer: no scale; a Copernicus Marine one keeps only a custom pair (its server draws over it; its own range is the default)', () => {
    expect(parseHash('#view=map&scale=place').scale).toBeNull()
    expect(parseHash('#view=map&layer=cmems:cmems_mod_glo_phy_my_0.083deg_P1M-m:thetao&scale=place').scale).toBeNull()
    expect(parseHash('#view=map&layer=cmems:cmems_mod_glo_phy_my_0.083deg_P1M-m:thetao&scale=dataset').scale).toBeNull()
    expect(parseHash('#view=map&layer=cmems:cmems_mod_glo_phy_my_0.083deg_P1M-m:thetao&scale=5:25').scale).toBe('5:25')
    expect(serializeHash(st({ view: 'map', scale: 'place' }))).toBe('view=map')
    expect(serializeHash(st({ view: 'map', layer: 'cmems:cmems_mod_glo_phy_my_0.083deg_P1M-m:thetao', scale: 'place' }))).toBe('view=map&layer=cmems:cmems_mod_glo_phy_my_0.083deg_P1M-m:thetao')
    expect(serializeHash(st({ view: 'map', layer: 'cmems:cmems_mod_glo_phy_my_0.083deg_P1M-m:thetao', scale: '5:25' }))).toBe('view=map&layer=cmems:cmems_mod_glo_phy_my_0.083deg_P1M-m:thetao&scale=5:25')
  })
  it('scaleFor: a grid any mode, tiles a custom pair, any other kind none', () => {
    expect(scaleFor('grid', 'place')).toBe('place')
    expect(scaleFor('grid', 'day')).toBeNull()
    expect(scaleFor('cmems', '1:2')).toBe('1:2')
    expect(scaleFor('cmems', 'dataset')).toBeNull()
    expect(scaleFor('cog', '1:2')).toBeNull()
    expect(scaleFor(undefined, '1:2')).toBeNull()
  })
  it('kept through a compare, with the difference too (the picker waits under it, the link keeps the choice)', () => {
    expect(serializeHash(parseHash('#view=map&layer=grid:dhw_5km:CRW_SST&scale=14:34&t=2026-11-15&t2=2025-11-15&anom=1'))).toBe('view=map&layer=grid:dhw_5km:CRW_SST&scale=14:34&t=2026-11-15&t2=2025-11-15&anom=1')
  })
})

describe('the Map\'s lvl= with a Copernicus Marine layer (viewer 0.6.0)', () => {
  const CM = 'view=map&layer=cmems:cmems_mod_glo_phy_my_0.083deg_P1M-m:thetao&lvl=109.73&t=2024-07'
  it('round-trips after layer, in metres down', () => {
    const s = parseHash('#' + CM)
    expect([s.layerDepth, s.depth]).toEqual([109.73, 'swim'])
    expect(serializeHash(s)).toBe(CM)
    expect(parseHash('#view=map&layer=cmems:cmems_mod_glo_bgc_my_0.25deg_P1M-m:o2&lvl=100').layerDepth).toBe(100)
  })
  it('is read only on the Map with a cmems layer, as a number, and written with two decimals at most', () => {
    expect(parseHash('#view=map&layer=grid:jplMURSST41mday:sst&lvl=100').layerDepth).toBeNull()
    expect(parseHash('#view=map&lvl=100').layerDepth).toBeNull()
    expect(parseHash('#view=matrix&layer=cmems:cmems_mod_glo_phy_my_0.083deg_P1M-m:so&lvl=100').layerDepth).toBeNull()
    expect(parseHash('#view=map&layer=cmems:cmems_mod_glo_phy_my_0.083deg_P1M-m:so&lvl=-5').layerDepth).toBeNull()
    expect(parseHash('#view=map&layer=cmems:cmems_mod_glo_phy_my_0.083deg_P1M-m:so&lvl=deep').layerDepth).toBeNull()
    expect(serializeHash(st({ view: 'map', layer: 'grid:jplMURSST41mday:sst', layerDepth: 100 }))).toBe('view=map&layer=grid:jplMURSST41mday:sst')
    expect(serializeHash(st({ view: 'map', layer: 'cmems:cmems_mod_glo_phy_my_0.083deg_P1M-m:so', layerDepth: 1062.4400024 })))
      .toBe('view=map&layer=cmems:cmems_mod_glo_phy_my_0.083deg_P1M-m:so&lvl=1062.44')
  })
  it('leaves depth= to the reading depth every view shares (skim|swim|dive): a number there is no level', () => {
    const m = parseHash('#view=matrix&depth=dive')
    expect([m.depth, m.layerDepth]).toEqual(['dive', null])
    expect(serializeHash(m)).toBe('depth=dive')
    const n = parseHash('#view=map&layer=cmems:cmems_mod_glo_phy_my_0.083deg_P1M-m:so&depth=100')
    expect([n.depth, n.layerDepth]).toEqual(['swim', null])
    expect(serializeHash(n)).toBe('view=map&layer=cmems:cmems_mod_glo_phy_my_0.083deg_P1M-m:so')
  })
})

describe('erddap-places links, through its redirect (parity rows 73, 74, 105, 107)', () => {
  it('a Statistics link redirected opens the Place view on the place, its group and the indicator (redirect.test.ts output)', () => {
    const v = parseHash('#view=place&place=MRGID:8439&coll=mr_eez&ind=erddap:dhw_5km:CRW_SST:mean')
    expect([v.view, v.place, v.coll, v.ind]).toEqual(['place', 'MRGID:8439', 'mr_eez', 'erddap:dhw_5km:CRW_SST:mean'])
    expect(serializeHash(v)).toBe('view=place&place=MRGID:8439&coll=mr_eez&ind=erddap:dhw_5km:CRW_SST:mean')
  })
  it('a place id with a space (written %20 by the redirect) and several colons is read whole and written back the same', () => {
    const v = parseHash('#view=place&place=BOEM:OCS-P%200561&ind=erddap:dhw_5km:CRW_SST:mean')
    expect(v.place).toBe('BOEM:OCS-P 0561')
    expect(serializeHash(v)).toBe('view=place&place=BOEM:OCS-P%200561&ind=erddap:dhw_5km:CRW_SST:mean')
    const w = parseHash('#view=place&place=ONMS:florida-keys-national-marine-sanctuary:northern-section')
    expect(w.place).toBe('ONMS:florida-keys-national-marine-sanctuary:northern-section')
    expect(serializeHash(w)).toBe('view=place&place=ONMS:florida-keys-national-marine-sanctuary:northern-section')
  })
  it('a redirect that names no place opens the matrix (the bare /indicators/ address is the default state)', () => {
    expect(parseHash('')).toEqual(DEFAULT_STATE)
    expect(parseHash('#view=place').view).toBe('matrix')
  })
})

describe('which changes Back undoes (parity rows 72, 87)', () => {
  const map = { view: 'map' as const, t2: null }
  it('turning compare on or off is a new history entry, so Back returns to the view before (erddap-places\' lens switch)', () => {
    expect(historyStep(map, { view: 'map', t2: '2016-07' })).toBe('push')
    expect(historyStep({ view: 'map', t2: '2016-07' }, map)).toBe('push')
  })
  it('a change of view is a new entry too', () => {
    expect(historyStep(map, { view: 'matrix', t2: null })).toBe('push')
  })
  it('a new period, a new Then, a swipe or a colour rewrites the entry in place (Back does not walk a scrub)', () => {
    expect(historyStep({ view: 'map', t2: '2016-07' }, { view: 'map', t2: '2003-2012' })).toBe('replace')
    expect(historyStep(map, map)).toBe('replace')
  })
})

describe('the Map\'s basemap: bm=carto (CARTO\'s own style; absent = the GEBCO tiers)', () => {
  it('round-trips after proj, read only as carto and only in the Map', () => {
    const s = parseHash('#view=map&proj=globe&bm=carto')
    expect(s.bm).toBe('carto')
    expect(serializeHash(s)).toBe('view=map&proj=globe&bm=carto')
    expect(parseHash('#view=map').bm).toBeNull()
    expect(parseHash('#view=map&bm=gebco').bm).toBeNull()
    expect(serializeHash(parseHash('#view=map&bm=osm'))).toBe('view=map')
    expect(parseHash('#bm=carto').bm).toBeNull()
    expect(serializeHash(st({ view: 'place', place: 'ONMS:A', bm: 'carto' }))).toBe('view=place&place=ONMS:A')
  })
})

// the one sanctuary collection (2026-12-19): `places` / `NMS:<CODE>` became `noaa_sanctuaries` / `ONMS:<CODE>`. every key of
// the hash that carries a place id or a collection slug is read in its canonical form, one test per key
describe('an old name in a hash is read as the place or collection it is now', () => {
  it('place: #view=place&place=NMS:FKNMS opens ONMS:FKNMS, and the next write says so', () => {
    const s = parseHash('#view=place&place=NMS:FKNMS')
    expect([s.view, s.place]).toEqual(['place', 'ONMS:FKNMS'])
    expect(serializeHash(s)).toBe('view=place&place=ONMS:FKNMS')
    expect(parseHash('#view=map&ind=a:b&place=NMS:CINMS').place).toBe('ONMS:CINMS')         // the Map's selected place
  })
  it('coll: the Place view\'s group, places, is noaa_sanctuaries', () => {
    const s = parseHash('#view=place&place=NMS:FKNMS&coll=places&ind=erddap:dhw_5km:CRW_SST:mean')
    expect([s.place, s.coll]).toEqual(['ONMS:FKNMS', 'noaa_sanctuaries'])
    expect(serializeHash(s)).toBe('view=place&place=ONMS:FKNMS&coll=noaa_sanctuaries&ind=erddap:dhw_5km:CRW_SST:mean')
  })
  it('cell: the open drawer\'s place', () => {
    const s = parseHash('#cell=NMS:FKNMS|erddap:dhw_5km:CRW_SST:mean')
    expect(s.cell).toEqual({ place: 'ONMS:FKNMS', indicator: 'erddap:dhw_5km:CRW_SST:mean' })
    expect(serializeHash(s)).toBe('cell=ONMS:FKNMS|erddap:dhw_5km:CRW_SST:mean')
  })
  it('pi: coll:places is the default selection (written as nothing); an id is its new id', () => {
    expect(parseHash('#pi=coll:places')).toEqual(DEFAULT_STATE)
    expect(serializeHash(parseHash('#pi=coll:places'))).toBe('')
    expect(parseHash('#pi=coll:places,NMS:CINMS,coll:mr_eez').spec.places.include).toEqual(['coll:noaa_sanctuaries', 'ONMS:CINMS', 'coll:mr_eez'])
    expect(serializeHash(parseHash('#view=report&pi=NMS:CINMS'))).toBe('view=report&pi=ONMS:CINMS')
  })
  it('px: an excluded place by its old id stays excluded', () => {
    const s = parseHash('#px=NMS:TBNMS,NMS:LONMS')
    expect(s.spec.places).toEqual({ include: ['coll:noaa_sanctuaries'], exclude: ['ONMS:TBNMS', 'ONMS:LONMS'], context: false })
    expect(serializeHash(s)).toBe('px=ONMS:TBNMS,ONMS:LONMS')
  })
  it('colls and xp (the Matrix\'s keys before the shared selection): colls=places is the default, xp an exclusion', () => {
    expect(parseHash('#colls=places')).toEqual(DEFAULT_STATE)
    const s = parseHash('#colls=places,noaa_nerrs&xp=NMS:TBNMS')
    expect(s.spec.places).toEqual({ include: ['coll:noaa_sanctuaries', 'coll:noaa_nerrs'], exclude: ['ONMS:TBNMS'], context: false })
    expect(serializeHash(s)).toBe('pi=coll:noaa_sanctuaries,coll:noaa_nerrs&px=ONMS:TBNMS')
  })
  it('coll of an old Map link: coll=places is the sanctuaries', () => {
    const s = parseHash('#view=map&ind=erddap:dhw_5km:CRW_SST:mean&coll=places&place=NMS:CINMS')
    expect([s.spec.places.include, s.place, s.coll]).toEqual([['coll:noaa_sanctuaries'], 'ONMS:CINMS', null])
    expect(serializeHash(s)).toBe('view=map&ind=erddap:dhw_5km:CRW_SST:mean&ii=*,erddap:dhw_5km:CRW_SST:mean&place=ONMS:CINMS')
  })
  it('po: a custom order\'s group and place entries', () => {
    const s = parseHash('#ps=custom&po=g:places,g:mr_eez,NMS:FKNMS,NMS:CINMS,MRGID:1')
    expect(s.spec.order.places.custom).toEqual(['g:noaa_sanctuaries', 'g:mr_eez', 'ONMS:FKNMS', 'ONMS:CINMS', 'MRGID:1'])
    expect(serializeHash(s)).toBe('ps=custom&po=g:noaa_sanctuaries,g:mr_eez,ONMS:FKNMS,ONMS:CINMS,MRGID:1')
  })
  it('a state that holds an old name (a catalog from before the cut, names.ts) is written canonical all the same', () => {
    const s = st({ view: 'place', place: 'NMS:FKNMS', coll: 'places', pi: ['coll:places', 'NMS:CINMS'], px: ['NMS:TBNMS'] })
    expect(serializeHash(s)).toBe('view=place&place=ONMS:FKNMS&coll=noaa_sanctuaries&pi=coll:noaa_sanctuaries,ONMS:CINMS&px=ONMS:TBNMS')
    expect(serializeHash(st({ cell: { place: 'NMS:FKNMS', indicator: 'a:b' } }))).toBe('cell=ONMS:FKNMS|a:b')
    expect(placeHref(from, 'NMS:FKNMS', 'places')).toBe('#view=place&place=ONMS:FKNMS&coll=noaa_sanctuaries')
    expect(mapToMatrixHref(from, 'a:b', 'NMS:FKNMS')).toBe('#cell=ONMS:FKNMS|a:b')
  })
  it('the retired long ids of the collection\'s first version and every other id are left as they are', () => {
    const long = 'ONMS:florida-keys-national-marine-sanctuary'
    expect(parseHash(`#view=place&place=${long}&coll=noaa_sanctuaries`).place).toBe(long)
    expect(parseHash('#view=place&place=MRGID:8371&coll=mr_eez')).toMatchObject({ place: 'MRGID:8371', coll: 'mr_eez' })
    expect(parseHash('#cell=NERRS:WEL|sdg:x').cell?.place).toBe('NERRS:WEL')
  })
})
