<script lang="ts">
  // the bar above the grid (audit IND-08): one sentence with one count of the metrics (matrix.ts `barHead`: those with values, of the
  // ones chosen, and the switch that shows the others), the cells by status (@oceanmetrics/catalog rollups), the key to a cell in a
  // popover ("How to read a cell": MatrixLegend), then one row of the Matrix's own controls: the sorts of the places and of the
  // metrics (two native selects, which write the order's ps and is), the detail level, places as rows, the place search chip and
  // the pager (60 places a page, page= in the hash; the pages are links, so each is a permalink). the rules are in matrix.ts and
  // src/report/order.ts; this only wires them.
  import { Button, Select } from '@marinebon/ui'
  import { Icon } from '../../../src/icons/index.ts'
  import { INDICATOR_SORT_WORDS, PLACE_SORT_WORDS } from '../../../src/report/order.ts'
  import type { IndicatorSort, OrderSpec, PlaceSort } from '../../../src/report/order.ts'
  import { setIndicatorSort, setPlaceSort } from './pick/order.ts'
  import { barHead, CELLS_LEAD, COUNT_PARTS, latestOf, pageText } from './matrix.ts'
  import type { BarCounts, Paged, Rollups } from './matrix.ts'
  import { DEPTHS } from './hash.ts'
  import type { Depth, ViewState } from './hash.ts'
  import Popover from './pick/Popover.svelte'
  import MatrixLegend from './MatrixLegend.svelte'

  interface Props {
    /** the places on display (every page), the metrics chosen and how many of them have no value here */
    counts: BarCounts
    summary: Rollups
    paged: Paged
    order: OrderSpec
    view: Pick<ViewState, 'vocab' | 'depth' | 'axes' | 'q'>
    /** the recent window of the metrics shown, for the key */
    statusWindow: string
    onchange: (patch: Partial<ViewState>) => void
    onorder: (o: OrderSpec) => void
    /** the href of a page of the grid */
    pageHref: (page: number) => string
  }
  let { counts, summary, paged, order, view, statusWindow, onchange, onorder, pageHref }: Props = $props()

  // the sorts the select offers; a sort chosen elsewhere (north to south, custom: the Order control) is offered too, so it shows
  const P_KEYS: PlaceSort[] = ['az', 'above', 'below', 'recent']
  const I_KEYS: IndicatorSort[] = ['az', 'series', 'above', 'below']
  const withCurrent = <S extends string>(keys: S[], cur: S) => (keys.includes(cur) ? keys : [...keys, cur])
  const pOpts = $derived(withCurrent(P_KEYS, order.places.sort).map(k => ({ value: k, label: k === 'az' ? 'Name, A to Z' : PLACE_SORT_WORDS[k] })))
  const iOpts = $derived(withCurrent(I_KEYS, order.indicators.sort).map(k => ({ value: k, label: INDICATOR_SORT_WORDS[k] })))
  const latest = $derived(latestOf(summary.places))
  // the detail levels in plain words (the hash keeps skim, swim, dive)
  const DEPTH_WORDS: Record<Depth, string> = { skim: 'Value only', swim: 'With the recent record', dive: 'With the source' }
  const dOpts = DEPTHS.map(d => ({ value: d, label: DEPTH_WORDS[d] }))

  let key: { show: () => void } | undefined = $state()
  /** Help ▾ → How to read a cell */
  export function showKey() { key?.show() }
</script>

