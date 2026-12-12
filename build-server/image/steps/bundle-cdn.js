#!/usr/bin/env node
// Makes a generated web app work offline inside the Android wrapper: finds
// the libraries it loads from public CDNs (script/link tags, import maps,
// ES module imports, CSS url()/@import, Google Fonts), downloads them into
// cdn-vendor/<host>/<path> and points the app at the local copies.
//
// It runs in the sandboxed "web" container. The network there reaches only
// an allow-list proxy, so only the hosts below can be fetched at all. A URL
// that can't be bundled (another host, a computed URL, a failed download,
// a size limit) stays remote and is reported; the build never fails here.
//
// Three passes, so circular imports between CDN modules can't deadlock:
// crawl (fetch everything, following CSS and module imports), assign each
// fetched file a local path, then rewrite and write files.

import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

// A do-nothing default callback, typed so calls with arguments check.
const noop = /** @type {(...args: any[]) => any} */ (() => {})

export const VENDOR_DIR = 'cdn-vendor'
export const DEFAULT_ALLOWED_HOSTS = [
  'cdn.jsdelivr.net',
  'unpkg.com',
  'cdnjs.cloudflare.com',
  'esm.sh',
  'cdn.tailwindcss.com',
  'fonts.googleapis.com',
  'fonts.gstatic.com',
]
// Google Fonts picks the font format from the browser: ask as Android Chrome
// so the CSS lists woff2 files, which the WebView loads.
export const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36'

