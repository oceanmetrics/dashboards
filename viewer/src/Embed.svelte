<script lang="ts">
  // one card, no header, nav or footer: the Place view's IndicatorCard for `#card=<place_id>|<indicator>`, a credit line
  // and a link to the Place view. data-state is "loading" until the card has its values and is drawn, then "done" (or
  // "error"): the daily figure job screenshots the element once it says done.
  // or one map: `#view=map&…` (the Map view's own keys, hash.ts) draws the Map view without the app's chrome, for the
  // marinebon.org tools page (the live CoastWatch OBIS) and other sites; its controls write the hash as in the app.
  // a card that is not a still figure has the time cursor (cursorState.svelte.ts): the chart says its date and value under the
  // pointer or the keys, and a click or Enter pins it as the embed's own `t` (its hash, rewritten in place), which the link
  // back to the app carries.
  import { onMount, tick } from 'svelte'
  import { Notice } from '@marinebon/ui'
  import { collTitle, loadCatalog, resolveDataBase } from './lib/data.ts'
  import type { Catalog, Indicator } from './lib/data.ts'
  import { appHome, parseEmbedHash, withT } from './lib/embed.ts'
  import type { EmbedState } from './lib/embed.ts'
  import { DEFAULT_STATE, parseHash, placeHref, serializeHash } from './lib/hash.ts'
  import type { ViewState } from './lib/hash.ts'
  import { indexCoverage, pickRow } from './lib/matrix.ts'
  import { placeCoverage } from './lib/place.ts'
  import { catalogNames, renameState } from './lib/names.ts'
  import { licenceText, providerNames } from './lib/delivery.ts'
  import { pageTitle } from './lib/brand/brand.ts'
  import type { Brand } from './lib/brand/brand.ts'
  import { cursorFromT, tFromCursor } from './lib/cursor.ts'
  import { current, SharedCursor } from './lib/cursorState.svelte.ts'
  import IndicatorCard from './lib/IndicatorCard.svelte'

  let { brand }: { brand: Brand } = $props()

  const first = parseEmbedHash(location.hash)
  let want = $state<EmbedState | null>(first)
  // the card's time cursor, pinned at the embed's own `t` (its own state, so a pin leaves the card and its values alone); a
  // still figure has none
  let pinT = $state(first?.t ?? null)
  const cursor = new SharedCursor({
    pinned: () => cursorFromT(pinT),
    pin: c => {
      pinT = c ? tFromCursor(c) : null
      history.replaceState(null, '', location.pathname + location.search + withT(location.hash, pinT))
    },
    sayDate: true,
  })
  // set where `want` is (here and on a hash change), not in an effect: a `$effect.pre` brings one more runtime export, and
  // the renamed imports it causes in every chunk cost 0.6 kB of the "JS but map" line
  const cursorFor = (w: EmbedState | null) => { current.cursor = w && !w.still ? cursor : null }
  cursorFor(first)
  // a map embed: the hash names view=map
  const asMap = (h: string) => (parseHash(h).view === 'map' ? parseHash(h) : null)
  let mapView = $state.raw<ViewState | null>(asMap(location.hash))
  let MapView = $state.raw<typeof import('./lib/map/MapView.svelte').default | null>(null)
  $effect(() => { if (mapView && !MapView) import('./lib/map/MapView.svelte').then(m => { MapView = m.default }) })
  function patchMap(p: Partial<ViewState>) {
    if (!mapView) return
    mapView = { ...mapView, ...p }
    history.replaceState(null, '', location.pathname + location.search + '#' + serializeHash(mapView))
  }
  const mapHome = $derived(mapView ? appHome(location.href) + location.search + '#' + serializeHash(mapView) : '')
  let catalog = $state.raw<Catalog | null>(null)
  let phase = $state<'loading' | 'done' | 'error'>('loading')
  let error = $state('')
  let settled = $state(false)

  const ind = $derived<Indicator | undefined>(catalog && want ? catalog.manifest.indicators.find(i => i.id === want!.indicator) : undefined)
  // the card's place under the id this catalog has for it (a catalog from before the one sanctuary collection: lib/names.ts)
  const names = $derived(catalog ? catalogNames(catalog.coverage.map(r => r.place_id), catalog.coverage.flatMap(r => [r.place_coll || r.coll, r.coll])) : null)
  const found = $derived(catalog && want ? placeCoverage(catalog.coverage, renameState(want, names).place) : null)
  const mapNamed = $derived(mapView ? renameState(mapView, names) : null)
  const place = $derived(found?.place ?? null)
  const idx = $derived(catalog && found ? indexCoverage(found.rows) : null)
  const term = $derived(catalog && ind && want ? catalog.manifest.vocabularies[want.vocab].terms.find(t => t.id === ind.category[want!.vocab]) ?? { id: 'other', label: 'Other' } : null)
  const missing = $derived(mapView ? '' : !want ? 'Name a card as #card=<place_id>|<metric id>, for example #card=ONMS:CINMS|erddap:dhw_5km:CRW_SST:mean.'
    : catalog && !ind ? `No metric ${want.indicator} in this catalog.`
    : catalog && !place ? `No values for ${want.place} in this catalog.`
    : '')
  // the credit: the dataset's producers and licensors, the licence, and who computed the values
  const credit = $derived.by(() => {
    if (!ind) return ''
    const names = providerNames(ind)
    return `Data: ${names.length ? names.join(', ') : ind.producer.name}. Licence: ${licenceText(ind)}. Values: Ocean Metrics.`
  })
  const home = $derived(want && place ? appHome(location.href) + location.search + placeHref({ ...DEFAULT_STATE, vocab: want.vocab, depth: want.depth, method: want.method, t: pinT }, place.id, place.coll, want.indicator) : '')

  async function drawn() {
    await tick()
    await document.fonts?.ready
    await new Promise(r => requestAnimationFrame(() => r(null)))
    settled = true
  }

  onMount(async () => {
    document.title = pageTitle(brand, mapView ? 'Map' : 'Metric card')
    try {
      // this page is one folder down (embed/): a relative data folder (the dev catalog/) is one level up
      const base = resolveDataBase(location.search, import.meta.env.DEV)
      catalog = await loadCatalog(base.startsWith('./') ? '.' + base : base)
      phase = 'done'
    } catch (e) {
      error = e instanceof Error ? e.message : String(e)
      phase = 'error'
    }
  })
  const root = $derived(phase === 'loading' ? 'loading' : phase === 'error' || missing ? 'error' : settled || mapView ? 'done' : 'loading')
