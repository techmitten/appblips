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
  clerkErrorMessage,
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
