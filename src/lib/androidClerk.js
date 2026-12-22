// Lazy-loaded Clerk client for the Android studio only.
// Everything else in AppBlips stays account-free and never imports Clerk.

export const ANDROID_AUTH_RETURN_KEY = 'appblips-android-oauth-return';
export const ANDROID_AUTH_RETURN_TTL_MS = 15 * 60 * 1000;
export const ANDROID_CLERK_SIGNED_IN_HINT_KEY = 'appblips-android-clerk-signed-in';
const VALID_ANDROID_STEPS = new Set(['build', 'preview', 'listing', 'publish']);

let clerkInstance = null;
let loadedKey = '';
let loadPromise = null;
let deletedUserId = '';
const clerkListeners = new Set();

function notifyAndroidClerkListeners(user = getAndroidClerkUser()) {
  for (const listener of clerkListeners) listener(user);
}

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

export function isClerkReverificationError(err) {
  return Array.isArray(err?.errors)
    && err.errors.some((e) => e?.code === 'session_reverification_required');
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
      if (clerk.user?.id && clerk.user.id !== deletedUserId) deletedUserId = '';
      syncAndroidClerkSignedInHint(Boolean(getAndroidClerkUser()));
      notifyAndroidClerkListeners();
      clerk.addListener(() => {
        if (clerkInstance === clerk) {
          if (clerk.user?.id && clerk.user.id !== deletedUserId) deletedUserId = '';
          syncAndroidClerkSignedInHint(Boolean(getAndroidClerkUser()));
          notifyAndroidClerkListeners();
        }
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
  const rawUser = clerkInstance?.user || null;
  if (!rawUser || (deletedUserId && rawUser.id === deletedUserId)) return null;
  return summarizeAndroidClerkUser(rawUser);
}

export function subscribeAndroidClerk(listener) {
  clerkListeners.add(listener);
  return () => {
    clerkListeners.delete(listener);
  };
}

export async function restoreAndroidClerkUserIfSignedIn() {
  if (clerkInstance) return getAndroidClerkUser();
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

export async function signOutAndroid({
  clerk = clerkInstance,
  storage = defaultLocalStorage(),
  sessionStorage = defaultSessionStorage(),
} = {}) {
  if (!clerk) {
    clearPendingAndroidAuth(sessionStorage);
    syncAndroidClerkSignedInHint(false, storage);
    if (clerk === clerkInstance) notifyAndroidClerkListeners(null);
    return;
  }
  await clerk.signOut(() => {});
  clearPendingAndroidAuth(sessionStorage);
  syncAndroidClerkSignedInHint(false, storage);
  if (clerk === clerkInstance) notifyAndroidClerkListeners(null);
}

function promptClerkReverification(clerk) {
  return new Promise((resolve, reject) => {
    clerk.__internal_openReverification({
      afterVerification: resolve,
      afterVerificationCancelled: () => {
        const cancelErr = new Error('Verification cancelled. Your account was not deleted.');
        cancelErr.code = 'reverification_cancelled';
        reject(cancelErr);
      },
    });
  });
}

export async function deleteAndroidAccount({
  clerk = clerkInstance,
  storage = defaultLocalStorage(),
  sessionStorage = defaultSessionStorage(),
  onReverifyStart = null,
} = {}) {
  const user = clerk?.user;
  if (!user || (clerk === clerkInstance && deletedUserId && user.id === deletedUserId)) {
    throw new Error('You are not signed in.');
  }
  const targetUserId = String(user.id || '');
  try {
    await user.delete();
  } catch (err) {
    if (isClerkReverificationError(err)) {
      if (typeof clerk.__internal_openReverification !== 'function') {
        const reauthErr = new Error('For your security, please sign out and sign back in, then try deleting your account again.');
        reauthErr.code = 'session_reverification_required';
        throw reauthErr;
      }
      onReverifyStart?.();
      await promptClerkReverification(clerk);
      try {
        await user.delete();
      } catch (retryErr) {
        throw new Error(clerkErrorMessage(retryErr, 'Could not delete your account. Please try again.'));
      }
    } else {
      throw new Error(clerkErrorMessage(err, 'Could not delete your account. Please try again.'));
    }
  }
  if (clerk === clerkInstance && targetUserId) deletedUserId = targetUserId;
  clearPendingAndroidAuth(sessionStorage);
  syncAndroidClerkSignedInHint(false, storage);
  if (clerk?.session) {
    try {
      await clerk.signOut(() => {});
    } catch { /* session is already invalidated by user.delete() */ }
  }
  if (clerk === clerkInstance) notifyAndroidClerkListeners(null);
}
