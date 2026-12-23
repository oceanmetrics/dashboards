// keyboard check of the viewer, keys only: Tab reaches a Matrix cell, Enter opens its drawer, Esc closes it and focus
// returns to the cell; Tab reaches a place link (its page on the places site, a new tab) and the Place view's controls are reachable by
// Tab. the summary bar: Tab reaches the sort selects (ArrowDown picks "Most below": ps=below), the pager's Next (Enter: page=2, the
// selection and sort kept) and an OBIS series' disclosure (Enter: unfold=, aria-expanded).
// the first pass is places as rows (#axes=p), the second the default, indicators as rows with places in columns: the same cell round
// trip, and Tab + Enter on a remove button; then the Place view's breadcrumb returns to the cell it came from. at the end, the order:
// Alt+arrow and the Move buttons move a header, a drag onto another header of its group does, grouping off lifts the limit, and the Order control.
// then the audit rows of 2026-12-20: the Place view's rows, a wrong place link, the Matrix's key and the tour for meetings.
// last, build week 2: `l` turns the Map's compare mode on and off (t2), Back and Forward walk it (each turn is a history entry), `l` does
// nothing while typing, goes to the layer select without a layer, and Help ▾ → Keyboard shortcuts lists it. then round 3 (2026-12-21):
// a daily layer's own steps under the Map: Tab reaches "Next step", Enter steps a day (t=2024-07-16, the history entry replaced),
// and Latest leaves t out. then the colour scale (viewer 0.11.8, in the layer's <om-ramp> chooser of map 0.10.0): Tab reaches the
// colours, Enter opens the chooser, Tab and Enter on a colour scale choice set scale= (the history entry replaced) and the focus
// returns to the colours, Esc closes it, Custom applies two numbers by Enter.
// last of all, the Report's one time cursor (2026-12-21): Tab reaches a chart's slider, its focus
// shows a date on every chart, → moves it on every chart, Enter pins it as t (the history entry replaced), Esc unpins.
//   node viewer/scripts/keys.mjs [--url https://oceanmetrics.io/dashboards/] [--data <catalog base URL>]
import puppeteer from 'puppeteer-core'

const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d }
const URL_BASE = arg('--url', 'http://localhost:5181/')
const DATA = arg('--data', '')
// the query every page opens with: the light theme, and the catalog base when asked for
const Q = '?theme=light' + (DATA ? `&data=${encodeURIComponent(DATA)}` : '')
// with --data the published catalog answers 404 to coverage/index.json until it has the parts and the loader leaves that body
// unread, so the page is never idle by networkidle0's count (shoot.mjs does the same)
const IDLE = DATA ? 'networkidle2' : 'networkidle0'

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, defaultViewport: { width: 1440, height: 900 } })
const page = await browser.newPage()
const fails = []
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) fails.push(what) }
const focused = () => page.evaluate(() => {
  const e = document.activeElement
  return e ? { tag: e.tagName, cls: e.className?.toString() ?? '', label: e.getAttribute('aria-label') ?? e.textContent?.trim().slice(0, 60), href: e.getAttribute('href'), kind: e.dataset?.kind, role: e.getAttribute('role') } : null
})
const tabUntil = async (pred, max = 600) => {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab')
    const f = await focused()
    if (f && pred(f)) return { f, presses: i + 1 }
  }
  return null
}

await page.goto(`${URL_BASE}${Q}#axes=p`, { waitUntil: IDLE })
await page.waitForSelector('.lens[data-state=done]', { timeout: 30000 })

// a Matrix cell, its drawer, Esc, focus back
const cell = await tabUntil(f => f.tag === 'BUTTON' && /\bcell\b/.test(f.cls))
check(!!cell, `Tab reaches a Matrix cell${cell ? ` (${cell.presses} presses: "${cell.f.label}")` : ''}`)
if (cell) {
  await page.keyboard.press('Enter')
  const open = await page.waitForSelector('[role=dialog]', { timeout: 5000 }).then(() => true, () => false)
  check(open, 'Enter opens the drawer (role=dialog)')
  const inDialog = await page.evaluate(() => !!document.activeElement?.closest('[role=dialog]'))
  check(inDialog, 'focus moves into the drawer')
  await page.keyboard.press('Escape')
  const closed = await page.waitForSelector('[role=dialog]', { hidden: true, timeout: 5000 }).then(() => true, () => false)
  check(closed, 'Esc closes the drawer')
  const back = await focused()
  check(back?.label === cell.f.label, 'focus returns to the same cell')
}

