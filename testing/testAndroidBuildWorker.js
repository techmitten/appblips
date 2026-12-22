import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

import { issuerFromPublishableKey, verifyClerkToken, clearClerkJwksCache } from '../electron/server/clerkAuth.js';
import { encryptKeystore, decryptKeystore, signDownloadToken, verifyDownloadToken } from '../electron/server/keystoreCrypto.js';
import {
  createAndroidBuildApi,
  createAndroidBuildForwardApi,
  createClerkWebhookApi,
  verifyClerkWebhookSignature,
} from '../electron/server/androidBuildApi.js';
import { createAndroidBuildLimitsStore } from '../worker/androidBuildLimitsStore.js';

const MASTER_KEY = Buffer.alloc(32, 7).toString('base64');
const TEST_PK = `pk_test_${Buffer.from('clerk.example.com$').toString('base64')}`;

test('the dev proxy forwards Android configuration and authenticated requests to the Worker', async () => {
  const requests = [];
  const forward = createAndroidBuildForwardApi({
    fetch: async (url, options) => {
      requests.push({ url, authorization: options.headers.get('authorization') });
      return Response.json({ enabled: true });
    },
  });

  const config = await forward(new Request('http://localhost:5175/api/android-build/config'));
  assert.deepEqual(await config.json(), { enabled: true });
  await forward(new Request('http://localhost:5175/api/android-build/apps', {
    headers: { authorization: 'Bearer test-session' },
  }));

  assert.deepEqual(requests, [
    { url: 'https://app-blips.islandapps.workers.dev/api/android-build/config', authorization: null },
    { url: 'https://app-blips.islandapps.workers.dev/api/android-build/apps', authorization: 'Bearer test-session' },
  ]);
});

test('the dev proxy swaps pk_live for local pk_test on localhost and handles dev sessions locally', async () => {
  const upstreamCalls = [];
  const livePk = `pk_live_${Buffer.from('clerk.appblips.com$').toString('base64')}`;
  const forward = createAndroidBuildForwardApi({
    fetch: async (url) => {
      upstreamCalls.push(url);
      return Response.json({ enabled: true, clerkPublishableKey: livePk, limits: { perUserDay: 10, perVisitorDay: 20 } });
    },
    verifyToken: async (token) => (token === 'dev-jwt' ? { userId: 'user_dev', sessionId: 'sess_dev' } : null),
  });
  const env = { CLERK_PUBLISHABLE_KEY: TEST_PK };

  const cfgRes = await forward(new Request('http://localhost:5173/api/android-build/config'), env);
  assert.equal(cfgRes.status, 200);
  assert.deepEqual(await cfgRes.json(), {
    enabled: true,
    clerkPublishableKey: TEST_PK,
    limits: { perUserDay: 10, perVisitorDay: 20 },
  });

  const appsRes = await forward(new Request('http://localhost:5173/api/android-build/apps', {
    headers: { authorization: 'Bearer dev-jwt' },
  }), env);
  assert.equal(appsRes.status, 200);
  assert.deepEqual(await appsRes.json(), { apps: [] });

  const jobRes = await forward(new Request('http://localhost:5173/api/android-build/jobs', {
    method: 'POST',
    headers: { authorization: 'Bearer dev-jwt' },
  }), env);
  assert.equal(jobRes.status, 503);

  // Only /config hit the production Worker; verified dev sessions did not 401 against prod.
  assert.deepEqual(upstreamCalls, ['https://app-blips.islandapps.workers.dev/api/android-build/config']);

  // Non-localhost hosts keep the production key untouched.
  const prodHostRes = await forward(new Request('https://web.appblips.com/api/android-build/config'), env);
  assert.equal((await prodHostRes.json()).clerkPublishableKey, livePk);
});

