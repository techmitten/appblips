// The job store and the two queues.
//
// - Builds run strictly one at a time (a Gradle build can use 2–4 GB).
// - Uploads run in their own queue, so job N goes up to R2 while job N+1
//   builds: uploading uses the slow home uplink, not RAM or CPU.
// - Every state change is written to jobs/<id>.json, so a restart picks up
//   where it left off: a job cut off mid-build is retried once, and an
//   upload resumes from the parts already sent.
//
// Secrets (the keystore and its passwords) live in secretsDir (a tmpfs) and
// are deleted as soon as signing is over, or when the job fails or is
// cancelled. They are never written into the job record.

import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'

// A do-nothing default callback, typed so calls with arguments check.
const noop = /** @type {(...args: any[]) => any} */ (() => {})

export const BUILDING = ['web', 'android', 'signing']
export const TERMINAL = ['done', 'failed', 'cancelled']
const RECORD_TTL_MS = 7 * 24 * 60 * 60 * 1000
const MAX_BUILD_ATTEMPTS = 2
const LOG_TAIL_LINES = 200

export class QueueFullError extends Error {
  constructor() {
    super('The build queue is full. Try again in a few minutes.')
    this.code = 'QUEUE_FULL'
  }
}

export class UserError extends Error {
  constructor(message) {
    super(message)
    this.userMessage = message
  }
}

async function sha256File(file) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}

