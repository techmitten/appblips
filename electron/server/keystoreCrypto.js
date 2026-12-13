// AES-256-GCM encryption for Android upload keystores and HMAC-SHA256
// short-lived download tokens for R2 build artifacts.
//
// Uses Web Crypto only (compatible with Cloudflare Workers and Node 22).
// ANDROID_KEYSTORE_MASTER_KEY is a 32-byte key encoded in base64 (kept only
// as a Worker secret, never in D1 or R2).

const IV_BYTES = 12;
const MASTER_KEY_BYTES = 32;

const toBase64 = (bytes) => {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
};

const fromBase64 = (str) => {
  const normalized = String(str || '').trim().replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  const bin = atob(normalized + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
};

const toBase64Url = (bytes) => toBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function decodeMasterKey(masterKeyBase64) {
  const raw = fromBase64(masterKeyBase64);
  if (raw.length !== MASTER_KEY_BYTES) {
    throw new Error('ANDROID_KEYSTORE_MASTER_KEY must decode to 32 bytes (256 bits).');
  }
  return raw;
}

async function importAesKey(masterKeyBase64, usages) {
  const raw = decodeMasterKey(masterKeyBase64);
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, usages);
}

// Encrypts a keystore bundle object -> { ciphertext, iv } (base64 strings).
export async function encryptKeystore(payload, masterKeyBase64) {
  const key = await importAesKey(masterKeyBase64, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext));
  return {
    ciphertext: toBase64(encrypted),
    iv: toBase64(iv),
  };
}

// Decrypts { ciphertext, iv } -> original keystore bundle object.
export async function decryptKeystore({ ciphertext, iv }, masterKeyBase64) {
  const key = await importAesKey(masterKeyBase64, ['decrypt']);
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromBase64(iv) },
    key,
    fromBase64(ciphertext),
  );
  return JSON.parse(new TextDecoder().decode(new Uint8Array(decrypted)));
}

// Derives an HMAC-SHA256 key dedicated to download tokens from the master key,
// so the AES key material is never reused directly for HMAC.
async function importDownloadHmacKey(masterKeyBase64) {
  const raw = decodeMasterKey(masterKeyBase64);
  const prefix = new TextEncoder().encode('appblips-android-download-v1:');
  const material = new Uint8Array(prefix.length + raw.length);
  material.set(prefix, 0);
  material.set(raw, prefix.length);
  const derived = await crypto.subtle.digest('SHA-256', material);
  return crypto.subtle.importKey('raw', derived, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

const constantTimeEqual = (a, b) => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
};

// Mints a short-lived signed token for GET /api/android-build/download?token=...
export async function signDownloadToken({ r2Key, fileName, contentType, exp }, masterKeyBase64) {
  const key = await importDownloadHmacKey(masterKeyBase64);
  const payloadBytes = new TextEncoder().encode(JSON.stringify({ r2Key, fileName, contentType, exp }));
  const payloadB64 = toBase64Url(payloadBytes);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payloadB64)));
  return `${payloadB64}.${toBase64Url(sig)}`;
}

// Verifies a download token. Returns { r2Key, fileName, contentType, exp } or null.
export async function verifyDownloadToken(token, masterKeyBase64, { now = Date.now } = {}) {
  const parts = String(token || '').split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  let key;
  try {
    key = await importDownloadHmacKey(masterKeyBase64);
  } catch {
    return null;
  }
  const expectedSig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(parts[0])));
  let givenSig;
  try {
    givenSig = fromBase64(parts[1]);
  } catch {
    return null;
  }
  if (!constantTimeEqual(expectedSig, givenSig)) return null;
  let payload;
  try {
    payload = JSON.parse(new TextDecoder().decode(fromBase64(parts[0])));
  } catch {
    return null;
  }
  if (!payload || typeof payload.r2Key !== 'string' || !payload.r2Key) return null;
  if (typeof payload.exp !== 'number' || payload.exp < now()) return null;
  return payload;
}
