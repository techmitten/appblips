#!/usr/bin/env node
// Command-line client for the build API: what the Worker will do in phase 2,
// for testing a build server end to end.
//
//   node scripts/submit.js <project folder or .zip> --name "My App" --icon icon.png [options]
//
// Options:
//   --kind html|codebase     default: codebase if the folder has package.json
//   --package com.me.myapp   default: suggested from --name
//   --version-code N         default 1
//   --version-name 1.0       default 1.0
//   --aab                    also build the AAB   (--aab-only: just the AAB)
//   --no-cdn                 don't bundle CDN libraries
//   --keystore file.json     signing details saved by an earlier run; when it
//                            doesn't exist yet, a new keystore is created and saved there
//   --out dir                download the finished files here
//
// Environment: BUILD_API_URL (default http://127.0.0.1:8787), BUILD_API_SECRET,
// CF_ACCESS_CLIENT_ID / CF_ACCESS_CLIENT_SECRET (Cloudflare Access service
// token, when going through the tunnel), and for downloading from R2:
// R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET.

import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { suggestPackageId } from '../lib/packageId.js'
import { zipDirectory } from '../lib/zip.js'
import { createR2Client } from '../lib/r2.js'

const { values: opts, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    name: { type: 'string' },
    icon: { type: 'string' },
    kind: { type: 'string' },
    package: { type: 'string' },
    'version-code': { type: 'string', default: '1' },
    'version-name': { type: 'string', default: '1.0' },
    aab: { type: 'boolean', default: false },
    'aab-only': { type: 'boolean', default: false },
    'no-cdn': { type: 'boolean', default: false },
    keystore: { type: 'string' },
    out: { type: 'string' },
  },
})

const die = (m) => {
  console.error(m)
  process.exit(1)
}

const project = positionals[0]
if (!project || !opts.name || !opts.icon) die('usage: submit.js <project folder|zip> --name "App name" --icon icon.png [--aab] [--keystore ks.json] [--out dir]')

const base = (process.env.BUILD_API_URL || 'http://127.0.0.1:8787').replace(/\/$/, '')
const secret = process.env.BUILD_API_SECRET || die('Set BUILD_API_SECRET.')
const headers = { authorization: `Bearer ${secret}` }
if (process.env.CF_ACCESS_CLIENT_ID) {
  headers['cf-access-client-id'] = process.env.CF_ACCESS_CLIENT_ID
  headers['cf-access-client-secret'] = process.env.CF_ACCESS_CLIENT_SECRET || ''
}

async function api(method, p, body) {
  const res = await fetch(`${base}${p}`, { method, headers: body instanceof FormData ? headers : { ...headers, 'content-type': 'application/json' }, body: body instanceof FormData ? body : body && JSON.stringify(body) })
  const text = await res.text()
  let data
  try {
    data = JSON.parse(text)
  } catch {
    data = { error: text.slice(0, 300) }
  }
  if (!res.ok) die(`${method} ${p} → ${res.status}: ${JSON.stringify(data, null, 2)}`)
  return data
}

const isDir = (await stat(project)).isDirectory()
const kind = opts.kind || (isDir && (await stat(path.join(project, 'package.json')).catch(() => null)) ? 'codebase' : 'html')
const zip = isDir ? await zipDirectory(project) : await readFile(project)

// Signing: reuse a saved keystore, or create one and save it first.
let ks
const ksFile = opts.keystore || `${(opts.package || suggestPackageId({ appName: opts.name })).replace(/\./g, '_')}.keystore.json`
try {
  ks = JSON.parse(await readFile(ksFile, 'utf8'))
  console.log(`Using keystore ${ksFile}`)
} catch {
  console.log('Creating a new keystore…')
  ks = await api('POST', '/v1/keystores', { commonName: opts.name })
  await writeFile(ksFile, JSON.stringify(ks, null, 2), { mode: 0o600 })
  console.log(`Saved keystore and password to ${ksFile} (SHA-256 ${ks.sha256}). Keep it safe.`)
}

