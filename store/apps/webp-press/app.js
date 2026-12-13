import {jsxs as _jsxs, jsx as _jsx, Fragment as _Fragment} from "react/jsx-runtime";window.App = window.App || {};
import { useState, useEffect, useRef, useCallback } from 'react';
import { createRoot } from 'react-dom/client';
import { zipSync } from 'fflate';
import {
  Repeat, History, Download, Trash2, ShieldCheck, Zap, Archive, Loader2,
  AlertTriangle, Layers, TrendingDown, Gauge, Sparkles,
} from 'lucide-react';

// @section: helpers
const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

// Starts a download and returns the object URL (kept alive so fallback links keep working).
const triggerDownload = (blob, name) => {
  const file = blob instanceof File ? blob : new File([blob], name, { type: blob.type || 'application/octet-stream' });
  const url = URL.createObjectURL(file);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => a.remove(), 0);
  } catch (e2) {}
  return { url, name, file, isImage: /^image\//.test(file.type) };
};

const toDataUrl = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});

const canSaveAs = () => typeof window.showSaveFilePicker === 'function';

const canShareFile = (file) => {
  try { return !!(navigator.canShare && navigator.canShare({ files: [file] })); } catch (e3) { return false; }
};

const TABS = [
  { id: 'convert', label: 'Convert', icon: Repeat },
  { id: 'history', label: 'History', icon: History },
];

