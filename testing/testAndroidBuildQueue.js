// build-server/lib/jobs.js + api.js: the build queue (strictly one build at a
// time, uploads overlapping the next build, restart recovery, cap, cancel)
// and the HTTP API in front of it. Docker and R2 are faked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdtemp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { createJobManager, UserError } from '../build-server/lib/jobs.js';
import { createApi, checkBearer } from '../build-server/lib/api.js';
import { EventEmitter } from 'node:events';
import { cleanLogLine, createDockerRunner, dockerRun, userErrorFrom, warningsFromReport } from '../build-server/lib/runner.js';
import { zipEntries } from '../build-server/lib/zip.js';

const SECRET = 's'.repeat(40);
const META = { kind: 'html', appName: 'Test App', packageId: 'com.me.test', versionCode: 1, versionName: '1.0', outputs: ['apk'], bundleCdn: true, iconBackground: null };
const SIGNING = { keyAlias: 'upload', storePassword: 'hunter2hunter2', keyPassword: 'hunter2hunter2' };
const FILES = { project: Buffer.from('PK\x03\x04zip'), icon: Buffer.from('png'), keystore: Buffer.alloc(200) };

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 3000) {
  const end = Date.now() + ms;
  while (!(await fn())) {
    if (Date.now() > end) throw new Error('timed out waiting');
    await tick();
  }
}

// A runner whose builds finish when the test says so.
function fakeRunner() {
  const events = [];
  const gates = new Map();
  const early = new Map();
  let active = 0;
  let maxActive = 0;
  const runner = {
    events,
    get maxActive() { return maxActive; },
    release(id, outcome = 'ok') {
      if (gates.has(id)) gates.get(id)(outcome);
      else early.set(id, outcome);
    },
    async runJob({ id, workDir, secretDir, setStage, onLogTail }) {
      active++;
      maxActive = Math.max(maxActive, active);
      events.push(`start ${id}`);
      assert.ok(existsSync(path.join(secretDir, 'keystore')), 'secrets are there during the build');
      await setStage('web');
      onLogTail(['line 1']);
      const outcome = early.has(id) ? early.get(id) : await new Promise((r) => gates.set(id, r));
      active--;
      events.push(`end ${id}`);
      if (outcome === 'fail') throw new UserError('npm run build failed.');
      if (outcome === 'crash') throw new Error('docker exploded');
      await mkdir(path.join(workDir, 'signed'), { recursive: true });
      const file = path.join(workDir, 'signed/app.apk');
      await writeFile(file, 'APK!');
      return { artifacts: [{ type: 'apk', path: file }], warnings: ['Needs internet: x'] };
    },
    async cancel(id) { runner.release(id, 'cancelled'); },
  };
  return runner;
}

function fakeStorage() {
  const gates = new Map();
  const early = new Set();
  const uploaded = [];
  return {
    uploaded,
    release(id) {
      if (gates.has(id)) gates.get(id)();
      else early.add(id);
    },
    async upload({ job, artifact, onProgress }) {
      onProgress(2);
      if (!early.has(job.id)) await new Promise((r) => gates.set(job.id, r));
      onProgress(artifact.size);
      uploaded.push(job.id);
      return { r2Key: `builds/${job.id}/test-app-1.0.${artifact.type}` };
    },
  };
}

async function setup(t, opts = {}) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'jobs-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const runner = opts.runner || fakeRunner();
  const storage = opts.storage || fakeStorage();
  const make = (r = runner, s = storage) => createJobManager({ dataDir: path.join(dir, 'data'), secretsDir: path.join(dir, 'secrets'), runner: r, storage: s, maxQueue: opts.maxQueue || 20, uploadRetryBaseMs: 1 });
  const jobs = make();
  await jobs.init();
  return { dir, jobs, runner, storage, make };
}

