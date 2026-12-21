<script lang="ts">
  // the place picker's map, in `<om-place-picker>`'s `map` slot: CARTO's style of the theme (no GEBCO tiers: a small map) and
  // the shown collection's places from the gazetteer's PMTiles, drawn and kept in step with the picker by
  // `@oceanmetrics/places-ui/map` `bindPickerMap` (a click chooses a place, the place under the pointer lights its row, a
  // collection is framed when it is shown, the chosen places are lit by feature state). a collection with no PMTiles of ours
  // (the Marine Regions reference layers, the FAO high seas) draws nothing and the table still chooses. loaded the first time
  // a collection's places are shown: its own small chunk, which loads the map's chunk (MapLibre: map JS in scripts/size-budget.mjs).
  import { onMount } from 'svelte'
  import { bindPickerMap } from '@oceanmetrics/places-ui/map'
  import type { OmPlacePicker, PickBounds } from '@oceanmetrics/places-ui'
  // MapLibre and the basemap come through the map's own chunk (MapCanvas.svelte's module script), never imported here
  import { MlMap, NavigationControl, setupMap, themeStyle } from '../map/MapCanvas.svelte'

  interface Props {
    picker: OmPlacePicker
    /** the box of the collection shown, framed when the map has loaded (the binding frames the next ones) */
    bounds: PickBounds | null
  }
  let { picker, bounds }: Props = $props()

  let el = $state<HTMLDivElement>()
  const themeNow = () => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light') as 'dark' | 'light'

  const styleFor = (theme: 'dark' | 'light') => themeStyle(theme, false)

  onMount(() => {
    let map: InstanceType<typeof MlMap> | null = null
    let binding: { destroy: () => void } | null = null
    let theme = themeNow()
    let gone = false
    // the theme flip: a new style, and the binding draws its layers again (it follows `styledata`)
    const mo = new MutationObserver(() => {
      const next = themeNow()
      if (next === theme || !map) return
      theme = next
      void styleFor(next).then(s => { if (!gone) map?.setStyle(s) })
    })
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    void (async () => {
      await setupMap()
      const style = await styleFor(theme)
      if (gone || !el) return
      map = new MlMap({ container: el, style, center: [0, 20], zoom: 0.6, attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false, renderWorldCopies: true })
      map.touchZoomRotate.disableRotation()
      map.addControl(new NavigationControl({ showCompass: false }), 'top-right')
      // the credit folded to its (i) button: open, it covers a third of a small map
      const fold = () => { const a = el?.querySelector('.maplibregl-ctrl-attrib'); a?.classList.remove('maplibregl-compact-show'); a?.removeAttribute('open') }
      map.on('load', () => {
        if (gone || !map) return
        binding = bindPickerMap(picker, map as unknown as Parameters<typeof bindPickerMap>[1])
        if (bounds) map.fitBounds(bounds as [[number, number], [number, number]], { padding: 28, duration: 0 })
        fold()
      })
      map.once('idle', fold)
    })()
    return () => {
      gone = true
      mo.disconnect()
      binding?.destroy()
      map?.remove()
    }
  })
</script>

<div bind:this={el} role="application" aria-label="Map of the collection's places: click a place to choose it. The table lists the same places." style="width:100%;height:100%;min-height:12rem"></div>
