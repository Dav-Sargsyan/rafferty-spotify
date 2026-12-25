// Плейлисты, поиск и звучание песен: общее для плагинов, которые работают с медиатекой.

const lib = (R.lib = new Emitter());
const idOf = (uri) => String(uri || "").split(":").pop();
const SPCLIENT = "https://spclient.wg.spotify.com";
const plural = (n, one, few, many) => { if (EN) return Math.abs(n) === 1 ? one : many; const a = Math.abs(n) % 10, b = Math.abs(n) % 100; return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many; };
const songs = (n) => `${n} ${plural(n, "песня", "песни", "песен")}`;
const pool = async (list, n, fn) => { let i = 0; const w = async () => { while (i < list.length) { const k = i++; await fn(list[k], k); } }; await Promise.all(Array.from({ length: Math.min(n, list.length) }, w)); };

// ---------- Плейлисты ----------
lib.playlists = async ({ own = false } = {}) => {
  const r = await R.svc("RootlistAPI").getContents({ flatten: true });
  const all = (r.items || []).filter((x) => x && x.type === "playlist" && x.uri);
  return own ? all.filter((x) => x.isOwnedBySelf || x.canEditItems) : all;
};
lib.tracks = async (uri, max = 10000) => {
  const out = [];
  for (let offset = 0; offset < max;) {
    const r = await R.svc("PlaylistAPI").getContents(uri, { limit: 500, offset });
    const items = (r && r.items) || [];
    out.push(...items.filter((t) => t && t.uri));
    offset += items.length;
    if (!items.length || offset >= (Number(r.totalLength) || 0)) break;
  }
  return out;
};
lib.liked = async (max = 10000) => {
  const api = R.svc("LibraryAPI"), out = [], step = 200;
  const first = await api.getTracks({ limit: step, offset: 0 });
  const total = Math.min(max, first.totalLength || first.total || 0), got = (first.items || []).length;
  out.push(...(first.items || []));
  // Сколько Spotify отдаёт за раз, решает он: дальше идём тем же шагом
  for (let o = got; got && o < total;) { const p = (await api.getTracks({ limit: step, offset: o })).items || []; if (!p.length) break; out.push(...p); o += p.length; }
  return out.filter((t) => t && t.uri);
};
lib.create = async (name, uris) => {
  const root = R.svc("RootlistAPI"), pl = R.svc("PlaylistAPI");
  let uri = await root.createPlaylist(name, { before: "start" });
  if (uri && typeof uri === "object") uri = uri.uri;
  if (!uri) throw new Error("Spotify не создал плейлист");
  for (let i = 0; i < uris.length; i += 100) await pl.add(uri, uris.slice(i, i + 100), { after: "end" });
  return uri;
};
lib.remove = async (uri, items) => { for (let i = 0; i < items.length; i += 100) await R.svc("PlaylistAPI").remove(uri, items.slice(i, i + 100).map((t) => ({ uri: t.uri, uid: t.uid }))); };
// Адрес песни в разметке не написан, берём его из данных, по которым Spotify нарисовал строку
lib.rowUri = (row) => {
  const k = Object.keys(row).find((x) => x.startsWith("__reactFiber$"));
  for (let f = k && row[k], i = 0; f && i < 14; f = f.return, i++) {
    const p = f.memoizedProps;
    if (!p || typeof p !== "object") continue;
    for (const v of [p.uri, p.item && p.item.uri, p.track && p.track.uri, p.data && p.data.uri]) if (typeof v === "string" && v.startsWith("spotify:track:")) return v;
  }
  return null;
};
// Добавить песни, которых там ещё нет. Возвращает, сколько добавлено
lib.addNew = async (uri, uris) => {
  const have = new Set((await lib.tracks(uri)).map((t) => t.uri)), list = [...new Set(uris)].filter((u) => !have.has(u));
  for (let i = 0; i < list.length; i += 100) await R.svc("PlaylistAPI").add(uri, list.slice(i, i + 100), { after: "end" });
  return list.length;
};
lib.likeNew = async (uris) => {
  const api = R.svc("LibraryAPI"), all = [...new Set(uris)], list = [];
  for (let i = 0; i < all.length; i += 50) { const p = all.slice(i, i + 50), has = [].concat(await api.contains(...p)); p.forEach((u, k) => { if (!has[k]) list.push(u); }); }
  for (let i = 0; i < list.length; i += 50) await api.add({ uris: list.slice(i, i + 50) });
  return list.length;
};
// Плейлист, страница которого открыта
lib.here = () => { const m = /^\/playlist\/(\w+)/.exec((R.platform.getHistory().location || {}).pathname || ""); return m ? "spotify:playlist:" + m[1] : null; };
// Все свои плейлисты разом: для копий и отметок «уже в плейлистах». Держим 10 минут или до правки.
//   { lists: [{ uri, name, own, uris }], meta: Map(uri → [название, исполнители]) }
let snap = null;
lib.snapshot = (fresh) => {
  if (snap && !fresh && Date.now() - snap.t < 600000) return snap.p;
  const p = (async () => {
    const lists = [], meta = new Map();
    await pool(await lib.playlists({ own: true }), 3, async (pl) => {
      try {
        const items = await lib.tracks(pl.uri);
        for (const t of items) if (t.name) meta.set(t.uri, [t.name, (t.artists || []).map((a) => a.name).join(", ")]);
        lists.push({ uri: pl.uri, name: pl.name, own: !!pl.isOwnedBySelf, uris: items.map((t) => t.uri) });
      } catch (e) { warn("плейлист " + pl.name, e); lists.push({ uri: pl.uri, name: pl.name, own: !!pl.isOwnedBySelf, failed: true, uris: [] }); }
    });
    return { lists, meta };
  })();
  snap = { t: Date.now(), p };
  p.catch(() => { snap = null; });
  return p;
};
// Песни плейлиста поменялись, кто бы это ни сделал: перечитываем только его, потом событие "playlist"
lib.watchEdits = () => {
  if (lib._edits) return;
  lib._edits = true;
  const late = new Map();
  try {
    R.svc("PlaylistAPI").getEvents().addListener("operation_complete", (e) => {
      const d = (e && e.data) || {};
      if (d.error || !d.uri) return;
      clearTimeout(late.get(d.uri));
      late.set(d.uri, setTimeout(async () => {
        late.delete(d.uri);
        try {
          const s = snap && (await snap.p), one = s && s.lists.find((l) => l.uri === d.uri);
          if (one) { const items = await lib.tracks(d.uri); one.uris = items.map((t) => t.uri); for (const t of items) if (t.name) s.meta.set(t.uri, [t.name, (t.artists || []).map((a) => a.name).join(", ")]); } else snap = null;
        } catch { snap = null; }
        lib.emit("playlist", d.uri);
      }, 1200));
    });
  } catch (e) { warn("плейлисты: события", e); }
};

