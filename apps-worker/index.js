// The drafts host, on Cloudflare Workers (wrangler.apps.jsonc):
//
//   https://preview.appblips.com/p/<id>   a draft made through the connector
//                                         for Claude
//
// Drafts are generated code, so they never run on web.appblips.com (whose
// storage holds visitors' keys). They (electron/server/mcpDrafts.js) come
// from the D1 database the app-blips Worker writes. They share one host, so
// each is served as an opaque origin (CSP sandbox without allow-same-origin):
// no draft can reach another's storage. DRAFTS_HOST and EDITOR_ORIGIN
// override that host and the editor the badge links to.
import { DRAFT_ID_RE, PREVIEW_CSP, createD1DraftStore, editorUrl, renderDraftPreview } from '../electron/server/mcpDrafts.js';

const DEFAULT_DRAFTS_HOST = 'preview.appblips.com';
const DEFAULT_EDITOR_ORIGIN = 'https://web.appblips.com';

const BASE_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Strict-Transport-Security': 'max-age=31536000',
};

const text = (status, body) => new Response(body, {
  status,
  headers: { ...BASE_HEADERS, 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
});

async function serveDraft(request, env, url) {
  const match = url.pathname.match(/^\/p\/([^/]+)$/);
  if (!match || !DRAFT_ID_RE.test(match[1]) || !env.DB) return text(404, 'Not found');
  const draft = await createD1DraftStore(env.DB).get(match[1], Date.now());
  if (!draft) return text(404, 'This draft has expired or doesn’t exist.');
  const html = renderDraftPreview(draft.html, { editor: editorUrl(env.EDITOR_ORIGIN || DEFAULT_EDITOR_ORIGIN, draft.id) });
  return new Response(request.method === 'HEAD' ? null : html, {
    headers: {
      ...BASE_HEADERS,
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': PREVIEW_CSP,
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex',
    },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method !== 'GET' && request.method !== 'HEAD') return text(405, 'Method not allowed');
    if (url.hostname.toLowerCase() !== (env.DRAFTS_HOST || DEFAULT_DRAFTS_HOST)) return text(404, 'Not found');
    try {
      return await serveDraft(request, env, url);
    } catch (err) {
      console.error('[drafts] request failed:', url.hostname, url.pathname, err);
      return text(500, 'Internal error.');
    }
  },
};