// a place link: its record page on the places site, in a new tab (the cells lead to the Place view, through the drawer)
const link = await tabUntil(f => f.tag === 'A' && /\/places\/p\//.test(f.href ?? ''))
check(!!link, `Tab reaches a place link to the places page${link ? ` ("${link.f.label}", ${link.f.href})` : ''}`)
if (link) check(await page.evaluate(() => document.activeElement?.getAttribute('target') === '_blank'), 'the place link opens in a new tab')
// the Place view's controls
await page.goto('about:blank')
await page.goto(`${URL_BASE}${Q}#view=place&place=ONMS:CINMS`, { waitUntil: IDLE })
await page.waitForSelector('.lens[data-state=done]', { timeout: 30000 })
{
  const ctl = await tabUntil(f => f.tag === 'BUTTON', 60)
  check(!!ctl, `Tab reaches a Place view control${ctl ? ` ("${ctl.f.label}")` : ''}`)
}

// the summary bar: the sort select, the pager, the fold (the political set, every indicator)
await page.goto('about:blank')
await page.goto(`${URL_BASE}${Q}#pi=set:political&ii=all`, { waitUntil: IDLE })
await page.waitForSelector('.lens[data-state=done]', { timeout: 30000 })
{
  const sel = await tabUntil(f => f.tag === 'SELECT', 200)
  check(!!sel, 'Tab reaches the sort select')
  if (sel) {
    // typing an option's first letters picks it on a closed native select (ArrowDown opens the popup on macOS)
    await page.keyboard.type('Most b', { delay: 30 })
    const ok = await page.waitForFunction(() => location.hash.includes('ps=below'), { timeout: 5000 }).then(() => true, () => false)
    check(ok, 'typing "Most b" on the select sorts the places by the count below (ps=below)')
  }
  const next = await tabUntil(f => f.tag === 'A' && /page=2/.test(f.href ?? ''), 40)
  check(!!next, 'Tab reaches the pager\'s Next')
  if (next) {
    await page.keyboard.press('Enter')
    const ok = await page.waitForFunction(() => /page=2/.test(location.hash) && /ps=below/.test(location.hash) && /pi=set:political/.test(location.hash), { timeout: 5000 }).then(() => true, () => false)
    check(ok, 'Enter on Next opens page 2 with the same places and sort')
    check(await page.waitForFunction(() => /places 61 to 120 of/.test(document.querySelector('.pager')?.textContent ?? ''), { timeout: 5000 }).then(() => true, () => false), 'the pager says "places 61 to 120 of ..."')
  }
  const fold = await tabUntil(f => f.tag === 'BUTTON' && /more of OBIS/.test(f.label ?? ''), 800)
  check(!!fold, `Tab reaches an OBIS series' disclosure${fold ? ` ("${fold.f.label}")` : ''}`)
  if (fold) {
    await page.keyboard.press('Enter')
    const ok = await page.waitForFunction(() => /unfold=obis/.test(location.hash), { timeout: 5000 }).then(() => true, () => false)
    check(ok, 'Enter on the disclosure unfolds the series (unfold=)')
    check(await page.evaluate(() => document.activeElement?.getAttribute('aria-expanded') === 'true' || !!document.querySelector('button.fold[aria-expanded=true]')), 'the disclosure says it is expanded')
  }
}

// the default matrix: indicators in rows, places in columns
await page.goto('about:blank')   // a fresh load: a hash-only change would keep the page, and the focus, as it was
await page.goto(`${URL_BASE}${Q}`, { waitUntil: IDLE })
await page.waitForSelector('.lens[data-state=done]', { timeout: 30000 })
const indRows = await page.evaluate(() => !!document.querySelector('table.matrix.indrows'))
check(indRows, 'the default matrix has indicators in rows')
// the place headers come first in Tab order; the skip button jumps over them
const skip = await tabUntil(f => f.tag === 'BUTTON' && f.label === 'Skip to the first cell', 80)
check(!!skip, `Tab reaches "Skip to the first cell"${skip ? ` (${skip.presses} presses)` : ''}`)
if (skip) {
  await page.keyboard.press('Enter')
  const f = await focused()
  check(f?.tag === 'BUTTON' && /\bcell\b/.test(f.cls), 'the skip button puts focus on the first cell')
}
const cell2 =await tabUntil(f => f.tag === 'BUTTON' && /\bcell\b/.test(f.cls))
check(!!cell2, `Tab reaches a Matrix cell${cell2 ? ` (${cell2.presses} presses: "${cell2.f.label}")` : ''}`)
if (cell2) {
  await page.keyboard.press('Enter')
  check(await page.waitForSelector('[role=dialog]', { timeout: 5000 }).then(() => true, () => false), 'Enter opens the drawer')
  await page.keyboard.press('Escape')
  await page.waitForSelector('[role=dialog]', { hidden: true, timeout: 5000 })
  check((await focused())?.label === cell2.f.label, 'focus returns to the same cell')
}
// the way there and back: a cell -> its drawer -> "Open in place view" (the Place view opens on that indicator: its card
// first, focus on its heading) -> the breadcrumb's Matrix link (the drawer reopens on the cell) -> Esc -> focus on the cell
await page.goto('about:blank')
await page.goto(`${URL_BASE}${Q}`, { waitUntil: IDLE })
await page.waitForSelector('.lens[data-state=done]', { timeout: 30000 })
const cell3 = await tabUntil(f => f.tag === 'BUTTON' && /\bcell\b/.test(f.cls))
if (cell3) {
  await page.keyboard.press('Enter')
  await page.waitForSelector('[role=dialog]', { timeout: 5000 })
  const toPlace = await tabUntil(f => f.tag === 'A' && /view=place/.test(f.href ?? '') && /ind=/.test(f.href ?? ''), 60)
  check(!!toPlace, 'the drawer has "Open in place view" with ind= in its link')
  if (toPlace) {
    await page.keyboard.press('Enter')
    await page.waitForSelector('.pv .you article.card h4', { timeout: 30000 })
    await new Promise(r => setTimeout(r, 600))
    const onHead = await page.evaluate(() => document.activeElement?.tagName === 'H4' && !!document.activeElement.closest('.you'))
    check(onHead, 'the Place view opens on the indicator: its card is first and focus is on its heading')
    check(await page.evaluate(() => !!document.querySelector('nav.crumb')), 'the Place view has a breadcrumb')
    await page.evaluate(() => document.querySelector('nav.crumb a.back')?.focus())
    await page.keyboard.press('Enter')
    check(await page.waitForSelector('[role=dialog]', { timeout: 8000 }).then(() => true, () => false), 'the breadcrumb Matrix link reopens the drawer on the cell')
    check(await page.evaluate(() => location.hash.includes('cell=') && !location.hash.includes('view=place')), 'the Matrix hash has cell=')
    await page.keyboard.press('Escape')
    await page.waitForSelector('[role=dialog]', { hidden: true, timeout: 5000 })
    check((await focused())?.label === cell3.f.label, 'Esc returns focus to the cell the reader started from')
  }
}

// Tab to the first remove button of a kind, press Enter: the hash gets px= (place) or ix= (indicator), focus stays on a button
for (const [kind, key] of [['place', 'px='], ['indicator', 'ix=']]) {
  await page.goto('about:blank')   // a fresh load: a hash-only change would keep the page, and the focus, as it was
  await page.goto(`${URL_BASE}${Q}`, { waitUntil: IDLE })
  await page.waitForSelector('.lens[data-state=done]', { timeout: 30000 })
  await page.evaluate(() => (document.activeElement instanceof HTMLElement) && document.activeElement.blur())
  const rm = await tabUntil(f => f.tag === 'BUTTON' && f.kind === kind && /^Remove .* from the matrix$/.test(f.label ?? ''), 1500)
  check(!!rm, `Tab reaches a ${kind} remove button${rm ? ` ("${rm.f.label}")` : ''}`)
  if (rm) {
    await page.keyboard.press('Enter')
    await page.waitForFunction(k => location.hash.includes(k), { timeout: 5000 }, key).catch(() => {})
    const hash = await page.evaluate(() => location.hash)
    check(hash.includes(key), `Enter removes it: the hash has ${key} (${hash})`)
    const f = await focused()
    check(!!f && f.tag === 'BUTTON' && f.kind === kind, 'focus moves to the next remove button, not lost to the page')
  }
}

// the Report view: Tab reaches Edit, Enter opens the builder (preset, layout, style: no trees, the Select section above the tabs chooses)
await page.goto('about:blank')
await page.goto(`${URL_BASE}${Q}#view=report&pi=coll:noaa_sanctuaries&layout=scorecard`, { waitUntil: IDLE })
await page.waitForSelector('.lens[data-state=done] .rv', { timeout: 30000 })
const edit = await tabUntil(f => f.tag === 'BUTTON' && f.label === 'Edit', 80)
check(!!edit, `report: Tab reaches the Edit button${edit ? ` (${edit.presses} presses)` : ''}`)
if (edit) {
  await page.keyboard.press('Enter')
  check(await page.waitForSelector('.builder', { timeout: 5000 }).then(() => true, () => false), 'report: Enter opens the builder')
  check(await page.evaluate(() => !document.querySelector('.builder [role=checkbox]')), 'report: the builder has no selection tree of its own')
}

// the pickers, keys only: Tab to the button, Enter opens the panel (focus in its search box; the place picker's `<om-place-picker>`
// puts it on its start entry, the selection's group, and Shift+Tab reaches its search box), arrows move through the tree or the
// results, Space or Enter chooses, Esc closes and focus returns to the button
const fresh = async hash => {
  await page.goto('about:blank')
  await page.goto(`${URL_BASE}${Q}${hash}`, { waitUntil: IDLE })
  await page.waitForSelector('.lens[data-state=done]', { timeout: 30000 })
  await page.evaluate(() => (document.activeElement instanceof HTMLElement) && document.activeElement.blur())
}
const openWith = async (re, what) => {
  const t = await tabUntil(f => f.tag === 'BUTTON' && /\btrig\b/.test(f.cls) && re.test(f.label ?? ''), 300)
  check(!!t, `${what}: Tab reaches its button${t ? ` ("${t.f.label}")` : ''}`)
  if (!t) return null
  await page.keyboard.press('Enter')
  check(await page.waitForSelector('.pop[role=dialog] input[type=search]', { timeout: 10000 }).then(() => true, () => false), `${what}: Enter opens the panel`)
  check(await page.evaluate(() => document.activeElement?.matches('.pop input[type=search]')), `${what}: focus is in the search box`)
  return t
}
const closeWithEsc = async (t, what) => {
  await page.keyboard.press('Escape')
  check(await page.waitForSelector('.pop', { hidden: true, timeout: 5000 }).then(() => true, () => false), `${what}: Esc closes the panel`)
  // the button's words follow the selection, so it is the same button, not the same words
  check(/\btrig\b/.test((await focused())?.cls ?? '') && (await page.evaluate(() => !document.activeElement?.closest('.pop'))), `${what}: focus returns to its button`)
}
const hashChanged = (was, k) => page.waitForFunction((w, key) => location.hash !== w && location.hash.includes(key), { timeout: 5000 }, was, k).then(() => true, () => false)
// the place picker is `<om-place-picker>` (@oceanmetrics/places-ui): its controls are in its shadow root, so the focus is read deep
const deep = () => page.evaluate(() => {
  let e = document.activeElement
  const host = e?.tagName === 'OM-PLACE-PICKER'
  while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement
  return e ? { host, tag: e.tagName, type: e.getAttribute('type'), slug: e.dataset?.slug ?? null, cls: e.className?.toString() ?? '', label: e.getAttribute('aria-label') ?? e.textContent?.trim().slice(0, 60), sets: !!e.closest?.('.sets') } : null
})
const openPlaces = async (re, what) => {
  const t = await tabUntil(f => f.tag === 'BUTTON' && /\btrig\b/.test(f.cls) && re.test(f.label ?? ''), 300)
  check(!!t, `${what}: Tab reaches its button${t ? ` ("${t.f.label}")` : ''}`)
  if (!t) return null
  await page.keyboard.press('Enter')
  check(await page.waitForSelector('.pop[role=dialog] om-place-picker', { timeout: 15000 }).then(() => true, () => false), `${what}: Enter opens the panel with <om-place-picker>`)
  const start = await page.waitForFunction(() => {
    let e = document.activeElement
    while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement
    return e?.dataset?.slug ?? null
  }, { timeout: 30000 }).then(h => h.jsonValue(), () => null)
  check(!!start, `${what}: focus is on the picker's start entry${start ? ` (${start})` : ''}`)
  await page.keyboard.down('Shift'); await page.keyboard.press('Tab'); await page.keyboard.up('Shift')
  const box = await deep()
  check(box?.host && box.tag === 'INPUT' && box.type === 'search', `${what}: Shift+Tab reaches its search box`)
  return t
}
// Esc clears the place picker's search first (the panel stays), then closes the panel
const closePlaces = async (t, what) => {
  for (let i = 0; i < 3 && await page.$('.pop'); i++) { await page.keyboard.press('Escape'); await new Promise(r => setTimeout(r, 150)) }
  check(await page.waitForSelector('.pop', { hidden: true, timeout: 5000 }).then(() => true, () => false), `${what}: Esc closes the panel`)
  check(/\btrig\b/.test((await focused())?.cls ?? '') && (await page.evaluate(() => !document.activeElement?.closest('.pop'))), `${what}: focus returns to its button`)
}
// type a search, ArrowDown from the search box to the hits, on down to the one wanted (the hits' order is the element's), Enter on it
const chooseHit = async (q, want, what) => {
  await page.keyboard.type(q)
  const hit = await page.waitForFunction(() => !!document.querySelector('om-place-picker')?.shadowRoot?.querySelector('[data-r=hits] li button'), { timeout: 30000 }).then(() => true, () => false)
  check(hit, `${what}: the search lists places`)
  await page.keyboard.press('ArrowDown')
  let at = await deep()
  check(at?.host && at.tag === 'BUTTON', `${what}: ArrowDown moves from the search box to the first hit${at ? ` ("${at.label}")` : ''}`)
  for (let i = 0; i < 8 && at && !want.test(at.label ?? ''); i++) { await page.keyboard.press('ArrowDown'); at = await deep() }
  await page.keyboard.press('Enter')
}

// Matrix, places: search "Channel Islands", arrow to the hit, Enter takes it off the selection (px=: the sanctuaries stay one rule)
await fresh('')
let was = await page.evaluate(() => location.hash)
let t = await openPlaces(/places?\b/, 'places picker')
if (t) {
  await chooseHit('Channel Islands', /Channel Islands National Marine Sanctuary/, 'places picker')
  check(await hashChanged(was, 'px=ONMS:CINMS'), `places picker: Enter on a hit toggles it (${await page.evaluate(() => location.hash)})`)
  await closePlaces(t, 'places picker')
}
// Matrix, indicators: arrow to the first box in the tree, Space unticks it (ix=)
await fresh('')
was = await page.evaluate(() => location.hash)
t = await openWith(/metrics?\b/, 'metrics picker')
if (t) {
  await page.keyboard.press('Tab')   // the first control after the search box (the vocabulary switch)
  const box = await tabUntil(f => f.role === 'checkbox', 12)
  check(!!box, `indicators picker: Tab reaches a tree checkbox${box ? ` ("${box.f.label}")` : ''}`)
  await page.keyboard.press('Space')
  check(await hashChanged(was, 'ix='), `indicators picker: Space unticks it (${await page.evaluate(() => location.hash)})`)
  await closeWithEsc(t, 'indicators picker')
}
// the Select section is above every tab but the Place view's: the same two pickers, with the same keys, on the Map and the Report
for (const [view, hash] of [['map', '#view=map&ind=erddap:dhw_5km:CRW_SST:mean'], ['report', '#view=report&layout=scorecard']]) {
  await fresh(hash)
  check(await page.evaluate(() => !!document.querySelector('section.select')), `${view}: the Select section is there`)
  was = await page.evaluate(() => location.hash)
  t = await openPlaces(/places?\b/, `${view}: places picker`)
  if (t) {
    await chooseHit('Channel Islands', /Channel Islands National Marine Sanctuary/, `${view}: places picker`)
    check(await hashChanged(was, 'px=ONMS:CINMS'), `${view}: places picker: Enter on a hit toggles it (${await page.evaluate(() => location.hash)})`)
    await closePlaces(t, `${view}: places picker`)
  }
}
// the place set is a tick above the place picker: Shift+Tab from the search box reaches it, Space writes pi=...set:political; Esc closes
// and focus returns to the button
await fresh('#view=map&ind=obis:species&pi=coll:mr_eez')
was = await page.evaluate(() => location.hash)
t = await openPlaces(/Exclusive Economic Zones/, 'set picker')
if (t) {
  await page.keyboard.down('Shift'); await page.keyboard.press('Tab'); await page.keyboard.up('Shift')
  const box = await deep()
  check(box?.sets && box.type === 'checkbox', 'set picker: Shift+Tab from the search box reaches the place set\'s tick')
  await page.keyboard.press('Space')
  check(await hashChanged(was, 'set:political'), `set picker: Space on the place set (${await page.evaluate(() => location.hash)})`)
  await closePlaces(t, 'set picker')
}
// the Map's own indicator chooser lists the selection's indicators; "another indicator" opens the Select section's picker
await fresh('#view=map&ind=erddap:dhw_5km:CRW_SST:mean')
was = await page.evaluate(() => location.hash)
t = await openWith(/SST/, 'map indicator chooser')
if (t) {
  // the tree opens its categories and series: arrow down to an indicator other than the one shown (its key has a colon), then Enter
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('ArrowDown')
    const at = await page.evaluate(() => ({ key: document.activeElement?.getAttribute('data-key') ?? '', closed: document.activeElement?.getAttribute('aria-expanded') === 'false' }))
    if (/:/.test(at.key) && at.key !== 'erddap:dhw_5km:CRW_SST:mean') break
    if (at.closed) await page.keyboard.press('Enter')   // a closed series: open it, the next ArrowDown reaches its first indicator
  }
  await page.keyboard.press('Enter')
  check(await hashChanged(was, 'ind='), `map indicator chooser: Enter chooses an indicator (${await page.evaluate(() => location.hash)})`)
  check(await page.waitForSelector('.pop', { hidden: true, timeout: 5000 }).then(() => true, () => false), 'map indicator chooser: choosing closes the panel')
  check(/trig/.test((await focused())?.cls ?? ''), 'map indicator chooser: focus returns to its button')
}
await fresh('#view=map&ind=erddap:dhw_5km:CRW_SST:mean')
t = await openWith(/SST/, 'map indicator chooser (another)')
if (t) {
  const other = await tabUntil(f => f.tag === 'BUTTON' && /^Another metric/.test(f.label ?? ''), 80)
  check(!!other, 'map indicator chooser: Tab reaches "Another metric"')
  if (other) {
    await page.keyboard.press('Enter')
    check(await page.waitForFunction(() => document.querySelector('.pop input[type=search]') && !!document.querySelector('.select .pop'), { timeout: 5000 }).then(() => true, () => false), '"Another metric" opens the Select section\'s indicator picker')
  }
}
// Place view, place: type "Channel Islands", ArrowDown, Enter goes to that place
await fresh('#view=place&place=ONMS:FKNMS')
await page.waitForSelector('.pv .controls', { timeout: 30000 })
was = await page.evaluate(() => location.hash)
t = await openPlaces(/Florida Keys/, 'place picker')
if (t) {
  await chooseHit('Channel Islands', /Channel Islands National Marine Sanctuary/, 'place picker')
  check(await hashChanged(was, 'place=ONMS:CINMS'), `place picker: Enter on a hit opens that place (${await page.evaluate(() => location.hash)})`)
}

