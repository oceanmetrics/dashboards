// the shared bar's place suggestions on the Dashboards (`@oceanmetrics/nav/suggest`, nav 0.5.0): the bar's "Search places" lists
// places as one types, from the gazetteer's index through the page's one client (`pickerClient`, the place picker's), and a pick
// opens the place's page on the places site, where the bar's search goes too. App.svelte imports this module lazily after the
// first paint and hands it the client and the link: it imports nothing of the first load's own modules (a module both reach is
// split out of the entry into a chunk of its own, which gzips worse; seen on the places site, 2026-12-22). `@oceanmetrics/places` is
// reached only through the dynamic import the page's gazetteer client uses: a static import here moved the package's chunks and put
// the "JS but map" line 83 kB over its budget
import { attachSuggest, type NavSuggestion } from '@oceanmetrics/nav/suggest'
import type { IndexPlace, Layer, SearchOptions } from '@oceanmetrics/places'

/** the most places the bar's field suggests */
export const NAV_SUGGEST_MAX = 8

/**
 * the bar's suggestions from search hits: the name, then its layer and id ("NOAA National Marine Sanctuaries · ONMS:FKNMS"),
 * and the place's page (`hrefOf`); an id seen twice is listed once, by its first row; a nameless place by its id
 */
export function navSuggestions(hits: readonly Pick<IndexPlace, 'place_id' | 'name' | 'collection'>[], layerTitle: (collection: string) => string,
  hrefOf: (placeId: string) => string, max = NAV_SUGGEST_MAX): NavSuggestion[] {
  const seen = new Set<string>(), out: NavSuggestion[] = []
  for (const h of hits) {
    if (out.length >= max) break
    if (seen.has(h.place_id)) continue
    seen.add(h.place_id)
    out.push({ label: h.name || h.place_id, detail: `${layerTitle(h.collection)} · ${h.place_id}`, href: hrefOf(h.place_id) })
  }
  return out
}

/** what the suggestions read: the place picker's client (`pickerClient`) has both */
export interface SuggestSource {
  search: (q: string, opts?: SearchOptions) => Promise<IndexPlace[]>
  listLayers: () => Promise<Layer[]>
}

/**
 * the bar `nav` suggests places from `src`: one place per group (`group: true`, the layer the gazetteer ranks first), the
 * layers' titles read once; returns the function that takes it off
 */
export function attachPlaceSuggest(nav: HTMLElement, src: SuggestSource, hrefOf: (placeId: string) => string): () => void {
  let titles: Promise<Map<string, string>> | null = null
  const titleMap = () => (titles ??= Promise.all([src.listLayers(), import('@oceanmetrics/places')])
    .then(([ls, { layerLabel }]) => new Map(ls.map(l => [l.collection, layerLabel(l)])), () => { titles = null; return new Map<string, string>() }))
  return attachSuggest(nav, async q => {
    const [hits, t] = await Promise.all([src.search(q, { limit: NAV_SUGGEST_MAX * 2, group: true }), titleMap()])
    return navSuggestions(hits, c => t.get(c) ?? c, hrefOf)
  })
}
