// Run: node --test testing/testPuter.js
// Puter: the script added to exports and the stand-in added to the preview
// (lib/puterHelper.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { injectPuterScript, injectPuterShim, usesPuter, PUTER_SCRIPT_URL } from '../src/lib/puterHelper.js';

const PAGE = '<!DOCTYPE html><html><head><title>x</title></head><body><script>puter.kv.set("a", 1)</script></body></html>';
const PLAIN = '<html><head><title>x</title></head><body><p>No Puter here: puter is just a word.</p></body></html>';
const REAL_TAG = `<script src="${PUTER_SCRIPT_URL}"></script>`;

test('only pages that call Puter are touched', () => {
  assert.ok(usesPuter(PAGE));
  assert.ok(usesPuter('<script>await puter.ai.chat("hi")</script>'));
  assert.ok(!usesPuter(PLAIN));
  assert.equal(injectPuterScript(PLAIN), PLAIN);
  assert.equal(injectPuterShim(PLAIN, { token: 't' }), PLAIN);
});

test('exports get the real Puter.js once, first in <head>', () => {
  const out = injectPuterScript(PAGE);
  assert.ok(out.startsWith(`<!DOCTYPE html><html><head>${REAL_TAG}<title>`));
  assert.equal(injectPuterScript(out), out, 'not added twice');
  const own = PAGE.replace('<title>', `${REAL_TAG}<title>`);
  assert.equal(injectPuterScript(own), own, 'a page with its own tag is left alone');
});

test('the preview gets the stand-in, and any real Puter.js tag is removed', () => {
  const out = injectPuterShim(PAGE.replace('<title>', `${REAL_TAG}<title>`), { token: 'tok' });
  assert.ok(out.includes('<script data-aicodezero-puter>'));
  assert.ok(!out.includes('js.puter.com'));
  const source = out.match(/<script data-aicodezero-puter>([\s\S]*?)<\/script>/)[1];
  assert.ok(!source.includes('</'), 'the stand-in never closes its own tag early');
});

test('offline (the preview for now): calls show a notice in the page, fail, and post nothing', async () => {
  const html = injectPuterShim(PAGE, { token: 't', offline: true, signedIn: true });
  const source = html.match(/<script data-aicodezero-puter>([\s\S]*?)<\/script>/)[1];
  const added = [];
  const node = () => ({ style: {}, children: [], setAttribute() {}, appendChild(c) { this.children.push(c); }, remove() { added.splice(added.indexOf(this), 1); }, focus() {} });
  const document = { body: { appendChild: (el) => added.push(el) }, createElement: node };
  const context = { Promise, Symbol, Object, Array, String, Error, Blob, ArrayBuffer, Proxy, document, addEventListener() {}, parent: { postMessage: () => assert.fail('no message') } };
  context.window = context;
  vm.runInNewContext(source, context);
  const { puter } = context;
  await assert.rejects(puter.ai.chat('hi'), (err) => err.code === 'preview' && /published site/.test(err.message));
  assert.equal(added.length, 1, 'the notice is shown');
  await assert.rejects(puter.kv.get('a'));
  assert.equal(added.length, 1, 'only one notice at a time');
  const ok = added[0].children[0].children[2];
  assert.equal(ok.textContent, 'OK');
  ok.onclick();
  assert.equal(added.length, 0, 'OK closes it');
  await assert.rejects(puter.auth.signIn());
  assert.equal(added.length, 1);
  assert.equal(puter.auth.isSignedIn(), false);
  // The page can't replace the stand-in with the real Puter.js.
  context.puter = { fake: true };
  assert.equal(context.puter, puter);
});