const b64url = (input) => Buffer.from(input).toString('base64')
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// Thin D1-compatible wrapper over node:sqlite for unit testing SQL queries
// against the real 0006_android_builds.sql migration.
function createTestD1() {
  const db = new DatabaseSync(':memory:');
  const migration = readFileSync(new URL('../worker/migrations/0006_android_builds.sql', import.meta.url), 'utf8');
  db.exec(migration);
  return {
    prepare(sql) {
      const stmt = db.prepare(sql);
      return {
        bind(...params) {
          return {
            async first() { return stmt.get(...params) ?? null; },
            async all() { return { results: stmt.all(...params) }; },
            async run() { return stmt.run(...params); },
          };
        },
        async first() { return stmt.get() ?? null; },
        async all() { return { results: stmt.all() }; },
        async run() { return stmt.run(); },
      };
    },
  };
}

function createFakeR2() {
  const objects = new Map();
  return {
    objects,
    async put(key, value) {
      const bytes = typeof value === 'string' ? Buffer.from(value, 'utf8') : Buffer.from(value);
      objects.set(key, bytes);
    },
    async get(key) {
      const bytes = objects.get(key);
      if (!bytes) return null;
      return {
        size: bytes.length,
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array(bytes));
            controller.close();
          },
        }),
        async text() { return bytes.toString('utf8'); },
      };
    },
  };
}

test('issuerFromPublishableKey decodes Clerk frontend API host', () => {
  assert.equal(issuerFromPublishableKey(TEST_PK), 'https://clerk.example.com');
  assert.equal(issuerFromPublishableKey('not-a-key'), '');
});

test('verifyClerkToken validates RS256 signature, issuer and expiry', async () => {
  clearClerkJwksCache();
  const keyPair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  );
  const publicJwk = { ...(await crypto.subtle.exportKey('jwk', keyPair.publicKey)), kid: 'kid-1', alg: 'RS256', use: 'sig' };
  const fakeFetch = async () => new Response(JSON.stringify({ keys: [publicJwk] }), { status: 200 });

  const signJwt = async (payload) => {
    const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'kid-1' }));
    const body = b64url(JSON.stringify(payload));
    const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keyPair.privateKey, new TextEncoder().encode(`${header}.${body}`)));
    return `${header}.${body}.${b64url(sig)}`;
  };

  const nowMs = 1_700_000_000_000;
  const nowSec = Math.floor(nowMs / 1000);
  const valid = await signJwt({ sub: 'user_123', iss: 'https://clerk.example.com', exp: nowSec + 300, nbf: nowSec - 10 });
  const verified = await verifyClerkToken(valid, { issuer: 'https://clerk.example.com', fetch: fakeFetch, now: () => nowMs });
  assert.equal(verified?.userId, 'user_123');

  const expired = await signJwt({ sub: 'user_123', iss: 'https://clerk.example.com', exp: nowSec - 60 });
  assert.equal(await verifyClerkToken(expired, { issuer: 'https://clerk.example.com', fetch: fakeFetch, now: () => nowMs }), null);

  const wrongIss = await signJwt({ sub: 'user_123', iss: 'https://other.example.com', exp: nowSec + 300 });
  assert.equal(await verifyClerkToken(wrongIss, { issuer: 'https://clerk.example.com', fetch: fakeFetch, now: () => nowMs }), null);
});

test('keystore AES-GCM encryption and download HMAC tokens round-trip', async () => {
  const payload = { keystore: 'AQID', storePassword: 'secret-password', keyAlias: 'upload' };
  const enc = await encryptKeystore(payload, MASTER_KEY);
  assert.notEqual(enc.ciphertext, JSON.stringify(payload));
  const dec = await decryptKeystore(enc, MASTER_KEY);
  assert.deepEqual(dec, payload);

  // Tampering fails decryption
  await assert.rejects(() => decryptKeystore({ ...enc, ciphertext: `A${enc.ciphertext.slice(1)}` }, MASTER_KEY));

  // Download token round-trip + expiry
  const nowMs = 1_700_000_000_000;
  const tok = await signDownloadToken({ r2Key: 'builds/j1/app.apk', fileName: 'app.apk', contentType: 'application/vnd.android.package-archive', exp: nowMs + 60_000 }, MASTER_KEY);
  const ok = await verifyDownloadToken(tok, MASTER_KEY, { now: () => nowMs });
  assert.equal(ok?.r2Key, 'builds/j1/app.apk');
  assert.equal(await verifyDownloadToken(tok, MASTER_KEY, { now: () => nowMs + 120_000 }), null);
  assert.equal(await verifyDownloadToken(`${tok}x`, MASTER_KEY, { now: () => nowMs }), null);
});

