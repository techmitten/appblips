// Chat replies' markdown parser (src/lib/markdown.js). It runs on every
// streamed chunk, so a half-written line must never stall it.
// Run: node --test testing/testMarkdown.js
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { parseInlineMarkdown, parseMarkdownBlocks } from '../src/lib/markdown.js';

const text = (value) => [{ type: 'text', text: value }];

const reply = 'Done.\n\n## Changes\n- **Header** is `sticky`\n- See [docs](https://example.com)\n\n1. one\n2. two\n\n```js\nconst a = 1;\n# not a heading\n```\nBye';

// A parser that loops forever can't be stopped from inside its own process, so
// anything that might is parsed in another one, with a time limit.
const parseAll = (sources) => {
  const script = `
    import { parseMarkdownBlocks } from ${JSON.stringify(new URL('../src/lib/markdown.js', import.meta.url).href)};
    console.log(JSON.stringify(${JSON.stringify(sources)}.map(parseMarkdownBlocks)));`;
  const run = spawnSync(process.execPath, ['--max-old-space-size=200', '--input-type=module', '-e', script], { timeout: 5000, encoding: 'utf8' });
  assert.equal(run.status, 0, run.error?.message || run.stderr);
  return JSON.parse(run.stdout);
};

test('lines that only look like the start of a block end up as text, not an endless loop', () => {
  // The parser used to spin forever on these, which froze the page.
  const lines = ['# ', '  ## Indented', '```js title=x', '```inline```', '~~~ a b'];
  const blocks = parseAll([...lines, 'before\n# ']);
  assert.deepEqual(blocks.slice(0, -1), lines.map((line) => [{ type: 'paragraph', inline: parseInlineMarkdown(line) }]));
  assert.deepEqual(blocks.at(-1).map((block) => block.type), ['paragraph', 'paragraph']);
});

test('every prefix of a reply parses while it streams in', () => {
  const blocks = parseAll(Array.from({ length: reply.length + 1 }, (_, end) => reply.slice(0, end)));
  assert.deepEqual(blocks.at(-1).map((block) => block.type), ['paragraph', 'heading', 'list', 'list', 'code', 'paragraph']);
});

test('code fences keep their contents and say whether they are closed', () => {
  assert.deepEqual(parseMarkdownBlocks('```html\n<b>*x*</b>\n\n# y\n```'), [{ type: 'code', lang: 'html', code: '<b>*x*</b>\n\n# y', closed: true }]);
  assert.deepEqual(parseMarkdownBlocks('```\nstill typing'), [{ type: 'code', lang: '', code: 'still typing', closed: false }]);
});

test('headings and lists', () => {
  assert.deepEqual(parseMarkdownBlocks('### Hi'), [{ type: 'heading', level: 3, inline: text('Hi') }]);
  assert.deepEqual(parseMarkdownBlocks('- a\n* b\n1. c'), [
    { type: 'list', ordered: false, items: [text('a'), text('b')] },
    { type: 'list', ordered: true, items: [text('c')] },
  ]);
  assert.deepEqual(parseMarkdownBlocks(''), []);
});

test('inline marks: code wins over emphasis, and snake_case and HTML stay text', () => {
  assert.deepEqual(parseInlineMarkdown('a `*b*` **c** *d* [e](/f)'), [
    { type: 'text', text: 'a ' }, { type: 'code', text: '*b*' },
    { type: 'text', text: ' ' }, { type: 'strong', text: 'c' },
    { type: 'text', text: ' ' }, { type: 'em', text: 'd' },
    { type: 'text', text: ' ' }, { type: 'link', text: 'e', href: '/f' },
  ]);
  assert.deepEqual(parseInlineMarkdown('my_var_name <img src=x>'), text('my_var_name <img src=x>'));
});
