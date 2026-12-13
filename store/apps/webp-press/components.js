import {jsxs as _jsxs, jsx as _jsx, Fragment as _Fragment} from "react/jsx-runtime"; function _optionalChain(ops) { let lastAccessLHS = undefined; let value = ops[0]; let i = 1; while (i < ops.length) { const op = ops[i]; const fn = ops[i + 1]; i += 2; if ((op === 'optionalAccess' || op === 'optionalCall') && value == null) { return undefined; } if (op === 'access' || op === 'optionalAccess') { lastAccessLHS = value; value = fn(value); } else if (op === 'call' || op === 'optionalCall') { value = fn((...args) => value.call(lastAccessLHS, ...args)); lastAccessLHS = undefined; } } return value; }window.App = window.App || {};
import { useRef, useState, useEffect } from 'react';
import {
  UploadCloud, ImagePlus, Download, Eye, X, CheckCircle2, AlertTriangle,
  Loader2, FileImage, TrendingDown, Trash2, Clock, ShieldCheck, Layers, Gauge,
} from 'lucide-react';

// @section: drop-zone
App.DropZone = function DropZone({ onFiles, compact }) {
  const inputRef = useRef(null);
  const [over, setOver] = useState(false);

  const handle = (list) => {
    const files = Array.from(list || []);
    if (files.length) onFiles(files);
  };

  return (
    _jsxs('div', {
      onDragOver: (e) => { e.preventDefault(); setOver(true); },
      onDragLeave: () => setOver(false),
      onDrop: (e) => { e.preventDefault(); setOver(false); handle(e.dataTransfer.files); },
      onClick: () => _optionalChain([inputRef, 'access', _ => _.current, 'optionalAccess', _2 => _2.click, 'call', _3 => _3()]),
      role: "button",
      tabIndex: 0,
      onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') _optionalChain([inputRef, 'access', _4 => _4.current, 'optionalAccess', _5 => _5.click, 'call', _6 => _6()]); },
      className: `group cursor-pointer rounded-2xl border-2 border-dashed transition-all duration-200 dropzone-surface shadow-sm
        ${over ? 'border-blue-500 !bg-blue-50/70 scale-[1.01]' : 'border-slate-300/90 hover:border-blue-400'}
        ${compact ? 'px-4 py-5' : 'px-5 py-10 md:py-14'}`,
 children: [
      _jsx('input', {
        ref: inputRef,
        type: "file",
        accept: ".jpg,.jpeg,.png,image/jpeg,image/png",
        multiple: true,
        className: "hidden",
        onChange: (e) => { handle(e.target.files); e.target.value = ''; },}
      )
      , _jsxs('div', { className: `flex ${compact ? 'flex-row items-center gap-4' : 'flex-col items-center text-center gap-4'}`, children: [
        _jsx('div', { className: `flex items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 to-blue-950 text-white shadow-lg shadow-blue-900/25 ring-4 ring-blue-100 transition-transform group-hover:-translate-y-0.5
          ${compact ? 'w-12 h-12 shrink-0' : 'w-16 h-16'}`, children: 
          compact ? _jsx(ImagePlus, { size: 22,} ) : _jsx(UploadCloud, { size: 30,} )
        })
        , _jsxs('div', { className: "min-w-0", children: [
          _jsx('p', { className: `font-semibold text-slate-900 tracking-tight ${compact ? 'text-base' : 'text-lg md:text-xl'}`, children: 
            compact ? 'Add more images' : 'Drop images here or tap to browse'
          })
          , _jsx('p', { className: "text-sm text-slate-500 mt-1"  , children: 
            compact ? 'JPG, JPEG and PNG · processed on your device' : 'Batch supported · processed securely on your device'
          })
          , !compact && (
            _jsxs('div', { className: "mt-5 flex flex-col items-center gap-4"    , children: [
              _jsx('div', { className: "flex items-center gap-2"  , children: 
                ['JPG', 'JPEG', 'PNG'].map((t) => (
                  _jsx('span', { className: "px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 text-[11px] font-semibold tracking-wider text-slate-600"         , children: t}, t)
                ))
              })
              , _jsx('span', { className: "inline-flex items-center h-11 px-5 rounded-xl bg-blue-900 group-hover:bg-blue-800 text-white text-sm font-semibold shadow-md shadow-blue-900/20 transition"            , children: "Browse files" })
            ]})
          )
        ]})
      ]})
    ]})
  );
};

