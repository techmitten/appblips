import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  REMIX_MANIFEST_PATH,
  REMIX_WIDGET_ID,
  buildRemixManifest,
  injectRemixWidget,
  parseRemixUrl,
} from '../src/lib/remix.js';
import { MAX_FILES_BYTES } from '../src/lib/pages.js';
import { createRemixApi } from '../electron/server/remixApi.js';

describe('remix utilities', () => {
  it('builds a clean JSON remix manifest', () => {
    const raw = buildRemixManifest({
      projectName: 'My App',
      studioMode: 'game',
      files: { 'index.html': '<h1>Hi</h1>' },
    });
    const parsed = JSON.parse(raw);
    assert.equal(parsed.version, 1);
    assert.equal(parsed.name, 'My App');
    assert.equal(parsed.studioMode, 'game');
    assert.deepEqual(parsed.files, { 'index.html': '<h1>Hi</h1>' });
  });

  it('injects the "Remix on AppBlips" widget once before </body>', () => {
    const html = '<!doctype html><html><body><main>Hello</main></body></html>';
    const injected = injectRemixWidget(html, { fallbackOrigin: 'https://demo.surge.sh' });
    assert.ok(injected.includes(`id="${REMIX_WIDGET_ID}"`));
    assert.ok(injected.includes('Remix on AppBlips'));
    assert.ok(!injected.includes('://remix?url='));
    assert.ok(injected.includes('https://web.appblips.com'));
    assert.ok(injected.indexOf(REMIX_WIDGET_ID) < injected.indexOf('</body>'));

    // Idempotent: calling twice does not duplicate the widget.
    const twice = injectRemixWidget(injected, { fallbackOrigin: 'https://demo.surge.sh' });
    assert.equal(twice, injected);
  });

  it('parses deep-link and web remix URLs and rejects unsafe schemes', () => {
    assert.equal(
      parseRemixUrl('aicodezero://remix?url=https%3A%2F%2Fmy-site.surge.sh'),
      'https://my-site.surge.sh',
    );
    assert.equal(
      parseRemixUrl('?remix=https%3A%2F%2Fexample.com%2Fabout.html'),
      'https://example.com',
    );
    assert.equal(parseRemixUrl('aicodezero://remix?url=javascript:alert(1)'), '');
    assert.equal(parseRemixUrl('?remix=file:///etc/passwd'), '');
    assert.equal(parseRemixUrl('aicodezero://other?url=https://example.com'), '');
    assert.equal(parseRemixUrl(''), '');
  });
});

