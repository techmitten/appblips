import {jsxs as _jsxs, jsx as _jsx} from "react/jsx-runtime"; function _optionalChain(ops) { let lastAccessLHS = undefined; let value = ops[0]; let i = 1; while (i < ops.length) { const op = ops[i]; const fn = ops[i + 1]; i += 2; if ((op === 'optionalAccess' || op === 'optionalCall') && value == null) { return undefined; } if (op === 'access' || op === 'optionalAccess') { lastAccessLHS = value; value = fn(value); } else if (op === 'call' || op === 'optionalCall') { value = fn((...args) => value.call(lastAccessLHS, ...args)); lastAccessLHS = undefined; } } return value; }import { Play, Square, Heart, Volume2 } from 'lucide-react';

window.App = window.App || {};

const HALF_L = 'M34 556 V195 A166 166 0 0 1 200 29';
const HALF_R = 'M366 556 V195 A166 166 0 0 0 200 29';
const ARCH = 'M34 556 V195 A166 166 0 0 1 366 195 V556';
const INNER = 'M60 540 V195 A140 140 0 0 1 340 195 V540';
const WINDOW = 'M73 300 V195 A127 127 0 0 1 327 195 V300 Z';
const LABELS = { A: '#c22a25', B: '#d98a14', C: '#1f7a68' };

// @section: record
function Record({ station, code }) {
  const color = LABELS[_optionalChain([code, 'optionalAccess', _2 => _2[0]])] || '#c22a25';
  const label = (_optionalChain([station, 'optionalAccess', _3 => _3.name]) || 'Neon Oldies').slice(0, 24);
  return (
    _jsxs('g', { className: "disc disc-load" , children: [
      _jsxs('g', { className: "disc disc-spin" , children: [
        _jsx('circle', { cx: "200", cy: "202", r: "92", fill: "#120d0c",} )
        , [86, 80, 74, 68, 62, 56, 50, 44].map((r) => (
          _jsx('circle', { cx: "200", cy: "202", r: r, fill: "none", stroke: "#3a302c", strokeWidth: "1",}, r )
        ))
        , _jsx('path', { d: "M200 202 L176 114 A92 92 0 0 1 206 110 Z"           , fill: "#fff", opacity: ".07",} )
        , _jsx('path', { d: "M200 202 L224 290 A92 92 0 0 1 194 294 Z"           , fill: "#fff", opacity: ".07",} )
        , _jsx('circle', { cx: "200", cy: "202", r: "37", fill: color,} )
        , _jsx('circle', { cx: "200", cy: "202", r: "33.5", fill: "none", stroke: "#fbf0d5", strokeWidth: "1", opacity: ".7",} )
        , _jsx('path', { id: "label-path", d: "M200 202 m-24 0 a24 24 0 0 1 48 0 a24 24 0 0 1 -48 0"                 , fill: "none",} )
        , _jsx('text', { fill: "#fff6df", fontSize: "8.5", fontWeight: "700", fontFamily: "Barlow Semi Condensed, sans-serif"   , letterSpacing: ".4", children: 
          _jsx('textPath', { href: "#label-path", startOffset: "25%", textAnchor: "middle", children: label})
        })
        , _jsx('text', { x: "200", y: "224", fill: "#fff6df", fontSize: "9", textAnchor: "middle", fontWeight: "700", fontFamily: "Barlow Semi Condensed, sans-serif"   , children: code || '45'})
        , _jsx('circle', { cx: "200", cy: "202", r: "11", fill: "#2a140c",} )
      ]})
      , _jsx('path', { d: "M136 150 A83 83 0 0 1 176 122 L190 170 A34 34 0 0 0 174 181 Z"                  , fill: "#fff", opacity: ".13",} )
      , _jsx('path', { d: "M264 254 A83 83 0 0 1 224 282 L210 234 A34 34 0 0 0 226 223 Z"                  , fill: "#fff", opacity: ".1",} )
    ]}, _optionalChain([station, 'optionalAccess', _4 => _4.id]) || 'none')
  );
}

