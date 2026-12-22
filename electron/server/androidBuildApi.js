// /api/android-build/*: Android studio build gateway on the hosted Worker.
//
// Only the hosted app-blips Worker talks to the home build server
// (https://build.appblips.com, through Cloudflare Access + Tunnel). The build
// server holds no user identity, no keystores and no version numbers, so this
// handler owns:
// - Clerk JWT verification (Google + GitHub sign-in, Android studio only)
// - Per-user & per-visitor daily limits (AndroidBuildLimits Durable Object)
// - Keystore provisioning (POST /v1/keystores), AES-256-GCM encryption in D1
//   and off-box backup in ANDROID_KEYSTORES_R2
// - Per-app versionCode increments and packageId locking after first success
// - Job ownership checks on poll / cancel
// - Short-lived HMAC-signed download URLs served straight from ANDROID_BUILDS_R2
//
// Fetch + Web Crypto primitives only (no Node-only imports).

import { isForeignOrigin } from './chatProxy.js';
import { requireClerkUser } from './clerkAuth.js';
import { encryptKeystore, decryptKeystore, signDownloadToken, verifyDownloadToken } from './keystoreCrypto.js';
import { validateJobMeta, fileSlug } from '../../build-server/lib/meta.js';
import {
  DEFAULT_ANDROID_BUILDS_PER_USER_DAY,
  DEFAULT_ANDROID_BUILDS_PER_VISITOR_DAY,
} from '../../worker/androidBuildLimitsStore.js';

export const MAX_ANDROID_BUILD_BODY_BYTES = 60 * 1024 * 1024;
// Vite sends server-to-server requests to the Worker. The public web
// hostname can require an interactive Cloudflare challenge.
export const DEFAULT_ANDROID_BUILD_FORWARD_URL = 'https://app-blips.islandapps.workers.dev';

const DOWNLOAD_TOKEN_TTL_MS = 15 * 60 * 1000;
const ARTIFACT_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const TERMINAL_STATUSES = new Set(['done', 'failed', 'cancelled']);
const UPSTREAM_TIMEOUT_MS = 60_000;
const FORWARD_TIMEOUT_MS = 120_000;

const json = (status, body, extraHeaders = {}) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...extraHeaders },
});

const safeJsonParse = (text, fallback = null) => {
  if (!text) return fallback;
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
};

