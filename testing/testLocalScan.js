// Settings → AI → Scan network: finding LM Studio / Ollama on the local network.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scanHosts, scanLocalServers, tailscalePeers } from '../electron/server/localScan.js';
import { handleProviderApi } from '../electron/server/providerApi.js';

const LAN = {
  lo: [{ family: 'IPv4', address: '127.0.0.1', internal: true }],
  eth0: [{ family: 'IPv4', address: '192.168.1.20', internal: false }, { family: 'IPv6', address: 'fe80::1', internal: false }],
  public: [{ family: 'IPv4', address: '203.0.113.9', internal: false }],
};

test('scans localhost and the private /24 around this machine, skipping its own address', () => {
  const hosts = scanHosts({}, LAN);
  assert.equal(hosts[0], 'localhost');
  assert.ok(hosts.includes('192.168.1.1') && hosts.includes('192.168.1.254'));
  assert.ok(!hosts.includes('192.168.1.20'), 'own address left to localhost');
  assert.ok(!hosts.some((host) => host.startsWith('203.0.113.')), 'public networks are never scanned');
  assert.equal(hosts.length, 1 + 253);
  assert.deepEqual(scanHosts({ APPBLIPS_LOCAL_AI_HOST: 'host.docker.internal' }, {}), ['localhost', 'host.docker.internal']);
  assert.deepEqual(scanHosts({ AICODEZERO_LOCAL_AI_HOST: 'host.docker.internal' }, {}), ['localhost', 'host.docker.internal']);
});

test('finds servers that answer with a model list, and ignores everything else', async () => {
  const fetchImpl = async (url) => {
    const { host, pathname } = new URL(url);
    assert.equal(pathname, '/v1/models');
    if (host === '192.168.1.40:1234') return Response.json({ data: [{ id: 'qwen3-coder' }, { id: 'gemma-3' }] });
    if (host === 'localhost:11434') return Response.json({ data: [{ id: 'llama3' }] });
    if (host === '192.168.1.60:1234') return new Response('<html>router</html>', { status: 200 });
    if (host === '192.168.1.61:1234') return new Response('nope', { status: 404 });
    throw new TypeError('fetch failed');
  };
  const all = await scanLocalServers({ fetchImpl, interfaces: LAN, peers: async () => [] });
  assert.deepEqual(all, [
    { id: 'ollama', baseUrl: 'http://localhost:11434', models: ['llama3'] },
    { id: 'lmstudio', baseUrl: 'http://192.168.1.40:1234', models: ['qwen3-coder', 'gemma-3'] },
  ]);
  const lmOnly = await scanLocalServers({ ids: ['lmstudio'], fetchImpl, interfaces: LAN, peers: async () => [] });
  assert.deepEqual(lmOnly.map((server) => server.baseUrl), ['http://192.168.1.40:1234']);
});

test('/api/provider/scan answers only where local providers are offered', async () => {
  const keys = { describe: () => ({}), keyFor: () => '' };
  const request = () => new Request('http://127.0.0.1:3000/api/provider/scan', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: 'lmstudio' }),
  });
  const off = await handleProviderApi(request(), {}, keys);
  assert.equal(off.status, 404);
  let asked;
  const on = await handleProviderApi(request(), {}, keys, {
    allowLocal: true,
    scan: async (options) => { asked = options.ids; return [{ id: 'lmstudio', baseUrl: 'http://192.168.1.40:1234', models: ['m'] }]; },
  });
  assert.equal(on.status, 200);
  assert.deepEqual(asked, ['lmstudio']);
  assert.deepEqual((await on.json()).servers.map((server) => server.baseUrl), ['http://192.168.1.40:1234']);
});

test('also probes online Tailscale devices, for a server on a remote machine', async () => {
  const status = JSON.stringify({ Peer: {
    a: { HostName: 'my-laptop', Online: true, TailscaleIPs: ['100.64.0.10', 'fd7a::1'] },
    b: { HostName: 'old-laptop', Online: false, TailscaleIPs: ['100.70.0.2'] },
  } });
  const peers = await tailscalePeers({ run: (_cmd, _args, _opts, done) => done(null, status) });
  assert.deepEqual(peers, [{ host: '100.64.0.10', name: 'my-laptop' }]);
  assert.deepEqual(await tailscalePeers({ run: (_cmd, _args, _opts, done) => done(new Error('ENOENT')) }), []);

  const fetchImpl = async (url) => {
    if (new URL(url).host === '100.64.0.10:1234') return Response.json({ data: [{ id: 'qwen3-coder' }] });
    throw new TypeError('fetch failed');
  };
  const found = await scanLocalServers({ ids: ['lmstudio'], fetchImpl, interfaces: {}, peers: async () => peers });
  assert.deepEqual(found, [{ id: 'lmstudio', baseUrl: 'http://100.64.0.10:1234', models: ['qwen3-coder'], name: 'my-laptop' }]);
});