// @section: cabinet-art
function CabinetArt({ station, code }) {
  return (
    _jsxs('svg', { viewBox: "0 0 400 650"   , 'aria-hidden': "true", children: [
      _jsxs('defs', { children: [
        _jsxs('linearGradient', { id: "wood", x1: "0", x2: "1", y1: "0", y2: "0", children: [
          _jsx('stop', { offset: "0", stopColor: "#4a1f0e",} ), _jsx('stop', { offset: ".18", stopColor: "#8a431e",} )
          , _jsx('stop', { offset: ".5", stopColor: "#6b3014",} ), _jsx('stop', { offset: ".82", stopColor: "#8f4720",} ), _jsx('stop', { offset: "1", stopColor: "#43190b",} )
        ]})
        , _jsxs('linearGradient', { id: "nickel", x1: "0", x2: "0", y1: "0", y2: "1", children: [
          _jsx('stop', { offset: "0", stopColor: "#fff9e8",} ), _jsx('stop', { offset: ".45", stopColor: "#c0b498",} )
          , _jsx('stop', { offset: ".55", stopColor: "#7d7158",} ), _jsx('stop', { offset: "1", stopColor: "#ece0c2",} )
        ]})
        , _jsxs('linearGradient', { id: "tube", gradientUnits: "userSpaceOnUse", x1: "0", x2: "0", y1: "29", y2: "556", children: [
          _jsx('stop', { offset: "0", stopColor: "#ffd23f",} ), _jsx('stop', { offset: ".28", stopColor: "#ff8a1f",} )
          , _jsx('stop', { offset: ".6", stopColor: "#ee3a24",} ), _jsx('stop', { offset: "1", stopColor: "#ffb52e",} )
        ]})
        , _jsxs('linearGradient', { id: "pil", x1: "0", x2: "0", y1: "0", y2: "1", children: [
          _jsx('stop', { offset: "0", stopColor: "#ffe27a",} ), _jsx('stop', { offset: ".5", stopColor: "#7fd06a",} ), _jsx('stop', { offset: "1", stopColor: "#ff9d2e",} )
        ]})
        , _jsxs('radialGradient', { id: "glow", cx: ".5", cy: ".55", r: ".65", children: [
          _jsx('stop', { offset: "0", stopColor: "#ffcf70",} ), _jsx('stop', { offset: ".55", stopColor: "#d2601f",} ), _jsx('stop', { offset: "1", stopColor: "#4a130b",} )
        ]})
        , _jsx('clipPath', { id: "win", children: _jsx('path', { d: WINDOW,} )})
      ]})

      , _jsx('ellipse', { cx: "200", cy: "643", rx: "196", ry: "10", fill: "#000", opacity: ".45",} )
      , _jsx('path', { className: "neon-halo", d: ARCH, fill: "none", stroke: "url(#tube)", strokeWidth: "46",} )
      , _jsx('path', { d: "M8 640 V195 A192 192 0 0 1 392 195 V640 Z"           , fill: "url(#wood)", stroke: "#2c1008", strokeWidth: "2",} )
      , _jsx('path', { d: "M14 556 V195 A186 186 0 0 1 386 195 V556"          , fill: "none", stroke: "url(#nickel)", strokeWidth: "3",} )

      , _jsx('path', { d: ARCH, fill: "none", stroke: "#2c0e07", strokeWidth: "32",} )
      , _jsx('path', { className: "neon", d: ARCH, fill: "none", stroke: "url(#tube)", strokeWidth: "26",} )
      , _jsx('path', { d: ARCH, fill: "none", stroke: "#fff", strokeWidth: "5", opacity: ".22", transform: "translate(-6 0)" ,} )
      , [HALF_L, HALF_R].map((d) => (
        _jsxs('g', { className: "bubbles", fill: "none", stroke: "#fff8d8", strokeLinecap: "round", children: [
          _jsx('path', { className: "bubbles-a", d: d, strokeWidth: "6", strokeDasharray: "0 26" , transform: "translate(3 0)" ,} )
          , _jsx('path', { className: "bubbles-b", d: d, strokeWidth: "3.5", strokeDasharray: "0 41" , transform: "translate(-5 0)" ,} )
        ]}, d)
      ))
      , _jsx('path', { d: INNER, fill: "#5b2510", stroke: "url(#nickel)", strokeWidth: "5",} )
      , [34, 366].map((x) => (
        _jsxs('g', { fill: "url(#nickel)", children: [
          _jsx('rect', { x: x - 19, y: "184", width: "38", height: "13", rx: "3",} )
          , _jsx('rect', { x: x - 19, y: "380", width: "38", height: "13", rx: "3",} )
        ]}, x)
      ))
      , _jsx('rect', { x: "180", y: "12", width: "40", height: "34", rx: "8", fill: "url(#nickel)",} )

      , _jsx('path', { d: WINDOW, fill: "#2a0d07",} )
      , _jsxs('g', { clipPath: "url(#win)", children: [
        _jsx('rect', { className: "window-light", x: "70", y: "60", width: "260", height: "245", fill: "url(#glow)",} )
        , Array.from({ length: 13 }, (_, i) => {
          const a = Math.PI * (i / 12);
          return _jsx('circle', { className: "bulb", cx: 200 - Math.cos(a) * 115, cy: 195 - Math.sin(a) * 115, r: "4", style: { animationDelay: `${(i % 3) * 0.4 - 1.2}s` },}, i );
        })
        , _jsx(Record, { station: station, code: code,} )
        , _jsxs('g', { className: "arm", children: [
          _jsx('path', { d: "M304 128 L298 190 L262 224"     , fill: "none", stroke: "url(#nickel)", strokeWidth: "6", strokeLinejoin: "round", strokeLinecap: "round",} )
          , _jsx('path', { d: "M304 128 L298 190 L262 224"     , fill: "none", stroke: "#e9ddc0", strokeWidth: "3", strokeLinejoin: "round",} )
          , _jsx('rect', { x: "250", y: "219", width: "19", height: "11", rx: "2", fill: "#c22a25", transform: "rotate(-43 259 225)"  ,} )
          , _jsx('circle', { cx: "304", cy: "128", r: "10", fill: "#e4d8ba", stroke: "#7d7158", strokeWidth: "2",} )
        ]})
        , _jsx('path', { d: "M95 300 L190 60 H222 L127 300 Z"       , fill: "#fff", opacity: ".05",} )
      ]})
      , _jsx('path', { d: WINDOW, fill: "none", stroke: "url(#nickel)", strokeWidth: "4",} )

      , _jsx('rect', { x: "8", y: "552", width: "384", height: "88", rx: "10", fill: "url(#wood)", stroke: "url(#nickel)", strokeWidth: "3",} )
      , _jsx('rect', { x: "50", y: "562", width: "300", height: "68", rx: "10", fill: "#260c06", stroke: "#b39a68", strokeWidth: "2",} )
      , _jsx('g', { className: "pilaster", children: _jsx('rect', { x: "20", y: "562", width: "19", height: "68", rx: "6", fill: "url(#pil)",} )})
      , _jsx('g', { className: "pilaster pilaster-r" , children: _jsx('rect', { x: "361", y: "562", width: "19", height: "68", rx: "6", fill: "url(#pil)",} )})
      , [570, 580, 590, 600, 610, 620].map((y) => _jsx('path', { d: `M58 ${y} H342`, stroke: "#5f2c15", strokeWidth: "2",}, y ))
    ]})
  );
}

