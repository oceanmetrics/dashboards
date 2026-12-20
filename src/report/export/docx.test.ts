import { inflateRawSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { cellKey } from './doc.ts'
import type { ReportDoc } from './doc.ts'
import { docxBlocks, MAX_TABLE_COLS, overviewBlocks, reportDocx } from './docx.ts'
import type { Block } from './docx.ts'
import { docFixture, PNG, THEME } from './fixture.ts'

/** the entries of a zip archive by name (stored or deflated), read from its central directory */
function unzip(buf: Buffer): Map<string, Buffer> {
  const out = new Map<string, Buffer>()
  let eocd = buf.length - 22
  while (buf.readUInt32LE(eocd) !== 0x06054b50) eocd--
  let p = buf.readUInt32LE(eocd + 16)
  for (let n = buf.readUInt16LE(eocd + 10); n > 0; n--) {
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20), nameLen = buf.readUInt16LE(p + 28)
    const extra = buf.readUInt16LE(p + 30), comment = buf.readUInt16LE(p + 32), local = buf.readUInt32LE(p + 42)
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen)
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28)
    const data = buf.subarray(start, start + size)
    out.set(name, method === 8 ? inflateRawSync(data) : data)
    p += 46 + nameLen + extra + comment
  }
  return out
}

const kinds = (bs: Block[]) => bs.map(b => b.kind === 'heading' ? `h${b.level}:${b.text}` : b.kind)
const tables = (bs: Block[]) => bs.filter((b): b is Extract<Block, { kind: 'table' }> => b.kind === 'table')

describe('docxBlocks', () => {
  const doc = docFixture({ qrPng: PNG })
  const bs = docxBlocks(doc)
  it('the document in order: title, header with QR, caption, overview, figures by section, places, sources, how to cite, left out', () => {
    expect(kinds(bs)).toEqual([
      'title', 'head', 'para', 'h1:Overview', 'table', 'h1:Figures', 'h2:Alpha Bay', 'figures', 'h2:Bravo Reef', 'figures',
      'h1:Places', 'table', 'h1:Indicators, sources and methods', 'h2:Water quality', 'table', 'h2:Habitat', 'table',
      'h1:How to cite this report', 'para', 'h1:Not in this file', 'para',
    ])
    expect(bs[0]).toEqual({ kind: 'title', text: 'Reef <watch> & "friends"' })
  })
  it('the header carries the QR and the permalink beside the made date and report id', () => {
    expect(bs[1]).toEqual({
      kind: 'head', qr: PNG, href: doc.permalink,
      lines: ['Made 2026-12-20 · 2 places × 3 indicators · Cards · iea-sd', 'Report id abc123def456 · manifest 2026.12.01 · on screen as Cards', 'Scan or follow to open the live report:'],
    })
  })
  it('the caption on statuses comes right after the header', () => {
    expect(bs[2]).toEqual({ kind: 'para', tone: 'caption', text: "Statuses are relative to each place's own record, not better or worse." })
  })
  it('the overview: a group row then its indicators, each cell its value and words', () => {
    const t = tables(bs)[0]
    expect(t.head).toEqual(['Indicator', 'Alpha Bay', 'Bravo Reef'])
    expect(t.rows[0]).toEqual({ cells: [['Water quality']], group: true })
    expect(t.rows[1]).toEqual({ cells: [['Sea surface temperature (°C)'], ['1.5 °C (2024)', 'above its own record · trend up'], ['2.5 °C (2024)', 'within its own record']] })
    expect(t.rows[2].cells[1]).toEqual(['not computed yet'])
    expect(t.rows[2].cells[2]).toEqual(['—'])
  })
  it('figures: the PNG with its alt text, named by what the section does not say, the sentence first and the citation last', () => {
    const f = bs.find(b => b.kind === 'figures') as Extract<Block, { kind: 'figures' }>
    expect(f.items[0]).toEqual({
      name: 'Sea surface temperature', png: PNG, alt: 'Time series of Sea surface temperature at Alpha Bay.',
      lines: ['Sea surface temperature at Alpha Bay was above.', '1.5 °C (2024) · above its own record · trend up', 'Cite: Cite sst at X:A.'],
    })
    expect(f.items[1].png).toBeNull()
    expect(f.items[1].lines).toContain('A categorical record.')
  })
  it('per indicator: provider, licence, citation and method in one table per group', () => {
    const t = tables(bs)[2]
    expect(t.head).toEqual(['Indicator', 'Provider', 'Licence', 'Citation', 'Method'])
    expect(t.rows[0].cells).toEqual([['Sea surface temperature (°C)', 'sst'], ['Prov A'], ['CC BY 4.0'], ['Prov A (2020).'], ['Method words.']])
  })
  it('how to cite this report is the cite line with the permalink', () => {
    const i = kinds(bs).indexOf('h1:How to cite this report')
    expect(bs[i + 1]).toEqual({ kind: 'para', text: `Reef <watch> & "friends". Test App, report abc123def456 (manifest 2026.12.01), made 2026-12-20. ${doc.permalink}` })
  })
  it('no left-out list when nothing is left out', () => {
    expect(kinds(docxBlocks(docFixture({ leftOut: [] })))).not.toContain('h1:Not in this file')
  })
})

