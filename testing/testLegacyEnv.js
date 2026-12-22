// AICODEZERO_* settings from under the AI Code Zero name keep working.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withLegacyEnv } from '../electron/server/legacyEnv.js';

test('an old AICODEZERO_* name fills in the missing APPBLIPS_* one', () => {
  const env = withLegacyEnv({ AICODEZERO_ALLOWED_HOSTS: 'box.lan', OTHER: '1' });
  assert.equal(env.APPBLIPS_ALLOWED_HOSTS, 'box.lan');
  assert.equal(env.OTHER, '1');
});

test('the new name wins when both are set', () => {
  const env = withLegacyEnv({ AICODEZERO_DATA_DIR: '/old', APPBLIPS_DATA_DIR: '/new' });
  assert.equal(env.APPBLIPS_DATA_DIR, '/new');
});
