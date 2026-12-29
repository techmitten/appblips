// Project backup files: "Export all projects" / "Import projects…" in
// Settings → Data. Moves projects between copies (a browser and the desktop
// app, whose storage the browser cannot see), and doubles as a manual
// backup. Pure helpers, no React, so testing/testProjectBackup.js
// can load them in node.
//
// File shape: { format: 'aicodezero-backup', version: 1, exportedAt,
//               projects: [{ row, appData, images }] }
// where `row` is exactly a localStorage['orion-projects'] row, `appData` the
// generated app's storage map (lib/previewStorage.js), or null, and `images`
// (when it has any) the bytes of its My images and of a Document project's
// PDFs as { sha256: base64 }. The row
// only lists those by hash. Backups made before `images` existed don't have it.
//
// An imported file is treated as untrusted input: anything malformed is
// skipped (and counted), never half-applied.
import { validateFileName } from './pages.js';
import { normalizeGallery } from './galleryImages.js';
import { sha256Hex } from './hash.js';
import { base64ToBytes, bytesToBase64 } from './siteImages.js';
import { documentHashes } from './document/model.js';

export const BACKUP_FORMAT = 'aicodezero-backup';
// fixed AppBlips id: backups made under the AI Code Zero name still restore.
export const LEGACY_BACKUP_FORMAT = 'appblips-backup';
export const BACKUP_VERSION = 1;
export const MAX_BACKUP_PROJECTS = 1000;
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const MAX_NAME_LENGTH = 200;
const MAX_APP_DATA_CHARS = 2 * 1024 * 1024;
// All images in one backup. The file is one piece of text, which browsers cap
// at about 512 MB, and base64 adds a third.
const MAX_BACKUP_IMAGE_BYTES = 200 * 1024 * 1024;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

// React + Vite projects (no longer supported) kept their files in a blob
// store a JSON file can't carry, so they are left out of backups.
export const isBackupable = (row) => row?.data?.studioMode !== 'codebase';

export function buildBackup(rows, appDataFor, now = new Date()) {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    projects: rows.filter(isBackupable).map((row) => {
      const appData = appDataFor(row.id);
      return { row, appData: appData && Object.keys(appData).length ? appData : null };
    }),
  };
}

// The stored files a project needs: its images, and a Document project's PDFs.
const imageHashes = (row) => [...new Set([...normalizeGallery(row?.data?.images).map((image) => image.hash), ...documentHashes(row?.data?.document)])];

// Adds the bytes of every project's My images to a backup from buildBackup.
// loadBlobs(projectId, hashes) and bytesOf(hash) are blobStore.js's
// ensureBlobs and blobBytes. Returns { missing }: how many images could not be
// found or did not fit, so the user can be told.
export async function addBackupImages(backup, { loadBlobs, bytesOf }, { maxBytes = MAX_BACKUP_IMAGE_BYTES } = {}) {
  let total = 0;
  let missing = 0;
  for (const entry of backup.projects) {
    const hashes = imageHashes(entry.row);
    if (!hashes.length) continue;
    // One project's unreadable images must not stop the backup of the rest.
    try { await loadBlobs(entry.row.id, hashes); } catch { /* counted below */ }
    for (const hash of hashes) {
      const bytes = bytesOf(hash);
      if (!bytes || total + bytes.length > maxBytes) { missing += 1; continue; }
      total += bytes.length;
      (entry.images ??= {})[hash] = bytesToBase64(bytes);
    }
  }
  return { missing };
}

// The images of one parsed project, as Map(hash -> bytes) for putBlobs. Only
// ones its row lists, whose bytes match their hash.
export async function backupImageBytes({ row, images }) {
  const found = new Map();
  if (!isPlainObject(images)) return found;
  for (const hash of imageHashes(row)) {
    if (!Object.hasOwn(images, hash) || typeof images[hash] !== 'string') continue;
    let bytes;
    try { bytes = base64ToBytes(images[hash]); } catch { continue; }
    if (await sha256Hex(bytes) === hash) found.set(hash, bytes);
  }
  return found;
}

