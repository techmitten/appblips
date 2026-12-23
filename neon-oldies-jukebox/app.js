import {jsxs as _jsxs, jsx as _jsx} from "react/jsx-runtime"; function _optionalChain(ops) { let lastAccessLHS = undefined; let value = ops[0]; let i = 1; while (i < ops.length) { const op = ops[i]; const fn = ops[i + 1]; i += 2; if ((op === 'optionalAccess' || op === 'optionalCall') && value == null) { return undefined; } if (op === 'access' || op === 'optionalAccess') { lastAccessLHS = value; value = fn(value); } else if (op === 'call' || op === 'optionalCall') { value = fn((...args) => value.call(lastAccessLHS, ...args)); lastAccessLHS = undefined; } } return value; }import { useState, useEffect, useCallback } from 'react';
import { createRoot } from 'react-dom/client';
import { Disc3, ListMusic, Heart } from 'lucide-react';

window.App = window.App || {};

const MAX_AGE = 3 * 24 * 60 * 60 * 1000;
const TABS = [
  { id: 'jukebox', label: 'Jukebox', Icon: Disc3 },
  { id: 'stations', label: 'Stations', Icon: ListMusic },
  { id: 'favorites', label: 'Favorites', Icon: Heart }
];

function savedBank() {
  const saved = App.store.get('bank', null);
  const ok = saved && App.LETTERS.every((l) => Array.isArray(_optionalChain([saved, 'access', _ => _.lineup, 'optionalAccess', _2 => _2[l]])) && Array.isArray(_optionalChain([saved, 'access', _3 => _3.spares, 'optionalAccess', _4 => _4[l]])));
  return ok ? saved : App.builtInBank();
}

