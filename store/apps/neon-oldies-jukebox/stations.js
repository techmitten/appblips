import {jsxs as _jsxs, jsx as _jsx} from "react/jsx-runtime"; function _optionalChain(ops) { let lastAccessLHS = undefined; let value = ops[0]; let i = 1; while (i < ops.length) { const op = ops[i]; const fn = ops[i + 1]; i += 2; if ((op === 'optionalAccess' || op === 'optionalCall') && value == null) { return undefined; } if (op === 'access' || op === 'optionalAccess') { lastAccessLHS = value; value = fn(value); } else if (op === 'call' || op === 'optionalCall') { value = fn((...args) => value.call(lastAccessLHS, ...args)); lastAccessLHS = undefined; } } return value; }import { Heart, Play, Square, RefreshCw } from 'lucide-react';

window.App = window.App || {};

// @section: title-strip
App.TitleStrip = function TitleStrip({ station, code, current, status, onPlay, fav, onFav }) {
  const on = current && (status === 'playing' || status === 'loading');
  const note = current && status === 'loading' ? 'Tuning in…' : current && status === 'error' ? 'Not answering' : station.about;
  return (
    _jsxs('li', { className: `strip relative flex min-w-0 ${on ? 'on' : ''}`, children: [
      _jsxs('button', { onClick: onPlay, 'aria-label': `${on ? 'Stop' : 'Play'} ${station.name}`, className: "flex min-w-0 flex-1 items-stretch rounded-[10px] text-left"     , children: [
        _jsxs('span', { className: "flex w-14 shrink-0 flex-col items-center justify-center gap-1 border-r-2 border-dashed border-[#dcc796] text-xl font-bold text-cherry"            , children: [
          code || _jsx(Play, { size: 18, fill: "currentColor",} )
          , current && status === 'playing' && _jsxs('span', { className: "eq flex items-end gap-[3px]"   , 'aria-hidden': "true", children: [_jsx('i', {} ), _jsx('i', {} ), _jsx('i', {} )]})
        ]})
        , _jsxs('span', { className: "min-w-0 flex-1 py-2.5 text-center font-strip"    , children: [
          _jsx('span', { className: "block truncate px-3 text-base font-bold leading-6"     , children: station.name})
          , _jsx('span', { className: "strip-band my-1 block truncate bg-[#f6e2b4] px-3 font-sans text-sm font-semibold leading-6"         , children: station.place})
          , _jsx('span', { className: "block truncate px-3 text-sm leading-5"    , children: note})
        ]})
      ]})
      , _jsx('button', { onClick: onFav, 'aria-pressed': fav, 'aria-label': fav ? `Remove ${station.name} from favorites` : `Save ${station.name} to favorites`,
        className: "flex w-12 shrink-0 items-center justify-center rounded-r-[10px] text-cherry"      , children: 
        _jsx(Heart, { size: 20, fill: fav ? 'currentColor' : 'none',} )
      })
    ]})
  );
};

// @section: decade-tabs
App.DecadeTabs = function DecadeTabs({ letter, setLetter }) {
  return (
    _jsx('div', { className: "grid grid-cols-3 gap-1 rounded-xl bg-panel p-1"     , role: "group", 'aria-label': "Decade", children: 
      App.LETTERS.map((l) => (
        _jsxs('button', { 'aria-pressed': letter === l, onClick: () => setLetter(l),
          className: `h-11 rounded-lg text-base font-semibold transition-colors ${letter === l ? 'bg-amber text-ink' : 'text-mint hover:text-paper'}`, children: [
          _jsx('span', { className: "font-bold", children: l}), " · "  , App.DECADES[l]
        ]}, l)
      ))
    })
  );
};

// @section: strip-list
App.StripList = function StripList({ stations, app, codeFor }) {
  const { player, isFav, toggleFav, playStation } = app;
  return (
    _jsx('ul', { className: "grid grid-cols-1 gap-3 md:grid-cols-2"   , children: 
      stations.map((s, i) => (
        _jsx(App.TitleStrip, { station: s, code: codeFor(s, i), current: _optionalChain([player, 'access', _ => _.station, 'optionalAccess', _2 => _2.id]) === s.id, status: player.status,
          onPlay: () => playStation(s), fav: isFav(s.id), onFav: () => toggleFav(s),}, s.id )
      ))
    })
  );
};

