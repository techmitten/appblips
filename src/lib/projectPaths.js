// Small path, size and type helpers shared by the renderer and electron/
// (main.js serves blob-store files with mimeTypeFor), so this must stay plain
// framework-free JS.

// A blob-store key: the SHA-256 of the file's bytes (lib/hash.js).
export const HASH_RE = /^[a-f0-9]{64}$/;

// Folders that never belong in an imported site: installed packages, VCS
// data, OS junk and editor settings.
export const SKIP_DIRS = new Set(['node_modules', '.git', '__MACOSX', '.svn', '.hg', '.idea', '.vscode']);

// Zip entries may use backslashes or a leading './'.
export function normalizeProjectPath(path) {
  return String(path || '').replace(/\\/g, '/').replace(/^(\.\/)+/, '').replace(/\/{2,}/g, '/');
}

const MIME_TYPES = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  avif: 'image/avif', ico: 'image/x-icon', bmp: 'image/bmp', svg: 'image/svg+xml',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', eot: 'application/vnd.ms-fontobject',
  mp4: 'video/mp4', webm: 'video/webm', ogg: 'audio/ogg', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4',
  pdf: 'application/pdf', json: 'application/json', txt: 'text/plain', css: 'text/css',
};

function extensionOf(path) {
  const name = path.split('/').pop();
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : (name.startsWith('.') ? name.slice(1).toLowerCase() : '');
}

export function mimeTypeFor(path) {
  return MIME_TYPES[extensionOf(path)] || 'application/octet-stream';
}

export function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function utf8Length(text) {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff) { n += 4; i++; }
    else n += 3;
  }
  return n;
}
