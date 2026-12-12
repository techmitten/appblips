// Creates a new upload keystore, the Appilix way: a strong random password,
// one key (alias "upload"), valid for ~27 years (Play needs past 2033).
//
// This is its own synchronous request, separate from builds, so the caller
// (the Worker) stores the keystore safely *before* any build uses it: there
// is no moment where a keystore exists only on this server. The server keeps
// no copy; the temporary folder is deleted before the response is sent.

import { randomBytes, randomUUID } from 'node:crypto'
import { chmod, chown, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { dockerRun } from './runner.js'

export const KEY_ALIAS = 'upload'

// keytool's -dname is comma-separated X.500 fields: keep a safe subset.
export function distinguishedName(commonName) {
  const cn = String(commonName || '').normalize('NFKD').replace(/[^A-Za-z0-9 .'-]/g, '').trim().slice(0, 64)
  return `CN=${cn || 'Android app'}`
}

export function parseFingerprints(text) {
  const pick = (label) => {
    const m = new RegExp(`${label}:\\s*([0-9A-F:]{40,})`, 'i').exec(text)
    return m ? m[1].toUpperCase() : null
  }
  return { sha1: pick('SHA1'), sha256: pick('SHA256') }
}

export async function generateKeystore({ image, secretsDir, commonName, dockerBin = 'docker', spawnImpl }) {
  const id = randomUUID()
  const dir = path.join(secretsDir, `ks-${id}`)
  const password = randomBytes(24).toString('base64url') // 32 characters
  await mkdir(dir, { recursive: true, mode: 0o700 })
  try {
    await writeFile(path.join(dir, 'storepass'), password, { mode: 0o600 })
    try {
      await chown(dir, 1000, 1000)
      await chown(path.join(dir, 'storepass'), 1000, 1000)
    } catch {
      await chmod(dir, 0o777)
      await chmod(path.join(dir, 'storepass'), 0o644)
    }
    const lines = []
    const args = ['--user', '1000:1000', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--network', 'none', '--read-only', '--tmpfs', '/tmp:rw,size=64m', '--memory', '512m', '--cpus', '1', '-v', `${dir}:/ks`, image]
    const gen = await dockerRun({
      dockerBin,
      spawnImpl,
      name: `abk-${id}`,
      args,
      cmd: ['keytool', '-genkeypair', '-keystore', '/ks/upload.p12', '-storetype', 'PKCS12', '-alias', KEY_ALIAS, '-keyalg', 'RSA', '-keysize', '4096', '-validity', '10000', '-dname', distinguishedName(commonName), '-storepass:file', '/ks/storepass', '-keypass:file', '/ks/storepass'],
      timeoutMs: 120000,
      onLine: (l) => lines.push(l),
    })
    if (gen.code !== 0) throw new Error(`keytool failed: ${lines.slice(-5).join(' | ')}`)
    const list = []
    await dockerRun({
      dockerBin,
      spawnImpl,
      name: `abk-${id}-list`,
      args,
      cmd: ['keytool', '-list', '-v', '-keystore', '/ks/upload.p12', '-storetype', 'PKCS12', '-storepass:file', '/ks/storepass'],
      timeoutMs: 60000,
      onLine: (l) => list.push(l),
    })
    const keystore = await readFile(path.join(dir, 'upload.p12'))
    return {
      keystore: keystore.toString('base64'),
      storeType: 'PKCS12',
      storePassword: password,
      keyAlias: KEY_ALIAS,
      keyPassword: password, // PKCS12 keystores use one password for both
      ...parseFingerprints(list.join('\n')),
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