// @section: jukebox
App.Jukebox = function Jukebox({ player, code, letter, setLetter, bank, onPick, isFav, onFav }) {
  const { station, status, volume } = player;
  const busy = status === 'loading' || status === 'playing';
  const mood = status === 'playing' ? 'lit' : status === 'loading' ? 'tuning' : '';
  const message = {
    idle: station ? 'Press play or pick a number' : 'Pick a letter, then a number',
    loading: 'Finding the signal…',
    playing: `Live from ${_optionalChain([station, 'optionalAccess', _5 => _5.place]) === 'Internet radio' ? 'the web' : _optionalChain([station, 'optionalAccess', _6 => _6.place])}`,
    error: "This station isn't answering"
  }[status];

  return (
    _jsxs('section', { 'aria-label': "Jukebox", className: "w-full", children: [
      _jsxs('div', { className: `cabinet ${mood}`, children: [
        _jsx(CabinetArt, { station: station, code: code,} )

        , _jsxs('div', { className: "display flex items-center gap-2 px-2.5"    , 'aria-live': "polite", children: [
          _jsx('span', { className: "shrink-0 text-2xl font-bold tabular-nums"   , children: code || `${letter}–`})
          , _jsxs('span', { className: "min-w-0 flex-1 leading-tight"  , children: [
            _jsx('span', { className: "block truncate text-[15px] font-semibold"   , children: _optionalChain([station, 'optionalAccess', _7 => _7.name]) || 'Choose a station'})
            , _jsx('span', { className: "block truncate text-[13px] text-[#e8a765]"   , children: message})
          ]})
        ]})

        , _jsxs('div', { className: "keys", role: "group", 'aria-label': "Selection buttons" , children: [
          App.LETTERS.map((l) => (
            _jsx('button', { className: `key ${letter === l ? 'down' : ''}`, 'aria-pressed': letter === l, 'aria-label': `${l}, ${App.DECADES[l]}`, onClick: () => setLetter(l), children: l}, l)
          ))
          , _jsx('button', { className: "key power" , disabled: !station, 'aria-label': busy ? 'Stop' : 'Play', onClick: () => (busy ? player.stop() : player.play(station)), children: 
            busy ? _jsx(Square, { size: 20, fill: "currentColor",} ) : _jsx(Play, { size: 22, fill: "currentColor",} )
          })
          , App.NUMBERS.map((n) => (
            _jsx('button', { className: `key ${code === letter + n ? 'down' : ''}`, disabled: !bank.lineup[letter][n - 1], 'aria-label': `Play ${letter}${n}`, onClick: () => onPick(letter, n), children: n}, n)
          ))
        ]})

        , _jsx('div', { className: "sign font-sign" , children: "Neon Oldies Jukebox"  })
      ]})

      , _jsxs('div', { className: "mx-auto mt-3 flex max-w-[400px] items-center justify-center gap-3"      , children: [
        player.canSetVolume && (
          _jsxs('label', { className: "flex min-w-0 flex-1 items-center gap-3 text-mint"     , children: [
            _jsx(Volume2, { size: 20, className: "shrink-0",} )
            , _jsx('span', { className: "sr-only", children: "Volume"})
            , _jsx('input', { type: "range", min: "0", max: "1", step: "0.02", value: volume, onChange: (e) => player.setVolume(Number(e.target.value)), className: "w-full",} )
          ]})
        )
        , _jsxs('button', { disabled: !station, 'aria-pressed': !!station && isFav(station.id), onClick: () => onFav(station),
          className: "flex h-11 shrink-0 items-center gap-2 rounded-full border border-line bg-panel px-4 text-base font-semibold transition-colors hover:border-mint disabled:opacity-40"              , children: [
          _jsx(Heart, { size: 18, className: station && isFav(station.id) ? 'text-amber' : '', fill: station && isFav(station.id) ? 'currentColor' : 'none',} )
          , station && isFav(station.id) ? 'Saved' : 'Save'
        ]})
      ]})
    ]})
  );
};