// @section: root-component
function Root() {
  const player = App.usePlayer();
  const [tab, setTab] = useState('jukebox');
  const [bank, setBank] = useState(savedBank);
  const [letter, setLetterState] = useState(() => {
    const l = App.store.get('letter', 'A');
    return App.LETTERS.includes(l) ? l : 'A';
  });
  const [favs, setFavs] = useState(() => {
    const f = App.store.get('favorites', []);
    return Array.isArray(f) ? f : [];
  });
  const [loadState, setLoadState] = useState('ready');

  const code = player.station ? App.findCode(bank, player.station.id) : null;

  const setLetter = (l) => { setLetterState(l); App.store.set('letter', l); };
  const saveBank = useCallback((b) => { setBank(b); App.store.set('bank', b); }, []);

  // @section: lineup-loading
  const reload = useCallback(async (shuffle) => {
    setLoadState('loading');
    try {
      const next = await App.fetchBank(shuffle);
      saveBank({ ...next, savedAt: Date.now() });
      setLoadState('ready');
    } catch (e2) {
      setLoadState('error');
    }
  }, [saveBank]);

  useEffect(() => {
    if (!bank.live || Date.now() - (bank.savedAt || 0) > MAX_AGE) reload(false);
  }, []);

  // @section: actions
  const isFav = (id) => favs.some((f) => f.id === id);
  const toggleFav = (s) => {
    const next = isFav(s.id) ? favs.filter((f) => f.id !== s.id) : [s, ...favs];
    setFavs(next);
    App.store.set('favorites', next);
  };
  const isCurrent = (s) => _optionalChain([player, 'access', _5 => _5.station, 'optionalAccess', _6 => _6.id]) === s.id && (player.status === 'playing' || player.status === 'loading');
  const playStation = (s) => (isCurrent(s) ? player.stop() : player.play(s));
  const pick = (l, n) => {
    const s = bank.lineup[l][n - 1];
    if (s && !isCurrent(s)) player.play(s);
  };

  // Replace a silent station with a spare from the same decade, or move on.
  const tryAnother = () => {
    const l = code ? code[0] : letter;
    const slot = code ? Number(code.slice(1)) - 1 : -1;
    const [spare, ...rest] = bank.spares[l];
    if (code && spare) {
      const list = bank.lineup[l].slice();
      list[slot] = spare;
      saveBank({ ...bank, lineup: { ...bank.lineup, [l]: list }, spares: { ...bank.spares, [l]: rest } });
      player.play(spare);
    } else {
      const all = App.LETTERS.flatMap((x) => bank.lineup[x]);
      const at = all.findIndex((s) => s.id === _optionalChain([player, 'access', _7 => _7.station, 'optionalAccess', _8 => _8.id]));
      player.play(all[(at + 1) % all.length]);
    }
  };

  // @section: keyboard
  useEffect(() => {
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const k = e.key.toUpperCase();
      if (App.LETTERS.includes(k)) setLetter(k);
      else if (/^[1-8]$/.test(k)) pick(letter, Number(k));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const app = { player, bank, letter, setLetter, favs, isFav, toggleFav, playStation, loadState, reload };
  const lit = player.status === 'playing';

  // @section: layout
  return (
    _jsxs('main', { className: `room safe-x min-h-[100dvh] ${lit ? 'lit' : ''}`, children: [
      _jsx('h1', { className: "sr-only", children: "Neon Oldies Jukebox"  })
      , _jsxs('div', { className: `safe-top mx-auto max-w-[1360px] lg:grid lg:h-[100dvh] lg:grid-cols-[minmax(320px,5fr)_7fr] lg:gap-12 lg:pb-6 lg:pt-6 ${tab === 'jukebox' ? 'pb-28' : 'pb-48'}`, children: [
        /* @section: jukebox-pane */
        _jsx('div', { className: `${tab === 'jukebox' ? 'block' : 'hidden'} lg:flex lg:items-center`, children: 
          _jsx(App.Jukebox, { player: player, code: code, letter: letter, setLetter: setLetter, bank: bank, onPick: pick, isFav: isFav, onFav: toggleFav,} )
        })

        /* @section: selection-pane */
        , _jsxs('div', { className: `${tab === 'jukebox' ? 'hidden' : 'block'} lg:flex lg:min-h-0 lg:flex-col`, children: [
          _jsx('nav', { 'aria-label': "Lists", className: "mb-5 hidden gap-6 border-b border-line lg:flex"     , children: 
            TABS.slice(1).map(({ id, label, Icon }) => {
              const on = id === 'favorites' ? tab === 'favorites' : tab !== 'favorites';
              return (
                _jsxs('button', { 'aria-current': on ? 'page' : undefined, onClick: () => setTab(id),
                  className: `-mb-px flex h-12 items-center gap-2 border-b-[3px] text-lg font-semibold transition-colors ${on ? 'border-amber text-amber' : 'border-transparent text-mint hover:text-paper'}`, children: [
                  _jsx(Icon, { size: 19,} ), " " , label
                ]}, id)
              );
            })
          })
          , _jsx('div', { className: "lg:-mx-2 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:px-2 lg:pb-4"     , children: 
            tab === 'favorites' ? _jsx(App.FavoritesView, { app: app,} ) : _jsx(App.StationsView, { app: app,} )
          })
        ]})
      ]})

      /* @section: error-toast */
      , player.status === 'error' && (
        _jsxs('div', { role: "alert", className: "toast rise fixed inset-x-3 z-30 mx-auto flex max-w-md items-center gap-3 rounded-2xl bg-paper p-3 pl-4 text-ink shadow-xl shadow-black/50"                , children: [
          _jsx('p', { className: "min-w-0 flex-1 text-base font-semibold leading-snug"    , children: code ? `${code} is off the air right now.` : 'That station is off the air right now.'})
          , _jsx('button', { onClick: tryAnother, className: "h-11 shrink-0 rounded-xl bg-cherry px-4 text-base font-bold text-white"       , children: "Play another" })
        ]})
      )

      /* @section: tab-bar */
      , _jsxs('div', { className: "fixed inset-x-0 bottom-0 z-20 lg:hidden"    , children: [
        tab !== 'jukebox' && player.status !== 'error' && _jsx(App.MiniPlayer, { player: player, code: code, onOpen: () => { setTab('jukebox'); window.scrollTo(0, 0); },} )
        , _jsx('nav', { 'aria-label': "Main", className: "tabbar border-t border-line bg-[#0a1d1a]"   , children: 
          _jsx('div', { className: "mx-auto grid h-16 max-w-md grid-cols-3"    , children: 
            TABS.map(({ id, label, Icon }) => (
              _jsxs('button', { 'aria-current': tab === id ? 'page' : undefined, onClick: () => { setTab(id); window.scrollTo(0, 0); },
                className: `flex flex-col items-center justify-center gap-1 text-[13px] font-semibold transition-colors ${tab === id ? 'text-amber' : 'text-mint'}`, children: [
                _jsx(Icon, { size: 23,} )
                , label
              ]}, id)
            ))
          })
        })
      ]})
    ]})
  );
}

// @section: mount
createRoot(document.getElementById('app')).render(_jsx(Root, {} ));