const base64ToBytes = (b64) => {
  const bin = atob(String(b64 || ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
};

const buildServerHeaders = (env, extra = {}) => {
  const headers = { ...extra };
  if (env?.ANDROID_BUILD_SECRET) headers.authorization = `Bearer ${env.ANDROID_BUILD_SECRET}`;
  if (env?.CF_ACCESS_CLIENT_ID) headers['CF-Access-Client-Id'] = env.CF_ACCESS_CLIENT_ID;
  if (env?.CF_ACCESS_CLIENT_SECRET) headers['CF-Access-Client-Secret'] = env.CF_ACCESS_CLIENT_SECRET;
  return headers;
};

const buildServerUrl = (env) => String(env?.ANDROID_BUILD_URL || '').trim().replace(/\/+$/, '');

const artifactContentType = (type) => (
  type === 'apk' ? 'application/vnd.android.package-archive' : 'application/octet-stream'
);

const artifactFileName = (r2Key, fallbackType) => {
  const last = String(r2Key || '').split('/').pop() || '';
  return last.replace(/[^A-Za-z0-9._-]/g, '') || `app.${fallbackType || 'apk'}`;
};

async function attachDownloadUrls(artifacts, env, { now }) {
  if (!Array.isArray(artifacts) || !artifacts.length || !env?.ANDROID_KEYSTORE_MASTER_KEY) return [];
  const exp = now() + DOWNLOAD_TOKEN_TTL_MS;
  return Promise.all(artifacts.map(async (art) => {
    const fileName = artifactFileName(art.r2Key, art.type);
    const contentType = artifactContentType(art.type);
    const canDownload = Boolean(art.r2Key) && art.uploaded !== false;
    const token = canDownload
      ? await signDownloadToken({ r2Key: art.r2Key, fileName, contentType, exp }, env.ANDROID_KEYSTORE_MASTER_KEY)
      : null;
    return {
      type: art.type,
      fileName,
      size: Number(art.size) || 0,
      sha256: art.sha256 || '',
      uploaded: art.uploaded !== false,
      downloadUrl: token ? `/api/android-build/download?token=${encodeURIComponent(token)}` : null,
    };
  }));
}

const BUILD_GONE_ERROR = 'The build server no longer has this build. Please start it again.';

// Asks the build server for a job D1 still has as unfinished and saves what it
// says. D1 rows only move forward when someone asks, so a build whose tab was
// closed, or one the build server has dropped (it answers 404), would otherwise
// show as running forever. Returns the fresh fields, or null when the build
// server could not be asked (the row is left as it was).
async function syncBuildRow(row, { db, env, fetchImpl, now }) {
  const base = buildServerUrl(env);
  if (!base) return null;
  let res;
  let data;
  try {
    res = await fetchImpl(`${base}/v1/jobs/${encodeURIComponent(row.job_id)}`, {
      method: 'GET',
      headers: buildServerHeaders(env, { accept: 'application/json' }),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    data = safeJsonParse(await res.text(), null);
  } catch (err) {
    console.error('[android-build] upstream poll failed:', err);
    return null;
  }

  const ts = now();
  let fresh;
  if (res.status === 404) {
    fresh = {
      status: 'failed',
      position: 0,
      upload: { sentBytes: 0, totalBytes: 0 },
      artifacts: safeJsonParse(row.artifacts_json, []),
      warnings: safeJsonParse(row.warnings_json, []),
      error: BUILD_GONE_ERROR,
      logTail: [],
    };
  } else if (res.ok && data) {
    fresh = {
      status: data.status || row.status,
      position: data.position ?? 0,
      upload: data.upload || { sentBytes: 0, totalBytes: 0 },
      artifacts: Array.isArray(data.artifacts) ? data.artifacts : safeJsonParse(row.artifacts_json, []),
      warnings: Array.isArray(data.warnings) ? data.warnings : safeJsonParse(row.warnings_json, []),
      error: data.error || null,
      logTail: Array.isArray(data.logTail) ? data.logTail : [],
    };
  } else {
    return null;
  }

  await db.prepare(
    `UPDATE android_builds
        SET status = ?, artifacts_json = ?, warnings_json = ?, error = ?, updated_at = ?
      WHERE job_id = ?`,
  ).bind(
    fresh.status,
    JSON.stringify(fresh.artifacts),
    JSON.stringify(fresh.warnings),
    fresh.error,
    ts,
    row.job_id,
  ).run();

  if (fresh.status === 'done') {
    await db.prepare('UPDATE android_apps SET locked = 1, updated_at = ? WHERE id = ? AND locked = 0')
      .bind(ts, row.app_id).run();
  }
  return { ...fresh, updatedAt: ts };
}

async function provisionKeystore(appName, env, fetchImpl) {
  const base = buildServerUrl(env);
  const res = await fetchImpl(`${base}/v1/keystores`, {
    method: 'POST',
    headers: buildServerHeaders(env, { 'content-type': 'application/json', accept: 'application/json' }),
    body: JSON.stringify({ commonName: appName }),
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
  const mitigated = res.headers?.get?.('cf-mitigated') || '';
  const data = safeJsonParse(await res.text(), null);
  if (!res.ok || !data?.keystore || !data?.storePassword) {
    console.error('[android-build] keystore provision failed:', { status: res.status, cfMitigated: mitigated || undefined, error: data?.error });
    if (mitigated === 'challenge') {
      throw new Error('The build server request was blocked by a Cloudflare challenge (disable Bot Fight Mode on the zone).');
    }
    throw new Error(data?.error || `Could not create a signing key (HTTP ${res.status}).`);
  }
  return data;
}

async function readAppKeystore(app, env, keystoresR2) {
  let ciphertext = app.keystore_ciphertext;
  let iv = app.keystore_iv;
  if ((!ciphertext || !iv) && app.keystore_backup_key && keystoresR2) {
    const obj = await keystoresR2.get(app.keystore_backup_key);
    if (obj) {
      const backup = safeJsonParse(await obj.text(), null);
      ciphertext = backup?.ciphertext || '';
      iv = backup?.iv || '';
    }
  }
  if (!ciphertext || !iv) return null;
  return decryptKeystore({ ciphertext, iv }, env.ANDROID_KEYSTORE_MASTER_KEY);
}

// Main handler for Cloudflare Worker (web.appblips.com).
export function createAndroidBuildApi({
  fetch: fetchImpl = globalThis.fetch,
  now = Date.now,
  verifyToken = null,
} = {}) {
  return async function handleAndroidBuildApi(request, env, {
    db = env?.DB,
    buildsR2 = env?.ANDROID_BUILDS_R2,
    keystoresR2 = env?.ANDROID_KEYSTORES_R2,
    allowBuild = null,
    visitor = '',
  } = {}) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '');
    const method = request.method;

    // 1. Public config endpoint (unauthenticated): tells the UI whether
    //    Android builds are enabled and which Clerk publishable key to load.
    if (path === '/api/android-build/config') {
      if (method !== 'GET') return json(405, { error: 'Method not allowed.' });
      const clerkPublishableKey = String(env?.CLERK_PUBLISHABLE_KEY || '').trim();
      const enabled = Boolean(
        buildServerUrl(env)
        && env?.ANDROID_BUILD_SECRET
        && env?.ANDROID_KEYSTORE_MASTER_KEY
        && clerkPublishableKey
        && db,
      );
      return json(200, {
        enabled,
        clerkPublishableKey,
        limits: {
          perUserDay: Number(env?.ANDROID_BUILDS_PER_USER_DAY) || DEFAULT_ANDROID_BUILDS_PER_USER_DAY,
          perVisitorDay: Number(env?.ANDROID_BUILDS_PER_VISITOR_DAY) || DEFAULT_ANDROID_BUILDS_PER_VISITOR_DAY,
        },
      });
    }

    // 2. Signed R2 artifact download (authenticated by short-lived HMAC token
    //    so browsers can download directly without custom headers).
    if (path === '/api/android-build/download') {
      if (method !== 'GET') return json(405, { error: 'Method not allowed.' });
      if (!env?.ANDROID_KEYSTORE_MASTER_KEY || !buildsR2) {
        return json(503, { error: 'Downloads are not configured on this server.' });
      }
      const token = url.searchParams.get('token') || '';
      const verified = await verifyDownloadToken(token, env.ANDROID_KEYSTORE_MASTER_KEY, { now });
      if (!verified) return json(403, { error: 'This download link has expired. Refresh to get a new link.' });
      const obj = await buildsR2.get(verified.r2Key);
      if (!obj) return json(404, { error: 'This build file is no longer available (builds are kept for 7 days).' });
      const headers = new Headers({
        'content-type': verified.contentType || 'application/octet-stream',
        'content-disposition': `attachment; filename="${artifactFileName(verified.fileName, 'apk')}"`,
        'cache-control': 'private, no-store',
      });
      if (typeof obj.size === 'number') headers.set('content-length', String(obj.size));
      return new Response(obj.body, { status: 200, headers });
    }

    // All remaining endpoints require a valid Clerk session JWT.
    if (!db) return json(503, { error: 'Android builds are not available right now.' });
    if (method !== 'GET' && isForeignOrigin(request, env)) {
      return json(403, { error: 'Requests from other sites are not allowed.' });
    }

    const user = await requireClerkUser(request, env, { fetch: fetchImpl, now, verifyToken });
    if (!user) return json(401, { error: 'Sign in with Google or GitHub to use Android Studio.' });
    const { userId } = user;

    // 3. List the signed-in user's apps and recent builds.
    if (path === '/api/android-build/apps') {
      if (method !== 'GET') return json(405, { error: 'Method not allowed.' });

      // Bring unfinished builds up to date first, so the list never shows a
      // build as running that the build server has finished or forgotten.
      const { results: unfinishedRows = [] } = await db.prepare(
        `SELECT job_id, app_id, status, artifacts_json, warnings_json
           FROM android_builds
          WHERE user_id = ? AND status NOT IN ('done', 'failed', 'cancelled')
          ORDER BY created_at DESC
          LIMIT 10`,
      ).bind(userId).all();
      await Promise.all(unfinishedRows.map((row) => syncBuildRow(row, { db, env, fetchImpl, now })));

      const { results: appRows = [] } = await db.prepare(
        `SELECT id, local_project_id, name, package_id, locked, next_version_code,
                keystore_sha1, keystore_sha256, keystore_ciphertext IS NOT NULL AS has_keystore,
                created_at, updated_at
           FROM android_apps
          WHERE user_id = ?
          ORDER BY updated_at DESC
          LIMIT 50`,
      ).bind(userId).all();

      const { results: buildRows = [] } = await db.prepare(
        `SELECT job_id, app_id, version_code, version_name, outputs, status,
                artifacts_json, warnings_json, error, created_at, updated_at
           FROM android_builds
          WHERE user_id = ?
          ORDER BY created_at DESC
          LIMIT 50`,
      ).bind(userId).all();

      const buildsByApp = new Map();
      const cutoff = now() - ARTIFACT_RETENTION_MS;
      for (const row of buildRows) {
        const rawArtifacts = safeJsonParse(row.artifacts_json, []);
        const expired = row.created_at < cutoff;
        const artifacts = row.status === 'done' && !expired
          ? await attachDownloadUrls(rawArtifacts, env, { now })
          : [];
        const entry = {
          jobId: row.job_id,
          appId: row.app_id,
          versionCode: Number(row.version_code) || 1,
          versionName: row.version_name,
          outputs: safeJsonParse(row.outputs, ['apk']),
          status: row.status,
          artifacts,
          expired,
          warnings: safeJsonParse(row.warnings_json, []),
          error: row.error || null,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        };
        const list = buildsByApp.get(row.app_id) || [];
        if (list.length < 10) list.push(entry);
        buildsByApp.set(row.app_id, list);
      }

      const apps = appRows.map((row) => ({
        id: row.id,
        localProjectId: row.local_project_id || null,
        name: row.name,
        packageId: row.package_id,
        locked: Boolean(row.locked),
        nextVersionCode: Number(row.next_version_code) || 1,
        hasKeystore: Boolean(row.has_keystore),
        keystoreSha1: row.keystore_sha1 || '',
        keystoreSha256: row.keystore_sha256 || '',
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        builds: buildsByApp.get(row.id) || [],
      }));
      return json(200, { apps });
    }

    // 4. Download an app's signing keystore + passwords.
    const keystoreMatch = path.match(/^\/api\/android-build\/apps\/([^/]+)\/keystore$/);
    if (keystoreMatch) {
      if (method !== 'GET') return json(405, { error: 'Method not allowed.' });
      if (!env?.ANDROID_KEYSTORE_MASTER_KEY) return json(503, { error: 'Keystore service is not configured.' });
      const appId = decodeURIComponent(keystoreMatch[1]);
      const app = await db.prepare(
        `SELECT id, user_id, name, package_id, keystore_ciphertext, keystore_iv, keystore_backup_key
           FROM android_apps
          WHERE id = ? AND user_id = ?`,
      ).bind(appId, userId).first();
      if (!app) return json(404, { error: 'App not found.' });
      const ks = await readAppKeystore(app, env, keystoresR2);
      if (!ks) return json(404, { error: 'No signing key has been created for this app yet.' });
      return json(200, {
        appId: app.id,
        appName: app.name,
        packageId: app.package_id,
        fileName: `${fileSlug(app.name)}-upload-keystore.p12`,
        keystoreBase64: ks.keystore,
        storeType: ks.storeType || 'PKCS12',
        keyAlias: ks.keyAlias || 'upload',
        storePassword: ks.storePassword,
        keyPassword: ks.keyPassword || ks.storePassword,
        sha1: ks.sha1 || '',
        sha256: ks.sha256 || '',
      });
    }

    // 5. Submit a new build job.
    if (path === '/api/android-build/jobs') {
      if (method !== 'POST') return json(405, { error: 'Method not allowed.' });
      const base = buildServerUrl(env);
      if (!base || !env?.ANDROID_BUILD_SECRET || !env?.ANDROID_KEYSTORE_MASTER_KEY) {
        return json(503, { error: 'The Android build service is not configured yet.' });
      }
      if (allowBuild) {
        const limit = await allowBuild(userId, visitor);
        if (!limit?.allowed) {
          const msg = limit?.reason === 'cooldown'
            ? `Please wait ${limit.retryAfterSeconds || 15} seconds before starting another build.`
            : limit?.reason === 'user_daily'
              ? 'You’ve reached your daily Android build limit. Try again tomorrow.'
              : 'Too many builds from this network today. Try again tomorrow.';
          return json(429, { error: msg, retryAfterSeconds: limit?.retryAfterSeconds || 60 });
        }
      }

      let form;
      try {
        form = await request.formData();
      } catch {
        return json(400, { error: 'Send the build as multipart/form-data.' });
      }

      const metaRaw = form.get('meta');
      const projectFile = form.get('project');
      const iconFile = form.get('icon');
      const requestedAppId = typeof form.get('appId') === 'string' ? form.get('appId').trim() : '';
      const localProjectId = typeof form.get('localProjectId') === 'string' ? form.get('localProjectId').trim() : null;
      const reuseVersionCode = Number(form.get('reuseVersionCode')) || 0;

      if (typeof metaRaw !== 'string') return json(400, { error: 'Missing build metadata.' });
      const parsedMeta = safeJsonParse(metaRaw, null);
      if (!parsedMeta) return json(400, { error: 'Invalid build metadata JSON.' });
      if (!projectFile || typeof projectFile === 'string') return json(400, { error: 'Missing project zip file.' });
      if (!iconFile || typeof iconFile === 'string') return json(400, { error: 'Missing app icon file.' });

      // Validate metadata with placeholder versionCode (we assign the real one from D1).
      const { meta, errors } = validateJobMeta({ ...parsedMeta, versionCode: 1 });
      if (Object.keys(errors).length) {
        return json(400, { error: Object.values(errors)[0], fields: errors });
      }

      const timestamp = now();
      let app = null;
      if (requestedAppId) {
        app = await db.prepare('SELECT * FROM android_apps WHERE id = ? AND user_id = ?')
          .bind(requestedAppId, userId).first();
        if (!app) return json(404, { error: 'App not found.' });
      } else {
        app = await db.prepare('SELECT * FROM android_apps WHERE user_id = ? AND package_id = ?')
          .bind(userId, meta.packageId).first();
      }

      if (app) {
        if (app.locked && app.package_id !== meta.packageId) {
          return json(400, {
            error: 'This app’s package ID is locked after its first successful build.',
            fields: { packageId: 'Package ID cannot be changed after the first successful build.' },
          });
        }
        if (!app.locked && app.package_id !== meta.packageId) {
          const conflict = await db.prepare(
            'SELECT id FROM android_apps WHERE user_id = ? AND package_id = ? AND id != ?',
          ).bind(userId, meta.packageId, app.id).first();
          if (conflict) {
            return json(400, {
              error: 'You already have another app with that package ID.',
              fields: { packageId: 'You already have another app with that package ID.' },
            });
          }
        }
        await db.prepare(
          'UPDATE android_apps SET name = ?, package_id = ?, local_project_id = COALESCE(?, local_project_id), updated_at = ? WHERE id = ?',
        ).bind(meta.appName, meta.packageId, localProjectId, timestamp, app.id).run();
        app = { ...app, name: meta.appName, package_id: meta.packageId };
      } else {
        const id = crypto.randomUUID();
        await db.prepare(
          `INSERT INTO android_apps (id, user_id, local_project_id, name, package_id, locked, next_version_code, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 0, 1, ?, ?)`,
        ).bind(id, userId, localProjectId, meta.appName, meta.packageId, timestamp, timestamp).run();
        app = {
          id,
          user_id: userId,
          local_project_id: localProjectId,
          name: meta.appName,
          package_id: meta.packageId,
          locked: 0,
          next_version_code: 1,
          keystore_ciphertext: null,
          keystore_iv: null,
          keystore_backup_key: null,
        };
      }

      // Provision & save encrypted keystore BEFORE the first build.
      let ks = null;
      let firstBuild = false;
      if (!app.keystore_ciphertext) {
        firstBuild = true;
        try {
          ks = await provisionKeystore(meta.appName, env, fetchImpl);
        } catch (err) {
          return json(502, { error: err?.message || 'The build server could not create a signing key.' });
        }
        const encrypted = await encryptKeystore(ks, env.ANDROID_KEYSTORE_MASTER_KEY);
        const backupKey = `keystores/${userId}/${app.id}.enc.json`;
        if (keystoresR2) {
          try {
            await keystoresR2.put(backupKey, JSON.stringify({
              appId: app.id,
              userId,
              packageId: app.package_id,
              ciphertext: encrypted.ciphertext,
              iv: encrypted.iv,
              sha1: ks.sha1 || '',
              sha256: ks.sha256 || '',
              createdAt: timestamp,
            }), { httpMetadata: { contentType: 'application/json' } });
          } catch (err) {
            console.error('[android-build] keystore R2 backup failed:', err);
            return json(503, { error: 'Could not back up the signing key. Please try again.' });
          }
        }
        await db.prepare(
          `UPDATE android_apps
              SET keystore_ciphertext = ?, keystore_iv = ?, keystore_sha1 = ?, keystore_sha256 = ?,
                  keystore_backup_key = ?, updated_at = ?
            WHERE id = ?`,
        ).bind(
          encrypted.ciphertext,
          encrypted.iv,
          ks.sha1 || '',
          ks.sha256 || '',
          keystoresR2 ? backupKey : null,
          timestamp,
          app.id,
        ).run();
      } else {
        ks = await readAppKeystore(app, env, keystoresR2);
        if (!ks) return json(500, { error: 'Signing key for this app could not be loaded.' });
      }

      // Assign versionCode: reuse only when explicitly requested for an AAB
      // matching an existing version; otherwise atomically advance next_version_code.
      let versionCode;
      const currentNext = Number(app.next_version_code) || 1;
      if (reuseVersionCode >= 1 && reuseVersionCode < currentNext && meta.outputs.length === 1 && meta.outputs[0] === 'aab') {
        versionCode = reuseVersionCode;
      } else {
        versionCode = currentNext;
        await db.prepare(
          'UPDATE android_apps SET next_version_code = next_version_code + 1, updated_at = ? WHERE id = ?',
        ).bind(timestamp, app.id).run();
      }

      const upstreamMeta = { ...meta, versionCode };
      const upstreamForm = new FormData();
      upstreamForm.set('meta', JSON.stringify(upstreamMeta));
      upstreamForm.set('project', projectFile, projectFile.name || 'project.zip');
      upstreamForm.set('icon', iconFile, iconFile.name || 'icon.png');
      upstreamForm.set('keystore', new Blob([base64ToBytes(ks.keystore)], { type: 'application/x-pkcs12' }), 'upload.p12');
      upstreamForm.set('signing', JSON.stringify({
        keyAlias: ks.keyAlias || 'upload',
        storePassword: ks.storePassword,
        keyPassword: ks.keyPassword || ks.storePassword,
      }));

      let upstreamRes;
      try {
        upstreamRes = await fetchImpl(`${base}/v1/jobs`, {
          method: 'POST',
          headers: buildServerHeaders(env, { accept: 'application/json' }),
          body: upstreamForm,
          signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        });
      } catch (err) {
        console.error('[android-build] upstream submit failed:', err);
        return json(502, { error: 'The build server could not be reached right now. Try again in a moment.' });
      }

      const mitigated = upstreamRes.headers?.get?.('cf-mitigated') || '';
      const upstreamData = safeJsonParse(await upstreamRes.text(), null);
      if (!upstreamRes.ok || !upstreamData?.jobId) {
        console.error('[android-build] upstream submit rejected:', { status: upstreamRes.status, cfMitigated: mitigated || undefined, error: upstreamData?.error });
        if (mitigated === 'challenge') {
          return json(502, { error: 'The build server request was blocked by a Cloudflare challenge (disable Bot Fight Mode on the zone).' });
        }
        const status = upstreamRes.status === 400 || upstreamRes.status === 503 ? upstreamRes.status : 502;
        return json(status, {
          error: upstreamData?.error || 'The build server could not start this build.',
          ...(upstreamData?.fields ? { fields: upstreamData.fields } : {}),
        });
      }

      await db.prepare(
        `INSERT INTO android_builds
           (job_id, app_id, user_id, version_code, version_name, outputs, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        upstreamData.jobId,
        app.id,
        userId,
        versionCode,
        upstreamMeta.versionName,
        JSON.stringify(upstreamMeta.outputs),
        upstreamData.status || 'queued',
        timestamp,
        timestamp,
      ).run();

      return json(202, {
        jobId: upstreamData.jobId,
        appId: app.id,
        packageId: app.package_id,
        versionCode,
        versionName: upstreamMeta.versionName,
        outputs: upstreamMeta.outputs,
        status: upstreamData.status || 'queued',
        position: upstreamData.position ?? 0,
        firstBuild,
      });
    }

    // 6. Poll or cancel a specific job (ownership enforced via D1).
    const jobMatch = path.match(/^\/api\/android-build\/jobs\/([^/]+)$/);
    if (jobMatch) {
      const jobId = decodeURIComponent(jobMatch[1]);
      const row = await db.prepare(
        `SELECT b.*, a.locked AS app_locked, a.package_id AS app_package_id, a.name AS app_name
           FROM android_builds b
           JOIN android_apps a ON a.id = b.app_id
          WHERE b.job_id = ? AND b.user_id = ?`,
      ).bind(jobId, userId).first();
      if (!row) return json(404, { error: 'Build job not found.' });

      if (method === 'DELETE') {
        const base = buildServerUrl(env);
        if (!base) return json(503, { error: 'The Android build service is not configured.' });
        const res = await fetchImpl(`${base}/v1/jobs/${encodeURIComponent(jobId)}`, {
          method: 'DELETE',
          headers: buildServerHeaders(env, { accept: 'application/json' }),
          signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        });
        const data = safeJsonParse(await res.text(), null);
        if (res.status === 409) return json(409, { error: data?.error || 'This build has already finished.' });
        if (!res.ok) return json(502, { error: data?.error || 'Could not cancel the build.' });
        await db.prepare('UPDATE android_builds SET status = ?, updated_at = ? WHERE job_id = ?')
          .bind('cancelled', now(), jobId).run();
        return json(200, { jobId, status: 'cancelled' });
      }

      if (method !== 'GET') return json(405, { error: 'Method not allowed.' });

      let status = row.status;
      let position = 0;
      let upload = { sentBytes: 0, totalBytes: 0 };
      let rawArtifacts = safeJsonParse(row.artifacts_json, []);
      let warnings = safeJsonParse(row.warnings_json, []);
      let error = row.error || null;
      let logTail = [];
      let packageIdLocked = Boolean(row.app_locked);

      if (!TERMINAL_STATUSES.has(status)) {
        const fresh = await syncBuildRow(row, { db, env, fetchImpl, now });
        if (fresh) {
          ({ status, position, upload, warnings, error, logTail } = fresh);
          rawArtifacts = fresh.artifacts;
          if (status === 'done') packageIdLocked = true;
        }
      }

      const expired = row.created_at < now() - ARTIFACT_RETENTION_MS;
      const artifacts = !expired ? await attachDownloadUrls(rawArtifacts, env, { now }) : [];

      return json(200, {
        jobId,
        appId: row.app_id,
        appName: row.app_name,
        packageId: row.app_package_id,
        packageIdLocked,
        versionCode: Number(row.version_code) || 1,
        versionName: row.version_name,
        outputs: safeJsonParse(row.outputs, ['apk']),
        status,
        position,
        upload,
        artifacts,
        expired,
        warnings,
        error,
        logTail,
        createdAt: row.created_at,
      });
    }

    return json(404, { error: 'Not found.' });
  };
}

const isLocalHostname = (hostname) => {
  const h = String(hostname || '').toLowerCase();
  return h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h === '::1';
};

// Forwarder for Vite dev middleware (and optionally other hosts later):
// Proxies /api/android-build/* to the deployed Worker or a local `wrangler dev`,
// preserving authorization and multipart bodies.
//
// Clerk production keys (pk_live_*) reject http://localhost with HTTP 400
// (origin_invalid). When Vite runs on localhost against the default production
// Worker and local .env provides a pk_test_* key, substitute that dev key on
// /config and handle verified dev sessions locally so sign-in works cleanly.
export function createAndroidBuildForwardApi({
  fetch: fetchImpl = globalThis.fetch,
  base = DEFAULT_ANDROID_BUILD_FORWARD_URL,
  verifyToken = null,
} = {}) {
  const origin = String(base || DEFAULT_ANDROID_BUILD_FORWARD_URL).replace(/\/+$/, '');
  const isDefaultProd = origin === DEFAULT_ANDROID_BUILD_FORWARD_URL;
  return async function handleAndroidBuildForwardApi(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '');
    if (!path.startsWith('/api/android-build')) return json(404, { error: 'Not found.' });
    if (request.method !== 'GET' && isForeignOrigin(request, env)) {
      return json(403, { error: 'Requests from other sites are not allowed.' });
    }

    const devPk = String(env?.CLERK_PUBLISHABLE_KEY || '').trim();
    const useLocalDevClerk = isDefaultProd && isLocalHostname(url.hostname) && devPk.startsWith('pk_test_');

    if (useLocalDevClerk && path !== '/api/android-build/config' && request.headers.get('authorization')) {
      const user = await requireClerkUser(request, env, { fetch: fetchImpl, verifyToken });
      if (user) {
        if (path === '/api/android-build/apps' && request.method === 'GET') {
          return json(200, { apps: [] });
        }
        return json(503, {
          error: 'Signed in with local dev Clerk. Live Android builds require web.appblips.com or a local Worker (APPBLIPS_ANDROID_BUILD_URL).',
        });
      }
    }

    const target = `${origin}${url.pathname}${url.search}`;
    const headers = new Headers();
    const auth = request.headers.get('authorization');
    if (auth) headers.set('authorization', auth);
    const ct = request.headers.get('content-type');
    if (ct) headers.set('content-type', ct);
    const accept = request.headers.get('accept');
    if (accept) headers.set('accept', accept);

    const timeout = AbortSignal.timeout(FORWARD_TIMEOUT_MS);
    const signal = request.signal && typeof AbortSignal.any === 'function'
      ? AbortSignal.any([request.signal, timeout])
      : timeout;

    const init = {
      method: request.method,
      headers,
      signal,
    };
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      init.body = await request.arrayBuffer();
    }

    try {
      const upstream = await fetchImpl(target, init);
      if (useLocalDevClerk && path === '/api/android-build/config' && request.method === 'GET' && upstream.ok) {
        const data = safeJsonParse(await upstream.text(), null);
        if (data && typeof data === 'object' && String(data.clerkPublishableKey || '').startsWith('pk_live_')) {
          return json(200, { ...data, clerkPublishableKey: devPk });
        }
        if (data && typeof data === 'object') return json(upstream.status, data);
      }
      const outHeaders = new Headers();
      for (const h of ['content-type', 'content-disposition', 'content-length', 'cache-control']) {
        const v = upstream.headers.get(h);
        if (v) outHeaders.set(h, v);
      }
      return new Response(upstream.body, { status: upstream.status, headers: outHeaders });
    } catch (err) {
      if (request.signal?.aborted) throw err;
      console.error('[android-build] forward failed:', err?.message || err);
      return json(502, { error: 'The Android build service could not be reached.' });
    }
  };
}

const SVIX_TOLERANCE_SEC = 5 * 60;

const readHeader = (headers, name) => {
  if (!headers) return '';
  if (typeof headers.get === 'function') return headers.get(name) || '';
  const target = name.toLowerCase();
  for (const [key, val] of Object.entries(headers)) {
    if (key.toLowerCase() === target) return String(val || '');
  }
  return '';
};

const timingSafeEqualBytes = (a, b) => {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
};

// Verifies a Clerk/Svix webhook HMAC-SHA256 signature using Web Crypto only.
export async function verifyClerkWebhookSignature({
  rawBody,
  headers,
  secret,
  now = Date.now,
} = {}) {
  const rawSecret = String(secret || '').trim();
  if (!rawSecret) return false;
  const svixId = readHeader(headers, 'svix-id').trim();
  const svixTimestamp = readHeader(headers, 'svix-timestamp').trim();
  const svixSignature = readHeader(headers, 'svix-signature').trim();
  if (!svixId || !svixTimestamp || !svixSignature) return false;
  if (!/^\d+$/.test(svixTimestamp)) return false;

  const tsSec = Number(svixTimestamp);
  const nowSec = Math.floor(now() / 1000);
  if (!Number.isFinite(tsSec) || Math.abs(nowSec - tsSec) > SVIX_TOLERANCE_SEC) return false;

  let keyBytes;
  try {
    const encoded = rawSecret.startsWith('whsec_') ? rawSecret.slice('whsec_'.length) : rawSecret;
    keyBytes = base64ToBytes(encoded);
  } catch {
    return false;
  }
  if (!keyBytes.length) return false;

  let expected;
  try {
    const key = await crypto.subtle.importKey(
      'raw',
      keyBytes,
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    );
    const payload = new TextEncoder().encode(`${svixId}.${svixTimestamp}.${String(rawBody ?? '')}`);
    expected = new Uint8Array(await crypto.subtle.sign('HMAC', key, payload));
  } catch {
    return false;
  }

  for (const entry of svixSignature.split(/\s+/)) {
    const comma = entry.indexOf(',');
    if (comma === -1) continue;
    const version = entry.slice(0, comma);
    const sigB64 = entry.slice(comma + 1);
    if (version !== 'v1' || !sigB64) continue;
    try {
      const provided = base64ToBytes(sigB64);
      if (timingSafeEqualBytes(provided, expected)) return true;
    } catch { /* ignore malformed signature entry */ }
  }
  return false;
}

// Deletes all App Publisher (Beta) data tied to a Clerk user across D1, R2,
// and (best-effort) unfinished build jobs on the home build server.
export async function deleteUserAndroidData({
  userId,
  db,
  buildsR2 = null,
  keystoresR2 = null,
  env = {},
  fetchImpl = globalThis.fetch,
} = {}) {
  const uid = String(userId || '').trim();
  if (!uid || !db) {
    return { appsDeleted: 0, buildsDeleted: 0, keystoresDeleted: 0, artifactsDeleted: 0, jobsCancelled: 0 };
  }

  const { results: buildRows = [] } = await db.prepare(
    'SELECT job_id, status, artifacts_json FROM android_builds WHERE user_id = ?',
  ).bind(uid).all();
  const { results: appRows = [] } = await db.prepare(
    'SELECT id, keystore_backup_key FROM android_apps WHERE user_id = ?',
  ).bind(uid).all();

  let jobsCancelled = 0;
  const base = buildServerUrl(env);
  if (base) {
    const activeRows = buildRows.filter((row) => row?.job_id && !TERMINAL_STATUSES.has(row.status));
    await Promise.all(activeRows.map(async (row) => {
      try {
        const res = await fetchImpl(`${base}/v1/jobs/${encodeURIComponent(row.job_id)}`, {
          method: 'DELETE',
          headers: buildServerHeaders(env, { accept: 'application/json' }),
          signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        });
        if (res.ok) jobsCancelled += 1;
      } catch (err) {
        console.warn('[clerk-webhook] could not cancel build job:', row.job_id, err?.message || err);
      }
    }));
  }

  // Delete child rows first to satisfy android_builds.app_id -> android_apps.id.
  await db.prepare('DELETE FROM android_builds WHERE user_id = ?').bind(uid).run();
  await db.prepare('DELETE FROM android_apps WHERE user_id = ?').bind(uid).run();

  const keystoreKeys = new Set();
  for (const app of appRows) {
    if (app?.keystore_backup_key) keystoreKeys.add(app.keystore_backup_key);
  }
  const artifactKeys = new Set();
  for (const build of buildRows) {
    const artifacts = safeJsonParse(build?.artifacts_json, []);
    if (!Array.isArray(artifacts)) continue;
    for (const art of artifacts) {
      if (art?.r2Key) artifactKeys.add(art.r2Key);
    }
  }

  let keystoresDeleted = 0;
  if (keystoresR2) {
    await Promise.all([...keystoreKeys].map(async (key) => {
      try {
        await keystoresR2.delete(key);
        keystoresDeleted += 1;
      } catch (err) {
        console.warn('[clerk-webhook] could not delete keystore backup:', key, err?.message || err);
      }
    }));
  }

  let artifactsDeleted = 0;
  if (buildsR2) {
    await Promise.all([...artifactKeys].map(async (key) => {
      try {
        await buildsR2.delete(key);
        artifactsDeleted += 1;
      } catch (err) {
        console.warn('[clerk-webhook] could not delete build artifact:', key, err?.message || err);
      }
    }));
  }

  return {
    appsDeleted: appRows.length,
    buildsDeleted: buildRows.length,
    keystoresDeleted,
    artifactsDeleted,
    jobsCancelled,
  };
}

// POST /api/webhooks/clerk — Svix-verified Clerk webhook handler that purges
// a deleted user's Android build records, encrypted keystore backups, and
// build artifacts when Clerk emits `user.deleted`.
export function createClerkWebhookApi({
  fetch: fetchImpl = globalThis.fetch,
  now = Date.now,
} = {}) {
  return async function handleClerkWebhookApi(request, env, {
    db = env?.DB,
    buildsR2 = env?.ANDROID_BUILDS_R2,
    keystoresR2 = env?.ANDROID_KEYSTORES_R2,
  } = {}) {
    if (request.method !== 'POST') return json(405, { error: 'Method not allowed.' });
    const secret = String(env?.CLERK_WEBHOOK_SECRET || '').trim();
    if (!secret) return json(503, { error: 'Clerk webhook is not configured.' });

    const rawBody = await request.text();
    const ok = await verifyClerkWebhookSignature({ rawBody, headers: request.headers, secret, now });
    if (!ok) return json(401, { error: 'Invalid webhook signature.' });

    const event = safeJsonParse(rawBody, null);
    if (!event || typeof event !== 'object') return json(400, { error: 'Invalid webhook payload.' });
    if (event.type !== 'user.deleted') return json(200, { ok: true, ignored: true });

    const userId = typeof event?.data?.id === 'string' ? event.data.id.trim() : '';
    if (!userId) return json(400, { error: 'Missing user ID in user.deleted event.' });
    if (!db) return json(503, { error: 'Database is not available.' });

    const summary = await deleteUserAndroidData({
      userId,
      db,
      buildsR2,
      keystoresR2,
      env,
      fetchImpl,
    });
    return json(200, { ok: true, ...summary });
  };
}
