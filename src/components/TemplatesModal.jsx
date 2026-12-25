import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, ArrowLeft, Eye, LayoutTemplate, Loader2, Monitor, Search, Smartphone, Sparkles, X,
} from 'lucide-react';
import Modal from './Modal';
import {
  WEBSITE_TEMPLATES,
  buildTemplatePreviewHtml,
  buildTemplateThumbnailHtml,
  filterTemplates,
  getTemplateTabs,
  groupTemplatesByType,
  loadTemplateHtml,
} from '../lib/templates';

const THUMB_VIEWPORT_WIDTH = 1280;
const THUMB_VIEWPORT_HEIGHT = 800;

const ICON_BTN = 'inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/60 dark:text-white/60 dark:hover:bg-white/10 dark:hover:text-white';

// Fetches a template's HTML so iframes render via `srcDoc`, which avoids
// `frame-ancestors 'none'` CSP blocks on same-origin URLs.
function useTemplateHtml(template) {
  const [state, setState] = useState({ file: null, html: '', error: '' });

  useEffect(() => {
    if (!template?.file) return undefined;
    const controller = new AbortController();
    loadTemplateHtml(template, { signal: controller.signal })
      .then((html) => {
        if (!controller.signal.aborted) {
          setState({ file: template.file, html, error: '' });
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setState({ file: template.file, html: '', error: err?.message || 'Preview unavailable.' });
        }
      });
    return () => controller.abort();
  }, [template]);

  const current = state.file === template?.file;
  return {
    html: current ? state.html : '',
    error: current ? state.error : '',
    loading: Boolean(template?.file) && !current,
  };
}

