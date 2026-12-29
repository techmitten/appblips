// Fetches an address someone typed or a link named, on the public internet
// only: no localhost, private or link-local addresses, only the web ports,
// with every redirect hop checked the same way. Used by /api/seo/scan and
// /api/remix. Node hosts also pass a resolver (`lookup`, dnsLookup.js), so a
// public name that points at a private address (10.0.0.5.nip.io) is refused
// too; the other hosts have none and keep the name check. A name that changes
// its answer between this check and the fetch is out of reach here.

const PRIVATE_V4 = [
  /^0\./, /^10\./, /^127\./, /^169\.254\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./,
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./, /^192\.0\.0\./, /^198\.1[89]\./, /^2(2[4-9]|[3-5]\d)\./,
];
const LOCAL_SUFFIXES = ['.localhost', '.local', '.internal', '.lan', '.home', '.corp', '.intranet', '.test', '.invalid'];

// True for a name that is plainly on the public internet. URL has already
// turned odd IPv4 spellings (0x7f.1, 2130706433) into dotted form.
export const isPublicHost = (hostname) => {
  const host = String(hostname || '').toLowerCase().replace(/\.$/, '');
  if (!host.includes('.') || host.startsWith('[')) return false;
  if (host === 'localhost' || LOCAL_SUFFIXES.some((suffix) => host.endsWith(suffix))) return false;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return !PRIVATE_V4.some((re) => re.test(host));
  return true;
};

// True for a resolved address on the public internet: the IPv4 ranges above,
// and for IPv6 loopback, unspecified, unique-local (fc00::/7), link-local
// (fe80::/10) and IPv4-mapped addresses (::ffff:10.0.0.5), checked as IPv4.
export const isPublicAddress = (address) => {
  const ip = String(address || '').toLowerCase();
  if (/^\d+\.\d+\.\d+\.\d+$/.test(ip)) return !PRIVATE_V4.some((re) => re.test(ip));
  if (!ip.includes(':')) return false;
  const mapped = ip.match(/^(?:0*:)*ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPublicAddress(mapped[1]);
  if (ip === '::' || ip === '::1' || /^0*:(0*:)*0*1$/.test(ip)) return false;
  if (/^f[cd]/.test(ip) || /^fe[89ab]/.test(ip)) return false;
  return true;
};

const WEB_PORTS = ['', '80', '443'];
const MAX_REDIRECTS = 3;

export class NotPublicError extends Error {}

// Rejects with NotPublicError when the address, or one it redirects to, is not
// on the public internet; resolves to null after too many redirects.
export async function fetchPublic(url, { fetchImpl = fetch, lookup = null, signal, headers } = {}) {
  let target = new URL(url);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!['http:', 'https:'].includes(target.protocol) || !isPublicHost(target.hostname) || !WEB_PORTS.includes(target.port)) {
      throw new NotPublicError(`${target.host} is not on the public internet.`);
    }
    if (lookup) {
      let addresses = [];
      try { addresses = await lookup(target.hostname); } catch { /* unresolvable: the fetch below says so */ }
      if (addresses.some((address) => !isPublicAddress(address))) throw new NotPublicError(`${target.host} is not on the public internet.`);
    }
    const response = await fetchImpl(target.href, { redirect: 'manual', signal, headers });
    const location = response.status >= 300 && response.status < 400 ? response.headers.get('location') : null;
    if (!location) return response;
    response.body?.cancel().catch(() => {});
    target = new URL(location, target);
  }
  return null;
}
