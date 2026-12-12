#!/usr/bin/env node
// AppBlips Android build server. See README.md.

import http from 'node:http'
import { spawnSync } from 'node:child_process'
import { loadConfig } from './lib/config.js'
import { createApi } from './lib/api.js'
import { createJobManager } from './lib/jobs.js'
import { createDockerRunner } from './lib/runner.js'
import { generateKeystore } from './lib/keystore.js'
import { createLocalStorage, createR2Storage } from './lib/storage.js'

const config = loadConfig()
const log = (m) => console.log(`[${new Date().toISOString()}] ${m}`)

const imageVersion = (() => {
  const r = spawnSync('docker', ['image', 'inspect', '--format', '{{index .Config.Labels "org.appblips.builder.version"}}', config.image], { encoding: 'utf8' })
  return r.status === 0 ? r.stdout.trim() || 'unlabelled' : 'missing'
})()
if (imageVersion === 'missing') log(`warning: builder image ${config.image} not found; run setup.sh or build it first`)

const runner = createDockerRunner({ ...config, log })
const storage = config.storage === 'r2' ? createR2Storage(config.r2) : createLocalStorage({ dir: config.localArtifactsDir })
const jobs = createJobManager({ dataDir: config.dataDir, secretsDir: config.secretsDir, runner, storage, maxQueue: config.maxQueue, log })
await runner.killOrphans()
await jobs.init()
await jobs.prune()
setInterval(() => jobs.prune().catch((e) => log(`prune failed: ${e.message}`)), 60 * 60 * 1000).unref()

const handle = createApi({
  secret: config.secret,
  jobs,
  dataDir: config.dataDir,
  imageVersion,
  generateKeystore: ({ commonName }) => generateKeystore({ image: config.image, secretsDir: config.secretsDir, commonName }),
})

const server = http.createServer(async (req, res) => {
  try {
    // Read the body with a size cap before building the Request.
    const chunks = []
    let size = 0
    for await (const chunk of req) {
      size += chunk.length
      if (size > config.maxBodyBytes) {
        res.writeHead(413, { 'content-type': 'application/json', connection: 'close' })
        res.end(JSON.stringify({ error: `The upload is larger than ${Math.round(config.maxBodyBytes / 1048576)} MB.` }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    }
    const headers = new Headers()
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v)
    const body = ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks)
    const request = new Request(`http://build.local${req.url}`, { method: req.method, headers, body })
    const response = await handle(request)
    res.writeHead(response.status, Object.fromEntries(response.headers))
    res.end(Buffer.from(await response.arrayBuffer()))
  } catch (e) {
    log(`request error: ${e.message}`)
    if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: 'Internal error.' }))
  }
})
server.requestTimeout = 10 * 60 * 1000 // a 60 MB upload over a slow link
server.listen(config.port, config.host, () => log(`build server listening on ${config.host}:${config.port} (storage: ${config.storage}, image: ${imageVersion})`))

const shutdown = () => {
  log('shutting down')
  jobs.stop()
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(0), 5000).unref()
}
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)
