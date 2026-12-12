#!/usr/bin/env node
// Stage "web" (sandboxed: runs the user's npm scripts). Unpacks the project,
// builds it if it's a Codebase project, bundles CDN libraries, and leaves the
// static site in /work/web. Network: only the allow-list proxy.
//
// Lines starting "ERROR: " are shown to the user as the reason a build failed.

import { spawnSync } from 'node:child_process'
import { cp, lstat, readdir, rm, stat, writeFile, readFile } from 'node:fs/promises'
import path from 'node:path'
import { bundleCdn } from './bundle-cdn.js'

const SRC = '/work/src'
const WEB = '/work/web'
const REPORT = '/work/report/web-report.json'
const MAX_WEB_BYTES = 200 * 1024 * 1024

function fail(message) {
  console.log(`ERROR: ${message}`)
  process.exit(1)
}

function run(cmd, args, cwd) {
  console.log(`$ ${cmd} ${args.join(' ')}`)
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', env: { ...process.env, HOME: '/home/builder', CI: '1' } })
  return r.status
}

async function exists(p) {
  return stat(p).then(() => true, () => false)
}

// Zips can carry symlinks pointing anywhere: drop them all.
async function removeSymlinks(dir) {
  for (const ent of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name)
    if (ent.isSymbolicLink()) await rm(full, { force: true })
    else if (ent.isDirectory()) await removeSymlinks(full)
  }
}

async function size(dir) {
  let total = 0
  for (const ent of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name)
    if (ent.isDirectory()) total += await size(full)
    else total += (await lstat(full)).size
  }
  return total
}

// A zip of a folder has everything one level down: use that folder.
async function projectRoot(dir) {
  const entries = (await readdir(dir, { withFileTypes: true })).filter((e) => !e.name.startsWith('.') && e.name !== '__MACOSX')
  if (entries.length === 1 && entries[0].isDirectory()) return projectRoot(path.join(dir, entries[0].name))
  return dir
}

const kind = process.env.KIND || 'html'

// unzip exits 1 for warnings (e.g. it skipped a "../" path): that's fine.
const unzipStatus = run('unzip', ['-qq', '-o', '/input/project.zip', '-d', SRC], '/')
if (unzipStatus !== 0 && unzipStatus !== 1) fail('The project zip could not be opened.')
await removeSymlinks(SRC)
const root = await projectRoot(SRC)

let webRoot
if (kind === 'codebase') {
  if (!(await exists(path.join(root, 'package.json')))) fail('This Codebase project has no package.json.')
  let pkg
  try {
    pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'))
  } catch {
    fail('The project’s package.json is not valid JSON.')
  }
  if (!pkg.scripts?.build) fail('The project’s package.json has no "build" script.')
  const hasLock = await exists(path.join(root, 'package-lock.json'))
  const installArgs = hasLock ? ['ci', '--no-audit', '--no-fund', '--loglevel=error'] : ['install', '--no-audit', '--no-fund', '--loglevel=error']
  if (run('npm', installArgs, root) !== 0) fail(`npm ${installArgs[0]} failed. Check the project’s package.json${hasLock ? ' and package-lock.json' : ''}.`)
  if (run('npm', ['run', 'build'], root) !== 0) fail('npm run build failed. See the build log for the error.')
  for (const out of ['dist', 'build', 'out']) {
    if (await exists(path.join(root, out, 'index.html'))) {
      webRoot = path.join(root, out)
      break
    }
  }
  if (!webRoot) fail('The build finished but no dist/index.html (or build/, out/) was found.')
  await removeSymlinks(webRoot)
} else {
  if (!(await exists(path.join(root, 'index.html')))) fail('The project has no index.html at its top level.')
  webRoot = root
}

if ((await size(webRoot)) > MAX_WEB_BYTES) fail('The app is larger than 200 MB.')
await cp(webRoot, WEB, { recursive: true, filter: (src) => !path.basename(src).startsWith('.') && !src.includes(`${path.sep}node_modules`) })

const report = { vendored: [], kept: [], totalBytes: 0, notes: [] }
if (process.env.BUNDLE_CDN === '1') {
  try {
    Object.assign(report, await bundleCdn({ root: WEB, log: (m) => console.log(m) }))
    console.log(`Bundled ${report.vendored.length} CDN files (${(report.totalBytes / 1048576).toFixed(1)} MB); ${report.kept.length} URLs stay online.`)
  } catch (e) {
    report.notes.push('Bundling CDN libraries failed, so the app loads them online.')
    console.log(`CDN bundling failed: ${e.message}`)
  }
}
await writeFile(REPORT, JSON.stringify(report))
console.log('web step done')