// ---------- Поиск замены и переноса ----------
lib.norm = (s) => String(s || "").toLowerCase()
  .replace(/ё/g, "е")
  .replace(/\s*[([].*?(feat|ft\.|prod|remaster|version|верси|edit|mix|live)[^)\]]*[)\]]/gi, "")
  .replace(/\b(feat|ft)\.?\s.*$/i, "")
  .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
lib.similar = (a, b) => {
  a = lib.norm(a); b = lib.norm(b);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.includes(b) || b.includes(a)) return 0.85;
  const A = new Set(a.split(" ")), B = new Set(b.split(" "));
  let n = 0; A.forEach((x) => { if (B.has(x)) n++; });
  return n / Math.max(A.size, B.size);
};
// Публичный веб-API для этого клиента ограничен, ищем запросом самого клиента
lib.search = async (q) => {
  let res = null;
  for (const name of ["searchTracks", "searchDesktop"]) {
    if (!(await R.gqlDefAsync(name))) continue;
    res = await R.gql(name, { searchTerm: q, offset: 0, limit: 10, numberOfTopResults: 5, includeAudiobooks: false, includePreReleases: false, includeLocalConcertsField: false, includeArtistHasConcertsField: false });
    break;
  }
  if (!res) throw new Error("поиск Spotify недоступен");
  const tv = res.data && res.data.searchV2 && res.data.searchV2.tracksV2;
  return ((tv && tv.items) || []).map((x) => {
    const d = (x.item && x.item.data) || x.data || {};
    return { uri: d.uri, name: d.name, ms: (d.duration && d.duration.totalMilliseconds) || 0, playable: !(d.playability && d.playability.playable === false), album: (d.albumOfTrack && d.albumOfTrack.name) || "", cover: coverOf(d.albumOfTrack || {}), explicit: ((d.contentRating || {}).label || "") === "EXPLICIT", artists: ((d.artists && d.artists.items) || []).map((a) => ({ uri: a.uri, name: (a.profile && a.profile.name) || "" })) };
  }).filter((t) => t.uri && t.name);
};

