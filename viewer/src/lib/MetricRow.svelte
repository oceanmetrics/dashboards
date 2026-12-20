<script lang="ts">
  // one metric of the Place view as a row (audit IND-10): its title, the last value with its unit and period, the sparkline of the
  // coverage row and the status and trend glyphs, in the shared card's words (@oceanmetrics/catalog `cardsFor`, through place.ts
  // `placeCard`). a click opens the whole card under it (IndicatorCard: the chart, the switches, the table, the downloads); the
  // card reads its values file only then, so a place of 45 metrics reads none until one is opened.
  import { Icon } from '../../../src/icons/index.ts'
  import type { IconName } from '../../../src/icons/index.ts'
  import type { MethodId } from '@oceanmetrics/status'
  import type { CoverageRow } from '../../../src/coverage/build.ts'
  import type { Catalog, Indicator, Term, VocabId } from './data.ts'
  import type { Depth } from './hash.ts'
  import type { Place } from './matrix.ts'
  import { placeCard, rowLabel } from './place.ts'
  import IndicatorCard from './IndicatorCard.svelte'
  import Spark from './Spark.svelte'

  interface Props {
    catalog: Catalog
    ind: Indicator
    place: Place
    collTitle: string
    term: Term
    vocab: VocabId
    depth: Depth
    method: MethodId | null
    cov: CoverageRow | null
    open: boolean
    ontoggle: () => void
  }
  let { catalog, ind, place, collTitle, term, vocab, depth, method, cov, open, ontoggle }: Props = $props()
  const card = $derived(placeCard(catalog.manifest, ind, place.id, cov, catalog.base))
</script>

<li class="mr" class:open data-ind={ind.id}>
  <button type="button" class="rh" aria-expanded={open} aria-label={rowLabel(card, ind)} onclick={ontoggle}>
    <Icon name={open ? 'ui-collapse' : 'ui-expand'} size={16} />
    <span class="t">{card?.title ?? ind.title}</span>
    {#if card}
      <span class="v">{card.value}{card.unit ? ` ${card.unit}` : ''} <span class="om-count">{card.period}</span></span>
      <span class="sp">{#if cov?.spark}<Spark spark={cov.spark} width={80} height={20} />{/if}</span>
      <span class="st" title={card.statusWord}><Icon name={card.glyph as IconName} size={18} />{#if card.trendGlyph}<Icon name={card.trendGlyph as IconName} size={18} />{/if}<span class="w">{card.statusWord}</span></span>
    {:else}
      <span class="v om-count">no values here</span>
    {/if}
  </button>
  {#if open}
    <div class="body"><IndicatorCard {catalog} {ind} {place} {collTitle} {term} {vocab} {depth} {method} {cov} inRow /></div>
  {/if}
</li>

<style>
  .mr { border-bottom: 1px solid var(--divider); }
  .rh {
    width: 100%; display: grid; grid-template-columns: 1rem minmax(0, 1fr) auto 5rem 13rem; align-items: center; gap: var(--space-1) var(--space-3);
    padding: var(--space-2) var(--space-2); border: 0; background: none; text-align: left; cursor: pointer; color: var(--text-strong); font: var(--type-small);
  }
  .rh:hover, .open > .rh { background: var(--control-hover); }
  .rh > :global(svg) { color: var(--label-color); }
  .t { font-weight: var(--fw-semibold); overflow-wrap: anywhere; }
  .v { font-variant-numeric: tabular-nums; white-space: nowrap; text-align: right; }
  .st { display: inline-flex; align-items: center; gap: 2px; color: var(--text-body); }
  .w { margin-left: var(--space-1); }
  .body { padding: var(--space-2) 0 var(--space-4) var(--space-5); }
  @media (max-width: 640px) {
    .rh { grid-template-columns: 1rem minmax(0, 1fr) auto; }
    .sp { display: none; }
    .st { grid-column: 2 / -1; }
    .body { padding-left: 0; }
  }
</style>
