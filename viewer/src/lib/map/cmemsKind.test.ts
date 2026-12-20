import { describe, expect, it } from 'vitest'
import { cmemsKind, SOURCE_ID } from './cmemsKind.ts'
import type { CmemsSlot } from './cmemsKind.ts'

// the slot over a fake fetch (the product's capabilities, its legend) and a fake map: what it adds, the month it asks, what it says
const P = 'GLOBAL_MULTIYEAR_BGC_001_029'
const DS = 'cmems_mod_glo_bgc_my_0.25deg_P1M-m'
const months = ['1993-01', '2026-09', '2026-10']
const XML = `<Capabilities><Contents><Layer queryable="1"><ows:Identifier>${P}/${DS}_202406/chl</ows:Identifier>`
  + `<Style isDefault="true"><ows:Identifier>cmap:algae</ows:Identifier></Style>`
  + `<Dimension><ows:Identifier>time</ows:Identifier>${months.map(m => `<Value>${m}-01T00:00:00Z</Value>`).join('')}</Dimension>`
  + `<Dimension><ows:Identifier>elevation</ows:Identifier><Default>-0.5057600140571594</Default></Dimension>`
  + `<VariableInformation><Unit>mg m-3</Unit><MinimumValue>0.0026</MinimumValue><MaximumValue>0.66</MaximumValue></VariableInformation></Layer></Contents></Capabilities>`
const LEGEND = { continuous: { valueMin: 0.0026, valueMax: 0.66, units: 'mg m-3', cmap: { colorMap: Array.from({ length: 4 }, () => [0, 128, 0]) } } }

function fakeFetch(o: { caps?: string | number; legend?: boolean } = {}) {
  const asked: string[] = []
  const f = (async (u: string) => {
    asked.push(u)
    if (u.includes('GetCapabilities')) {
      if (typeof o.caps === 'number') return new Response(`<ExceptionReport><Exception>Dataset ${P} not found</Exception></ExceptionReport>`, { status: o.caps })
      return new Response(o.caps ?? XML)
    }
    if (u.includes('GetLegend')) return o.legend === false ? new Response('', { status: 500 }) : new Response(JSON.stringify(LEGEND))
    if (u.includes('GetFeatureInfo')) return new Response(JSON.stringify({ features: [{ properties: { lat: 24.75, lon: -82.25, value: 0.1, units: 'mg m-3' } }] }))
    return new Response('', { status: 404 })
  }) as unknown as typeof fetch
  return { f, asked }
}

function fakeMap() {
  const sources = new Map<string, { tiles: string[]; setTiles(t: string[]): void }>()
  const layers: { id: string; before?: string; paint: Record<string, unknown> }[] = []
  const handlers: ((e: unknown) => void)[] = []
  const m = {
    addSource: (id: string, s: { tiles: string[] }) => { const src = { ...s, setTiles(t: string[]) { src.tiles = t } }; sources.set(id, src) },
    addLayer: (l: { id: string; paint: Record<string, unknown> }, before?: string) => layers.push({ ...l, before }),
    getLayer: (id: string) => layers.find(l => l.id === id) ?? (id === 'land' ? {} : undefined),
    getSource: (id: string) => sources.get(id),
    removeLayer: (id: string) => layers.splice(layers.findIndex(l => l.id === id), 1),
    removeSource: (id: string) => sources.delete(id),
    on: (_: string, h: (e: unknown) => void) => handlers.push(h),
    off: (_: string, h: (e: unknown) => void) => handlers.splice(handlers.indexOf(h), 1),
    fire: (e: unknown) => handlers.forEach(h => h(e)),
  }
  return { m, sources, layers, handlers }
}

const tick = () => new Promise(r => setTimeout(r, 0))
const spec = { kind: 'cmems' as never, id: DS, variable: 'chl' }