test('builds run one at a time, in order; uploads overlap the next build', async (t) => {
  const { jobs, runner, storage, dir } = await setup(t);
  const a = await jobs.submit({ meta: META, signing: SIGNING, files: FILES });
  const b = await jobs.submit({ meta: META, signing: SIGNING, files: FILES });
  assert.equal(jobs.get(b.jobId).position, 1);
  await until(() => runner.events.length === 1);
  assert.equal(jobs.get(a.jobId).status, 'web');
  assert.deepEqual(jobs.get(a.jobId).logTail, ['line 1']);

  runner.release(a.jobId);
  await until(() => runner.events.includes(`start ${b.jobId}`));
  // a is uploading while b builds.
  assert.equal(jobs.get(a.jobId).status, 'uploading');
  assert.equal(jobs.get(a.jobId).upload.totalBytes, 4);
  assert.equal(jobs.get(a.jobId).upload.sentBytes, 2);
  assert.ok(!existsSync(path.join(dir, 'secrets', a.jobId)), 'secrets wiped right after signing');

  storage.release(a.jobId);
  await until(() => jobs.get(a.jobId).status === 'done');
  const done = jobs.get(a.jobId);
  assert.equal(done.artifacts[0].r2Key, `builds/${a.jobId}/test-app-1.0.apk`);
  assert.equal(done.artifacts[0].sha256, createHash('sha256').update('APK!').digest('hex'));
  assert.equal(done.artifacts[0].file, undefined, 'no server paths in the public view');
  assert.deepEqual(done.warnings, ['Needs internet: x']);
  assert.ok(!existsSync(path.join(dir, 'data/work', a.jobId)), 'work folder removed after upload');

  runner.release(b.jobId);
  storage.release(b.jobId);
  await until(() => jobs.get(b.jobId).status === 'done');
  assert.equal(runner.maxActive, 1);
  assert.deepEqual(runner.events, [`start ${a.jobId}`, `end ${a.jobId}`, `start ${b.jobId}`, `end ${b.jobId}`]);
});

test('a failed build reports the step’s message; a crash gets a generic one; both clean up', async (t) => {
  const { jobs, runner, dir } = await setup(t);
  const a = await jobs.submit({ meta: META, signing: SIGNING, files: FILES });
  const b = await jobs.submit({ meta: META, signing: SIGNING, files: FILES });
  await until(() => runner.events.length === 1);
  runner.release(a.jobId, 'fail');
  await until(() => runner.events.length === 3);
  runner.release(b.jobId, 'crash');
  await until(() => jobs.get(b.jobId).status === 'failed');
  assert.equal(jobs.get(a.jobId).error, 'npm run build failed.');
  assert.match(jobs.get(b.jobId).error, /problem on the build server/);
  assert.deepEqual(await readdir(path.join(dir, 'secrets')), []);
  assert.deepEqual(await readdir(path.join(dir, 'data/work')), []);
});

test('the queue is capped', async (t) => {
  const { jobs } = await setup(t, { maxQueue: 2 });
  await jobs.submit({ meta: META, signing: SIGNING, files: FILES });
  await jobs.submit({ meta: META, signing: SIGNING, files: FILES });
  await assert.rejects(jobs.submit({ meta: META, signing: SIGNING, files: FILES }), { code: 'QUEUE_FULL' });
});

test('cancel: a queued job at once, a running one by stopping its container; not after the build', async (t) => {
  const { jobs, runner, storage } = await setup(t);
  const a = await jobs.submit({ meta: META, signing: SIGNING, files: FILES });
  const b = await jobs.submit({ meta: META, signing: SIGNING, files: FILES });
  await until(() => runner.events.length === 1);
  assert.equal((await jobs.cancel(b.jobId)).status, 'cancelled');
  await jobs.cancel(a.jobId);
  await until(() => jobs.get(a.jobId).status === 'cancelled');
  assert.equal(jobs.get(a.jobId).error, null);
  assert.equal(await jobs.cancel('00000000-0000-0000-0000-000000000000'), null);

  const c = await jobs.submit({ meta: META, signing: SIGNING, files: FILES });
  await until(() => runner.events.includes(`start ${c.jobId}`));
  runner.release(c.jobId);
  await until(() => jobs.get(c.jobId).status === 'uploading');
  await assert.rejects(jobs.cancel(c.jobId), { code: 'CONFLICT' });
  storage.release(c.jobId);
  await until(() => jobs.get(c.jobId).status === 'done');
});

