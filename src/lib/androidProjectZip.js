// Packages an AppBlips project (HTML studio, Codebase studio, or user upload)
// into a zip Blob ready for POST /api/android-build/jobs.
import { zipSync, strToU8 } from 'fflate';

const STORED_EXT = /\.(png|jpe?g|gif|webp|avif|ico|woff2?|mp4|webm|mp3|ogg|zip|gz|pdf)$/i;

// Pure zip builder for HTML files (+ optional binary gallery assets).
// Exported for unit tests in testing/testAndroidProjectZip.js.
export function buildHtmlProjectZip(files, extraAssets = []) {
  const entries = {};
  for (const [name, content] of Object.entries(files || {})) {
    const clean = String(name || '').replace(/^\/+/, '');
    if (!clean) continue;
    entries[clean] = [strToU8(String(content ?? '')), { level: 6 }];
  }
  for (const asset of extraAssets || []) {
    if (!asset?.path || !asset?.bytes) continue;
    const clean = String(asset.path).replace(/^\/+/, '');
    entries[clean] = [asset.bytes, { level: STORED_EXT.test(clean) ? 0 : 6 }];
  }
  if (!entries['index.html']) {
    throw new Error('This project does not have an index.html file to build.');
  }
  return zipSync(entries);
}

// Resolves the latest code version of a saved project row.
export function latestProjectVersion(project) {
  const versions = Array.isArray(project?.versions) ? project.versions : [];
  if (!versions.length) return null;
  const idx = typeof project.currentVersionIndex === 'number'
    ? Math.max(0, Math.min(versions.length - 1, project.currentVersionIndex))
    : versions.length - 1;
  for (let i = idx; i >= 0; i -= 1) {
    const v = versions[i];
    if (v?.files || v?.code) return v;
  }
  return versions[versions.length - 1] || null;
}

// Packages a saved AppBlips project into { kind: 'html'|'codebase', zip: Blob, fileName }.
export async function packageProjectForAndroid(project) {
  if (!project) throw new Error('Pick a project to build.');

  // User-uploaded file (from "Upload my own").
  if (project.uploadedFile) {
    const file = project.uploadedFile;
    const lower = (file.name || '').toLowerCase();
    if (lower.endsWith('.zip')) {
      return {
        kind: project.uploadedKind === 'codebase' ? 'codebase' : 'html',
        zip: file,
        fileName: file.name || 'project.zip',
      };
    }
    if (lower.endsWith('.html') || lower.endsWith('.htm')) {
      const html = await file.text();
      const zipBytes = buildHtmlProjectZip({ 'index.html': html });
      return {
        kind: 'html',
        zip: new Blob([zipBytes], { type: 'application/zip' }),
        fileName: 'project.zip',
      };
    }
    throw new Error('Upload a .zip project or a single .html file.');
  }

  const [{ normalizeStudioMode }, { blobBytes, ensureBlobs }] = await Promise.all([
    import('./constants.js'),
    import('./blobStore.js'),
  ]);
  const studio = normalizeStudioMode(project.studioMode);
  const version = latestProjectVersion(project);
  if (!version) throw new Error('This project has no built version yet.');

  if (studio === 'codebase') {
    const { exportCodebaseZip } = await import('./codebase/export.js');
    const files = version.files || {};
    const assets = version.assets || {};
    if (project.id && Object.keys(assets).length) {
      await ensureBlobs(project.id, Object.values(assets));
    }
    const { zip } = exportCodebaseZip({
      files,
      assets,
      bytesOf: blobBytes,
      folder: project.name || 'app',
    });
    return {
      kind: 'codebase',
      zip: new Blob([zip], { type: 'application/zip' }),
      fileName: 'project.zip',
    };
  }

  // HTML studios: app, website, game.
  const [{ versionFiles }, { loadExportFilesTransform }, { galleryExportFiles }] = await Promise.all([
    import('./pages.js'),
    import('./exportPages.js'),
    import('./galleryImages.js'),
  ]);
  const rawFiles = versionFiles(version);
  const transformFiles = await loadExportFilesTransform();
  const transformed = transformFiles(rawFiles);
  const gallery = Array.isArray(project.galleryImages) ? project.galleryImages : [];
  if (project.id && gallery.length) {
    await ensureBlobs(project.id, gallery.map((g) => g.hash).filter(Boolean));
  }
  const extraAssets = gallery.length ? galleryExportFiles(transformed, gallery, blobBytes) : [];
  const zipBytes = buildHtmlProjectZip(transformed, extraAssets);
  return {
    kind: 'html',
    zip: new Blob([zipBytes], { type: 'application/zip' }),
    fileName: 'project.zip',
  };
}