// Scaled live miniature preview of a template HTML file so adding a new file
// to `public/templates/` needs no manual screenshot.
function TemplateThumbnail({ template }) {
  const frameRef = useRef(null);
  const [scale, setScale] = useState(0.24);
  const [loadedFile, setLoadedFile] = useState(null);
  const { html, error } = useTemplateHtml(template);
  const thumbnailHtml = useMemo(() => (html ? buildTemplateThumbnailHtml(html) : ''), [html]);
  const loaded = Boolean(thumbnailHtml) && loadedFile === template.file;

  // Reveal the thumbnail even if a slow external font or image delays iframe `load`.
  useEffect(() => {
    if (!thumbnailHtml || loadedFile === template.file) return undefined;
    const timer = window.setTimeout(() => setLoadedFile(template.file), 1200);
    return () => window.clearTimeout(timer);
  }, [thumbnailHtml, loadedFile, template.file]);

  useEffect(() => {
    const el = frameRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const update = () => {
      const width = el.clientWidth;
      if (width > 0) setScale(width / THUMB_VIEWPORT_WIDTH);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={frameRef}
      className="relative aspect-[16/10] w-full overflow-hidden bg-slate-100 dark:bg-black/40"
    >
      {!loaded && !error && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-100 text-slate-400 dark:bg-[#1e1e24] dark:text-white/30">
          <Loader2 size={18} className="animate-spin" aria-hidden="true" />
        </div>
      )}
      {error && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-slate-100 px-4 text-center text-xs text-slate-500 dark:bg-[#1e1e24] dark:text-white/50">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      {thumbnailHtml && (
        <iframe
          srcDoc={thumbnailHtml}
          title={`${template.name} preview`}
          tabIndex={-1}
          aria-hidden="true"
          sandbox="allow-scripts"
          onLoad={() => setLoadedFile(template.file)}
          className={`pointer-events-none absolute left-0 top-0 origin-top-left border-0 bg-white transition-opacity duration-300 ${loaded ? 'opacity-100' : 'opacity-0'}`}
          style={{
            width: THUMB_VIEWPORT_WIDTH,
            height: THUMB_VIEWPORT_HEIGHT,
            transform: `scale(${scale})`,
          }}
        />
      )}
    </div>
  );
}

function TemplateCard({ template, isBusy, onPreview, onSelect }) {
  return (
    <li className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-surface transition-all duration-200 hover:border-slate-300 hover:shadow-md dark:border-white/10 dark:bg-white/[0.03] dark:hover:border-white/20">
      <button
        type="button"
        onClick={onPreview}
        disabled={isBusy}
        className="relative block w-full overflow-hidden border-b border-slate-200 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-400/60 dark:border-white/10"
        aria-label={`Preview ${template.name}`}
      >
        {/* Subtle browser chrome strip */}
        <div className="flex items-center gap-1.5 border-b border-slate-200/80 bg-slate-50 px-3 py-1.5 dark:border-white/10 dark:bg-white/[0.04]">
          <span className="h-2 w-2 rounded-full bg-slate-300 dark:bg-white/20" aria-hidden="true" />
          <span className="h-2 w-2 rounded-full bg-slate-300 dark:bg-white/20" aria-hidden="true" />
          <span className="h-2 w-2 rounded-full bg-slate-300 dark:bg-white/20" aria-hidden="true" />
          <span className="ml-2 truncate text-[10px] font-medium text-slate-400 dark:text-white/35">
            {template.id}.html
          </span>
        </div>
        <TemplateThumbnail template={template} />
        <span className="pointer-events-none absolute inset-0 top-7 flex items-center justify-center bg-slate-950/0 opacity-0 transition-all duration-200 group-hover:bg-slate-950/25 group-hover:opacity-100">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1.5 text-xs font-semibold text-slate-900 shadow-sm">
            <Eye size={13} aria-hidden="true" />
            Live preview
          </span>
        </span>
      </button>

      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
              {template.category}
            </span>
          </div>
          <h4 className="truncate text-[15px] font-semibold text-slate-900 dark:text-white">
            {template.name}
          </h4>
          {template.description && (
            <p className="line-clamp-2 text-xs leading-relaxed text-slate-500 dark:text-white/60">
              {template.description}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={onPreview}
            disabled={isBusy}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/60 disabled:opacity-50 dark:border-white/12 dark:text-white/80 dark:hover:bg-white/10"
          >
            <Eye size={14} aria-hidden="true" />
            Preview
          </button>
          <button
            type="button"
            onClick={onSelect}
            disabled={isBusy}
            className="brand-fill-text inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-brand px-3.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-brand-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/60 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isBusy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Sparkles size={14} aria-hidden="true" />}
            {isBusy ? 'Opening…' : 'Use template'}
          </button>
        </div>
      </div>
    </li>
  );
}

// Starter templates catalog opened from the side menu.
// Users can browse by type (website, app, game), search, inspect a live desktop/mobile preview,
// and launch any template directly into its studio to edit with AI.
export default function TemplatesModal({ onSelectTemplate, onClose, templates = WEBSITE_TEMPLATES }) {
  const [type, setType] = useState('all');
  const [query, setQuery] = useState('');
  const [previewId, setPreviewId] = useState(null);
  const [previewDevice, setPreviewDevice] = useState('desktop'); // 'desktop' | 'mobile'
  const [loadingId, setLoadingId] = useState(null);
  const [error, setError] = useState('');

  const tabs = useMemo(() => getTemplateTabs(templates), [templates]);
  const visible = useMemo(
    () => filterTemplates(templates, { type, query }),
    [templates, type, query],
  );
  const groups = useMemo(() => groupTemplatesByType(visible), [visible]);
  const activePreview = useMemo(
    () => templates.find((template) => template.id === previewId) || null,
    [templates, previewId],
  );
  const previewDoc = useTemplateHtml(activePreview);
  const previewHtml = useMemo(() => buildTemplatePreviewHtml(previewDoc.html), [previewDoc.html]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented || loadingId) return;
      event.preventDefault();
      if (activePreview) setPreviewId(null);
      else onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [activePreview, loadingId, onClose]);

  const handleUse = async (template) => {
    if (loadingId) return;
    setError('');
    setLoadingId(template.id);
    try {
      await onSelectTemplate(template);
    } catch (err) {
      setError(err?.message || 'Could not open this template. Please try again.');
      setLoadingId(null);
    }
  };

  let body;
  if (activePreview) {
    const isBusy = loadingId === activePreview.id;
    body = (
      <>
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 sm:px-6 dark:border-white/10">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setPreviewId(null)}
              disabled={Boolean(loadingId)}
              aria-label="Back to templates"
              className={`${ICON_BTN} shrink-0 disabled:opacity-50`}
            >
              <ArrowLeft size={18} strokeWidth={2.5} aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <h2 id="templates-modal-title" className="truncate text-base font-semibold text-slate-900 dark:text-white">
                {activePreview.name}
              </h2>
              <p className="truncate text-xs text-slate-500 dark:text-white/55">{activePreview.category}</p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <div
              role="group"
              aria-label="Preview device"
              className="hidden items-center rounded-lg bg-slate-100 p-0.5 sm:inline-flex dark:bg-black/35 dark:ring-1 dark:ring-white/10"
            >
              <button
                type="button"
                onClick={() => setPreviewDevice('desktop')}
                aria-pressed={previewDevice === 'desktop'}
                className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors ${
                  previewDevice === 'desktop'
                    ? 'bg-surface text-slate-900 shadow-sm dark:bg-white/12 dark:text-white dark:shadow-none'
                    : 'text-slate-500 hover:text-slate-800 dark:text-white/60 dark:hover:text-white'
                }`}
              >
                <Monitor size={14} aria-hidden="true" />
                Desktop
              </button>
              <button
                type="button"
                onClick={() => setPreviewDevice('mobile')}
                aria-pressed={previewDevice === 'mobile'}
                className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors ${
                  previewDevice === 'mobile'
                    ? 'bg-surface text-slate-900 shadow-sm dark:bg-white/12 dark:text-white dark:shadow-none'
                    : 'text-slate-500 hover:text-slate-800 dark:text-white/60 dark:hover:text-white'
                }`}
              >
                <Smartphone size={14} aria-hidden="true" />
                Mobile
              </button>
            </div>

            <button
              type="button"
              onClick={() => handleUse(activePreview)}
              disabled={Boolean(loadingId)}
              className="brand-fill-text inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/60 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isBusy ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Sparkles size={15} aria-hidden="true" />}
              {isBusy ? 'Opening…' : 'Use template'}
            </button>

            <button
              type="button"
              onClick={onClose}
              disabled={Boolean(loadingId)}
              aria-label="Close"
              className={ICON_BTN}
            >
              <X size={18} strokeWidth={2.5} aria-hidden="true" />
            </button>
          </div>
        </div>

        {error && (
          <div className="shrink-0 px-5 pt-3 sm:px-6">
            <p className="flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/15 dark:text-red-200" role="alert">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </p>
          </div>
        )}

        <div className="flex min-h-0 flex-1 items-stretch justify-center overflow-hidden bg-slate-100 p-3 sm:p-4 dark:bg-black/40">
          <div
            className={`relative h-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg transition-[width] duration-200 dark:border-white/15 ${
              previewDevice === 'mobile' ? 'w-[390px] max-w-full' : 'w-full'
            }`}
          >
            {previewDoc.loading && (
              <div className="absolute inset-0 flex items-center justify-center bg-slate-50 text-slate-400 dark:bg-[#1e1e24] dark:text-white/40">
                <Loader2 size={22} className="animate-spin" aria-hidden="true" />
              </div>
            )}
            {previewDoc.error && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center text-sm text-slate-600 dark:text-white/70">
                <AlertTriangle size={20} className="text-amber-500" aria-hidden="true" />
                <p>{previewDoc.error}</p>
              </div>
            )}
            {previewHtml && (
              <iframe
                srcDoc={previewHtml}
                title={`${activePreview.name} live preview`}
                sandbox="allow-scripts allow-forms"
                className="h-full w-full border-0 bg-white"
              />
            )}
          </div>
        </div>
      </>
    );
  } else {
    body = (
      <>
        <div className="store-modal-header flex shrink-0 items-start justify-between gap-4 px-5 pt-5 pb-4 sm:px-6 sm:pt-6">
          <div className="min-w-0">
            <p className="store-modal-subtitle mb-1.5 inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-indigo-600 dark:text-indigo-400">
              <LayoutTemplate size={13} aria-hidden="true" />
              Websites, apps &amp; games
            </p>
            <h2 id="templates-modal-title" className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl dark:text-white">
              Starter Templates
            </h2>
            <p className="store-modal-subtitle mt-1 text-sm text-slate-500 dark:text-white/60">
              Choose a ready-made template and start customizing it with AI right away.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={Boolean(loadingId)}
            aria-label="Close"
            className={`${ICON_BTN} -mr-1.5 -mt-1 shrink-0`}
          >
            <X size={18} strokeWidth={2.5} aria-hidden="true" />
          </button>
        </div>

        <div className="store-modal-toolbar flex shrink-0 flex-col gap-3 border-b border-slate-200 px-5 pb-4 sm:flex-row sm:items-center sm:px-6 dark:border-white/10">
          <div role="tablist" aria-label="Filter by type" className="inline-flex w-fit max-w-full overflow-x-auto rounded-lg bg-slate-100 p-0.5 dark:bg-black/30 dark:ring-1 dark:ring-white/10">
            {tabs.map(({ key, label, count }) => {
              const selected = type === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setType(key)}
                  className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/60 ${
                    selected
                      ? 'bg-surface text-slate-900 shadow-sm dark:bg-white/12 dark:text-white dark:shadow-none'
                      : 'text-slate-500 hover:text-slate-800 dark:text-white/60 dark:hover:text-white'
                  }`}
                >
                  {label}
                  <span className={`text-[11px] tabular-nums ${selected ? 'text-slate-500 dark:text-white/60' : 'text-slate-400 dark:text-slate-500'}`}>
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
          <label className="relative sm:ml-auto sm:w-64">
            <span className="sr-only">Search templates</span>
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search templates"
              className="h-9 w-full rounded-lg border border-slate-300 bg-transparent pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 dark:border-white/15 dark:text-white"
            />
          </label>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto custom-scrollbar">
          {error && (
            <div className="px-5 pt-4 sm:px-6">
              <p className="flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2.5 text-sm text-red-700 dark:bg-red-500/15 dark:text-red-200" role="alert">
                <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </p>
            </div>
          )}

          {visible.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <p className="text-sm font-medium text-slate-600 dark:text-white/70">
                {query.trim()
                  ? `No templates match “${query.trim()}”.`
                  : `${tabs.find(({ key }) => key === type)?.label} are coming soon.`}
              </p>
              {(query.trim() || type !== 'all') && (
                <button
                  type="button"
                  onClick={() => { setType('all'); setQuery(''); }}
                  className="mt-3 text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  Show all templates
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="space-y-8 p-5 sm:p-6">
                {groups.map((group) => (
                  <section key={group.key} aria-labelledby={`templates-${group.key}`}>
                    <h3 id={`templates-${group.key}`} className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">
                      {group.label}
                    </h3>
                    <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                      {group.templates.map((template) => (
                        <TemplateCard
                          key={template.id}
                          template={template}
                          isBusy={loadingId === template.id}
                          onPreview={() => {
                            setError('');
                            setPreviewDevice('desktop');
                            setPreviewId(template.id);
                          }}
                          onSelect={() => handleUse(template)}
                        />
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
              <p className="px-5 pb-5 text-center text-xs font-medium text-slate-400 sm:px-6 sm:pb-6 dark:text-white/40">
                More coming soon
              </p>
            </>
          )}
        </div>
      </>
    );
  }

  return (
    <Modal
      zIndex={60}
      scrimClass={`fixed inset-0 bg-scrim backdrop-blur-sm flex items-center justify-center animate-fade-in ${
        activePreview ? 'p-2 sm:p-4' : 'p-2 sm:p-6'
      }`}
      cardClass={`store-modal-card w-full bg-surface rounded-2xl border border-slate-200 shadow-2xl dark:bg-[#17171c] dark:border-white/12 dark:shadow-[0_24px_64px_-16px_rgb(0_0_0/0.9)] overflow-clip flex flex-col animate-scale-in ${
        activePreview
          ? 'max-w-6xl h-[calc(100dvh-1rem)] sm:h-[calc(100dvh-2rem)] lg:h-[min(960px,92dvh)]'
          : 'max-w-5xl max-h-[calc(100dvh-1rem)] sm:max-h-[min(860px,90dvh)]'
      }`}
      cardProps={{ role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'templates-modal-title' }}
    >
      {body}
    </Modal>
  );
}
