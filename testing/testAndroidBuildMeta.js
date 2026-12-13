// build-server/lib/meta.js: job metadata and signing details are checked
// before anything is queued (they end up in Gradle properties and XML).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileSlug, validateJobMeta, validateSigning } from '../build-server/lib/meta.js';

const good = { appName: 'Pinball Hero', packageId: 'com.me.pinball' };

test('defaults: html, APK only, version 1 / 1.0, CDN bundling on', () => {
  const { meta, errors } = validateJobMeta(good);
  assert.deepEqual(errors, {});
  assert.deepEqual(meta, { kind: 'html', appName: 'Pinball Hero', packageId: 'com.me.pinball', versionCode: 1, versionName: '1.0', outputs: ['apk'], bundleCdn: true, iconBackground: null });
});

test('codebase jobs are refused, so the server never runs npm scripts', () => {
  const { errors } = validateJobMeta({ ...good, kind: 'codebase' });
  assert.match(errors.kind, /can’t be built/);
  assert.deepEqual(validateJobMeta({ ...good, kind: 'html' }).errors, {});
});

test('outputs are de-duplicated and kept in apk, aab order', () => {
  assert.deepEqual(validateJobMeta({ ...good, outputs: ['aab', 'apk', 'aab'] }).meta.outputs, ['apk', 'aab']);
  assert.deepEqual(validateJobMeta({ ...good, outputs: ['aab'] }).meta.outputs, ['aab']);
});

test('each bad field gets its own message', () => {
  const { errors } = validateJobMeta({
    kind: 'agent', appName: 'x'.repeat(51), packageId: 'nope', versionCode: 0, versionName: '1.0; rm -rf', outputs: ['ipa'], bundleCdn: 'yes', iconBackground: 'red',
  });
  assert.deepEqual(Object.keys(errors).sort(), ['appName', 'bundleCdn', 'iconBackground', 'kind', 'outputs', 'packageId', 'versionCode', 'versionName']);
  assert.match(validateJobMeta({ ...good, appName: 'a\nb' }).errors.appName, /control characters/);
  assert.match(validateJobMeta({ ...good, appName: '  ' }).errors.appName, /Enter/);
  assert.match(validateJobMeta({ ...good, versionCode: 1.5 }).errors.versionCode, /whole number/);
  assert.match(validateJobMeta('nope').errors.meta, /JSON object/);
  assert.match(validateJobMeta(null).errors.meta, /JSON object/);
});

test('signing details: alias pattern, password length, single line; keyPassword defaults to storePassword', () => {
  const ok = validateSigning({ keyAlias: 'upload', storePassword: 'secret123' });
  assert.deepEqual(ok.errors, {});
  assert.equal(ok.signing.keyPassword, 'secret123');
  const bad = validateSigning({ keyAlias: 'up load', storePassword: '123', keyPassword: 'a\nbcdefg' });
  assert.deepEqual(Object.keys(bad.errors).sort(), ['keyAlias', 'keyPassword', 'storePassword']);
  assert.match(validateSigning(undefined).errors.signing, /JSON object/);
});

test('file slugs', () => {
  assert.equal(fileSlug('My Café App!'), 'my-cafe-app');
  assert.equal(fileSlug('日本'), 'app');
});