test('restart: an interrupted build is retried once, then fails; an upload resumes', async (t) => {
  const { jobs, runner, storage, make } = await setup(t);
  const a = await jobs.submit({ meta: META, signing: SIGNING, files: FILES });
  await until(() => runner.events.length === 1);
  jobs.stop(); // the process "dies" mid-build (the old runner never finishes)

  const runner2 = fakeRunner();
  const jobs2 = make(runner2, storage);
  await jobs2.init();
  await until(() => runner2.events.length === 1);
  assert.equal(jobs2.get(a.jobId).status, 'web', 'requeued and started again');
  jobs2.stop(); // dies again: that was the second attempt

  const runner3 = fakeRunner();
  const jobs3 = make(runner3, storage);
  await jobs3.init();
  assert.equal(jobs3.get(a.jobId).status, 'failed');
  assert.match(jobs3.get(a.jobId).error, /interrupted/);
  assert.equal(runner3.events.length, 0);

  // An upload cut off by a restart carries on in the next process.
  const b = await jobs3.submit({ meta: META, signing: SIGNING, files: FILES });
  await until(() => runner3.events.length === 1);
  runner3.release(b.jobId);
  await until(() => jobs3.get(b.jobId).status === 'uploading');
  jobs3.stop();
  const storage4 = fakeStorage();
  const jobs4 = make(fakeRunner(), storage4);
  await jobs4.init();
  await tick(20);
  storage4.release(b.jobId);
  await until(() => jobs4.get(b.jobId).status === 'done');
  assert.deepEqual(storage4.uploaded, [b.jobId]);
});

test('an upload that keeps failing ends the job as failed', async (t) => {
  const storage = { async upload() { throw new Error('R2 down'); } };
  const { jobs, runner } = await setup(t, { storage });
  const a = await jobs.submit({ meta: META, signing: SIGNING, files: FILES });
  await until(() => runner.events.length === 1);
  runner.release(a.jobId);
  await until(() => jobs.get(a.jobId).status === 'failed');
  assert.match(jobs.get(a.jobId).error, /couldn’t be uploaded/);
});

test('prune drops finished records after 7 days and orphan folders', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'jobs-prune-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  let clock = Date.parse('2026-12-01T00:00:00Z');
  const runner = fakeRunner();
  const jobs = createJobManager({ dataDir: dir, secretsDir: path.join(dir, 'sec'), runner, storage: fakeStorage(), now: () => clock });
  await jobs.init();
  const a = await jobs.submit({ meta: META, signing: SIGNING, files: FILES });
  await jobs.cancel(a.jobId);
  await until(() => jobs.get(a.jobId).status === 'cancelled');
  await mkdir(path.join(dir, 'work', 'orphan'), { recursive: true });
  clock += 6 * 24 * 3600 * 1000;
  await jobs.prune();
  assert.ok(jobs.get(a.jobId));
  assert.ok(!existsSync(path.join(dir, 'work', 'orphan')));
  clock += 2 * 24 * 3600 * 1000;
  await jobs.prune();
  assert.equal(jobs.get(a.jobId), null);
  assert.deepEqual(await readdir(path.join(dir, 'jobs')), []);
});

// ---- API ----

function apiFor(jobs, extra = {}) {
  return createApi({ secret: SECRET, jobs, dataDir: os.tmpdir(), generateKeystore: async ({ commonName }) => ({ keystore: 'QUJD', commonName }), ...extra });
}
const auth = { authorization: `Bearer ${SECRET}` };
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);

function jobForm(overrides = {}) {
  const form = new FormData();
  form.set('meta', JSON.stringify(overrides.meta || { appName: 'Test App', packageId: 'com.me.test' }));
  form.set('signing', JSON.stringify(overrides.signing || SIGNING));
  form.set('project', new Blob([overrides.project || zipEntries([{ name: 'index.html', data: Buffer.from('<h1>hi</h1>') }])]), 'p.zip');
  form.set('icon', new Blob([overrides.icon || PNG]), 'icon.png');
  form.set('keystore', new Blob([overrides.keystore || Buffer.alloc(2000, 1)]), 'ks');
  return form;
}

test('API: every route needs the bearer secret', async (t) => {
  const { jobs } = await setup(t);
  const handle = apiFor(jobs);
  for (const [method, p] of [['GET', '/v1/health'], ['POST', '/v1/jobs'], ['POST', '/v1/keystores'], ['GET', '/v1/jobs/00000000-0000-0000-0000-000000000000']]) {
    assert.equal((await handle(new Request(`http://x${p}`, { method }))).status, 401, p);
    assert.equal((await handle(new Request(`http://x${p}`, { method, headers: { authorization: 'Bearer wrong' } }))).status, 401, p);
  }
  assert.equal(checkBearer(`Bearer ${SECRET}`, SECRET), true);
  assert.equal(checkBearer(SECRET, SECRET), false);
  assert.equal((await handle(new Request('http://x/other'))).status, 404);
});

