// a report as ONE self-contained HTML file: inline CSS, every figure an <img> with a data: URL and its alt text, the QR of
// the permalink drawn inline, no script, no font or image fetched. light colours whatever the reader's theme (the file sets
// color-scheme: light), and a print stylesheet (figures kept whole, table heads repeated). pure: a string from a ReportDoc
// and a theme, no DOM. every text is escaped: the title and the place names are the reader's and the gazetteer's text.
import { citeLine } from './doc.ts'
import type { ExportFigure, ExportTheme, ReportDoc } from './doc.ts'
import { cellKey } from './doc.ts'
import { qrSvg } from './qr.ts'

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** base64 of a string's UTF-8 bytes (btoa is in browsers and in node) */
export function b64(s: string): string {
  const bytes = new TextEncoder().encode(s)
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

const imgSrc = (svg: string) => `data:image/svg+xml;base64,${b64(svg)}`

function css(t: ExportTheme): string {
  return `
:root { color-scheme: light; }
* { box-sizing: border-box; }
body { margin: 0; background: ${t.surface}; color: ${t.text}; font: 15px/1.5 ${t.font}; }
main { max-width: 1100px; margin: 0 auto; padding: 32px 24px 48px; }
h1, h2, h3 { font-family: ${t.fontDisplay}; color: ${t.strong}; line-height: 1.2; }
h1 { margin: 0 0 6px; font-size: 30px; }
h2 { margin: 36px 0 12px; padding-bottom: 6px; font-size: 21px; border-bottom: 1px solid ${t.rule}; }
h3 { margin: 24px 0 8px; font-size: 17px; }
a { color: ${t.accent}; }
code { font-family: ${t.fontMono}; font-size: 0.85em; }
.head { display: flex; gap: 24px; align-items: flex-start; justify-content: space-between; }
.kicker { margin: 0 0 4px; font-size: 12px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: ${t.accent}; }
.meta { margin: 2px 0; font-size: 13px; color: ${t.muted}; }
.qr { display: flex; gap: 10px; align-items: center; max-width: 360px; }
.qr svg { flex: none; width: 112px; height: 112px; }
.qr p { margin: 0; font-size: 12px; color: ${t.muted}; overflow-wrap: anywhere; }
.caption { margin: 18px 0 0; padding: 10px 14px; background: ${t.tint}; border-radius: 6px; font-size: 14px; color: ${t.strong}; }
.scroll { overflow-x: auto; }
table { border-collapse: collapse; font-size: 12.5px; }
th, td { padding: 5px 8px; border: 1px solid ${t.rule}; text-align: left; vertical-align: top; }
thead th { background: ${t.tint}; color: ${t.strong}; }
tr.grp th { background: ${t.tint}; color: ${t.muted}; font-weight: 600; }
td .w { display: block; color: ${t.muted}; font-size: 11.5px; }
.figs { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 20px 24px; }
figure { margin: 0; }
figure img { display: block; width: 100%; height: auto; border: 1px solid ${t.rule}; }
figcaption { margin-top: 6px; font-size: 13px; }
.nofig { margin: 0; padding: 14px; border: 1px dashed ${t.rule}; color: ${t.muted}; font-size: 12.5px; }
figcaption .t { display: block; font-weight: 600; color: ${t.strong}; }
figcaption .w, figcaption .c { display: block; color: ${t.muted}; font-size: 12px; overflow-wrap: anywhere; }
figcaption p { margin: 4px 0 0; }
dl { display: grid; grid-template-columns: max-content 1fr; gap: 2px 12px; margin: 4px 0 16px; font-size: 13px; }
dt { color: ${t.muted}; }
dd { margin: 0; overflow-wrap: anywhere; }
.cite { overflow-wrap: anywhere; }
footer { margin-top: 40px; padding-top: 10px; border-top: 1px solid ${t.rule}; font-size: 12px; color: ${t.muted}; overflow-wrap: anywhere; }
@media (max-width: 640px) { .head { flex-direction: column; } dl { grid-template-columns: 1fr; } }
@media print {
  main { max-width: none; padding: 0; }
  .scroll { overflow: visible; }
  figure, dl, tr { break-inside: avoid; }
  thead { display: table-header-group; }
  h2, h3 { break-after: avoid; }
  a { color: ${t.text}; }
}
`.trim()
}

function figureHtml(f: ExportFigure, withPlace: boolean, withIndicator: boolean): string {
  const name = [withIndicator ? f.indicator : '', withPlace ? f.place : ''].filter(Boolean).join(' · ')
  const img = f.image
    ? `<img src="${imgSrc(f.image.svg)}" width="${f.image.width}" height="${f.image.height}" alt="${esc(f.alt)}">`
    : `<p class="nofig">${esc(f.note ?? 'No figure.')}</p>`
  const words = [f.value, f.status, f.trend].filter(Boolean).join(' · ')
  return `<figure>${img}<figcaption><span class="t">${esc(name)}</span><p>${esc(f.sentence)}</p>${words ? `<span class="w">${esc(words)}</span>` : ''}<span class="c">Cite: ${esc(f.citation)}</span></figcaption></figure>`
}

function cellHtml(doc: ReportDoc, placeId: string, indId: string): string {
  const c = doc.cells[cellKey(placeId, indId)]
  if (!c) return '<td>—</td>'
  const words = [c.status, c.trend].filter(Boolean).join(' · ')
  return `<td>${esc(c.value || '—')}${words ? `<span class="w">${esc(words)}</span>` : ''}</td>`
}

/** the overview table: indicators in rows (grouped by category) and places in columns, or places in rows */
export function overviewTable(doc: ReportDoc): string {
  const inds = doc.groups.flatMap(g => g.indicators)
  if (doc.rows === 'places') {
    const head1 = `<tr><th rowspan="2" scope="col">Place</th>${doc.groups.map(g => `<th scope="colgroup" colspan="${g.indicators.length}">${esc(g.label)}</th>`).join('')}</tr>`
    const head2 = `<tr>${inds.map(i => `<th scope="col">${esc(i.title)}${i.unit ? ` <span class="w">${esc(i.unit)}</span>` : ''}</th>`).join('')}</tr>`
    const body = doc.places.map(p => `<tr><th scope="row">${esc(p.name)}</th>${inds.map(i => cellHtml(doc, p.id, i.id)).join('')}</tr>`).join('')
    return `<table><thead>${head1}${head2}</thead><tbody>${body}</tbody></table>`
  }
  const head = `<tr><th scope="col">Indicator</th>${doc.places.map(p => `<th scope="col">${esc(p.name)}</th>`).join('')}</tr>`
  const body = doc.groups.map(g =>
    `<tr class="grp"><th colspan="${doc.places.length + 1}" scope="colgroup">${esc(g.label)}</th></tr>` +
    g.indicators.map(i => `<tr><th scope="row">${esc(i.title)}${i.unit ? ` <span class="w">${esc(i.unit)}</span>` : ''}</th>${doc.places.map(p => cellHtml(doc, p.id, i.id)).join('')}</tr>`).join(''),
  ).join('')
  return `<table><thead>${head}</thead><tbody>${body}</tbody></table>`
}

/** the whole file */
export function reportHtml(doc: ReportDoc, theme: ExportTheme): string {
  const qr = doc.qr ? qrSvg(doc.qr, { dark: theme.strong, light: theme.surface, scale: 3 }) : ''
  const link = `<a href="${esc(doc.permalink)}">${esc(doc.permalink)}</a>`
  const sections = doc.sections.map(s => {
    // a section of one place names the indicator under each figure, one of one indicator the place, a mixed one both
    const onePlace = new Set(s.figures.map(f => f.placeId)).size <= 1
    const oneInd = new Set(s.figures.map(f => f.indicatorId)).size <= 1
    return `<h3>${esc(s.title)}</h3><div class="figs">${s.figures.map(f => figureHtml(f, !onePlace || oneInd, !oneInd || onePlace)).join('')}</div>`
  }).join('')
  const sources = doc.groups.map(g => `<h3>${esc(g.label)}</h3>` + g.indicators.map(i =>
    `<dl><dt>Indicator</dt><dd><strong>${esc(i.title)}</strong>${i.unit ? ` (${esc(i.unit)})` : ''} <code>${esc(i.id)}</code></dd>` +
    `<dt>Provider</dt><dd>${esc(i.provider)}</dd><dt>Licence</dt><dd>${esc(i.licence)}</dd>` +
    `<dt>Citation</dt><dd class="cite">${esc(i.citation)}</dd><dt>Method</dt><dd>${esc(i.method)}</dd></dl>`).join('')).join('')
  const places = doc.places.map(p => `<tr><td>${esc(p.name)}</td><td><code>${esc(p.id)}</code></td><td>${esc(p.group)}</td></tr>`).join('')
  const body = `<main>
<header class="head">
<div><p class="kicker">Report</p><h1>${esc(doc.title)}</h1>
<p class="meta">Made ${esc(doc.made)} · ${esc(doc.summary)}</p>
<p class="meta">Report id <code>${esc(doc.reportId)}</code> · manifest ${esc(doc.manifestVersion)} · on screen as ${esc(doc.layout)}</p></div>
${qr ? `<div class="qr">${qr}<p>Scan or follow to open the live report:<br>${link}</p></div>` : `<p class="meta">${link}</p>`}
</header>
<p class="caption">${esc(doc.caption)}</p>
<section aria-labelledby="h-overview"><h2 id="h-overview">Overview</h2><div class="scroll">${overviewTable(doc)}</div></section>
<section aria-labelledby="h-figures"><h2 id="h-figures">Figures</h2>${sections || '<p>No figures.</p>'}</section>
<section aria-labelledby="h-places"><h2 id="h-places">Places</h2><div class="scroll"><table><thead><tr><th scope="col">Place</th><th scope="col">Id</th><th scope="col">Group</th></tr></thead><tbody>${places}</tbody></table></div></section>
<section aria-labelledby="h-sources"><h2 id="h-sources">Indicators, sources and methods</h2>${sources}</section>
<section aria-labelledby="h-cite"><h2 id="h-cite">How to cite this report</h2><p class="cite">${esc(citeLine(doc))}</p></section>
${doc.leftOut.length ? `<section aria-labelledby="h-left"><h2 id="h-left">Not in this file</h2><ul>${doc.leftOut.map(l => `<li>${esc(l)}</li>`).join('')}</ul></section>` : ''}
<footer>${esc(doc.title)} · made ${esc(doc.made)} · ${link}</footer>
</main>`
  return `<!doctype html>
<html lang="en" style="color-scheme: light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(doc.title)}</title>
<style>${css(theme)}</style>
</head>
<body>
${body}
</body>
</html>
`
}
