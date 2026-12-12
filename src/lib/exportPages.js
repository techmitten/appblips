// Pages as they leave the app in an export: JSX is compiled and loop
// protection (and, for pages with AI features, the Pollinations, Sheets and
// Puter helpers) added per page here, never stored in a project's files.
// Shared by the workspace Export button and Settings → Data's
// "Download all projects".
import { injectPollinationsHelper } from './pollinationsHelper';
import { injectSheetsHelper } from './sheetsHelper';
import { injectPuterScript } from './puterHelper';
import { getPollinationsHelperOptions, getSheetsScriptUrl } from './connectors';

// Resolves to html => html. The compilers load on first use.
export async function loadExportPageTransform() {
  const [{ injectLoopProtection }, { compileJsxScripts }] = await Promise.all([
    import('./loopProtection'),
    import('./jsxCompile'),
  ]);
  const pollinations = getPollinationsHelperOptions();
  const sheets = getSheetsScriptUrl();
  // Puter.js goes into every page that calls it, on or off: it holds no
  // key, and the page would break without it.
  return (html) => injectPuterScript(injectSheetsHelper(injectPollinationsHelper(injectLoopProtection(compileJsxScripts(html)), pollinations), sheets));
}

// Resolves to files => files: a multi-file app's JSX scripts compiled
// (jsxCompile.js compileJsxFiles), then every page through the transform above.
export async function loadExportFilesTransform() {
  const [transformPage, { compileJsxFiles }, { mapPages }] = await Promise.all([
    loadExportPageTransform(),
    import('./jsxCompile'),
    import('./pages'),
  ]);
  return (files) => mapPages(compileJsxFiles(files), transformPage);
}