// the Place view's rows (IND-10): Tab reaches a metric's row, Enter opens its card under it (aria-expanded), Enter again closes it
await fresh('#view=place&place=ONMS:CINMS')
{
  const row = await tabUntil(f => f.tag === 'BUTTON' && /\brh\b/.test(f.cls), 80)
  check(!!row, `place rows: Tab reaches a metric's row${row ? ` ("${row.f.label}")` : ''}`)
  if (row) {
    await page.keyboard.press('Enter')
    check(await page.waitForSelector('.mr.open article.card', { timeout: 10000 }).then(() => true, () => false), 'place rows: Enter opens the card under the row')
    check(await page.evaluate(() => document.activeElement?.getAttribute('aria-expanded') === 'true'), 'place rows: the row says it is expanded')
    await page.keyboard.press('Enter')
    check(await page.waitForSelector('.mr.open', { hidden: true, timeout: 5000 }).then(() => true, () => false), 'place rows: Enter again closes it')
  }
}
// a place the gazetteer does not hold (IND-15): said, with a search of the places
await fresh('#view=place&place=ONMS:NOPE')
check(await page.waitForFunction(() => /is not a place in the gazetteer/.test(document.querySelector('.pv')?.textContent ?? '') && !!document.querySelector('.pv a[href*="/places/?q=NOPE"]'), { timeout: 30000 }).then(() => true, () => false),
  'a wrong place link says the place is not in the gazetteer and links to the places search')