describe('overviewBlocks', () => {
  const many = (n: number): ReportDoc => {
    const d = docFixture()
    const places = Array.from({ length: n }, (_, k) => ({ id: `X:${k}`, name: `Place ${k}`, group: 'G' }))
    return { ...d, places, cells: { [cellKey('X:6', 'sst')]: { value: '7', status: '', trend: '' } } }
  }
  it(`more than ${MAX_TABLE_COLS} places split into tables of ${MAX_TABLE_COLS}, each with a line saying which`, () => {
    const bs = overviewBlocks(many(7))
    expect(kinds(bs)).toEqual(['para', 'table', 'para', 'table'])
    expect(bs[0]).toEqual({ kind: 'para', tone: 'meta', text: 'Places 1–6 of 7' })
    expect(bs[2]).toEqual({ kind: 'para', tone: 'meta', text: 'Places 7–7 of 7' })
    expect((bs[1] as Extract<Block, { kind: 'table' }>).head).toHaveLength(MAX_TABLE_COLS + 1)
    expect((bs[3] as Extract<Block, { kind: 'table' }>).rows[1].cells).toEqual([['Sea surface temperature (°C)'], ['7']])
  })
  it(`${MAX_TABLE_COLS} places or fewer are one table with no line`, () => {
    expect(kinds(overviewBlocks(many(MAX_TABLE_COLS)))).toEqual(['table'])
  })
  it('places in rows: one row per place, the indicators in columns', () => {
    const [t] = tables(overviewBlocks(docFixture({ rows: 'places' })))
    expect(t.head).toEqual(['Place', 'Sea surface temperature (°C)', 'Chlorophyll (mg m-3)', 'Cover classes'])
    expect(t.rows.map(r => r.cells[0][0])).toEqual(['Alpha Bay', 'Bravo Reef'])
  })
})

describe('reportDocx', () => {
  it('builds a .docx whose document holds the title, a place name and the permalink, with the figures and QR as media', async () => {
    const blob = await reportDocx(docFixture({ qrPng: PNG }), THEME)
    expect(blob.size).toBeGreaterThan(1000)
    const files = unzip(Buffer.from(await blob.arrayBuffer()))
    const xml = files.get('word/document.xml')!.toString('utf8')
    expect(xml).toContain('Reef &lt;watch&gt; &amp; &quot;friends&quot;')
    expect(xml).toContain('Bravo Reef')
    expect(xml).toContain('Statuses are relative to each place')
    expect(xml).toContain('descr="Time series of Sea surface temperature at Alpha Bay."')
    const rels = files.get('word/_rels/document.xml.rels')!.toString('utf8')
    expect(rels).toContain('Target="https://example.org/app/#view=report&amp;pi=X:A,X:B&amp;title=Reef"')
    // the two drawn figures and the QR (one PNG, stored once per use)
    expect([...files.keys()].filter(k => k.startsWith('word/media/')).length).toBeGreaterThanOrEqual(1)
    expect((xml.match(/<pic:pic /g) ?? []).length).toBe(3)
  })
})