// ---------- Звучание: темп, тональность, энергия ----------
const FEAT = ["energy", "valence", "danceability", "acousticness", "speechiness", "instrumentalness", "tempo", "loudness", "key", "mode"];
let feats = null, featsSave = 0;
const featsLoad = async () => (feats ||= (async () => (await store.get("features")) || {})());
const unpack = (a) => { if (!a) return null; const f = {}; FEAT.forEach((k, i) => (f[k] = a[i])); return f; };
lib.features = async (uris, onStep) => {
  const all = await featsLoad();
  const need = [...new Set(uris.filter((u) => /^spotify:track:/.test(u)).map(idOf))].filter((id) => !(id in all));
  let done = 0, bad = 0;
  await pool(need, 8, async (id) => {
    if (bad > 25) return;   // сервис не отвечает: не мучаем его дальше
    try {
      const r = await R.spotifyFetch(`${SPCLIENT}/audio-attributes/v1/audio-features/${id}?format=json`);
      if (r.ok) { const f = await r.json(); if (f.tempo) all[id] = FEAT.map((k) => Math.round((Number(f[k]) || 0) * 1000) / 1000); bad = 0; }
      else if (r.status === 404) all[id] = null;
      else bad++;
    } catch { bad++; }
    if (onStep && ++done % 10 === 0) onStep(done, need.length);
  });
  if (need.length) { clearTimeout(featsSave); featsSave = setTimeout(() => store.set("features", all).catch((e) => warn("звучание", e)), 1500); }
  return (uri) => unpack(all[idOf(uri)]);
};

// ---------- Альбомы и новинки ----------
const CAMELOT = { 1: [8, 3, 10, 5, 12, 7, 2, 9, 4, 11, 6, 1], 0: [5, 12, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10] };
lib.camelot = (f) => (f && f.key >= 0 && f.key < 12 ? [CAMELOT[f.mode ? 1 : 0][f.key], f.mode ? "B" : "A"] : null);
const coverOf = (d) => { const s = ((d.coverArt || {}).sources || []).slice().sort((a, b) => (a.width || 0) - (b.width || 0)); return (s.find((x) => x.width >= 300) || s[s.length - 1] || {}).url || ""; };
const release = (d, artist) => (d && d.uri ? {
  uri: d.uri, name: d.name || "", type: d.type || d.albumType || "ALBUM", cover: coverOf(d),
  date: (d.date && (d.date.isoString || (d.date.year ? `${d.date.year}-01-01` : ""))) || "", total: (d.tracks && d.tracks.totalCount) || 0,
  artists: ((d.artists && d.artists.items) || []).map((a) => ({ uri: a.uri, name: (a.profile && a.profile.name) || "" })).concat(artist && !(d.artists && d.artists.items && d.artists.items.length) ? [artist] : []),
} : null);
lib.discography = async (uri, max = 500, artist) => {
  const out = [];
  for (let offset = 0; offset < max;) {
    const limit = Math.min(50, max - offset);
    const r = await R.gql("queryArtistDiscographyAll", { uri, offset, limit, order: "DATE_DESC" });
    const all = ((((r.data || {}).artistUnion || {}).discography || {}).all) || {};
    const items = all.items || [];
    for (const g of items) for (const d of (g.releases && g.releases.items) || []) { const x = release(d, artist); if (x) out.push(x); }
    offset += items.length;
    if (!items.length || offset >= (all.totalCount || 0)) break;
  }
  return out;
};
lib.album = async (uri) => {
  const r = await R.gql("getAlbum", { uri, locale: "", offset: 0, limit: 300 });
  const a = (r.data || {}).albumUnion || {};
  return ((a.tracksV2 || a.tracks || {}).items || []).map((x) => x.track || x).filter((t) => t && t.uri && !(t.playability && t.playability.playable === false))
    .map((t) => ({ uri: t.uri, name: t.name || "", ms: (t.duration && t.duration.totalMilliseconds) || 0, artists: ((t.artists && t.artists.items) || []).map((x) => ({ uri: x.uri, name: (x.profile && x.profile.name) || "" })) }));
};
lib.followed = async () => {
  const r = await R.gql("queryWhatsNewFeed", { offset: 0, limit: 50, onlyUnPlayedItems: false, includedContentTypes: ["ALBUM"] });
  const items = (((r.data || {}).whatsNewFeedItems || {}).items) || [];
  return items.map((x) => release((x.content && x.content.data) || x.data)).filter((x) => x && x.uri.startsWith("spotify:album:"));
};