// the Matrix's key (IND-08): Tab reaches "How to read a cell", Enter opens it, Esc closes it and focus returns to the button
await fresh('')
{
  const k = await tabUntil(f => f.tag === 'BUTTON' && f.label === 'How to read a cell', 80)
  check(!!k, 'key: Tab reaches "How to read a cell"')
  if (k) {
    await page.keyboard.press('Enter')
    check(await page.waitForSelector('.pop[role=dialog] #legend', { timeout: 5000 }).then(() => true, () => false), 'key: Enter opens the key to a cell')
    await page.keyboard.press('Escape')
    check(await page.waitForSelector('.pop', { hidden: true, timeout: 5000 }).then(() => true, () => false), 'key: Esc closes it')
    check((await focused())?.label === 'How to read a cell', 'key: focus returns to its button')
  }
}
// the tour for meetings: Tab reaches Next, Enter goes to step 2 (the tour key kept), Back returns to step 1
await fresh('#tour=meeting:1')
{
  const next = await tabUntil(f => f.tag === 'A' && /tour=meeting:2/.test(f.href ?? ''), 40)
  check(!!next, 'tour: Tab reaches Next first')
  if (next) {
    await page.keyboard.press('Enter')
    check(await page.waitForFunction(() => /tour=meeting:2/.test(location.hash) && /cell=/.test(location.hash) && /2 of/.test(document.querySelector('nav.tour')?.textContent ?? ''), { timeout: 5000 }).then(() => true, () => false), 'tour: Enter on Next opens step 2 and the bar says so')
    await page.evaluate(() => document.querySelector('nav.tour a[rel=prev]')?.focus())
    await page.keyboard.press('Enter')
    check(await page.waitForFunction(() => /tour=meeting:1/.test(location.hash) && !/cell=/.test(location.hash), { timeout: 5000 }).then(() => true, () => false), 'tour: Back returns to step 1')
  }
}

