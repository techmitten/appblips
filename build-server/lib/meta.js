// Checks a build job's metadata before it is queued. Everything here ends up
// in Gradle properties, strings.xml or file names, so it is validated strictly
// and the caller gets one message per bad field.

import { packageIdError } from './packageId.js'

export const OUTPUT_TYPES = ['apk', 'aab']
// Only plain HTML/CSS/JS projects. Codebase (React + Vite) projects would mean
// running the user's npm install and build scripts on the build server, so they
// are refused here (and the web step no longer runs npm at all).
export const KINDS = ['html']
export const APP_NAME_MAX = 50
export const VERSION_CODE_MAX = 2100000000 // Play's ceiling

// eslint-disable-next-line no-control-regex -- matching control characters is the point
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v)
}

// Returns { meta, errors }. meta is the cleaned copy (defaults filled in)
// and is only meaningful when errors is empty.
export function validateJobMeta(input) {
  const errors = {}
  if (!isPlainObject(input)) return { meta: null, errors: { meta: 'Send the job details as a JSON object.' } }

  const kind = input.kind ?? 'html'
  if (kind === 'codebase') errors.kind = 'Multi-file (React + Vite) projects can’t be built for Android yet.'
  else if (!KINDS.includes(kind)) errors.kind = `kind must be one of: ${KINDS.join(', ')}.`

  const appName = typeof input.appName === 'string' ? input.appName.trim() : ''
  if (!appName) errors.appName = 'Enter the app’s name.'
  else if (appName.length > APP_NAME_MAX) errors.appName = `The app’s name can be at most ${APP_NAME_MAX} characters.`
  else if (CONTROL.test(appName)) errors.appName = 'The app’s name can’t contain control characters.'

  const packageId = typeof input.packageId === 'string' ? input.packageId.trim() : ''
  const pkgError = packageIdError(packageId)
  if (pkgError) errors.packageId = pkgError

  const versionCode = input.versionCode ?? 1
  if (!Number.isInteger(versionCode) || versionCode < 1 || versionCode > VERSION_CODE_MAX) {
    errors.versionCode = `versionCode must be a whole number from 1 to ${VERSION_CODE_MAX}.`
  }

  const versionName = typeof input.versionName === 'string' ? input.versionName.trim() : (input.versionName == null ? '1.0' : '')
  if (!/^[0-9A-Za-z][0-9A-Za-z._+-]{0,49}$/.test(versionName)) {
    errors.versionName = 'versionName must be 1–50 letters, digits, dots, dashes, + or _ (like 1.0.2).'
  }

  let outputs = input.outputs ?? ['apk']
  if (!Array.isArray(outputs) || !outputs.length || outputs.some((o) => !OUTPUT_TYPES.includes(o))) {
    errors.outputs = 'outputs must list "apk", "aab" or both.'
  } else {
    outputs = OUTPUT_TYPES.filter((t) => outputs.includes(t))
  }

  const bundleCdn = input.bundleCdn ?? true
  if (typeof bundleCdn !== 'boolean') errors.bundleCdn = 'bundleCdn must be true or false.'

  const iconBackground = input.iconBackground ?? null
  if (iconBackground !== null && !/^#[0-9A-Fa-f]{6}$/.test(String(iconBackground))) {
    errors.iconBackground = 'iconBackground must be a colour like #1A2B3C.'
  }

  const meta = { kind, appName, packageId, versionCode, versionName, outputs, bundleCdn, iconBackground }
  return { meta, errors }
}

// The signing details sent next to the keystore file. Passwords go only into
// files on a tmpfs for the signing container, so length is the only limit.
export function validateSigning(input) {
  const errors = {}
  if (!isPlainObject(input)) return { signing: null, errors: { signing: 'Send the signing details as a JSON object.' } }
  const keyAlias = typeof input.keyAlias === 'string' ? input.keyAlias : ''
  if (!/^[A-Za-z0-9_.-]{1,64}$/.test(keyAlias)) errors.keyAlias = 'keyAlias must be 1–64 letters, digits, dots, dashes or _.'
  const storePassword = typeof input.storePassword === 'string' ? input.storePassword : ''
  if (storePassword.length < 6 || storePassword.length > 200 || /[\r\n]/.test(storePassword)) errors.storePassword = 'storePassword must be 6–200 characters on one line.'
  const keyPassword = input.keyPassword == null ? storePassword : (typeof input.keyPassword === 'string' ? input.keyPassword : '')
  if (keyPassword.length < 6 || keyPassword.length > 200 || /[\r\n]/.test(keyPassword)) errors.keyPassword = 'keyPassword must be 6–200 characters on one line.'
  return { signing: { keyAlias, storePassword, keyPassword }, errors }
}

// "My Café App" -> "my-cafe-app": used in artifact file names.
export function fileSlug(name) {
  const s = String(name || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
  return s || 'app'
}