// ---------- Когда что слушали ----------
// Своя статистика плюс загруженный архив Spotify: uri → время последнего прослушивания
lib.lastHeard = async () => {
  const m = new Map(), h = await store.get("history");
  if (h) for (const [u, t] of Object.entries(h.last || {})) m.set(u, t);
  for (const p of settings.get("p:stats:plays", []) || []) if (p.t > (m.get(p.u) || 0)) m.set(p.u, p.t);
  return m;
};

// Похожая песня, которую можно включить: то же название, исполнитель и почти та же длина
lib.twin = async (t) => {
  const artist = (t.artists && t.artists[0] && t.artists[0].name) || "", ms = (t.duration && t.duration.milliseconds) || 0;
  if (!t.name || !artist) return null;
  const same = (x) => String(x.name).toLowerCase() === String(t.name).toLowerCase();
  return (await lib.search(`${artist} ${t.name}`))
    .filter((x) => x.playable && x.uri !== t.uri && lib.similar(t.name, x.name) >= 0.85 && x.artists.some((a) => lib.similar(artist, a.name) >= 0.85) && (!ms || !x.ms || Math.abs(x.ms - ms) < 8000))
    .map((x) => [x, lib.similar(t.name, x.name) - Math.abs(x.ms - ms) / 40000 + (same(x) ? 0.3 : 0)])
    .sort((a, b) => b[1] - a[1]).map((x) => x[0])[0] || null;
};

// Любимые исполнители: кого чаще слушали и чьих песен больше среди любимых
lib.favArtists = async (n = 30) => {
  const score = new Map();
  const add = (uri, name, k) => { if (!/^spotify:artist:/.test(uri || "")) return; const x = score.get(uri) || { uri, name, n: 0 }; x.n += k; score.set(uri, x); };
  if (R.stats) for (const a of R.stats.top(180, 200).artists) add(a.uri, a.name, a.c);
  try { for (const t of await lib.liked(1000)) { const a = (t.artists || [])[0]; if (a) add(a.uri, a.name, 2); } } catch (e) { warn("любимые исполнители", e); }
  return [...score.values()].sort((a, b) => b.n - a.n).slice(0, n);
};

// Все, от кого среди любимых есть хотя бы min песен. Совместная песня засчитывается каждому из авторов
lib.likedArtists = async (min = 2) => {
  const all = new Map();
  for (const t of await lib.liked()) for (const uri of new Set((t.artists || []).map((a) => a.uri))) {
    if (!/^spotify:artist:/.test(uri || "") || uri === "spotify:artist:0LyfQWJT6nXafLPZqxe9Of") continue;   // последний — «Разные исполнители»
    const x = all.get(uri) || { uri, name: t.artists.find((a) => a.uri === uri).name, n: 0 };
    x.n++; all.set(uri, x);
  }
  return [...all.values()].filter((x) => x.n >= min).sort((a, b) => b.n - a.n);
};