// Map frame: Tab to Globe, Enter writes proj=globe, Tab back to Flat drops it; Tab to Full screen, Enter goes full screen
// (the label says Exit full screen, the wrapper holds the legend), Enter again leaves and focus stays on the button
await fresh('#view=map&ind=obis:species&coll=set:political&grain=decade')
await page.waitForSelector('.map[data-state=done]', { timeout: 60000 })
const label = () => page.evaluate(() => document.querySelector('.fc .full')?.textContent?.trim())
const globe = await tabUntil(f => f.tag === 'BUTTON' && /Globe/.test(f.label ?? ''), 300)
check(!!globe, 'map frame: Tab reaches the Globe button')
if (globe) {
  await page.keyboard.press('Enter')
  check(await hashChanged('', 'proj=globe'), `map frame: Enter on Globe writes proj=globe (${await page.evaluate(() => location.hash)})`)
  await page.keyboard.down('Shift'); await page.keyboard.press('Tab'); await page.keyboard.up('Shift')
  await page.keyboard.press('Enter')
  check(await page.waitForFunction(() => !location.hash.includes('proj='), { timeout: 5000 }).then(() => true, () => false), 'map frame: Enter on Flat drops proj')
  const full = await tabUntil(f => f.tag === 'BUTTON' && /\bfull\b/.test(f.cls), 6)
  check(!!full && (await label()) === 'Full screen', 'map frame: Tab reaches the button, which says Full screen')
  await page.keyboard.press('Enter')
  check(await page.waitForSelector('.layout.full', { timeout: 5000 }).then(() => true, () => false), 'map frame: Enter goes full screen')
  check((await label()) === 'Exit full screen', 'map frame: the button now says Exit full screen')
  check(await page.evaluate(() => { const l = document.querySelector('.layout.full'); return !!l?.querySelector('#map-legend-h') && !!l.querySelector('.map') }), 'map frame: the full-screen wrapper holds the map and its legend')
  await page.keyboard.press('Enter')
  check(await page.waitForSelector('.layout.full', { hidden: true, timeout: 5000 }).then(() => true, () => false), 'map frame: Enter on the button leaves full screen')
  check(/\bfull\b/.test((await focused())?.cls ?? ''), 'map frame: focus stays on the button')
}
// the expanded fallback (no Fullscreen API, as on an iPhone): Enter expands, Esc leaves, focus on the button
await fresh('#view=map&ind=obis:species&coll=set:political&grain=decade')
await page.waitForSelector('.map[data-state=done]', { timeout: 60000 })
await page.evaluate(() => { for (const k of ['fullscreenEnabled', 'webkitFullscreenEnabled']) Object.defineProperty(document, k, { value: false }) })
const exp = await tabUntil(f => f.tag === 'BUTTON' && /\bfull\b/.test(f.cls), 300)
if (exp) {
  await page.keyboard.press('Enter')
  check(await page.waitForSelector('.layout.expanded', { timeout: 5000 }).then(() => true, () => false), 'expanded fallback: Enter expands the wrapper to the viewport')
  await page.keyboard.press('Escape')
  check(await page.waitForSelector('.layout.full', { hidden: true, timeout: 5000 }).then(() => true, () => false), 'expanded fallback: Esc leaves')
  check(/\bfull\b/.test((await focused())?.cls ?? ''), 'expanded fallback: focus is on the button')
} else check(false, 'expanded fallback: Tab reaches the button')

// ---- the order: move a header with the keys (Alt+arrow anywhere in it, a plain arrow on its Move button), drag it, a group, both orientations ----
const said = () => page.evaluate(() => document.querySelector('p[role=status].mbon-sr-only')?.textContent ?? '')
const heads = (sel) => page.evaluate(s => [...document.querySelectorAll(s)].map(e => e.dataset.id), sel)
const waitHash = (re) => page.waitForFunction(r => new RegExp(r).test(location.hash), { timeout: 5000 }, re.source).then(() => true, () => false)
const moveBtn = async (axis, kind, id) => page.evaluate(([a, k, i]) => {
  const th = [...document.querySelectorAll('th[data-ax]')].find(e => e.dataset.ax === a && e.dataset.kind === k && e.dataset.id === i)
  th?.querySelector('button.mvb')?.focus()
  return !!th
}, [axis, kind, id])

// default matrix (indicators in rows, places in columns): a place column, plain arrow on its Move button
await fresh('')
const cols0 = await heads('thead th[data-ax=places][data-kind=item]')
check(cols0.length > 3, `order: the place columns are headers you can move (${cols0.length})`)
const [first, second] = cols0
check(await moveBtn('places', 'item', first), 'order: the first place column has a Move button')
await page.keyboard.press('ArrowRight')
check(await waitHash(/ps=custom/), `order: ArrowRight on a place's Move button moves it later: ps=custom (${await page.evaluate(() => location.hash)})`)
const cols1 = await heads('thead th[data-ax=places][data-kind=item]')
check(cols1[0] === second && cols1[1] === first, 'order: the column moved one place to the right')
check(/Moved .* after /.test(await said()), `order: the move is announced ("${await said()}")`)
check(await page.evaluate(f => document.activeElement?.matches('button.mvb') && document.activeElement.closest('th')?.dataset.id === f, first), 'order: focus stays on the moved header\'s Move button')
// Alt+arrow from the header's link goes back; the first place cannot go earlier
await page.evaluate(f => [...document.querySelectorAll('th[data-ax=places][data-kind=item]')].find(e => e.dataset.id === f)?.querySelector('a.pn')?.focus(), first)
await page.keyboard.down('Alt'); await page.keyboard.press('ArrowLeft'); await page.keyboard.up('Alt')
await page.waitForFunction(([a, b]) => { const h = [...document.querySelectorAll('thead th[data-ax=places][data-kind=item]')].map(e => e.dataset.id); return h[0] === a && h[1] === b }, { timeout: 5000 }, [first, second]).catch(() => {})
check((await heads('thead th[data-ax=places][data-kind=item]'))[0] === first, 'order: Alt+ArrowLeft on the place link moves it back')
check(await page.evaluate(f => document.activeElement?.matches('a.pn') && document.activeElement.closest('th')?.dataset.id === f, first), 'order: focus stays on the link')
await page.keyboard.down('Alt'); await page.keyboard.press('ArrowLeft'); await page.keyboard.up('Alt')
check(/already first/.test(await said()), `order: the first place cannot go earlier, and it says so ("${await said()}")`)

// an indicator row (up and down): the first row with another after it in its group (a group may hold one metric, as Drivers does
// once the ended ones are left out)
await fresh('')
const rows0 = await heads('tbody th[data-ax=indicators][data-kind=item]')
const at = await page.evaluate(() => [...document.querySelectorAll('tbody th[data-ax=indicators][data-kind=item]')]
  .findIndex(th => th.closest('tr')?.nextElementSibling?.querySelector('th[data-ax=indicators][data-kind=item]')))