test('API: submit, poll, cancel; health; keystores', async (t) => {
  const { jobs, runner } = await setup(t);
  const handle = apiFor(jobs, { imageVersion: 'v1' });
  const res = await handle(new Request('http://x/v1/jobs', { method: 'POST', headers: auth, body: jobForm() }));
  assert.equal(res.status, 202);
  const job = await res.json();
  assert.equal(job.status, 'queued');
  assert.deepEqual(job.meta.outputs, ['apk']);
  await until(() => runner.events.length === 1);

  const polled = await (await handle(new Request(`http://x/v1/jobs/${job.jobId}`, { headers: auth }))).json();
  assert.equal(polled.status, 'web');
  assert.equal(JSON.stringify(polled).includes('hunter2'), false, 'passwords never come back');

  const health = await (await handle(new Request('http://x/v1/health', { headers: auth }))).json();
  assert.equal(health.building, job.jobId);
  assert.equal(health.imageVersion, 'v1');
  assert.equal(typeof health.freeBytes, 'number');

  assert.equal((await handle(new Request(`http://x/v1/jobs/${job.jobId}`, { method: 'DELETE', headers: auth }))).status, 200);
  await until(() => jobs.get(job.jobId).status === 'cancelled');
  assert.equal((await handle(new Request(`http://x/v1/jobs/${job.jobId}`, { method: 'DELETE', headers: auth }))).status, 409);
  assert.equal((await handle(new Request('http://x/v1/jobs/00000000-0000-0000-0000-000000000000', { headers: auth }))).status, 404);

  const ks = await handle(new Request('http://x/v1/keystores', { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ commonName: 'My App' }) }));
  assert.equal(ks.status, 201);
  assert.deepEqual(await ks.json(), { keystore: 'QUJD', commonName: 'My App' });
});

test('API: bad uploads get per-field errors and nothing is queued', async (t) => {
  const { jobs } = await setup(t);
  const handle = apiFor(jobs);
  const res = await handle(new Request('http://x/v1/jobs', {
    method: 'POST',
    headers: auth,
    body: jobForm({ meta: { appName: '', packageId: 'bad' }, signing: { keyAlias: '' }, project: Buffer.from('not a zip'), icon: Buffer.from('GIF89a'), keystore: Buffer.alloc(10) }),
  }));
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.deepEqual(Object.keys(body.fields).sort(), ['appName', 'icon', 'keyAlias', 'keyPassword', 'keystore', 'packageId', 'project', 'storePassword']);
  assert.equal(jobs.stats().queued + (jobs.stats().building ? 1 : 0), 0);
  assert.equal((await handle(new Request('http://x/v1/jobs', { method: 'POST', headers: auth, body: 'x' }))).status, 400);
});

test('API: a full queue answers 503', async (t) => {
  const { jobs } = await setup(t, { maxQueue: 1 });
  const handle = apiFor(jobs);
  assert.equal((await handle(new Request('http://x/v1/jobs', { method: 'POST', headers: auth, body: jobForm() }))).status, 202);
  const res = await handle(new Request('http://x/v1/jobs', { method: 'POST', headers: auth, body: jobForm() }));
  assert.equal(res.status, 503);
  assert.match((await res.json()).error, /queue is full/);
});

// ---- runner helpers ----

test('log lines lose host paths and passwords', () => {
  const line = cleanLogLine('/srv/appblips-build/work/abc/src: bad password hunter2hunter2 at /run/appblips-build/abc/keystore', {
    workDir: '/srv/appblips-build/work/abc', secretDir: '/run/appblips-build/abc', secrets: ['hunter2hunter2'],
  });
  assert.equal(line, '/work/src: bad password *** at /secrets/keystore');
  assert.equal(cleanLogLine('x'.repeat(600)).length, 501);
  assert.equal(cleanLogLine('\u001b[32m✓ built in 713ms\u001b[39m'), '✓ built in 713ms');
});

test('user-facing errors come from the step’s ERROR: line, or a generic sentence', () => {
  assert.equal(userErrorFrom(['a', 'ERROR: npm run build failed.', 'b'], 'web', { code: 1 }), 'npm run build failed.');
  assert.match(userErrorFrom(['a'], 'android', { code: 137 }), /android step failed \(exit code 137\)/);
  assert.match(userErrorFrom([], 'web', { timedOut: true }), /took too long/);
  assert.match(userErrorFrom([], 'web', { diskExceeded: true }), /too much disk/);
});

