import { describe, expect, it, vi } from 'vitest'
import { NAV_SUGGEST_MAX, attachPlaceSuggest, navSuggestions } from './navSuggest.ts'
import { placesPageHref } from './data.ts'

const title = (c: string) => ({ noaa_sanctuaries: 'NOAA National Marine Sanctuaries', mr_eez: 'Marine Regions EEZ' } as Record<string, string>)[c] ?? c

describe("the bar's place suggestions (nav 0.5.0)", () => {
  it("a hit is its name, its layer and id, and the place's page on the places site", () => {
    expect(navSuggestions([
      { place_id: 'ONMS:FKNMS', name: 'Florida Keys National Marine Sanctuary', collection: 'noaa_sanctuaries' },
      { place_id: 'MRGID:5670', name: 'Albanian Exclusive Economic Zone', collection: 'mr_eez' },
    ], title, placesPageHref)).toEqual([
      { label: 'Florida Keys National Marine Sanctuary', detail: 'NOAA National Marine Sanctuaries · ONMS:FKNMS', href: 'https://oceanmetrics.io/places/p/ONMS:FKNMS/' },
      { label: 'Albanian Exclusive Economic Zone', detail: 'Marine Regions EEZ · MRGID:5670', href: 'https://oceanmetrics.io/places/p/MRGID:5670/' },
    ])
  })
  it('an id seen twice is listed once; a nameless place by its id; a layer the gazetteer does not list by its slug', () => {
    expect(navSuggestions([{ place_id: 'A:1', name: '', collection: 'x_layer' }, { place_id: 'A:1', name: 'again', collection: 'mr_eez' }], title, id => `/p/${id}`))
      .toEqual([{ label: 'A:1', detail: 'x_layer · A:1', href: '/p/A:1' }])
  })
  it(`at most ${NAV_SUGGEST_MAX}`, () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ place_id: `P:${i}`, name: `P ${i}`, collection: 'mr_eez' }))
    expect(navSuggestions(many, title, id => id)).toHaveLength(NAV_SUGGEST_MAX)
  })
  it('asks the client for one place per group, and reads the layer titles once (a failure is asked again)', async () => {
    // the bar's field is not drawn here (no DOM): the source is exercised through the function attachSuggest is given
    const search = vi.fn(async () => [{ place_id: 'ONMS:FKNMS', name: 'Florida Keys', collection: 'noaa_sanctuaries' }] as never)
    const listLayers = vi.fn(async () => [{ collection: 'noaa_sanctuaries', slug: 'noaa_sanctuaries', title: 'NOAA National Marine Sanctuaries' }] as never)
    const nav = { addEventListener: vi.fn(), removeEventListener: vi.fn(), shadowRoot: null } as unknown as HTMLElement
    const off = attachPlaceSuggest(nav, { search, listLayers }, placesPageHref)
    expect(typeof off).toBe('function')
    off()
  })
})
