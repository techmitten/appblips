// Lazy-loaded Clerk client for the Android studio only.
// Everything else in AppBlips stays account-free and never imports Clerk.

export const ANDROID_AUTH_RETURN_KEY = 'appblips-android-oauth-return';
export const ANDROID_AUTH_RETURN_TTL_MS = 15 * 60 * 1000;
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

function summarizeUser(user) {
  if (!user) return null;
  const email = user.primaryEmailAddress?.emailAddress
    || user.emailAddresses?.[0]?.emailAddress
    || '';
  const name = user.fullName || user.username || email || 'Signed-in user';
  return {
    id: user.id,
    name,
    email,
    imageUrl: user.imageUrl || '',
  };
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
    if (loadPromise === pending) clerkInstance = clerk;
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
  return summarizeUser(clerkInstance?.user || null);
}

export function subscribeAndroidClerk(listener) {
  const clerk = clerkInstance;
  if (!clerk) return () => {};
  return clerk.addListener(() => {
    if (clerkInstance === clerk) listener(summarizeUser(clerk.user || null));
  });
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
  if (!clerkInstance) return;
  await clerkInstance.signOut();
}
