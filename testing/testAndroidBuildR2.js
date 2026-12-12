// build-server/lib/r2.js: SigV4 signing (checked against AWS's published S3
// examples) and the multipart upload: parts, progress, per-part retry and
// resuming after a restart. R2 is faked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createR2Client, partCount, presignUrl, signRequest } from '../build-server/lib/r2.js';

const AWS = { accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', region: 'us-east-1', date: new Date('2013-05-24T00:00:00Z') };

test('header signing matches the AWS S3 "GET Object" example', () => {
  const h = signRequest({ ...AWS, method: 'GET', host: 'examplebucket.s3.amazonaws.com', path: '/test.txt', headers: { Range: 'bytes=0-9' } });
  assert.equal(h.authorization, 'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41');
  assert.equal(h['x-amz-date'], '20130524T000000Z');
  assert.equal(h.host, undefined, 'fetch sets Host itself');
});

test('presigned URLs match the AWS S3 query-string example', () => {
  const url = new URL(presignUrl({ ...AWS, host: 'examplebucket.s3.amazonaws.com', path: '/test.txt', expiresSeconds: 86400 }));
  assert.equal(url.searchParams.get('X-Amz-Signature'), 'aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404');
  assert.equal(url.searchParams.get('X-Amz-Credential'), 'AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request');
});

test('part maths', () => {
  assert.equal(partCount(0, 10), 1);
  assert.equal(partCount(10, 10), 1);
  assert.equal(partCount(11, 10), 2);
  assert.equal(partCount(25 * 1024 * 1024), 5);
});

function fakeR2({ failPart = new Map() } = {}) {
  const calls = [];
  const parts = new Map();
  let completed = null;
  const fetchImpl = async (url, init) => {
    const u = new URL(url);
    const q = u.searchParams;
    calls.push(`${init.method} ${q.has('uploads') ? 'create' : q.has('partNumber') ? `part${q.get('partNumber')}` : q.has('uploadId') ? 'complete' : '?'}`);
    assert.match(init.headers.authorization, /^AWS4-HMAC-SHA256 Credential=key\/\d{8}\/auto\/s3\/aws4_request/);
    assert.equal(u.host, 'acct.r2.cloudflarestorage.com');
    assert.equal(u.pathname, '/bucket/builds/j1/app-1.0.apk');
    if (q.has('uploads')) return new Response('<InitiateMultipartUploadResult><UploadId>up-1</UploadId></InitiateMultipartUploadResult>');
    if (q.has('partNumber')) {
      const n = Number(q.get('partNumber'));
      const left = failPart.get(n) || 0;
      if (left > 0) {
        failPart.set(n, left - 1);
        return new Response('<Error><Code>InternalError</Code></Error>', { status: 500 });
      }
      parts.set(n, Buffer.from(init.body));
      return new Response('', { headers: { etag: `"etag-${n}"` } });
    }
    if (q.has('uploadId') && init.method === 'POST') {
      completed = Buffer.from(init.body).toString();
      return new Response('<CompleteMultipartUploadResult/>');
    }
    return new Response('?', { status: 400 });
  };
  return { fetchImpl, calls, parts, get completed() { return completed; } };
}

async function tempFile(t, bytes) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'r2-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'app.apk');
  await writeFile(file, bytes);
  return file;
}

const client = (fetchImpl) => createR2Client({ accountId: 'acct', accessKeyId: 'key', secretAccessKey: 'secret', bucket: 'bucket', fetchImpl, retryDelayMs: 1 });

test('uploads in parts, reports progress after each, retries a failed part alone', async (t) => {
  const data = Buffer.from('abcdefghijklmnopqrstuvwxy'); // 25 bytes, parts of 10
  const file = await tempFile(t, data);
  const r2 = fakeR2({ failPart: new Map([[2, 1]]) });
  const progress = [];
  const states = [];
  await client(r2.fetchImpl).uploadFile({ key: 'builds/j1/app-1.0.apk', filePath: file, partSize: 10, onProgress: (s, total) => progress.push(`${s}/${total}`), onState: async (st) => states.push(st.parts.length) });
  assert.deepEqual(r2.calls, ['POST create', 'PUT part1', 'PUT part2', 'PUT part2', 'PUT part3', 'POST complete']);
  assert.deepEqual(progress, ['0/25', '10/25', '20/25', '25/25']);
  assert.deepEqual(states, [0, 1, 2, 3]);
  assert.equal(Buffer.concat([r2.parts.get(1), r2.parts.get(2), r2.parts.get(3)]).toString(), data.toString());
  assert.equal(r2.completed, '<CompleteMultipartUpload><Part><PartNumber>1</PartNumber><ETag>&quot;etag-1&quot;</ETag></Part><Part><PartNumber>2</PartNumber><ETag>&quot;etag-2&quot;</ETag></Part><Part><PartNumber>3</PartNumber><ETag>&quot;etag-3&quot;</ETag></Part></CompleteMultipartUpload>');
});

test('resumes from saved state: only the missing parts are sent', async (t) => {
  const file = await tempFile(t, Buffer.alloc(25, 1));
  const r2 = fakeR2();
  const state = { uploadId: 'up-1', parts: [{ partNumber: 1, etag: '"etag-1"' }, { partNumber: 2, etag: '"etag-2"' }] };
  const progress = [];
  await client(r2.fetchImpl).uploadFile({ key: 'builds/j1/app-1.0.apk', filePath: file, partSize: 10, state, onProgress: (s) => progress.push(s) });
  assert.deepEqual(r2.calls, ['PUT part3', 'POST complete']);
  assert.deepEqual(progress, [20, 25]);
});

test('gives up after 3 tries on a part, and does not retry a 403', async (t) => {
  const file = await tempFile(t, Buffer.alloc(5, 1));
  const r2 = fakeR2({ failPart: new Map([[1, 5]]) });
  await assert.rejects(client(r2.fetchImpl).uploadFile({ key: 'builds/j1/app-1.0.apk', filePath: file, partSize: 10 }), /500 InternalError/);
  assert.equal(r2.calls.filter((c) => c === 'PUT part1').length, 3);

  const denied = async () => new Response('<Error><Code>AccessDenied</Code></Error>', { status: 403 });
  let n = 0;
  await assert.rejects(client(async (...a) => { n++; return denied(...a); }).uploadFile({ key: 'builds/j1/app-1.0.apk', filePath: file }), /403 AccessDenied/);
  assert.equal(n, 1);
});
