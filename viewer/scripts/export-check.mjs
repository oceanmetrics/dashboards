// the report's Download in a real browser: serves the built viewer (npm run build with VITE_BASE=/indicators/) at
// /indicators/, opens the Report view on the default selection (the published catalog), shoots the Download menu open at
// 1280 and 390 px in light and dark, downloads the HTML and the Word files and checks them: the HTML opens with no network
// request and shows its figures and the QR (whose modules are qrcode-generator's for the permalink printed beside it); the
// .docx unzips, its word/document.xml holds the title, a place name and the permalink, and word/media/ holds the images.
//   node viewer/scripts/export-check.mjs [--out <folder for the downloads, emptied first>] [--shots <folder>]
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { inflateRawSync } from 'node:zlib'
import puppeteer from 'puppeteer-core'
import qrcode from 'qrcode-generator'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const DIST = join(ROOT, 'viewer/dist')
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d }
const OUT = resolve(arg('--out', join(tmpdir(), 'om-export-check')))
const SHOTS = resolve(arg('--shots', join(ROOT, 'docs/shots')))
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const ARGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon' }

if (!existsSync(join(DIST, 'index.html'))) throw new Error('build the viewer first: VITE_BASE=/indicators/ npm run build')
mkdirSync(OUT, { recursive: true })
mkdirSync(SHOTS, { recursive: true })
for (const f of readdirSync(OUT)) rmSync(join(OUT, f), { recursive: true })