// @section: stat-card
App.StatCard = function StatCard({ icon: Icon, label, value, sub, tone = 'blue' }) {
  const tones = {
    blue: 'bg-blue-50 text-blue-700',
    green: 'bg-emerald-50 text-emerald-700',
    navy: 'bg-slate-100 text-blue-950',
  };
  return (
    _jsxs('div', { className: "card-surface rounded-2xl p-4 lg:p-5 flex items-center gap-3.5 min-w-0"       , children: [
      _jsx('div', { className: `w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${tones[tone]}`, children: 
        _jsx(Icon, { size: 20,} )
      })
      , _jsxs('div', { className: "min-w-0", children: [
        _jsx('p', { className: "text-[11px] font-semibold text-slate-500 uppercase tracking-wider truncate"     , children: label})
        , _jsx('p', { className: "text-xl font-bold text-slate-900 truncate tabular-nums tracking-tight mt-0.5"      , children: value})
        , sub && _jsx('p', { className: "text-xs text-slate-500 truncate"  , children: sub})
      ]})
    ]})
  );
};

// @section: savings-badge
App.SavingsBadge = function SavingsBadge({ pct }) {
  const good = pct > 0;
  return (
    _jsxs('span', { className: `inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold
      ${good ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`, children: [
      _jsx(TrendingDown, { size: 12, className: good ? '' : 'rotate-180',} )
      , good ? `−${pct}%` : `+${Math.abs(pct)}%`
    ]})
  );
};

// @section: file-card
App.FileCard = function FileCard({ item, onPreview, onDownload, onRemove }) {
  const done = item.status === 'done';
  const pct = done ? App.savingsPct(item.originalSize, item.webpBlob.size) : 0;

  return (
    _jsxs('div', { className: "anim-card card-surface card-hover rounded-2xl p-3 md:p-3.5 flex gap-3 items-center min-w-0"         , children: [
      _jsxs('button', {
        onClick: () => done && onPreview(item),
        className: "relative w-16 h-16 md:w-20 md:h-20 shrink-0 rounded-xl overflow-hidden checker border border-slate-100"          ,
        'aria-label': `Preview ${item.name}`,
 children: [
        _jsx('img', { src: item.origUrl, alt: item.name, className: "w-full h-full object-cover"  ,} )
        , item.status === 'processing' && (
          _jsx('div', { className: "absolute inset-0 bg-white/70 flex items-center justify-center"     , children: 
            _jsx(Loader2, { size: 20, className: "animate-spin text-blue-700" ,} )
          })
        )
      ]})

      , _jsxs('div', { className: "flex-1 min-w-0" , children: [
        _jsx('p', { className: "font-semibold text-sm text-slate-900 truncate"   , children: item.name})
        , done && (
          _jsxs(_Fragment, { children: [
            _jsxs('div', { className: "flex items-center gap-2 mt-1 text-xs text-slate-500 flex-wrap"      , children: [
              _jsx('span', { className: "line-through", children: App.formatBytes(item.originalSize)})
              , _jsx('span', { children: "→"})
              , _jsx('span', { className: "font-semibold text-blue-900" , children: App.formatBytes(item.webpBlob.size)})
              , _jsx(App.SavingsBadge, { pct: pct,} )
            ]})
            , _jsxs('p', { className: "text-xs text-slate-400 mt-0.5"  , children: [item.width, "×", item.height, "px"]})
          ]})
        )
        , item.status === 'queued' && _jsxs('p', { className: "text-xs text-slate-500 mt-1"  , children: ["Waiting… · "  , App.formatBytes(item.originalSize)]})
        , item.status === 'processing' && (
          _jsx('div', { className: "mt-2 h-1.5 w-full max-w-[180px] rounded-full bg-slate-100 overflow-hidden"      , children: 
            _jsx('div', { className: "h-full w-2/5 bg-blue-600 rounded-full indet-bar"    ,} )
          })
        )
        , item.status === 'error' && (
          _jsxs('p', { className: "text-xs text-red-600 mt-1 flex items-center gap-1"     , children: [_jsx(AlertTriangle, { size: 12,} ), " " , item.error]})
        )
      ]})

      , _jsxs('div', { className: "flex items-center gap-1 shrink-0"   , children: [
        done && (
          _jsxs(_Fragment, { children: [
            _jsx('button', { onClick: () => onPreview(item), className: "w-11 h-11 rounded-xl hover:bg-slate-100 active:bg-slate-200 flex items-center justify-center text-slate-600 transition"         , 'aria-label': "Compare", children: 
              _jsx(Eye, { size: 19,} )
            })
            , _jsx('button', { onClick: () => onDownload(item), className: "w-11 h-11 rounded-xl bg-blue-50 hover:bg-blue-100 active:bg-blue-200 flex items-center justify-center text-blue-800 transition"          , 'aria-label': "Download", children: 
              _jsx(Download, { size: 19,} )
            })
          ]})
        )
        , !done && item.status !== 'processing' && (
          _jsx('button', { onClick: () => onRemove(item.id), className: "w-11 h-11 rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-400 transition"        , 'aria-label': "Remove", children: 
            _jsx(X, { size: 19,} )
          })
        )
      ]})
    ]})
  );
};