describe('the cmems slot', () => {
  it('mounts one raster source and layer (ids slot:cmems) under the layer asked, at the month of t, from the dataset that holds it', async () => {
    const { f } = fakeFetch()
    const s = (await cmemsKind(spec, { fetch: f })) as CmemsSlot
    const { m, sources, layers } = fakeMap()
    s.mount(m as never, 'land', '2026-09-01')
    expect(layers.map(l => [l.id, l.before])).toEqual([[SOURCE_ID, 'land']])
    expect(layers[0].paint['raster-opacity']).toBe(0.8)
    expect(sources.get(SOURCE_ID)!.tiles[0]).toContain(`LAYER=${P}%2F${DS}_202406%2Fchl&STYLE=cmap%3Aalgae`)
    expect(sources.get(SOURCE_ID)!.tiles[0]).toContain('TIME=2026-09-01T00%3A00%3A00Z')
    expect(s.drawn()).toEqual({ dataset: `${DS}_202406`, month: '2026-09', clamped: null })
    expect(s.level()).toBe('at the surface (0.51 m)')
    expect(s.credit).toContain('https://doi.org/10.48670/moi-00019')
  })
  it('a new t asks the same source for other tiles; a month past the record draws the last and says so', async () => {
    const s = (await cmemsKind(spec, { fetch: fakeFetch().f })) as CmemsSlot
    const { m, sources } = fakeMap()
    s.mount(m as never, null, null)
    expect(s.drawn()?.month).toBe('2026-10')
    s.update('2026-12-01')
    expect(sources.get(SOURCE_ID)!.tiles[0]).toContain('TIME=2026-10-01')
    expect(s.drawn()).toMatchObject({ month: '2026-10', clamped: 'end' })
    expect(s.legend()?.t).toBe('2026-10-01')
  })
  it('the colours come from GetLegend; without it the range is the capabilities\' and there is no ramp', async () => {
    const a = (await cmemsKind(spec, { fetch: fakeFetch().f })) as CmemsSlot
    a.mount(fakeMap().m as never, null, null)
    await tick(); await tick()
    expect(a.legend()?.ramp).toEqual({ min: 0.0026, max: 0.66, colors: Array(9).fill(`\u0023${'008000'}`) })
    expect(a.scale()).toBe('colours cmap:algae from 0.0026 to 0.66 mg/m³, fixed by Copernicus Marine (GetLegend)')
    const b = (await cmemsKind(spec, { fetch: fakeFetch({ legend: false }).f })) as CmemsSlot
    b.mount(fakeMap().m as never, null, null)
    await tick(); await tick()
    expect(b.legend()?.ramp).toBeNull()
    expect(b.scale()).toContain('(capabilities)')
  })
  it('a tile the server refuses is said once in the legend, with "no data:" so the Map offers Retry; a retry clears it', async () => {
    const s = (await cmemsKind(spec, { fetch: fakeFetch().f })) as CmemsSlot
    const { m, layers } = fakeMap()
    s.mount(m as never, null, '2026-09')
    m.fire({ sourceId: 'p0', error: new Error('x') })
    expect(s.legend()?.problem).toBeNull()
    m.fire({ sourceId: SOURCE_ID, error: Object.assign(new Error('AJAXError: Bad Gateway (502): https://x'), { status: 502 }) })
    expect(s.legend()?.problem).toBe('no data: wmts.marine.copernicus.eu answered HTTP 502')
    s.retry()
    expect(s.legend()?.problem).toBeNull()
    expect(layers).toHaveLength(1)
  })
  it('unmount takes away what mount added and stops listening', async () => {
    const s = (await cmemsKind(spec, { fetch: fakeFetch().f })) as CmemsSlot
    const { m, layers, sources, handlers } = fakeMap()
    s.mount(m as never, null, null)
    s.unmount(m as never)
    expect([layers.length, sources.size, handlers.length]).toEqual([0, 0, 0])
  })
  it('a server without the product, or a variable it does not offer, fails the slot in plain words', async () => {
    await expect(cmemsKind(spec, { fetch: fakeFetch({ caps: 500 }).f })).rejects.toThrow('wmts.marine.copernicus.eu does not have this dataset right now')
    await expect(cmemsKind({ ...spec, variable: 'thetao' }, { fetch: fakeFetch().f })).rejects.toThrow('is not one of the Copernicus Marine layers offered here')
    await expect(cmemsKind({ ...spec, variable: 'o2' }, { fetch: fakeFetch().f })).rejects.toThrow('does not have this dataset right now')
  })
  it('the legend line says the month drawn, and a month moved into the record; under the scrubber the month only when not moved', async () => {
    const s = (await cmemsKind(spec, { fetch: fakeFetch({ legend: false }).f })) as CmemsSlot
    s.mount(fakeMap().m as never, null, '2026-09-01')
    expect(s.legendLine('Sep 2026')).toBe('Layer: Chlorophyll, Global Ocean Biogeochemistry Hindcast at Sep 2026 · at the surface (0.51 m) · tiles drawn by Copernicus Marine for the whole ocean, not cut to the places · colours cmap:algae from 0.0026 to 0.66 mg/m³, fixed by Copernicus Marine (capabilities)')
    expect(s.monthText()).toBe('Sep 2026')
    s.update('2027-03-01')
    expect(s.legendLine('Mar 2027')).toMatch(/ · Mar 2027 is past the record of this layer: its last month, Oct 2026, is drawn$/)
    expect(s.monthText()).toBeNull()
  })
  it('the click line: the value in the layer\'s unit at the month, or why there is none', async () => {
    const s = (await cmemsKind(spec, { fetch: fakeFetch().f })) as CmemsSlot
    s.mount(fakeMap().m as never, null, '2026-09-01')
    expect(await s.valueLine(-82.2, 24.7, (la, lo) => `${la}/${lo}`)).toBe('Cell: 0.10 mg/m³ in Sep 2026 · 24.75/-82.25 (Copernicus Marine GetFeatureInfo)')
    // the server not answering the click
    const t = (await cmemsKind(spec, { fetch: fakeFetch().f })) as CmemsSlot
    t.mount(fakeMap().m as never, null, '2026-09-01')
    t.valueAt = async () => { throw new TypeError('Failed to fetch') }
    expect(await t.valueLine(0, 0, () => '')).toBe('Cell: wmts.marine.copernicus.eu did not answer')
    // nothing drawn yet: no month to ask at
    const u = (await cmemsKind(spec, { fetch: fakeFetch().f })) as CmemsSlot
    expect(await u.valueLine(0, 0, () => '')).toBe('Cell: no value here (land, or outside the record)')
  })
  it('the value under a click, at the month drawn', async () => {
    const { f, asked } = fakeFetch()
    const s = (await cmemsKind(spec, { fetch: f })) as CmemsSlot
    s.mount(fakeMap().m as never, null, '2026-09')
    expect(await s.valueAt(-82.2, 24.7)).toEqual({ value: 0.1, units: 'mg m-3', lat: 24.75, lon: -82.25 })
    expect(asked.at(-1)).toContain('TILEMATRIX=4&')
    expect(asked.at(-1)).toContain('TIME=2026-09-01')
  })
})
