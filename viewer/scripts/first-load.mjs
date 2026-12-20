// the bytes of the first load (README "Coverage in parts"): a built viewer and a catalog folder served on one local port, the
// text gzipped as a static host sends it (the storage host sends JSON compressed, Parquet as it is), the default Matrix opened
// in headless Chrome, and every byte on the wire counted until its cells are drawn and the network has been quiet for a second.
//   npm run build && node viewer/scripts/first-load.mjs --catalog <a built catalog folder> [--dist viewer/dist] [--hash '#pi=coll:mr_eez'] [--mbps 10]
// (--mbps: a link of that many megabits a second down and 40 ms of latency, for a time that means something; default unthrottled)
// prints the total, the catalog's part and the five largest responses. layers.json (the gazetteer's titles) comes from the
// storage host itself and is counted apart.
import { createServer } from 'node:http'
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import { extname, resolve, sep } from 'node:path'
import { gzipSync } from 'node:zlib'
import puppeteer from 'puppeteer-core'

const args = process.argv.slice(2)
const flag = (k, d) => { const at = args.indexOf(k); return at >= 0 ? args[at + 1] : d }
const DIST = resolve(flag('--dist', 'viewer/dist'))
const CATALOG = resolve(flag('--catalog', 'catalog'))
const HASH = flag('--hash', '')
const MBPS = Number(flag('--mbps', '0'))
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.parquet': 'application/vnd.apache.parquet', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' }
const TEXT = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.webmanifest'])
if (!existsSync(resolve(DIST, 'index.html'))) throw new Error(`no built viewer in ${DIST}: npm run build`)
if (!existsSync(resolve(CATALOG, 'indicators.json'))) throw new Error(`no catalog in ${CATALOG}`)

// one port: the app at /, the catalog at /catalog/ (CORS and Range as the storage host)
const server = createServer((req, res) => {
  const path = decodeURIComponent((req.url ?? '/').split('?')[0])
  const [root, rel] = path.startsWith('/catalog/') ? [CATALOG, path.slice(9)] : [DIST, path === '/' ? 'index.html' : path.slice(1)]
  const file = resolve(root, rel)
  if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) { res.statusCode = 404; return res.end() }
  const ext = extname(file)
  res.setHeader('Content-Type', TYPES[ext] ?? 'application/octet-stream')
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Cache-Control', 'no-store')
  if (TEXT.has(ext) && /gzip/.test(String(req.headers['accept-encoding'] ?? ''))) {
    const body = gzipSync(readFileSync(file))
    res.setHeader('Content-Encoding', 'gzip')
    res.setHeader('Content-Length', String(body.length))
    return res.end(body)
  }
  res.setHeader('Content-Length', String(statSync(file).size))
  createReadStream(file).pipe(res)
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
const origin = `http://127.0.0.1:${server.address().port}`

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
try {
  const page = await browser.newPage()
  await page.setViewport({ width: 1440, height: 900 })
  const cdp = await page.createCDPSession()
  await cdp.send('Network.enable')
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
  if (MBPS > 0) await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 40, downloadThroughput: MBPS * 125_000, uploadThroughput: MBPS * 125_000 })
  const urls = new Map()
  const bytes = new Map()
  let inflight = 0
  let quietSince = Date.now()
  cdp.on('Network.requestWillBeSent', e => { urls.set(e.requestId, e.request.url); inflight++ })
  cdp.on('Network.loadingFinished', e => { bytes.set(e.requestId, e.encodedDataLength); inflight--; quietSince = Date.now() })
  cdp.on('Network.loadingFailed', e => { bytes.set(e.requestId, 0); inflight--; quietSince = Date.now() })
  const t0 = Date.now()
  await page.goto(`${origin}/?data=${encodeURIComponent(origin + '/catalog/')}${HASH}`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('button.cell', { timeout: 120_000 })
  const drawn = Date.now() - t0
  while (inflight > 0 || Date.now() - quietSince < 1000) await new Promise(r => setTimeout(r, 100))
  const list = [...bytes].map(([id, n]) => ({ url: urls.get(id) ?? '', n }))
  const local = list.filter(x => x.url.startsWith(origin))
  const sum = xs => xs.reduce((a, x) => a + x.n, 0)
  const kb = n => `${(n / 1000).toFixed(1)} kB`
  const cat = local.filter(x => x.url.includes('/catalog/'))
  console.log(`first load of ${HASH || 'the default Matrix'} (${DIST.replace(process.cwd() + '/', '')}, catalog ${CATALOG.replace(process.cwd() + '/', '')}): cells drawn in ${drawn} ms${MBPS > 0 ? ` at ${MBPS} Mbit/s` : ''}`)
  console.log(`  ${kb(sum(local))} over ${local.length} requests, of which the catalog ${kb(sum(cat))} (${cat.length} files); from the storage host ${kb(sum(list) - sum(local))} (${list.length - local.length})`)
  for (const x of [...list].sort((a, b) => b.n - a.n).slice(0, 5)) console.log(`  ${kb(x.n).padStart(10)}  ${x.url.replace(origin, '').split('?')[0]}`)
} finally {
  await browser.close()
  server.close()
}