describe('/api/remix handler', () => {
  it('fetches and returns a valid remix manifest', async () => {
    const manifest = buildRemixManifest({
      projectName: 'Space Invaders',
      studioMode: 'game',
      singleFile: true,
      files: { 'index.html': '<!doctype html><html><body>Game</body></html>' },
    });
    let fetchedUrl = '';
    const handle = createRemixApi({
      fetchImpl: async (url) => {
        fetchedUrl = url;
        return new Response(manifest, { status: 200, headers: { 'content-type': 'application/json' } });
      },
    });
    const res = await handle(new Request('http://localhost/api/remix?url=https%3A%2F%2Fspace.surge.sh'));
    assert.equal(res.status, 200);
    assert.equal(fetchedUrl, `https://space.surge.sh/${REMIX_MANIFEST_PATH}`);
    const body = await res.json();
    assert.equal(body.name, 'Space Invaders');
    assert.equal(body.studioMode, 'game');
    assert.equal(body.singleFile, true);
    assert.ok(body.files['index.html'].includes('Game'));
  });

  it('rejects private and loopback URLs', async () => {
    const handle = createRemixApi({ fetchImpl: async () => new Response('{}', { status: 200 }) });
    for (const bad of ['http://localhost:3000', 'http://127.0.0.1', 'http://192.168.1.5', 'http://169.254.169.254']) {
      const res = await handle(new Request(`http://localhost/api/remix?url=${encodeURIComponent(bad)}`));
      assert.equal(res.status, 400, `expected 400 for ${bad}`);
    }
  });

  const ask = (handle, url) => handle(new Request(`http://localhost/api/remix?url=${encodeURIComponent(url)}`));

  it('rejects private addresses however they are written, or reached', async () => {
    let fetched = 0;
    const handle = createRemixApi({ fetchImpl: async () => { fetched += 1; return new Response('{}'); }, lookup: async (host) => (host === 'sneaky.example.com' ? ['10.0.0.5'] : ['93.184.216.34']) });
    for (const bad of ['http://localhost.', 'http://[::1]', 'http://[::ffff:127.0.0.1]', 'http://[fd12::1]', 'http://2130706433', 'http://100.64.0.1', 'http://nas.local', 'https://sneaky.example.com']) {
      assert.equal((await ask(handle, bad)).status, 400, bad);
    }
    assert.equal(fetched, 0);

    // A public site that redirects to a private address.
    const seen = [];
    const redirecting = createRemixApi({ fetchImpl: async (url, init) => { seen.push([url, init.redirect]); return new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest' } }); } });
    assert.equal((await ask(redirecting, 'https://a.surge.sh')).status, 400);
    assert.deepEqual(seen, [[`https://a.surge.sh/${REMIX_MANIFEST_PATH}`, 'manual']]);
  });

  it('accepts public sites whose name only looks like a private address, and public redirects', async () => {
    const files = JSON.stringify({ files: { 'index.html': 'ok' } });
    for (const site of ['https://fcbarcelona.com', 'https://fdny.org', 'https://10.example.com']) {
      assert.equal((await ask(createRemixApi({ fetchImpl: async () => new Response(files) }), site)).status, 200, site);
    }
    const moved = createRemixApi({ fetchImpl: async (url) => (url.startsWith('http:') ? new Response(null, { status: 301, headers: { location: url.replace('http:', 'https:') } }) : new Response(files)) });
    assert.equal((await ask(moved, 'http://a.surge.sh')).status, 200);
    const loop = createRemixApi({ fetchImpl: async (url) => new Response(null, { status: 302, headers: { location: url } }) });
    assert.equal((await ask(loop, 'https://a.surge.sh')).status, 502);
  });

  it('returns 404 when the site has no remix manifest', async () => {
    const handle = createRemixApi({ fetchImpl: async () => new Response('Not found', { status: 404 }) });
    const res = await handle(new Request('http://localhost/api/remix?url=https%3A%2F%2Fno-remix.surge.sh'));
    assert.equal(res.status, 404);
  });

  it('keeps only usable files, and refuses manifests that are broken or too large', async () => {
    const answer = async (body) => {
      const handle = createRemixApi({ fetchImpl: async () => new Response(typeof body === 'string' ? body : JSON.stringify(body)) });
      const res = await handle(new Request('http://localhost/api/remix?url=https%3A%2F%2Fa.surge.sh'));
      return { status: res.status, body: await res.json() };
    };
    const mixed = await answer({ name: ' ', studioMode: 'codebase', files: { 'index.html': 'ok', '../evil.html': 'x', 'a/b.html': 'x', 'about.html': 5 } });
    assert.equal(mixed.status, 200);
    assert.deepEqual(mixed.body, { name: 'a.surge.sh', studioMode: 'app', files: { 'index.html': 'ok' }, sourceUrl: 'https://a.surge.sh' });
    for (const bad of ['<html>', '[]', 'null', {}, { files: [] }, { files: {} }, { files: { '../x.html': 'x' } }]) {
      assert.equal((await answer(bad)).status, 502, JSON.stringify(bad));
    }
    assert.equal((await answer({ files: { 'index.html': 'x'.repeat(MAX_FILES_BYTES + 1) } })).status, 413);
  });
});