// @section: compare-sheet
App.CompareSheet = function CompareSheet({ item, onClose, onDownload }) {
  const [view, setView] = useState('side');
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
  }, [onClose]);

  if (!item) return null;
  const newSize = item.webpBlob.size;
  const pct = App.savingsPct(item.originalSize, newSize);
  const saved = item.originalSize - newSize;

  return (
    _jsxs('div', { className: "fixed inset-0 z-50 flex items-end md:items-center justify-center"      , children: [
      _jsx('div', { className: "absolute inset-0 bg-slate-900/50 backdrop-blur-sm anim-fade"    , onClick: onClose,} )
      , _jsxs('div', { className: "anim-sheet relative w-full md:max-w-5xl bg-white rounded-t-3xl md:rounded-2xl shadow-2xl max-h-[92dvh] flex flex-col safe-bottom md:pb-0 md:mx-6"             , children: [
        _jsx('div', { className: "md:hidden flex justify-center pt-2.5"   , children: 
          _jsx('div', { className: "w-10 h-1.5 rounded-full bg-slate-300"   ,} )
        })
        , _jsxs('div', { className: "flex items-center justify-between gap-3 px-5 pt-3 pb-3 md:pt-5 border-b border-slate-100"         , children: [
          _jsxs('div', { className: "min-w-0", children: [
            _jsx('p', { className: "text-xs font-semibold text-blue-700 uppercase tracking-wide"    , children: "Before / After"  })
            , _jsx('h3', { className: "font-bold text-slate-900 truncate"  , children: item.name})
          ]})
          , _jsx('button', { onClick: onClose, className: "w-11 h-11 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center shrink-0"        , 'aria-label': "Close", children: 
            _jsx(X, { size: 20,} )
          })
        ]})

        , _jsxs('div', { className: "overflow-y-auto px-5 py-4"  , children: [
          /* @section: compare-stats */
          _jsxs('div', { className: "grid grid-cols-3 gap-2 md:gap-3 mb-4"    , children: [
            _jsxs('div', { className: "rounded-xl bg-slate-50 p-3"  , children: [
              _jsx('p', { className: "text-[11px] uppercase tracking-wide text-slate-500 font-medium"    , children: "Original"})
              , _jsx('p', { className: "font-bold text-slate-900 text-sm md:text-lg"   , children: App.formatBytes(item.originalSize)})
            ]})
            , _jsxs('div', { className: "rounded-xl bg-blue-50 p-3"  , children: [
              _jsx('p', { className: "text-[11px] uppercase tracking-wide text-blue-700 font-medium"    , children: "WebP"})
              , _jsx('p', { className: "font-bold text-blue-900 text-sm md:text-lg"   , children: App.formatBytes(newSize)})
            ]})
            , _jsxs('div', { className: `rounded-xl p-3 ${pct > 0 ? 'bg-emerald-50' : 'bg-amber-50'}`, children: [
              _jsx('p', { className: `text-[11px] uppercase tracking-wide font-medium ${pct > 0 ? 'text-emerald-700' : 'text-amber-700'}`, children: pct > 0 ? 'Saved' : 'Larger'})
              , _jsx('p', { className: `font-bold text-sm md:text-lg ${pct > 0 ? 'text-emerald-800' : 'text-amber-800'}`, children: 
                pct > 0 ? `${pct}%` : `${Math.abs(pct)}%`
              })
            ]})
          ]})

          /* @section: compare-toggle */
          , _jsx('div', { className: "inline-flex rounded-xl bg-slate-100 p-1 mb-4"    , children: 
            [['side', 'Side by side'], ['stack', 'Full width']].map(([k, l]) => (
              _jsx('button', { onClick: () => setView(k),
                className: `px-4 h-9 rounded-lg text-sm font-medium transition ${view === k ? 'bg-white shadow text-blue-900' : 'text-slate-600'}`, children: 
                l
              }, k)
            ))
          })

          /* @section: compare-images */
          , _jsx('div', { className: `grid gap-3 ${view === 'side' ? 'grid-cols-2' : 'grid-cols-1'}`, children: 
            [
              { label: `Original · ${item.type}`, url: item.origUrl, size: item.originalSize },
              { label: 'WebP', url: item.webpUrl, size: newSize, accent: true },
            ].map((p) => (
              _jsxs('figure', { className: "min-w-0", children: [
                _jsx('div', { className: `rounded-xl overflow-hidden checker border ${p.accent ? 'border-blue-200' : 'border-slate-200'}`, children: 
                  _jsx('img', { src: p.url, alt: `${p.label} version of ${item.name}`, className: `w-full object-contain ${view === 'side' ? 'h-40 md:h-80' : 'max-h-[60dvh]'}`,} )
                })
                , _jsxs('figcaption', { className: "flex items-center justify-between mt-2 text-xs gap-2"     , children: [
                  _jsx('span', { className: `font-semibold truncate ${p.accent ? 'text-blue-800' : 'text-slate-600'}`, children: p.label})
                  , _jsx('span', { className: "text-slate-500 shrink-0" , children: App.formatBytes(p.size)})
                ]})
              ]}, p.label)
            ))
          })

          , _jsxs('p', { className: "text-xs text-slate-500 mt-4"  , children: [
            item.width, "×", item.height, "px · dimensions preserved · encoded at quality "        , Math.round(item.quality * 100)
            , saved > 0 ? ` · ${App.formatBytes(saved)} smaller` : ''
          ]})
        ]})

        , _jsxs('div', { className: "px-5 py-4 border-t border-slate-100 flex gap-2 md:justify-end"      , children: [
          _jsx('button', { onClick: onClose, className: "flex-1 md:flex-none h-12 px-5 rounded-xl bg-slate-100 hover:bg-slate-200 font-semibold text-slate-700 transition"         , children: "Close"})
          , _jsxs('button', { onClick: () => onDownload(item), className: "flex-1 md:flex-none h-12 px-5 rounded-xl bg-blue-900 hover:bg-blue-800 text-white font-semibold flex items-center justify-center gap-2 transition"             , children: [
            _jsx(Download, { size: 18,} ), " Download WebP"
          ]})
        ]})
      ]})
    ]})
  );
};

