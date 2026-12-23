 function _nullishCoalesce(lhs, rhsFn) { if (lhs != null) { return lhs; } else { return rhsFn(); } }window.App = window.App || {};

// @section: constants
App.LETTERS = ['A', 'B', 'C'];
App.NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8];
App.DECADES = { A: '1950s', B: '1960s', C: '1970s' };

// Stations used before the live directory answers, and to fill gaps after it.
const soma = (slug) => ['ice2', 'ice1', 'ice4'].map((h) => `https://${h}.somafm.com/${slug}-128-mp3`);
const BUILT_IN = {
  A: [
    { id: 'boomerang50', name: 'Boomerang 1950s', urls: ['https://drive.uber.radio/uber/boomerang1950s/icecast.audio'], place: 'Internet radio', about: '1950s oldies' }
  ],
  B: [
    { id: 'soma-7soul', name: 'SomaFM Seven Inch Soul', urls: soma('7soul'), place: 'San Francisco, USA', about: 'vintage soul 45s', bitrate: 128, pinned: true },
    { id: 'radio45', name: 'Radio45', urls: ['https://streaming.943.se/radio45'], place: 'Sweden', about: 'oldies', bitrate: 128 }
  ],
  C: [
    { id: 'soma-70s', name: 'SomaFM Left Coast 70s', urls: soma('seventies'), place: 'San Francisco, USA', about: 'mellow 70s rock', bitrate: 128, pinned: true },
    { id: 'bide', name: 'Bide et Musique', urls: ['https://relay1.bide-et-musique.com:9300/bm.mp3'], place: 'France', about: '60s, 70s, 80s', bitrate: 128 },
    { id: 'radiodayz', name: 'RadioDayz', urls: ['https://sp2.streams.ovh:8020/stream'], place: 'Internet radio', about: 'oldies', bitrate: 256 }
  ]
};

// @section: storage
App.store = {
  get(key, fallback) {
    try { return _nullishCoalesce(JSON.parse(localStorage.getItem('neon-oldies:' + key)), () => ( fallback)); } catch (e) { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem('neon-oldies:' + key, JSON.stringify(value)); } catch (e2) { /* storage full or blocked */ }
  }
};

// @section: directory
const HOSTS = ['de1', 'de2', 'fi1', 'all'].map((h) => `https://${h}.api.radio-browser.info`);

async function getJson(host, path) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 9000);
  try {
    const res = await fetch(host + path, { signal: ctrl.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function clean(raw) {
  const url = (raw.url_resolved || '').trim();
  if (!url.startsWith('https://') || raw.hls === 1 || /\.(m3u8?|pls|asx)(\?|$)/i.test(url)) return null;
  if (!/^(mp3|aac\+?)$/i.test(raw.codec || '')) return null;
  const name = (raw.name || '').replace(/[\t\r\n_]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  if (!name || /christmas|xmas|sex|porn/i.test(name + raw.tags)) return null;
  const tags = (raw.tags || '').split(',').map((t) => t.trim()).filter(Boolean);
  return {
    id: raw.stationuuid,
    uuid: raw.stationuuid,
    name: name.slice(0, 70),
    urls: [url],
    place: raw.country ? raw.country.replace(/^The /, '').replace(/ Of .*| And Northern.*/i, '') : 'Internet radio',
    about: tags.slice(0, 3).join(', ') || 'oldies',
    bitrate: raw.bitrate || 0,
    // Stations that also list later decades are less purely "oldies".
    drift: tags.filter((t) => /80|90|2000|00s|10s|pop hits|top 40/i.test(t)).length
  };
}

App.builtInBank = () => ({
  lineup: Object.fromEntries(App.LETTERS.map((l) => [l, BUILT_IN[l].slice()])),
  spares: { A: [], B: [], C: [] },
  live: false
});

App.fetchBank = async function (shuffle) {
  const query = (tag) => `/json/stations/search?tag=${tag}&is_https=true&hidebroken=true&order=votes&reverse=true&limit=90`;
  let results = null;
  for (const host of HOSTS) {
    try {
      results = await Promise.all(['50s', '60s', '70s', 'oldies'].map((t) => getJson(host, query(t))));
      break;
    } catch (e3) { /* try the next mirror */ }
  }
  if (!results) throw new Error('directory unavailable');

  const [fifties, sixties, seventies, oldies] = results.map((list) =>
    list.map(clean).filter(Boolean).sort((a, b) => a.drift - b.drift)
  );
  const seen = new Set();
  const isNew = (s) => {
    const keys = [s.name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), s.urls[0].split('?')[0]];
    if (keys.some((k) => seen.has(k))) return false;
    keys.forEach((k) => seen.add(k));
    return true;
  };
  App.LETTERS.forEach((l) => BUILT_IN[l].forEach(isNew));

  const pools = { A: fifties, B: sixties, C: seventies };
  const bank = { lineup: {}, spares: {}, live: true };
  // Named decades choose first, so general oldies stations only fill gaps.
  App.LETTERS.forEach((l) => {
    pools[l] = pools[l].filter((s) => new RegExp(`${{ A: 5, B: 6, C: 7 }[l]}0`).test(s.name + s.about) || s.drift < 2).filter(isNew).slice(0, 28);
    if (shuffle) pools[l] = pools[l].map((s) => [Math.random(), s]).sort((a, b) => a[0] - b[0]).map((p) => p[1]);
  });
  const extra = oldies.filter(isNew);
  App.LETTERS.forEach((l) => {
    const list = [...BUILT_IN[l].filter((s) => s.pinned), ...pools[l]];
    while (list.length < 14 && extra.length) list.push(extra.shift());
    list.push(...BUILT_IN[l].filter((s) => !s.pinned));
    bank.lineup[l] = list.slice(0, 8);
    bank.spares[l] = list.slice(8);
  });
  return bank;
};

// The directory asks apps to report plays so popular stations rank properly.
App.reportPlay = (station) => {
  if (station.uuid) fetch(`${HOSTS[0]}/json/url/${station.uuid}`).catch(() => {});
};

App.findCode = (bank, id) => {
  for (const l of App.LETTERS) {
    const i = bank.lineup[l].findIndex((s) => s.id === id);
    if (i >= 0) return l + (i + 1);
  }
  return null;
};
