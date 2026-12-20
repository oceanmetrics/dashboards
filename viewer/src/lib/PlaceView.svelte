<script lang="ts">
  // the Place view: every metric that has coverage for one place, one row each (audit IND-10), grouped by the chosen vocabulary
  // (leads first, "more in this series" collapsed). a row says the shared card's words (value, period, status, trend) and opens the
  // whole card under it on a click; each card reads only its own values file, when it is opened, and computes its status in the
  // browser with @oceanmetrics/status. the view is a permalink: #view=place&place=<id>[&coll=][&vocab=][&method=][&ind=].
  // with `ind=` the metric the reader opened comes first ("You opened"): its card, or, when the place has no values
  // for it, a "not computed yet" card with the ways forward. a breadcrumb leads back to the Matrix cell it came from.
  // the one page of a place is the Places app's (map first): the view leads with a link to it and to the Dashboards Map of the
  // place (IND-02), so the two do not compete. a place no metric covers is looked up in the gazetteer (App, `lookup`): a place
  // the gazetteer does not hold says so, with a search of the places (IND-15).
  import { onMount, tick, untrack } from 'svelte'
  import { METHOD_NOTES } from '@oceanmetrics/status'
  import { Button, Notice } from '@marinebon/ui'
  import { Icon } from '../../../src/icons/index.ts'
  import { placesPageHref, placesSearchHref } from './data.ts'
  import type { Catalog, Indicator, Layers } from './data.ts'
  import { badgeUrl } from './delivery.ts'
  import { groupHref, METHOD_IDS, placeHref } from './hash.ts'
  import type { ViewState } from './hash.ts'
  import { cellModel, indexCoverage, pickRow, shortPlaceName, STATE_WORDS } from './matrix.ts'
  import { computedGroups } from './nextSteps.ts'
  import NextSteps from './NextSteps.svelte'
  import { coveredIndicators, groupCards, METHOD_WORDS, placeCoverage } from './place.ts'
  import { asIcon } from './icons.ts'
  import IndicatorCard from './IndicatorCard.svelte'
  import MetricRow from './MetricRow.svelte'
  import PlacePicker from './pick/PlacePicker.svelte'
  import IndicatorPicker from './pick/IndicatorPicker.svelte'
  import { placesWithValue } from './pick/indicatorsTree.ts'
  import { placeLabel } from './pick/places.ts'
  import { watchPlaceHref } from '../../../src/report/watch.ts'
  import type { CoverageIndex, Place } from './matrix.ts'

  interface Props {
    catalog: Catalog
    view: ViewState
    titles: (coll: string) => string
    /** every place's coverage (the place picker's list) and the gazetteer's layers */
    idxAll: CoverageIndex
    layers?: Layers
    /** href of "Back to the matrix" (the Matrix state the reader came from, with the cell it opened this place from) */
    backHref: string
    /** href of the Dashboards Map with this place selected (and the metric opened) */
    mapHref: string
    /** a place no metric covers, looked up in the gazetteer: being read, not there, the gazetteer's place, or null (unread: it failed) */
    lookup?: 'looking' | 'missing' | Place | null
    onpatch: (p: Partial<ViewState>) => void
    /** ms from the start of the view until the lead cards have loaded (or failed) */
    onready?: (ms: number) => void
    /** performance.now() when the view was entered; 0 for a cold page */
    t0?: number
  }
  let { catalog, view, titles, idxAll, layers = {}, backHref, mapHref, lookup = null, onpatch, onready, t0 = 0 }: Props = $props()

  const base = import.meta.env.BASE_URL

  const found = $derived(placeCoverage(catalog.coverage, view.place ?? ''))
  const place = $derived(found.place)
  const idx = $derived(indexCoverage(found.rows))
  const covered = $derived(place ? coveredIndicators(idx, place.id, catalog.manifest.indicators) : [])
  // the indicator the reader opened, when the place has values for it (its card first) or not (a card with the ways forward)
  const opened = $derived(view.ind ? catalog.manifest.indicators.find(i => i.id === view.ind) ?? null : null)
  const openedHere = $derived(opened != null && covered.some(i => i.id === opened.id))
  const openedModel = $derived(opened && place && !openedHere ? cellModel(opened, place, null) : null)
  // the cards below hold the others: the opened one is above, not twice
  const rest = $derived(openedHere ? covered.filter(i => i.id !== opened?.id) : covered)
  const groups = $derived(groupCards(rest, catalog.manifest.vocabularies, view.vocab))
  // every place's rows, only when a not-offered indicator asks which groups it is computed for
  const allIdx = $derived(openedModel?.kind === 'na' ? indexCoverage(catalog.coverage) : null)
  const openedGroup = $derived(openedModel?.kind === 'na' && opened && allIdx ? computedGroups(allIdx, opened) : [])
  // the rows read nothing: only the card the URL opened loads its values before the view is ready
  const leadCount = $derived(openedHere ? 1 : 0)
  const withStatus = $derived(place ? covered.filter(i => pickRow(idx, place.id, i)?.status).length : 0)
  const covRow = (indId: string) => {
    const ind = covered.find(i => i.id === indId)
    return place && ind ? pickRow(idx, place.id, ind) : null
  }

  // ---- the pickers: another place (keeping the indicator when it has it), another indicator (its card comes first) ----
  const chosenInd = $derived(new Set(view.ind ? [view.ind] : []))
  const hasHere = $derived(placesWithValue(idx, place ? [place] : [], catalog.manifest.indicators))
  function choosePlace(c: { coll: string; placeId: string | null }) {
    if (!c.placeId) return
    const keep = view.ind && catalog.manifest.indicators.some(i => i.id === view.ind && pickRow(idxAll, c.placeId!, i)?.last_value != null)
    onpatch({ place: c.placeId, coll: c.coll, ind: keep ? view.ind : null, cell: null })
  }
  let lastInd = untrack(() => view.ind)
  $effect(() => { if (view.ind !== lastInd) { lastInd = view.ind; if (view.ind) focusCard() } })

  // ---- ready: every lead card has loaded or failed ----
  let settled = 0
  let reported = false
  function onsettled() {
    settled++
    if (!reported && settled >= leadCount && leadCount > 0) {
      reported = true
      onready?.(Math.round(performance.now() - t0))
      if (view.ind) focusCard()
    }
  }

  // ---- a card the URL points at: its series opens, the page scrolls to it ----
  const openSeries = $state<Record<string, boolean>>({})
  $effect(() => {
    if (!view.ind) return
    for (const g of groups) for (const s of g.series) if (s.more.some(i => i.id === view.ind)) openSeries[`${g.term.id}|${s.series}`] = true
  })
  async function focusCard() {
    await tick()
    const el = document.querySelector<HTMLElement>(`article.card[data-ind="${CSS.escape(view.ind ?? '')}"]`)
    if (!el) { title?.focus({ preventScroll: true }); return }
    // the opened indicator is the first card: show the page from its top (breadcrumb, place) rather than the card alone
    if (el.closest('.you')) window.scrollTo(0, 0)
    else el.scrollIntoView({ block: 'start' })
    el.querySelector<HTMLElement>('h4')?.focus?.({ preventScroll: true })
  }

  let title: HTMLElement | undefined = $state()
  onMount(async () => {
    await tick()
    if (!leadCount) { reported = true; onready?.(Math.round(performance.now() - t0)) }
    if (view.ind) focusCard()
    else {
      window.scrollTo(0, 0)
      title?.focus({ preventScroll: true })
    }
  })

  const nCards = (g: { series: { more: unknown[] }[] }) => g.series.reduce((n, s) => n + 1 + s.more.length, 0)
  let badgeMissing = $state<Record<string, boolean>>({})
  // the rows opened by a click (not in the URL: the opened metric is `ind=`, at the top)
  const openRows = $state<Record<string, boolean>>({})
