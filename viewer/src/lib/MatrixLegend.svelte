<script lang="ts">
  // the key to a cell, in the Matrix's "How to read a cell" popover (audit IND-08: no longer a strip above the grid): what each
  // empty state means in one line, the statistical (not better or worse) status and trend glyphs, and short help for the words a
  // reader has to learn (IND-16): the recent window the status compares, the trend, the rows and columns, the units and the detail
  // levels. with the EOV grouping it also shows the GOOS badge and its credit.
  import { Icon } from '../../../src/icons/index.ts'
  import { STATUS_WORDS } from '@oceanmetrics/status'
  import { GOOS_CREDIT } from './credits.ts'
  import { STATE_WORDS } from './matrix.ts'
  import type { VocabId } from './data.ts'
  import type { Axes } from './hash.ts'
  import { badgeUrl } from './delivery.ts'

  /** `help`: the Matrix's key adds the short help (the orientation, and the recent window of the metrics shown: matrix.ts `windowSummary`); the Report's scorecard shows the glyphs alone */
  let { vocab, help }: { vocab: VocabId; help?: { axes: Axes; window: string } } = $props()
  const base = import.meta.env.BASE_URL
</script>

<section class="legend" class:help id="legend" aria-label="How to read a cell">
  <ul>
    <li><Icon name="cell-live" size={18} /><span><b>{STATE_WORDS.live}</b>: open it to compute or request it</span></li>
    <li><Icon name="cell-na" size={18} /><span><b>{STATE_WORDS.nodata}</b>: no values for this place</span></li>
    <li><span class="dash" aria-hidden="true">{STATE_WORDS.na}</span><span><b>not offered</b> for this kind of place</span></li>
    <li>
      <Icon name="st-above" size={18} /><Icon name="st-within" size={18} /><Icon name="st-below" size={18} />
      <span><b>status</b> relative to its own record: above, within, below (not better or worse)</span>
    </li>
    <li>
      <Icon name="tr-up" size={18} /><Icon name="tr-flat" size={18} /><Icon name="tr-down" size={18} />
      <span><b>trend</b>: up, flat, down</span>
    </li>
    <li><Icon name="st-none" size={18} /><span><b>{STATUS_WORDS.none}</b>: short record, or no status rule</span></li>
    {#if vocab === 'eov'}
      <li class="goos">
        <img src={badgeUrl(base, 'physics')} alt="Physics EOVs (GOOS EOV badge)" width="24" height="24" />
        <span>{GOOS_CREDIT}</span>
      </li>
    {/if}
  </ul>
  {#if help}
  <p><b>Status</b> compares the mean of the recent window ({help.window}) with the series’ own record: above or below when it is more than 1 SD from the long-term mean. It says how this place compares with its own past, never better or worse.</p>
  <p><b>Trend</b> is the change across that same window, by a straight-line fit: up or down when it is more than 1 SD, else flat.</p>
  <p><b>Rows and columns</b>: {help.axes === 'places' ? 'places down the side, grouped by collection; metrics across, grouped by section' : 'metrics down the side, grouped by section; places across, grouped by collection'}. “Places as rows” swaps them.</p>
  <p><b>Units</b> are each metric’s own, under its name, with its time step (“by year”: one value a year). Point at the unit for it in words.</p>
  <p><b>Detail</b>: the value only; with the recent record (a small line of the last periods); or with the source (the values file and the status method).</p>
  {/if}
</section>

<style>
  .legend { padding: var(--space-2) var(--space-3); background: var(--bg-tint); border-radius: var(--radius-md); }
  .help { display: grid; gap: var(--space-2); padding: 0; background: none; }
  ul { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: var(--space-1) var(--space-4); }
  .help ul { display: grid; }
  li { display: inline-flex; align-items: center; gap: var(--space-1); }
  li, p { margin: 0; font: var(--type-small); font-size: 0.8125rem; color: var(--text-body); }
  li :global(svg) { color: var(--text-strong); flex: none; }
  b { color: var(--text-strong); font-weight: var(--fw-semibold); }
  .dash { display: inline-grid; place-items: center; width: 18px; }
  .goos img { border-radius: 50%; flex: none; }
</style>