test('AndroidBuildLimits enforces cooldown, per-user daily cap and per-visitor daily cap', async () => {
  const mem = new Map();
  const storage = {
    async list() { return mem; },
    async put(k, v) { mem.set(k, v); },
    async delete(keys) { for (const k of keys) mem.delete(k); },
  };
  let clock = 1_700_000_000_000;
  const store = createAndroidBuildLimitsStore(storage, {
    now: () => clock,
    perUserDay: 2,
    perVisitorDay: 3,
    cooldownMs: 15_000,
  });

  assert.equal((await store.check({ userId: 'u1', visitor: 'v1' })).allowed, true);
  // Cooldown
  const cool = await store.check({ userId: 'u1', visitor: 'v1' });
  assert.equal(cool.allowed, false);
  assert.equal(cool.reason, 'cooldown');

  clock += 20_000;
  assert.equal((await store.check({ userId: 'u1', visitor: 'v1' })).allowed, true);

  // Per-user daily cap (2)
  clock += 20_000;
  const uCap = await store.check({ userId: 'u1', visitor: 'v1' });
  assert.equal(uCap.allowed, false);
  assert.equal(uCap.reason, 'user_daily');

  // Another user on same visitor IP hits visitor cap (3) on 4th total build
  assert.equal((await store.check({ userId: 'u2', visitor: 'v1' })).allowed, true);
  clock += 20_000;
  const vCap = await store.check({ userId: 'u2', visitor: 'v1' });
  assert.equal(vCap.allowed, false);
  assert.equal(vCap.reason, 'visitor_daily');

  // After 24h window resets
  clock += 86_400_001;
  assert.equal((await store.check({ userId: 'u1', visitor: 'v1' })).allowed, true);
});