</script>

<div class="pv">
  {#if !place}
    <p class="crumb"><a class="back" href={backHref}><Icon name="ui-prev" size={16} />Back to the matrix</a></p>
    {#if lookup === 'looking'}
      <p class="om-note" role="status">Looking for <code>{view.place}</code> in the gazetteer…</p>
    {:else if lookup === 'missing'}
      <Notice kind="error"><code>{view.place}</code> is not a place in the gazetteer: the link may be mistyped or out of date. <a href={placesSearchHref(view.place ?? '')}>Search the places</a> or go <a href={backHref}>back to the matrix</a>.</Notice>
    {:else}
      <Notice kind="warn">No metric is computed yet for {lookup ? lookup.name : ''} <code>{view.place}</code> in this catalog. {#if lookup}<a href={placesPageHref(lookup.id)}>Its page in Places</a> shows it on the map.{/if} <a href={backHref}>Back to the matrix</a>: each empty cell of this place can be computed in ERDDAP Places or asked for.</Notice>
    {/if}
  {:else}
    <nav class="crumb" aria-label="Breadcrumb">
      <ol>
        <li><a class="back" href={backHref}><Icon name="ui-prev" size={16} />Matrix</a></li>
        {#if opened}
          <li><a href={placeHref(view, place.id, place.coll)}>{shortPlaceName(place.name)}</a></li>
          <li aria-current="page">{opened.short}</li>
        {:else}
          <li aria-current="page">{shortPlaceName(place.name)}</li>
        {/if}
      </ol>
    </nav>
    <header class="top">
      <span class="mbon-label">Place · {titles(place.coll)}</span>
      <h2 class="om-h2" id="pv-title" tabindex="-1" bind:this={title}>{place.name}</h2>
      <p class="go om-row">
        <a class="lead first" href={placesPageHref(place.id)} target="_blank" rel="noopener"><Icon name="view-place" size={18} />Its page in Places: the map and everything known there<Icon name="ui-external" size={14} /><span class="mbon-sr-only"> (opens in a new tab)</span></a>
        <a class="lead" href={mapHref}><Icon name="view-map" size={18} />On the Dashboards Map</a>
      </p>
      <p class="meta om-meta">id <code>{place.id}</code> <span aria-hidden="true">·</span> <a href={watchPlaceHref(place.id, place.name)} target="_blank" rel="noopener">Watch this place (email alerts)<span class="mbon-sr-only"> (opens in a new tab)</span></a> <span aria-hidden="true">·</span> {covered.length} {covered.length === 1 ? 'metric' : 'metrics'}, {withStatus} with a status relative to {covered.length === 1 ? 'its' : 'their'} own record. Open a row for its chart, sources and downloads.</p>
    </header>
    {#if view.ind && !opened}<Notice kind="warn">The metric <code>{view.ind}</code> is not in this catalog: it may have been renamed or retired. Choose one with “Jump to a metric”.</Notice>{/if}

    <section class="controls om-controls" aria-label="Place view controls">
      <PlacePicker mode="place" idx={idxAll} universe={idxAll.places} {layers} label={placeLabel(place)} current={place.id} onchoose={choosePlace} />
      <IndicatorPicker mode="single" label={opened ? opened.short : 'Jump to a metric'} indicators={catalog.manifest.indicators} vocabs={catalog.manifest.vocabularies}
        vocab={view.vocab} onvocab={v => onpatch({ vocab: v })} chosen={chosenInd} withValues={hasHere} nPlaces={1} canShowEmpty
        hintOf={i => (hasHere.get(i.id)?.size ? '' : 'not computed yet')} onchoose={id => onpatch({ ind: id })} />
      <div class="group om-stack-s" role="group" aria-label="Status method">
        <span class="mbon-label">Status method</span>
        <div class="row om-row">
          <Button variant="quiet" size="sm" pressed={view.method == null} onclick={() => onpatch({ method: null })}>Each metric’s own</Button>
          {#each METHOD_IDS as m (m)}
            <Button variant="quiet" size="sm" pressed={view.method === m} title={METHOD_NOTES[m]} onclick={() => onpatch({ method: m })}>{METHOD_WORDS[m]}</Button>
          {/each}
        </div>
      </div>
      <p class="note om-note-w">{view.method ? `${METHOD_NOTES[view.method]} Applies to every continuous metric at its status time step.` : 'Each metric uses its own status method; change one card or all of them.'}</p>
    </section>

    {#if opened}
      {@const term = catalog.manifest.vocabularies[view.vocab].terms.find(t => t.id === opened.category[view.vocab]) ?? { id: 'other', label: 'Other' }}
      <section class="you om-stack-s" aria-labelledby="you-h">
        <h3 id="you-h" class="mbon-label">You opened</h3>
        {#if openedHere}
          {#key opened.id}<IndicatorCard catalog={catalog} ind={opened} {place} collTitle={titles(place.coll)} {term} vocab={view.vocab} depth={view.depth}
            method={view.method} cov={covRow(opened.id)} focused {onsettled} />{/key}
        {:else if openedModel}
          <article class="card pending" data-ind={opened.id} data-kind={openedModel.kind} aria-labelledby="t-pending">
            <h4 id="t-pending" tabindex="-1">{opened.title}</h4>
            <p class="state"><Icon name={openedModel.stateIcon ?? 'cell-na'} size={18} />{openedModel.kind === 'na' ? `Not offered for ${titles(place.coll)}` : STATE_WORDS[openedModel.kind === 'live' ? 'live' : 'nodata']}</p>
            <NextSteps ind={opened} {place} kind={openedModel.kind as 'live' | 'nodata' | 'na'} reason={openedModel.reason} groupTitle={titles(place.coll)}
              groups={openedGroup} titles={titles} groupHref={c => groupHref(view, c)} />
          </article>
        {/if}
      </section>
      {#if groups.length}<h3 class="mbon-label all">Other metrics for this place</h3>{/if}
    {/if}

    {#each groups as g (g.term.id)}
      {@const gi = asIcon(g.term.glyph)}
      <section class="grp om-stack" aria-labelledby="g-{g.term.id}">
        <h3 id="g-{g.term.id}" class="gh">
          {#if view.vocab === 'eov' && !badgeMissing[g.term.id]}
            <img class="badge" src={badgeUrl(base, g.term.id)} alt="{g.term.label} (GOOS EOV badge)" width="32" height="32" onerror={() => (badgeMissing[g.term.id] = true)} />
          {/if}
          {#if gi}<Icon name={gi} size={20} />{/if}
          <span class="mbon-label">{g.term.label}</span>
          <span class="count om-count">{nCards(g)}</span>
        </h3>
        <ul class="rows">
          {#each g.series as s (s.series)}
            {#snippet row(ind: Indicator)}
              <MetricRow {catalog} {ind} {place} collTitle={titles(place.coll)} term={g.term} vocab={view.vocab} depth={view.depth} method={view.method}
                cov={covRow(ind.id)} open={!!openRows[ind.id]} ontoggle={() => (openRows[ind.id] = !openRows[ind.id])} />
            {/snippet}
            {@render row(s.lead)}
            {#if s.more.length}
              <li>
                <details class="more" bind:open={openSeries[`${g.term.id}|${s.series}`]}>
                  <summary>{s.more.length} more in this series: {s.title}</summary>
                  {#if openSeries[`${g.term.id}|${s.series}`]}<ul class="rows">{#each s.more as ind (ind.id)}{@render row(ind)}{/each}</ul>{/if}
                </details>
              </li>
            {/if}
          {/each}
        </ul>
      </section>
    {/each}
    {#if groups.length === 0}<p class="note om-note-w">No metric has coverage for this place.</p>{/if}
  {/if}
</div>

<style>
  .pv { display: grid; gap: var(--space-4); min-width: 0; }
  .crumb ol { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-1); font: var(--type-small); color: var(--text-body); }
  .crumb li + li::before { content: '\203A'; margin-right: var(--space-1); color: var(--text-body); }
  .crumb [aria-current] { color: var(--text-strong); font-weight: var(--fw-semibold); }
  .you > h3, .all { margin: var(--space-2) 0 0; color: var(--label-color); }
  .pending { display: grid; gap: var(--space-2); padding: var(--space-4); background: var(--bg-surface); border: 1px solid var(--accent); box-shadow: 0 0 0 2px var(--accent); border-radius: var(--radius-md); max-width: 34rem; min-width: 0; }
  .pending h4 { margin: 0; font: var(--fw-semibold) var(--text-md) / 1.25 var(--font-display); color: var(--text-strong); }
  .pending h4:focus { outline: none; }
  .state { margin: 0; display: flex; align-items: center; gap: var(--space-2); font: var(--type-small); color: var(--text-body); }
  .back { display: inline-flex; align-items: center; gap: var(--space-1); font: var(--fw-semibold) var(--text-sm) / 1.2 var(--font-sans); }
  .top { display: grid; gap: var(--space-1); min-width: 0; }
  .gh { display: flex; align-items: center; gap: var(--space-2); margin: var(--space-3) 0 0; color: var(--label-color); font-size: inherit; }
  .gh :global(svg) { color: var(--label-color); }
  .badge { width: 32px; height: 32px; border-radius: 50%; flex: none; }
  .rows { list-style: none; margin: 0; padding: 0; border-top: 1px solid var(--divider); max-width: 66rem; }
  .rows .rows { border: 0; }
  .go { gap: var(--space-2) var(--space-3); margin: var(--space-2) 0; }
  .lead { display: inline-flex; align-items: center; gap: var(--space-1); padding: var(--space-2) var(--space-3); border: 1px solid var(--border-strong); border-radius: var(--radius-sm); text-decoration: none; font: var(--fw-semibold) var(--text-sm) / 1.3 var(--font-sans); color: var(--text-strong); }
  .first { background: var(--action); border-color: transparent; color: var(--on-action); }
  .more { margin: var(--space-1) 0 var(--space-1) var(--space-5); background: var(--bg-tint); border-radius: var(--radius-md); padding: 0 var(--space-3); font: var(--type-small); color: var(--text-body); }
  .more > summary { cursor: pointer; padding: var(--space-2) 0; list-style: none; display: flex; align-items: center; gap: var(--space-2); }
  .more > summary::-webkit-details-marker { display: none; }
  .more > summary::before { content: '+'; font: var(--fw-bold) 1rem / 1 var(--font-mono); color: var(--label-color); width: 1rem; }
  .more[open] > summary::before { content: '–'; }
  @media (max-width: 640px) { .more { margin-left: 0; } }
</style>
