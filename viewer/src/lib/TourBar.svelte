<script lang="ts">
  // the tour for meetings (lib/tour.ts): which step of how many, what this view shows, Back, Next and End. links, not buttons: each
  // step is a permalink, and Back and Forward of the browser walk the tour too. it stays at the top of the page while it scrolls.
  import { Icon } from '../../../src/icons/index.ts'
  import { stepHref } from './tour.ts'
  import type { TourAt } from './tour.ts'

  let { at, endHref }: { at: TourAt; endHref: string } = $props()
</script>

<nav class="tour" aria-label="Tour: {at.tour.title}">
  <span class="mbon-label">Tour · {at.step} of {at.n}</span>
  <span class="t">{at.tour.steps[at.step - 1].title}</span>
  <span class="om-row">
    {#if at.step > 1}<a class="pb" href={stepHref(at.id, at.step - 1)} rel="prev"><Icon name="ui-prev" size={16} />Back</a>{/if}
    {#if at.step < at.n}<a class="pb nx" href={stepHref(at.id, at.step + 1)} rel="next">Next<Icon name="ui-next" size={16} /></a>{/if}
    <a href={endHref}>End the tour</a>
  </span>
</nav>

<style>
  .tour { position: sticky; top: 0; z-index: 30; display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2) var(--space-4); padding: var(--space-2) var(--space-3); background: var(--overlay-bg); border: 1px solid var(--overlay-border); border-radius: var(--radius-md); box-shadow: var(--overlay-shadow); }
  .t { flex: 1 1 16rem; min-width: 0; font: var(--fw-semibold) var(--text-sm) / 1.3 var(--font-sans); color: var(--text-strong); }
  .pb { display: inline-flex; align-items: center; gap: 2px; padding: var(--space-1) var(--space-3); border: 1px solid var(--border-strong); border-radius: var(--radius-sm); text-decoration: none; font: var(--fw-semibold) var(--text-sm) / 1.2 var(--font-sans); color: var(--text-strong); }
  .nx { background: var(--action); border-color: transparent; color: var(--on-action); }
</style>
