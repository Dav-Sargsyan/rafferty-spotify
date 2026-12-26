// «Моя волна»: бесконечный поток под ваш вкус.
//
// Профиль вкуса (хранится между запусками):
//   - статистика Rafferty: что вы слушаете, со свежим весом (неделя важнее месяца);
//   - «набирающие» исполнители: слушаете чаще, чем раньше;
//   - отзывы волны: быстрые пропуски, дослушивания и лайки;
//   - звучание: средние темп, энергия, танцевальность, настроение ваших треков;
//   - время суток: утром и ночью слушают разное, поэтому звучание считаем и для текущих часов.
// Порция из 10 треков = знакомое (ваши частые и любимые) + новое (радио Spotify по вашим трекам
// и исполнителям, тематические плейлисты), новое сортируется по близости к вашему звучанию.
// Доля знакомого настраивается и сама подстраивается: пропускаете новое — знакомого больше.
// Публичный веб-API Spotify для этого клиента отвечает 429, поэтому всё через внутренние сервисы.

const WAVE_BASES = [
  ["my", "Моя волна"],
  ["track", "От трека"],
  ["artist", "Исполнитель"],
  ["playlist", "Плейлист"],
];
// fit(f) → 0…1, насколько трек подходит по звучанию; q — поиск тематических плейлистов [ru, en]
const WAVE_VIBES = {
  any: { label: "Любое" },
  energy: { label: "Энергичное", fit: (f) => f.energy >= 0.65 ? f.energy : 0, q: ["энергичный рэп", "energy hype"] },
  happy: { label: "Весёлое", fit: (f) => f.valence >= 0.55 && f.energy >= 0.4 ? f.valence : 0, q: ["весёлые песни", "happy hits"] },
  calm: { label: "Спокойное", fit: (f) => f.energy <= 0.5 ? 1 - f.energy : 0, q: ["спокойная музыка", "chill vibes"] },
  sad: { label: "Грустное", fit: (f) => f.valence <= 0.4 && f.energy <= 0.7 ? 1 - f.valence : 0, q: ["грустный рэп", "sad songs"] },
  love: { label: "Про любовь", fit: (f) => f.valence >= 0.25 && f.valence <= 0.75 && f.energy <= 0.68 ? 0.7 + f.acousticness * 0.3 : 0, q: ["песни о любви", "love songs"] },
  dark: { label: "Мрачное", fit: (f) => f.valence <= 0.32 && f.energy >= 0.4 ? 1 - f.valence : 0, q: ["мрачный рэп", "dark trap"] },
  workout: { label: "Тренировка", fit: (f) => f.energy >= 0.7 && f.tempo >= 105 ? f.energy : 0, q: ["рэп для тренировки", "workout"] },
  run: { label: "Бег", q: ["музыка для бега", "running 160 bpm"] },
  party: { label: "Вечеринка", fit: (f) => f.danceability >= 0.66 && f.energy >= 0.6 ? f.danceability : 0, q: ["вечеринка хиты", "party hits"] },
  focus: { label: "Фокус", fit: (f) => f.energy <= 0.55 && f.speechiness <= 0.15 ? 1 - f.speechiness : 0, q: ["музыка для учёбы", "deep focus"] },
  night: { label: "Ночь", fit: (f) => f.energy <= 0.5 ? 1 - f.energy : 0, q: ["ночной вайб", "late night vibes"] },
  drive: { label: "В дороге", fit: (f) => f.energy >= 0.5 && f.energy <= 0.88 && f.tempo >= 95 ? 0.6 + f.valence * 0.4 : 0, q: ["музыка в машину", "road trip"] },
};
// Бег: темп песни совпадает с шагом, в том числе вдвое медленнее или быстрее его
const runFit = (f, steps, wide = 0.045) => {
  const d = Math.min(...[1, 2, 0.5].map((k) => Math.abs(f.tempo * k - steps) / steps));
  return d <= wide && f.energy >= 0.45 ? (1 - d * 6) * (0.45 + f.energy * 0.55) : 0;
};
const WAVE_MOODS = ["any", "energy", "happy", "calm", "sad", "love", "dark"];
const WAVE_ACTS = ["run", "workout", "party", "focus", "night", "drive"];
const WAVE_GENRES = [
  ["any", "Любой", null],
  ["rap", "Рэп", ["русский рэп", "rap"]],
  ["pop", "Поп", ["русский поп", "pop hits"]],
  ["rock", "Рок", ["русский рок", "rock classics"]],
  ["electro", "Электроника", ["электроника", "electronic"]],
  ["rnb", "R&B", ["русский r&b", "r&b"]],
  ["phonk", "Фонк", ["фонк", "phonk"]],
  ["indie", "Инди", ["русский инди", "indie"]],
];

