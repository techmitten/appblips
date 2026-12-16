// Tool-call arguments that don't parse are almost always a call cut off by the
// provider's output limit, so the error says how to get under it.
export const invalidArgumentsError = (err) => `Arguments were not valid JSON (${err.message}). The call was probably cut off by the output limit: split the change into several smaller tool calls.`;

export const sanitizeHtmlResponse = (text) => {
  if (typeof text !== 'string') return null;
  // Fallback: if the model mistakenly wrapped the HTML in a JSON object (with or without markdown)
  try {
    const firstBrace = text.indexOf('{');
    const lastBrace = text.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      const parsed = JSON.parse(text.substring(firstBrace, lastBrace + 1));
      if (typeof parsed.html === 'string' && (parsed.html.includes('<!DOCTYPE') || parsed.html.includes('<html'))) return parsed.html.trim();
      if (typeof parsed.text === 'string' && (parsed.text.includes('<!DOCTYPE') || parsed.text.includes('<html'))) return parsed.text.trim();
    }
  } catch { /* ignore JSON parse error */ }

  // Streaming JSON fallback: if the model is streaming a JSON object containing the HTML
  const firstBraceIndex = text.indexOf('{');
  if (firstBraceIndex !== -1 && firstBraceIndex < 100) {
    const jsonStr = text.slice(firstBraceIndex);
    const streamingJsonMatch = jsonStr.match(/^\{\s*"(?:html|text)"\s*:\s*"((?:[^"\\]|\\.)*)("|$)/i);
    if (streamingJsonMatch && (streamingJsonMatch[1].includes('<!DOCTYPE') || streamingJsonMatch[1].includes('<html'))) {
      const unescapeJsonFragment = (fragment) =>
        fragment
          .replace(/\\u[0-9a-fA-F]{0,3}$/, '')
          .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
          .replace(/\\(["\\/nrt])/g, (_, c) => ({ n: '\n', r: '', t: '  ' }[c] ?? c))
          .replace(/\\$/, '');
      return unescapeJsonFragment(streamingJsonMatch[1]).trim();
    }
  }

  const htmlBlockMatch = text.match(/```html\s*([\s\S]*?)\s*```/i);
  if (htmlBlockMatch) return htmlBlockMatch[1].trim();

  const codeBlockMatch = text.match(/```(?:[a-z0-9-]+)?\s*\n([\s\S]*?)\s*```/i);
  if (codeBlockMatch) {
    let content = codeBlockMatch[1].trim();
    if (content.startsWith('!json\n')) content = content.replace(/^!json\n/, '').trim();
    if (content.startsWith('json\n')) content = content.replace(/^json\n/, '').trim();
    return content;
  }

  const htmlStartMatch = text.match(/(<!DOCTYPE html[\s\S]*)/i) || text.match(/(<html[\s\S]*)/i);
  if (htmlStartMatch) {
    const content = htmlStartMatch[0];
    const endTagMatch = content.match(/<\/html>/i);
    if (endTagMatch) {
      const lastIndex = content.toLowerCase().lastIndexOf('</html>');
      return content.substring(0, lastIndex + 7).trim();
    }
    return content.replace(/\n?```$/, '').trim();
  }

  // No code fence, DOCTYPE, or <html> tag anywhere -- the model didn't return
  // any code at all (e.g. a truncated turn that only produced a reply
  // sentence). Callers must treat this as a failed generation, not code.
  return null;
};

// Complementary to sanitizeHtmlResponse: returns the text BEFORE the HTML boundary
// (an optional short conversational reply) instead of the HTML itself.
export const extractLeadingReply = (text) => {
  if (typeof text !== 'string') return '';
  // Fallback: if the model mistakenly wrapped the HTML in a JSON object, the
  // JSON object itself is the code container, so everything before it is the reply.
  try {
    const firstBrace = text.indexOf('{');
    const lastBrace = text.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      const parsed = JSON.parse(text.substring(firstBrace, lastBrace + 1));
      if (
        (typeof parsed.html === 'string' && (parsed.html.includes('<!DOCTYPE') || parsed.html.includes('<html'))) ||
        (typeof parsed.text === 'string' && (parsed.text.includes('<!DOCTYPE') || parsed.text.includes('<html')))
      ) {
        return text.slice(0, firstBrace).trim();
      }
    }
  } catch { /* ignore JSON parse error */ }

  const firstBraceIndex = text.indexOf('{');
  if (firstBraceIndex !== -1 && firstBraceIndex < 100) {
    const jsonStr = text.slice(firstBraceIndex);
    const streamingJsonMatch = jsonStr.match(/^\{\s*"(?:html|text)"\s*:\s*"(?:[^"\\]|\\.)*(?:"|$)/i);
    if (streamingJsonMatch && (streamingJsonMatch[0].includes('<!DOCTYPE') || streamingJsonMatch[0].includes('<html'))) {
      return text.slice(0, firstBraceIndex).trim();
    }
  }

  const htmlBlockMatch = text.match(/```html\s*[\s\S]*?\s*```/i);
  if (htmlBlockMatch) return text.slice(0, htmlBlockMatch.index).trim();

  const codeBlockMatch = text.match(/```(?:[a-z0-9-]+)?\s*\n[\s\S]*?\s*```/i);
  if (codeBlockMatch) return text.slice(0, codeBlockMatch.index).trim();

  const htmlStartMatch = text.match(/<!DOCTYPE html[\s\S]*/i) || text.match(/<html[\s\S]*/i);
  if (htmlStartMatch) return text.slice(0, htmlStartMatch.index).trim();

  return '';
};

// The build model writes no chat text of its own except notes for the user
// (prompts.js REPLY_GUIDELINES): paragraphs that start with "Note:". Returns
// them as one string ('' when there are none), ready to add to the reply.
const USER_NOTE_RE = /^\*{0,2}note\s*:\*{0,2}\s*([\s\S]+)/i;
const MAX_USER_NOTE_CHARS = 1200;

export const extractUserNotes = (text) => {
  const notes = new Set();
  for (const paragraph of String(text || '').split(/\n\s*\n/)) {
    const body = paragraph.trim().match(USER_NOTE_RE)?.[1].replace(/\s+/g, ' ').trim();
    if (body) notes.add(`Note: ${body}`);
  }
  return [...notes].join('\n\n').slice(0, MAX_USER_NOTE_CHARS);
};

export const normalizeLine = (line) => line.trim().replace(/\s+/g, ' ');

// Every line-window in codeLines that matches searchLines under whitespace-normalized comparison.
export const findFuzzyMatches = (codeLines, searchLines) => {
  const normalizedSearchLines = searchLines.map(normalizeLine);
  const matches = [];
  for (let i = 0; i <= codeLines.length - searchLines.length; i++) {
    let isMatch = true;
    for (let j = 0; j < searchLines.length; j++) {
      if (normalizeLine(codeLines[i + j]) !== normalizedSearchLines[j]) {
        isMatch = false;
        break;
      }
    }
    if (isMatch) matches.push(i);
  }
  return matches;
};

export const countExactOccurrences = (haystack, needle) => {
  if (!needle) return 0;
  let count = 0;
  let idx = 0;
  while ((idx = haystack.indexOf(needle, idx)) !== -1) {
    count++;
    idx += needle.length;
  }
  return count;
};

export const replaceExactOccurrence = (haystack, needle, replacement, occurrence) => {
  let idx = -1;
  let from = 0;
  for (let n = 0; n < occurrence; n++) {
    idx = haystack.indexOf(needle, from);
    from = idx + needle.length;
  }
  return haystack.slice(0, idx) + replacement + haystack.slice(idx + needle.length);
};

// Match offsets let us replace literal text and preserve bytes outside the
// selected range, including CRLF line endings. Imported source uses the
// conservative mode: only line endings and indentation may differ, never
// whitespace inside JSX copy, strings, or expressions.
const exactRanges = (code, search, normalizeNewlines) => {
  const ranges = [];
  if (normalizeNewlines) {
    const pattern = search.replace(/\r\n/g, '\n').split('\n')
      .map((line) => line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\r?\n');
    for (const match of code.matchAll(new RegExp(pattern, 'g'))) {
      ranges.push({ start: match.index, end: match.index + match[0].length });
    }
  } else {
    let start = 0;
    while ((start = code.indexOf(search, start)) !== -1) {
      ranges.push({ start, end: start + search.length });
      start += search.length;
    }
  }
  return ranges;
};

// Every place `search` matches in `code`, as { start, end } offsets: exact
// text first, then (when there is none) whole lines compared with their
// whitespace normalized (only indentation in conservative mode).
export const findMatches = (code, search, { conservative = false } = {}) => {
  const exact = exactRanges(code, search, conservative);
  if (exact.length) return exact;
  const codeLines = code.split(/\r?\n/);
  const searchLines = search.split(/\r?\n/);
  const offsets = [];
  let offset = 0;
  for (const line of code.split(/(?<=\n)/)) {
    offsets.push(offset);
    offset += line.length;
  }
  if (offsets.length < codeLines.length) offsets.push(code.length);
  const starts = conservative
    ? codeLines.flatMap((_, i) => i + searchLines.length <= codeLines.length
      && searchLines.every((line, j) => line.trim() === codeLines[i + j].trim()) ? [i] : [])
    : findFuzzyMatches(codeLines, searchLines);
  return starts.map((i) => ({ start: offsets[i], end: offsets[i + searchLines.length - 1] + codeLines[i + searchLines.length - 1].length }));
};

// When a search block matches nowhere, the lines of the code that come
// closest: the window where the most of its lines appear in order. The
// model's search is usually right about where it is editing but wrong about a
// line or two (a class it remembered differently, an edit it already made),
// so showing what is really there lets the next attempt copy it instead of
// guessing again. Null when not even one line of the search is in the code.
const NEAREST_MAX_LINES = 24;
const NEAREST_MAX_CHARS = 2400;

export const nearestMatch = (code, search) => {
  const codeLines = code.split(/\r?\n/);
  const searchLines = search.split(/\r?\n/);
  const normalizedCode = codeLines.map(normalizeLine);
  // Lines this short or this common (a lone brace) say nothing about where
  // the search was aimed.
  const telling = (line) => line.length >= 4 && /[\w<]/.test(line);
  const byText = new Map();
  normalizedCode.forEach((line, i) => {
    if (!telling(line)) return;
    if (!byText.has(line)) byText.set(line, []);
    byText.get(line).push(i);
  });
  const scores = new Map();
  searchLines.forEach((line, j) => {
    const normalized = normalizeLine(line);
    if (!telling(normalized)) return;
    for (const i of byText.get(normalized) || []) {
      const start = i - j;
      scores.set(start, (scores.get(start) || 0) + 1);
    }
  });
  let best = null;
  for (const [start, score] of scores) {
    if (!best || score > best.score || (score === best.score && start < best.start)) best = { start, score };
  }
  if (!best) return null;
  const from = Math.max(0, best.start - 1);
  const to = Math.min(codeLines.length, best.start + searchLines.length + 1, from + NEAREST_MAX_LINES);
  let text = codeLines.slice(from, to).map((line, k) => `${from + k + 1}: ${line}`).join('\n');
  if (text.length > NEAREST_MAX_CHARS) text = `${text.slice(0, NEAREST_MAX_CHARS)}\n…`;
  return { startLine: from + 1, endLine: to, code: text };
};

// One search/replace block against `code`. Returns { code } with the block
// applied, or { failure } saying why it could not be.
const applyOneEdit = (code, block, index, conservative) => {
  const failure = (error, details = {}) => ({ failure: { success: false, error, failedEdit: index + 1, ...details } });
  if (!block || typeof block.search !== 'string' || !block.search.length || typeof block.replace !== 'string') {
    return failure('Each edit needs a non-empty search string and a replacement string (use "" to delete text).');
  }
  const { search, replace, occurrence, replace_all: replaceAll } = block;
  if (occurrence != null && (!Number.isInteger(occurrence) || occurrence < 1)) {
    return failure('occurrence must be a positive, 1-based integer or null.');
  }
  if (replaceAll != null && typeof replaceAll !== 'boolean') {
    return failure('replace_all must be a boolean or null.');
  }
  if (replaceAll && occurrence != null) return failure('Use either occurrence or replace_all, not both.');

  const matches = findMatches(code, search, { conservative });
  if (!matches.length) {
    const nearest = nearestMatch(code, search);
    return failure(`Search block not found: "${search.substring(0, 100)}..."`, {
      failedBlock: search,
      ...(nearest ? { nearestMatch: nearest } : {}),
    });
  }
  const matchLines = matches.slice(0, 20).map((m) => code.slice(0, m.start).split('\n').length);
  if (occurrence != null && occurrence > matches.length) {
    return failure(`occurrence ${occurrence} is out of range; search matches ${matches.length} locations.`, { matchCount: matches.length, matchLines });
  }
  if (matches.length > 1 && occurrence == null && !replaceAll) {
    return failure(`Ambiguous: search block matches ${matches.length} locations. Set "occurrence" (1-${matches.length}) or "replace_all": true.`, {
      ambiguous: true, matchCount: matches.length, matchLines,
    });
  }
  const targets = replaceAll ? matches : [matches[(occurrence || 1) - 1]];
  if (targets.some((m, i) => i && m.start < targets[i - 1].end)) {
    return failure('Search blocks overlap. Use a smaller, unique search block.');
  }
  const replacement = conservative
    ? replace.replace(/\r?\n/g, code.includes('\r\n') ? '\r\n' : '\n')
    : replace;
  // String.replace treats $&, $`, $' and $$ specially. Slicing keeps model
  // output literal, which matters for regexes, templates and currency copy.
  let next = code;
  for (const match of targets.slice().reverse()) {
    next = next.slice(0, match.start) + replacement + next.slice(match.end);
  }
  return { code: next };
};

// Applies `edits` in order, each against the result of the ones before it.
//
// By default the call is all-or-nothing: the first block that cannot be
// applied fails the call, with nothing changed. With `partial`, every block
// that can be applied is, and the rest are reported: the result then always
// carries `code`, the numbers of the `applied` blocks, and one failure per
// `missed` block (failedEdit, error, and nearestMatch when the search matched
// nowhere). `success` is true only when nothing was missed.
export const applySurgicalEdits = (currentCode, edits, { conservative = false, partial = false } = {}) => {
  if (typeof currentCode !== 'string' || !Array.isArray(edits) || !edits.length) {
    return { success: false, error: 'Provide a non-empty array of search/replace edits.' };
  }

  let newCode = currentCode;
  const applied = [];
  const missed = [];
  for (const [index, block] of edits.entries()) {
    const step = applyOneEdit(newCode, block, index, conservative);
    if (step.failure) {
      if (!partial) return step.failure;
      missed.push(step.failure);
      continue;
    }
    newCode = step.code;
    applied.push(index + 1);
  }
  if (!partial) return { success: true, code: newCode };
  return { success: missed.length === 0, code: newCode, applied, missed };
};

// Landmark comments come in two forms because they have to survive in two
// different syntaxes. `<!-- @section: x -->` is the HTML form; `// @section: x`
// is the JavaScript form, required inside <script type="module"> blocks where
// HTML-like comments are a hard syntax error (they are only tolerated in
// classic scripts as a legacy quirk). The JS form is anchored to the start of
// the line so a `@section:` appearing mid-expression or inside a URL cannot be
// mistaken for a landmark.
//
// A third form, `{/* @section: x */}` on its own line, marks regions inside
// JSX markup (React apps), where the other two would render as page text.
//
// A fourth, `/* @section: x */` on its own line, is the stylesheet form (the
// game prompt asks for it in .css files), also valid in any script.
export const SECTION_LANDMARK_RE =
  /<!--\s*@section:\s*([^\s][^\n]*?)\s*-->|^\s*\/\/\s*@section:\s*([^\s][^\n]*?)\s*$|^\s*\{\s*\/\*\s*@section:\s*([^\s][^\n]*?)\s*\*\/\s*\}\s*$|^\s*\/\*\s*@section:\s*([^\s][^\n]*?)\s*\*\/\s*$/;

export const listSections = (code) => {
  const lines = code.split(/\r?\n/);
  const marks = [];
  lines.forEach((line, i) => {
    const m = line.match(SECTION_LANDMARK_RE);
    if (m) marks.push({ name: (m[1] ?? m[2] ?? m[3] ?? m[4]).trim(), line: i + 1 });
  });
  return marks.map((m, i) => ({
    name: m.name,
    startLine: m.line,
    endLine: i + 1 < marks.length ? marks[i + 1].line - 1 : lines.length
  }));
};

export const VIEW_CODE_MAX_LINES = 400;

export const viewCode = (code, { section, start_line: startLine, end_line: endLine } = {}) => {
  const lines = code.split(/\r?\n/);
  let from, to;

  if (section) {
    const found = listSections(code).find((s) => s.name === section);
    if (!found) return { success: false, error: `No @section named "${section}" found. Call list_sections to see actual names.` };
    from = found.startLine;
    to = found.endLine;
  } else {
    from = Math.max(1, startLine || 1);
    to = Math.min(lines.length, endLine || from + 199);
  }

  if (to - from > VIEW_CODE_MAX_LINES) to = from + VIEW_CODE_MAX_LINES;

  const slice = lines.slice(from - 1, to).map((l, i) => `${from + i}: ${l}`).join('\n');
  return { success: true, code: slice, startLine: from, endLine: to };
};
