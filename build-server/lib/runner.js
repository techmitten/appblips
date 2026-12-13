// Runs one job as three throwaway containers from the builder image:
//
//   web      unzip, (Codebase) npm install + npm run build, CDN bundling.
//            Runs user code. Network: only the allow-list proxy.
//   android  icons, Capacitor template, Gradle (offline, unsigned).
//            Network: none.
//   signing  zipalign/apksigner/jarsigner with the keystore. Network: none.
//
// The keystore only ever enters the signing container. Every container
// runs as uid 1000 with no capabilities, a pid limit and CPU/memory/time
// limits; a watchdog kills a job whose folder grows past the disk limit.
//
// Paths given to `docker run -v` are host paths: in docker-compose the api
// container mounts the data and secrets folders at the same paths as the host.

import { spawn } from 'node:child_process'
import { chmod, chown, lstat, mkdir, readFile, readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { UserError } from './jobs.js'

// A do-nothing default callback, typed so calls with arguments check.
const noop = /** @type {(...args: any[]) => any} */ (() => {})

const BUILDER_UID = 1000
const MAX_LOG_LINES = 400

export function dockerRun({ dockerBin = 'docker', name, args, cmd, timeoutMs, onLine = noop, spawnImpl = spawn }) {
  return new Promise((resolve) => {
    const child = spawnImpl(dockerBin, ['run', '--rm', '--name', name, ...args, ...cmd], { stdio: ['ignore', 'pipe', 'pipe'] })
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      killContainer(dockerBin, name, spawnImpl)
    }, timeoutMs)
    let pending = ''
    const feed = (chunk) => {
      pending += chunk.toString('utf8')
      const lines = pending.split(/\r?\n/)
      pending = lines.pop()
      for (const line of lines) onLine(line)
    }
    child.stdout.on('data', feed)
    child.stderr.on('data', feed)
    child.on('error', (e) => {
      clearTimeout(timer)
      resolve({ code: -1, timedOut, error: e })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (pending) onLine(pending)
      resolve({ code, timedOut })
    })
  })
}

export function killContainer(dockerBin, name, spawnImpl = spawn) {
  return new Promise((resolve) => {
    const k = spawnImpl(dockerBin, ['kill', name], { stdio: 'ignore' })
    k.on('close', resolve)
    k.on('error', resolve)
  })
}

export async function dirSize(dir) {
  let total = 0
  const walk = async (d) => {
    let entries
    try {
      entries = await readdir(d, { withFileTypes: true })
    } catch {
      return
    }
    for (const ent of entries) {
      const full = path.join(d, ent.name)
      if (ent.isDirectory()) await walk(full)
      else {
        try {
          total += (await lstat(full)).size
        } catch { /* vanished */ }
      }
    }
  }
  await walk(dir)
  return total
}

// Folders the builder user must write to. As root (in the api container)
// they are chowned; when testing as an ordinary user, opened up instead.
async function makeWritable(dir) {
  await mkdir(dir, { recursive: true })
  try {
    await chown(dir, BUILDER_UID, BUILDER_UID)
  } catch {
    await chmod(dir, 0o777)
  }
}

// Strips host paths and anything that looks like a secret from a log line.
export function cleanLogLine(line, { workDir, secretDir, secrets = [] } = {}) {
  // eslint-disable-next-line no-control-regex -- terminal colour codes
  let out = line.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '')
  if (workDir) out = out.split(workDir).join('/work')
  if (secretDir) out = out.split(secretDir).join('/secrets')
  for (const s of secrets) if (s && s.length >= 4) out = out.split(s).join('***')
  return out.length > 500 ? `${out.slice(0, 500)}…` : out
}

// The steps print "ERROR: <sentence for the user>" when they know what went
// wrong; otherwise the user gets a generic sentence and the log tail.
export function userErrorFrom(lines, stage, { code, timedOut, diskExceeded }) {
  if (diskExceeded) return 'The build used too much disk space and was stopped.'
  if (timedOut) return `The ${stage} step took too long and was stopped.`
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = /^ERROR: (.+)$/.exec(lines[i])
    if (m) return m[1].slice(0, 400)
  }
  return `The ${stage} step failed (exit code ${code}). See the build log for details.`
}

// Turns the web step's report (written in the sandbox, so untrusted) into a
// short list of warning sentences.
export function warningsFromReport(raw) {
  let report
  try {
    report = JSON.parse(raw)
  } catch {
    return []
  }
  const out = []
  const kept = Array.isArray(report?.kept) ? report.kept.slice(0, 50) : []
  for (const k of kept) {
    if (typeof k?.url !== 'string') continue
    const reason = typeof k.reason === 'string' ? k.reason.slice(0, 160) : 'not bundled'
    out.push(`Needs internet: ${k.url.slice(0, 300)} (${reason})`)
  }
  if (Array.isArray(report?.kept) && report.kept.length > 50) out.push(`…and ${report.kept.length - 50} more URLs that still need internet.`)
  if (Array.isArray(report?.notes)) for (const n of report.notes.slice(0, 10)) if (typeof n === 'string') out.push(n.slice(0, 300))
  return out
}