test('the sandbox report becomes short warnings and can’t inject much', () => {
  assert.deepEqual(warningsFromReport(JSON.stringify({ kept: [{ url: 'https://unpkg.com/a', reason: 'HTTP 404' }], notes: ['Bundling failed.'] })), ['Needs internet: https://unpkg.com/a (HTTP 404)', 'Bundling failed.']);
  assert.deepEqual(warningsFromReport('not json'), []);
  assert.deepEqual(warningsFromReport(JSON.stringify({ kept: 'x' })), []);
  const many = warningsFromReport(JSON.stringify({ kept: Array.from({ length: 80 }, (_, i) => ({ url: `https://u/${i}`, reason: 'r'.repeat(500) })) }));
  assert.equal(many.length, 51);
  assert.ok(many[0].length < 200);
});

test('a work folder that can’t be removed doesn’t fail the job (removal falls back to the runner)', async (t) => {
  const runner = fakeRunner();
  const removed = [];
  // Simulate files owned by the builder user: a read-only folder inside the job's work folder.
  const origRun = runner.runJob;
  runner.runJob = async (args) => {
    const result = await origRun(args);
    const locked = path.join(args.workDir, 'web', 'locked');
    await mkdir(locked, { recursive: true });
    await writeFile(path.join(locked, 'f'), 'x');
    await chmod(locked, 0o555);
    return result;
  };
  runner.removeDir = async (dir) => {
    removed.push(dir);
    await chmod(path.join(dir, 'web', 'locked'), 0o755);
  };
  const { jobs, storage } = await setup(t, { runner });
  const a = await jobs.submit({ meta: META, signing: SIGNING, files: FILES });
  await until(() => runner.events.length === 1);
  runner.release(a.jobId);
  storage.release(a.jobId);
  await until(() => jobs.get(a.jobId).status === 'done');
  assert.equal(removed.length, 1);
});

// ---- docker runner (spawn faked) ----

function fakeSpawn({ psOutput = '', hang = false, exitCode = 0, lines = [] } = {}) {
  const calls = [];
  const running = new Map();
  const spawnImpl = (bin, args) => {
    calls.push(args.join(' '));
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    const done = (code) => setImmediate(() => child.emit('close', code));
    if (args[0] === 'run') {
      const name = args[args.indexOf('--name') + 1];
      running.set(name, done);
      setImmediate(() => { for (const l of lines) child.stdout.emit('data', Buffer.from(`${l}\n`)); if (!hang) done(exitCode); });
    } else if (args[0] === 'kill') {
      running.get(args[1])?.(137);
      done(0);
    } else if (args[0] === 'ps') {
      setImmediate(() => { child.stdout.emit('data', Buffer.from(psOutput)); done(0); });
    } else done(0);
    return child;
  };
  return { spawnImpl, calls };
}

test('dockerRun streams lines and stops a container at its time limit', async () => {
  const ok = fakeSpawn({ lines: ['hello', 'world'] });
  const seen = [];
  const r1 = await dockerRun({ name: 'abj-x-web', args: ['--network', 'none', 'img'], cmd: ['true'], timeoutMs: 1000, onLine: (l) => seen.push(l), spawnImpl: ok.spawnImpl });
  assert.deepEqual(r1, { code: 0, timedOut: false });
  assert.deepEqual(seen, ['hello', 'world']);
  assert.equal(ok.calls[0], 'run --rm --name abj-x-web --network none img true');

  const stuck = fakeSpawn({ hang: true });
  const r2 = await dockerRun({ name: 'abj-y-web', args: ['img'], cmd: ['sleep'], timeoutMs: 20, spawnImpl: stuck.spawnImpl });
  assert.deepEqual(r2, { code: 137, timedOut: true });
  assert.ok(stuck.calls.includes('kill abj-y-web'));
});

test('on startup, job containers left by an earlier process are force-removed', async () => {
  const fake = fakeSpawn({ psOutput: 'aaa\nbbb\n' });
  const runner = createDockerRunner({ image: 'img', spawnImpl: fake.spawnImpl });
  assert.equal(await runner.killOrphans(), 2);
  assert.deepEqual(fake.calls, ['ps -q --filter name=^abj-', 'rm -f aaa', 'rm -f bbb']);
});
