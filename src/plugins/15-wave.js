// «Моя волна»: бесконечный поток под ваш вкус, как DJ в Spotify или «Моя волна» в Яндексе.
// Затравка — ваши любимые и недавние треки, из них Spotify строит радио, волна смешивает
// несколько радио, убирает уже слышанное и корзину и подкладывает в очередь по 10 треков.
// Волна учится на ходу: пропущенное в первые секунды — меньше такого, дослушанное и лайкнутое — больше.
// Голос диджея (по желанию) — синтез речи Windows, звучит поверх приглушённой музыки.

const WAVE_MODES = [
  ["mix", "Микс"],
  ["fav", "Любимое"],
  ["new", "Незнакомое"],
  ["fresh", "Свежее"],
];
const WAVE_MOODS = [
  ["any", "Любое"],
  ["energy", "Бодрое"],
  ["calm", "Спокойное"],
  ["happy", "Весёлое"],
  ["sad", "Грустное"],
];

plugins.define({
  id: "wave",
  name: "Моя волна",
  category: "sound",
  icon: "wave",
  tags: ["dj", "радио", "рекомендации", "волна"],
  description: "Бесконечный поток музыки под ваш вкус, как DJ в Spotify. Учится на ходу: пропуски и лайки меняют, что играет дальше. Характер (любимое, незнакомое, свежее), настроение и голос диджея между треками. Кнопка с волной сверху, Ctrl+Shift+W.",
  settings: [
    { key: "mode", type: "select", label: "Характер", default: "mix", options: WAVE_MODES.map(([value, label]) => ({ value, label })) },
    { key: "mood", type: "select", label: "Настроение", default: "any", options: WAVE_MOODS.map(([value, label]) => ({ value, label })) },
    { key: "voice", type: "toggle", label: "Голос диджея", default: true, hint: "Объявляет треки между песнями, музыка в это время тише" },
    { key: "voiceEvery", type: "slider", label: "Диджей говорит", min: 1, max: 8, step: 1, default: 3, format: (v) => (v === 1 ? "перед каждым треком" : `раз в ${v} трека`) },
    { key: "button", type: "toggle", label: "Кнопка в верхней панели", default: true },
  ],

  start(ctx) {
    const SP = "https://spclient.wg.spotify.com";
    const API = "https://api.spotify.com/v1";
    const idOf = (uri) => String(uri || "").split(":").pop();
    const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
    const getJson = async (url) => { const r = await R.spotifyFetch(url); if (!r.ok) throw new Error(`${r.status} ${url.split("?")[0].slice(-60)}`); return r.json(); };

    // ---------- Состояние волны ----------
    const w = {
      on: false,
      busy: false,
      queued: new Map(),     // uri → трек, который мы положили в очередь
      played: new Set(),     // что уже звучало в этой волне
      seeds: [],             // затравка: uri треков
      likedArtists: new Map(), // uri → вес (дослушанные, лайкнутые)
      lessArtists: new Map(),  // uri → вес (пропущенные)
      cur: null, curStart: 0,
      count: 0,
      source: "",
    };
    const listeners = new Set();
    const notify = () => listeners.forEach((f) => { try { f(); } catch {} });

    // ---------- Источники ----------
    // Публичный веб-API Spotify для этого клиента ограничен (429), поэтому только внутренние
    // сервисы клиента: библиотека, плейлисты, радио «по мотивам» через spclient.
    const normTrack = (t) => t && t.uri && String(t.uri).startsWith("spotify:track:") ? {
      uri: t.uri,
      name: t.name,
      duration_ms: (t.duration && t.duration.milliseconds) || t.duration_ms || 0,
      artists: (t.artists && t.artists.length ? t.artists : t.album && t.album.artist ? [t.album.artist] : []).map((a) => ({ uri: a.uri, name: a.name })),
      year: parseInt(String((t.album && (t.album.releaseDate || t.album.release_date || (t.album.date && t.album.date.year))) || "").slice(0, 4), 10) || 0,
    } : null;

    let likedCache = null;
    const liked = async () => {
      if (likedCache) return likedCache;
      const out = [];
      try {
        const lib = R.svc("LibraryAPI");
        const first = await lib.getTracks({ limit: 50, offset: 0 });
        out.push(...(first.items || []));
        // Ещё две случайные страницы, чтобы волна не крутилась вокруг последних лайков
        const total = first.totalLength || first.total || 0;
        for (let k = 0; k < 2 && total > 100; k++) {
          const off = 50 + Math.floor(Math.random() * (total - 100));
          out.push(...((await lib.getTracks({ limit: 50, offset: off })).items || []));
        }
      } catch (e) { warn("волна: лайки", e); }
      likedCache = out.map(normTrack).filter(Boolean);
      setTimeout(() => { likedCache = null; }, 10 * 60000);
      return likedCache;
    };
    const likedSet = async () => new Set((await liked()).map((t) => t.uri));

    // Частое за последние 2 недели по локальной статистике
    const top = async () => {
      const plays = settings.get("p:stats:plays", []) || [], meta = settings.get("p:stats:meta", {}) || {};
      const cut = Date.now() - 14 * 864e5, cnt = new Map();
      for (const p of plays) if (p.t > cut) cnt.set(p.u, (cnt.get(p.u) || 0) + 1);
      return [...cnt].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([u]) => ({ uri: u, name: (meta[u] || {}).n || "", artists: (meta[u] || {}).au ? [{ uri: meta[u].au, name: meta[u].an }] : [] }));
    };

    // Радио Spotify по треку: плейлист «по мотивам», ~50 треков
    const radio = async (uri) => {
      const r = await R.spotifyFetch(`${SP}/inspiredby-mix/v2/seed_to_playlist/${uri}?response-format=json`);
      if (!r.ok) throw new Error("радио: " + r.status);
      const j = await r.json();
      const pl = j && j.mediaItems && j.mediaItems[0] && j.mediaItems[0].uri;
      if (!pl) throw new Error("нет радио");
      const c = await R.svc("PlaylistAPI").getContents(pl, { limit: 100, offset: 0 });
      return (c.items || []).map(normTrack).filter(Boolean);
    };

    // Настроение: аудиопризнаки из spclient (по треку, с кэшем); если недоступны — не фильтруем
    let featuresOk = true;
    const featCache = new Map();
    const features = async (tracks) => {
      if (!featuresOk || !tracks.length) return null;
      const map = new Map();
      const need = tracks.filter((t) => !featCache.has(t.uri)).slice(0, 40);
      let fails = 0;
      await Promise.all(need.map(async (t) => {
        try {
          const r = await R.spotifyFetch(`${SP}/audio-attributes/v1/audio-features/${idOf(t.uri)}?format=json`);
          if (!r.ok) throw new Error(r.status);
          featCache.set(t.uri, await r.json());
        } catch { fails++; }
      }));
      if (need.length && fails === need.length) { featuresOk = false; warn("волна: аудиопризнаки недоступны"); return null; }
      for (const t of tracks) if (featCache.has(t.uri)) map.set(t.uri, featCache.get(t.uri));
      return map;
    };
    const banned = (t) => {
      const tr = settings.get("p:trash:tracks", []) || [], ar = settings.get("p:trash:artists", []) || [];
      return tr.some((x) => x.uri === t.uri) || (t.artists || []).some((a) => ar.some((b) => b.uri === a.uri));
    };
    const recent = () => {
      // Слышанное за последние 2 дня (по статистике) волна не повторяет
      const plays = settings.get("p:stats:plays", []) || [];
      const cut = Date.now() - 2 * 864e5;
      const s = new Set();
      for (let i = plays.length - 1; i >= 0 && plays[i].t > cut; i--) s.add(plays[i].u);
      return s;
    };

    // ---------- Сборка следующей порции ----------
    const pickSeeds = async () => {
      const mode = ctx.get("mode");
      const pool = [];
      // Сначала то, что волна узнала в этой сессии: дослушанное и лайкнутое
      const learned = [...w.played].filter((u) => w.queued.get(u) && w.queued.get(u).good).slice(-6);
      pool.push(...learned);
      const lk = await liked();
      const tp = mode === "fav" || mode === "mix" ? await top() : [];
      pool.push(...shuffle([...lk, ...tp].map((t) => t.uri)).slice(0, 8));
      if (player.item() && player.item().uri && !w.on) pool.unshift(player.item().uri);
      return shuffle([...new Set(pool)]).slice(0, 3);
    };

    const nextBatch = async (n = 10) => {
      const mode = ctx.get("mode"), mood = ctx.get("mood");
      const seeds = await pickSeeds();
      w.seeds = seeds;
      let cand = [];
      for (const s of seeds) { try { cand.push(...(await radio(s))); } catch (e) { warn("волна: радио", e.message); } }
      const lk = await likedSet();
      if (mode === "fav") cand.push(...shuffle((await liked()).slice()).slice(0, 25));
      if (!cand.length) cand = shuffle((await liked()).slice());
      const heard = recent();
      const seen = new Set();
      cand = cand.filter((t) => {
        if (seen.has(t.uri) || w.played.has(t.uri) || w.queued.has(t.uri) || banned(t)) return false;
        seen.add(t.uri);
        if (heard.has(t.uri) && mode !== "fav") return false;
        if (mode === "new" && lk.has(t.uri)) return false;
        if (mode === "fresh" && t.year && t.year < new Date().getFullYear() - 1) return false;
        return true;
      });
      // Вес: исполнители, которых вы дослушивали, выше; которых пропускали — ниже
      const score = (t) => {
        let s = Math.random();
        for (const a of t.artists || []) { s += (w.likedArtists.get(a.uri) || 0) * 0.6; s -= (w.lessArtists.get(a.uri) || 0) * 0.9; }
        if (mode === "fav" && lk.has(t.uri)) s += 0.8;
        return s;
      };
      if (mood !== "any") {
        const f = await features(cand);
        // Трек без признаков не выкидываем: лучше лишний трек, чем пустая волна
        if (f) { const m = cand.filter((t) => !f.has(t.uri) || moodOk(f.get(t.uri), mood)); if (m.length >= 5) cand = m; }
      }
      cand.sort((a, b) => score(b) - score(a));
      // Не больше двух треков одного исполнителя в порции
      const per = new Map(), out = [];
      for (const t of cand) {
        const a = (t.artists && t.artists[0] && t.artists[0].uri) || t.uri;
        if ((per.get(a) || 0) >= 2) continue;
        per.set(a, (per.get(a) || 0) + 1);
        out.push(t);
        if (out.length >= n) break;
      }
      return out;
    };

    const enqueue = async (tracks) => {
      for (const t of tracks) w.queued.set(t.uri, { t, good: false });
      await player.api.addToQueue(tracks.map((t) => ({ uri: t.uri })));
    };

    // ---------- Запуск и остановка ----------
    const start = async () => {
      if (w.busy) return;
      w.busy = true; notify();
      try {
        const batch = await nextBatch(12);
        if (!batch.length) throw new Error("не нашлось треков: Spotify не отдал радио");
        w.on = true; w.played.clear(); w.queued.clear(); w.count = 0;
        try { if (player.api.clearQueue) await player.api.clearQueue(); } catch {}
        const [first, ...rest] = batch;
        w.queued.set(first.uri, { t: first, good: false });
        await player.api.play({ uri: first.uri }, {}, {});
        speakIntro(first, true);
        await enqueue(rest);
        R.toast("Моя волна запущена");
      } catch (e) {
        w.on = false;
        R.toast("Волна не запустилась: " + e.message, { ms: 4000 });
        warn("волна", e);
      } finally { w.busy = false; notify(); }
    };
    const stop = (why) => {
      if (!w.on) return;
      w.on = false;
      try { speechSynthesis.cancel(); } catch {}
      notify();
      if (why) R.toast(why, { ms: 1800 });
    };
    const toggle = () => (w.on ? stop("Волна остановлена") : start());

    // ---------- Обучение и подкачка ----------
    ctx.on(player, "songchange", async (s, prev) => {
      const item = player.item();
      if (!w.on || !item || player.isAd({ item })) return;
      // Оценка предыдущего трека волны
      if (w.cur && w.queued.has(w.cur.uri)) {
        const listened = Date.now() - w.curStart;
        const dur = w.cur.duration_ms || 180000;
        const bump = (map, t, k) => (t.artists || []).forEach((a) => map.set(a.uri, (map.get(a.uri) || 0) + k));
        if (listened < Math.min(30000, dur * 0.25)) bump(w.lessArtists, w.cur, 1);
        else if (listened > dur * 0.7) { bump(w.likedArtists, w.cur, 1); w.queued.get(w.cur.uri).good = true; }
      }
      if (!w.queued.has(item.uri)) {
        // Вы включили что-то своё — волна уступает
        stop("Волна остановлена: играет другое");
        return;
      }
      w.played.add(item.uri);
      w.cur = w.queued.get(item.uri).t;
      w.curStart = Date.now();
      w.count++;
      notify();
      const every = ctx.get("voiceEvery");
      if (w.count > 1 && w.count % every === 0) speakIntro(w.cur, false);
      const left = [...w.queued.keys()].filter((u) => !w.played.has(u)).length;
      if (left < 4 && !w.busy) {
        w.busy = true;
        try { await enqueue(await nextBatch(10)); } catch (e) { warn("волна: подкачка", e); }
        finally { w.busy = false; }
      }
    });
    // Лайк текущего трека — сильный сигнал «ещё такого»
    ctx.on(player, "update", (s, prev) => {
      if (!w.on || !w.cur || !s || !prev || !s.item || !prev.item || s.item.uri !== prev.item.uri) return;
      const was = prev.item.metadata && prev.item.metadata["collection.in_collection"];
      const now = s.item.metadata && s.item.metadata["collection.in_collection"];
      if (now === "true" && was !== "true" && w.queued.has(s.item.uri)) {
        w.queued.get(s.item.uri).good = true;
        (w.cur.artists || []).forEach((a) => w.likedArtists.set(a.uri, (w.likedArtists.get(a.uri) || 0) + 2));
      }
    });

    // ---------- Голос диджея ----------
    const pb = R.svc("PlaybackAPI");
    const ruVoice = () => {
      const v = speechSynthesis.getVoices();
      return v.find((x) => /^ru/i.test(x.lang) && /natural|online/i.test(x.name)) || v.find((x) => /^ru/i.test(x.lang)) || null;
    };
    const PHRASES = [
      (t, a) => `Дальше — ${a}, «${t}».`,
      (t, a) => `А теперь ${a}. Трек «${t}».`,
      (t, a) => `Это ${a}, «${t}». Погнали.`,
      (t, a) => `Продолжаем волну. ${a} — «${t}».`,
      (t, a) => `Специально для вас: ${a}, «${t}».`,
    ];
    let speaking = false;
    const speakIntro = async (t, first) => {
      if (!ctx.get("voice") || speaking || typeof speechSynthesis === "undefined") return;
      const voice = ruVoice();
      if (!voice) return;
      const a = (t.artists || []).map((x) => x.name).slice(0, 2).join(" и ");
      const text = first ? `Привет! Это ваша волна. Начинаем: ${a}, «${t.name}».` : PHRASES[(Math.random() * PHRASES.length) | 0](t.name, a);
      const u = new SpeechSynthesisUtterance(text);
      u.voice = voice; u.lang = voice.lang; u.rate = 1.05;
      let vol = null;
      try { const v = Number(await pb.getVolume()); if (Number.isFinite(v) && v > 0) vol = v; } catch {}
      speaking = true;
      const restore = () => { speaking = false; if (vol !== null) pb.setVolume(vol); };
      u.onend = restore; u.onerror = restore;
      if (vol !== null) pb.setVolume(vol * 0.3);
      speechSynthesis.speak(u);
      setTimeout(() => { if (speaking) { speechSynthesis.cancel(); restore(); } }, 12000);
    };
    // Голоса Windows подгружаются не сразу
    try { speechSynthesis.getVoices(); } catch {}

    // ---------- Кнопка в верхней панели ----------
    ctx.css(`
.raf-wave-topbtn { flex: 0 0 auto; display: inline-flex; align-items: center; gap: 8px; height: 40px; padding: 0 16px 0 12px; margin: 0 4px 0 4px; border: 0; border-radius: 999px;
  background: rgba(255,255,255,.07); color: #fff; font: 700 14px var(--raf-font); cursor: pointer; -webkit-app-region: no-drag; transition: transform .15s, background-color .15s, box-shadow .2s; white-space: nowrap; }
.raf-wave-topbtn:hover { background: rgba(255,255,255,.12); transform: scale(1.03); }
.raf-wave-topbtn .raf-icon { color: var(--raf-accent, #a78bfa); }
.raf-wave-topbtn.is-on { background: linear-gradient(120deg, var(--raf-accent, #a78bfa), rgba(var(--raf-accent-rgb,167,139,250), .55)); color: var(--raf-on-accent, #000);
  box-shadow: 0 0 18px rgba(var(--raf-accent-rgb,167,139,250), .45); }
.raf-wave-topbtn.is-on .raf-icon { color: inherit; animation: raf-wave-float 2.4s ease-in-out infinite; }
.raf-wave-topbtn.is-busy { opacity: .7; }
@keyframes raf-wave-float { 50% { transform: translateY(-2px); } }
@media (max-width: 1050px) { .raf-wave-topbtn span { display: none; } .raf-wave-topbtn { padding: 0; width: 40px; justify-content: center; } }
.raf-wave-pop { width: 300px; display: grid; gap: 12px; }
.raf-wave-pop h4 { margin: 0; font: 800 18px var(--raf-font); }
.raf-wave-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.raf-wave-chips .raf-btn { padding: 5px 11px; font-size: 12px; }
.raf-wave-chips .raf-btn.is-active { background: var(--raf-accent, #a78bfa); color: var(--raf-on-accent, #000); }
.raf-wave-lbl { font: 700 11px var(--raf-font); letter-spacing: .08em; text-transform: uppercase; color: rgba(255,255,255,.5); }
.raf-wave-now { font: 500 12px/1.4 var(--raf-font); color: rgba(255,255,255,.65); }
`);
    const btnLabel = h("span", null, "Моя волна");
    const btn = h("button", { class: "raf-wave-topbtn", "aria-label": "Моя волна", title: "Моя волна (Ctrl+Shift+W). Правый клик — настройки" }, icon("wave", 20), btnLabel);
    btn.addEventListener("click", () => toggle());
    btn.addEventListener("contextmenu", (e) => { e.preventDefault(); openPop(); });
    const paintBtn = () => {
      btn.classList.toggle("is-on", w.on);
      btn.classList.toggle("is-busy", w.busy);
      btnLabel.textContent = w.busy ? "Подбираю…" : "Моя волна";
    };
    listeners.add(paintBtn);
    paintBtn();
    const mount = () => {
      if (!ctx.get("button")) return btn.remove();
      const avatar = document.querySelector('[data-testid="user-widget-link"]');
      if (!avatar) return;
      let item = avatar;
      while (item.parentElement && item.parentElement.children.length < 2 && item.parentElement !== document.body) item = item.parentElement;
      const anchor = item.parentElement && item.parentElement.querySelector(":scope > .raf-cm-topbtn") || item;
      if (anchor.previousElementSibling !== btn) anchor.before(btn);
    };
    ctx.watch('[data-testid="user-widget-link"]', mount);
    ctx.onSetting("button", mount);
    ctx.onStop(() => { stop(); btn.remove(); });

    // Настройки волны: поповер у кнопки и панель в маркете
    const chips = (key, list, after) => h("div", { class: "raf-wave-chips" }, list.map(([v, label]) => {
      const b = ui.button(label, () => { ctx.set(key, v); b.parentElement.querySelectorAll(".raf-btn").forEach((x) => x.classList.toggle("is-active", x === b)); after && after(); });
      if (ctx.get(key) === v) b.classList.add("is-active");
      return b;
    }));
    const refresh = () => {
      // Новый характер или настроение — следующая порция уже по-новому; очередь не трогаем
      if (w.on) R.toast("Волна подстроится со следующих треков", { ms: 1600 });
    };
    const settingsView = () => {
      const now = h("div", { class: "raf-wave-now" });
      const playLbl = h("span");
      const playBtn = ui.button(playLbl, () => toggle(), { kind: "primary", iconName: "wave" });
      const paint = () => {
        playLbl.textContent = w.busy ? "Подбираю…" : w.on ? "Остановить волну" : "Запустить волну";
        now.textContent = w.on ? `Сыграно в волне: ${w.count}. ${w.likedArtists.size ? "Учитываю, что вы дослушиваете." : "Пропускайте лишнее — волна поймёт."}` : "Подберёт музыку по вашим лайкам и истории.";
      };
      listeners.add(paint);
      paint();
      const mo = new MutationObserver(() => { if (!root.isConnected) { listeners.delete(paint); mo.disconnect(); } });
      const root = h("div", { class: "raf-wave-pop" },
        h("h4", null, "Моя волна"), now, playBtn,
        h("div", { class: "raf-wave-lbl" }, "Характер"), chips("mode", WAVE_MODES, refresh),
        h("div", { class: "raf-wave-lbl" }, "Настроение"), chips("mood", WAVE_MOODS, refresh),
        ui.settingRow(ctx, this.settings.find((s) => s.key === "voice")));
      setTimeout(() => mo.observe(document.body, { childList: true, subtree: true }), 0);
      return root;
    };
    const openPop = () => { const p = ui.popover(btn, settingsView(), { placement: "bottom" }); p.classList.add("raf-wave-wrap"); };
    this.panel = () => settingsView();

    ctx.hotkey("ctrl+shift+w", () => toggle(), "Моя волна");
    R.wave = { start, stop, toggle, state: w };

    if (DEV) R.devTests.wave = async () => {
      const res = {};
      const tryIt = async (name, f) => { try { res[name] = await f(); } catch (e) { res[name] = "ERR " + e.message; } };
      await tryIt("liked", async () => (await liked()).length);
      await tryIt("top", async () => (await top()).length);
      const seed = (await liked())[0];
      await tryIt("radio", async () => seed ? (await radio(seed.uri)).length : "нет затравки");
      await tryIt("features", async () => { const f = await features((await liked()).slice(0, 5)); return f ? [f.size, JSON.stringify([...f.values()][0] || null).slice(0, 160)] : "нет"; });
      await tryIt("likedSample", async () => JSON.stringify((await liked())[0]).slice(0, 200));
      await tryIt("batch", async () => (await nextBatch(10)).map((t) => t.name).slice(0, 4));
      await tryIt("voices", async () => { const v = speechSynthesis.getVoices(); return { all: v.length, ru: v.filter((x) => /^ru/i.test(x.lang)).map((x) => x.name) }; });
      res.clearQueue = typeof player.api.clearQueue;
      res.addToQueue = typeof player.api.addToQueue;
      res.button = !!btn.isConnected;
      return res;
    };
  },
});
