import { stripHtmlExportMarker } from './exportMarker.js';

// Starter website templates shipped in `public/templates/`.
//
// To add a new template:
//   1. Place the self-contained `.html` file in `public/templates/`.
//   2. Add an entry below with a unique `id`, `name`, `category`,
//      `description`, `file` (`/templates/<filename>.html`), and `tags`.
//   Categories and live card previews are generated automatically.
export const WEBSITE_TEMPLATES = [
  {
    id: 'pawfect-grooming-studio',
    name: 'Pawfect Grooming Studio',
    category: 'Local Business',
    description: 'Playful, high-converting dog grooming studio site with service pricing, photo gallery, reviews, and online booking.',
    file: '/templates/pawfect-grooming-studio.html',
    tags: ['pets', 'grooming', 'booking', 'services', 'local business'],
    studioMode: 'website',
  },
  {
    id: 'chum-lofi-beats',
    name: 'Chum Lofi Beats',
    category: 'Music & Events',
    description: 'Moody, dark-theme DJ and music producer site with beat showcase, upcoming shows, photo gallery, booking packages, and FAQ.',
    file: '/templates/chum-lofi-beats.html',
    tags: ['music', 'dj', 'lofi', 'events', 'booking'],
    studioMode: 'website',
  },
  {
    id: 'miami-forever-doe',
    name: 'Miami Forever Doe',
    category: 'Weddings & Events',
    description: 'Warm, editorial destination wedding site with a save-the-date hero, couple story, ceremony details, schedule, travel tips, and RSVP.',
    file: '/templates/miami-forever-doe.html',
    tags: ['wedding', 'event', 'rsvp', 'schedule', 'travel'],
    studioMode: 'website',
  },
  {
    id: 'phantom-pc-repair',
    name: 'Phantom PC Repair',
    category: 'Local Business',
    description: 'Clean, no-nonsense laptop and desktop repair site with upfront labor prices, a clear repair process, FAQ, and online booking.',
    file: '/templates/phantom-pc-repair.html',
    tags: ['computer', 'laptop', 'repair', 'tech', 'booking', 'services', 'local business'],
    studioMode: 'website',
  },
];

// Derives category filter tabs from the catalog so categories stay in sync as
// new templates are added. Always begins with "All".
export function getTemplateCategories(templates = WEBSITE_TEMPLATES) {
  const counts = new Map();
  for (const template of templates) {
    const category = String(template?.category || 'General').trim() || 'General';
    counts.set(category, (counts.get(category) || 0) + 1);
  }
  const tabs = [{ key: 'all', label: 'All', count: templates.length }];
  for (const [label, count] of [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    tabs.push({ key: label, label, count });
  }
  return tabs;
}

// Filters templates by category ('all' or exact category label) and search query.
export function filterTemplates(templates = WEBSITE_TEMPLATES, { category = 'all', query = '' } = {}) {
  const normalizedQuery = String(query || '').trim().toLowerCase();
  const terms = normalizedQuery ? normalizedQuery.split(/\s+/).filter(Boolean) : [];
  return templates.filter((template) => {
    if (category && category !== 'all' && template.category !== category) return false;
    if (terms.length === 0) return true;
    const haystack = [
      template.name,
      template.category,
      template.description,
      ...(Array.isArray(template.tags) ? template.tags : []),
    ].join(' ').toLowerCase();
    return terms.every((term) => haystack.includes(term));
  });
}

const htmlCache = new Map();

export function clearTemplateHtmlCache() {
  htmlCache.clear();
}

// Loads a template's HTML document from `public/templates/` and strips any
// AppBlips export marker so it opens cleanly as a fresh Website Studio project.
// Cached in memory by file path so thumbnails, live previews, and launching
// into Website Studio share a single fetch and work under `frame-ancestors 'none'`.
export async function loadTemplateHtml(template, { fetchImpl = globalThis.fetch, signal, bypassCache = false } = {}) {
  if (!template?.file) throw new Error('Template file is missing.');
  const useCache = !bypassCache && fetchImpl === globalThis.fetch;
  if (useCache && htmlCache.has(template.file)) {
    return htmlCache.get(template.file);
  }
  const response = await fetchImpl(template.file, {
    cache: bypassCache ? 'no-cache' : 'default',
    signal,
  });
  if (!response.ok) {
    throw new Error(`Could not load the "${template.name || template.id}" template (${response.status}).`);
  }
  const rawHtml = await response.text();
  if (!/<(?:!doctype\s+html|html\b|body\b)/i.test(rawHtml)) {
    throw new Error(`The "${template.name || template.id}" template did not return valid HTML.`);
  }
  const cleaned = stripHtmlExportMarker(rawHtml).trim();
  if (useCache) htmlCache.set(template.file, cleaned);
  return cleaned;
}

const THUMB_SKIP_CDN_RE = /<(?:script|link)\b[^>]*(?:cdn\.jsdelivr\.net\/npm\/(?:aos|swiper|glightbox|gsap)|unpkg\.com\/(?:aos|swiper|glightbox|gsap))[^>]*>(?:\s*<\/script>)?/gi;

const THUMB_STYLE_OVERRIDE = '<style>[data-aos]{opacity:1!important;transform:none!important;transition:none!important}html{scroll-behavior:auto!important}</style>';

// Rewrites an Unsplash image URL to a smaller width/quality for card thumbnails.
function downsizeUnsplashUrl(url, maxWidth = 800, maxQuality = 60) {
  if (!url.includes('images.unsplash.com/')) return url;
  return url
    .replace(/([?&]w=)(\d+)/gi, (match, prefix, value) => (Number(value) > maxWidth ? `${prefix}${maxWidth}` : match))
    .replace(/([?&]q=)(\d+)/gi, (match, prefix, value) => (Number(value) > maxQuality ? `${prefix}${maxQuality}` : match));
}

// Produces a lightweight HTML variant for scaled non-interactive card
// thumbnails so they don't wait on scroll/carousel/lightbox libraries or
// full-resolution below-the-fold images. Full previews and Website Studio
// continue to use the original HTML from `loadTemplateHtml`.
export function buildTemplateThumbnailHtml(html) {
  if (!html) return '';
  let out = String(html).replace(THUMB_SKIP_CDN_RE, '');

  // Ensure AOS-gated content is visible immediately without waiting for aos.js.
  if (/<\/head>/i.test(out)) {
    out = out.replace(/<\/head>/i, `${THUMB_STYLE_OVERRIDE}</head>`);
  } else {
    out = `${THUMB_STYLE_OVERRIDE}${out}`;
  }

  // Downsize Unsplash images and lazy-load all images after the first (hero).
  let imgIndex = 0;
  out = out.replace(/<img\b[^>]*>/gi, (tag) => {
    const isFirst = imgIndex === 0;
    imgIndex += 1;
    let next = tag.replace(/\bsrc=(["'])(.*?)\1/i, (m, quote, url) => `src=${quote}${downsizeUnsplashUrl(url)}${quote}`);
    if (!/\bdecoding=/i.test(next)) {
      next = next.replace(/<img\b/i, '<img decoding="async"');
    }
    if (!isFirst && !/\bloading=/i.test(next)) {
      next = next.replace(/<img\b/i, '<img loading="lazy"');
    }
    return next;
  });

  return out;
}