test('createAndroidBuildApi handles keystore provisioning, ownership, locking, versionCode and R2 downloads', async () => {
  const db = createTestD1();
  const buildsR2 = createFakeR2();
  const keystoresR2 = createFakeR2();
  let clock = 1_700_000_000_000;
  let keystoreCalls = 0;
  let jobCounter = 0;
  const submittedMetas = [];

  const fakeBuildServerFetch = async (url, init) => {
    assert.equal(init.headers.authorization, 'Bearer test-build-secret');
    assert.equal(init.headers['CF-Access-Client-Id'], 'cf-id');
    assert.equal(init.headers['CF-Access-Client-Secret'], 'cf-secret');

    if (url.endsWith('/v1/keystores')) {
      keystoreCalls += 1;
      return new Response(JSON.stringify({
        keystore: Buffer.from('FAKE-PKCS12-BYTES').toString('base64'),
        storeType: 'PKCS12',
        storePassword: 'strong-random-password',
        keyAlias: 'upload',
        keyPassword: 'strong-random-password',
        sha1: 'AA:BB',
        sha256: 'CC:DD',
      }), { status: 201 });
    }
    if (url.endsWith('/v1/jobs') && init.method === 'POST') {
      jobCounter += 1;
      const meta = JSON.parse(init.body.get('meta'));
      submittedMetas.push(meta);
      return new Response(JSON.stringify({ jobId: `job-${jobCounter}`, status: 'queued', position: 0 }), { status: 202 });
    }
    if (url.includes('/v1/jobs/job-1') && init.method === 'GET') {
      return new Response(JSON.stringify({
        jobId: 'job-1',
        status: 'done',
        position: 0,
        upload: { sentBytes: 100, totalBytes: 100 },
        artifacts: [{ type: 'apk', r2Key: 'builds/job-1/tip-1.0.apk', size: 11, sha256: 'abc', uploaded: true }],
        warnings: [],
        error: null,
        logTail: ['ok'],
      }), { status: 200 });
    }
    return new Response(JSON.stringify({ error: 'unexpected' }), { status: 500 });
  };

  await buildsR2.put('builds/job-1/tip-1.0.apk', 'APK-CONTENT');

  const env = {
    ANDROID_BUILD_URL: 'https://build.appblips.com',
    ANDROID_BUILD_SECRET: 'test-build-secret',
    CF_ACCESS_CLIENT_ID: 'cf-id',
    CF_ACCESS_CLIENT_SECRET: 'cf-secret',
    ANDROID_KEYSTORE_MASTER_KEY: MASTER_KEY,
    CLERK_PUBLISHABLE_KEY: TEST_PK,
  };

  const api = createAndroidBuildApi({
    fetch: fakeBuildServerFetch,
    now: () => clock,
    verifyToken: async (tok) => (tok === 'tok-alice' ? { userId: 'user_alice' } : tok === 'tok-bob' ? { userId: 'user_bob' } : null),
  });

  const makeSubmitReq = (token, meta, extra = {}) => {
    const form = new FormData();
    form.set('meta', JSON.stringify(meta));
    form.set('project', new Blob(['PK'], { type: 'application/zip' }), 'project.zip');
    form.set('icon', new Blob(['PNG'], { type: 'image/png' }), 'icon.png');
    for (const [k, v] of Object.entries(extra)) form.set(k, String(v));
    return new Request('https://web.appblips.com/api/android-build/jobs', {
      method: 'POST',
      headers: token ? { authorization: `Bearer ${token}` } : {},
      body: form,
    });
  };

  // Config endpoint works unauthenticated
  const cfgRes = await api(new Request('https://web.appblips.com/api/android-build/config'), env, { db, buildsR2, keystoresR2 });
  assert.equal(cfgRes.status, 200);
  const cfg = await cfgRes.json();
  assert.equal(cfg.enabled, true);
  assert.equal(cfg.clerkPublishableKey, TEST_PK);

  // Unauthenticated submit rejected
  const unauthRes = await api(makeSubmitReq('', { appName: 'Tip', packageId: 'com.alice.tip' }), env, { db, buildsR2, keystoresR2 });
  assert.equal(unauthRes.status, 401);

  // First build by Alice provisions & backs up keystore
  const res1 = await api(
    makeSubmitReq('tok-alice', { kind: 'html', appName: 'Tip Splitter', packageId: 'com.alice.tip', outputs: ['apk'] }),
    env,
    { db, buildsR2, keystoresR2 },
  );
  assert.equal(res1.status, 202);
  const job1 = await res1.json();
  assert.equal(job1.firstBuild, true);
  assert.equal(job1.versionCode, 1);
  assert.equal(keystoreCalls, 1);
  assert.equal(keystoresR2.objects.size, 1);

  // Bob cannot poll Alice's job or read her keystore
  const bobPoll = await api(
    new Request(`https://web.appblips.com/api/android-build/jobs/${job1.jobId}`, { headers: { authorization: 'Bearer tok-bob' } }),
    env,
    { db, buildsR2, keystoresR2 },
  );
  assert.equal(bobPoll.status, 404);
  const bobKs = await api(
    new Request(`https://web.appblips.com/api/android-build/apps/${job1.appId}/keystore`, { headers: { authorization: 'Bearer tok-bob' } }),
    env,
    { db, buildsR2, keystoresR2 },
  );
  assert.equal(bobKs.status, 404);

  // Alice polls -> done -> locks packageId & returns signed R2 download URL
  const poll1 = await api(
    new Request(`https://web.appblips.com/api/android-build/jobs/${job1.jobId}`, { headers: { authorization: 'Bearer tok-alice' } }),
    env,
    { db, buildsR2, keystoresR2 },
  );
  assert.equal(poll1.status, 200);
  const polled = await poll1.json();
  assert.equal(polled.status, 'done');
  assert.equal(polled.packageIdLocked, true);
  assert.equal(polled.artifacts.length, 1);
  assert.ok(polled.artifacts[0].downloadUrl.startsWith('/api/android-build/download?token='));

  // Downloading via signed URL streams from R2
  const dlRes = await api(
    new Request(`https://web.appblips.com${polled.artifacts[0].downloadUrl}`),
    env,
    { db, buildsR2, keystoresR2 },
  );
  assert.equal(dlRes.status, 200);
  assert.equal(await dlRes.text(), 'APK-CONTENT');

  // Changing packageId on locked app is rejected
  const changePkgRes = await api(
    makeSubmitReq('tok-alice', { kind: 'html', appName: 'Tip Splitter', packageId: 'com.alice.other', outputs: ['apk'] }, { appId: job1.appId }),
    env,
    { db, buildsR2, keystoresR2 },
  );
  assert.equal(changePkgRes.status, 400);

  // Second build reuses keystore and increments versionCode to 2
  const res2 = await api(
    makeSubmitReq('tok-alice', { kind: 'html', appName: 'Tip Splitter', packageId: 'com.alice.tip', outputs: ['apk'] }, { appId: job1.appId }),
    env,
    { db, buildsR2, keystoresR2 },
  );
  assert.equal(res2.status, 202);
  const job2 = await res2.json();
  assert.equal(job2.firstBuild, false);
  assert.equal(job2.versionCode, 2);
  assert.equal(keystoreCalls, 1);

  // On-demand AAB build can reuse versionCode 2
  const res3 = await api(
    makeSubmitReq('tok-alice', { kind: 'html', appName: 'Tip Splitter', packageId: 'com.alice.tip', outputs: ['aab'] }, { appId: job1.appId, reuseVersionCode: 2 }),
    env,
    { db, buildsR2, keystoresR2 },
  );
  assert.equal(res3.status, 202);
  const job3 = await res3.json();
  assert.equal(job3.versionCode, 2);
  assert.deepEqual(submittedMetas[2].outputs, ['aab']);

  // Alice can download her keystore + password
  const ksRes = await api(
    new Request(`https://web.appblips.com/api/android-build/apps/${job1.appId}/keystore`, { headers: { authorization: 'Bearer tok-alice' } }),
    env,
    { db, buildsR2, keystoresR2 },
  );
  assert.equal(ksRes.status, 200);
  const ksData = await ksRes.json();
  assert.equal(ksData.storePassword, 'strong-random-password');
  assert.equal(ksData.keyAlias, 'upload');
  assert.equal(Buffer.from(ksData.keystoreBase64, 'base64').toString('utf8'), 'FAKE-PKCS12-BYTES');
});