export function createDockerRunner({
  image,
  dockerBin = 'docker',
  sandboxNetwork,
  proxyUrl,
  cpus = '4',
  memory = '6g',
  diskLimitBytes = 8 * 1024 ** 3,
  webTimeoutMs = 10 * 60 * 1000,
  androidTimeoutMs = 15 * 60 * 1000,
  signTimeoutMs = 2 * 60 * 1000,
  diskCheckMs = 15000,
  spawnImpl = spawn,
  log = noop,
}) {
  const current = new Map() // job id -> container name

  const baseArgs = ['--user', `${BUILDER_UID}:${BUILDER_UID}`, '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--pids-limit', '512', '--ulimit', 'nofile=8192:8192']

  async function runStage({ id, stage, args, cmd, timeoutMs, workDir, secretDir, secrets, lines, onLogTail }) {
    const name = `abj-${id}-${stage.replace(/\s+/g, '-')}`
    current.set(id, name)
    let diskExceeded = false
    const watchdog = setInterval(async () => {
      if (await dirSize(workDir) > diskLimitBytes) {
        diskExceeded = true
        killContainer(dockerBin, name, spawnImpl)
      }
    }, diskCheckMs)
    lines.push(`--- ${stage} ---`)
    const res = await dockerRun({
      dockerBin,
      name,
      args: [...baseArgs, ...args],
      cmd,
      timeoutMs,
      spawnImpl,
      onLine: (line) => {
        lines.push(cleanLogLine(line, { workDir, secretDir, secrets }))
        if (lines.length > MAX_LOG_LINES) lines.splice(0, lines.length - MAX_LOG_LINES)
        onLogTail(lines)
      },
    })
    clearInterval(watchdog)
    current.delete(id)
    if (res.error) throw new Error(`docker could not start: ${res.error.message}`)
    if (res.code !== 0) {
      log(`job ${id} ${stage} exit ${res.code}${res.timedOut ? ' (timeout)' : ''}`)
      throw new UserError(userErrorFrom(lines, stage, { ...res, diskExceeded }))
    }
  }

  async function runJob({ id, meta, workDir, secretDir, setStage, onLogTail = noop }) {
    const d = (n) => path.join(workDir, n)
    for (const n of ['src', 'web', 'report', 'out', 'signed']) await makeWritable(d(n))
    const secrets = []
    for (const f of ['storepass', 'keypass']) secrets.push(await readFile(path.join(secretDir, f), 'utf8').catch(() => ''))
    const lines = []
    const common = { id, workDir, secretDir, secrets, lines, onLogTail }

    // The secrets folder is root-only 0700 on the host; the builder user
    // needs to read it in the key check and signing containers.
    await makeReadableBy(secretDir)

    // Check the keystore and password first (seconds), not after a full
    // Gradle build. Same isolation as the signing stage.
    await setStage('web')
    await runStage({
      ...common,
      stage: 'key check',
      timeoutMs: signTimeoutMs,
      args: [
        '--cpus', '1', '--memory', '512m', '--memory-swap', '512m', '--network', 'none', '--read-only', '--tmpfs', '/tmp:rw,size=64m',
        '-v', `${secretDir}:/secrets:ro`, image,
      ],
      cmd: ['sh', '-c', 'keytool -list -keystore /secrets/keystore -storepass:file /secrets/storepass -alias "$(cat /secrets/alias)" >/dev/null 2>&1 || { echo "ERROR: The keystore can’t be opened with this password, or it has no key with this alias."; exit 1; }'],
    })

    const proxyEnv = proxyUrl
      ? ['-e', `HTTP_PROXY=${proxyUrl}`, '-e', `HTTPS_PROXY=${proxyUrl}`, '-e', `http_proxy=${proxyUrl}`, '-e', `https_proxy=${proxyUrl}`, '-e', `npm_config_proxy=${proxyUrl}`, '-e', `npm_config_https_proxy=${proxyUrl}`, '-e', 'NODE_USE_ENV_PROXY=1']
      : []
    await runStage({
      ...common,
      stage: 'web',
      timeoutMs: webTimeoutMs,
      args: [
        '--cpus', cpus, '--memory', memory, '--memory-swap', memory,
        '--read-only', '--tmpfs', '/tmp:rw,exec,size=1g', '--tmpfs', `/home/builder:rw,exec,size=2g,uid=${BUILDER_UID},gid=${BUILDER_UID},mode=0700`,
        '--network', sandboxNetwork || 'none', ...proxyEnv,
        '-e', `KIND=${meta.kind}`, '-e', `BUNDLE_CDN=${meta.bundleCdn ? '1' : '0'}`,
        '-v', `${d('input')}:/input:ro`, '-v', `${d('src')}:/work/src`, '-v', `${d('web')}:/work/web`, '-v', `${d('report')}:/work/report`,
        image,
      ],
      cmd: ['node', '/opt/appblips/steps/web.js'],
    })

    await setStage('android')
    await runStage({
      ...common,
      stage: 'android',
      timeoutMs: androidTimeoutMs,
      args: [
        '--cpus', cpus, '--memory', memory, '--memory-swap', memory, '--network', 'none',
        '-v', `${d('input')}:/input:ro`, '-v', `${d('web')}:/work/web:ro`, '-v', `${d('out')}:/work/out`,
        image,
      ],
      cmd: ['node', '/opt/appblips/steps/android.js'],
    })

    await setStage('signing')
    await runStage({
      ...common,
      stage: 'signing',
      timeoutMs: signTimeoutMs,
      args: [
        '--cpus', '1', '--memory', '1g', '--memory-swap', '1g', '--network', 'none', '--read-only', '--tmpfs', '/tmp:rw,size=256m',
        '-e', `OUTPUTS=${meta.outputs.join(',')}`,
        '-v', `${d('out')}:/work/out:ro`, '-v', `${d('signed')}:/work/signed`, '-v', `${secretDir}:/secrets:ro`,
        image,
      ],
      cmd: ['/opt/appblips/steps/sign.sh'],
    })

    const artifacts = []
    for (const type of meta.outputs) {
      const file = d(`signed/app.${type}`)
      const ok = await stat(file).then((s) => s.isFile() && s.size > 0, () => false)
      if (!ok) throw new UserError(`The ${type.toUpperCase()} was not produced.`)
      artifacts.push({ type, path: file })
    }
    const report = await readFile(d('report/web-report.json'), 'utf8').catch(() => '')
    const warnings = report.length < 1024 * 1024 ? warningsFromReport(report) : []
    return { artifacts, warnings }
  }

  async function makeReadableBy(dir) {
    try {
      await chown(dir, BUILDER_UID, BUILDER_UID)
      for (const f of await readdir(dir)) await chown(path.join(dir, f), BUILDER_UID, BUILDER_UID)
    } catch {
      await chmod(dir, 0o755)
      for (const f of await readdir(dir)) await chmod(path.join(dir, f), 0o644)
    }
  }

  // Empties a job folder for an api not running as root (its files belong
  // partly to the api user, partly to the builder user). A fixed command as
  // root in a container with no network that sees only that folder; find
  // -delete never follows symlinks.
  async function removeDir(dir) {
    const res = await dockerRun({
      dockerBin, spawnImpl, name: `abj-rm-${path.basename(dir)}-${Date.now()}`, timeoutMs: 120000,
      args: ['--user', '0:0', '--network', 'none', '--pids-limit', '64', '-v', `${dir}:/d`, image],
      cmd: ['sh', '-c', 'find /d -mindepth 1 -delete'],
    })
    if (res.code !== 0) throw new Error(`cleanup container exited ${res.code}`)
  }

  // Job containers left running by a previous api process (it restarted
  // mid-build). Killed before the queue starts again, so a retried job
  // doesn't clash with its old container or share RAM with it.
  async function killOrphans() {
    const out = await new Promise((resolve) => {
      let text = ''
      const p = spawnImpl(dockerBin, ['ps', '-q', '--filter', 'name=^abj-'], { stdio: ['ignore', 'pipe', 'ignore'] })
      p.stdout.on('data', (d) => { text += d })
      p.on('close', () => resolve(text))
      p.on('error', () => resolve(''))
    })
    const ids = out.split(/\s+/).filter(Boolean)
    // rm -f: killed *and* removed before returning, so the name is free.
    for (const cid of ids) {
      await new Promise((resolve) => {
        const p = spawnImpl(dockerBin, ['rm', '-f', cid], { stdio: 'ignore' })
        p.on('close', resolve)
        p.on('error', resolve)
      })
    }
    if (ids.length) log(`stopped ${ids.length} job container(s) left from before the restart`)
    return ids.length
  }

  async function cancel(id) {
    const name = current.get(id)
    if (name) await killContainer(dockerBin, name, spawnImpl)
  }

  return { runJob, cancel, runStage, removeDir, killOrphans }
}
