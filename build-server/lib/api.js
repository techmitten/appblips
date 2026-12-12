// The build API as a Fetch handler (Request in, Response out), like the
// shared handlers in electron/server/. Only the web.appblips.com Worker calls
// it, through the Cloudflare Tunnel, with the shared secret.

import { timingSafeEqual, createHash } from 'node:crypto'
import { statfs } from 'node:fs/promises'
import { validateJobMeta, validateSigning } from './meta.js'
import { QueueFullError } from './jobs.js'

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

export function checkBearer(header, secret) {
  const m = /^Bearer (.+)$/.exec(header || '')
  if (!m) return false
  // Hash both sides so the comparison is constant-time whatever the length.
  const a = createHash('sha256').update(m[1]).digest()
  const b = createHash('sha256').update(secret).digest()
  return timingSafeEqual(a, b)
}

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47])
const JPEG = Buffer.from([0xff, 0xd8, 0xff])
const WEBP_RIFF = Buffer.from('RIFF')
const ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04])

function imageKind(buf) {
  if (buf.subarray(0, 4).equals(PNG)) return 'png'
  if (buf.subarray(0, 3).equals(JPEG)) return 'jpeg'
  if (buf.subarray(0, 4).equals(WEBP_RIFF) && buf.subarray(8, 12).toString() === 'WEBP') return 'webp'
  return null
}

async function fileField(form, name) {
  const v = form.get(name)
  if (!v || typeof v === 'string') return null
  return Buffer.from(await v.arrayBuffer())
}

function jsonField(form, name) {
  const v = form.get(name)
  if (typeof v !== 'string') return undefined
  try {
    return JSON.parse(v)
  } catch {
    return null
  }
}

export function createApi({ secret, jobs, generateKeystore, dataDir, imageVersion = 'unknown' }) {
  async function submitJob(request) {
    let form
    try {
      form = await request.formData()
    } catch {
      return json(400, { error: 'Send the job as multipart/form-data.' })
    }
    const { meta, errors } = validateJobMeta(jsonField(form, 'meta'))
    const signingInput = jsonField(form, 'signing')
    const { signing, errors: signingErrors } = validateSigning(signingInput)
    Object.assign(errors, signingErrors)
    const project = await fileField(form, 'project')
    const icon = await fileField(form, 'icon')
    const keystore = await fileField(form, 'keystore')
    if (!project || !project.subarray(0, 4).equals(ZIP)) errors.project = 'Attach the project as a .zip file.'
    if (!icon || !imageKind(icon)) errors.icon = 'Attach the app icon as a PNG, JPEG or WebP image.'
    else if (icon.length > 5 * 1024 * 1024) errors.icon = 'The icon can be at most 5 MB.'
    if (!keystore || keystore.length < 100 || keystore.length > 64 * 1024) errors.keystore = 'Attach the keystore file.'
    if (Object.keys(errors).length) return json(400, { error: 'Some job details are missing or wrong.', fields: errors })
    try {
      const job = await jobs.submit({ meta, signing, files: { project, icon, keystore } })
      return json(202, job)
    } catch (e) {
      if (e instanceof QueueFullError) return json(503, { error: e.message })
      throw e
    }
  }

  async function health() {
    let freeBytes = null
    try {
      const s = await statfs(dataDir)
      freeBytes = s.bavail * s.bsize
    } catch { /* not there yet */ }
    return json(200, { ok: true, ...jobs.stats(), freeBytes, imageVersion })
  }

  return async function handle(request) {
    const url = new URL(request.url)
    if (!url.pathname.startsWith('/v1/')) return json(404, { error: 'Not found.' })
    if (!checkBearer(request.headers.get('authorization'), secret)) return json(401, { error: 'Unauthorized.' })

    try {
      if (url.pathname === '/v1/health' && request.method === 'GET') return await health()
      if (url.pathname === '/v1/keystores' && request.method === 'POST') {
        let body = {}
        try {
          body = await request.json()
        } catch { /* empty body is fine */ }
        const ks = await generateKeystore({ commonName: typeof body?.commonName === 'string' ? body.commonName : '' })
        return json(201, ks)
      }
      if (url.pathname === '/v1/jobs' && request.method === 'POST') return await submitJob(request)
      const m = /^\/v1\/jobs\/([0-9a-f-]{36})$/.exec(url.pathname)
      if (m) {
        if (request.method === 'GET') {
          const job = jobs.get(m[1])
          return job ? json(200, job) : json(404, { error: 'No such job.' })
        }
        if (request.method === 'DELETE') {
          try {
            const job = await jobs.cancel(m[1])
            return job ? json(200, job) : json(404, { error: 'No such job.' })
          } catch (e) {
            if (e.code === 'CONFLICT') return json(409, { error: e.message })
            throw e
          }
        }
        return json(405, { error: 'Method not allowed.' })
      }
      return json(404, { error: 'Not found.' })
    } catch (e) {
      console.error(e)
      return json(500, { error: 'The build server hit an internal error.' })
    }
  }
}
