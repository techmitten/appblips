// Cloudflare R2 through its S3 API, with AWS Signature Version 4 written on
// node:crypto (no SDK). The build server only ever uploads: each finished APK
// or AAB goes up once, in 5 MiB parts, so a slow home uplink shows progress
// after every part, a failed part is retried alone, and an upload cut short by
// a restart resumes from the parts already sent.

import { createHash, createHmac } from 'node:crypto'
import { open, stat } from 'node:fs/promises'

// A do-nothing default callback, typed so calls with arguments check.
const noop = /** @type {(...args: any[]) => any} */ (() => {})

export const PART_SIZE = 5 * 1024 * 1024 // S3's minimum for every part but the last
const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'

const sha256Hex = (data) => createHash('sha256').update(data).digest('hex')
const hmac = (key, data) => createHmac('sha256', key).update(data).digest()

// RFC 3986 encoding as SigV4 wants it (encodeURIComponent leaves !'()* alone).
function uriEncode(str, keepSlash = false) {
  const out = encodeURIComponent(str).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
  return keepSlash ? out.replace(/%2F/g, '/') : out
}

function amzDate(date) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
}

function canonicalQuery(params) {
  return Object.keys(params)
    .sort()
    .map((k) => `${uriEncode(k)}=${uriEncode(String(params[k]))}`)
    .join('&')
}

function signingKey(secretAccessKey, dateStamp, region, service) {
  const kDate = hmac(`AWS4${secretAccessKey}`, dateStamp)
  const kRegion = hmac(kDate, region)
  const kService = hmac(kRegion, service)
  return hmac(kService, 'aws4_request')
}

// Signs a request with the Authorization header. headers must include host;
// x-amz-date and x-amz-content-sha256 are added. Returns the headers to send.
export function signRequest({ method, host, path, query = {}, headers = {}, payloadHash = EMPTY_SHA256, accessKeyId, secretAccessKey, region = 'auto', service = 's3', date = new Date() }) {
  const stamp = amzDate(date)
  const dateStamp = stamp.slice(0, 8)
  const all = { ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v).trim()])), host, 'x-amz-date': stamp, 'x-amz-content-sha256': payloadHash }
  const names = Object.keys(all).sort()
  const canonicalHeaders = names.map((n) => `${n}:${all[n]}\n`).join('')
  const signedHeaders = names.join(';')
  const canonicalRequest = [method, uriEncode(path, true), canonicalQuery(query), canonicalHeaders, signedHeaders, payloadHash].join('\n')
  const scope = `${dateStamp}/${region}/${service}/aws4_request`
  const stringToSign = ['AWS4-HMAC-SHA256', stamp, scope, sha256Hex(canonicalRequest)].join('\n')
  const signature = createHmac('sha256', signingKey(secretAccessKey, dateStamp, region, service)).update(stringToSign).digest('hex')
  delete all.host // fetch sets it
  return { ...all, authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}` }
}

// A presigned GET URL (used by the CLI to fetch a finished build for testing;
// in production the Worker serves downloads through its R2 binding).
export function presignUrl({ host, path, accessKeyId, secretAccessKey, region = 'auto', service = 's3', expiresSeconds = 3600, date = new Date() }) {
  const stamp = amzDate(date)
  const dateStamp = stamp.slice(0, 8)
  const scope = `${dateStamp}/${region}/${service}/aws4_request`
  const query = {
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${accessKeyId}/${scope}`,
    'X-Amz-Date': stamp,
    'X-Amz-Expires': String(expiresSeconds),
    'X-Amz-SignedHeaders': 'host',
  }
  const canonicalRequest = ['GET', uriEncode(path, true), canonicalQuery(query), `host:${host}\n`, 'host', 'UNSIGNED-PAYLOAD'].join('\n')
  const stringToSign = ['AWS4-HMAC-SHA256', stamp, scope, sha256Hex(canonicalRequest)].join('\n')
  const signature = createHmac('sha256', signingKey(secretAccessKey, dateStamp, region, service)).update(stringToSign).digest('hex')
  return `https://${host}${uriEncode(path, true)}?${canonicalQuery({ ...query, 'X-Amz-Signature': signature })}`
}

export function partCount(size, partSize = PART_SIZE) {
  return Math.max(1, Math.ceil(size / partSize))
}

function xmlValue(xml, tag) {
  const m = new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(xml)
  return m ? m[1] : null
}