// @section: stations-view
App.StationsView = function StationsView({ app }) {
  const { bank, letter, setLetter, loadState, reload } = app;
  const loading = loadState === 'loading';
  return (
    _jsxs('div', { children: [
      _jsxs('div', { className: "mb-4 flex items-center justify-between gap-3"    , children: [
        _jsx('h2', { className: "text-3xl font-bold" , children: "Stations"})
        , _jsxs('button', { onClick: () => reload(true), disabled: loading,
          className: "flex h-11 items-center gap-2 rounded-full border border-line bg-panel px-4 text-base font-semibold transition-colors hover:border-mint disabled:opacity-60"             , children: [
          _jsx(RefreshCw, { size: 17, className: loading ? 'animate-spin' : '',} )
          , loading ? 'Loading' : 'New stations'
        ]})
      ]})
      , _jsx(App.DecadeTabs, { letter: letter, setLetter: setLetter,} )
      , loadState === 'error' && (
        _jsx('p', { className: "mt-4 rounded-xl border border-line bg-panel p-4 text-base text-mint"       , role: "status", children: "The station directory can't be reached right now, so the lineup wasn't updated. Check your connection, then tap New stations."

        })
      )
      , _jsx('div', { className: "mt-4", children: 
        _jsx(App.StripList, { stations: bank.lineup[letter], app: app, codeFor: (s, i) => letter + (i + 1),} )
      })
    ]})
  );
};

// @section: favorites-view
App.FavoritesView = function FavoritesView({ app }) {
  const { favs, bank } = app;
  return (
    _jsxs('div', { children: [
      _jsx('h2', { className: "mb-4 flex min-h-[44px] items-center text-3xl font-bold"     , children: "Favorites"})
      , favs.length ? (
        _jsx(App.StripList, { stations: favs, app: app, codeFor: (s) => App.findCode(bank, s.id),} )
      ) : (
        _jsxs('div', { className: "rounded-2xl border-2 border-dashed border-line px-6 py-12 text-center"      , children: [
          _jsx(Heart, { size: 30, className: "mx-auto text-amber" ,} )
          , _jsx('p', { className: "mt-3 text-xl font-semibold"  , children: "No favorites yet"  })
          , _jsx('p', { className: "mt-1 text-base text-mint"  , children: "Tap the heart on any station to keep it here."         })
        ]})
      )
    ]})
  );
};

// @section: mini-player
App.MiniPlayer = function MiniPlayer({ player, code, onOpen }) {
  const { station, status } = player;
  if (!station) return null;
  const busy = status === 'playing' || status === 'loading';
  return (
    _jsxs('div', { className: "mx-3 mb-2 flex items-center rounded-2xl border border-line bg-panel shadow-lg shadow-black/40"         , children: [
      _jsxs('button', { onClick: onOpen, 'aria-label': "Open jukebox" , className: "flex min-w-0 flex-1 items-center gap-3 p-2.5 text-left"      , children: [
        _jsx('span', { className: "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#210d08] font-bold text-amber"         , children: code || '45'})
        , _jsxs('span', { className: "min-w-0 leading-tight" , children: [
          _jsx('span', { className: "block truncate text-base font-semibold"   , children: station.name})
          , _jsx('span', { className: "block truncate text-sm text-mint"   , children: 
            { playing: 'Live now', loading: 'Finding the signal…', error: 'Not answering', idle: 'Stopped' }[status]
          })
        ]})
      ]})
      , _jsx('button', { onClick: () => (busy ? player.stop() : player.play(station)), 'aria-label': busy ? 'Stop' : 'Play', className: "flex h-14 w-14 shrink-0 items-center justify-center text-amber"      , children: 
        busy ? _jsx(Square, { size: 20, fill: "currentColor",} ) : _jsx(Play, { size: 22, fill: "currentColor",} )
      })
    ]})
  );
};
