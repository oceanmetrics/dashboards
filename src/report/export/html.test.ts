import { describe, expect, it } from 'vitest'
import { b64, esc, overviewTable, reportHtml } from './html.ts'
import { docFixture, SVG, THEME } from './fixture.ts'
import { modulesOfSvg, qrModules, withQr } from './qr.ts'

const make = async (o = {}) => reportHtml(await withQr(docFixture(o)), THEME)

describe('reportHtml', () => {
  it('is one HTML document with the escaped title, the made date and the summary', async () => {
    const h = await make()
    expect(h.startsWith('<!doctype html>\n<html lang="en" style="color-scheme: light">')).toBe(true)
    expect(h).toContain('<title>Reef &lt;watch&gt; &amp; &quot;friends&quot;</title>')
    expect(h).toContain('<h1>Reef &lt;watch&gt; &amp; &quot;friends&quot;</h1>')
    expect(h).not.toContain('<watch>')
    expect(h).toContain('Made 2026-12-20 · 2 places × 3 indicators · Cards · iea-sd')
    expect(h).toContain('Report id <code>abc123def456</code> · manifest 2026.12.01 · on screen as Cards')
    expect(h.trimEnd().endsWith('</html>')).toBe(true)
  })
  it('needs no script and makes no request: no script, link, @import, url() or remote src', async () => {
    const h = await make()
    expect(h).not.toMatch(/<script/i)
    expect(h).not.toMatch(/<link/i)
    expect(h).not.toMatch(/@import|url\(/i)
    expect(h).not.toMatch(/\ssrc="(?!data:)/)
  })
  it('the header holds the QR of the permalink with the link printed beside it', async () => {
    const d = docFixture()
    const h = await make()
    const qr = /<div class="qr">(<svg[^]*?<\/svg>)<p>Scan or follow to open the live report:<br><a href="([^"]+)">([^<]+)<\/a><\/p><\/div>/.exec(h)
    expect(qr).not.toBeNull()
    expect(modulesOfSvg(qr![1])).toEqual(await qrModules(d.permalink))
    expect(qr![2]).toBe(esc(d.permalink))
    expect(qr![3]).toBe(esc(d.permalink))
  })
  it('carries the caption on statuses', async () => {
    expect(await make()).toContain(`<p class="caption">Statuses are relative to each place's own record, not better or worse.</p>`)
  })
  it('every figure is an <img> of its svg with its alt text, its sentence, its words and its citation', async () => {
    const h = await make()
    expect(h.match(/<img /g)).toHaveLength(2)
    expect(h).toContain(`<img src="data:image/svg+xml;base64,${b64(SVG)}" width="40" height="20" alt="Time series of Sea surface temperature at Alpha Bay.">`)
    expect(h).toContain('<p>Sea surface temperature at Alpha Bay was above.</p><span class="w">1.5 °C (2024) · above its own record · trend up</span><span class="c">Cite: Cite sst at X:A.</span>')
  })
  it('a figure with no image says why in its place, and keeps its sentence and words below', async () => {
    expect(await make()).toContain('<figure><p class="nofig">A categorical record.</p><figcaption><span class="t">Cover classes</span><p>Cover classes at Alpha Bay was above.</p>')
  })
  it('the sections and figures keep the report\'s order; a section of one place names the indicator under each figure', async () => {
    const h = await make()
    const at = (s: string) => h.indexOf(s)
    expect(at('<h3>Alpha Bay</h3>')).toBeLessThan(at('<h3>Bravo Reef</h3>'))
    expect(h).toContain('<span class="t">Sea surface temperature</span>')
    expect(h).not.toContain('<span class="t">Sea surface temperature · Alpha Bay</span>')
  })
  it('per indicator: provider, licence, citation and method; then how to cite the report and what the file leaves out', async () => {
    const h = await make()
    expect(h).toContain(`<dt>Provider</dt><dd>Prov B</dd><dt>Licence</dt><dd>values CC BY 4.0; source data under the provider's own terms</dd>`)
    expect(h).toContain('<dt>Citation</dt><dd class="cite">Prov A (2020).</dd><dt>Method</dt><dd>Method words.</dd>')
    expect(h).toContain('<h2 id="h-cite">How to cite this report</h2><p class="cite">Reef &lt;watch&gt; &amp; &quot;friends&quot;. Test App, report abc123def456 (manifest 2026.12.01), made 2026-12-20. https://example.org/app/#view=report&amp;pi=X:A,X:B&amp;title=Reef</p>')
    expect(h).toContain('<li>The locator map: a live map is not drawn into a file; the permalink opens it.</li>')
  })
  it('the colours and fonts are the theme\'s, and a print stylesheet keeps figures whole', async () => {
    const h = await make()
    for (const c of Object.values(THEME)) expect(h).toContain(c)
    expect(h).toContain('@media print')
    expect(h).toContain('figure, dl, tr { break-inside: avoid; }')
  })
  it('without a QR the permalink is still printed in the header', () => {
    const h = reportHtml(docFixture(), THEME)
    expect(h).not.toContain('<div class="qr">')
    expect(h).toContain('<p class="meta"><a href="https://example.org/app/#view=report&amp;pi=X:A,X:B&amp;title=Reef">')
  })
})

describe('overviewTable', () => {
  it('indicators in rows by group, places in columns, each cell its value and words, an empty cell a dash', () => {
    const t = overviewTable(docFixture())
    expect(t).toContain('<thead><tr><th scope="col">Indicator</th><th scope="col">Alpha Bay</th><th scope="col">Bravo Reef</th></tr></thead>')
    expect(t).toContain('<tr class="grp"><th colspan="3" scope="colgroup">Water quality</th></tr>')
    expect(t).toContain('<td>1.5 °C (2024)<span class="w">above its own record · trend up</span></td><td>2.5 °C (2024)<span class="w">within its own record</span></td>')
    expect(t).toContain('<td>not computed yet</td><td>—</td>')
    expect(t.indexOf('Water quality')).toBeLessThan(t.indexOf('Habitat'))
  })
  it('places in rows: one row per place, the groups over their indicators', () => {
    const t = overviewTable(docFixture({ rows: 'places' }))
    expect(t).toContain('<th scope="colgroup" colspan="2">Water quality</th><th scope="colgroup" colspan="1">Habitat</th>')
    expect(t).toContain('<tr><th scope="row">Alpha Bay</th><td>1.5 °C (2024)')
    expect(t.match(/<th scope="row">/g)).toHaveLength(2)
  })
})

describe('b64', () => {
  it('encodes UTF-8 bytes', () => {
    expect(b64('°C')).toBe(Buffer.from('°C', 'utf8').toString('base64'))
  })
})
