// Browser API client for /api/android-build/* (hosted Worker on web.appblips.com).
import { getAndroidAuthToken } from './androidClerk.js';

async function parseResponse(res) {
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch { /* non-JSON error */ }
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status}).`);
    err.status = res.status;
    err.fields = data?.fields || null;
    err.retryAfterSeconds = data?.retryAfterSeconds || null;
    throw err;
  }
  return data;
}

async function authedFetch(url, options = {}) {
  const token = await getAndroidAuthToken();
  if (!token) {
    const err = new Error('Sign in with Google or GitHub to use App Publisher (Beta).');
    err.status = 401;
    throw err;
  }
  const headers = new Headers(options.headers || {});
  headers.set('authorization', `Bearer ${token}`);
  return fetch(url, { ...options, headers });
}

export async function fetchAndroidConfig() {
  const res = await fetch('/api/android-build/config', { headers: { accept: 'application/json' } });
  return parseResponse(res);
}

export async function listAndroidApps() {
  const res = await authedFetch('/api/android-build/apps', { headers: { accept: 'application/json' } });
  return parseResponse(res);
}

export async function submitAndroidBuild({
  meta,
  projectZip,
  projectFileName = 'project.zip',
  iconFile,
  appId = '',
  localProjectId = '',
  reuseVersionCode = 0,
}) {
  const form = new FormData();
  form.set('meta', JSON.stringify(meta));
  form.set('project', projectZip, projectFileName);
  form.set('icon', iconFile, iconFile.name || 'icon.png');
  if (appId) form.set('appId', appId);
  if (localProjectId) form.set('localProjectId', localProjectId);
  if (reuseVersionCode) form.set('reuseVersionCode', String(reuseVersionCode));
  const res = await authedFetch('/api/android-build/jobs', { method: 'POST', body: form });
  return parseResponse(res);
}

export async function pollAndroidJob(jobId) {
  const res = await authedFetch(`/api/android-build/jobs/${encodeURIComponent(jobId)}`, {
    headers: { accept: 'application/json' },
  });
  return parseResponse(res);
}

export async function cancelAndroidJob(jobId) {
  const res = await authedFetch(`/api/android-build/jobs/${encodeURIComponent(jobId)}`, {
    method: 'DELETE',
    headers: { accept: 'application/json' },
  });
  return parseResponse(res);
}

export async function fetchAndroidKeystore(appId) {
  const res = await authedFetch(`/api/android-build/apps/${encodeURIComponent(appId)}/keystore`, {
    headers: { accept: 'application/json' },
  });
  return parseResponse(res);
}
