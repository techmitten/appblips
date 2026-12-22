import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ANDROID_AUTH_RETURN_KEY,
  ANDROID_AUTH_RETURN_TTL_MS,
  ANDROID_CLERK_SIGNED_IN_HINT_KEY,
  isAndroidStudioPath,
  getAndroidSignInRedirectUrl,
  savePendingAndroidAuth,
  readPendingAndroidAuth,
  clearPendingAndroidAuth,
  summarizeAndroidClerkUser,
  syncAndroidClerkSignedInHint,
  hasAndroidClerkSessionHint,
  isClerkReverificationError,
  clerkErrorMessage,
  signOutAndroid,
  deleteAndroidAccount,
} from '../src/lib/androidClerk.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

test('isAndroidStudioPath matches /android and /android-studio variants', () => {
  assert.equal(isAndroidStudioPath('/android'), true);
  assert.equal(isAndroidStudioPath('/android/'), true);
  assert.equal(isAndroidStudioPath('/ANDROID-STUDIO/'), true);
  assert.equal(isAndroidStudioPath('/'), false);
  assert.equal(isAndroidStudioPath('/live-agent'), false);
  assert.equal(isAndroidStudioPath('/android-chrome-192x192.png'), false);
  assert.equal(isAndroidStudioPath(''), false);
});

test('getAndroidSignInRedirectUrl returns /android on web origins only', () => {
  assert.equal(
    getAndroidSignInRedirectUrl(
      { protocol: 'https:', origin: 'https://web.appblips.com' },
      { isDesktop: false, isCapacitor: false },
    ),
    'https://web.appblips.com/android',
  );
  assert.equal(
    getAndroidSignInRedirectUrl(
      { protocol: 'http:', origin: 'http://127.0.0.1:5175' },
      { isDesktop: false, isCapacitor: false },
    ),
    'http://127.0.0.1:5175/android',
  );
  assert.equal(
    getAndroidSignInRedirectUrl(
      { protocol: 'appblips:', origin: 'appblips://app' },
      { isDesktop: true, isCapacitor: false },
    ),
    '',
  );
  assert.equal(
    getAndroidSignInRedirectUrl(
      { protocol: 'https:', origin: 'https://localhost' },
      { isDesktop: false, isCapacitor: true },
    ),
    '',
  );
});

test('pending Android OAuth state round-trips, validates step, and expires', () => {
  const storage = createMemoryStorage();
  const t0 = 1_700_000_000_000;

  savePendingAndroidAuth({ step: 'preview', projectId: 'proj_123' }, storage, t0);
  assert.deepEqual(readPendingAndroidAuth(storage, t0 + 1000), {
    step: 'preview',
    projectId: 'proj_123',
  });

  // Expired entries are cleared and ignored.
  assert.equal(readPendingAndroidAuth(storage, t0 + ANDROID_AUTH_RETURN_TTL_MS + 1), null);
  assert.equal(storage.getItem(ANDROID_AUTH_RETURN_KEY), null);

  // Unknown steps fall back to 'build'.
  savePendingAndroidAuth({ step: 'bogus', projectId: null }, storage, t0);
  assert.deepEqual(readPendingAndroidAuth(storage, t0 + 50), {
    step: 'build',
    projectId: null,
  });

  // Clearing removes the stored entry.
  clearPendingAndroidAuth(storage);
  assert.equal(readPendingAndroidAuth(storage, t0 + 50), null);

  // Corrupt JSON is safely discarded.
  storage.setItem(ANDROID_AUTH_RETURN_KEY, '{not-json');
  assert.equal(readPendingAndroidAuth(storage, t0 + 50), null);
  assert.equal(storage.getItem(ANDROID_AUTH_RETURN_KEY), null);
});

