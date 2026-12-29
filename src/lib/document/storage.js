// Keeps a document's PDFs and pictures in the project blob store
// (lib/blobStore.js), under the hash of their bytes. A PDF is cut into pieces
// because the desktop app takes at most 16 MB in one go.
import { blobBytes, ensureBlobs, putBlobs } from '../blobStore.js';
import { sha256Hex } from '../hash.js';
import { newId } from './model.js';
import { PdfError } from './pdfErrors.js';

const PART_BYTES = 8 * 1024 * 1024;

export async function storeSource(projectId, bytes, name, extra = {}) {
  const parts = [];
  const blobs = new Map();
  for (let at = 0; at < bytes.length; at += PART_BYTES) {
    const part = bytes.slice(at, at + PART_BYTES);
    const hash = await sha256Hex(part);
    parts.push(hash);
    blobs.set(hash, part);
  }
  await putBlobs(projectId, blobs);
  return { id: newId('s'), name, size: bytes.length, parts, ...extra };
}

export async function loadSource(projectId, source) {
  await ensureBlobs(projectId, source.parts);
  const parts = source.parts.map((hash) => blobBytes(hash));
  if (parts.some((part) => !part)) throw new PdfError(`“${source.name}” is missing from this project’s storage, so it can’t be shown.`, 'missing');
  const bytes = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  parts.reduce((at, part) => { bytes.set(part, at); return at + part.length; }, 0);
  return bytes;
}

export async function storeImage(projectId, bytes) {
  const hash = await sha256Hex(bytes);
  await putBlobs(projectId, new Map([[hash, bytes]]));
  return hash;
}

// -> { [hash]: bytes } of the pictures placed on the document.
export async function loadImages(projectId, ops) {
  const hashes = [...new Set(ops.map((op) => op.hash).filter(Boolean))];
  await ensureBlobs(projectId, hashes);
  return Object.fromEntries(hashes.map((hash) => [hash, blobBytes(hash)]).filter(([, bytes]) => bytes));
}
