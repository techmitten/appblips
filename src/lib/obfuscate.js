// Code obfuscation at publish time (the Obfuscator extension, connectors.js
// `obfuscator`). When it is on, PublishDialog runs the pages through here just
// before they are uploaded, so the site AppBlips serves has its JavaScript
// scrambled while the project's own files stay the readable source.
//
// This is obfuscator.io's engine, the open-source javascript-obfuscator
// library, loaded only here and only when a publish actually needs it (a lazy
// import keeps it out of the main bundle). It never runs during a build, an
// export or the preview: only a publish with the switch on.
//
// What is obfuscated: every standalone .js file, and every inline <script> the
// page runs itself -- classic or ES module, by the time a publish reaches this
// point the JSX has already been compiled to real JavaScript (exportPages.js).
// What is left alone: the import map, JSON scripts, <script src> tags and
// anything that isn't JavaScript (extractInlineScripts only returns runnable JS
// blocks), plus CSS and other files.
import { extractInlineScripts } from './syntaxCheck.js';

// Reliability over maximum scrambling: the published site has to keep working.
// - renameGlobals off so a name a page shares across its scripts, and a global
//   an inline onclick="..." handler calls, still resolve. Every inline script
//   on a page shares one global scope, so a renamed global in one block would
//   no longer match the others.
// - control-flow flattening, dead-code injection, self-defending and debug
//   protection off: they bloat the code, slow it down and occasionally break a
//   working page, which defeats the point at publish time.
// Each block still gets its own string array (names hex-encoded, strings moved
// into a base64 table), which is what makes the source unreadable.
export const OBFUSCATE_OPTIONS = {
  compact: true,
  simplify: true,
  target: 'browser',
  stringArray: true,
  stringArrayThreshold: 0.75,
  stringArrayEncoding: ['base64'],
  identifierNamesGenerator: 'hexadecimal',
  renameGlobals: false,
  numbersToExpressions: false,
  controlFlowFlattening: false,
  deadCodeInjection: false,
  selfDefending: false,
  debugProtection: false,
  disableConsoleOutput: false,
  unicodeEscapeSequence: false,
  sourceMap: false,
};

const hasCode = (text) => typeof text === 'string' && text.trim() !== '';

// Obfuscates one block of JavaScript. `prefix` is unique per block so the
// helper identifiers two blocks generate (the string-array functions, declared
// at the top of the block) can't collide when both blocks run in the same
// global scope. Returns the original code unchanged if the library throws
// (malformed input, a syntax it won't parse): a block we can't scramble is
// still better shipped working than breaking the whole publish.
export function obfuscateBlock(obfuscate, code, prefix) {
  if (!hasCode(code)) return { code, ok: true };
  try {
    const result = obfuscate(code, { ...OBFUSCATE_OPTIONS, identifiersPrefix: prefix });
    return { code: result.getObfuscatedCode(), ok: true };
  } catch {
    return { code, ok: false };
  }
}

// Rewrites every inline JavaScript block in one HTML page. Blocks are replaced
// back to front so earlier indices stay valid.
function obfuscateHtml(obfuscate, html, label, failures) {
  const blocks = extractInlineScripts(html).filter((block) => !block.unclosed && hasCode(block.code));
  if (!blocks.length) return html;
  let out = html;
  blocks
    .map((block, index) => ({ block, index }))
    .sort((a, b) => b.block.startIdx - a.block.startIdx)
    .forEach(({ block, index }) => {
      const { code, ok } = obfuscateBlock(obfuscate, block.code, `_ob${index}_`);
      if (!ok) failures.push(`${label} (script ${index + 1})`);
      out = out.slice(0, block.startIdx) + code + out.slice(block.endIdx);
    });
  return out;
}

// -> { pages, obfuscated, failures }: the rewritten files, how many files were
// touched, and the labels of any blocks the library refused (the publish goes
// on with those left readable). `pages` is returned unchanged when there is
// nothing to do, so the caller can skip loading the library.
export async function obfuscatePublishPages(pages) {
  const entries = Object.entries(pages || {});
  const jsFiles = entries.filter(([name, text]) => name.endsWith('.js') && hasCode(text));
  const htmlFiles = entries.filter(([name, text]) => !name.endsWith('.js') && typeof text === 'string'
    && extractInlineScripts(text).some((block) => !block.unclosed && hasCode(block.code)));
  if (!jsFiles.length && !htmlFiles.length) return { pages, obfuscated: 0, failures: [] };

  // The library ships as UMD; the named and default exports differ a little
  // between the Node and browser builds, so take whichever one carries it.
  const mod = await import('javascript-obfuscator');
  const obfuscate = mod.obfuscate || mod.default?.obfuscate || mod.default;
  if (typeof obfuscate !== 'function') return { pages, obfuscated: 0, failures: [] };
  const out = { ...pages };
  const failures = [];
  let obfuscated = 0;

  for (const [name, text] of jsFiles) {
    const { code, ok } = obfuscateBlock(obfuscate, text, '_ob_');
    if (!ok) failures.push(name);
    out[name] = code;
    obfuscated += 1;
  }
  for (const [name, text] of htmlFiles) {
    out[name] = obfuscateHtml(obfuscate, text, name, failures);
    obfuscated += 1;
  }
  return { pages: out, obfuscated, failures };
}
