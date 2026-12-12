#!/usr/bin/env node
// Stage "android" (no network). Copies the warmed Capacitor template, puts
// the app's static files in it, makes the icons and splash from the upload,
// and runs Gradle offline. Output: unsigned app-unsigned.apk / .aab in
// /work/out. Signing happens in the next container.

import { spawnSync } from 'node:child_process'
import { cp, mkdir, readFile, rm, stat, writeFile, copyFile } from 'node:fs/promises'
import path from 'node:path'

const TEMPLATE = '/opt/appblips/template'
const WORK = '/home/builder/cap'
const ANDROID = path.join(WORK, 'android')
const RES = path.join(ANDROID, 'app/src/main/res')

// Launcher icon px per density; the adaptive foreground is 108dp.
export const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 }
export const LEGACY_DP = 48
export const ADAPTIVE_DP = 108
export const SAFE_ZONE = 72 / 108 // what the launcher mask shows

function fail(message) {
  console.log(`ERROR: ${message}`)
  process.exit(1)
}

function run(cmd, args, cwd, { quiet = false } = {}) {
  if (!quiet) console.log(`$ ${cmd} ${args.join(' ')}`)
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', stdio: quiet ? 'pipe' : 'inherit', env: { ...process.env, HOME: '/home/builder' } })
  return r
}

const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '\\"').replace(/'/g, "\\'").replace(/@/g, '\\@').replace(/\?/g, '\\?')

const meta = JSON.parse(await readFile('/input/meta.json', 'utf8'))
if (!(await stat('/work/web/index.html').catch(() => null))) fail('The app has no index.html.')

// --- project ---
await rm(WORK, { recursive: true, force: true })
await cp(TEMPLATE, WORK, { recursive: true, verbatimSymlinks: true })
await rm(path.join(WORK, 'www'), { recursive: true, force: true })
await cp('/work/web', path.join(WORK, 'www'), { recursive: true, dereference: false, filter: (src) => !src.endsWith('/.') })
await writeFile(path.join(WORK, 'capacitor.config.json'), JSON.stringify({
  appId: meta.packageId,
  appName: meta.appName,
  webDir: 'www',
  android: { allowMixedContent: false, webContentsDebuggingEnabled: false, loggingBehavior: 'none' },
}, null, 2))
if (run('npx', ['cap', 'copy', 'android'], WORK).status !== 0) fail('Copying the app into the Android project failed.')

await writeFile(path.join(RES, 'values/strings.xml'), `<?xml version='1.0' encoding='utf-8'?>
<resources>
    <string name="app_name">${xml(meta.appName)}</string>
    <string name="title_activity_main">${xml(meta.appName)}</string>
    <string name="package_name">${meta.packageId}</string>
    <string name="custom_url_scheme">${meta.packageId}</string>
</resources>
`)

// --- icons ---
const ICON = '/home/builder/icon.png'
// Normalise the upload first: one PNG frame, sRGB, max 2048 px.
if (run('convert', ['/input/icon[0]', '-auto-orient', '-colorspace', 'sRGB', '-resize', '2048x2048>', ICON], '/', { quiet: true }).status !== 0) {
  fail('The icon image could not be read. Upload a PNG or JPEG.')
}
const dims = run('identify', ['-format', '%w %h', ICON], '/', { quiet: true }).stdout.trim().split(' ').map(Number)
if (!(dims[0] >= 512 && dims[1] >= 512)) fail(`The icon must be at least 512 × 512 pixels (this one is ${dims[0]} × ${dims[1]}).`)

let bg = meta.iconBackground
if (!bg) {
  // The top-left pixel, unless it's transparent.
  const px = run('convert', [ICON, '-format', '%[hex:p{0,0}] %[fx:p{0,0}.a]', 'info:'], '/', { quiet: true }).stdout.trim().split(' ')
  bg = px.length === 2 && Number(px[1]) > 0.5 ? `#${px[0].slice(0, 6)}` : '#FFFFFF'
}
if (!/^#[0-9A-Fa-f]{6}$/.test(bg)) bg = '#FFFFFF'

const im = (args) => {
  const r = run('convert', args, '/', { quiet: true })
  if (r.status !== 0) {
    console.log(r.stderr)
    fail('Making the Android icons failed.')
  }
}
// Make the source square first (transparent padding).
const SQ = '/home/builder/icon-square.png'
im([ICON, '-set', 'option:distort:viewport', '%[fx:max(w,h)]x%[fx:max(w,h)]', '-virtual-pixel', 'transparent', '-distort', 'SRT', '0', '+repage', SQ])
for (const [density, scale] of Object.entries(DENSITIES)) {
  const dir = path.join(RES, `mipmap-${density}`)
  await mkdir(dir, { recursive: true })
  const legacy = Math.round(LEGACY_DP * scale)
  const adaptive = Math.round(ADAPTIVE_DP * scale)
  const inner = Math.round(adaptive * SAFE_ZONE)
  // Legacy square icon, flattened on the background colour.
  im([SQ, '-resize', `${legacy}x${legacy}`, '-background', bg, '-flatten', path.join(dir, 'ic_launcher.png')])
  // Legacy round icon.
  im([SQ, '-resize', `${legacy}x${legacy}`, '-background', bg, '-flatten',
    '(', '-size', `${legacy}x${legacy}`, 'xc:none', '-fill', 'white', '-draw', `circle ${legacy / 2 - 0.5},${legacy / 2 - 0.5} ${legacy / 2 - 0.5},0`, ')',
    '-compose', 'DstIn', '-composite', path.join(dir, 'ic_launcher_round.png')])
  // Adaptive foreground: the icon fills the area the launcher mask shows.
  im([SQ, '-resize', `${inner}x${inner}`, '-background', 'none', '-gravity', 'center', '-extent', `${adaptive}x${adaptive}`, path.join(dir, 'ic_launcher_foreground.png')])
}
const adaptiveXml = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background"/>
    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>
</adaptive-icon>
`
await writeFile(path.join(RES, 'mipmap-anydpi-v26/ic_launcher.xml'), adaptiveXml)
await writeFile(path.join(RES, 'mipmap-anydpi-v26/ic_launcher_round.xml'), adaptiveXml)
await writeFile(path.join(RES, 'values/ic_launcher_background.xml'), `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">${bg}</color>
</resources>
`)
// Splash (Android 11 and older; 12+ draws the launcher icon itself).
im(['-size', '720x1280', `xc:${bg}`, '(', SQ, '-resize', '288x288', ')', '-gravity', 'center', '-composite', path.join(RES, 'drawable/splash.png')])

// --- gradle ---
const tasks = []
if (meta.outputs.includes('apk')) tasks.push('assembleRelease')
if (meta.outputs.includes('aab')) tasks.push('bundleRelease')
const gradle = run('./gradlew', ['--offline', '--no-daemon', '--console=plain', '--warning-mode=none',
  `-PabAppId=${meta.packageId}`, `-PabVersionCode=${meta.versionCode}`, `-PabVersionName=${meta.versionName}`, ...tasks], ANDROID)
if (gradle.status !== 0) fail('The Android build (Gradle) failed. See the build log for details.')

await mkdir('/work/out', { recursive: true })
if (meta.outputs.includes('apk')) await copyFile(path.join(ANDROID, 'app/build/outputs/apk/release/app-release-unsigned.apk'), '/work/out/app-unsigned.apk')
if (meta.outputs.includes('aab')) await copyFile(path.join(ANDROID, 'app/build/outputs/bundle/release/app-release.aab'), '/work/out/app-unsigned.aab')
console.log('android step done')
