// Settings → Data → "Download all projects": every saved project's current
// version as files in one .zip, one folder per project. Unlike the JSON
// backup (lib/projectBackup.js) it is for using the code outside AppBlips,
// not for importing back, so it carries no version history. React + Vite
// projects (no longer supported) are left out.
//
//   aicodezero-projects-2026-11-28/
//     my-shop/index.html, about.html, images/logo.png, sitemap.xml
//
// No React and no storage access, so testing/testProjectsZip.js can run it
// in node: the caller passes in how to load blobs and transform pages.
import { zipSync } from 'fflate';
import { LANDING_PAGE, fileNames, isPageFile, pageNames, validateFileName, versionFiles } from './pages.js';
import { slugifyName } from './helpers.js';
import { galleryExportFiles, galleryPath, inlineGalleryImages, normalizeGallery, referencedGalleryImages } from './galleryImages.js';
import { isSeoEnabled, normalizeSeoProfile, seoExtraFiles } from './seo.js';
import { EXPORT_MANIFEST_FILE, buildExportManifest, normalizeExportStudio, stampHtmlExportMarker } from './exportMarker.js';

const STORED = /\.(png|jpe?g|gif|webp|avif|ico|woff2?|mp4|webm|mp3|ogg|zip|gz|pdf)$/i;
const encoder = new TextEncoder();

export const projectsZipName = (now = new Date()) => `aicodezero-projects-${now.toISOString().slice(0, 10)}`;

const currentVersion = (data) => {
  const versions = Array.isArray(data?.versions) ? data.versions : [];
  return versions[data?.currentVersionIndex] || versions[versions.length - 1] || null;
};

// Unique folder per project: names are unique, but two can slug the same.
const folderNamer = () => {
  const taken = new Set();
  return (name) => {
    const base = slugifyName(name) || 'project';
    let folder = base;
    for (let n = 2; taken.has(folder); n += 1) folder = `${base}-${n}`;
    taken.add(folder);
    return folder;
  };
};

// rows: project rows (lib/projectsStorage.js).
// loadBlobs(projectId, hashes): fills the blob cache (blobStore.ensureBlobs).
// bytesOf(hash): reads the cache (blobStore.blobBytes).
// transformPage(html): the export transform (lib/exportPages.js).
// compileFiles(files): compiles a multi-file app's JSX scripts (jsxCompile.js).
// Returns { zip: Uint8Array, projects, missing: [{ project, path }] } or
// { zip: null } when no project has any files.
export async function buildProjectsZip(rows, { loadBlobs, bytesOf, transformPage = (html) => html, compileFiles = (files) => files, now = new Date() }) {
  const root = `${projectsZipName(now)}/`;
  const folderFor = folderNamer();
  const entries = {};
  const missing = [];
  let projects = 0;
  const add = (path, data) => {
    entries[path] = [typeof data === 'string' ? encoder.encode(data) : data, { level: STORED.test(path) ? 0 : 6 }];
  };

  for (const row of rows || []) {
    const data = row?.data;
    const version = currentVersion(data);
    if (!version) continue;
    const name = row.name || 'Untitled';

    if (data.studioMode === 'codebase') continue;

    const pages = versionFiles(version);
    const names = pageNames(pages).filter((page) => typeof pages[page] === 'string');
    if (!names.length) continue;
    const dir = `${root}${folderFor(name)}/`;
    const studio = normalizeExportStudio(data.studioMode, 'website');
    const images = normalizeGallery(data.images);
    if (images.length) await loadBlobs(row.id, images.map((image) => image.hash));
    const uploads = galleryExportFiles(pages, images, bytesOf);
    const found = new Set(uploads.map((file) => file.name));
    for (const image of referencedGalleryImages(pages, images)) {
      if (!found.has(image.name)) missing.push({ project: name, path: galleryPath(image) });
    }
    const outputPages = compileFiles(data.singleFile ? inlineGalleryImages(pages, uploads) : pages);
    for (const page of names) {
      const rendered = transformPage(outputPages[page]);
      add(dir + page, page === LANDING_PAGE ? stampHtmlExportMarker(rendered, studio) : rendered);
    }
    // A game's or app's stylesheets and scripts go beside its page.
    for (const file of fileNames(pages)) {
      if (!isPageFile(file) && validateFileName(file) && typeof outputPages[file] === 'string') add(dir + file, outputPages[file]);
    }
    if (!data.singleFile) {
      for (const { path, bytes } of uploads) add(dir + path, bytes);
      const seo = normalizeSeoProfile(data.seo);
      for (const { path, text } of seoExtraFiles({ enabled: isSeoEnabled(seo), form: seo?.form }, names)) add(dir + path, text);
    }
    add(dir + EXPORT_MANIFEST_FILE, buildExportManifest(studio));
    projects += 1;
  }

  return { zip: projects ? zipSync(entries) : null, projects, missing };
}
