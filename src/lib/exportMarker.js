// AppBlips export marker for .zip archives (.appblips.json) and single-file
// .html exports (<meta name="appblips-export" content="v1;studio=...">).
// Pure helpers, no React, so both the renderer and Node tests can load them.

export const EXPORT_MANIFEST_FILE = '.appblips.json';
export const EXPORT_FORMAT = 'appblips-export';
export const EXPORT_VERSION = 1;
export const HTML_EXPORT_META_NAME = 'appblips-export';
export const VALID_EXPORT_STUDIOS = new Set(['app', 'website', 'game', 'codebase']);
export const HTML_EXPORT_STUDIOS = new Set(['app', 'website', 'game']);

export const NOT_APPBLIPS_ERROR = 'Only projects exported with AppBlips can be imported.';
export const NEWER_VERSION_ERROR = 'This project was exported by a newer version of AppBlips. Update AppBlips to import it.';

const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

export function normalizeExportStudio(studioMode, fallback = 'website') {
  return VALID_EXPORT_STUDIOS.has(studioMode) ? studioMode : fallback;
}

export function buildExportManifest(studioMode) {
  const studio = normalizeExportStudio(studioMode);
  return `${JSON.stringify({ format: EXPORT_FORMAT, version: EXPORT_VERSION, studio }, null, 2)}\n`;
}

// Parses and validates the JSON text of `.appblips.json`.
// Returns `{ version, studio }` or throws with a user-facing message.
export function parseExportManifest(text) {
  if (typeof text !== 'string' || !text.trim()) throw new Error(NOT_APPBLIPS_ERROR);
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    throw new Error(NOT_APPBLIPS_ERROR, { cause: err });
  }
  if (!isPlainObject(parsed) || parsed.format !== EXPORT_FORMAT) {
    throw new Error(NOT_APPBLIPS_ERROR);
  }
  if (typeof parsed.version !== 'number' || !Number.isInteger(parsed.version) || parsed.version < 1) {
    throw new Error(NOT_APPBLIPS_ERROR);
  }
  if (parsed.version > EXPORT_VERSION) {
    throw new Error(NEWER_VERSION_ERROR);
  }
  if (typeof parsed.studio !== 'string' || !VALID_EXPORT_STUDIOS.has(parsed.studio)) {
    throw new Error(NOT_APPBLIPS_ERROR);
  }
  return { version: parsed.version, studio: parsed.studio };
}

const META_TAG_RE = /<meta\b[^>]*\bname\s*=\s*(?:"appblips-export"|'appblips-export'|appblips-export)(?=[\s/>])[^>]*>/gi;
const CONTENT_ATTR_RE = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+))/i;
const META_VALUE_RE = /^v(\d+);studio=([a-z]+)$/i;

export function stripHtmlExportMarker(html) {
  if (typeof html !== 'string') return html;
  return html.replace(/[ \t]*<meta\b[^>]*\bname\s*=\s*(?:"appblips-export"|'appblips-export'|appblips-export)(?=[\s/>])[^>]*>[ \t]*\r?\n?/gi, '');
}

// Injects `<meta name="appblips-export" content="v1;studio=...">` into an HTML
// document. Strips any previous marker first so repeated exports stay clean.
export function stampHtmlExportMarker(html, studioMode) {
  const studio = HTML_EXPORT_STUDIOS.has(studioMode) ? studioMode : 'website';
  const clean = stripHtmlExportMarker(String(html ?? ''));
  const tag = `<meta name="${HTML_EXPORT_META_NAME}" content="v${EXPORT_VERSION};studio=${studio}">`;
  if (/<head\b[^>]*>/i.test(clean)) {
    return clean.replace(/<head\b[^>]*>(\r?\n)?/i, (match, nl) => (nl ? `${match}${tag}${nl}` : `${match}${tag}`));
  }
  if (/<\/head\s*>/i.test(clean)) {
    return clean.replace(/<\/head\s*>/i, (match) => `${tag}\n${match}`);
  }
  return `${tag}\n${clean}`;
}

// Extracts and validates the `<meta name="appblips-export" ...>` marker from
// an HTML document. Returns `{ version, studio }` or throws.
export function parseHtmlExportMarker(html) {
  if (typeof html !== 'string') throw new Error(NOT_APPBLIPS_ERROR);
  META_TAG_RE.lastIndex = 0;
  const tag = META_TAG_RE.exec(html);
  if (!tag) throw new Error(NOT_APPBLIPS_ERROR);
  const contentMatch = CONTENT_ATTR_RE.exec(tag[0]);
  const content = (contentMatch?.[1] ?? contentMatch?.[2] ?? contentMatch?.[3] ?? '').trim();
  const valueMatch = META_VALUE_RE.exec(content);
  if (!valueMatch) throw new Error(NOT_APPBLIPS_ERROR);
  const version = Number(valueMatch[1]);
  const studio = valueMatch[2].toLowerCase();
  if (!Number.isInteger(version) || version < 1) throw new Error(NOT_APPBLIPS_ERROR);
  if (version > EXPORT_VERSION) throw new Error(NEWER_VERSION_ERROR);
  if (!HTML_EXPORT_STUDIOS.has(studio)) throw new Error(NOT_APPBLIPS_ERROR);
  return { version, studio };
}
