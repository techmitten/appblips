// Clerk session JWT verification using Web Crypto + Fetch only (zero npm
// dependencies, works on Cloudflare Workers and Node 22).
//
// Only the Android studio requires sign-in, and only the Worker verifies it.
// The Clerk Frontend API issuer is derived automatically from
// CLERK_PUBLISHABLE_KEY (pk_test_... or pk_live_...), or overridden by
// CLERK_ISSUER.

const CLOCK_SKEW_SEC = 5;
const JWKS_TTL_MS = 10 * 60 * 1000;

const jwksCache = new Map(); // jwksUrl -> { fetchedAt, keys: Map<kid, CryptoKey> }

const base64UrlToBytes = (str) => {
  const padded = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = padded.length % 4 === 0 ? '' : '='.repeat(4 - (padded.length % 4));
  const binary = atob(padded + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
};

const base64UrlToJson = (str) => JSON.parse(new TextDecoder().decode(base64UrlToBytes(str)));

// Clerk publishable keys encode "<frontend-api-host>$" in base64 after the
// "pk_test_" or "pk_live_" prefix.
export function issuerFromPublishableKey(publishableKey) {
  const match = String(publishableKey || '').trim().match(/^pk_(?:test|live)_([A-Za-z0-9+/=_-]+)$/);
  if (!match) return '';
  try {
    const decoded = new TextDecoder().decode(base64UrlToBytes(match[1])).replace(/\$+$/, '').trim();
    if (!decoded || !/^[a-z0-9.-]+$/i.test(decoded)) return '';
    return `https://${decoded}`;
  } catch {
    return '';
  }
}

export function clerkIssuerForEnv(env) {
  const explicit = String(env?.CLERK_ISSUER || '').trim().replace(/\/+$/, '');
  if (explicit) return explicit;
  return issuerFromPublishableKey(env?.CLERK_PUBLISHABLE_KEY || '');
}

async function fetchJwksKeys(jwksUrl, fetchImpl) {
  const res = await fetchImpl(jwksUrl, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`JWKS fetch failed (${res.status})`);
  const data = await res.json();
  const keys = new Map();
  for (const jwk of data?.keys || []) {
    if (jwk?.kty !== 'RSA' || !jwk.kid) continue;
    try {
      const key = await crypto.subtle.importKey(
        'jwk',
        jwk,
        { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
        false,
        ['verify'],
      );
      keys.set(jwk.kid, key);
    } catch { /* skip malformed key */ }
  }
  return keys;
}

async function getVerifyKey(jwksUrl, kid, { fetchImpl, now }) {
  const cached = jwksCache.get(jwksUrl);
  const fresh = cached && now() - cached.fetchedAt < JWKS_TTL_MS;
  if (fresh && cached.keys.has(kid)) return cached.keys.get(kid);
  const keys = await fetchJwksKeys(jwksUrl, fetchImpl);
  jwksCache.set(jwksUrl, { fetchedAt: now(), keys });
  return keys.get(kid) || null;
}

export function clearClerkJwksCache() {
  jwksCache.clear();
}

// Verifies a Clerk RS256 JWT. Returns { userId, sessionId, claims } or null.
export async function verifyClerkToken(token, {
  issuer,
  jwksUrl = '',
  fetch: fetchImpl = globalThis.fetch,
  now = Date.now,
} = {}) {
  const raw = String(token || '').trim();
  const parts = raw.split('.');
  if (parts.length !== 3) return null;
  let header;
  let payload;
  try {
    header = base64UrlToJson(parts[0]);
    payload = base64UrlToJson(parts[1]);
  } catch {
    return null;
  }
  if (header?.alg !== 'RS256' || typeof header?.kid !== 'string' || !header.kid) return null;
  if (typeof payload?.sub !== 'string' || !payload.sub) return null;

  const expectedIssuer = String(issuer || '').replace(/\/+$/, '');
  const tokenIssuer = String(payload.iss || '').replace(/\/+$/, '');
  if (!expectedIssuer || tokenIssuer !== expectedIssuer) return null;

  const nowSec = Math.floor(now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp + CLOCK_SKEW_SEC < nowSec) return null;
  if (typeof payload.nbf === 'number' && payload.nbf - CLOCK_SKEW_SEC > nowSec) return null;

  const resolvedJwksUrl = jwksUrl || `${expectedIssuer}/.well-known/jwks.json`;
  let key;
  try {
    key = await getVerifyKey(resolvedJwksUrl, header.kid, { fetchImpl, now });
  } catch {
    return null;
  }
  if (!key) return null;

  try {
    const sig = base64UrlToBytes(parts[2]);
    const data = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sig, data);
    if (!ok) return null;
  } catch {
    return null;
  }

  return {
    userId: payload.sub,
    sessionId: typeof payload.sid === 'string' ? payload.sid : '',
    claims: payload,
  };
}

export async function requireClerkUser(request, env, {
  fetch: fetchImpl = globalThis.fetch,
  now = Date.now,
  verifyToken = null,
} = {}) {
  const auth = request.headers.get('authorization') || '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const token = match[1].trim();
  if (!token) return null;
  if (verifyToken) return verifyToken(token, env);
  const issuer = clerkIssuerForEnv(env);
  if (!issuer) return null;
  return verifyClerkToken(token, {
    issuer,
    jwksUrl: env?.CLERK_JWKS_URL || '',
    fetch: fetchImpl,
    now,
  });
}
