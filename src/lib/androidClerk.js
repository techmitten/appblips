// Lazy-loaded Clerk client for the Android studio only.
// Everything else in AppBlips stays account-free and never imports Clerk.

export const ANDROID_AUTH_RETURN_KEY = 'appblips-android-oauth-return';
export const ANDROID_AUTH_RETURN_TTL_MS = 15 * 60 * 1000;
export const ANDROID_CLERK_SIGNED_IN_HINT_KEY = 'appblips-android-clerk-signed-in';
const VALID_ANDROID_STEPS = new Set(['build', 'preview', 'listing', 'publish']);

let clerkInstance = null;
let loadedKey = '';
let loadPromise = null;

function defaultSessionStorage() {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

function defaultLocalStorage() {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function isAndroidStudioPath(pathname) {
  const clean = String(pathname || '').replace(/\/+$/, '').toLowerCase();
  return clean === '/android' || clean === '/android-studio';
}

export function getAndroidSignInRedirectUrl(
  loc = typeof window !== 'undefined' ? window.location : null,
  {
    isDesktop = typeof window !== 'undefined' && Boolean(window.aicodezeroDesktop),
    isCapacitor = typeof window !== 'undefined' && Boolean(window.Capacitor?.getPlatform?.()),
  } = {},
) {
  if (!loc || isDesktop || isCapacitor) return '';
  if (!/^https?:$/i.test(String(loc.protocol || '')) || !loc.origin) return '';
  return `${loc.origin}/android`;
}

export function savePendingAndroidAuth(
  { step = 'build', projectId = null } = {},
  storage = defaultSessionStorage(),
  now = Date.now(),
) {
  if (!storage) return;
  const safeStep = VALID_ANDROID_STEPS.has(step) ? step : 'build';
  try {
    storage.setItem(ANDROID_AUTH_RETURN_KEY, JSON.stringify({
      step: safeStep,
      projectId: projectId || null,
      ts: now,
    }));
  } catch { /* storage unavailable */ }
}

export function readPendingAndroidAuth(
  storage = defaultSessionStorage(),
  now = Date.now(),
) {
  if (!storage) return null;
  let raw = null;
  try {
    raw = storage.getItem(ANDROID_AUTH_RETURN_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    const ts = Number(parsed?.ts) || 0;
    if (!ts || now - ts > ANDROID_AUTH_RETURN_TTL_MS) {
      clearPendingAndroidAuth(storage);
      return null;
    }
    const step = VALID_ANDROID_STEPS.has(parsed.step) ? parsed.step : 'build';
    const projectId = typeof parsed.projectId === 'string' && parsed.projectId ? parsed.projectId : null;
    return { step, projectId };
  } catch {
    clearPendingAndroidAuth(storage);
    return null;
  }
}

export function clearPendingAndroidAuth(storage = defaultSessionStorage()) {
  if (!storage) return;
  try {
    storage.removeItem(ANDROID_AUTH_RETURN_KEY);
  } catch { /* storage unavailable */ }
}

const SUPPORTED_SIGN_IN_PROVIDERS = {
  github: 'GitHub',
  google: 'Google',
};

// Clerk's ExternalAccount exposes `provider` as a string ("github" or
// "oauth_github") but `providerTitle` as a method, so only ever read strings:
// stringifying the method would show its source code to the user.
function getProviderKey(account) {
  const pick = (value) => (typeof value === 'string' ? value.trim() : '');
  const raw = pick(account?.provider) || pick(account?.providerTitle);
  if (!raw) return '';
  return raw
    .replace(/^oauth_/i, '')
    .replace(/\s+account$/i, '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

function toIsoTimestamp(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function summarizeAndroidClerkUser(user) {
  if (!user) return null;
  const email = user.primaryEmailAddress?.emailAddress
    || user.emailAddresses?.[0]?.emailAddress
    || '';
  const fullName = String(user.fullName || '').trim();
  const username = String(user.username || '').trim();
  const name = fullName || username || email || 'Signed-in user';
  const rawAccounts = Array.isArray(user.verifiedExternalAccounts) && user.verifiedExternalAccounts.length
    ? user.verifiedExternalAccounts
    : (Array.isArray(user.externalAccounts) ? user.externalAccounts : []);
  const seenProviders = new Set();
  const providers = [];
  for (const account of rawAccounts) {
    const key = getProviderKey(account);
    const label = SUPPORTED_SIGN_IN_PROVIDERS[key];
    if (!label || seenProviders.has(key)) continue;
    seenProviders.add(key);
    providers.push({
      label,
      email: String(account?.emailAddress || '').trim(),
      username: String(account?.username || '').trim(),
    });
  }
  return {
    id: user.id,
    name,
    fullName,
    username,
    email,
    imageUrl: user.imageUrl || '',
    providers,
    createdAt: toIsoTimestamp(user.createdAt),
    lastSignInAt: toIsoTimestamp(user.lastSignInAt),
    deleteSelfEnabled: user.deleteSelfEnabled !== false,
  };
}

export function syncAndroidClerkSignedInHint(signedIn, storage = defaultLocalStorage()) {
  if (!storage) return;
  try {
    if (signedIn) storage.setItem(ANDROID_CLERK_SIGNED_IN_HINT_KEY, '1');
    else storage.removeItem(ANDROID_CLERK_SIGNED_IN_HINT_KEY);
  } catch { /* storage unavailable */ }
}

export function hasAndroidClerkSessionHint(
  storage = defaultLocalStorage(),
  cookie = typeof document !== 'undefined' ? document.cookie : '',
) {
  if (clerkInstance?.user) return true;
  try {
    if (storage?.getItem(ANDROID_CLERK_SIGNED_IN_HINT_KEY) === '1') return true;
  } catch { /* storage unavailable */ }
  return /(?:^|;\s*)__client_uat=[1-9]\d*/.test(String(cookie || ''));
}

export function clerkErrorMessage(err, fallback = 'Something went wrong. Please try again.') {
  const first = Array.isArray(err?.errors) ? err.errors[0] : null;
  const msg = first?.longMessage || first?.message || err?.message || '';
  return String(msg || fallback).trim() || fallback;
}

export async function loadAndroidClerk(publishableKey) {
  const key = String(publishableKey || '').trim();
  if (!key) throw new Error('Sign-in is not configured on this server.');
  if (loadPromise && loadedKey === key) return loadPromise;

  loadedKey = key;
  clerkInstance = null;
  const pending = (async () => {
    const [{ Clerk }, { ui }] = await Promise.all([
      import('@clerk/clerk-js'),
      import('@clerk/ui'),
    ]);
    const clerk = new Clerk(key);
    await clerk.load({ ui });
    if (loadPromise === pending) {
      clerkInstance = clerk;
      syncAndroidClerkSignedInHint(Boolean(clerk.user));
      clerk.addListener(() => {
        if (clerkInstance === clerk) syncAndroidClerkSignedInHint(Boolean(clerk.user));
      });
    }
    return clerk;
  })().catch((err) => {
    if (loadPromise === pending) {
      loadPromise = null;
      loadedKey = '';
    }
    throw err;
  });

  loadPromise = pending;
  return pending;
}

export function getAndroidClerkUser() {
  return summarizeAndroidClerkUser(clerkInstance?.user || null);
}

export function subscribeAndroidClerk(listener) {
  const clerk = clerkInstance;
  if (!clerk) return () => {};
  return clerk.addListener(() => {
    if (clerkInstance === clerk) listener(summarizeAndroidClerkUser(clerk.user || null));
  });
}

export async function restoreAndroidClerkUserIfSignedIn() {
  if (clerkInstance) return summarizeAndroidClerkUser(clerkInstance.user || null);
  if (!hasAndroidClerkSessionHint()) return null;
  try {
    const res = await fetch('/api/android-build/config', { headers: { accept: 'application/json' } });
    if (!res.ok) return null;
    const cfg = await res.json();
    const pk = String(cfg?.clerkPublishableKey || '').trim();
    if (!pk) return null;
    await loadAndroidClerk(pk);
    return getAndroidClerkUser();
  } catch {
    return null;
  }
}

export async function getAndroidAuthToken() {
  if (!clerkInstance?.session) return '';
  return (await clerkInstance.session.getToken()) || '';
}

export async function openAndroidSignIn(publishableKey, options = {}) {
  savePendingAndroidAuth({
    step: options.step || 'build',
    projectId: options.projectId || null,
  });
  const clerk = await loadAndroidClerk(publishableKey);
  const redirectUrl = options.redirectUrl ?? getAndroidSignInRedirectUrl();
  clerk.openSignIn({
    ...(redirectUrl ? {
      fallbackRedirectUrl: redirectUrl,
      forceRedirectUrl: redirectUrl,
      signUpFallbackRedirectUrl: redirectUrl,
      signUpForceRedirectUrl: redirectUrl,
    } : {}),
    appearance: {
      elements: {
        footerAction: { display: 'none' },
      },
    },
  });
}

export async function signOutAndroid() {
  clearPendingAndroidAuth();
  syncAndroidClerkSignedInHint(false);
  if (!clerkInstance) return;
  await clerkInstance.signOut();
}

export async function deleteAndroidAccount() {
  if (!clerkInstance?.user) {
    throw new Error('You are not signed in.');
  }
  try {
    await clerkInstance.user.delete();
  } catch (err) {
    throw new Error(clerkErrorMessage(err, 'Could not delete your account. Please try again.'));
  }
  clearPendingAndroidAuth();
  syncAndroidClerkSignedInHint(false);
  if (clerkInstance?.session) {
    try {
      await clerkInstance.signOut();
    } catch { /* session is already invalidated by user.delete() */ }
  }
}