// ---- a static server for viewer/dist at /indicators/ ----
const server = createServer((req, res) => {
  const path = decodeURIComponent((req.url ?? '/').split('?')[0])
  if (!path.startsWith('/indicators/')) { res.statusCode = 404; return res.end() }
  let file = join(DIST, path.slice('/indicators/'.length))
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html')
  if (!existsSync(file)) { res.statusCode = 404; return res.end() }
  res.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream')
  createReadStream(file).pipe(res)
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
const BASE = `http://127.0.0.1:${server.address().port}/indicators/`

const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`) }

function unzip(buf) {
  const out = new Map()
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

function reference(text) {
  qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8']
  const qr = qrcode(0, 'M')
  qr.addData(text, 'Byte')
  qr.make()
  const n = qr.getModuleCount()
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => qr.isDark(r, c)))
}
function modulesOfSvg(svg) {
  const total = Number(/viewBox="0 0 (\d+) \1"/.exec(svg)[1])
  const cells = [...svg.matchAll(/M(\d+) (\d+)h1v1h-1z/g)].map(m => [Number(m[1]), Number(m[2])])
  const margin = Math.min(...cells.map(([x]) => x))
  const n = total - 2 * margin
  const out = Array.from({ length: n }, () => Array.from({ length: n }, () => false))
  for (const [x, y] of cells) out[y - margin][x - margin] = true
  return out
}
const unescape = s => s.replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&')

async function waitFile(ext, timeout = 240_000) {
  const t0 = Date.now()
  for (;;) {
    const f = readdirSync(OUT).find(x => x.endsWith('.' + ext))
    if (f) { await new Promise(r => setTimeout(r, 500)); return join(OUT, f) }
    if (Date.now() - t0 > timeout) throw new Error(`no .${ext} downloaded in ${timeout / 1000} s`)
    await new Promise(r => setTimeout(r, 500))
  }
}

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ARGS })
try {
  const openReport = async (theme, viewport) => {
    const page = await browser.newPage()
    await page.setViewport(viewport)
    await page.goto(`${BASE}?theme=${theme}#view=report`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('.rv .bar', { timeout: 60_000 })
    await page.waitForFunction(() => document.querySelector('.rv .sec'), { timeout: 60_000 })
    await new Promise(r => setTimeout(r, 1500))
    return page
  }
  const openMenu = async page => {
    const trig = await page.evaluateHandle(() => [...document.querySelectorAll('.rv .bar .mbon-menu button.trigger')].find(b => b.textContent.trim().startsWith('Download')))
    await trig.focus()
    await page.keyboard.press('ArrowDown')   // the keyboard opens it, as a reader would
    await page.waitForSelector('.rv .bar .mbon-menu .panel button', { timeout: 10_000 })
    await new Promise(r => setTimeout(r, 300))
  }

  // ---- the menu, open, in both themes and both widths ----
  for (const theme of ['light', 'dark']) {
    for (const [w, vp] of [[1280, { width: 1280, height: 800, deviceScaleFactor: 1 }], [390, { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }]]) {
      const page = await openReport(theme, vp)
      await openMenu(page)
      const items = await page.$$eval('.rv .bar .mbon-menu .panel button', bs => bs.map(b => b.textContent.trim()))
      if (theme === 'light' && w === 1280) {
        check('the Download menu has HTML, Word and PDF, the PDF saying it opens the print dialog', items.some(t => t.startsWith('HTML')) && items.includes('Word (.docx)') && items.includes('PDF: opens the print dialog; choose Save as PDF'), items.join(' | '))
        const focused = await page.evaluate(() => document.activeElement?.textContent?.trim())
        check('the first choice has the focus when the menu opens from the keyboard', focused?.startsWith('HTML') ?? false, focused)
      }
      await page.screenshot({ path: join(SHOTS, `report_download_${theme}_${w}.png`) })
      await page.close()
    }
  }

  // ---- the downloads ----
  const page = await openReport('light', { width: 1280, height: 900, deviceScaleFactor: 1 })
  const cdp = await page.createCDPSession()
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: OUT })
  const title = await page.$eval('.rv .bar h2', h => h.textContent.trim())
  const status = async () => page.$eval('.rv .dl p', p => p.textContent).catch(() => '')
  for (const [label, ext] of [['HTML', 'html'], ['Word', 'docx']]) {
    await openMenu(page)
    await page.evaluate(l => [...document.querySelectorAll('.rv .bar .mbon-menu .panel button')].find(b => b.textContent.trim().startsWith(l)).click(), label)
    await page.waitForSelector('.rv .dl', { timeout: 10_000 })
    const file = await waitFile(ext)
    await page.waitForFunction(() => document.querySelector('.rv .dl')?.getAttribute('aria-busy') === 'false', { timeout: 60_000 })
    const line = await status()
    check(`${ext}: downloaded ${file.split('/').pop()} and the status line says so`, line.startsWith('Downloaded '), line)
    check(`${ext}: the file name is <slug or id>_<YYYY-MM-DD>.${ext}`, /^[a-z0-9-]+_\d{4}-\d{2}-\d{2}\.\w+$/.test(file.split('/').pop()))
    await page.screenshot({ path: join(SHOTS, `report_download_done_${ext}.png`) })
  }
  // ---- PDF: the print stylesheet, with the QR of the permalink in the printed header (opening Download makes it) ----
  await openMenu(page)
  await page.keyboard.press('Escape')
  await page.waitForSelector('.print-head img.qr', { timeout: 20_000 })
  await page.emulateMediaType('print')
  const head = await page.$eval('.print-head', el => ({ shown: getComputedStyle(el).display !== 'none', src: el.querySelector('img.qr')?.getAttribute('src') ?? '', text: el.textContent }))
  const printedLink = /Permalink: (\S+)/.exec(head.text)?.[1] ?? ''
  const printedQr = decodeURIComponent(head.src.replace(/^data:image\/svg\+xml;charset=utf-8,/, ''))
  check('pdf: the printed header shows the QR beside the permalink, and the QR is the permalink\'s', head.shown && JSON.stringify(modulesOfSvg(printedQr)) === JSON.stringify(reference(printedLink)), printedLink.slice(0, 60))
  await page.screenshot({ path: join(SHOTS, 'report_print_head.png') })
  await page.pdf({ path: join(OUT, 'print_preview.pdf'), format: 'letter', printBackground: true })
  await page.close()

  // ---- the HTML file: no request, figures and the QR ----
  const htmlFile = readdirSync(OUT).find(f => f.endsWith('.html'))
  const html = readFileSync(join(OUT, htmlFile), 'utf8')
  const hp = await browser.newPage()
  const requests = []
  hp.on('request', r => { if (!r.url().startsWith('file:') && !r.url().startsWith('data:')) requests.push(r.url()) })
  await hp.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 })
  await hp.goto(pathToFileURL(join(OUT, htmlFile)).href, { waitUntil: 'networkidle0' })
  check('html: opens with no network request', requests.length === 0, requests.slice(0, 3).join(', '))
  check('html: has no script', !/<script/i.test(html))
  const imgs = await hp.$$eval('figure img', is => is.map(i => ({ ok: i.complete && i.naturalWidth > 0, alt: i.alt })))
  check('html: every figure image draws and has alt text', imgs.length > 0 && imgs.every(i => i.ok && i.alt.length > 20), `${imgs.length} figures`)
  check('html: the title is the report\'s', (await hp.$eval('h1', h => h.textContent)) === title, title)
  const permalink = unescape(/<div class="qr">[^]*?<a href="([^"]+)"/.exec(html)[1])
  const qrSvg = /<div class="qr">(<svg[^]*?<\/svg>)/.exec(html)[1]
  check('html: the QR\'s modules are qrcode-generator\'s for the permalink printed beside it', JSON.stringify(modulesOfSvg(qrSvg)) === JSON.stringify(reference(permalink)), permalink.slice(0, 80))
  check('html: the permalink opens this report (#view=report)', permalink.startsWith(BASE) && permalink.includes('view=report'))
  check('html: the status caption and "How to cite this report"', html.includes("Statuses are relative to each place's own record, not better or worse.") && html.includes('How to cite this report'))
  await hp.screenshot({ path: join(SHOTS, 'report_export_html_top.png') })
  await hp.evaluate(() => document.querySelector('#h-figures').scrollIntoView())
  await hp.screenshot({ path: join(SHOTS, 'report_export_html_figures.png') })
  // a section of drawn charts (the first may be a categorical record's, which has its sentence and no chart)
  await hp.evaluate(() => [...document.querySelectorAll('section[aria-labelledby="h-figures"] h3')].find(h => h.nextElementSibling?.querySelector('img'))?.scrollIntoView())
  await hp.screenshot({ path: join(SHOTS, 'report_export_html_charts.png') })
  await hp.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 })
  await hp.evaluate(() => window.scrollTo(0, 0))
  await hp.screenshot({ path: join(SHOTS, 'report_export_html_390.png') })
  const place = await hp.$eval('#h-places + .scroll tbody td', td => td.textContent)
  await hp.close()

  // ---- the Word file ----
  const docxFile = readdirSync(OUT).find(f => f.endsWith('.docx'))
  const files = unzip(readFileSync(join(OUT, docxFile)))
  const xml = files.get('word/document.xml')?.toString('utf8') ?? ''
  const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  check('docx: word/document.xml holds the title', xml.includes(esc(title)), title)
  check('docx: word/document.xml holds a place name', xml.includes(esc(place)), place)
  check('docx: word/document.xml holds the permalink', xml.includes(esc(permalink)))
  const media = [...files.keys()].filter(k => k.startsWith('word/media/'))
  const pics = (xml.match(/<pic:pic /g) ?? []).length
  check('docx: word/media/ holds the images (figures and the QR)', media.length > 1 && pics === imgs.length + 1, `${media.length} media files, ${pics} pictures, ${imgs.length} figures + QR`)
  check('docx: every picture has alt text', (xml.match(/<wp:docPr [^>]*descr="[^"]{10,}"/g) ?? []).length === pics)
  console.log(`files: ${join(OUT, htmlFile)} (${(html.length / 1e6).toFixed(2)} MB), ${join(OUT, docxFile)} (${(statSync(join(OUT, docxFile)).size / 1e6).toFixed(2)} MB)`)
} finally {
  await browser.close()
  server.close()
}
const bad = results.filter(r => !r.ok).length
console.log(bad ? `${bad} of ${results.length} checks failed` : `all ${results.length} checks passed`)
process.exit(bad ? 1 : 0)