<section class="mbar" aria-label="Summary, sort and pages of the matrix">
  <div class="top">
    <p class="sum" role="status" aria-live="polite">
      <span class="h">{barHead(counts)}{latest ? `, latest ${latest}` : ''}.</span>
      <span class="c">{CELLS_LEAD}</span>
      {#each COUNT_PARTS as c, n (c.k)}
        <span class="c"><Icon name={c.glyph} size={16} />{summary.total[c.k].toLocaleString('en-US')} {c.word}{n < COUNT_PARTS.length - 1 ? ',' : '.'}</span>
      {/each}
    </p>
    {#if counts.empty}
      <Button variant="quiet" size="sm" pressed={counts.showEmpty} onclick={() => onchange({ showEmpty: !counts.showEmpty })}>
        {counts.showEmpty ? `Hide the ${counts.empty} without values` : `Show the ${counts.empty} without values`}
      </Button>
    {/if}
    <Popover bind:this={key} bare end label="How to read a cell" kicker="How to read a cell" icon="ui-help">
      {#snippet children()}<MatrixLegend vocab={view.vocab} help={{ axes: view.axes, window: statusWindow }} />{/snippet}
    </Popover>
  </div>
  <div class="ctl">
    <div class="sel"><Select label="Sort places" value={order.places.sort} options={pOpts} onchange={(v: string) => onorder(setPlaceSort(order, v as PlaceSort))} /></div>
    <div class="sel"><Select label="Sort metrics" value={order.indicators.sort} options={iOpts} onchange={(v: string) => onorder(setIndicatorSort(order, v as IndicatorSort))} /></div>
    <div class="sel"><Select label="Detail" value={view.depth} options={dOpts} onchange={(v: string) => onchange({ depth: v as Depth })} /></div>
    <Button variant="quiet" size="sm" pressed={view.axes === 'places'} onclick={() => onchange({ axes: view.axes === 'places' ? 'indicators' : 'places' })}>Places as rows</Button>
    {#if view.q}
      <Button variant="quiet" size="sm" aria-label="Clear the place search “{view.q}”" onclick={() => onchange({ q: '' })}>“{view.q}” <Icon name="ui-close" size={14} /></Button>
    {/if}
    {#if paged.pages > 1}
    <nav class="pager" aria-label="Pages of places">
      <span class="mbon-label">Pages</span>
      <span class="pg">
        {#if paged.page > 1}<a class="pb" href={pageHref(paged.page - 1)} aria-label="Previous page of places"><Icon name="ui-prev" size={16} />Previous</a>
        {:else}<span class="pb off" aria-hidden="true"><Icon name="ui-prev" size={16} />Previous</span>{/if}
        <span class="at">{pageText(paged)} · page {paged.page} of {paged.pages}</span>
        {#if paged.page < paged.pages}<a class="pb" href={pageHref(paged.page + 1)} aria-label="Next page of places">Next<Icon name="ui-next" size={16} /></a>
        {:else}<span class="pb off" aria-hidden="true">Next<Icon name="ui-next" size={16} /></span>{/if}
      </span>
    </nav>
    {/if}
  </div>
</section>

<style>
  .mbar { display: grid; gap: var(--space-3); min-width: 0; }
  .top { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2) var(--space-3); min-width: 0; }
  .sum { flex: 1 1 24rem; display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-1) var(--space-2); margin: 0; font: var(--type-small); color: var(--text-body); }
  .h { font-weight: var(--fw-semibold); color: var(--text-strong); }
  .c { display: inline-flex; align-items: center; gap: 2px; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .c :global(svg) { color: var(--label-color); }
  .ctl { display: flex; flex-wrap: wrap; align-items: flex-end; gap: var(--space-3) var(--space-4); }
  .sel { min-width: 11rem; }
  .pager { display: flex; flex-direction: column; gap: var(--space-1); }
  .pg { display: inline-flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); font: var(--type-small); color: var(--text-body); min-height: 2.25rem; }
  .at { font-variant-numeric: tabular-nums; color: var(--text-strong); }
  .pb { display: inline-flex; align-items: center; gap: 2px; padding: var(--space-1) var(--space-2); border: 1px solid var(--border-strong); border-radius: var(--radius-sm); background: var(--control-bg); color: var(--text-strong); text-decoration: none; font: var(--type-small); }
  a.pb:hover { border-color: var(--accent); }
  .pb.off { opacity: 0.45; }
  @media (max-width: 640px) {
    .sel { flex: 1 1 10rem; min-width: 0; }
    .pager { flex-basis: 100%; }
    .at { flex-basis: 100%; order: -1; }
  }
</style>