function xmlEscape(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

export function createR2Client({ accountId, accessKeyId, secretAccessKey, bucket, endpoint, fetchImpl = fetch, retryDelayMs = 2000 }) {
  const host = endpoint ? new URL(endpoint).host : `${accountId}.r2.cloudflarestorage.com`
  const objectPath = (key) => `/${bucket}/${key}`

  async function call({ method, key, query = {}, body, headers = {}, expect = 200 }) {
    const payloadHash = body ? sha256Hex(body) : EMPTY_SHA256
    const path = objectPath(key)
    const signed = signRequest({ method, host, path, query, headers, payloadHash, accessKeyId, secretAccessKey })
    const qs = canonicalQuery(query)
    const res = await fetchImpl(`https://${host}${uriEncode(path, true)}${qs ? `?${qs}` : ''}`, { method, headers: signed, body })
    const text = await res.text()
    if (res.status !== expect) {
      const code = xmlValue(text, 'Code')
      const err = new Error(`R2 ${method} ${key} failed: ${res.status}${code ? ` ${code}` : ''}`)
      err.status = res.status
      throw err
    }
    return { res, text }
  }

  async function withRetry(fn, attempts = 3) {
    let last
    for (let i = 0; i < attempts; i++) {
      try {
        return await fn()
      } catch (e) {
        last = e
        if (e.status && e.status < 500 && e.status !== 429 && e.status !== 408) break
        if (i < attempts - 1) await new Promise((r) => setTimeout(r, retryDelayMs * (i + 1)))
      }
    }
    throw last
  }

  // Uploads a file. state ({ uploadId, parts: [{ partNumber, etag }] }) is
  // updated in place and passed to onState after every part, so the caller
  // can persist it and resume later. onProgress(sentBytes, totalBytes).
  async function uploadFile({ key, filePath, contentType = 'application/octet-stream', state = {}, onState = noop, onProgress = noop, partSize = PART_SIZE }) {
    const { size } = await stat(filePath)
    const total = partCount(size, partSize)
    if (!state.uploadId) {
      const { text } = await withRetry(() => call({ method: 'POST', key, query: { uploads: '' }, headers: { 'content-type': contentType } }))
      state.uploadId = xmlValue(text, 'UploadId')
      if (!state.uploadId) throw new Error('R2 did not return an upload ID.')
      state.parts = []
      await onState(state)
    }
    state.parts ||= []
    const done = new Set(state.parts.map((p) => p.partNumber))
    const sentOf = () => state.parts.reduce((n, p) => n + Math.min(partSize, size - (p.partNumber - 1) * partSize), 0)
    onProgress(sentOf(), size)
    const fh = await open(filePath, 'r')
    try {
      for (let n = 1; n <= total; n++) {
        if (done.has(n)) continue
        const start = (n - 1) * partSize
        const length = Math.min(partSize, size - start)
        const buf = Buffer.alloc(length)
        await fh.read(buf, 0, length, start)
        const { res } = await withRetry(() => call({ method: 'PUT', key, query: { partNumber: n, uploadId: state.uploadId }, body: buf }))
        const etag = res.headers.get('etag')
        if (!etag) throw new Error(`R2 returned no ETag for part ${n}.`)
        state.parts.push({ partNumber: n, etag })
        await onState(state)
        onProgress(sentOf(), size)
      }
    } finally {
      await fh.close()
    }
    const parts = [...state.parts].sort((a, b) => a.partNumber - b.partNumber)
    const xml = `<CompleteMultipartUpload>${parts.map((p) => `<Part><PartNumber>${p.partNumber}</PartNumber><ETag>${xmlEscape(p.etag)}</ETag></Part>`).join('')}</CompleteMultipartUpload>`
    await withRetry(() => call({ method: 'POST', key, query: { uploadId: state.uploadId }, body: Buffer.from(xml), headers: { 'content-type': 'application/xml' } }))
    return { key, size }
  }

  async function abortUpload(key, uploadId) {
    await call({ method: 'DELETE', key, query: { uploadId }, expect: 204 }).catch(() => {})
  }

  function presign(key, expiresSeconds = 3600) {
    return presignUrl({ host, path: objectPath(key), accessKeyId, secretAccessKey, expiresSeconds })
  }

  return { uploadFile, abortUpload, presign, host }
}
