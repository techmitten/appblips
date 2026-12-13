// Lazy-loaded Clerk client for the Android studio only.
// Everything else in AppBlips stays account-free and never imports Clerk.

let clerkInstance = null;
let loadedKey = '';
let loadPromise = null;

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

export async function openAndroidSignIn(publishableKey) {
  const clerk = await loadAndroidClerk(publishableKey);
  clerk.openSignIn({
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
