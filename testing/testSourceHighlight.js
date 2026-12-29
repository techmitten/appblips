// The code view's highlighter (src/lib/sourceHighlight.js). Its output goes in
// as innerHTML of the app's own page, so project code must come out escaped.
// Run: node --test testing/testSourceHighlight.js
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { highlightSource, highlightTokens } from '../src/lib/sourceHighlight.js';

const unescape = (html) => html.replace(/<\/?(?:span|div)\b[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

const SAMPLES = {
  'index.html': '<!doctype html><!-- <img src=x onerror=alert(1)> -->\n<a title="<img src=x onerror=alert(2)>" onclick=\'x("<b>")\'>1 &lt; 2 & 3</a>\n<style>/* <b> */ a::after { content: "<img src=x>"; }</style>\n<script>const s = `</div><img src=x onerror=alert(3)>`; // <b>\nif (a<b && c>d) f();</script>\n<script type="text/template"><img src=x onerror=alert(4)></script>',
  'app.jsx': 'const A = () => <div className="a" onClick={() => go(1)}>{"<img src=x onerror=alert(1)>"}</div>; /* <b>\n</b> */',
  'style.css': 'a { color: #fff; } /* <script>alert(1)</script> */',
  'data.json': '{"<img src=x onerror=alert(1)>": "<b>", "n": 1.5}',
  'notes.txt': '<script>alert(1)</script> & more',
  'broken.html': '<div class="<script>alert(1)\n<!-- never closed <img src=x>',
};

test('only the highlighter’s own tags are markup; the code itself is escaped and unchanged', () => {
  for (const [path, code] of Object.entries(SAMPLES)) {
    const html = highlightTokens(code, path);
    const tags = html.match(/<[^>]*>/g) || [];
    for (const tag of tags) assert.match(tag, /^(?:<span class="token-[a-z-]+">|<\/span>)$/, path);
    // The editor lays this over the plain text, so no character may change.
    assert.equal(unescape(html), code, path);
    for (const tag of highlightSource(code, path).match(/<[^>]*>/g)) {
      assert.match(tag, /^(?:<div class="code-line">|<span class="(?:line-number|line-content|token-[a-z-]+)">|<\/span>|<\/div>)$/, path);
    }
  }
});

test('each line is numbered and closes its own spans', () => {
  const html = highlightSource('/* one\ntwo */\nlet x;', 'a.js');
  const lines = html.split('<div class="code-line">').slice(1);
  assert.equal(lines.length, 3);
  lines.forEach((line, i) => {
    assert.ok(line.startsWith(`<span class="line-number">${i + 1}</span>`));
    assert.equal(line.match(/<span/g).length, line.match(/<\/span>/g).length);
  });
  assert.ok(lines[1].includes('<span class="token-comment">two */</span>'));
  assert.equal(highlightSource('', 'a.js'), '');
});