export const backupFileName = (now = new Date()) => `aicodezero-backup-${now.toISOString().slice(0, 10)}.json`;

const validVersion = (version) => {
  if (!isPlainObject(version)) return false;
  if (version.code != null && typeof version.code !== 'string') return false;
  if (version.files != null) {
    if (!isPlainObject(version.files)) return false;
    for (const [name, html] of Object.entries(version.files)) {
      if (!validateFileName(name) || typeof html !== 'string') return false;
    }
  }
  return true;
};

export function validateBackupRow(row) {
  if (!isPlainObject(row)) return false;
  if (typeof row.id !== 'string' || !ID_RE.test(row.id)) return false;
  if (typeof row.name !== 'string' || row.name.length > MAX_NAME_LENGTH) return false;
  if (row.updatedAt != null && (typeof row.updatedAt !== 'string' || Number.isNaN(Date.parse(row.updatedAt)))) return false;
  if (!isPlainObject(row.data)) return false;
  if (!isBackupable(row)) return false;
  const { versions } = row.data;
  if (versions != null && (!Array.isArray(versions) || !versions.every(validVersion))) return false;
  return true;
}

export const cleanAppData = (map) => {
  if (!isPlainObject(map)) return null;
  const clean = {};
  for (const [key, value] of Object.entries(map)) {
    if (FORBIDDEN_KEYS.has(key) || typeof value !== 'string') continue;
    clean[key] = value;
  }
  if (!Object.keys(clean).length || JSON.stringify(clean).length > MAX_APP_DATA_CHARS) return null;
  return clean;
};

// Returns { projects: [{ row, appData, images }], skipped } or throws with a
// user-facing message when the file is not a backup at all.
export function parseBackup(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    throw new Error('That file is not valid JSON.', { cause: err });
  }
  if (!isPlainObject(parsed) || (parsed.format !== BACKUP_FORMAT && parsed.format !== LEGACY_BACKUP_FORMAT)) {
    throw new Error('That file is not an AppBlips backup.');
  }
  if (parsed.version !== BACKUP_VERSION) {
    throw new Error('This backup was made by a newer version of AppBlips.');
  }
  if (!Array.isArray(parsed.projects)) throw new Error('The backup has no project list.');

  const projects = [];
  let skipped = 0;
  for (const entry of parsed.projects.slice(0, MAX_BACKUP_PROJECTS)) {
    if (!isPlainObject(entry) || !validateBackupRow(entry.row)) {
      skipped += 1;
      continue;
    }
    projects.push({ row: entry.row, appData: cleanAppData(entry.appData), images: entry.images });
  }
  skipped += Math.max(0, parsed.projects.length - MAX_BACKUP_PROJECTS);
  return { projects, skipped };
}

const time = (row) => Date.parse(row?.updatedAt || '') || 0;

// Merges imported projects into the existing rows. A project whose id already
// exists is replaced only when the imported copy is newer.
// Returns { rows, added, updated, unchanged, appData: [{ id, map }], changed }
// where `changed` holds the entries of `projects` that were added or updated.
export function mergeBackup(existingRows, projects) {
  const rows = existingRows.slice();
  const index = new Map(rows.map((row, i) => [row.id, i]));
  const appData = [];
  const changed = [];
  let added = 0;
  let updated = 0;
  let unchanged = 0;
  for (const project of projects) {
    const { row, appData: map } = project;
    const at = index.get(row.id);
    if (at === undefined) {
      index.set(row.id, rows.length);
      rows.push(row);
      added += 1;
    } else if (time(row) > time(rows[at])) {
      rows[at] = row;
      updated += 1;
    } else {
      unchanged += 1;
      continue;
    }
    changed.push(project);
    if (map) appData.push({ id: row.id, map });
  }
  return { rows, added, updated, unchanged, appData, changed };
}