const outputs = opts['aab-only'] ? ['aab'] : opts.aab ? ['apk', 'aab'] : ['apk']
const meta = {
  kind,
  appName: opts.name,
  packageId: opts.package || suggestPackageId({ appName: opts.name }),
  versionCode: Number(opts['version-code']),
  versionName: opts['version-name'],
  outputs,
  bundleCdn: !opts['no-cdn'],
}
const form = new FormData()
form.set('meta', JSON.stringify(meta))
form.set('signing', JSON.stringify({ keyAlias: ks.keyAlias, storePassword: ks.storePassword, keyPassword: ks.keyPassword }))
form.set('project', new Blob([zip]), 'project.zip')
form.set('icon', new Blob([await readFile(opts.icon)]), 'icon')
form.set('keystore', new Blob([Buffer.from(ks.keystore, 'base64')]), 'keystore')

console.log(`Submitting ${meta.appName} (${meta.packageId}, ${kind}, ${outputs.join('+')}, ${(zip.length / 1024).toFixed(0)} KB)…`)
const started = Date.now()
let job = await api('POST', '/v1/jobs', form)
console.log(`Job ${job.jobId}`)

let last = ''
let shownLines = 0
while (!['done', 'failed', 'cancelled'].includes(job.status)) {
  await new Promise((r) => setTimeout(r, 2000))
  // Keep polling through a brief outage (an api restart, a tunnel blip).
  try {
    job = await api('GET', `/v1/jobs/${job.jobId}`)
  } catch (e) {
    console.log(`(poll failed: ${e.cause?.code || e.message}; retrying)`)
    continue
  }
  const up = job.status === 'uploading' && job.upload.totalBytes ? ` ${Math.round((100 * job.upload.sentBytes) / job.upload.totalBytes)}%` : ''
  const line = `${job.status}${job.status === 'queued' ? ` (#${job.position})` : ''}${up}`
  if (line !== last) {
    console.log(`[${Math.round((Date.now() - started) / 1000)}s] ${line}`)
    last = line
  }
  if (process.env.VERBOSE && job.logTail.length > shownLines) {
    for (const l of job.logTail.slice(shownLines)) console.log(`    ${l}`)
    shownLines = job.logTail.length
  }
}

for (const w of job.warnings) console.log(`warning: ${w}`)
if (job.status !== 'done') {
  console.log(job.logTail.slice(-40).join('\n'))
  die(`Job ${job.status}: ${job.error || ''}`)
}
console.log(`Done in ${Math.round((Date.now() - started) / 1000)}s.`)

let r2
if (process.env.R2_ACCESS_KEY_ID) {
  r2 = createR2Client({ accountId: process.env.R2_ACCOUNT_ID, accessKeyId: process.env.R2_ACCESS_KEY_ID, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY, bucket: process.env.R2_BUCKET || 'appblips-android-builds', endpoint: process.env.R2_ENDPOINT })
}
for (const a of job.artifacts) {
  console.log(`${a.type.toUpperCase()}: ${(a.size / 1048576).toFixed(2)} MB, sha256 ${a.sha256}`)
  if (a.localPath) {
    console.log(`  on the build machine: ${a.localPath}`)
    if (opts.out) {
      await mkdir(opts.out, { recursive: true })
      await copyFile(a.localPath, path.join(opts.out, path.basename(a.localPath)))
    }
  } else if (a.r2Key) {
    console.log(`  R2: ${a.r2Key}`)
    if (r2) {
      const url = r2.presign(a.r2Key, 3600)
      console.log(`  link (1 hour): ${url}`)
      if (opts.out) {
        const res = await fetch(url)
        if (!res.ok) die(`download failed: ${res.status}`)
        await mkdir(opts.out, { recursive: true })
        await writeFile(path.join(opts.out, path.basename(a.r2Key)), Buffer.from(await res.arrayBuffer()))
      }
    }
  }
}
if (opts.out) console.log(`Saved to ${opts.out}`)
