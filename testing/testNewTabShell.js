// "Open in new tab" shell (src/lib/newTabShell.js): the generated app runs in
// a sandboxed iframe and only reaches the trusted shell over postMessage.
// Runs the shell's inline script in a vm with a fake document/iframe.
// Run: node --test testing/testNewTabShell.js
import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { buildNewTabShell, NEW_TAB_SANDBOX } from '../src/lib/newTabShell.js';
import { BRIDGE_CHANNEL, BRIDGE_PROTOCOL_VERSION } from '../src/previewBridge.js';

const CLOSE = '</' + 'script>';
const FILES = {
  'index.html': '<html><head><title>Home</title></head><body><a href="about.html#team">About</a><script>var s = "' + CLOSE + '";' + CLOSE + '</body></html>',
  'about.html': '<html><head><title>About us</title></head><body><h1 id="team">Team</h1></body></html>',
};

const extract = (html, open) => html.split(open)[1].split(CLOSE)[0];

// Boots the shell script against fakes. Returns hooks to drive it.
function boot(options) {
  const html = buildNewTabShell({ files: FILES, title: 'My app', ...options });
  const data = JSON.parse(extract(html, '<script type="application/json" id="aicodezero-shell-data">'));
  const posted = [];
  const loads = [];
  const contentWindow = { postMessage: (msg, target) => posted.push({ msg, target }) };
  const frame = {
    contentWindow,
    set srcdoc(value) { loads.push(value); },
  };
  const listeners = [];
  const opened = [];
  const win = {
    opener: { secret: true },
    addEventListener: (type, fn) => { if (type === 'message') listeners.push(fn); },
    open: (...args) => { opened.push(args); },
  };
  const doc = {
    title: '',
    getElementById: (id) => (id === 'aicodezero-shell-data' ? { textContent: extract(html, '<script type="application/json" id="aicodezero-shell-data">') } : id === 'aicodezero-app' ? frame : null),
  };
  const context = vm.createContext({
    window: win,
    document: doc,
    JSON, Object, Array, String, Promise, TextDecoder, Uint8Array, URL,
  });
  vm.runInContext(extract(html, '<script>'), context);
  const tokenOf = (page) => data.pages[page].token;
  const message = (type, payload, { token = tokenOf('index.html'), source = contentWindow, channel = BRIDGE_CHANNEL } = {}) => {
    listeners.forEach((fn) => fn({ source, data: { __orion: channel, v: BRIDGE_PROTOCOL_VERSION, token, type, payload } }));
  };
  return { html, data, posted, loads, opened, win, doc, message, tokenOf };
}

const storageSeedOf = (srcdoc) => JSON.parse(/var INITIAL_STORAGE = (\{.*?\});/.exec(srcdoc)[1]);

test('the app is sandboxed without same-origin or top navigation', () => {
  const { html } = boot({});
  assert.match(html, new RegExp(`<iframe id="aicodezero-app"[^>]* sandbox="${NEW_TAB_SANDBOX}"`));
  assert.ok(!NEW_TAB_SANDBOX.includes('allow-same-origin'));
  assert.ok(!NEW_TAB_SANDBOX.includes('allow-top-navigation'));
  // Page HTML (even a stray closing script tag) cannot end the shell's scripts early.
  assert.equal(html.split(CLOSE).length - 1, 2);
});

test('loads the landing page with the bridge and the storage seed, and drops the opener', () => {
  const { loads, win, doc } = boot({ initialStorage: { score: '7', evil: CLOSE } });
  assert.equal(loads.length, 1);
  assert.ok(loads[0].includes('<a href="about.html#team">'));
  assert.ok(loads[0].includes(BRIDGE_CHANNEL));
  assert.deepEqual(storageSeedOf(loads[0]), { score: '7', evil: CLOSE });
  assert.ok(!/var INITIAL_STORAGE = [^;]*<\//.test(loads[0]), 'storage seed is escaped');
  assert.equal(win.opener, null);
  assert.equal(doc.title, 'Home');
});

test('storage changes carry over to the next page; links resolve to pages and hashes', () => {
  const { loads, posted, message, tokenOf, doc } = boot({ initialStorage: { a: '1' } });
  message('storage_set', { key: 'b', value: '2' });
  message('storage_set', { key: '__proto__', value: 'x' });
  message('storage_remove', { key: 'a' });
  message('navigate-page', { href: 'about.html#team' });
  assert.equal(loads.length, 2);
  assert.ok(loads[1].includes('<h1 id="team">'));
  assert.deepEqual(storageSeedOf(loads[1]), { b: '2' });
  assert.equal(doc.title, 'About us');
  message('ready', {}, { token: tokenOf('about.html') });
  assert.deepEqual(posted.at(-1).msg.type, 'scroll-to-hash');
  assert.deepEqual({ ...posted.at(-1).msg.payload }, { hash: 'team' });
  message('storage_clear', {}, { token: tokenOf('about.html') });
  message('navigate-page', { href: '/' }, { token: tokenOf('about.html') });
  assert.deepEqual(storageSeedOf(loads[2]), {});
});

test('ignores other windows, stale tokens, other channels and non-page links', () => {
  const { loads, message } = boot({});
  message('navigate-page', { href: 'about.html' }, { source: {} });
  message('navigate-page', { href: 'about.html' }, { token: 'not-a-token' });
  message('navigate-page', { href: 'about.html' }, { channel: 'other' });
  message('navigate-page', { href: 'https://example.com/about.html' });
  message('navigate-page', { href: 'missing.html' });
  message('navigate-page', { href: '../about.html' });
  assert.equal(loads.length, 1);
});

test('links the page asks to open are checked first: the shell runs in AppBlips’s own origin', () => {
  const { opened, message } = boot({});
  for (const url of ['javascript:alert(1)', 'data:text/html,<script>', 'file:///etc/passwd', '/api/provider', 'https://user:pass@example.com/', `https://example.com/${'a'.repeat(5000)}`, 5, null]) message('open-link', { url });
  for (const payload of [{ kind: 'video', id: 'short' }, { kind: 'video', id: 'abcdefghij&' }, { kind: 'list', id: 'a/../b' }, { kind: 'other', id: 'dQw4w9WgXcQ' }, {}]) message('open-youtube', payload);
  message('open-link', { url: 'https://example.com/' }, { token: 'not-a-token' });
  message('no-such-message', { url: 'https://example.com/' });
  assert.deepEqual(opened, []);

  message('open-link', { url: 'https://example.com/a?b=1' });
  message('open-youtube', { kind: 'video', id: 'dQw4w9WgXcQ' });
  message('open-youtube', { kind: 'list', id: 'PL_abc-123' });
  assert.deepEqual(opened.map(([url]) => url), ['https://example.com/a?b=1', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://www.youtube.com/playlist?list=PL_abc-123']);
  assert.ok(opened.every(([, target, features]) => target === '_blank' && /noopener/.test(features)));
});