test('summarizeAndroidClerkUser extracts profile, providers, dates, and deleteSelfEnabled', () => {
  assert.equal(summarizeAndroidClerkUser(null), null);

  const summary = summarizeAndroidClerkUser({
    id: 'user_123',
    fullName: 'Ada Lovelace',
    username: 'ada',
    primaryEmailAddress: { emailAddress: 'ada@example.com' },
    imageUrl: 'https://img.example.com/ada.png',
    verifiedExternalAccounts: [
      { provider: 'oauth_vercel', emailAddress: 'ada@vercel.example' },
      { provider: 'oauth_google', emailAddress: 'ada@example.com' },
      { provider: 'oauth_github', username: 'adalovelace' },
      { providerTitle: 'Google', emailAddress: 'dup@example.com' },
      { providerTitle: 'Vercel Account', emailAddress: 'dup@vercel.example' },
      // Clerk's real ExternalAccount has providerTitle() as a method.
      { provider: 'github', providerTitle() { return 'Github Account'; } },
    ],
    createdAt: new Date('2026-01-15T10:00:00.000Z'),
    lastSignInAt: '2026-02-01T12:30:00.000Z',
    deleteSelfEnabled: false,
  });

  assert.deepEqual(summary, {
    id: 'user_123',
    name: 'Ada Lovelace',
    fullName: 'Ada Lovelace',
    username: 'ada',
    email: 'ada@example.com',
    imageUrl: 'https://img.example.com/ada.png',
    providers: [
      { label: 'Google', email: 'ada@example.com', username: '' },
      { label: 'GitHub', email: '', username: 'adalovelace' },
    ],
    createdAt: '2026-01-15T10:00:00.000Z',
    lastSignInAt: '2026-02-01T12:30:00.000Z',
    deleteSelfEnabled: false,
  });

  const minimal = summarizeAndroidClerkUser({
    id: 'user_456',
    emailAddresses: [{ emailAddress: 'solo@example.com' }],
  });
  assert.equal(minimal.name, 'solo@example.com');
  assert.equal(minimal.deleteSelfEnabled, true);
  assert.deepEqual(minimal.providers, []);
});

test('signed-in session hint tracks storage flag and Clerk __client_uat cookie', () => {
  const storage = createMemoryStorage();
  assert.equal(hasAndroidClerkSessionHint(storage, ''), false);
  assert.equal(hasAndroidClerkSessionHint(storage, '__client_uat=0'), false);
  assert.equal(hasAndroidClerkSessionHint(storage, 'foo=bar; __client_uat=1700000000'), true);

  syncAndroidClerkSignedInHint(true, storage);
  assert.equal(storage.getItem(ANDROID_CLERK_SIGNED_IN_HINT_KEY), '1');
  assert.equal(hasAndroidClerkSessionHint(storage, ''), true);

  syncAndroidClerkSignedInHint(false, storage);
  assert.equal(storage.getItem(ANDROID_CLERK_SIGNED_IN_HINT_KEY), null);
  assert.equal(hasAndroidClerkSessionHint(storage, ''), false);
});

test('clerkErrorMessage prefers Clerk longMessage, then message, then fallback', () => {
  assert.equal(
    clerkErrorMessage({ errors: [{ longMessage: 'Please sign in again.', message: 'Step-up required' }] }),
    'Please sign in again.',
  );
  assert.equal(
    clerkErrorMessage({ errors: [{ message: 'Deletion failed' }] }),
    'Deletion failed',
  );
  assert.equal(clerkErrorMessage(new Error('Network error')), 'Network error');
  assert.equal(clerkErrorMessage({}, 'Fallback error'), 'Fallback error');
});

test('isClerkReverificationError detects session_reverification_required', () => {
  assert.equal(
    isClerkReverificationError({ errors: [{ code: 'session_reverification_required' }] }),
    true,
  );
  assert.equal(
    isClerkReverificationError({ errors: [{ code: 'some_other_error' }] }),
    false,
  );
  assert.equal(isClerkReverificationError(new Error('oops')), false);
});