check(at >= 0 && await moveBtn('indicators', 'item', rows0[at]), `order: an indicator row with another after it in its group has a Move button (row ${at + 1})`)
await page.keyboard.press('ArrowDown')
check(await waitHash(/is=custom/), `order: ArrowDown on an indicator's Move button moves it down: is=custom (${await page.evaluate(() => location.hash)})`)
const rows1 = await heads('tbody th[data-ax=indicators][data-kind=item]')
check(rows1[at + 1] === rows0[at] && rows1[at] === rows0[at + 1], 'order: the row moved one place down')
// the last indicator of a group cannot move into the next group: ArrowDown stays put and says why
const groupOf = id => page.evaluate(i => { const th = [...document.querySelectorAll('tbody th[data-ax=indicators][data-kind=item]')].find(e => e.dataset.id === i); let r = th?.closest('tr'); while (r && !r.classList.contains('band')) r = r.previousElementSibling; return r?.querySelector('th')?.dataset.id }, id)
const lastOfFirst = await page.evaluate(() => { const bands = [...document.querySelectorAll('tbody tr.band')]; const r = bands[1]?.previousElementSibling; return r?.querySelector('th[data-ax]')?.dataset.id })
if (lastOfFirst) {
  const g0 = await groupOf(lastOfFirst)
  await moveBtn('indicators', 'item', lastOfFirst)
  await page.keyboard.press('ArrowDown')
  check((await groupOf(lastOfFirst)) === g0 && /already last/.test(await said()), `order: an indicator stays in its group ("${await said()}")`)
}

// a group (a whole category of indicators), plain arrow on its Move button
await fresh('')
const groups0 = await heads('tbody tr.band th[data-ax=indicators][data-kind=group]')
if (groups0.length > 1) {
  await moveBtn('indicators', 'group', groups0[0])
  await page.keyboard.press('ArrowDown')
  check(await waitHash(/is=custom/) && /io=g:/.test(await page.evaluate(() => location.hash)), `order: ArrowDown on a group's Move button moves the whole group (${await page.evaluate(() => location.hash)})`)
  const groups1 = await heads('tbody tr.band th[data-ax=indicators][data-kind=group]')
  check(groups1[1] === groups0[0], 'order: the group moved below the next one')
}

// places as rows: ArrowUp/Down on a place row; a group of places moves too (two groups in the selection)
await fresh('#axes=p&pi=coll:noaa_sanctuaries,coll:noaa_nerrs')
const prow = await heads('tbody th[data-ax=places][data-kind=item]')
await moveBtn('places', 'item', prow[1])
await page.keyboard.press('ArrowUp')
check(await waitHash(/ps=custom/), `order: ArrowUp on a place row moves it up (${await page.evaluate(() => location.hash)})`)
check((await heads('tbody th[data-ax=places][data-kind=item]'))[0] === prow[1], 'order: the place row moved up')
const pg0 = await heads('tbody tr.band th[data-ax=places][data-kind=group]')
check(pg0.length === 2, `order: two place groups (${pg0.join(', ')})`)
await moveBtn('places', 'group', pg0[0])
await page.keyboard.press('ArrowDown')
check((await heads('tbody tr.band th[data-ax=places][data-kind=group]'))[0] === pg0[1], 'order: the place group moved below the other')

// drag and drop (synthetic drag events with a real DataTransfer): a column onto another column of its group, a refused drop into another group
const drag = (axis, kind, from, to, half) => page.evaluate(([a, k, f, t, h]) => {
  const find = id => [...document.querySelectorAll('th[data-ax]')].find(e => e.dataset.ax === a && e.dataset.kind === k && e.dataset.id === id)
  const src = find(f), dst = find(t)
  if (!src || !dst) return 'missing'
  const dt = new DataTransfer()
  const r = dst.getBoundingClientRect()
  const pos = { clientX: r.left + (h === 'after' ? r.width * 0.75 : r.width * 0.25), clientY: r.top + (h === 'after' ? r.height * 0.75 : r.height * 0.25), bubbles: true, cancelable: true, dataTransfer: dt }
  src.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }))
  dst.dispatchEvent(new DragEvent('dragover', pos))
  const mark = dst.dataset.drop
  if (mark === 'no') { src.dispatchEvent(new DragEvent('dragend', { bubbles: true })); return 'no' }
  dst.dispatchEvent(new DragEvent('drop', pos))
  src.dispatchEvent(new DragEvent('dragend', { bubbles: true }))
  return mark
}, [axis, kind, from, to, half])
await fresh('#pi=coll:noaa_sanctuaries,coll:noaa_nerrs')
const dcols = await heads('thead th[data-ax=places][data-kind=item]')
const dres = await drag('places', 'item', dcols[0], dcols[2], 'after')
check(dres === 'after', `drag: a column over another one shows a drop bar after it (${dres})`)
await waitHash(/ps=custom/)
const dafter = await heads('thead th[data-ax=places][data-kind=item]')
check(dafter[2] === dcols[0], `drag: dropping a column after another moves it (${dcols[0]} is now third)`)
const lastCol = dcols[dcols.length - 1]
const refused = await drag('places', 'item', dafter[0], lastCol, 'before')
check(refused === 'no', `drag: a place cannot be dropped into another group (${refused})`)
// grouping off: anything goes anywhere
await fresh('#pi=coll:noaa_sanctuaries,coll:noaa_nerrs&pg=0')
check(await page.evaluate(() => !document.querySelector('tr.groups')), 'order: grouping off draws no group row')
const fcols = await heads('thead th[data-ax=places][data-kind=item]')
const fres = await drag('places', 'item', fcols[fcols.length - 1], fcols[0], 'before')
check(fres === 'before', `drag: with grouping off a place goes anywhere (${fres})`)
await waitHash(/ps=custom/)
check((await heads('thead th[data-ax=places][data-kind=item]'))[0] === fcols[fcols.length - 1], 'drag: the place from the last column is now first')

// the Order control in the Select section: Tab to it, Enter opens its panel, a sort key writes ps=, Esc returns focus
await fresh('#pi=coll:noaa_sanctuaries,coll:mr_eez')
was = await page.evaluate(() => location.hash)
t = await tabUntil(f => f.tag === 'BUTTON' && /\btrig\b/.test(f.cls) && /^(A to Z|Places:|Metrics:)/.test(f.label ?? ''), 300)
check(!!t, `order control: Tab reaches its button${t ? ` ("${t.f.label}")` : ''}`)
if (t) {
  await page.keyboard.press('Enter')
  check(await page.waitForSelector('.pop[role=dialog]', { timeout: 10000 }).then(() => true, () => false), 'order control: Enter opens the panel')
  await page.waitForSelector('.pop .om-row button', { timeout: 10000 })   // the panel is a lazy chunk: wait for its content before Tab
  const ns = await tabUntil(f => f.tag === 'BUTTON' && f.label === 'North to south', 20)
  check(!!ns, 'order control: Tab reaches "North to south"')
  if (ns) {
    await page.keyboard.press('Enter')
    check(await hashChanged(was, 'ps=ns'), `order control: Enter writes ps=ns (${await page.evaluate(() => location.hash)})`)
  }
  await closeWithEsc(t, 'order control')
}
// every view carries the order: the Matrix, Map and Report tabs keep ps=ns
check(await page.evaluate(() => [...document.querySelectorAll('nav.views a')].every(a => /ps=ns/.test(a.getAttribute('href') ?? ''))), 'order: the Matrix, Map and Report tabs carry ps=ns')