test('the apps list settles builds the build server finished or no longer has', async () => {
  const db = createTestD1();
  const clock = 1_700_000_000_000;
  const upstreamGets = [];
  const env = {
    ANDROID_BUILD_URL: 'https://build.appblips.com',
    ANDROID_KEYSTORE_MASTER_KEY: MASTER_KEY,
    CLERK_PUBLISHABLE_KEY: TEST_PK,
  };
  const api = createAndroidBuildApi({
    now: () => clock,
    verifyToken: async (tok) => (tok === 'tok-alice' ? { userId: 'user_alice' } : null),
    fetch: async (url, init) => {
      upstreamGets.push(`${init.method} ${url}`);
      if (url.endsWith('/v1/jobs/job-gone')) return Response.json({ error: 'No such job.' }, { status: 404 });
      if (url.endsWith('/v1/jobs/job-finished')) {
        return Response.json({ status: 'done', artifacts: [{ type: 'apk', r2Key: 'builds/job-finished/a.apk', size: 1, uploaded: true }] });
      }
      if (url.endsWith('/v1/jobs/job-offline')) throw new Error('network down');
      return Response.json({ error: 'unexpected' }, { status: 500 });
    },
  });

  await db.prepare(
    `INSERT INTO android_apps (id, user_id, local_project_id, name, package_id, locked, next_version_code, created_at, updated_at)
     VALUES ('app-1', 'user_alice', NULL, 'Tip', 'com.alice.tip', 0, 4, ?, ?)`,
  ).bind(clock, clock).run();
  const insertBuild = (jobId, status, versionCode) => db.prepare(
    `INSERT INTO android_builds (job_id, app_id, user_id, version_code, version_name, outputs, status, created_at, updated_at)
     VALUES (?, 'app-1', 'user_alice', ?, '1.0', '["apk"]', ?, ?, ?)`,
  ).bind(jobId, versionCode, status, clock - versionCode, clock - versionCode).run();
  await insertBuild('job-done', 'done', 0);
  await insertBuild('job-gone', 'android', 1);
  await insertBuild('job-finished', 'queued', 2);
  await insertBuild('job-offline', 'web', 3);

  const res = await api(
    new Request('https://web.appblips.com/api/android-build/apps', { headers: { authorization: 'Bearer tok-alice' } }),
    env,
    { db },
  );
  assert.equal(res.status, 200);
  const { apps } = await res.json();
  const byJob = Object.fromEntries(apps[0].builds.map((b) => [b.jobId, b]));
  assert.equal(byJob['job-gone'].status, 'failed');
  assert.match(byJob['job-gone'].error, /no longer has this build/);
  assert.equal(byJob['job-finished'].status, 'done');
  assert.equal(byJob['job-finished'].artifacts.length, 1);
  assert.equal(byJob['job-offline'].status, 'web', 'an unreachable build server leaves the row alone');
  assert.equal(byJob['job-done'].status, 'done');
  assert.equal(apps[0].locked, true);
  assert.ok(!upstreamGets.some((u) => u.endsWith('/job-done')), 'finished builds are not re-asked');

  // Polling the forgotten job directly also reports it as failed.
  const poll = await api(
    new Request('https://web.appblips.com/api/android-build/jobs/job-gone', { headers: { authorization: 'Bearer tok-alice' } }),
    env,
    { db },
  );
  assert.equal((await poll.json()).status, 'failed');
});

