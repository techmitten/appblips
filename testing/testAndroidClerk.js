import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ANDROID_AUTH_RETURN_KEY,
  ANDROID_AUTH_RETURN_TTL_MS,
  isAndroidStudioPath,
  getAndroidSignInRedirectUrl,
  savePendingAndroidAuth,
  readPendingAndroidAuth,
  clearPendingAndroidAuth,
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
