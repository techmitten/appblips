// Turns a finished PDF (buildPdf.js) into the other formats the Document
// studio exports, using the open engine. Loaded on the first export.
import { PdfError } from './pdfErrors.js';
import { isArtwork } from './stylerSource.js';

export const canvasBlob = ({ width, height, data }, type, quality) => new Promise((resolve, reject) => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0);
  canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new PdfError('This page could not be turned into a picture.', 'image'))), type, quality);
});

const TEMP = 'export';

// `format`: 'png' or 'jpeg'. -> { blob, extension }: one picture, or a zip of
// one per page.
export async function exportImages(engine, bytes, { format, dpi, baseName, onProgress = null }) {
  const { pages } = await engine.open(TEMP, bytes);
  try {
    const extension = format === 'jpeg' ? 'jpg' : 'png';
    const files = {};
    let only = null;
    for (let i = 0; i < pages.length; i += 1) {
      const image = await engine.render(TEMP, i, { scale: dpi / 72, forms: true });
      const blob = await canvasBlob(image, `image/${format}`, 0.92);
      onProgress?.(i + 1, pages.length);
      if (pages.length === 1) { only = blob; break; }
      const number = String(i + 1).padStart(String(pages.length).length, '0');
      files[`${baseName} ${number}.${extension}`] = [new Uint8Array(await blob.arrayBuffer()), { level: 0 }];
    }
    if (only) return { blob: only, extension };
    const { zipSync } = await import('fflate');
    return { blob: new Blob([zipSync(files)], { type: 'application/zip' }), extension: 'zip' };
  } finally {
    engine.close(TEMP);
  }
}

// -> { blob, extension, empty }: `empty` when no page has readable text.
// `artwork`: the numbers (from 0) of pages with a Styler design, whose
// background Word can't put behind the text.
export async function exportWord(engine, bytes, { title, artwork = new Set(), onProgress = null }) {
  const { buildDocx, docxBlob } = await import('./exportDocx.js');
  const { pages } = await engine.open(TEMP, bytes);
  try {
    const read = [];
    for (let i = 0; i < pages.length; i += 1) {
      const { chars } = await engine.read(TEMP, i);
      const images = [];
      for (const image of await engine.images(TEMP, i)) {
        if (image.w < 4 || image.h < 4 || (artwork.has(i) && isArtwork(image, pages[i]))) continue;
        const blob = await canvasBlob(image, 'image/png');
        images.push({ x: image.x, y: image.y, w: image.w, h: image.h, png: new Uint8Array(await blob.arrayBuffer()) });
      }
      read.push({ width: pages[i].width, height: pages[i].height, chars, images });
      onProgress?.(i + 1, pages.length);
    }
    return { blob: await docxBlob(buildDocx(read, title)), extension: 'docx', empty: !read.some((page) => page.chars.some((char) => char.c.trim())) };
  } finally {
    engine.close(TEMP);
  }
}
