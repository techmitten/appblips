 function _nullishCoalesce(lhs, rhsFn) { if (lhs != null) { return lhs; } else { return rhsFn(); } }window.App = window.App || {};

// @section: constants
App.HISTORY_KEY = 'webppress.history.v1';
App.TAB_KEY = 'webppress.tab.v1';
App.ACCEPTED = ['image/jpeg', 'image/png'];
App.ACCEPTED_EXT = /\.(jpe?g|png)$/i;

// @section: storage
App.store = {
  load(key, fallback) {
    try {
      const v = JSON.parse(localStorage.getItem(key));
      return _nullishCoalesce(v, () => ( fallback));
    } catch (e) {
      return fallback;
    }
  },
  save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e2) {}
  },
};

// @section: formatting
App.formatBytes = (bytes) => {
  if (!bytes && bytes !== 0) return '—';
  if (bytes < 1024) return bytes + ' B';
  const kb = bytes / 1024;
  if (kb < 1024) return kb.toFixed(kb < 10 ? 1 : 0) + ' KB';
  const mb = kb / 1024;
  if (mb < 1024) return mb.toFixed(2) + ' MB';
  return (mb / 1024).toFixed(2) + ' GB';
};

App.savingsPct = (orig, next) => {
  if (!orig) return 0;
  return Math.round((1 - next / orig) * 1000) / 10;
};

App.webpName = (name) => name.replace(/\.(jpe?g|png)$/i, '') + '.webp';

App.formatDate = (ts) => {
  const d = new Date(ts);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) +
    ' · ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
};

App.isAccepted = (file) =>
  App.ACCEPTED.includes(file.type) || App.ACCEPTED_EXT.test(file.name);

// @section: encoder
const canvasToBlob = (canvas, quality) =>
  new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Encoding failed'))),
      'image/webp',
      quality
    );
  });

const loadBitmap = async (file) => {
  if ('createImageBitmap' in window) {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch (e3) {}
  }
  return await new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { resolve(img); URL.revokeObjectURL(url); };
    img.onerror = () => { reject(new Error('Could not read image')); URL.revokeObjectURL(url); };
    img.src = url;
  });
};

let webpSupport = null;
App.checkWebPSupport = async () => {
  if (webpSupport !== null) return webpSupport;
  try {
    const c = document.createElement('canvas');
    c.width = c.height = 2;
    const b = await canvasToBlob(c, 0.9);
    webpSupport = b.type === 'image/webp';
  } catch (e4) {
    webpSupport = false;
  }
  return webpSupport;
};

// Automatic, visually-lossless encoding entirely in the browser.
// High quality first; only steps down slightly if the result isn't smaller.
App.convertFile = async (file) => {
  const bmp = await loadBitmap(file);
  const width = bmp.width || bmp.naturalWidth;
  const height = bmp.height || bmp.naturalHeight;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, width, height);
  if (bmp.close) bmp.close();

  const qualities = [0.9, 0.85, 0.8];
  let best = null;
  let bestQ = qualities[0];
  for (const q of qualities) {
    const blob = await canvasToBlob(canvas, q);
    if (blob.type !== 'image/webp') throw new Error('This browser cannot encode WebP');
    if (!best || blob.size < best.size) { best = blob; bestQ = q; }
    if (blob.size < file.size * 0.95) break;
  }
  canvas.width = canvas.height = 0;
  return { blob: best, width, height, quality: bestQ };
};