// ---- build week 2: `l` (erddap-places' lens key) turns the Map's compare mode on and off; Help ▾ → Keyboard shortcuts lists it ----
await page.goto('about:blank')
// the step waits on the app (the map's own state), never on the network going quiet: the layer is sliced from a remote ERDDAP,
// and while that server was out the page never went idle and this script timed out here (audit 2026-12-19, IND-17)
await page.goto(`${URL_BASE}${Q}#view=map&ind=erddap:dhw_5km:CRW_SST:mean&grain=month&t=2024-07&layer=grid:dhw_5km:CRW_SST`, { waitUntil: 'domcontentloaded' })
await page.waitForSelector('.map[data-state]', { timeout: 60000 })
await page.evaluate(() => document.activeElement?.blur())
await page.keyboard.press('l')
check(await page.waitForFunction(() => /[#&]t2=/.test(location.hash), { timeout: 5000 }).then(() => true, () => false), `l: compare on, t2 in the hash (${await page.evaluate(() => location.hash)})`)
await page.evaluate(() => document.activeElement?.blur())
await page.keyboard.press('l')
check(await page.waitForFunction(() => !/[#&]t2=/.test(location.hash), { timeout: 5000 }).then(() => true, () => false), 'l again: compare off, t2 gone')
// Back and Forward walk the compare mode (a new history entry each time it turns on or off: hash.ts historyStep), and the Map
// follows in place: the Compare toggle with them (erddap-places rows 72, 87)
const compareShown = () => page.evaluate(() => !!document.querySelector('.group.compare .with'))
const histTo = async (dir, on) => {
  await page.evaluate(d => (d === 'back' ? history.back() : history.forward()), dir)
  return page.waitForFunction(o => /[#&]t2=/.test(location.hash) === o, { timeout: 5000 }, on).then(() => true, () => false)
}
check(await histTo('back', true) && await compareShown(), 'Back after compare off: compare on again, the "Compare with" select shown')
check(await histTo('back', false) && !(await compareShown()), 'Back again: compare off, as the view opened')
check(await histTo('forward', true) && await compareShown(), 'Forward: compare on')
check(await histTo('back', false), 'Back: compare off')
// typing in a field is not a shortcut
await page.evaluate(() => { const i = document.createElement('input'); i.id = 'k-probe'; document.body.append(i); i.focus() })
await page.keyboard.press('l')
await new Promise(r => setTimeout(r, 300))
check(!(await page.evaluate(() => /[#&]t2=/.test(location.hash))), 'l while typing in a field does nothing')
await page.evaluate(() => document.getElementById('k-probe')?.remove())
// with no layer under the map, l goes to the layer select and says why
await page.goto('about:blank')
await page.goto(`${URL_BASE}${Q}#view=map&ind=erddap:dhw_5km:CRW_SST:mean`, { waitUntil: IDLE })
await page.waitForSelector('.map[data-state]', { timeout: 60000 })
await page.keyboard.press('l')
check(await page.evaluate(() => document.activeElement?.tagName === 'SELECT' && /Layer under the map/.test(document.activeElement?.closest('.group')?.textContent ?? '')), 'l without a layer: focus on the "Layer under the map" select')
// the Keyboard list
// the Help menu sits in the shared bar's slot (<om-nav>, Ocean Metrics) or in the kit Header (MBON)
await page.evaluate(() => document.querySelector('om-nav .mbon-menu button, header .mbon-menu button')?.click())
const kb = await page.waitForFunction(() => [...document.querySelectorAll('.mbon-menu .panel button')].find(b => /Keyboard/.test(b.textContent ?? '')), { timeout: 5000 }).then(() => true, () => false)
check(kb, 'Help ▾ has "Keyboard shortcuts"')
if (kb) {
  await page.evaluate(() => [...document.querySelectorAll('.mbon-menu .panel button')].find(b => /Keyboard/.test(b.textContent ?? ''))?.click())
  check(await page.waitForFunction(() => /compare two periods/.test(document.getElementById('keys')?.textContent ?? ''), { timeout: 5000 }).then(() => true, () => false), 'the Keyboard list names l (compare two periods)')
}

// round 3: the layer's own steps (LayerTime.svelte), by keys alone
await page.goto('about:blank')
await page.goto(`${URL_BASE}${Q}#view=map&pi=ONMS:FKNMS&place=ONMS:FKNMS&layer=grid:dhw_5km:CRW_SST&t=2024-07-15`, { waitUntil: 'domcontentloaded' })
const stepsIn = await page.waitForFunction(() => [...document.querySelectorAll('.steps button')].some(b => /^Next step/.test(b.getAttribute('aria-label') ?? '')), { timeout: 120000 }).then(() => true, () => false)
check(stepsIn, 'a daily layer shows its own steps under the map (◀ ▶ Latest)')
if (stepsIn) {
  const len0 = await page.evaluate(() => history.length)
  const next = await tabUntil(f => /^Next step/.test(f.label ?? ''))
  check(!!next, `Tab reaches "Next step"${next ? ` (${next.presses} presses)` : ''}`)
  await page.keyboard.press('Enter')
  check(await page.waitForFunction(() => /[#&]t=2024-07-16(&|$)/.test(location.hash), { timeout: 10000 }).then(() => true, () => false), `Enter on Next step: t=2024-07-16 (${await page.evaluate(() => location.hash)})`)
  check(await page.evaluate(() => history.length) === len0, 'a step replaces the history entry (no new one)')
  const latest = await tabUntil(f => f.label === 'Latest', 10)
  check(!!latest, 'Tab from Next step reaches Latest')
  await page.keyboard.press('Enter')
  check(await page.waitForFunction(() => !/[#&]t=/.test(location.hash), { timeout: 10000 }).then(() => true, () => false), 'Enter on Latest: t left out of the hash')
}

// the colour scale (viewer 0.11.8; map 0.10.0's <om-ramp> chooser, one control in every app), keys only: Tab reaches the layer's
// colours, Enter opens the chooser, Tab and Enter choose "This place, whole record" (scale=place, the history entry replaced) and
// the focus comes back to the colours; opened again, Esc closes it and gives the focus back; Custom takes two numbers and Enter
// applies them. the chooser is in the element's shadow root: the focus is read through it
const deepFocus = () => page.evaluate(() => {
  let e = document.activeElement
  while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement
  return e ? { tag: e.tagName, cls: e.className?.toString() ?? '', label: e.getAttribute('aria-label') ?? e.textContent?.trim().slice(0, 60), mode: e.dataset?.mode ?? null } : null
})
const tabDeep = async (pred, max = 80) => {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab')
    const f = await deepFocus()
    if (f && pred(f)) return { f, presses: i + 1 }
  }
  return null
}
const rampOpen = () => page.evaluate(() => document.querySelector('.side om-ramp')?.isOpen === true)
await page.goto('about:blank')
await page.goto(`${URL_BASE}${Q}#view=map&pi=ONMS:FKNMS&place=ONMS:FKNMS&layer=grid:dhw_5km:CRW_SST&t=2024-07-15`, { waitUntil: 'domcontentloaded' })
const scaleIn = await page.waitForSelector('.side om-ramp[scale-modes*="place"]', { timeout: 120000 }).then(() => true, () => false)
check(scaleIn, 'a grid layer\'s colours offer the colour scale in their chooser (scale-modes)')
if (scaleIn) {
  await page.evaluate(() => (document.activeElement instanceof HTMLElement) && document.activeElement.blur())
  const len0 = await page.evaluate(() => history.length)
  const sb = await tabDeep(f => /colour scale$/.test(f.label ?? '') && /\bbar\b/.test(f.cls), 600)
  check(!!sb, `Tab reaches the layer's colours${sb ? ` (${sb.presses} presses: "${sb.f.label}")` : ''}`)
  await page.keyboard.press('Enter')
  check(await rampOpen(), 'Enter opens the chooser')
  const ready = await page.waitForFunction(() => {
    const b = document.querySelector('.side om-ramp')?.shadowRoot?.querySelector('.sc .m[data-mode=place]')
    return b && !b.disabled && /\d/.test(b.querySelector('.v')?.textContent ?? '')
  }, { timeout: 30000 }).then(() => true, () => false)
  check(ready, 'the place\'s record is read: its choice shows its numbers')
  const placeOpt = await tabDeep(f => f.mode === 'place', 40)
  check(!!placeOpt, 'Tab reaches "This place, whole record" in the chooser')
  await page.keyboard.press('Enter')
  check(await page.waitForFunction(() => /[#&]scale=place(&|$)/.test(location.hash), { timeout: 5000 }).then(() => true, () => false), `Enter chooses it: scale=place (${await page.evaluate(() => location.hash)})`)
  check(await page.evaluate(() => history.length) === len0, 'a scale replaces the history entry (no new one)')
  check(!(await rampOpen()) && /\bbar\b/.test((await deepFocus())?.cls ?? ''), 'the chooser closes and the focus is back on the colours')
  check(await page.waitForFunction(() => [...document.querySelectorAll('.side .note')].some(n => /held at the lowest and highest daily cell value/.test(n.textContent ?? '')), { timeout: 30000 }).then(() => true, () => false), 'the line under the colours says what the scale is held at')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Escape')
  check(!(await rampOpen()) && /\bbar\b/.test((await deepFocus())?.cls ?? ''), 'Esc closes the chooser and gives the focus back to the colours')
  await page.keyboard.press('Enter')
  const customOpt = await tabDeep(f => f.mode === 'custom', 40)
  check(!!customOpt, 'Tab reaches "Custom"')
  await page.keyboard.press('Enter')
  check((await deepFocus())?.tag === 'INPUT', 'Enter on Custom puts the focus in Min')
  await page.evaluate(() => { const [a, b] = document.querySelector('.side om-ramp').shadowRoot.querySelectorAll('.sc input'); a.value = ''; b.value = '' })
  await page.keyboard.type('20')
  await page.keyboard.press('Tab')
  await page.keyboard.type('31')
  await page.keyboard.press('Enter')
  check(await page.waitForFunction(() => /[#&]scale=20:31(&|$)/.test(location.hash), { timeout: 5000 }).then(() => true, () => false), `Enter applies the custom pair: scale=20:31 (${await page.evaluate(() => location.hash)})`)
}

// the Report's one time cursor, keys only: a chart's slider, the date on every chart, Enter pins t, Esc unpins
await page.goto('about:blank')
await page.goto(`${URL_BASE}${Q}#view=report&pi=ONMS:FKNMS,ONMS:MBNMS,ONMS:CINMS&ii=erddap:dhw_5km:CRW_SST:mean&layout=small-multiples`, { waitUntil: IDLE })
await page.waitForSelector('.lens[data-state=done] .rv', { timeout: 30000 })
const sliders = await page.waitForFunction(() => document.querySelectorAll('.rv [role=slider][aria-label^="Date on the chart"]').length >= 3, { timeout: 60000 }).then(() => true, () => false)
check(sliders, 'report cursor: every small multiple is a date slider')
if (sliders) {
  await page.evaluate(() => (document.activeElement instanceof HTMLElement) && document.activeElement.blur())
  const sl = await tabUntil(f => f.role === 'slider' && /^Date on the chart/.test(f.label ?? ''), 200)
  check(!!sl, `report cursor: Tab reaches a chart's date slider${sl ? ` (${sl.presses} presses: "${sl.f.label}")` : ''}`)
  const marks = () => page.evaluate(() => [...document.querySelectorAll('.rv [role=slider] svg line')].length)
  const said = () => page.evaluate(() => document.querySelector('.rv .cb strong')?.textContent?.trim() ?? '')
  check(await marks() >= 3, `report cursor: focus shows the date on every chart (${await marks()} rules)`)
  const d0 = await said()
  await page.keyboard.press('ArrowLeft')
  const d1 = await said()
  check(!!d0 && !!d1 && d1 !== d0, `report cursor: ← moves the date, said once in the bar (${d0} -> ${d1})`)
  const len0 = await page.evaluate(() => history.length)
  await page.keyboard.press('Enter')
  const t = d1.replace(/^the (\d{3})0s$/, '$10')
  check(await page.waitForFunction(want => new RegExp(`[#&]t=${want}(&|$)`).test(location.hash), { timeout: 5000 }, t).then(() => true, () => false), `report cursor: Enter pins it as t=${t} (${await page.evaluate(() => location.hash)})`)
  check(await page.evaluate(() => history.length) === len0, 'report cursor: a pin replaces the history entry (no new one)')
  check(await page.evaluate(() => /pinned/.test(document.activeElement?.getAttribute('aria-valuetext') ?? '')), 'report cursor: the slider says the date is pinned')
  check(await page.evaluate(() => /Date pinned at/.test(document.querySelector('.rv .cb [aria-live]')?.textContent ?? '')), 'report cursor: the pin is announced')
  await page.keyboard.press('Escape')
  check(await page.waitForFunction(() => !/[#&]t=/.test(location.hash), { timeout: 5000 }).then(() => true, () => false), 'report cursor: Esc unpins (t left out of the hash)')
}

await browser.close()
console.log(fails.length ? `${fails.length} keyboard check(s) failed` : 'keyboard checks passed')
process.exit(fails.length ? 1 : 0)