// @section: history-view
App.HistoryView = function HistoryView({ history, onClear }) {
  const [confirm, setConfirm] = useState(false);
  const totalOrig = history.reduce((s, h) => s + h.originalSize, 0);
  const totalNew = history.reduce((s, h) => s + h.newSize, 0);
  const pct = App.savingsPct(totalOrig, totalNew);

  return (
    _jsxs('div', { className: "space-y-5", children: [
      _jsxs('div', { className: "grid grid-cols-1 sm:grid-cols-3 gap-3"   , children: [
        _jsx(App.StatCard, { icon: Layers, label: "Images converted" , value: history.length, tone: "navy",} )
        , _jsx(App.StatCard, { icon: TrendingDown, label: "Total saved" , value: App.formatBytes(Math.max(0, totalOrig - totalNew)), sub: `${App.formatBytes(totalOrig)} → ${App.formatBytes(totalNew)}`, tone: "green",} )
        , _jsx(App.StatCard, { icon: Gauge, label: "Average reduction" , value: `${history.length ? pct : 0}%`, tone: "blue",} )
      ]})

      , _jsxs('div', { className: "card-surface rounded-2xl overflow-hidden"  , children: [
        _jsxs('div', { className: "flex items-center justify-between px-5 py-4 border-b border-slate-100 gap-2 bg-slate-50/60"        , children: [
          _jsx('h3', { className: "font-semibold text-slate-900 tracking-tight"  , children: "Recent conversions" })
          , history.length > 0 && (
            confirm ? (
              _jsxs('div', { className: "flex items-center gap-2"  , children: [
                _jsx('button', { onClick: () => setConfirm(false), className: "h-10 px-3 rounded-lg text-sm font-medium text-slate-600 hover:bg-slate-100"      , children: "Cancel"})
                , _jsx('button', { onClick: () => { onClear(); setConfirm(false); }, className: "h-10 px-3 rounded-lg text-sm font-semibold bg-red-600 text-white hover:bg-red-700"       , children: "Clear all" })
              ]})
            ) : (
              _jsxs('button', { onClick: () => setConfirm(true), className: "h-10 px-3 rounded-lg text-sm font-medium text-slate-500 hover:bg-slate-100 flex items-center gap-1.5"         , children: [
                _jsx(Trash2, { size: 16,} ), " Clear"
              ]})
            )
          )
        ]})
        , history.length === 0 ? (
          _jsxs('div', { className: "py-14 px-6 text-center"  , children: [
            _jsx('div', { className: "w-14 h-14 rounded-2xl bg-slate-100 flex items-center justify-center mx-auto text-slate-400"        , children: _jsx(Clock, { size: 26,} )})
            , _jsx('p', { className: "font-semibold text-slate-800 mt-3"  , children: "No conversions yet"  })
            , _jsx('p', { className: "text-sm text-slate-500 mt-1"  , children: "Converted files will be logged here with their savings."        })
          ]})
        ) : (
          _jsx('ul', { className: "divide-y divide-slate-100" , children: 
            history.map((h) => (
              _jsxs('li', { className: "flex items-center gap-3 px-5 py-3 min-h-[64px] hover:bg-slate-50/70 transition"       , children: [
                _jsx('div', { className: "w-10 h-10 rounded-xl bg-blue-50 text-blue-800 flex items-center justify-center shrink-0"        , children: _jsx(FileImage, { size: 18,} )})
                , _jsxs('div', { className: "flex-1 min-w-0" , children: [
                  _jsx('p', { className: "text-sm font-semibold text-slate-900 truncate"   , children: h.name})
                  , _jsxs('p', { className: "text-xs text-slate-500 truncate"  , children: [App.formatDate(h.date), " · "  , h.width, "×", h.height]})
                ]})
                , _jsxs('div', { className: "text-right shrink-0" , children: [
                  _jsx('p', { className: "text-sm font-semibold text-blue-900"  , children: App.formatBytes(h.newSize)})
                  , _jsx(App.SavingsBadge, { pct: App.savingsPct(h.originalSize, h.newSize),} )
                ]})
              ]}, h.id)
            ))
          })
        )
      ]})
      , _jsxs('p', { className: "text-xs text-slate-500 flex items-center gap-1.5"    , children: [_jsx(ShieldCheck, { size: 14,} ), " Only file names and sizes are stored on this device. Images never leave your browser."               ]})
    ]})
  );
};

App.Icons = { CheckCircle2, ShieldCheck };
