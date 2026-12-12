// build-server/lib/packageId.js: suggesting and checking Android package IDs
// (locked forever once an app is on Play, so the rules matter).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { packageIdError, packageSegment, suggestPackageId } from '../build-server/lib/packageId.js';

test('segments are lowercase ASCII letters and digits, starting with a letter', () => {
  assert.equal(packageSegment('Café Läbs!'), 'cafelabs');
  assert.equal(packageSegment('3D Maze'), 'app3dmaze');
  assert.equal(packageSegment('日本語'), 'app');
  assert.equal(packageSegment(''), 'app');
  assert.equal(packageSegment('class'), 'classapp');
  assert.equal(packageSegment('x'.repeat(80)).length, 30);
});

test('suggestions follow com.<owner>.<app>, or com.<app>.app with no owner', () => {
  assert.equal(suggestPackageId({ appName: 'Pinball Hero', ownerName: 'Ray Mond' }), 'com.raymond.pinballhero');
  assert.equal(suggestPackageId({ appName: 'Pinball Hero' }), 'com.pinballhero.app');
  assert.equal(suggestPackageId({ appName: 'New', ownerName: '!!!' }), 'com.newapp.app');
  for (const name of ['Café', '123', 'public', '', 'A b C']) {
    assert.equal(packageIdError(suggestPackageId({ appName: name })), null, name);
    assert.equal(packageIdError(suggestPackageId({ appName: name, ownerName: name })), null, name);
  }
});

test('valid IDs pass', () => {
  for (const id of ['com.me.app', 'io.github.user_1.Game', 'a.b']) assert.equal(packageIdError(id), null, id);
});

test('invalid IDs get a sentence', () => {
  const bad = {
    '': /Enter a package ID/,
    myapp: /at least two parts/,
    'com..app': /empty parts/,
    '.com.app': /empty parts/,
    'com.1app': /start with a letter/,
    'com.my-app': /letters, digits and _/,
    'com.new.app': /reserved Java word/,
    'com.example.app': /com\.example/,
    'com.google.android.x': /Android or Google/,
    'android.foo': /Android or Google/,
  };
  for (const [id, re] of Object.entries(bad)) assert.match(packageIdError(id) || '', re, id);
  assert.match(packageIdError(`com.${'a'.repeat(150)}`), /at most 150/);
  assert.match(packageIdError(null), /Enter a package ID/);
});