const APP_FILE = /\.(html?|css|m?js)$/i
const ABSOLUTE_URL = /(?:https?:)?\/\/([a-z0-9.-]+\.[a-z]{2,})(\/[^\s'"`<>()\\]*)?/gi
const CSS_URL = /url\(\s*(['"]?)([^'")\s]+)\1\s*\)/g
const CSS_IMPORT = /@import\s+(['"])([^'"]+)\1/g
const JS_STATIC = /\b(import|export)\s*(?:[\w*${}\s,]*?\bfrom\s*)?(['"])([^'"\n]+)\2/g
const JS_DYNAMIC = /\bimport\s*\(\s*(['"])([^'"\n]+)\1\s*\)/g
const IMPORT_MAP = /<script\b[^>]*type\s*=\s*["']importmap["'][^>]*>([\s\S]*?)<\/script>/gi

const EXT_BY_TYPE = [
  [/javascript|ecmascript/, '.js'],
  [/text\/css/, '.css'],
  [/json/, '.json'],
  [/wasm/, '.wasm'],
  [/font\/woff2|application\/font-woff2/, '.woff2'],
  [/font\/woff|application\/font-woff/, '.woff'],
  [/font\/ttf|font\/sfnt|x-font-ttf/, '.ttf'],
  [/font\/otf/, '.otf'],
  [/image\/svg/, '.svg'],
  [/image\/png/, '.png'],
  [/image\/jpe?g/, '.jpg'],
  [/image\/gif/, '.gif'],
  [/image\/webp/, '.webp'],
]

function typeOf(contentType = '') {
  const ct = contentType.toLowerCase()
  if (/javascript|ecmascript/.test(ct)) return 'js'
  if (/text\/css/.test(ct)) return 'css'
  if (/text\/html/.test(ct)) return 'html'
  return 'other'
}

function stripTrailing(url) {
  return url.replace(/[.,;:!?]+$/, '')
}

function isLocalSpecifier(spec) {
  return spec.startsWith('/') || spec.startsWith('./') || spec.startsWith('../') || /^https?:\/\//i.test(spec)
}

// cdn-vendor/<host>/<path>, with an extension the WebView's local server maps
// to the right MIME type (module scripts are refused without a JS type).
export function localPathFor(url, contentType, used = new Map()) {
  const u = new URL(url)
  let p = decodeURIComponentSafe(u.pathname)
  if (p.endsWith('/') || !p) p += 'index'
  p = p.split('/').map((seg) => seg.replace(/[^A-Za-z0-9._@+=,-]/g, '_').replace(/^\.+$/, '_')).join('/')
  const wanted = (EXT_BY_TYPE.find(([re]) => re.test((contentType || '').toLowerCase())) || [])[1]
  const hash = (s) => createHash('sha1').update(s).digest('hex').slice(0, 8)
  if (u.search) {
    const ext = wanted && p.toLowerCase().endsWith(wanted) ? wanted : ''
    p = `${ext ? p.slice(0, -ext.length) : p}__${hash(u.search)}${ext}`
  }
  if (wanted && !p.toLowerCase().endsWith(wanted)) p += wanted
  let rel = `${VENDOR_DIR}/${u.hostname}${p}`
  const owner = used.get(rel.toLowerCase())
  if (owner && owner !== url) rel = rel.replace(/(\.[A-Za-z0-9]+)?$/, (ext) => `__${hash(url)}${ext}`)
  used.set(rel.toLowerCase(), url)
  return rel
}

function decodeURIComponentSafe(s) {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

function relativeRef(fromFile, toFile) {
  const r = path.posix.relative(path.posix.dirname(fromFile), toFile)
  return r.startsWith('.') ? r : `./${r}`
}

async function listAppFiles(root) {
  const out = []
  async function walk(dir) {
    for (const ent of await readdir(dir, { withFileTypes: true })) {
      if (ent.name === 'node_modules' || ent.name === VENDOR_DIR) continue
      const full = path.join(dir, ent.name)
      if (ent.isDirectory()) await walk(full)
      else if (ent.isFile() && APP_FILE.test(ent.name)) out.push(path.relative(root, full).split(path.sep).join('/'))
    }
  }
  await walk(root)
  return out
}

// Absolute CDN URLs anywhere in an app-owned file. Returns
// [{ url, index, length, computed }] for allowed hosts only.
export function findAppUrls(text, allowed) {
  const hits = []
  for (const m of text.matchAll(ABSOLUTE_URL)) {
    const host = m[1].toLowerCase()
    if (!allowed.has(host)) continue
    let raw = stripTrailing(m[0])
    let computed = false
    const interp = raw.indexOf('${')
    if (interp !== -1) {
      raw = raw.slice(0, interp)
      computed = true
    }
    const after = text[m.index + raw.length]
    // "…/npm/" + name or `…/${v}/…`: only part of the URL is written out.
    if (after === '$' || after === '+') computed = true
    const url = raw.startsWith('//') ? `https:${raw}` : raw
    hits.push({ url, index: m.index, length: raw.length, computed })
  }
  return hits
}

// References inside a fetched CDN file, resolved against its URL.
// Returns [{ spec, url }] (url is absolute).
export function findNestedRefs(type, text, baseUrl) {
  const refs = []
  const add = (spec) => {
    if (!spec || spec.startsWith('data:') || spec.startsWith('#') || spec.startsWith('blob:')) return
    try {
      refs.push({ spec, url: new URL(spec, baseUrl).href })
    } catch { /* not a URL */ }
  }
  if (type === 'css') {
    for (const m of text.matchAll(CSS_URL)) add(m[2])
    for (const m of text.matchAll(CSS_IMPORT)) add(m[2])
  } else if (type === 'js') {
    for (const m of text.matchAll(JS_STATIC)) if (isLocalSpecifier(m[3])) add(m[3])
    for (const m of text.matchAll(JS_DYNAMIC)) if (isLocalSpecifier(m[2])) add(m[2])
  }
  return refs
}

function rewriteNested(type, text, baseUrl, mapUrl) {
  const swap = (spec) => {
    if (!spec || spec.startsWith('data:') || spec.startsWith('#')) return null
    try {
      return mapUrl(new URL(spec, baseUrl).href)
    } catch {
      return null
    }
  }
  if (type === 'css') {
    text = text.replace(CSS_URL, (all, q, spec) => {
      const to = swap(spec)
      return to ? `url(${q}${to}${q})` : all
    })
    text = text.replace(CSS_IMPORT, (all, q, spec) => {
      const to = swap(spec)
      return to ? `@import ${q}${to}${q}` : all
    })
  } else if (type === 'js') {
    text = text.replace(JS_STATIC, (all, kw, q, spec) => {
      if (!isLocalSpecifier(spec)) return all
      const to = swap(spec)
      return to ? all.slice(0, all.length - spec.length - 1) + to + q : all
    })
    text = text.replace(JS_DYNAMIC, (all, q, spec) => {
      if (!isLocalSpecifier(spec)) return all
      const to = swap(spec)
      return to ? all.replace(`${q}${spec}${q}`, `${q}${to}${q}`) : all
    })
  }
  return text
}

// Import-map entries whose key and value end in "/" map a whole folder
// (e.g. "three/addons/" -> ".../examples/jsm/"). Only the files the app
// actually imports through them are downloaded.
function prefixMappings(appTexts, allowed) {
  const mappings = []
  for (const text of appTexts.values()) {
    for (const m of text.matchAll(IMPORT_MAP)) {
      let json
      try {
        json = JSON.parse(m[1])
      } catch {
        continue
      }
      const groups = [json.imports || {}, ...Object.values(json.scopes || {})]
      for (const imports of groups) {
        for (const [key, value] of Object.entries(imports)) {
          if (typeof value !== 'string' || !key.endsWith('/') || !value.endsWith('/')) continue
          let host
          try {
            host = new URL(value).hostname
          } catch {
            continue
          }
          if (allowed.has(host)) mappings.push({ key, value })
        }
      }
    }
  }
  return mappings
}

function specifiersWithPrefix(appTexts, prefix) {
  const found = new Set()
  const esc = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(`(['"])${esc}([^'"\\s]+)\\1`, 'g')
  for (const text of appTexts.values()) for (const m of text.matchAll(re)) found.add(m[2])
  return [...found]
}

export async function bundleCdn({
  root,
  fetchImpl = fetch,
  allowedHosts = DEFAULT_ALLOWED_HOSTS,
  maxTotalBytes = 50 * 1024 * 1024,
  maxFileBytes = 20 * 1024 * 1024,
  maxFiles = 2000,
  concurrency = 6,
  timeoutMs = 30000,
  log = noop,
} = {}) {
  const allowed = new Set(allowedHosts.map((h) => h.toLowerCase()))
  const report = { vendored: [], kept: [], totalBytes: 0 }
  const keptSeen = new Set()
  const keep = (url, reason) => {
    if (keptSeen.has(url)) return
    keptSeen.add(url)
    report.kept.push({ url, reason })
  }

  const appFiles = await listAppFiles(root)
  const appTexts = new Map()
  for (const f of appFiles) appTexts.set(f, await readFile(path.join(root, f), 'utf8'))

  // ---- pass 1: crawl ----
  const fetched = new Map() // url -> { type, contentType, body: Buffer, finalUrl }
  const failed = new Set()
  const queued = new Set()
  const queue = []
  const enqueue = (url) => {
    if (queued.has(url)) return
    let host
    try {
      host = new URL(url).hostname.toLowerCase()
    } catch {
      return
    }
    if (!allowed.has(host)) {
      keep(url, 'host not on the allow-list')
      return
    }
    queued.add(url)
    queue.push(url)
  }

  const prefixes = prefixMappings(appTexts, allowed)
  const prefixValues = new Set(prefixes.map((p) => p.value))
  for (const text of appTexts.values()) {
    for (const hit of findAppUrls(text, allowed)) {
      if (prefixValues.has(hit.url)) continue
      if (hit.computed) keep(hit.url, 'built at run time (computed URL)')
      else enqueue(hit.url)
    }
  }
  for (const { key, value } of prefixes) {
    for (const rest of specifiersWithPrefix(appTexts, key)) enqueue(value + rest)
  }

  async function fetchOne(url) {
    if (fetched.size + failed.size >= maxFiles) {
      failed.add(url)
      keep(url, 'too many files')
      return
    }
    try {
      const get = () => fetchImpl(url, { headers: { 'user-agent': ANDROID_UA, accept: '*/*' }, redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) })
      // One retry for network errors (not for HTTP errors).
      const res = await get().catch(() => get())
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const finalUrl = res.url || url
      if (!allowed.has(new URL(finalUrl).hostname.toLowerCase())) throw new Error('redirected to another host')
      const contentType = res.headers.get('content-type') || ''
      const type = typeOf(contentType)
      if (type === 'html') throw new Error('not a file (got a web page)')
      const body = Buffer.from(await res.arrayBuffer())
      if (body.length > maxFileBytes) throw new Error('file too large')
      if (report.totalBytes + body.length > maxTotalBytes) throw new Error('total size limit reached')
      report.totalBytes += body.length
      fetched.set(url, { type, contentType, body, finalUrl })
      log(`fetched ${url} (${body.length} bytes)`)
      if (type === 'css' || type === 'js') {
        for (const ref of findNestedRefs(type, body.toString('utf8'), finalUrl)) enqueue(ref.url)
      }
    } catch (e) {
      failed.add(url)
      const bare = new URL(url).pathname === '/' && !new URL(url).search
      // A bare origin is usually <link rel="preconnect">, not a file: no warning.
      if (!bare) keep(url, `download failed: ${e.message}`)
      else keptSeen.add(url)
    }
  }

  let active = 0
  await new Promise((resolve) => {
    const pump = () => {
      if (!queue.length && !active) return resolve()
      while (active < concurrency && queue.length) {
        const url = queue.shift()
        active++
        fetchOne(url).finally(() => {
          active--
          pump()
        })
      }
    }
    pump()
  })

  // ---- pass 2: local paths ----
  const used = new Map()
  const localOf = new Map()
  for (const [url, item] of [...fetched].sort(([a], [b]) => a.localeCompare(b))) {
    localOf.set(url, localPathFor(url, item.contentType, used))
  }

  // A folder mapping works only if every file landed at its exact remote path.
  const prefixLocal = new Map()
  for (const { key, value } of prefixes) {
    const rests = specifiersWithPrefix(appTexts, key)
    const base = localPathFor(value + 'x', '', new Map()).slice(0, -1)
    const ok = rests.length > 0 && rests.every((rest) => localOf.get(value + rest) === base + rest)
    if (ok) prefixLocal.set(value, base)
    else keep(value, 'folder mapping in the import map kept remote (some files could not be bundled to matching paths)')
  }

  // ---- pass 3: rewrite + write ----
  for (const [url, item] of fetched) {
    const file = localOf.get(url)
    let data = item.body
    if (item.type === 'css' || item.type === 'js') {
      const text = rewriteNested(item.type, item.body.toString('utf8'), item.finalUrl, (abs) => {
        const to = localOf.get(abs)
        return to ? relativeRef(file, to) : null
      })
      data = Buffer.from(text, 'utf8')
    }
    const dest = path.resolve(root, file)
    if (!dest.startsWith(path.resolve(root, VENDOR_DIR) + path.sep)) continue
    await mkdir(path.dirname(dest), { recursive: true })
    await writeFile(dest, data)
    report.vendored.push({ url, path: file, bytes: item.body.length })
  }

  for (const [file, text] of appTexts) {
    const hits = findAppUrls(text, allowed)
    if (!hits.length && !prefixLocal.size) continue
    let out = ''
    let last = 0
    for (const hit of hits) {
      let to = hit.computed ? null : localOf.get(hit.url)
      if (!to && prefixLocal.has(hit.url)) to = prefixLocal.get(hit.url)
      if (!to) continue
      let ref = relativeRef(file, to)
      if (hit.url.endsWith('/') && !ref.endsWith('/')) ref += '/'
      out += text.slice(last, hit.index) + ref
      last = hit.index + hit.length
    }
    out += text.slice(last)
    if (out !== text) await writeFile(path.join(root, file), out)
  }

  report.vendored.sort((a, b) => a.url.localeCompare(b.url))
  return report
}

// CLI: node bundle-cdn.js <webRoot> [reportFile]
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const [root, reportFile] = process.argv.slice(2)
  if (!root) {
    console.error('usage: bundle-cdn.js <webRoot> [reportFile]')
    process.exit(2)
  }
  const report = await bundleCdn({ root, log: (m) => console.log(m) })
  console.log(`Bundled ${report.vendored.length} files (${(report.totalBytes / 1048576).toFixed(1)} MB); kept ${report.kept.length} remote.`)
  for (const k of report.kept) console.log(`  kept remote: ${k.url} (${k.reason})`)
  if (reportFile) await writeFile(reportFile, JSON.stringify(report, null, 2))
}