</script>

<svelte:window onhashchange={() => { want = parseEmbedHash(location.hash); cursorFor(want); pinT = want?.t ?? null; mapView = asMap(location.hash); settled = false }} />

<main class="embed" class:wide={!!mapView} data-state={root} data-brand={brand}>
  {#if phase === 'error'}
    <Notice kind="error">Could not load the catalog: {error}.</Notice>
  {:else if phase === 'loading'}
    <p class="status" role="status">Loading the card…</p>
  {:else if missing}
    <Notice kind="warn">{missing}</Notice>
  {:else if catalog && mapView}
    {#if MapView}
      <MapView {catalog} view={mapNamed ?? mapView} titles={c => collTitle(c, {}, catalog?.manifest.place_sets)} onpatch={patchMap} />
      <p class="credit om-note"><a href={mapHome} target="_top">View in Ocean Metrics Dashboards</a></p>
    {:else}
      <p class="status" role="status">Loading the map…</p>
    {/if}
  {:else if catalog && want && ind && place && idx && term}
    {#key want.place + '|' + want.indicator}
      <IndicatorCard {catalog} {ind} {place} collTitle={collTitle(place.coll)} {term} vocab={want.vocab} depth={want.depth} method={want.method}
        cov={pickRow(idx, place.id, ind)} onsettled={drawn} still={want.still} />
    {/key}
    <p class="credit om-note">{credit} <a href={home} target="_top">View in Ocean Metrics Dashboards</a></p>
  {/if}
</main>

<style>
  .embed { padding: var(--space-3); max-width: 48rem; margin: 0 auto; display: grid; gap: var(--space-3); min-width: 0; width: 100%; box-sizing: border-box; }
  .embed.wide { max-width: none; }
  .status { margin: 0; color: var(--text-body); }
</style>