async function signSvixWebhook({ id, timestamp, body, secret }) {
  const encoded = secret.startsWith('whsec_') ? secret.slice('whsec_'.length) : secret;
  const keyBytes = Buffer.from(encoded, 'base64');
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${timestamp}.${body}`));
  return `v1,${Buffer.from(sig).toString('base64')}`;
}

test('createClerkWebhookApi verifies Svix signatures and purges deleted user data', async () => {
  const db = createTestD1();
  const clock = 1_700_000_000_000;
  const nowSec = Math.floor(clock / 1000);
  const secret = `whsec_${Buffer.alloc(24, 9).toString('base64')}`;
  const deletedKeystores = [];
  const deletedArtifacts = [];
  const cancelledJobs = [];

  const keystoresR2 = { delete: async (key) => { deletedKeystores.push(key); } };
  const buildsR2 = { delete: async (key) => { deletedArtifacts.push(key); } };
  const env = {
    CLERK_WEBHOOK_SECRET: secret,
    ANDROID_BUILD_URL: 'https://build.appblips.com',
    ANDROID_BUILD_SECRET: 'build-secret',
  };
  const webhook = createClerkWebhookApi({
    now: () => clock,
    fetch: async (url, init) => {
      cancelledJobs.push(`${init.method} ${url}`);
      return Response.json({ ok: true });
    },
  });

  // Seed Alice (to be deleted) and Bob (must remain untouched).
  await db.prepare(
    `INSERT INTO android_apps (id, user_id, local_project_id, name, package_id, locked, next_version_code, keystore_backup_key, created_at, updated_at)
     VALUES ('app-a', 'user_alice', NULL, 'AliceApp', 'com.alice.app', 1, 2, 'keystores/user_alice/app-a.enc.json', ?, ?)`,
  ).bind(clock, clock).run();
  await db.prepare(
    `INSERT INTO android_apps (id, user_id, local_project_id, name, package_id, locked, next_version_code, keystore_backup_key, created_at, updated_at)
     VALUES ('app-b', 'user_bob', NULL, 'BobApp', 'com.bob.app', 1, 2, 'keystores/user_bob/app-b.enc.json', ?, ?)`,
  ).bind(clock, clock).run();
  await db.prepare(
    `INSERT INTO android_builds (job_id, app_id, user_id, version_code, version_name, outputs, status, artifacts_json, created_at, updated_at)
     VALUES ('job-a-done', 'app-a', 'user_alice', 1, '1.0', '["apk"]', 'done', ?, ?, ?)`,
  ).bind(JSON.stringify([{ type: 'apk', r2Key: 'builds/job-a-done/app.apk' }]), clock, clock).run();
  await db.prepare(
    `INSERT INTO android_builds (job_id, app_id, user_id, version_code, version_name, outputs, status, artifacts_json, created_at, updated_at)
     VALUES ('job-a-active', 'app-a', 'user_alice', 2, '1.1', '["apk"]', 'queued', NULL, ?, ?)`,
  ).bind(clock, clock).run();
  await db.prepare(
    `INSERT INTO android_builds (job_id, app_id, user_id, version_code, version_name, outputs, status, artifacts_json, created_at, updated_at)
     VALUES ('job-b-done', 'app-b', 'user_bob', 1, '1.0', '["apk"]', 'done', ?, ?, ?)`,
  ).bind(JSON.stringify([{ type: 'apk', r2Key: 'builds/job-b-done/app.apk' }]), clock, clock).run();

  const body = JSON.stringify({ type: 'user.deleted', data: { id: 'user_alice', deleted: true } });
  const validSig = await signSvixWebhook({ id: 'msg_1', timestamp: String(nowSec), body, secret });

  // Invalid signature is rejected.
  assert.equal(
    await verifyClerkWebhookSignature({
      rawBody: body,
      headers: { 'svix-id': 'msg_1', 'svix-timestamp': String(nowSec), 'svix-signature': 'v1,bad==' },
      secret,
      now: () => clock,
    }),
    false,
  );
  // Stale timestamp outside replay tolerance is rejected.
  const staleSig = await signSvixWebhook({ id: 'msg_1', timestamp: String(nowSec - 600), body, secret });
  assert.equal(
    await verifyClerkWebhookSignature({
      rawBody: body,
      headers: { 'svix-id': 'msg_1', 'svix-timestamp': String(nowSec - 600), 'svix-signature': staleSig },
      secret,
      now: () => clock,
    }),
    false,
  );

  // Unconfigured secret -> 503.
  const unconf = await webhook(
    new Request('https://web.appblips.com/api/webhooks/clerk', { method: 'POST', body }),
    {},
    { db, buildsR2, keystoresR2 },
  );
  assert.equal(unconf.status, 503);

  // Unrelated event type is accepted and ignored.
  const otherBody = JSON.stringify({ type: 'user.created', data: { id: 'user_charlie' } });
  const otherSig = await signSvixWebhook({ id: 'msg_2', timestamp: String(nowSec), body: otherBody, secret });
  const ignored = await webhook(
    new Request('https://web.appblips.com/api/webhooks/clerk', {
      method: 'POST',
      headers: { 'svix-id': 'msg_2', 'svix-timestamp': String(nowSec), 'svix-signature': otherSig },
      body: otherBody,
    }),
    env,
    { db, buildsR2, keystoresR2 },
  );
  assert.equal(ignored.status, 200);
  assert.equal((await ignored.json()).ignored, true);

  // Valid user.deleted purges Alice's D1 rows, R2 objects, and cancels active job.
  const res = await webhook(
    new Request('https://web.appblips.com/api/webhooks/clerk', {
      method: 'POST',
      headers: { 'svix-id': 'msg_1', 'svix-timestamp': String(nowSec), 'svix-signature': `v1,ignored ${validSig}` },
      body,
    }),
    env,
    { db, buildsR2, keystoresR2 },
  );
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {
    ok: true,
    appsDeleted: 1,
    buildsDeleted: 2,
    keystoresDeleted: 1,
    artifactsDeleted: 1,
    jobsCancelled: 1,
  });
  assert.deepEqual(deletedKeystores, ['keystores/user_alice/app-a.enc.json']);
  assert.deepEqual(deletedArtifacts, ['builds/job-a-done/app.apk']);
  assert.deepEqual(cancelledJobs, ['DELETE https://build.appblips.com/v1/jobs/job-a-active']);

  // Bob's data is untouched; Alice's is gone.
  const remainingApps = (await db.prepare('SELECT id, user_id FROM android_apps').all()).results;
  const remainingBuilds = (await db.prepare('SELECT job_id, user_id FROM android_builds').all()).results;
  assert.deepEqual(remainingApps.map((r) => r.user_id), ['user_bob']);
  assert.deepEqual(remainingBuilds.map((r) => r.user_id), ['user_bob']);
});
