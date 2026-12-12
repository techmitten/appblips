#!/usr/bin/env node
// Runs once at image build (as the builder user, with network): creates the
// Capacitor Android project every job starts from, patches it, then builds it
// so the Gradle cache holds every dependency. Job builds then run --offline
// with no network at all.

import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, rmSync, readdirSync, mkdirSync } from 'node:fs'
import path from 'node:path'

const ROOT = '/opt/appblips/template'
const CAP_VERSION = process.env.CAPACITOR_VERSION || '8.6.3'
const run = (cmd, args, cwd = ROOT) => execFileSync(cmd, args, { cwd, stdio: 'inherit' })

function patch(file, pairs) {
  let s = readFileSync(file, 'utf8')
  for (const [re, to] of pairs) {
    if (!re.test(s)) throw new Error(`${file}: pattern not found: ${re}`)
    s = s.replace(re, to)
  }
  writeFileSync(file, s)
}

mkdirSync(path.join(ROOT, 'www'), { recursive: true })
writeFileSync(path.join(ROOT, 'www/index.html'), '<!doctype html><title>placeholder</title>')
writeFileSync(path.join(ROOT, 'package.json'), JSON.stringify({
  name: 'appblips-android-wrapper',
  private: true,
  dependencies: { '@capacitor/core': CAP_VERSION, '@capacitor/android': CAP_VERSION },
  devDependencies: { '@capacitor/cli': CAP_VERSION },
}, null, 2))
writeFileSync(path.join(ROOT, 'capacitor.config.json'), JSON.stringify({ appId: 'app.appblips.wrapper', appName: 'Wrapper', webDir: 'www' }, null, 2))
run('npm', ['install', '--no-audit', '--no-fund', '--loglevel=error'])
run('npx', ['cap', 'add', 'android'])

const app = path.join(ROOT, 'android/app')
// applicationId and versions come from -P properties per job; the namespace
// (where MainActivity lives) never changes. Gradle never signs: the signing
// container does that, so Gradle never sees a key.
patch(path.join(app, 'build.gradle'), [
  [/applicationId "[^"]+"/, `applicationId(project.findProperty('abAppId') ?: 'app.appblips.wrapper')`],
  [/versionCode 1\b/, `versionCode((project.findProperty('abVersionCode') ?: '1') as int)`],
  [/versionName "1\.0"/, `versionName(project.findProperty('abVersionName') ?: '1.0')`],
  [/(\n\s*buildTypes \{)/, `\n    lint {\n        checkReleaseBuilds false\n        abortOnError false\n    }$1`],
])
patch(path.join(app, 'src/main/AndroidManifest.xml'), [
  [/android:allowBackup="true"/, 'android:allowBackup="false"\n        android:usesCleartextTraffic="false"'],
])
patch(path.join(ROOT, 'android/gradle.properties'), [
  [/org\.gradle\.jvmargs=.*/, 'org.gradle.jvmargs=-Xmx2048m -XX:MaxMetaspaceSize=512m -Dfile.encoding=UTF-8'],
])

// One generated splash image per job replaces the Capacitor logo variants.
const res = path.join(app, 'src/main/res')
for (const dir of readdirSync(res)) {
  if (/^drawable-(port|land)-/.test(dir)) rmSync(path.join(res, dir), { recursive: true })
}
for (const dir of ['src/test', 'src/androidTest']) rmSync(path.join(app, dir), { recursive: true, force: true })

// Warm the caches with exactly the tasks jobs run.
run('./gradlew', ['--no-daemon', 'assembleRelease', 'bundleRelease'], path.join(ROOT, 'android'))
rmSync(path.join(app, 'build'), { recursive: true, force: true })
rmSync(path.join(ROOT, 'android/build'), { recursive: true, force: true })
rmSync(path.join(ROOT, 'android/.gradle'), { recursive: true, force: true })
console.log('template ready')
