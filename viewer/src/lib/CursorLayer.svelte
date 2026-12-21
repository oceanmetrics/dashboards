<script lang="ts">
  // the shared time cursor over one chart (TimeChart, SmallChart, StackChart), when the page has one (cursorState.svelte.ts):
  // a vertical rule at the period this series reads the cursor at, a ring on its value and its words beside the rule, over the
  // chart in its own coordinates. it is also the chart's slider for the cursor: a pointer shows the date under it on every
  // chart of the page, a click or a tap pins it (the hash's `t`); the arrow keys, Home and End move it along this series'
  // periods, Enter or Space pins, Escape unpins. the rules are cursor.ts. no stylesheet: its few styles are inline, so the
  // embed and the Report share it without a stylesheet of its own; colours are tokens, the focus ring is the kit's.
  import type { Grain } from '@oceanmetrics/status'
  import { cursorAt, cursorLabel, edgeIndex, nearestIndex, readout, resolve, sameCursor, stepIndex, valueText } from './cursor.ts'
  import type { SharedCursor } from './cursorState.svelte.ts'

  /** a chart as its cursor reads it */
  interface On {
    /** the chart's size and plot, in its own coordinates */
    w: number
    h: number
    plot: { x0: number; y0: number; x1: number; y1: number }
    /** every period of the series, a gap too (chart.ts `slots`) */
    slots: { t: string; x: number; y: number | null }[]
    /** each period's value (null for a gap), said with `decimals` and `unit`; or, for a chart of shares, its words (`texts`) */
    values?: (number | null)[]
    decimals?: number
    unit?: string
    texts?: (string | null)[]
    grain: Grain
    /** what the chart is, for its slider's name: "Sea surface temperature, Florida Keys" */
    name: string
  }
  let { cur, on }: { cur: SharedCursor; on: On } = $props()

  const texts = $derived(on.texts ?? (on.values ?? []).map(v => valueText(v, on.decimals ?? 2, on.unit ?? '')))
  const slots = $derived(on.slots)
  const grain = $derived(on.grain)
  const periods = $derived(slots.map(s => s.t))
  const xs = $derived(slots.map(s => s.x))
  const has = $derived(texts.map(t => t != null))
  const shown = $derived(cur.shown)
  const r = $derived(resolve(periods, has, grain, shown))
  const words = $derived(r && shown ? readout(r, periods[r.i], grain, texts[r.i], shown) : '')
  const mark = $derived(r ? slots[r.i] : null)
  // the date shown is the pinned one (a solid rule), or one under the pointer or the keys (dashed)
  const pinned = $derived(!!shown && sameCursor(shown, cur.pinned))
  const label = $derived(cur.sayDate && shown ? `${cursorLabel(shown)}: ${words}` : words)
  // the words sit beside the rule, on its left in the right half of the plot
  const left = $derived(!!mark && mark.x > (on.plot.x0 + on.plot.x1) / 2)

  let el: HTMLElement | undefined = $state()
  // focused from the keyboard: the keys hold the date until the focus leaves (a click or a tap focuses too, and does not)
  let kbd = false
  let ki = -1
  const at = (i: number) => (i < 0 ? null : cursorAt(periods[i], grain))
  const xOf = (e: MouseEvent) => { const b = el!.getBoundingClientRect(); return (e.clientX - b.left) * (on.w / (b.width || on.w)) }

  function pointer(e: PointerEvent) { cur.hover = at(nearestIndex(xs, has, xOf(e))) }
  function leave() { if (!kbd) cur.hover = null }
  function click(e: MouseEvent) {
    ki = nearestIndex(xs, has, xOf(e))
    const c = at(ki)
    if (c) cur.pin(c)
  }
  function focus() {
    kbd = el!.matches(':focus-visible')
    if (!kbd) return
    ki = r && has[r.i] ? r.i : edgeIndex(has, 'last')
    cur.hover = at(ki)
  }
  // Tab to the next chart keeps the date under the keys; out of the charts, the pinned one shows again
  function blur(e: FocusEvent) {
    kbd = false
    ki = -1
    if (!(e.relatedTarget as Element | null)?.matches('[role=slider]')) cur.hover = null
  }
  function key(e: KeyboardEvent) {
    let i = ki >= 0 ? ki : r ? r.i : -1
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') i = stepIndex(has, i, -1)
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') i = stepIndex(has, i, 1)
    else if (e.key === 'Home') i = edgeIndex(has, 'first')
    else if (e.key === 'End') i = edgeIndex(has, 'last')
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); const c = at(i); if (c) cur.pin(c); return }
    else if (e.key === 'Escape' && cur.pinned) { e.preventDefault(); e.stopPropagation(); cur.pin(null); return }
    else return
    e.preventDefault()
    kbd = true
    ki = i
    cur.hover = at(i)
  }
</script>

<div bind:this={el} role="slider" tabindex="0" aria-label="Date on the chart: {on.name}" aria-describedby={cur.hintId ?? undefined}
  aria-valuemin={0} aria-valuemax={Math.max(0, slots.length - 1)} aria-valuenow={r ? r.i : 0}
  aria-valuetext={r && shown ? `${cursorLabel(shown)}: ${words}${pinned ? ', pinned' : ''}` : 'no date chosen'}
  style="position:absolute;inset:0 auto auto 0;width:{on.w}px;height:{on.h}px;cursor:crosshair;touch-action:pan-y"
  onpointermove={pointer} onpointerdown={pointer} onpointerleave={leave} onclick={click} onkeydown={key} onfocus={focus} onblur={blur}>
  {#if mark && r}
    <!-- the rule is solid at a pinned date the series has, dashed under the pointer or the keys, or away from the date -->
    <svg width={on.w} height={on.h} viewBox="0 0 {on.w} {on.h}" aria-hidden="true" stroke="currentColor" style="display:block;overflow:visible;pointer-events:none;color:var(--text-strong)">
      <line x1={mark.x} x2={mark.x} y1={on.plot.y0} y2={on.plot.y1} stroke-width={pinned ? 1.6 : 1.2} stroke-dasharray={pinned && r.kind === 'at' ? null : '4 3'} />
      {#if mark.y != null}<circle cx={mark.x} cy={mark.y} r="4.4" stroke-width="2" style="fill:var(--bg-surface)" />{/if}
      <text x={left ? mark.x - 6 : mark.x + 6} y={on.plot.y0 + 11} text-anchor={left ? 'end' : 'start'} fill="currentColor" stroke-width="4" stroke-linejoin="round" paint-order="stroke"
        style="font:600 11px var(--font-mono);stroke:var(--bg-surface)">{label}</text>
    </svg>
  {/if}
</div>