// @section: app-root
function AppRoot() {
  const [tab, setTab] = useState(() => App.store.load(App.TAB_KEY, 'convert'));
  const [items, setItems] = useState([]);
  const [history, setHistory] = useState(() => App.store.load(App.HISTORY_KEY, []));
  const [preview, setPreview] = useState(null);
  const [zipping, setZipping] = useState(false);
  const [supported, setSupported] = useState(true);
  const [toast, setToast] = useState(null);
  const [dl, setDl] = useState(null);
  const busyRef = useRef(false);
  const dlTimer = useRef(null);

  // @section: download-fallback-state
  const [viewer, setViewer] = useState(false);

  const startDownload = useCallback((blob, name) => {
    const info = triggerDownload(blob, name);
    setViewer(false);
    setDl((prev) => {
      if (prev) setTimeout(() => URL.revokeObjectURL(prev.url), 60000);
      return info;
    });
    if (info.isImage) {
      toDataUrl(info.file)
        .then((dataUrl) => setDl((prev) => (prev && prev.url === info.url ? { ...prev, dataUrl } : prev)))
        .catch(() => {});
    }
    clearTimeout(dlTimer.current);
    dlTimer.current = setTimeout(() => setDl((prev) => prev), 0);
  }, []);

  const closeDl = () => {
    clearTimeout(dlTimer.current);
    setViewer(false);
    setDl((prev) => { if (prev) setTimeout(() => URL.revokeObjectURL(prev.url), 60000); return null; });
  };

  const saveAs = async () => {
    if (!dl) return;
    const ext = dl.name.split('.').pop().toLowerCase();
    const mime = dl.file.type || 'application/octet-stream';
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: dl.name,
        types: [{ description: ext.toUpperCase() + ' file', accept: { [mime]: ['.' + ext] } }],
      });
      const w = await handle.createWritable();
      await w.write(dl.file);
      await w.close();
      showToast('Saved ' + dl.name);
      closeDl();
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      showToast(dl.isImage ? 'Saving is blocked here — use “View image” instead' : 'Saving is blocked here — open the app in a new browser tab');
    }
  };

  const shareDl = async () => {
    if (!dl) return;
    try { await navigator.share({ files: [dl.file], title: dl.name }); } catch (e4) {}
  };

  useEffect(() => { App.store.save(App.TAB_KEY, tab); }, [tab]);
  useEffect(() => { App.store.save(App.HISTORY_KEY, history); }, [history]);
  useEffect(() => { App.checkWebPSupport().then(setSupported); }, []);

  const showToast = (msg) => {
    setToast(msg);
    clearTimeout(showToast.t);
    showToast.t = setTimeout(() => setToast(null), 2600);
  };

  // @section: add-files
  const addFiles = (files) => {
    const ok = files.filter(App.isAccepted);
    const rejected = files.length - ok.length;
    if (rejected) showToast(`${rejected} file${rejected > 1 ? 's' : ''} skipped — only JPG, JPEG and PNG`);
    if (!ok.length) return;
    const next = ok.map((f) => ({
      id: uid(),
      file: f,
      name: f.name,
      type: /png$/i.test(f.type || f.name) ? 'PNG' : 'JPG',
      originalSize: f.size,
      origUrl: URL.createObjectURL(f),
      status: 'queued',
    }));
    setItems((prev) => [...next, ...prev]);
    setTab('convert');
  };

  // @section: conversion-queue
  useEffect(() => {
    if (busyRef.current) return;
    const nextItem = [...items].reverse().find((i) => i.status === 'queued');
    if (!nextItem) return;
    busyRef.current = true;
    setItems((prev) => prev.map((i) => (i.id === nextItem.id ? { ...i, status: 'processing' } : i)));
    App.convertFile(nextItem.file)
      .then(({ blob, width, height, quality }) => {
        const webpUrl = URL.createObjectURL(blob);
        setItems((prev) => prev.map((i) =>
          i.id === nextItem.id ? { ...i, status: 'done', webpBlob: blob, webpUrl, width, height, quality } : i));
        setHistory((prev) => [{
          id: nextItem.id, name: App.webpName(nextItem.name), originalSize: nextItem.originalSize,
          newSize: blob.size, width, height, date: Date.now(),
        }, ...prev].slice(0, 200));
      })
      .catch((err) => {
        setItems((prev) => prev.map((i) =>
          i.id === nextItem.id ? { ...i, status: 'error', error: err.message || 'Conversion failed' } : i));
      })
      .finally(() => {
        busyRef.current = false;
        setItems((prev) => [...prev]);
      });
  }, [items]);

  // @section: actions
  const done = items.filter((i) => i.status === 'done');
  const pending = items.filter((i) => i.status === 'queued' || i.status === 'processing').length;
  const totalOrig = done.reduce((s, i) => s + i.originalSize, 0);
  const totalNew = done.reduce((s, i) => s + i.webpBlob.size, 0);

  const downloadOne = useCallback((item) => startDownload(item.webpBlob, App.webpName(item.name)), [startDownload]);

  const downloadZip = async () => {
    if (!done.length || zipping) return;
    if (done.length === 1) return downloadOne(done[0]);
    setZipping(true);
    try {
      const used = new Set();
      const entries = {};
      for (const item of done) {
        let name = App.webpName(item.name);
        let n = 1;
        while (used.has(name.toLowerCase())) {
          name = App.webpName(item.name).replace(/\.webp$/, `-${n++}.webp`);
        }
        used.add(name.toLowerCase());
        entries[name] = [new Uint8Array(await item.webpBlob.arrayBuffer()), { level: 0 }];
      }
      const zipped = zipSync(entries);
      startDownload(new Blob([zipped], { type: 'application/zip' }), `webp-press-${new Date().toISOString().slice(0, 10)}.zip`);
    } catch (e5) {
      showToast('Could not create ZIP');
    } finally {
      setZipping(false);
    }
  };

  const removeItem = (id) => setItems((prev) => {
    const it = prev.find((i) => i.id === id);
    if (it) { URL.revokeObjectURL(it.origUrl); if (it.webpUrl) URL.revokeObjectURL(it.webpUrl); }
    return prev.filter((i) => i.id !== id);
  });

  const clearAll = () => {
    if (pending) return;
    items.forEach((i) => { URL.revokeObjectURL(i.origUrl); if (i.webpUrl) URL.revokeObjectURL(i.webpUrl); });
    setItems([]);
  };

  const title = tab === 'convert' ? 'Convert' : 'History';

  return (
    _jsxs('div', { className: "min-h-[100dvh] md:flex bg-[#f5f7fb]"  , children: [
      /* @section: desktop-sidebar */
      _jsxs('aside', { className: "hidden md:flex md:flex-col md:w-20 lg:w-64 xl:w-72 shrink-0 bg-gradient-to-b from-[#0b1a36] to-[#102650] text-white border-r border-white/5 sticky top-0 h-[100dvh] safe-top transition-[width] duration-200"                  , style: { paddingLeft: 'env(safe-area-inset-left)' }, children: [
        _jsxs('div', { className: "py-7 flex items-center gap-3 md:justify-center md:px-0 lg:justify-start lg:px-6"       , children: [
          _jsx('div', { className: "w-10 h-10 rounded-xl bg-gradient-to-br from-blue-400 to-blue-600 text-white flex items-center justify-center shrink-0 shadow-lg shadow-black/30 ring-1 ring-white/20"              , children: _jsx(Layers, { size: 20,} )})
          , _jsxs('div', { className: "hidden lg:block" , children: [
            _jsx('p', { className: "font-bold text-[17px] leading-tight tracking-tight"   , children: "WebP Press" })
            , _jsx('p', { className: "text-[10px] font-semibold uppercase tracking-[0.14em] text-blue-300/80 mt-0.5"     , children: "Image Optimization" })
          ]})
        ]})
        , _jsx('div', { className: "mx-4 lg:mx-6 mb-5 h-px bg-white/10"    ,} )
        , _jsx('p', { className: "hidden lg:block px-6 pb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-blue-300/60"        , children: "Workspace"})
        , _jsx('nav', { className: "md:px-3 lg:px-3 space-y-1"  , children: 
          TABS.map(({ id, label, icon: Icon }) => (
            _jsxs('button', { onClick: () => setTab(id), title: label, 'aria-label': label,
              className: `relative w-full md:h-12 lg:h-11 md:px-0 lg:px-4 rounded-xl flex items-center md:justify-center lg:justify-start gap-3 text-sm font-medium transition
                ${tab === id ? 'bg-white/10 text-white ring-1 ring-white/10' : 'text-blue-200/80 hover:bg-white/5 hover:text-white'}`, children: [
              tab === id && _jsx('span', { className: "absolute -left-3 top-2.5 bottom-2.5 w-1 rounded-r-full bg-blue-400"      ,} )
              , _jsx(Icon, { size: 20, className: "shrink-0",} ), " " , _jsx('span', { className: "hidden lg:inline" , children: label})
              , id === 'history' && history.length > 0 && (
                _jsxs(_Fragment, { children: [
                  _jsx('span', { className: "hidden lg:inline ml-auto text-xs bg-white/10 rounded-full px-2 py-0.5"       , children: history.length})
                  , _jsx('span', { className: "lg:hidden absolute top-1.5 right-2 min-w-[18px] h-[18px] px-1 rounded-full bg-blue-500 text-[10px] font-bold flex items-center justify-center"             , children: history.length > 99 ? '99+' : history.length})
                ]})
              )
            ]}, id)
          ))
        })
        , _jsx('div', { className: "mt-auto pb-6 flex justify-center lg:hidden"    , title: "100% private — all conversion runs locally in your browser"         , children: 
          _jsx('div', { className: "w-11 h-11 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-blue-200"         , children: _jsx(ShieldCheck, { size: 18,} )})
        })
        , _jsx('div', { className: "hidden lg:block mt-auto p-5"   , children: 
          _jsxs('div', { className: "rounded-2xl bg-white/5 border border-white/10 p-4"    , children: [
            _jsxs('p', { className: "flex items-center gap-2 font-semibold text-sm"    , children: [_jsx(ShieldCheck, { size: 16,} ), " 100% private"  ]})
            , _jsx('p', { className: "text-xs text-blue-200 mt-1.5 leading-relaxed"   , children: "All conversion runs locally in your browser. No uploads, no servers, no AI services."             })
          ]})
        })
      ]})

      , _jsxs('div', { className: `flex-1 min-w-0 flex flex-col ${tab === 'convert' && items.length === 0 ? 'md:justify-center md:pb-12' : ''}`, children: [
        /* @section: mobile-app-bar */
        _jsx('header', { className: "md:hidden sticky top-0 z-30 bg-white/90 backdrop-blur border-b border-slate-200 safe-top safe-x"         , children: 
          _jsxs('div', { className: "h-14 px-4 flex items-center justify-between"    , children: [
            _jsxs('div', { className: "flex items-center gap-2.5"  , children: [
              _jsx('div', { className: "w-8 h-8 rounded-lg bg-gradient-to-br from-blue-500 to-blue-800 text-white flex items-center justify-center shadow-sm"          , children: _jsx(Layers, { size: 16,} )})
              , _jsx('h1', { className: "font-bold text-lg tracking-tight"  , children: tab === 'convert' ? 'WebP Press' : 'History'})
            ]})
            , tab === 'convert' && items.length > 0 && (
              _jsx('button', { onClick: clearAll, disabled: !!pending, className: "h-11 px-3 rounded-lg text-sm font-medium text-blue-800 disabled:text-slate-300"      , children: "Clear"})
            )
          ]})
        })

        /* @section: desktop-header */
        , _jsxs('header', { className: "hidden md:flex items-center justify-between gap-4 px-6 lg:px-10 pt-8 pb-2 w-full max-w-6xl mx-auto safe-top"            , children: [
          _jsxs('div', { children: [
            _jsxs('p', { className: "text-[11px] font-semibold uppercase tracking-[0.14em] text-blue-700 mb-1.5"     , children: ["Workspace " , _jsx('span', { className: "text-slate-300 mx-1" , children: "/"}), " " , _jsx('span', { className: "text-slate-500", children: title})]})
            , _jsx('h1', { className: "text-2xl lg:text-[28px] font-bold text-slate-900 tracking-tight"    , children: title})
            , _jsx('p', { className: "text-sm text-slate-500 mt-1"  , children: 
              tab === 'convert' ? 'Turn JPG, JPEG and PNG into lightweight WebP — automatically.' : 'Your conversion log and lifetime savings on this device.'
            })
          ]})
          , _jsxs('div', { className: "flex items-center gap-3 shrink-0"   , children: [
            _jsxs('span', { className: "hidden lg:inline-flex items-center gap-2 h-9 px-3.5 rounded-full bg-white border border-slate-200 text-xs font-medium text-slate-600 shadow-sm"             , children: [
              _jsx('span', { className: "w-2 h-2 rounded-full bg-emerald-500 ring-4 ring-emerald-500/15"     ,} ), " Local processing · Secure"
            ]})
            , tab === 'convert' && items.length > 0 && (
              _jsxs('button', { onClick: clearAll, disabled: !!pending, className: "h-11 px-4 rounded-xl text-sm font-medium text-slate-700 bg-white border border-slate-200 shadow-sm hover:bg-slate-50 disabled:opacity-40 flex items-center gap-2 transition"               , children: [
                _jsx(Trash2, { size: 16,} ), " Clear list"
              ]})
            )
          ]})
        ]})

        , _jsxs('main', { className: `flex-1 px-4 md:px-6 lg:px-10 py-4 md:py-6 pb-tabbar safe-x w-full max-w-6xl mx-auto ${tab === 'convert' && items.length === 0 ? 'md:flex-none' : ''}`, children: [
          tab === 'convert' && done.length > 0 && _jsx('div', { className: "md:hidden", 'aria-hidden': "true",} )
          , !supported && (
            _jsxs('div', { className: "mb-4 rounded-2xl bg-amber-50 border border-amber-200 p-4 flex gap-3 text-sm text-amber-900"         , children: [
              _jsx(AlertTriangle, { size: 20, className: "shrink-0",} )
              , _jsx('p', { children: "This browser can't encode WebP images. Please use a recent version of Chrome, Edge, Firefox or Safari 17+."                 })
            ]})
          )

          /* @section: convert-view */
          , tab === 'convert' && (
            _jsxs('div', { className: "space-y-4 md:space-y-6" , children: [
              _jsx(App.DropZone, { onFiles: addFiles, compact: items.length > 0,} )

              , items.length === 0 && (
                _jsx('div', { className: "grid grid-cols-1 md:grid-cols-3 gap-3"   , children: 
                  [
                    { icon: Zap, t: 'Fully automatic', d: 'Optimal visually-lossless settings are chosen for every image.' },
                    { icon: ShieldCheck, t: 'Private by design', d: 'Files are processed on your device. Nothing is uploaded.' },
                    { icon: Archive, t: 'Batch & ZIP', d: 'Drop many files at once and download them all in one ZIP.' },
                  ].map(({ icon: Icon, t, d }) => (
                    _jsxs('div', { className: "card-surface card-hover rounded-2xl p-5 flex gap-4 md:flex-col xl:flex-row"       , children: [
                      _jsx('div', { className: "w-11 h-11 rounded-xl bg-gradient-to-br from-blue-50 to-blue-100 ring-1 ring-blue-200/60 text-blue-800 flex items-center justify-center shrink-0"            , children: _jsx(Icon, { size: 19,} )})
                      , _jsxs('div', { children: [
                        _jsx('p', { className: "font-semibold text-sm text-slate-900"  , children: t})
                        , _jsx('p', { className: "text-sm text-slate-500 mt-0.5"  , children: d})
                      ]})
                    ]}, t)
                  ))
                })
              )

              , items.length > 0 && (
                _jsxs(_Fragment, { children: [
                  /* @section: batch-summary */
                  _jsxs('div', { className: "grid grid-cols-2 lg:grid-cols-4 gap-3"   , children: [
                    _jsx(App.StatCard, { icon: Layers, label: "Converted", value: `${done.length}/${items.length}`, sub: pending ? `${pending} in progress` : 'All finished', tone: "navy",} )
                    , _jsx(App.StatCard, { icon: Gauge, label: "Original", value: App.formatBytes(totalOrig), tone: "blue",} )
                    , _jsx(App.StatCard, { icon: Sparkles, label: "WebP", value: App.formatBytes(totalNew), tone: "blue",} )
                    , _jsx(App.StatCard, { icon: TrendingDown, label: "Saved", value: `${done.length ? App.savingsPct(totalOrig, totalNew) : 0}%`, sub: App.formatBytes(Math.max(0, totalOrig - totalNew)), tone: "green",} )
                  ]})

                  , _jsxs('div', { className: "hidden md:flex items-center justify-between card-surface rounded-2xl px-5 py-4"       , children: [
                    _jsx('p', { className: "text-sm text-slate-600" , children: 
                      pending ? _jsxs('span', { className: "flex items-center gap-2"  , children: [_jsx(Loader2, { size: 16, className: "animate-spin text-blue-700" ,} ), " Converting "  , pending, " image" , pending > 1 ? 's' : '', "…"]}) : `${done.length} file${done.length !== 1 ? 's' : ''} ready to download`
                    })
                    , _jsxs('button', { onClick: downloadZip, disabled: !done.length || zipping,
                      className: "h-11 px-5 rounded-xl bg-blue-900 hover:bg-blue-800 disabled:bg-slate-300 disabled:shadow-none text-white text-sm font-semibold flex items-center gap-2 shadow-md shadow-blue-900/20 transition"               , children: [
                      zipping ? _jsx(Loader2, { size: 18, className: "animate-spin",} ) : _jsx(Archive, { size: 18,} )
                      , done.length > 1 ? `Download all as ZIP` : 'Download'
                    ]})
                  ]})

                  , _jsx('div', { className: "flex items-center justify-between px-1 pt-1"    , children: 
                    _jsxs('h2', { className: "text-xs font-semibold uppercase tracking-[0.12em] text-slate-500"    , children: ["Files " , _jsx('span', { className: "ml-1.5 inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded-full bg-slate-200/70 text-slate-600 text-[11px]"          , children: items.length})]})
                  })
                  /* @section: file-list */
                  , _jsx('div', { className: "grid grid-cols-1 lg:grid-cols-2 gap-3"   , children: 
                    items.map((item) => (
                      _jsx(App.FileCard, { item: item, onPreview: setPreview, onDownload: downloadOne, onRemove: removeItem,}, item.id )
                    ))
                  })
                ]})
              )
              , done.length > 0 && _jsx('div', { className: "md:hidden h-16" , 'aria-hidden': "true",} )
            ]})
          )

          /* @section: history-view */
          , tab === 'history' && _jsx(App.HistoryView, { history: history, onClear: () => setHistory([]),} )
        ]})
      ]})

      /* @section: mobile-download-fab */
      , tab === 'convert' && done.length > 0 && (
        _jsx('div', { className: "md:hidden fixed left-0 right-0 z-30 px-4 safe-x"      , style: { bottom: 'calc(72px + env(safe-area-inset-bottom))' }, children: 
          _jsxs('button', { onClick: downloadZip, disabled: zipping,
            className: "anim-card w-full h-13 py-3.5 rounded-2xl bg-blue-900 active:bg-blue-800 text-white font-semibold flex items-center justify-center gap-2 shadow-xl shadow-blue-900/30"              , children: [
            zipping ? _jsx(Loader2, { size: 18, className: "animate-spin",} ) : _jsx(Download, { size: 18,} )
            , done.length > 1 ? `Download ${done.length} files (ZIP)` : 'Download WebP'
          ]})
        })
      )

      /* @section: mobile-tab-bar */
      , _jsx('nav', { className: "md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur border-t border-slate-200 safe-bottom safe-x"           , children: 
        _jsx('div', { className: "grid grid-cols-2 h-16"  , children: 
          TABS.map(({ id, label, icon: Icon }) => (
            _jsxs('button', { onClick: () => setTab(id),
              className: `flex flex-col items-center justify-center gap-1 text-[11px] font-semibold transition ${tab === id ? 'text-blue-900' : 'text-slate-400'}`, children: [
              _jsx('span', { className: `w-14 h-8 rounded-full flex items-center justify-center transition ${tab === id ? 'bg-blue-100' : ''}`, children: 
                _jsx(Icon, { size: 20,} )
              })
              , label
            ]}, id)
          ))
        })
      })

      /* @section: compare-modal */
      , preview && _jsx(App.CompareSheet, { item: preview, onClose: () => setPreview(null), onDownload: downloadOne,} )

      /* @section: download-fallback */
      , dl && (
        _jsx('div', { className: "fixed z-[70] left-0 right-0 px-4 md:left-auto md:right-6 md:px-0 md:w-[400px] bottom-[calc(140px+env(safe-area-inset-bottom))] md:bottom-6 anim-card safe-x"            , children: 
          _jsxs('div', { className: "bg-white rounded-2xl border border-slate-200 shadow-2xl p-4"     , children: [
            _jsxs('div', { className: "flex items-start gap-3"  , children: [
              _jsx('div', { className: "w-10 h-10 rounded-xl bg-blue-50 text-blue-800 flex items-center justify-center shrink-0"        , children: _jsx(Download, { size: 18,} )})
              , _jsxs('div', { className: "flex-1 min-w-0" , children: [
                _jsx('p', { className: "text-sm font-semibold text-slate-900 truncate"   , children: dl.name})
                , _jsx('p', { className: "text-xs text-slate-500 mt-0.5"  , children: "Download didn't start? Use one of the options below."        })
              ]})
              , _jsx('button', { onClick: closeDl, className: "w-9 h-9 -mt-1 -mr-1 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-400 shrink-0"          , 'aria-label': "Dismiss", children: "✕"})
            ]})
            , _jsxs('div', { className: "grid grid-cols-2 gap-2 mt-3"   , children: [
              dl.isImage && (
                _jsxs('button', { onClick: () => { clearTimeout(dlTimer.current); setViewer(true); }, disabled: !dl.dataUrl,
                  className: "col-span-2 h-11 rounded-xl bg-blue-900 hover:bg-blue-800 disabled:bg-slate-300 text-white text-sm font-semibold flex items-center justify-center gap-2 transition"             , children: [
                  _jsx(Download, { size: 16,} ), " View image to save"
                ]})
              )
              , canSaveAs() && (
                _jsx('button', { onClick: saveAs, className: `h-11 rounded-xl text-sm font-semibold transition ${dl.isImage ? 'bg-slate-100 hover:bg-slate-200 text-slate-800' : 'bg-blue-900 hover:bg-blue-800 text-white'}`, children: "Save as…" })
              )
              , canShareFile(dl.file) && (
                _jsx('button', { onClick: shareDl, className: "h-11 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-sm font-semibold transition"       , children: "Share / Save"  })
              )
              , _jsx('a', { href: dl.url, download: dl.name, rel: "noopener",
                className: "h-11 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-sm font-semibold flex items-center justify-center transition"          , children: "Retry download"

              })
            ]})
            , _jsx('p', { className: "text-[11px] text-slate-400 mt-2"  , children: dl.isImage ? 'If nothing downloads, this preview window is blocking downloads. Open the image and save it directly.' : 'If nothing downloads, this preview window is blocking downloads. Use “Save as…” or open the app in its own browser tab.'})
          ]})
        })
      )

      /* @section: image-save-viewer */
      , dl && viewer && dl.dataUrl && (
        _jsxs('div', { className: "fixed inset-0 z-[90] flex items-end md:items-center justify-center"      , children: [
          _jsx('div', { className: "absolute inset-0 bg-slate-900/60 backdrop-blur-sm anim-fade"    , onClick: () => setViewer(false),} )
          , _jsxs('div', { className: "anim-sheet relative w-full md:max-w-3xl md:mx-6 bg-white rounded-t-3xl md:rounded-2xl shadow-2xl max-h-[92dvh] flex flex-col safe-bottom md:pb-0"             , children: [
            _jsx('div', { className: "md:hidden flex justify-center pt-2.5"   , children: _jsx('div', { className: "w-10 h-1.5 rounded-full bg-slate-300"   ,} )})
            , _jsxs('div', { className: "flex items-center justify-between gap-3 px-5 py-3 md:pt-5 border-b border-slate-100"        , children: [
              _jsxs('div', { className: "min-w-0", children: [
                _jsx('p', { className: "text-xs font-semibold text-blue-700 uppercase tracking-wide"    , children: "Save image" })
                , _jsx('h3', { className: "font-bold text-slate-900 truncate"  , children: dl.name})
              ]})
              , _jsx('button', { onClick: () => setViewer(false), className: "w-11 h-11 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center shrink-0"        , 'aria-label': "Close", children: "✕"})
            ]})
            , _jsxs('div', { className: "overflow-y-auto px-5 py-4"  , children: [
              _jsxs('div', { className: "rounded-xl bg-blue-50 border border-blue-100 p-3 text-sm text-blue-900 mb-4"       , children: [
                _jsxs('span', { className: "md:hidden", children: [_jsx('b', { children: "Long-press"}), " the image below and choose "      , _jsx('b', { children: "Save to Photos"  }), ", " , _jsx('b', { children: "Save image" }), " or "  , _jsx('b', { children: "Download image" }), "."]})
                , _jsxs('span', { className: "hidden md:inline" , children: [_jsx('b', { children: "Right-click"}), " the image below and choose "      , _jsx('b', { children: "Save image as…"  }), " — it saves as a .webp file."       ]})
              ]})
              , _jsx('div', { className: "rounded-xl overflow-hidden checker border border-slate-200 flex justify-center"      , children: 
                _jsx('img', { src: dl.dataUrl, alt: dl.name, className: "max-w-full max-h-[60dvh] object-contain select-auto"   , style: { WebkitTouchCallout: 'default' },} )
              })
            ]})
            , _jsx('div', { className: "px-5 py-4 border-t border-slate-100 flex gap-2 md:justify-end"      , children: 
              _jsx('button', { onClick: () => setViewer(false), className: "flex-1 md:flex-none h-12 px-5 rounded-xl bg-slate-100 hover:bg-slate-200 font-semibold text-slate-700 transition"         , children: "Done"})
            })
          ]})
        ]})
      )

      /* @section: toast */
      , toast && (
        _jsx('div', { className: "fixed z-[60] left-1/2 -translate-x-1/2 top-[calc(env(safe-area-inset-top)+64px)] md:top-6 anim-fade px-4 w-full max-w-sm"         , children: 
          _jsx('div', { className: "bg-slate-900 text-white text-sm rounded-xl px-4 py-3 shadow-xl text-center"       , children: toast})
        })
      )
    ]})
  );
}

// @section: mount
createRoot(document.getElementById('app')).render(_jsx(AppRoot, {} ));