plugins.define({
  id: "wave",
  name: "Моя волна",
  category: "sound",
  core: true,
  icon: "wave",
  tags: ["dj", "радио", "рекомендации", "волна"],
  description: "Бесконечный поток музыки под ваш вкус. Выберите настроение, занятие или жанр либо начните с любого трека, исполнителя или плейлиста. Плитка «Моя волна» находится над вашими плейлистами.",
  settings: [],

  start(ctx) {
    const SP = "https://spclient.wg.spotify.com";
    const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
    const DAY = 864e5;

    const cfg = () => ({
      base: ctx.get("base") || "my",
      vibe: WAVE_VIBES[ctx.get("vibe")] ? ctx.get("vibe") : "any",
      genre: ctx.get("genre") || "any",
      fam: ctx.get("fam") ?? 65,                 // доля знакомого, %
      playlist: ctx.get("playlist") || null,     // { uri, name }
      steps: ctx.get("steps") || 165,            // бег: шагов в минуту
      hours: ctx.get("hours") ?? true,           // учитывать время суток
    });

    // ---------- Треки из разных источников → один вид ----------
    const T = (uri, name, artists, dur) => ({ uri, name: name || "", artists: (artists || []).filter((a) => a && a.uri), duration_ms: dur || 0 });
    const normTrack = (t) => t && t.uri && String(t.uri).startsWith("spotify:track:")
      ? T(t.uri, t.name, (t.artists && t.artists.length ? t.artists : t.album && t.album.artist ? [t.album.artist] : []).map((a) => ({ uri: a.uri, name: a.name })), (t.duration && t.duration.milliseconds) || t.duration_ms)
      : null;
    const playlistTracks = async (uri, limit = 100) => {
      const c = await R.svc("PlaylistAPI").getContents(uri, { limit, offset: 0 });
      return (c.items || []).map(normTrack).filter(Boolean);
    };

    let likedCache = null, likedAt = 0;
    const liked = async () => {
      if (likedCache && Date.now() - likedAt < 10 * 60000) return likedCache;
      const out = [];
      try {
        const lib = R.svc("LibraryAPI");
        const first = await lib.getTracks({ limit: 50, offset: 0 });
        out.push(...(first.items || []));
        const total = first.totalLength || first.total || 0;
        for (let k = 0; k < 3 && total > 100; k++) out.push(...((await lib.getTracks({ limit: 50, offset: 50 + Math.floor(Math.random() * (total - 100)) })).items || []));
      } catch (e) { warn("волна: лайки", e); }
      likedCache = out.map(normTrack).filter(Boolean);
      likedAt = Date.now();
      return likedCache;
    };

    const radio = async (uri) => {
      const r = await R.spotifyFetch(`${SP}/inspiredby-mix/v2/seed_to_playlist/${uri}?response-format=json`);
      if (!r.ok) throw new Error("радио: " + r.status);
      const j = await r.json();
      const pl = j && j.mediaItems && j.mediaItems[0] && j.mediaItems[0].uri;
      if (!pl) throw new Error("нет радио");
      return playlistTracks(pl);
    };
    const safe = async (p) => { try { return await p; } catch (e) { warn("волна:", e && e.message); return []; } };

    const artistTop = async (uri) => {
      const r = await R.gql("queryArtistOverview", { uri, locale: "", includePrerelease: false });
      const items = (((((r.data || {}).artistUnion || {}).discography || {}).topTracks || {}).items) || [];
      return items.map((x) => x.track || x).filter((t) => t && t.uri).map((t) => T(t.uri, t.name, ((t.artists && t.artists.items) || []).map((a) => ({ uri: a.uri, name: a.profile && a.profile.name })), t.duration && t.duration.totalMilliseconds));
    };

    const searchPlaylists = async (term) => {
      const r = await R.gql("searchDesktop", { searchTerm: term, offset: 0, limit: 6, numberOfTopResults: 5, includeAudiobooks: false, includePreReleases: false, includeLocalConcertsField: false, includeArtistHasConcertsField: false });
      const items = ((((r.data || {}).searchV2 || {}).playlists || {}).items || []).map((x) => x.data || x).filter((d) => d && d.uri);
      // Плейлисты самого Spotify обычно точнее пользовательских
      return items.sort((a, b) => (b.uri.includes(":37i9dQZF1") ? 1 : 0) - (a.uri.includes(":37i9dQZF1") ? 1 : 0)).slice(0, 2).map((d) => d.uri);
    };
    const themed = async (queries, ru) => {
      const out = [];
      const qs = ru ? queries : queries.slice().reverse();
      for (const q of qs.slice(0, 2)) for (const pl of await safe(searchPlaylists(q))) out.push(...(await safe(playlistTracks(pl, 80))));
      return out;
    };

    // ---------- Звучание треков (кэш переживает перезапуск) ----------
    const FKEYS = ["energy", "valence", "danceability", "acousticness", "speechiness", "instrumentalness", "tempo"];
    const featStore = ctx.get("feat") || {};          // id → [7 чисел]
    let featDirty = false;
    const featOf = (uri) => { const a = featStore[idOf(uri)]; if (!a) return null; const f = {}; FKEYS.forEach((k, i) => (f[k] = a[i])); return f; };
    const loadFeatures = async (tracks, cap = 140) => {
      const need = [...new Set(tracks.map((t) => idOf(t.uri)))].filter((id) => !featStore[id]).slice(0, cap);
      let i = 0;
      const worker = async () => {
        while (i < need.length) {
          const id = need[i++];
          try {
            const r = await R.spotifyFetch(`${SP}/audio-attributes/v1/audio-features/${id}?format=json`);
            if (!r.ok) continue;
            const f = await r.json();
            featStore[id] = FKEYS.map((k) => Math.round((Number(f[k]) || 0) * 1000) / 1000);
            featDirty = true;
          } catch {}
        }
      };
      await Promise.all([worker(), worker(), worker(), worker(), worker(), worker()]);
      if (featDirty) {
        const keys = Object.keys(featStore);
        if (keys.length > 2000) keys.slice(0, keys.length - 2000).forEach((k) => delete featStore[k]);
        ctx.set("feat", featStore);
        featDirty = false;
      }
    };
    const vec = (f) => [f.energy, f.valence, f.danceability, f.acousticness, f.speechiness, f.instrumentalness, Math.min(1, f.tempo / 200)];

    // ---------- Профиль вкуса ----------
    const fb = () => ctx.get("fb") || { t: {}, a: {}, adapt: 0 };
    const saveFb = (x) => ctx.set("fb", x);
    let profile = null, profileAt = 0;
    const buildProfile = async () => {
      if (profile && Date.now() - profileAt < 20 * 60000) return profile;
      const plays = settings.get("p:stats:plays", []) || [], meta = settings.get("p:stats:meta", {}) || {};
      const now = Date.now(), tScore = new Map(), aScore = new Map(), aWeek = new Map(), aBefore = new Map(), aName = new Map();
      for (const p of plays) {
        const age = (now - p.t) / DAY;
        if (age > 120) continue;
        const w = Math.exp(-age / 10);
        tScore.set(p.u, (tScore.get(p.u) || 0) + w);
        const m = meta[p.u] || {};
        if (m.au) {
          aScore.set(m.au, (aScore.get(m.au) || 0) + w);
          aName.set(m.au, m.an || "");
          if (age <= 7) aWeek.set(m.au, (aWeek.get(m.au) || 0) + 1);
          else if (age <= 35) aBefore.set(m.au, (aBefore.get(m.au) || 0) + 1);
        }
      }
      // Свежие лайки — тоже сигнал (первые в списке = недавние)
      const lk = await liked();
      lk.slice(0, 50).forEach((t, i) => { tScore.set(t.uri, (tScore.get(t.uri) || 0) + 0.6 * (1 - i / 50)); t.artists.forEach((a) => { aScore.set(a.uri, (aScore.get(a.uri) || 0) + 0.25); aName.set(a.uri, a.name); }); });
      const f = fb();
      for (const [a, s] of Object.entries(f.a)) aScore.set(a, (aScore.get(a) || 0) + s);
      for (const [t, s] of Object.entries(f.t)) tScore.set(t, (tScore.get(t) || 0) + s);
      // Набирающие: на этой неделе заметно чаще, чем в среднем за прошлый месяц
      const rising = [...aWeek].filter(([a, n]) => n >= 3 && n > ((aBefore.get(a) || 0) / 4) * 1.8).sort((x, y) => y[1] - x[1]).map(([a]) => a).slice(0, 6);
      rising.forEach((a) => aScore.set(a, (aScore.get(a) || 0) + 1.5));
      const topTracks = [...tScore].filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1]).slice(0, 80).map(([u]) => u);
      const topArtists = [...aScore].filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1]).slice(0, 25).map(([a]) => a);
      const metaTrack = (u) => { const m = meta[u]; if (m) return T(u, m.n, m.au ? [{ uri: m.au, name: m.an }] : []); return lk.find((t) => t.uri === u) || null; };
      // Звучание: среднее по вашим топ-трекам
      const sample = topTracks.slice(0, 80).map(metaTrack).filter(Boolean).concat(lk.slice(0, 40));
      // Что вы слушаете в это время суток (два часа в обе стороны, за последние два месяца)
      const hour = new Date().getHours(), nowUris = new Map();
      for (const p of plays) {
        if (now - p.t > 60 * DAY) continue;
        const d = Math.abs(new Date(p.t).getHours() - hour);
        if (Math.min(d, 24 - d) <= 2) nowUris.set(p.u, (nowUris.get(p.u) || 0) + 1);
      }
      const hourTracks = [...nowUris].sort((a, b) => b[1] - a[1]).slice(0, 50).map(([u]) => metaTrack(u)).filter(Boolean);
      await loadFeatures(sample.concat(hourTracks), 150);
      const hourVecs = hourTracks.map((t) => featOf(t.uri)).filter(Boolean).map(vec);
      const hourTaste = hourVecs.length >= 8 ? hourVecs[0].map((_, i) => hourVecs.reduce((s, v) => s + v[i], 0) / hourVecs.length) : null;
      const sampleVecs = sample.map((t) => featOf(t.uri)).filter(Boolean).map((ff) => ({ f: ff, v: vec(ff) }));
      const vs = sampleVecs.map((x) => x.v);
      const taste = vs.length ? vs[0].map((_, i) => vs.reduce((s, v) => s + v[i], 0) / vs.length) : null;
      // Язык библиотеки: чтобы тематические плейлисты искать по-русски или по-английски
      const names = sample.map((t) => t.name + " " + t.artists.map((a) => a.name).join(" ")).join(" ");
      const cyr = (names.match(/[а-яё]/gi) || []).length, lat = (names.match(/[a-z]/gi) || []).length;
      profile = { tScore, aScore, aName, rising, topTracks, topArtists, metaTrack, taste, hourTaste, nowUris, sampleVecs, ru: cyr * 3 >= lat, liked: new Set(lk.map((t) => t.uri)) };
      profileAt = Date.now();
      return profile;
    };
    const sim = (taste, uri) => {
      const f = featOf(uri);
      if (!taste || !f) return 0.5;
      const v = vec(f);
      let d = 0; for (let i = 0; i < v.length; i++) d += (v[i] - taste[i]) ** 2;
      return Math.max(0, 1 - Math.sqrt(d) / 1.2);
    };

    // ---------- Состояние ----------
    const w = { on: false, busy: false, queued: new Map(), played: new Set(), nope: new Set(), seeds: new Set(), cur: null, curStart: 0, count: 0, label: "", run: 0 };
    const listeners = new Set();
    const notify = () => listeners.forEach((f) => { try { f(); } catch {} });

    const banned = (t) => {
      const tr = settings.get("p:trash:tracks", []) || [], ar = settings.get("p:trash:artists", []) || [];
      return tr.some((x) => x.uri === t.uri) || t.artists.some((a) => ar.some((b) => b.uri === a.uri));
    };
    const heardSince = (ms) => {
      const plays = settings.get("p:stats:plays", []) || [], cut = Date.now() - ms, s = new Set();
      for (let i = plays.length - 1; i >= 0 && plays[i].t > cut; i--) s.add(plays[i].u);
      return s;
    };
    const famShare = () => Math.max(0.25, Math.min(0.9, cfg().fam / 100 + (fb().adapt || 0)));

    // ---------- Порция ----------
    // Что волна уже ставила: не повторяем это пару дней, даже если трек ваш любимый
    const hist = () => ctx.get("hist") || {};
    const markHist = (uri) => {
      const hh = hist(), cut = Date.now() - 3 * DAY;
      hh[uri] = Date.now();
      for (const k in hh) if (hh[k] < cut) delete hh[k];
      const keys = Object.keys(hh);
      if (keys.length > 700) keys.sort((a, b) => hh[a] - hh[b]).slice(0, keys.length - 700).forEach((k) => delete hh[k]);
      ctx.set("hist", hh);
    };
    // Случайный выбор с весами: лучшие попадаются чаще, но не всегда одни и те же
    const pick = (list, score, k, cap = 2, per = new Map()) => {
      const pool = list.map((t) => ({ t, s: score(t) })).sort((a, b) => b.s - a.s).slice(0, Math.max(30, k * 4));
      const res = [];
      while (res.length < k && pool.length) {
        const top = pool[0].s, ws = pool.map((x) => Math.exp((x.s - top) / 0.45));
        let r = Math.random() * ws.reduce((a, b) => a + b, 0), i = 0;
        while (i < ws.length - 1 && (r -= ws[i]) > 0) i++;
        const { t } = pool.splice(i, 1)[0];
        const a = (t.artists[0] || {}).uri || t.uri;
        if ((per.get(a) || 0) >= cap) continue;
        per.set(a, (per.get(a) || 0) + 1);
        res.push(t);
      }
      return res;
    };
    const weightedSeeds = (uris, weight, k) => pick(uris.map((u) => ({ uri: u, artists: [{ uri: u }] })), (x) => Math.log1p(weight(x.uri)), k, 1).map((x) => x.uri);

    const related = async (artistUri) => {
      const r = await R.gql("queryArtistOverview", { uri: artistUri, locale: "", includePrerelease: false });
      const items = ((((r.data || {}).artistUnion || {}).relatedContent || {}).relatedArtists || {}).items || [];
      return items.map((a) => a && a.uri).filter(Boolean);
    };
    const sessionSkips = new Map();   // исполнитель → сколько раз пропустили в этот раз

    // loose: подходящее кончилось, поэтому берём и то, что недавно звучало или уже было в этой волне
    const nextBatch = async (n = 10, loose = false, wide = false) => {
      const c = wide ? { ...cfg(), vibe: "any", genre: "any" } : cfg(), P = await buildProfile(), vibe = c.vibe === "run" ? { ...WAVE_VIBES.run, fit: (x) => runFit(x, c.steps), wider: (x) => runFit(x, c.steps, 0.09) } : WAVE_VIBES[c.vibe], genre = WAVE_GENRES.find((g) => g[0] === c.genre);
      const item = player.item(), curA = item && item.artists && item.artists[0] && item.artists[0].uri;
      const f = fb(), hh = hist(), now = Date.now();
      const recent = heardSince(loose ? 1800e3 : 4 * 3600e3), recent60 = heardSince(loose ? DAY : 60 * DAY);
      const lately = new Set([...w.played].slice(-Math.min(15, w.played.size >> 1)));
      const ok = (t) => t && (loose && w.played.has(t.uri) ? !lately.has(t.uri) && !(w.cur && w.cur.uri === t.uri) : !w.played.has(t.uri) && !w.queued.has(t.uri)) && !w.nope.has(t.uri) && !banned(t) && (f.t[t.uri] || 0) > -2 && (loose || !(hh[t.uri] > now - 2 * DAY));

      // Новое собираем «голосованием»: трек, который советуют радио нескольких ваших
      // треков и исполнителей сразу, почти наверняка в вашем вкусе
      const votes = new Map();
      const vote = (list, w8, why) => { for (const t of list) { if (!t || !t.uri) continue; const v = votes.get(t.uri); if (v) v.v += w8; else votes.set(t.uri, { t, v: w8, why }); } };
      // «Не то, обновить»: начинаем с других песен и исполнителей, чем в прошлый раз
      const other = (x, k) => (w.seeds.has(x) ? k * 0.1 : k);
      const relatedTops = async (artists, k) => {
        const rel = [...new Set((await Promise.all(artists.map((a) => safe(related(a))))).flat())].filter((a) => !P.aScore.has(a));
        const tops = await Promise.all(shuffle(rel).slice(0, k).map((a) => safe(artistTop(a))));
        tops.forEach((list) => vote(list.slice(0, 6), 0.8, "Похожий исполнитель, которого вы ещё не слушали"));
      };

      let fam = [], seedTracks = [], seedArtists = [];
      if (c.base === "my") {
        fam = P.topTracks.map(P.metaTrack).filter(Boolean).concat(await liked());
        seedTracks = weightedSeeds(P.topTracks.slice(0, 40), (u) => other(u, (P.tScore.get(u) || 0) * (c.hours && P.nowUris.has(u) ? 1.6 : 1)), 3);
        seedArtists = weightedSeeds([...new Set([...P.rising, ...P.topArtists.slice(0, 15)])], (a) => other(a, P.aScore.get(a) || 0), 3);
      } else if (c.base === "track" && item) {
        seedTracks = [item.uri];
        seedArtists = curA ? [curA] : [];
        fam = P.topTracks.map(P.metaTrack).filter((t) => t && t.artists.some((a) => a.uri === curA));
      } else if (c.base === "artist" && curA) {
        const top = await safe(artistTop(curA));
        fam = top.concat(P.topTracks.map(P.metaTrack).filter((t) => t && t.artists.some((a) => a.uri === curA)));
        seedTracks = shuffle(top.slice(0, 6)).slice(0, 2).map((t) => t.uri);
        seedArtists = [curA];
      } else if (c.base === "playlist" && c.playlist) {
        fam = await safe(playlistTracks(c.playlist.uri, 300));
        seedTracks = shuffle(fam.slice()).slice(0, 3).map((t) => t.uri);
        const cnt = new Map(); fam.forEach((t) => t.artists.slice(0, 1).forEach((a) => cnt.set(a.uri, (cnt.get(a.uri) || 0) + 1)));
        seedArtists = [...cnt].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([a]) => a);
        seedArtists = shuffle(seedArtists).slice(0, 2);
      } else {
        fam = P.topTracks.map(P.metaTrack).filter(Boolean).concat(await liked());
        seedTracks = P.topTracks.slice(0, 2);
      }
      const radios = await Promise.all([...seedTracks.map((u) => safe(radio(u))), ...seedArtists.map((a) => safe(radio(a)))]);
      const trackName = (u) => { const t = (item && item.uri === u && item) || P.metaTrack(u) || fam.find((x) => x.uri === u); return t && t.name; };
      const artistName = (a) => P.aName.get(a) || (a === curA && item.artists[0].name);
      radios.forEach((list, i) => {
        const tr = i < seedTracks.length, nm = tr ? trackName(seedTracks[i]) : artistName(seedArtists[i - seedTracks.length]);
        vote(list, tr ? 1 : 0.9, nm ? (tr ? `Похоже на «${nm}»` : `Слушают вместе с ${nm}`) : "Похоже на то, что вы слушаете");
      });
      w.seeds = new Set([...seedTracks, ...seedArtists]);
      if (c.base === "track") fam = fam.concat(radios.flat().filter((t) => P.liked.has(t.uri) || P.tScore.has(t.uri)));
      await relatedTops(seedArtists.slice(0, 2), c.base === "my" ? 4 : 3);

      // Настроение, занятие, жанр: подборки самого Spotify задают рамку
      const q = [];
      if (genre && genre[2] && vibe.q) q.push([`${genre[2][0]} ${vibe.q[0].split(" ")[0]}`, `${vibe.q[1]} ${genre[2][1]}`]);
      else if (genre && genre[2]) q.push(genre[2]);
      else if (vibe.q) q.push(vibe.q);
      let themedSet = null;
      for (const qq of q) { const tt = await themed(qq, P.ru); vote(tt, 0.5, `Из подборок Spotify: ${qq[P.ru ? 0 : 1]}`); themedSet = new Set([...(themedSet || []), ...tt.map((t) => t.uri)]); }
      let genreArtists = null;
      if (genre && genre[2] && themedSet) genreArtists = new Set([...votes.values()].filter((x) => themedSet.has(x.t.uri)).flatMap((x) => x.t.artists.map((a) => a.uri)));

      const dedup = (list) => { const s = new Set(); return list.filter((t) => ok(t) && !s.has(t.uri) && s.add(t.uri)); };
      fam = dedup(fam).filter((t) => !recent.has(t.uri));
      let fresh = dedup([...votes.values()].map((x) => x.t)).filter((t) => !P.liked.has(t.uri) && !recent60.has(t.uri) && !P.tScore.has(t.uri));
      if (genreArtists && genreArtists.size) {
        const g = fam.filter((t) => t.artists.some((a) => genreArtists.has(a.uri)));
        if (g.length >= 4) fam = g;
        const gf = fresh.filter((t) => themedSet.has(t.uri) || t.artists.some((a) => genreArtists.has(a.uri)));
        if (gf.length >= 6) fresh = gf;
      }

      // Звучание: сначала самые вероятные кандидаты
      const vOf = (t) => (votes.get(t.uri) || { v: 0 }).v;
      const knownFit = (t) => { const ff = vibe.fit && featOf(t.uri); return ff && vibe.fit(ff) > 0 ? 1 : 0; };
      fam = shuffle(fam).sort((a, b) => knownFit(b) - knownFit(a)).slice(0, 140);
      fresh = fresh.sort((a, b) => vOf(b) - vOf(a) + (Math.random() - 0.5) * 0.4).slice(0, 180);
      await loadFeatures([...fam.slice(0, vibe.fit ? 110 : 50), ...fresh.slice(0, vibe.fit ? 130 : 90)], vibe.fit ? 240 : 150);
      const vibeOk = (list, min) => {
        if (!vibe.fit) return list;
        const good = list.filter((t) => { const ff = featOf(t.uri); return ff && vibe.fit(ff) > 0; });
        if (good.length >= min) return good;
        const loose = list.filter((t) => { const ff = featOf(t.uri); return !ff || vibe.fit(ff) > 0; });
        return loose.length >= min ? loose : list;
      };
      if (vibe.wider) {
        // Бег: песня не в темпе хуже, чем повтор исполнителя, поэтому неподходящие не берём совсем
        const fits = (fit) => [fam, fresh].map((l) => l.filter((t) => { const ff = featOf(t.uri); return ff && fit(ff) > 0; }));
        let [a, b] = fits(vibe.fit);
        if (a.length + b.length < n) [a, b] = fits(vibe.wider);
        if (a.length + b.length < 4) throw new Error(`мало песен под ${c.steps} шагов в минуту, попробуйте другой темп`);
        fam = a; fresh = b;
      } else { fam = vibeOk(fam, 4); fresh = vibeOk(fresh, 6); }

      // Ориентир по звучанию: ваши собственные треки этого настроения, а если их мало — весь ваш вкус
      let taste = P.taste;
      if (!vibe.fit && c.hours && P.hourTaste && taste) taste = taste.map((x, i) => x * 0.4 + P.hourTaste[i] * 0.6);
      if (vibe.fit && P.sampleVecs) {
        const mine = P.sampleVecs.filter((x) => vibe.fit(x.f) > 0).map((x) => x.v);
        if (mine.length >= 4) taste = mine[0].map((_, i) => mine.reduce((s, v) => s + v[i], 0) / mine.length);
      }
      const aff = (t) => t.artists.reduce((s, a) => s + Math.min(3, P.aScore.get(a.uri) || 0) + (f.a[a.uri] || 0) * 0.5 - (sessionSkips.get(a.uri) || 0) * 1.2, 0);
      const vfit = (t) => { const ff = featOf(t.uri); return vibe.fit && ff ? vibe.fit(ff) : 0.5; };
      const lastHeard = await lib.lastHeard();
      // Знакомое: любимое, но давно не звучавшее — приятнее всего услышать снова
      const famScore = (t) => {
        const ago = (now - (lastHeard.get(t.uri) || now - 30 * DAY)) / DAY;
        return Math.log1p(P.tScore.get(t.uri) || 0) * 0.55 + (P.liked.has(t.uri) ? 0.4 : 0) + Math.min(1, ago / 14) * 0.8 + aff(t) * 0.15 + vfit(t) * 0.8 + sim(taste, t.uri) * 0.6
          + (c.hours && P.nowUris.has(t.uri) ? 0.3 : 0);
      };
      const newScore = (t) => Math.log1p(vOf(t)) * 1.3 + sim(taste, t.uri) * 1.4 + Math.min(2, aff(t)) * 0.4 + vfit(t) * 0.9 + (themedSet && themedSet.has(t.uri) ? 0.25 : 0);

      const famWhy = (t) => {
        const last = lastHeard.get(t.uri), days = last ? Math.round((now - last) / DAY) : 0;
        if (c.base === "playlist" && c.playlist) return `Из плейлиста «${c.playlist.name}»`;
        if (days >= 14) return `Вы любите эту песню, но не слушали ${days} ${plural(days, "день", "дня", "дней")}`;
        if (c.hours && (P.nowUris.get(t.uri) || 0) >= 2) return "Вы часто включаете её в это время";
        if (P.liked.has(t.uri)) return "Из ваших любимых";
        return P.tScore.has(t.uri) ? "Вы часто её слушаете" : "Популярная песня этого исполнителя";
      };

      // Смешиваем по доле знакомого; от одного исполнителя не больше двух треков, нового — одного
      const share = famShare(), nf = Math.round(n * share), per = new Map();
      const A = pick(fam, famScore, nf, 2, per), B = pick(fresh, newScore, n - A.length, 1, per);
      if (A.length + B.length < n) A.push(...pick(fam.filter((t) => !A.includes(t)), famScore, n - A.length - B.length, 2, per));
      if (A.length + B.length < n) B.push(...pick(fresh.filter((t) => !B.includes(t)), newScore, n - A.length - B.length, 2, per));
      const out = [];
      let i = 0, j = 0;
      while (out.length < A.length + B.length) {
        const wantFam = (j >= B.length) || (i < A.length && (out.length === 0 ? Math.random() < share : i / out.length < share));
        const t = wantFam ? A[i++] : B[j++];
        if (t) out.push(Object.assign(t, { _fam: wantFam, _why: wantFam ? famWhy(t) : (votes.get(t.uri) || {}).why || "Похоже на ваш вкус" }));
      }
      for (let k = 1; k < out.length - 1; k++) if (out[k].artists[0] && out[k - 1].artists[0] && out[k].artists[0].uri === out[k - 1].artists[0].uri) [out[k], out[k + 1]] = [out[k + 1], out[k]];
      return out;
    };

    const gather = async (n, wide) => {
      let out = [], err = null;
      try { out = await nextBatch(n); } catch (e) { err = e; }
      if (out.length < 4) try { out = out.concat((await nextBatch(n, true)).filter((t) => !out.some((x) => x.uri === t.uri))); err = null; } catch (e) { err = e; }
      // Под настроение не осталось ничего: лучше просто песни по вкусу, чем тишина
      if (!out.length && wide) out = await nextBatch(n, true, true);
      if (!out.length && err) throw err;
      return out;
    };
    const enqueue = async (tracks) => {
      for (const t of tracks) w.played.delete(t.uri), w.queued.set(t.uri, { t, good: false });
      return tracks.length ? player.queueOwn(tracks.map((t) => t.uri)) : false;
    };
    // Держим в очереди запас. Считаем по самой очереди Spotify, а не по памяти: песни из неё могли
    // убрать, а Spotify — отклонить. Не вышло — пробуем ещё, волна не должна молча закончиться
    let fails = 0, refillT = 0;
    const waveLeft = async () => (await player.queueNow()).queued.filter((x) => w.queued.has(x.uri)).length;
    const again = () => { clearTimeout(refillT); refillT = setTimeout(refill, Math.min(60000, 3000 * 2 ** fails++)); };
    const refill = async () => {
      clearTimeout(refillT);
      if (!w.on) return;
      if (w.busy) { refillT = setTimeout(refill, 2000); return; }
      const run = w.run, live = () => w.on && w.run === run;
      w.busy = true;
      let retry = false;
      try {
        if (await waveLeft() >= 4) { fails = 0; return; }
        const more = await gather(10, true);
        if (!live()) return;   // остановили, пока подбирал: очередь не трогаем
        if (await enqueue(more)) fails = 0;
        else { retry = true; for (const t of more) if (!w.played.has(t.uri)) w.queued.delete(t.uri); }
      } catch (e) { warn("волна: подкачка", e); retry = true; }
      finally { w.busy = false; if (retry && live()) again(); }
    };
    const label = () => {
      const c = cfg(), parts = [];
      const it = player.item();
      if (c.base === "track") parts.push("от «" + (w.seedName || (it && it.name) || "трека") + "»");
      else if (c.base === "artist") parts.push(w.seedName || "исполнитель");
      else if (c.base === "playlist") parts.push(c.playlist ? c.playlist.name : "плейлист");
      if (c.vibe === "run") parts.push(`бег, ${c.steps} шагов в минуту`);
      else if (c.vibe !== "any") parts.push(WAVE_VIBES[c.vibe].label.toLowerCase());
      if (c.genre !== "any") parts.push(WAVE_GENRES.find((g) => g[0] === c.genre)[1].toLowerCase());
      return parts.join(" · ") || "по вашему вкусу";
    };

    // ---------- Запуск, перестройка, остановка ----------
    const start = async ({ keepCurrent = false } = {}) => {
      if (w.busy) return;
      w.busy = true; notify();
      try {
        const it = player.item();
        const c = cfg();
        w.seedName = c.base === "track" ? it && it.name : c.base === "artist" ? it && it.artists && it.artists[0] && it.artists[0].name : "";
        const rebuilding = keepCurrent && w.on;
        if (!rebuilding) { w.played.clear(); w.nope.clear(); w.count = 0; }
        const batch = await gather(12);
        if (!batch.length) throw new Error("не нашлось треков");
        // «Повтор одного трека» не дал бы волне сдвинуться с места
        if (player.state && Number(player.state.repeat) === 2) { try { await player.api.setRepeat(0); } catch {} }
        // Настройку поменяли — новое начинается сразу, как в радио
        w.queued = new Map(batch.map((t) => [t.uri, { t, good: false }]));
        w.cur = null;
        w.on = true;
        const run = ++w.run;
        w.label = label();
        fails = 0;
        const added = await player.playOwn(batch.map((t) => t.uri), "wave");
        if (w.run !== run) return;   // пока запускалась, включили другое
        if (!added) again();
        R.toast(rebuilding ? "Волна: " + w.label : "Моя волна: " + w.label, { ms: 1800 });
      } catch (e) {
        stop();
        R.toast("Волна не запустилась: " + e.message, { ms: 4000 });
        warn("волна", e);
      } finally { w.busy = false; notify(); }
    };
    let rebuildT = 0;
    const stop = (why) => {
      clearTimeout(rebuildT); clearTimeout(refillT);
      if (!w.on) return;
      w.on = false;
      w.run++;
      if (player.ownsQueue("wave")) player.releaseQueue();   // песни волны не должны играть после неё
      notify();
      if (why) R.toast(why, { ms: 1800 });
    };
    ctx.on(player, "ownlost", (owner) => { if (owner === "wave") stop("Волна остановлена: включили другое"); });
    // Старые версии забывали песни волны в очереди Spotify. Один раз убираем те, что подбирала волна
    if (!ctx.get("swept")) setTimeout(async () => {
      try {
        if (player.ownCtx()) { ctx.set("swept", true); return; }
        const left = new Set(((await player.api.getQueue()) || { queued: [] }).queued.map((x) => x.uri).filter((u) => featOf(u)));
        if (!left.size || await player.dropFromQueue(left, () => !player.ownCtx())) ctx.set("swept", true);
      } catch (e) { warn("волна: очистка очереди", e); }
    }, 6000);
    // Spotify перезапустили, а в нём доигрывает волна: продолжаем её, иначе песни кончились бы вместе с очередью
    const resume = async () => {
      if (w.on || w.busy || player.switching || !player.ownsQueue("wave") || !player.playsOwn()) return;
      w.busy = true;
      try {
        const q = await player.queueNow(), it = normTrack(player.item());
        const list = [it, ...q.queued.map(normTrack)].filter(Boolean);
        if (!it || w.on) return;
        w.queued = new Map(list.map((t) => [t.uri, { t, good: false }]));
        w.played.clear(); w.nope.clear(); w.played.add(it.uri);
        w.cur = it; w.curStart = Date.now(); w.count = 1; w.on = true; w.run++; w.label = label(); fails = 0;
      } catch (e) { warn("волна: продолжение", e); }
      finally { w.busy = false; notify(); }
      if (w.on) refill();
    };
    resume();
    const offResume = player.on("update", () => { if (w.on || !player.ownsQueue("wave")) return; resume(); });
    ctx.onStop(offResume);
    const toggle = () => (w.on ? stop("Волна остановлена") : (sessionSkips.clear(), start()));
    // Настройку поменяли, пока волна подбирает треки: ждём и перестраиваем
    const rebuild = () => { if (!w.on) return; if (w.busy) rebuildT = setTimeout(rebuild, 700); else start({ keepCurrent: true }); };
    // «Не то, обновить»: всё, что стояло в очереди, больше не предлагаем, подбор идёт от других песен
    const another = () => {
      if (!w.on || w.busy) return;
      for (const u of w.queued.keys()) if (!w.played.has(u)) w.nope.add(u);
      if (w.cur) {
        w.nope.add(w.cur.uri);
        w.cur.artists.slice(0, 1).forEach((a) => sessionSkips.set(a.uri, (sessionSkips.get(a.uri) || 0) + 1));
      }
      start({ keepCurrent: true });
    };
    const why = () => (w.on && w.cur && w.cur._why) || "";
    const changed = () => { if (w.on) { clearTimeout(rebuildT); rebuildT = setTimeout(rebuild, 700); } notify(); };

    // ---------- Обучение ----------
    ctx.on(player, "songchange", async () => {
      const item = player.item();
      if (!w.on || !item || player.isAd({ item })) return;
      if (w.cur && w.queued.has(w.cur.uri)) {
        const listened = Date.now() - w.curStart, dur = w.cur.duration_ms || player.duration() || 180000;
        const f = fb();
        const bump = (k) => w.cur.artists.forEach((a) => (f.a[a.uri] = Math.max(-4, Math.min(6, (f.a[a.uri] || 0) + k))));
        if (listened < Math.min(30000, dur * 0.25)) {
          bump(-0.6); f.t[w.cur.uri] = (f.t[w.cur.uri] || 0) - 1.2;
          w.cur.artists.forEach((a) => sessionSkips.set(a.uri, (sessionSkips.get(a.uri) || 0) + 1));
          if (!w.cur._fam) f.adapt = Math.min(0.2, (f.adapt || 0) + 0.03);
        } else if (listened > dur * 0.7) {
          bump(0.3); w.queued.get(w.cur.uri).good = true;
          if (!w.cur._fam) f.adapt = Math.max(-0.2, (f.adapt || 0) - 0.015);
        }
        // Старые отзывы постепенно вытесняются, чтобы давние пропуски не держались вечно
        if (Object.keys(f.t).length > 800) f.t = Object.fromEntries(Object.entries(f.t).slice(-600));
        saveFb(f);
        profileAt = 0;
      }
      if (!w.queued.has(item.uri)) {
        if (player.switching) return;   // во время перестройки — это ещё старое
        // Песню добавили в очередь сами или Spotify подставил свою: волна продолжается после неё
        if (player.playsOwn()) { w.cur = null; notify(); refill(); return; }
        stop("Волна остановлена: включили другое"); return;
      }
      w.played.add(item.uri);
      markHist(item.uri);
      w.cur = w.queued.get(item.uri).t;
      w.curStart = Date.now();
      w.count++;
      notify();
      refill();
    });
    // Песня кончилась, а следующей не оказалось: Spotify встаёт на паузу в начале или в конце песни
    ctx.on(player, "playpause", async (s) => {
      if (!w.on || !s || !s.isPaused || w.busy || player.switching || !player.playsOwn()) return;
      const pos = player.position(), dur = player.duration();
      if (pos > 1500 && pos < dur - 1500) return;
      const run = w.run, queued = (await player.queueNow().catch(() => ({ queued: [0] }))).queued;
      if (!queued.length && w.on && w.run === run && player.state && player.state.isPaused) start({ keepCurrent: true });
    });
    ctx.on(player, "update", (s, prev) => {
      if (!w.on || !s || !prev || !s.item || !prev.item || s.item.uri !== prev.item.uri || !w.queued.has(s.item.uri)) return;
      const was = prev.item.metadata && prev.item.metadata["collection.in_collection"], now = s.item.metadata && s.item.metadata["collection.in_collection"];
      if (now === "true" && was !== "true") {
        const f = fb();
        (s.item.artists || []).forEach((a) => (f.a[a.uri] = Math.min(6, (f.a[a.uri] || 0) + 1.5)));
        f.t[s.item.uri] = (f.t[s.item.uri] || 0) + 2;
        saveFb(f); profileAt = 0;
      }
    });

    // ---------- Внешний вид ----------
    ctx.css(`
.raf-wv-modal { position: fixed; inset: 0; z-index: 9990; display: grid; place-items: center; background: rgba(0,0,0,.55); backdrop-filter: blur(6px); opacity: 0; transition: opacity .2s; }
.raf-wv-modal.raf-in { opacity: 1; }
.raf-wv-card { width: min(620px, 94vw); max-height: 90vh; overflow-y: auto; border-radius: 20px; background: #121019; border: 1px solid rgba(255,255,255,.08);
  box-shadow: 0 30px 80px rgba(0,0,0,.6); transform: translateY(12px) scale(.98); transition: transform .25s var(--raf-ease); }
.raf-wv-modal.raf-in .raf-wv-card { transform: none; }
.raf-wv-card::-webkit-scrollbar { width: 6px; } .raf-wv-card::-webkit-scrollbar-thumb { background: rgba(255,255,255,.15); border-radius: 6px; }
.raf-wv-hero { position: relative; height: 220px; display: grid; place-items: center; overflow: hidden; border-radius: 20px 20px 0 0;
  background: radial-gradient(120% 90% at 50% 110%, rgba(var(--raf-accent-rgb,167,139,250), .35), transparent 60%), #0e0c15; }
.raf-wv-blob { position: absolute; width: 260px; height: 260px; border-radius: 50%; filter: blur(38px); opacity: .75; mix-blend-mode: screen; animation: raf-wv-blob 14s ease-in-out infinite; animation-play-state: paused; }
.raf-wv-blob.b1 { background: var(--raf-accent, #a78bfa); left: 14%; top: 10%; }
.raf-wv-blob.b2 { background: #ff5fa2; right: 12%; top: 30%; animation-delay: -5s; width: 200px; height: 200px; }
.raf-wv-blob.b3 { background: #3fb5ff; left: 38%; bottom: -30%; animation-delay: -9s; }
.raf-wv-modal.is-on .raf-wv-blob { animation-play-state: running; }
@keyframes raf-wv-blob { 0%,100% { transform: translate(0,0) scale(1); } 33% { transform: translate(40px,-20px) scale(1.15); } 66% { transform: translate(-30px,25px) scale(.9); } }
.raf-wv-big { position: relative; z-index: 1; width: 76px; height: 76px; border-radius: 50%; border: 0; display: grid; place-items: center; cursor: pointer;
  background: #fff; color: #000; box-shadow: 0 10px 40px rgba(0,0,0,.45); transition: transform .15s; }
.raf-wv-big:hover { transform: scale(1.06); }
.raf-wv-big svg { fill: currentColor; }
.raf-wv-close { position: absolute; z-index: 2; top: 12px; right: 12px; }
.raf-wv-head { padding: 18px 26px 4px; display: grid; gap: 4px; }
.raf-wv-head h2 { margin: 0; font: 800 26px var(--raf-font); color: #fff; }
.raf-wv-now { font: 500 13px var(--raf-font); color: rgba(255,255,255,.6); }
.raf-wv-why { min-height: 40px; display: flex; align-items: center; gap: 14px; margin: 8px 0 12px; }
.raf-wv-body > .raf-setting { border: 0; padding: 0; }
.raf-wv-why > span { flex: 1; min-width: 0; font: 500 14px/1.4 var(--raf-font); color: rgba(255,255,255,.85); }
.raf-wv-why[hidden] { display: none; }
.raf-wv-body { padding: 4px 26px 24px; display: grid; gap: 16px; }
.raf-wv-lbl { font: 700 11px var(--raf-font); letter-spacing: .1em; text-transform: uppercase; color: rgba(255,255,255,.45); margin-bottom: 8px; }
.raf-wv-seg { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; padding: 4px; border-radius: 12px; background: rgba(255,255,255,.05); }
.raf-wv-seg button { border: 0; border-radius: 9px; padding: 9px 6px; background: transparent; color: rgba(255,255,255,.7); font: 600 13px var(--raf-font); cursor: pointer;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; transition: background-color .15s, color .15s; }
.raf-wv-seg button:hover { color: #fff; }
.raf-wv-seg button.is-active { background: rgba(255,255,255,.12); color: #fff; }
.raf-wv-seg button:disabled { opacity: .35; cursor: default; }
.raf-wv-seed { margin-top: 8px; font: 500 12px var(--raf-font); color: rgba(255,255,255,.55); }
.raf-wv-seed .raf-select { margin-left: 6px; max-width: 70%; }
.raf-wv-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.raf-wv-chip { border: 1px solid rgba(255,255,255,.12); border-radius: 999px; padding: 7px 14px; background: transparent; color: rgba(255,255,255,.8); font: 600 13px var(--raf-font); cursor: pointer;
  transition: background-color .15s, color .15s, border-color .15s; }
.raf-wv-chip:hover { border-color: rgba(255,255,255,.35); color: #fff; }
.raf-wv-chip.is-active { background: var(--raf-accent, #a78bfa); border-color: transparent; color: var(--raf-on-accent, #000); }
.raf-wv-mix { display: grid; grid-template-columns: auto 1fr auto; gap: 12px; align-items: center; font: 600 12px var(--raf-font); color: rgba(255,255,255,.6); }
.raf-wv-mix[hidden] { display: none; }
.raf-wv-mix .raf-slider-row { min-width: 0; }
.raf-wv-foot { font: 500 12px/1.5 var(--raf-font); color: rgba(255,255,255,.5); border-top: 1px solid rgba(255,255,255,.06); padding-top: 14px; }
.raf-wv-foot b { color: rgba(255,255,255,.8); font-weight: 600; }
`);
    const PLAY = '<svg viewBox="0 0 24 24" width="SZ" height="SZ"><path d="M8 5.5v13l11-6.5z"/></svg>';
    const PAUSE = '<svg viewBox="0 0 24 24" width="SZ" height="SZ"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/></svg>';
    const glyph = (el, size) => { el.innerHTML = (w.on ? PAUSE : PLAY).replace(/SZ/g, size); };

    // Плитка над списком плейлистов
    const tilePlay = h("button", { class: "raf-wv-play", "aria-label": "Запустить или остановить волну", onClick: (e) => { e.stopPropagation(); toggle(); } });
    const side = ui.sideTile({ order: 1, icon: "wave", name: "Моя волна", title: "Моя волна (Ctrl+Shift+W)", onOpen: () => openPanel() });
    const tile = side.el, tileSub = side.sub;
    tile.append(tilePlay);
    const paintTile = () => {
      tile.classList.toggle("is-on", w.on);
      tileSub.textContent = w.busy ? "Подбираю…" : w.on ? why() || w.label : "Музыка под ваш вкус";
      tile.title = why() || "Моя волна (Ctrl+Shift+W)";
      glyph(tilePlay, 16);
    };
    listeners.add(paintTile);
    paintTile();
    ctx.onStop(() => { stop(); side.remove(); closePanel(); });

    // Панель волны
    let modal = null;
    const closePanel = () => { if (!modal) return; const m = modal; modal = null; m.classList.remove("raf-in"); setTimeout(() => m.remove(), 200); };
    const openPanel = () => { if (modal) return; modal = h("div", { class: "raf-wv-modal", onClick: (e) => { if (e.target === modal) closePanel(); } }, panelCard(true)); document.body.append(modal); requestAnimationFrame(() => modal && modal.classList.add("raf-in")); };
    ctx.listen(window, "keydown", (e) => { if (modal && e.key === "Escape") { e.stopPropagation(); closePanel(); } }, true);

    const panelCard = (inModal) => {
      const c = cfg(), it = player.item();
      const big = h("button", { class: "raf-wv-big", "aria-label": "Запустить или остановить волну", onClick: () => toggle() });
      const now = h("div", { class: "raf-wv-now" });
      const whyText = h("span"), again = ui.button("Не то, обновить", another, { iconName: "refresh" }), whyRow = h("div", { class: "raf-wv-why" }, whyText, again);
      const card = h("div", { class: "raf-wv-card" });
      const paint = () => {
        glyph(big, 34);
        if (modal) modal.classList.toggle("is-on", w.on && !(player.state && player.state.isPaused));
        now.textContent = w.busy ? "Подбираю треки…" : w.on ? `Играет: ${w.label}. Сыграно ${w.count}.` : `Сейчас настроено: ${label()}`;
        whyRow.hidden = !w.on; again.disabled = w.busy;
        whyText.textContent = why();
      };
      listeners.add(paint);
      const mo = new MutationObserver(() => { if (!card.isConnected) { listeners.delete(paint); mo.disconnect(); } });
      setTimeout(() => mo.observe(document.body, { childList: true, subtree: true }), 0);

      // Основа
      const seed = h("div", { class: "raf-wv-seed" });
      const seg = h("div", { class: "raf-wv-seg" }, WAVE_BASES.map(([id, lbl]) => {
        const b = h("button", { class: c.base === id ? "is-active" : "", onClick: () => { ctx.set("base", id); seg.querySelectorAll("button").forEach((x) => x.classList.toggle("is-active", x === b)); paintSeed(); changed(); } }, lbl);
        if ((id === "track" || id === "artist") && !it) b.disabled = true;
        return b;
      }));
      const paintSeed = () => {
        const cc = cfg(), item = player.item();
        seed.replaceChildren();
        if (cc.base === "my") seed.textContent = "Ваши частые треки и похожее на них";
        else if (cc.base === "track") seed.textContent = item ? `От трека «${item.name}» — ${player.artists(item)}` : "Включите трек";
        else if (cc.base === "artist") seed.textContent = item ? `Исполнитель: ${(item.artists && item.artists[0] && item.artists[0].name) || ""}` : "Включите трек";
        else {
          seed.append("Плейлист:");
          const sel = h("select", { class: "raf-select" }, h("option", { value: "" }, "загружаю…"));
          seed.append(sel);
          (async () => {
            let items = [];
            try { const r = await R.svc("RootlistAPI").getContents({ flatten: true }); items = (r.items || []).filter((x) => x.type === "playlist" && x.uri); } catch (e) { warn("волна: плейлисты", e); }
            sel.replaceChildren(h("option", { value: "" }, "выберите"), ...items.map((x) => h("option", { value: x.uri }, x.name)));
            if (cc.playlist) sel.value = cc.playlist.uri;
          })();
          sel.addEventListener("change", () => { const o = sel.selectedOptions[0]; ctx.set("playlist", sel.value ? { uri: sel.value, name: o.textContent } : null); changed(); });
        }
      };
      paintSeed();

      const runRow = h("div", { class: "raf-wv-mix", style: { marginTop: "12px" }, hidden: true }, "Темп шага",
        ui.slider({ min: 140, max: 190, step: 5, value: c.steps, format: (v) => v + " в минуту", onChange: (v) => { ctx.set("steps", v); changed(); } }));
      runRow.hidden = c.vibe !== "run";
      const chipRow = (ids, key, get) => {
        const row = h("div", { class: "raf-wv-chips" });
        for (const id of ids) {
          const b = h("button", { class: "raf-wv-chip" + (cfg()[key] === id ? " is-active" : ""), onClick: () => {
            const v = cfg()[key] === id && id !== "any" ? "any" : id;
            ctx.set(key, v);
            card.querySelectorAll(`.raf-wv-chip[data-key="${key}"]`).forEach((x) => x.classList.toggle("is-active", x.dataset.id === v));
            runRow.hidden = cfg().vibe !== "run";
            changed();
          } }, get(id));
          b.dataset.key = key;
          b.dataset.id = id;
          row.append(b);
        }
        return row;
      };

      const mix = ui.slider({ min: 30, max: 90, step: 5, value: c.fam, format: (v) => v + "% знакомого", onChange: (v) => { ctx.set("fam", v); changed(); } });

      const foot = h("div", { class: "raf-wv-foot" }, "Собираю ваш профиль…");
      buildProfile().then((P) => {
        const names = (list) => list.map((a) => P.aName.get(a)).filter(Boolean).slice(0, 4).join(", ");
        const ad = Math.round((fb().adapt || 0) * 100);
        foot.replaceChildren(
          "Чаще всего слушаете: ", h("b", null, names(P.topArtists) || "пока мало данных"),
          P.rising.length ? h("span", null, ". Стали слушать чаще: ", h("b", null, names(P.rising))) : "",
          ". Волна учится на пропусках и лайках" + (ad ? `: сейчас знакомого ${ad > 0 ? "+" : ""}${ad}% к настройке` : "") + ".");
      }).catch(() => { foot.textContent = "Волна учится на пропусках и лайках."; });

      card.append(
        h("div", { class: "raf-wv-hero" }, h("div", { class: "raf-wv-blob b1" }), h("div", { class: "raf-wv-blob b2" }), h("div", { class: "raf-wv-blob b3" }), big,
          inModal ? h("button", { class: "raf-iconbtn raf-wv-close", "aria-label": "Закрыть", onClick: closePanel }, icon("close", 20)) : null),
        h("div", { class: "raf-wv-head" }, h("h2", null, "Моя волна"), now, whyRow),
        h("div", { class: "raf-wv-body" },
          h("div", null, h("div", { class: "raf-wv-lbl" }, "Основа"), seg, seed),
          h("div", null, h("div", { class: "raf-wv-lbl" }, "Настроение"), chipRow(WAVE_MOODS, "vibe", (id) => WAVE_VIBES[id].label)),
          h("div", null, h("div", { class: "raf-wv-lbl" }, "Занятие"), chipRow(WAVE_ACTS, "vibe", (id) => WAVE_VIBES[id].label), runRow),
          h("div", null, h("div", { class: "raf-wv-lbl" }, "Жанр"), chipRow(WAVE_GENRES.map((g) => g[0]), "genre", (id) => WAVE_GENRES.find((g) => g[0] === id)[1])),
          h("div", null, h("div", { class: "raf-wv-lbl" }, "Знакомое и новое"), h("div", { class: "raf-wv-mix" }, "Знакомое", mix, "Новое")),
          ui.row("Учитывать время суток", "Утром и ночью волна подбирает то, что вы обычно слушаете в эти часы", ui.toggle(c.hours, (v) => { ctx.set("hours", v); changed(); }, "Учитывать время суток")),
          foot));
      paint();
      return card;
    };
    // В маркете — кнопка, открывающая ту же панель
    this.panel = () => h("div", { class: "raf-row" }, ui.button("Открыть «Мою волну»", () => { hub.close(); openPanel(); }, { kind: "primary", iconName: "wave" }));
    ctx.on(player, "playpause", () => notify());

    ctx.hotkey("ctrl+shift+w", () => (modal ? closePanel() : openPanel()), "Моя волна");
    R.wave = { start, stop, toggle, another, open: openPanel, state: w };

    if (DEV) R.devTests.wave = async () => {
      const res = {};
      const tryIt = async (name, f) => { try { res[name] = await f(); } catch (e) { res[name] = "ERR " + (e && e.message); } };
      await tryIt("profile", async () => { profileAt = 0; const P = await buildProfile(); return { top: P.topTracks.length, artists: P.topArtists.slice(0, 5).map((a) => P.aName.get(a)), rising: P.rising.map((a) => P.aName.get(a)), taste: P.taste && P.taste.map((x) => x.toFixed(2)).join(","), ru: P.ru }; });
      const saved = { base: ctx.get("base"), vibe: ctx.get("vibe"), genre: ctx.get("genre") };
      const show = (b) => b.map((t) => `${t._fam ? "★" : "+"} ${t.artists.map((a) => a.name).join(", ")} — ${t.name} (${t._why})`);
      await tryIt("my", async () => { ctx.set("base", "my"); ctx.set("vibe", "any"); ctx.set("genre", "any"); return show(await nextBatch(10)); });
      await tryIt("sad", async () => { ctx.set("vibe", "sad"); return show(await nextBatch(10)); });
      await tryIt("workoutRap", async () => { ctx.set("vibe", "workout"); ctx.set("genre", "rap"); return show(await nextBatch(10)); });
      await tryIt("run", async () => { ctx.set("vibe", "run"); ctx.set("genre", "any"); return (await nextBatch(10)).map((t) => [t.name, (featOf(t.uri) || {}).tempo]); });
      await tryIt("hours", async () => { const P = await buildProfile(); return { songs: P.nowUris.size, taste: P.hourTaste && P.hourTaste.map((x) => +x.toFixed(2)) }; });
      await tryIt("artist", async () => { ctx.set("base", "artist"); ctx.set("vibe", "any"); ctx.set("genre", "any"); return show(await nextBatch(8)); });
      await tryIt("related", async () => { const P = await buildProfile(); const rel = await related(P.topArtists[0]); return rel.length; });
      await tryIt("repeatFirst", async () => { ctx.set("base", "my"); ctx.set("vibe", "any"); ctx.set("genre", "any"); const firsts = []; for (let k = 0; k < 4; k++) firsts.push((await nextBatch(10))[0].name); return firsts; });
      await tryIt("playlists", async () => { const r = await R.svc("RootlistAPI").getContents({ flatten: true }); return (r.items || []).filter((x) => x.type === "playlist").length; });
      for (const k in saved) ctx.set(k, saved[k]);
      await sleep(300);
      const r = tile.getBoundingClientRect();
      res.tile = { mounted: tile.isConnected, x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), narrow: tile.parentElement.classList.contains("is-narrow") };
      openPanel(); await sleep(400);
      const cr = modal && modal.querySelector(".raf-wv-card").getBoundingClientRect();
      res.panel = cr ? { w: Math.round(cr.width), h: Math.round(cr.height), chips: modal.querySelectorAll(".raf-wv-chip").length } : null;
      closePanel();
      return res;
    };
  },
});