export function createJobManager({
  dataDir,
  secretsDir,
  runner,
  storage,
  maxQueue = 20,
  uploadRetries = 5,
  uploadRetryBaseMs = 30000,
  now = () => Date.now(),
  log = noop,
}) {
  const jobsDir = path.join(dataDir, 'jobs')
  const workRoot = path.join(dataDir, 'work')
  const jobs = new Map()
  const buildQueue = []
  const uploadQueue = []
  let building = null
  let uploading = null
  let buildLoop = null
  let uploadLoop = null
  let stopped = false

  const workDir = (id) => path.join(workRoot, id)
  const secretDir = (id) => path.join(secretsDir, id)

  async function save(job) {
    job.updatedAt = new Date(now()).toISOString()
    const file = path.join(jobsDir, `${job.id}.json`)
    const tmp = `${file}.tmp`
    await writeFile(tmp, JSON.stringify(job, null, 2))
    await rename(tmp, file)
  }

  async function setStatus(job, status, extra = {}) {
    Object.assign(job, extra, { status })
    await save(job)
  }

  async function wipeSecrets(id) {
    await rm(secretDir(id), { recursive: true, force: true })
  }

  // Never throws: a folder that can't be removed now is retried by prune().
  // Files written in the containers belong to the builder user, so an api
  // not running as root removes them through a throwaway container.
  async function removeTree(dir) {
    try {
      await rm(dir, { recursive: true, force: true })
    } catch (e) {
      try {
        if (!runner.removeDir) throw e
        await runner.removeDir(dir)
        await rm(dir, { recursive: true, force: true })
      } catch (e2) {
        log(`could not remove ${dir}: ${e2.message}`)
      }
    }
  }

  async function wipeWork(id) {
    await removeTree(workDir(id))
  }

  function publicView(job) {
    if (!job) return null
    const position = job.status === 'queued' ? buildQueue.indexOf(job.id) + 1 : 0
    return {
      jobId: job.id,
      status: job.status,
      position,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
      meta: job.meta,
      upload: job.upload,
      artifacts: job.artifacts.map(({ type, r2Key, localPath, size, sha256, uploaded }) => ({ type, r2Key, localPath, size, sha256, uploaded })),
      warnings: job.warnings,
      error: job.error,
      logTail: job.logTail,
    }
  }

  async function init() {
    await mkdir(jobsDir, { recursive: true })
    await mkdir(workRoot, { recursive: true })
    await mkdir(secretsDir, { recursive: true, mode: 0o700 })
    const loaded = []
    for (const name of await readdir(jobsDir)) {
      if (!name.endsWith('.json')) continue
      try {
        loaded.push(JSON.parse(await readFile(path.join(jobsDir, name), 'utf8')))
      } catch (e) {
        log(`skipping unreadable job record ${name}: ${e.message}`)
      }
    }
    loaded.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    for (const job of loaded) {
      jobs.set(job.id, job)
      if (BUILDING.includes(job.status)) {
        // Cut off by a restart. Retry once if the secrets survived (they do
        // across an api restart, not across a reboot: they're on a tmpfs).
        const haveSecrets = await stat(secretDir(job.id)).then(() => true, () => false)
        if (job.attempts < MAX_BUILD_ATTEMPTS && haveSecrets) {
          await setStatus(job, 'queued')
          buildQueue.push(job.id)
          log(`requeued ${job.id} after a restart`)
        } else {
          await setStatus(job, 'failed', { error: 'The build was interrupted (the build server restarted). Please start it again.' })
          await wipeSecrets(job.id)
          await wipeWork(job.id)
        }
      } else if (job.status === 'queued') {
        buildQueue.push(job.id)
      } else if (job.status === 'uploading') {
        uploadQueue.push(job.id)
      }
    }
    kick()
  }

  function queuedOrBuilding() {
    return buildQueue.length + (building ? 1 : 0)
  }

  // files: { project: Buffer, icon: Buffer, keystore: Buffer }
  async function submit({ meta, files, signing }) {
    if (queuedOrBuilding() >= maxQueue) throw new QueueFullError()
    const id = randomUUID()
    const dir = workDir(id)
    const input = path.join(dir, 'input')
    await mkdir(input, { recursive: true })
    await writeFile(path.join(input, 'project.zip'), files.project)
    await writeFile(path.join(input, 'icon'), files.icon)
    await writeFile(path.join(input, 'meta.json'), JSON.stringify(meta, null, 2))

    const sdir = secretDir(id)
    await mkdir(sdir, { recursive: true, mode: 0o700 })
    await writeFile(path.join(sdir, 'keystore'), files.keystore, { mode: 0o600 })
    await writeFile(path.join(sdir, 'storepass'), signing.storePassword, { mode: 0o600 })
    await writeFile(path.join(sdir, 'keypass'), signing.keyPassword, { mode: 0o600 })
    await writeFile(path.join(sdir, 'alias'), signing.keyAlias, { mode: 0o600 })

    const createdAt = new Date(now()).toISOString()
    const job = {
      id,
      createdAt,
      updatedAt: createdAt,
      status: 'queued',
      attempts: 0,
      meta,
      upload: { sentBytes: 0, totalBytes: 0 },
      artifacts: [],
      warnings: [],
      error: null,
      logTail: [],
    }
    jobs.set(id, job)
    await save(job)
    buildQueue.push(id)
    const view = publicView(job)
    kick()
    return view
  }

  function get(id) {
    return publicView(jobs.get(id))
  }

  async function cancel(id) {
    const job = jobs.get(id)
    if (!job) return null
    if (job.status === 'queued') {
      buildQueue.splice(buildQueue.indexOf(id), 1)
      await setStatus(job, 'cancelled')
      await wipeSecrets(id)
      await wipeWork(id)
    } else if (BUILDING.includes(job.status)) {
      job.cancelRequested = true
      await runner.cancel(id)
    } else {
      const err = new Error(job.status === 'uploading' ? 'This build is already finished and is being uploaded.' : 'This job has already ended.')
      err.code = 'CONFLICT'
      throw err
    }
    return publicView(job)
  }

  function kick() {
    if (stopped) return
    // A bug in a loop must not take the server down: log it and carry on.
    if (!buildLoop && buildQueue.length) {
      buildLoop = runBuilds().catch((e) => log(`build loop error: ${e.stack || e}`)).finally(() => { buildLoop = null; kick() })
    }
    if (!uploadLoop && uploadQueue.length) {
      uploadLoop = runUploads().catch((e) => log(`upload loop error: ${e.stack || e}`)).finally(() => { uploadLoop = null; kick() })
    }
  }

  async function runBuilds() {
    while (buildQueue.length && !stopped) {
      const id = buildQueue.shift()
      const job = jobs.get(id)
      if (!job || job.status !== 'queued') continue
      building = id
      job.attempts += 1
      job.error = null
      try {
        const result = await runner.runJob({
          id,
          meta: job.meta,
          workDir: workDir(id),
          secretDir: secretDir(id),
          setStage: async (stage) => setStatus(job, stage),
          onLogTail: (lines) => { job.logTail = lines.slice(-LOG_TAIL_LINES) },
        })
        await wipeSecrets(id)
        if (job.cancelRequested) throw new UserError('Cancelled.')
        const artifacts = []
        for (const a of result.artifacts) {
          const { size } = await stat(a.path)
          artifacts.push({ type: a.type, file: a.path, size, sha256: await sha256File(a.path), uploaded: false, r2Key: null, localPath: null, uploadState: {} })
        }
        job.artifacts = artifacts
        job.warnings = result.warnings || []
        job.upload = { sentBytes: 0, totalBytes: artifacts.reduce((n, a) => n + a.size, 0) }
        await setStatus(job, 'uploading')
        uploadQueue.push(id)
        kick()
      } catch (e) {
        await wipeSecrets(id)
        await wipeWork(id)
        if (job.cancelRequested) {
          await setStatus(job, 'cancelled', { error: null })
        } else {
          log(`job ${id} failed: ${e.message}`)
          await setStatus(job, 'failed', { error: e.userMessage || 'The build failed because of a problem on the build server. Please try again.' })
        }
      } finally {
        building = null
      }
    }
  }

  async function runUploads() {
    while (uploadQueue.length && !stopped) {
      const id = uploadQueue.shift()
      const job = jobs.get(id)
      if (!job || job.status !== 'uploading') continue
      uploading = id
      let attempt = 0
      for (;;) {
        try {
          let sentBefore = job.artifacts.filter((a) => a.uploaded).reduce((n, a) => n + a.size, 0)
          for (const a of job.artifacts) {
            if (a.uploaded) continue
            const res = await storage.upload({
              job,
              artifact: a,
              onState: async () => save(job),
              onProgress: (sent) => { job.upload.sentBytes = sentBefore + sent },
            })
            Object.assign(a, res, { uploaded: true })
            sentBefore += a.size
            job.upload.sentBytes = sentBefore
            await save(job)
          }
          await wipeWork(id) // never throws
          await setStatus(job, 'done')
          break
        } catch (e) {
          attempt++
          log(`upload of ${id} failed (attempt ${attempt}): ${e.message}`)
          if (attempt >= uploadRetries || stopped) {
            await setStatus(job, 'failed', { error: 'The build finished but couldn’t be uploaded. Please try again.' })
            await wipeWork(id)
            break
          }
          await new Promise((r) => setTimeout(r, uploadRetryBaseMs * 2 ** (attempt - 1)))
        }
      }
      uploading = null
    }
  }

  // Drops records older than 7 days (the files in R2 expire then too) and
  // work folders no job owns.
  async function prune() {
    const cutoff = now() - RECORD_TTL_MS
    for (const job of [...jobs.values()]) {
      if (TERMINAL.includes(job.status) && Date.parse(job.updatedAt) < cutoff) {
        jobs.delete(job.id)
        await rm(path.join(jobsDir, `${job.id}.json`), { force: true })
      }
    }
    for (const name of await readdir(workRoot).catch(() => [])) {
      const job = jobs.get(name)
      if (!job || TERMINAL.includes(job.status)) await removeTree(path.join(workRoot, name))
    }
    for (const name of await readdir(secretsDir).catch(() => [])) {
      const job = jobs.get(name)
      if (!job || !['queued', ...BUILDING].includes(job.status)) await rm(path.join(secretsDir, name), { recursive: true, force: true })
    }
  }

  function stats() {
    return { queued: buildQueue.length, building, uploading, uploadsWaiting: uploadQueue.length }
  }

  async function idle() {
    while (buildLoop || uploadLoop) await Promise.all([buildLoop, uploadLoop])
  }

  function stop() {
    stopped = true
  }

  return { init, submit, get, cancel, prune, stats, idle, stop }
}
