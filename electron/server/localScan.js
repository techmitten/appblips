// Finds LM Studio and Ollama servers on this machine, its local network and
// its Tailscale network,
// for the "Scan network" button in Settings → AI (self-hosted server only).
// Each candidate address gets GET /v1/models on the provider's usual port;
// only an answer with a model list counts, so other services on those ports
// are not mistaken for one.
import { execFile } from 'node:child_process';
import { networkInterfaces } from 'node:os';

export const LOCAL_SERVER_PORTS = { lmstudio: 1234, ollama: 11434 };
const PROBE_TIMEOUT_MS = 1500;
const CONCURRENCY = 64;

// This machine, the Docker host when one is named (AICODEZERO_LOCAL_AI_HOST),
// then every address of each private IPv4 network this machine is on. Only
// the /24 around the machine's own address is scanned, however large the
// network, and only for private ranges.
const isPrivateIpv4 = (address) => (
  /^10\./.test(address) || /^192\.168\./.test(address) || /^172\.(1[6-9]|2\d|3[01])\./.test(address)
);

export function scanHosts(env = {}, interfaces = networkInterfaces()) {
  const hosts = ['localhost'];
  const dockerHost = String(env.AICODEZERO_LOCAL_AI_HOST || env.APPBLIPS_LOCAL_AI_HOST || '').trim();
  if (dockerHost) hosts.push(dockerHost);
  const own = new Set();
  const prefixes = new Set();
  for (const entries of Object.values(interfaces || {})) {
    for (const entry of entries || []) {
      const ipv4 = entry.family === 'IPv4' || entry.family === 4;
      if (!ipv4 || entry.internal || !isPrivateIpv4(entry.address)) continue;
      own.add(entry.address);
      prefixes.add(entry.address.split('.').slice(0, 3).join('.'));
    }
  }
  // This machine's own addresses are left out: localhost already covers it.
  for (const prefix of prefixes) {
    for (let last = 1; last <= 254; last += 1) {
      const address = `${prefix}.${last}`;
      if (!own.has(address)) hosts.push(address);
    }
  }
  return [...new Set(hosts)];
}

// Online devices on the user's Tailscale network, as [{ host, name }]. When
// AppBlips runs on a remote machine (a VPS, a dev box reached over VS Code
// port forwarding), the user's own computer is usually only reachable this
// way, not on the LAN. No Tailscale CLI, or not signed in: none.
export function tailscalePeers({ run = execFile } = {}) {
  return new Promise((resolve) => {
    try {
      run('tailscale', ['status', '--json'], { timeout: 3000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => {
        if (err) return resolve([]);
        try {
          const peers = Object.values(JSON.parse(stdout)?.Peer || {});
          resolve(peers
            .filter((peer) => peer?.Online)
            .map((peer) => ({ host: (peer.TailscaleIPs || []).find((ip) => /^\d+\.\d+\.\d+\.\d+$/.test(ip)), name: peer.HostName || '' }))
            .filter((peer) => peer.host));
        } catch { resolve([]); }
      });
    } catch { resolve([]); }
  });
}

async function probe(fetchImpl, id, host) {
  const baseUrl = `http://${host}:${LOCAL_SERVER_PORTS[id]}`;
  try {
    const response = await fetchImpl(`${baseUrl}/v1/models`, {
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      redirect: 'error',
    });
    if (!response.ok) return null;
    const body = await response.json();
    if (!Array.isArray(body?.data)) return null;
    const models = body.data.map((model) => model?.id).filter((model) => typeof model === 'string' && model);
    return { id, baseUrl, models };
  } catch {
    return null;
  }
}

// Returns [{ id, baseUrl, models, name? }] (`name`: the Tailscale device),
// this machine first, then the LAN, then Tailscale devices.
// `ids` limits the scan to some providers (default both).
export async function scanLocalServers({ ids = Object.keys(LOCAL_SERVER_PORTS), env = {}, fetchImpl = globalThis.fetch, interfaces, peers = tailscalePeers } = {}) {
  const wanted = ids.filter((id) => LOCAL_SERVER_PORTS[id]);
  const tailnet = await peers();
  const names = new Map(tailnet.map((peer) => [peer.host, peer.name]));
  const hosts = [...new Set([...scanHosts(env, interfaces), ...tailnet.map((peer) => peer.host)])];
  const jobs = hosts.flatMap((host) => wanted.map((id) => [id, host]));
  const found = [];
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const [id, host] = jobs[next++];
      const result = await probe(fetchImpl, id, host);
      if (result) found.push({ ...result, host, order: hosts.indexOf(host) });
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, jobs.length) }, worker));
  return found.sort((a, b) => a.order - b.order).map(({ id, baseUrl, models, host }) => ({
    id, baseUrl, models, ...(names.get(host) ? { name: names.get(host) } : {}),
  }));
}