test('deleteAndroidAccount handles missing user, success without navigation, and signOut errors', async () => {
  const storage = createMemoryStorage();
  const sessionStorage = createMemoryStorage();

  await assert.rejects(
    () => deleteAndroidAccount({ clerk: null, storage, sessionStorage }),
    /not signed in/i,
  );

  // Successful delete clears storage hints and passes a callback to signOut()
  // so Clerk does not force a full-page redirect.
  savePendingAndroidAuth({ step: 'publish', projectId: 'proj_1' }, sessionStorage);
  syncAndroidClerkSignedInHint(true, storage);
  let deletedCalls = 0;
  let signOutCallback = null;
  const fakeClerk = {
    user: {
      id: 'user_del_1',
      delete: async () => { deletedCalls += 1; },
    },
    session: { id: 'sess_1' },
    signOut: async (cb) => { signOutCallback = cb; },
  };
  await deleteAndroidAccount({ clerk: fakeClerk, storage, sessionStorage });
  assert.equal(deletedCalls, 1);
  assert.equal(typeof signOutCallback, 'function');
  assert.equal(storage.getItem(ANDROID_CLERK_SIGNED_IN_HINT_KEY), null);
  assert.equal(sessionStorage.getItem(ANDROID_AUTH_RETURN_KEY), null);

  // When signOut() throws after user.delete() succeeded, deletion still succeeds.
  syncAndroidClerkSignedInHint(true, storage);
  await deleteAndroidAccount({
    clerk: {
      user: { id: 'user_del_2', delete: async () => {} },
      session: { id: 'sess_2' },
      signOut: async () => { throw new Error('already invalidated'); },
    },
    storage,
    sessionStorage,
  });
  assert.equal(storage.getItem(ANDROID_CLERK_SIGNED_IN_HINT_KEY), null);
});

test('deleteAndroidAccount runs reverification and retries once, or fails cleanly if cancelled/unavailable', async () => {
  const storage = createMemoryStorage();
  const sessionStorage = createMemoryStorage();
  const reverErr = { errors: [{ code: 'session_reverification_required', longMessage: 'Step-up required.' }] };

  // Reverification succeeds -> retries delete() once and succeeds.
  let attempts = 0;
  let reverifyStarted = 0;
  await deleteAndroidAccount({
    clerk: {
      user: {
        id: 'user_rev_1',
        delete: async () => {
          attempts += 1;
          if (attempts === 1) throw reverErr;
        },
      },
      session: null,
      __internal_openReverification: ({ afterVerification }) => {
        afterVerification();
      },
    },
    storage,
    sessionStorage,
    onReverifyStart: () => { reverifyStarted += 1; },
  });
  assert.equal(reverifyStarted, 1);
  assert.equal(attempts, 2);

  // Reverification cancelled -> surfaces cancellation error without retrying.
  let cancelAttempts = 0;
  await assert.rejects(
    () => deleteAndroidAccount({
      clerk: {
        user: {
          id: 'user_rev_2',
          delete: async () => {
            cancelAttempts += 1;
            throw reverErr;
          },
        },
        session: null,
        __internal_openReverification: ({ afterVerificationCancelled }) => {
          afterVerificationCancelled();
        },
      },
      storage,
      sessionStorage,
    }),
    (err) => err.code === 'reverification_cancelled' && /cancelled/i.test(err.message),
  );
  assert.equal(cancelAttempts, 1);

  // No reverification UI available -> clear actionable sign-out/sign-in error.
  await assert.rejects(
    () => deleteAndroidAccount({
      clerk: {
        user: { id: 'user_rev_3', delete: async () => { throw reverErr; } },
        session: null,
      },
      storage,
      sessionStorage,
    }),
    (err) => err.code === 'session_reverification_required' && /sign out and sign back in/i.test(err.message),
  );
});

test('signOutAndroid keeps hints on failure and clears them on success without redirecting', async () => {
  const storage = createMemoryStorage();
  const sessionStorage = createMemoryStorage();
  savePendingAndroidAuth({ step: 'preview', projectId: 'proj_2' }, sessionStorage);
  syncAndroidClerkSignedInHint(true, storage);

  await assert.rejects(
    () => signOutAndroid({
      clerk: { signOut: async () => { throw new Error('offline'); } },
      storage,
      sessionStorage,
    }),
    /offline/,
  );
  assert.equal(storage.getItem(ANDROID_CLERK_SIGNED_IN_HINT_KEY), '1');
  assert.notEqual(sessionStorage.getItem(ANDROID_AUTH_RETURN_KEY), null);

  let signOutCallback = null;
  await signOutAndroid({
    clerk: { signOut: async (cb) => { signOutCallback = cb; } },
    storage,
    sessionStorage,
  });
  assert.equal(typeof signOutCallback, 'function');
  assert.equal(storage.getItem(ANDROID_CLERK_SIGNED_IN_HINT_KEY), null);
  assert.equal(sessionStorage.getItem(ANDROID_AUTH_RETURN_KEY), null);
});
