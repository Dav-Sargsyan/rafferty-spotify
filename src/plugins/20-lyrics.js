// Тексты на весь экран.
// Производительность: никакого requestAnimationFrame-цикла. Следующая строка включается
// одним setTimeout, рассчитанным по позиции трека. Заливка строки и прогресс-бар — CSS-анимации
// с вычисленной длительностью, поэтому браузер рисует их сам, без JS на каждый кадр.

const lyrics = (R.lyrics = { open: () => {}, close: () => {}, toggle: () => {}, edit: () => {}, events: new Emitter(), extra: null });

// ---------- Источники ----------
function parseLrc(text) {
  const out = [];
  for (const raw of text.split(/\r?\n/)) {
    const tags = [...raw.matchAll(/\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g)];
    if (!tags.length) continue;
    const words = raw.replace(/\[[^\]]*\]/g, "").trim();
    for (const m of tags) {
      const frac = m[3] ? Number(m[3].padEnd(3, "0")) : 0;
      out.push({ t: Number(m[1]) * 60000 + Number(m[2]) * 1000 + frac, text: words });
    }
  }
  out.sort((a, b) => a.t - b.t);
  return out.length ? out : null;
}

async function fromLrclib(item, durationMs) {
  const artist = (item.artists && item.artists[0] && item.artists[0].name) || "";
  const pick = (j) => {
    if (!j) return null;
    if (j.instrumental) return { instrumental: true, source: "LRCLIB" };
    const synced = j.syncedLyrics ? parseLrc(j.syncedLyrics) : null;
    const plain = j.plainLyrics ? j.plainLyrics.split(/\r?\n/) : null;
    return synced || plain ? { synced, plain, source: "LRCLIB" } : null;
  };
  if (durationMs) {
    const q = new URLSearchParams({ track_name: item.name, artist_name: artist, album_name: (item.album && item.album.name) || "", duration: Math.round(durationMs / 1000) });
    const r = await fetch("https://lrclib.net/api/get?" + q);
    if (r.ok) { const res = pick(await r.json()); if (res) return res; }
  }
  const r = await fetch("https://lrclib.net/api/search?" + new URLSearchParams({ track_name: item.name, artist_name: artist }));
  if (!r.ok) return null;
  const list = (await r.json()).filter((x) => x.syncedLyrics || x.plainLyrics || x.instrumental);
  const dur = durationMs / 1000;
  list.sort((a, b) => {
    const sa = (a.syncedLyrics ? 0 : 30) + (dur ? Math.abs(a.duration - dur) : 0);
    const sb = (b.syncedLyrics ? 0 : 30) + (dur ? Math.abs(b.duration - dur) : 0);
    return sa - sb;
  });
  const best = list[0];
  if (!best || (dur && Math.abs(best.duration - dur) > 15)) return null;
  return pick(best);
}

let spotifyLyricsBlocked = false;
async function fromSpotify(item) {
  if (spotifyLyricsBlocked) return null;
  const id = /^spotify:track:(\w+)$/.exec(item.uri);
  if (!id) return null;
  const r = await R.spotifyFetch(`https://spclient.wg.spotify.com/color-lyrics/v2/track/${id[1]}?format=json&vocalRemoval=false&market=from_token`);
  if (r.status === 401 || r.status === 403) { spotifyLyricsBlocked = true; return null; }
  if (!r.ok) return null;
  const j = await r.json();
  const l = j && j.lyrics;
  if (!l || !l.lines || !l.lines.length) return null;
  if (l.syncType === "LINE_SYNCED") return { synced: l.lines.map((x) => ({ t: Number(x.startTimeMs), text: x.words === "♪" ? "" : x.words })), source: "Spotify" };
  return { plain: l.lines.map((x) => x.words), source: "Spotify" };
}

const lyricsCache = new Map();
const lyricsErrors = [];
const withRetry = async (fn) => {
  try { return await fn(); }
  catch (e) {
    lyricsErrors.push(String(e && e.message || e).slice(0, 120));
    await sleep(700);
    return fn();
  }
};
// Синхронизированный текст важнее: если первый источник дал только простой текст,
// спрашиваем второй и берём синхронизированный, если он есть.
function getLyrics(item, durationMs) {
  if (!item || !item.uri || !/^spotify:(track|local):/.test(item.uri)) return Promise.resolve(null);   // реклама и подкасты
  if (lyricsCache.has(item.uri)) return lyricsCache.get(item.uri);
  const p = (async () => {
    let fallback = null;
    try {
      const a = await withRetry(() => fromLrclib(item, durationMs));
      if (a && (a.synced || a.instrumental)) return a;
      fallback = a;
    } catch (e) { lyricsErrors.push("lrclib: " + String(e && e.message || e).slice(0, 120)); }
    try {
      const b = await fromSpotify(item);
      if (b && b.synced) return b;
      fallback = fallback || b;
    } catch (e) { lyricsErrors.push("spotify: " + String(e && e.message || e).slice(0, 120)); }
    return fallback;
  })();
  lyricsCache.set(item.uri, p);
  p.then((v) => { if (!v) setTimeout(() => lyricsCache.delete(item.uri), 60000); });
  if (lyricsCache.size > 40) lyricsCache.delete(lyricsCache.keys().next().value);
  return p;
}

// Волна громкости из анализа трека Spotify
const waveCache = new Map();
function getWave(item, n = 110) {
  const id = item && item.uri && item.uri.split(":")[2];
  if (!id || !item.uri.startsWith("spotify:track:")) return Promise.reject(new Error("не трек"));
  if (waveCache.has(id)) return waveCache.get(id);
  const p = (async () => {
    const r = await R.spotifyFetch(`https://spclient.wg.spotify.com/audio-attributes/v1/audio-analysis/${id}?format=json`);
    if (!r.ok) throw new Error("audio-analysis HTTP " + r.status);
    const j = await r.json();
    const segs = j.segments || [];
    const dur = (j.track && j.track.duration) || (segs.length && segs[segs.length - 1].start + segs[segs.length - 1].duration);
    if (!segs.length || !dur) throw new Error("пустой анализ");
    const db = new Array(n).fill(-60);
    for (const s of segs) {
      const a = Math.min(n - 1, Math.floor((s.start / dur) * n));
      const b = Math.min(n - 1, Math.floor(((s.start + s.duration) / dur) * n));
      for (let i = a; i <= b; i++) db[i] = Math.max(db[i], s.loudness_max);
    }
    const amp = db.map((d) => Math.pow(10, d / 20));
    const max = Math.max(...amp) || 1;
    return amp.map((v) => Math.max(0.06, Math.pow(v / max, 1.6)));
  })();
  waveCache.set(id, p);
  p.catch(() => setTimeout(() => waveCache.delete(id), 60000));
  if (waveCache.size > 40) waveCache.delete(waveCache.keys().next().value);
  return p;
}

const fmtTime = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
};

plugins.define({
  id: "lyrics",
  name: "Тексты на весь экран",
  category: "look",
  icon: "mic",
  tags: ["тексты", "синхронизация", "LRCLIB"],
  description: "Текст песни на весь экран. Строки подсвечиваются вместе с голосом, клик по строке перематывает к ней. Шрифт, фон и расположение настраиваются прямо в окне текста.",
  settings: [
    { key: "fontSize", type: "slider", label: "Размер текста", min: 24, max: 72, step: 2, default: 42, format: (v) => v + " px", hidden: true },
    { key: "align", type: "select", label: "Выравнивание", default: "left", options: [{ value: "left", label: "По левому краю" }, { value: "center", label: "По центру" }], hidden: true },
    { key: "background", type: "select", label: "Фон", default: "cover", options: [{ value: "cover", label: "Размытая обложка" }, { value: "gradient", label: "Живой градиент" }, { value: "solid", label: "Однотонный" }], hidden: true },
    { key: "showInfo", type: "toggle", label: "Обложка и управление слева", default: true, hidden: true },
    { key: "blurFar", type: "toggle", label: "Размывать дальние строки", default: true, hint: "Красивее, но немного больше нагрузка на видеокарту", hidden: true },
    { key: "offset", type: "slider", label: "Сдвиг синхронизации", min: -2000, max: 2000, step: 50, default: 0, format: (v) => (v > 0 ? "+" : "") + v + " мс", hint: "Если текст спешит или отстаёт от голоса" },
    { key: "replaceNative", type: "toggle", label: "Открывать вместо текста Spotify", default: false, hint: "Кнопка «Текст» Spotify будет открывать Rafferty" },
    { key: "trans", type: "toggle", label: "Перевод под строкой", default: false, hint: "На русский. Берётся у Spotify, если он есть для песни" },
    { key: "transWeb", type: "toggle", label: "Переводить через MyMemory", default: false, hint: "Когда у Spotify перевода нет. Текст песни отправляется на сервер MyMemory, бесплатно примерно две-три песни в день. Готовые переводы хранятся на компьютере" },
    { key: "say", type: "toggle", label: "Произношение латиницей", default: false, hint: "Для корейских, японских и других песен не на латинице и кириллице" },
    // ----- Оформление -----
    { key: "font", type: "select", label: "Шрифт текста", default: "", options: [{ value: "", label: "Как в Spotify" }, { value: "Segoe UI Variable Display", label: "Segoe UI" }, { value: "Bahnschrift", label: "Bahnschrift" }, { value: "Trebuchet MS", label: "Trebuchet" }, { value: "Georgia", label: "Georgia (с засечками)" }, { value: "Gabriola", label: "Gabriola (рукописный)" }, { value: "Consolas", label: "Consolas (моноширинный)" }], hidden: true },
    { key: "weight", type: "select", label: "Жирность", default: "700", options: [{ value: "400", label: "Обычный" }, { value: "600", label: "Полужирный" }, { value: "700", label: "Жирный" }, { value: "800", label: "Очень жирный" }], hidden: true },
    { key: "upper", type: "toggle", label: "ЗАГЛАВНЫМИ БУКВАМИ", default: false, hidden: true },
    { key: "lineHeight", type: "slider", label: "Межстрочный интервал", min: 100, max: 180, step: 5, default: 125, format: (v) => (v / 100).toFixed(2), hidden: true },
    { key: "gap", type: "slider", label: "Расстояние между строками", min: 0, max: 80, step: 2, default: 26, format: (v) => v + "%", hidden: true },
    { key: "activeColor", type: "select", label: "Цвет текущей строки", default: "white", options: [{ value: "white", label: "Белый" }, { value: "cover", label: "Цвет обложки" }, { value: "accent", label: "Акцент темы" }], hidden: true },
    { key: "dim", type: "slider", label: "Яркость остальных строк", min: 10, max: 80, step: 2, default: 34, format: (v) => v + "%", hidden: true },
    { key: "glow", type: "toggle", label: "Свечение текущей строки", default: true, hidden: true },
    { key: "fill", type: "toggle", label: "Заливка строки по ходу пения", default: true, hidden: true },
    { key: "side", type: "select", label: "Обложка и управление", default: "left", options: [{ value: "left", label: "Слева" }, { value: "right", label: "Справа" }], hidden: true },
    { key: "coverSize", type: "slider", label: "Размер обложки", min: 40, max: 100, step: 5, default: 100, format: (v) => v + "%", hidden: true },
    { key: "progress", type: "select", label: "Полоса прогресса", default: "bar", options: [{ value: "bar", label: "Обычная полоса" }, { value: "wave", label: "Волна громкости (как в SoundCloud)" }, { value: "none", label: "Скрыть" }], hidden: true },
    { key: "volume", type: "toggle", label: "Ползунок громкости", default: true, hidden: true },
    { key: "bgBlur", type: "slider", label: "Размытие фона-обложки", min: 0, max: 160, step: 10, default: 90, format: (v) => v + " px", hidden: true },
    { key: "shade", type: "slider", label: "Затемнение фона", min: 0, max: 100, step: 5, default: 100, format: (v) => v + "%", hidden: true },
  ],
  panel() {
    return h("div", { class: "raf-row" },
      ui.button("Настроить вид текстов", () => { hub.close(); lyrics.edit(); }, { iconName: "brush", kind: "primary" }));
  },

  start(ctx) {
    let root = null;
    let data = null;        // текущие тексты
    let lines = [];         // DOM-строки
    let active = -1;
    let timer = 0;
    let clockTimer = 0;
    let manualUntil = 0;
    let manualOffset = 0;
    let loadingUri = null;
    let els = {};

    const offset = () => ctx.get("offset");
    const pos = () => player.position() + offset();

    // ---------- Разметка ----------
    const build = () => {
      els.bgImg = h("canvas", { class: "raf-ly-bgimg" });
      els.cover = h("img", { class: "raf-ly-cover", alt: "", decoding: "async" });
      els.title = h("div", { class: "raf-ly-title" });
      els.artist = h("div", { class: "raf-ly-artist" });
      els.playBtn = h("button", { class: "raf-ly-ctl raf-ly-play", "aria-label": "Пауза/воспроизведение", onClick: () => player.toggle() });
      els.bar = h("div", { class: "raf-ly-barfill" });
      els.cur = h("span", null, "0:00");
      els.dur = h("span", null, "0:00");
      els.lines = h("div", { class: "raf-ly-lines" });
      // Громкость: ползунок Spotify (0–100%), колесо мыши ±5%
      els.vol = h("input", { type: "range", class: "raf-ly-volrange", min: "0", max: "100", step: "1", value: "50", "aria-label": "Громкость" });
      els.volPct = h("span", { class: "raf-ly-volpct" }, "");
      const pb = R.svc("PlaybackAPI");
      const paintVol = (v) => { els.vol.value = String(Math.round(v * 100)); els.vol.style.setProperty("--v", v * 100 + "%"); els.volPct.textContent = Math.round(v * 100) + "%"; };
      els.syncVol = async () => { try { const v = Number(await pb.getVolume()); if (Number.isFinite(v)) paintVol(v); } catch {} };
      els.vol.addEventListener("input", () => { const v = Number(els.vol.value) / 100; paintVol(v); pb && pb.setVolume(v); });
      els.vol.addEventListener("wheel", (e) => { e.preventDefault(); const v = clamp((Number(els.vol.value) + (e.deltaY < 0 ? 5 : -5)) / 100, 0, 1); paintVol(v); pb && pb.setVolume(v); }, { passive: false });
      els.volRow = h("div", { class: "raf-ly-vol" },
        h("button", { class: "raf-ly-volicon", "aria-label": "Без звука", onClick: () => { const v = Number(els.vol.value) > 0 ? 0 : (els.lastVol || 0.5); if (v === 0) els.lastVol = Number(els.vol.value) / 100; paintVol(v); pb && pb.setVolume(v); } }, icon("volume", 18)),
        els.vol, els.volPct);
      els.volRow.addEventListener("mouseenter", els.syncVol);
      els.scroller = h("main", { class: "raf-ly-scroller" }, els.lines);
      els.status = h("div", { class: "raf-ly-status" });
      els.source = h("span", { class: "raf-ly-source" });

      // Волна громкости трека (как в SoundCloud): тусклый слой + яркий, открывающийся по ходу трека
      els.waveBack = h("canvas", { class: "raf-ly-wavecv" });
      els.waveFront = h("canvas", { class: "raf-ly-wavecv" });
      els.waveIn = h("div", { class: "raf-ly-wavefill-in" }, els.waveFront);
      els.waveFill = h("div", { class: "raf-ly-wavefill" }, els.waveIn);
      const progress = (els.progress = h("div", { class: "raf-ly-bar", onClick: (e) => {
        const r = e.currentTarget.getBoundingClientRect();
        player.seek(((e.clientX - r.left) / r.width) * player.duration());
      } }, els.bar, els.waveBack, els.waveFill));

      root = h("div", { class: "raf-lyrics", role: "dialog", "aria-label": "Текст песни" },
        h("div", { class: "raf-ly-bg" }, els.bgImg, h("div", { class: "raf-ly-blob raf-ly-blob-a" }), h("div", { class: "raf-ly-blob raf-ly-blob-b" }), h("div", { class: "raf-ly-shade" })),
        h("header", { class: "raf-ly-top" },
          h("span", { class: "raf-wordmark raf-ly-mark" }, "rafferty"),
          els.source,
          h("span", { class: "raf-grow" }),
          (els.transBtn = h("button", { class: "raf-ly-editbtn", "aria-pressed": "false", onClick: () => ctx.set("trans", !ctx.get("trans")) }, icon("list", 16), "Перевод")),
          h("button", { class: "raf-ly-editbtn", onClick: () => editMode(true) }, icon("brush", 16), "Изменить вид"),
          h("button", { class: "raf-iconbtn", "aria-label": "Полный экран", title: "Полный экран (F)", onClick: toggleFullscreen }, icon("expand", 18)),
          h("button", { class: "raf-iconbtn", "aria-label": "Закрыть", title: "Закрыть (Esc)", onClick: () => lyrics.close() }, icon("close", 20))),
        h("div", { class: "raf-ly-body" },
          (els.info = h("aside", { class: "raf-ly-info" },
            h("div", { class: "raf-ly-coverbox" }, els.cover, (els.grip = h("div", { class: "raf-ly-grip", title: "Потяните, чтобы изменить размер" }))),
            h("div", { class: "raf-ly-meta" }, els.title, els.artist),
            h("div", { class: "raf-ly-progress" }, progress, h("div", { class: "raf-ly-times" }, els.cur, els.dur)),
            els.volRow,
            h("div", { class: "raf-ly-controls" },
              h("button", { class: "raf-ly-ctl", "aria-label": "Предыдущий", onClick: () => player.prev() }, icon("prev", 22)),
              els.playBtn,
              h("button", { class: "raf-ly-ctl", "aria-label": "Следующий", onClick: () => player.next() }, icon("next", 22))))),
          els.scroller,
          els.status));

      els.scroller.addEventListener("wheel", (e) => {
        if (!data || !data.synced) return;
        manualUntil = performance.now() + 2500;
        // Дальше первой и последней строки не уезжаем
        const line = lines[Math.max(0, active)], base = line ? line.offsetTop + line.offsetHeight / 2 - els.scroller.clientHeight * 0.4 : 0;
        manualOffset = clamp(manualOffset + e.deltaY, -Math.max(0, base), Math.max(0, els.lines.scrollHeight - els.scroller.clientHeight * 0.6 - base));
        applyScroll(false);
        clearTimeout(els.manualTimer);
        els.manualTimer = setTimeout(() => { manualOffset = 0; applyScroll(true); }, 2600);
      }, { passive: true });
      els.lines.addEventListener("click", (e) => {
        const line = e.target.closest(".raf-ly-line");
        if (!line || !data || !data.synced) return;
        const t = data.synced[Number(line.dataset.i)].t - offset();
        manualOffset = 0;
        manualUntil = 0;
        player.seek(t + 10);
      });
      wireEditing();
    };

    const applyOptions = () => {
      if (!root) return;
      const st = root.style;
      st.setProperty("--ly-size", ctx.get("fontSize") + "px");
      const font = ctx.get("font");
      font ? st.setProperty("--ly-font", `"${font}", var(--raf-font)`) : st.removeProperty("--ly-font");
      st.setProperty("--ly-weight", ctx.get("weight"));
      st.setProperty("--ly-lh", ctx.get("lineHeight") / 100);
      st.setProperty("--ly-gap", ctx.get("gap") / 100);
      st.setProperty("--ly-dim", ctx.get("dim") / 100);
      st.setProperty("--ly-cover", ctx.get("coverSize") / 100);
      st.setProperty("--ly-shade", ctx.get("shade") / 100);
      root.dataset.active = ctx.get("activeColor");
      root.dataset.side = ctx.get("side");
      root.dataset.progress = ctx.get("progress");
      root.classList.toggle("is-upper", ctx.get("upper"));
      root.classList.toggle("no-glow", !ctx.get("glow"));
      root.classList.toggle("no-fill", !ctx.get("fill"));
      root.classList.toggle("no-volume", !ctx.get("volume"));
      root.dataset.align = ctx.get("align");
      root.dataset.bg = ctx.get("background");
      root.classList.toggle("no-info", !ctx.get("showInfo"));
      root.classList.toggle("no-blur", !ctx.get("blurFar") || document.documentElement.classList.contains("raf-turbo-noblur"));
    };
    const LAYOUT = ["fontSize", "align", "font", "weight", "upper", "lineHeight", "gap", "side", "coverSize"];
    ["background", "showInfo", "blurFar", "activeColor", "dim", "glow", "fill", "volume", "bgBlur", "shade", ...LAYOUT].forEach((k) =>
      ctx.onSetting(k, () => { applyOptions(); if (LAYOUT.includes(k) || k === "showInfo") requestAnimationFrame(() => { applyScroll(false); drawWave(); frameForTab(); if (k === "showInfo") paintProgress(); }); }));
    ctx.onSetting("progress", () => { applyOptions(); if (root) loadWave(player.item()); });
    ctx.onSetting("offset", () => { sync(true); paintTap(); });

    // Фон-обложка: размывается один раз на песню
    const paintBg = async () => {
      const cv = els.bgImg, url = els.cover.src, blur = ctx.get("bgBlur");
      if (!root || !url || ctx.get("background") !== "cover") return;
      const soft = h("canvas");
      try { await R.softCover(url, soft, { blur, size: Math.max(innerWidth, innerHeight) * 1.3 }); } catch { return; }
      if (!root || els.bgImg !== cv || els.cover.src !== url || ctx.get("bgBlur") !== blur) return;
      cv.width = soft.width; cv.height = soft.height;
      cv.getContext("2d").drawImage(soft, 0, 0);
    };
    ctx.onSetting("bgBlur", paintBg);
    ctx.onSetting("background", paintBg);

    // ---------- Трек ----------
    const renderTrack = async () => {
      const item = player.item();
      if (!root || !item) return;
      const big = R.imageUrl(item, "xlarge");
      const small = R.imageUrl(item, "small");
      if (big && els.cover.src !== big) { els.cover.src = big; paintBg(); }
      els.title.textContent = item.name || "";
      els.artist.textContent = player.artists(item);
      els.dur.textContent = fmtTime(player.duration());
      if (small) {
        color.fromImage(small).then((c) => {
          if (!root) return;
          root.style.setProperty("--ly-accent", c.vibrant);
          root.style.setProperty("--ly-avg", c.average);
          root.style.setProperty("--ly-accent-rgb", color.hexToRgb(c.vibrant).join(","));
        }).catch(() => {});
      }

      const uri = item.uri;
      loadingUri = uri;
      loadWave(item);
      data = null;
      clearTimeout(timer);
      els.lines.replaceChildren();
      lines = [];
      active = -1;
      setStatus("Ищу текст…", true);
      const res = await getLyrics(item, player.duration());
      if (!root || loadingUri !== uri) return;
      data = res;
      renderLines();

      // Заранее грузим текст следующего трека
      const next = player.state && player.state.nextItems && player.state.nextItems[0];
      if (next && next.uri && !player.isAd({ item: next })) getLyrics(next, Number(next.duration && next.duration.milliseconds) || 0);
    };

    // ---------- Редактор вида: прямо поверх текста ----------
    // Внизу док с наглядными элементами, сверху тот же экран в уменьшенном виде. Всё применяется сразу.
    const DEFS = new Map(plugins.get("lyrics").def.settings.map((x) => [x.key, x]));
    const LOOK_KEYS = [...DEFS.keys()].filter((k) => !["offset", "replaceNative", "trans", "transWeb", "say"].includes(k));
    const look = (over) => Object.fromEntries(LOOK_KEYS.map((k) => [k, k in over ? over[k] : DEFS.get(k).default]));
    const PRESETS = [
      ["Обычный", look({})],
      ["Караоке", look({ align: "center", showInfo: false, fontSize: 58, weight: "800", activeColor: "cover", background: "gradient", dim: 22 })],
      ["Афиша", look({ font: "Bahnschrift", upper: true, fontSize: 66, lineHeight: 100, gap: 8, showInfo: false, background: "solid", fill: false, glow: false, blurFar: false, activeColor: "cover", dim: 26 })],
      ["Кино", look({ font: "Georgia", weight: "600", align: "center", showInfo: false, fontSize: 38, bgBlur: 10, gap: 34, dim: 18, glow: false, fill: false })],
      ["Минимум", look({ fontSize: 34, weight: "400", background: "solid", showInfo: false, align: "center", glow: false, blurFar: false, fill: false, dim: 24 })],
      ["Машинка", look({ font: "Consolas", fontSize: 30, weight: "400", background: "solid", side: "right", coverSize: 70, gap: 14, glow: false, blurFar: false, dim: 40, activeColor: "accent" })],
    ];
    const ED_TABS = [["presets", "Готовые виды"], ["text", "Шрифт"], ["place", "Размер и место"], ["lines", "Подсветка строк"], ["cover", "Обложка и плеер"], ["bg", "Фон"], ["sub", "Перевод"], ["sync", "Совпадение с голосом"]];
    const FRAME_OF = { text: "text", place: "text", lines: "text", cover: "cover", bg: "bg", sync: "text", sub: "text" };
    const FRAME_NAME = { text: "Текст песни", cover: "Обложка и плеер", bg: "Фон" };
    const SAMPLE = ["Так выглядят строки,", "которые уже спели", "А это строка, которую поют сейчас", "Так выглядят строки,", "до которых ещё не дошли", "Ля-ля-ля"];
    const ed = { on: false, tab: "presets", undo: [], start: null };

    const snapshot = () => Object.fromEntries([...LOOK_KEYS, "offset"].map((k) => [k, ctx.get(k)]));
    // Запомнить прежнее значение, чтобы «Отменить» вернуло его. Движение одного ползунка — один шаг
    const remember = (key, vals) => {
      const last = ed.undo[ed.undo.length - 1], now = performance.now();
      if (last && last.key === key && now - last.t < 900) { last.t = now; return; }
      ed.undo.push({ key, vals, t: now });
      if (ed.undo.length > 60) ed.undo.shift();
      if (els.edUndo) els.edUndo.disabled = false;
    };
    const apply = (vals) => { for (const k in vals) if (ctx.get(k) !== vals[k]) ctx.set(k, vals[k]); };
    const setOpt = (k, v) => { if (ctx.get(k) === v) return; remember(k, { [k]: ctx.get(k) }); ctx.set(k, v); };
    const setMany = (vals) => { remember(null, snapshot()); apply(vals); };

    // Рамка: показывает на экране, что именно сейчас меняется
    const frameRect = (name) => {
      if (name === "text") return els.scroller.getBoundingClientRect();
      if (name === "cover") return els.info.offsetWidth ? els.info.getBoundingClientRect() : null;
      return name === "bg" ? { left: 0, top: 0, right: innerWidth, bottom: innerHeight - els.dock.offsetHeight } : null;
    };
    const showFrame = (name) => {
      if (!ed.on) return;
      const r = name && frameRect(name);
      els.frame.classList.toggle("is-on", !!r);
      if (!r) return;
      const p = name === "bg" ? -6 : 8;
      const top = Math.max(6, r.top - p), bottom = Math.min(innerHeight - els.dock.offsetHeight - 6, r.bottom + p);
      Object.assign(els.frame.style, { left: Math.max(6, r.left - p) + "px", top: top + "px", width: Math.min(innerWidth - 12, r.right - r.left + p * 2) + "px", height: bottom - top + "px" });
      els.frame.dataset.name = FRAME_NAME[name];
    };
    const frameForTab = () => showFrame(FRAME_OF[ed.tab]);

    // --- кирпичики дока ---
    const group = (cap, ...kids) => h("div", { class: "raf-ed-g" }, h("div", { class: "raf-ed-cap" }, cap), kids);
    const tiles = (key, list, cls = "") => h("div", { class: "raf-ed-tiles " + cls }, list.map(([value, label, art]) =>
      h("button", { class: "raf-ed-tile" + (ctx.get(key) === value ? " is-active" : ""), "aria-pressed": String(ctx.get(key) === value), onClick: () => { setOpt(key, value); paintDock(); } }, art, h("span", { class: "raf-ed-lbl" }, label))));
    const range = (key, cap) => {
      const d = DEFS.get(key);
      return group(cap || d.label, ui.slider({ min: d.min, max: d.max, step: d.step, value: ctx.get(key), format: d.format, onInput: (v) => setOpt(key, v) }));
    };
    const flip = (key, label) => h("label", { class: "raf-ed-flip" }, ui.toggle(ctx.get(key), (v) => { setOpt(key, v); paintDock(); }, label), h("span", null, label));
    const flips = (...list) => h("div", { class: "raf-ed-flips" }, list);

    // Мини-экран для готового вида
    const preview = (v) => {
      const item = player.item();
      const img = item && R.imageUrl(item, "small");
      const px = Math.max(8, v.fontSize * 0.26) + "px";
      const bg = v.background === "cover" ? h("img", { class: "raf-ed-pbg", src: img || "", alt: "", style: { filter: `blur(${v.bgBlur / 10}px) brightness(.5) saturate(1.5)` } }) : null;
      return h("span", { class: "raf-ed-prev is-" + v.background, style: { fontFamily: v.font ? `"${v.font}"` : "", fontWeight: v.weight, fontSize: px, textAlign: v.align, textTransform: v.upper ? "uppercase" : "none", lineHeight: v.lineHeight / 100 + v.gap / 100 } },
        bg,
        v.showInfo ? h("img", { class: "raf-ed-pcover" + (v.side === "right" ? " is-right" : ""), src: img || "", alt: "" }) : null,
        h("span", { class: "raf-ed-ptext" }, [["я помню", 0], ["каждый день", 1], ["что был", 0]].map(([t, on]) => h("i", { style: { opacity: on ? 1 : Math.max(0.3, v.dim / 100), color: on ? { white: "#fff", cover: "color-mix(in srgb, var(--ly-accent) 70%, #fff)", accent: "var(--raf-accent)" }[v.activeColor] : "#fff" } }, t))));
    };
    const lay = (cls) => h("span", { class: "raf-ed-lay " + cls }, h("b"), h("i"), h("i"), h("i"));

    const DOCK = {
      presets: () => [h("div", { class: "raf-ed-presets" }, PRESETS.map(([name, v]) => {
        const on = LOOK_KEYS.every((k) => ctx.get(k) === v[k]);
        return h("button", { class: "raf-ed-preset" + (on ? " is-active" : ""), "aria-pressed": String(on), onClick: () => { setMany(v); paintDock(); } }, preview(v), h("span", { class: "raf-ed-lbl" }, name));
      }))],
      text: () => [
        group("Шрифт", tiles("font", DEFS.get("font").options.map((o) => [o.value, o.label.replace(/ \(.*/, ""), h("span", { class: "raf-ed-aa", style: { fontFamily: o.value ? `"${o.value}"` : "" } }, "Аа")]))),
        group("Толщина", tiles("weight", DEFS.get("weight").options.map((o) => [o.value, o.label, h("span", { class: "raf-ed-aa", style: { fontWeight: o.value } }, "А")]))),
        group("Буквы", flips(flip("upper", "ВСЕ ЗАГЛАВНЫЕ"))),
      ],
      place: () => [
        h("div", { class: "raf-ed-col" }, range("fontSize", "Размер букв")),
        h("div", { class: "raf-ed-col" }, range("lineHeight", "Высота строки"), range("gap", "Расстояние между строками")),
        group("Где текст", tiles("align", [["left", "Слева", lay("is-left")], ["center", "По центру", lay("is-center")]])),
      ],
      lines: () => [
        group("Цвет строки, которую поют", tiles("activeColor", [["white", "Белый", h("span", { class: "raf-ed-dot", style: { background: "#fff" } })], ["cover", "Как обложка", h("span", { class: "raf-ed-dot", style: { background: "color-mix(in srgb, var(--ly-accent) 70%, #fff)" } })], ["accent", "Цвет темы", h("span", { class: "raf-ed-dot", style: { background: "var(--ed-theme)" } })]])),
        group("Как её выделять", flips(flip("fill", "Закрашивать по ходу пения"), flip("glow", "Свечение вокруг букв"))),
        h("div", { class: "raf-ed-col" }, range("dim", "Насколько видны остальные строки"), flips(flip("blurFar", "Размывать дальние строки"))),
      ],
      cover: () => [
        group("Обложка на экране", tiles("showInfo", [[true, "Показать", lay("is-left has-cover")], [false, "Убрать", lay("is-left")]])),
        ctx.get("showInfo") ? group("С какой стороны", tiles("side", [["left", "Слева", lay("has-cover is-left")], ["right", "Справа", lay("has-cover is-left is-flip")]])) : null,
        ctx.get("showInfo") ? h("div", { class: "raf-ed-col" }, range("coverSize", "Размер обложки"), h("div", { class: "raf-ed-note" }, "Или потяните обложку за уголок прямо на экране")) : null,
        ctx.get("showInfo") ? group("Полоса трека", tiles("progress", [["bar", "Полоса", h("span", { class: "raf-ed-pb" })], ["wave", "Волна", h("span", { class: "raf-ed-pw" }, [5, 12, 20, 14, 24, 16, 9, 18, 11, 6].map((n) => h("i", { style: { height: n + "px" } })))], ["none", "Убрать", h("span", { class: "raf-ed-dash" }, "нет")]])) : null,
        ctx.get("showInfo") ? group("Громкость", flips(flip("volume", "Показывать ползунок"))) : null,
      ],
      bg: () => {
        const item = player.item();
        const img = (item && R.imageUrl(item, "small")) || "";
        return [
          group("Что на фоне", tiles("background", [["cover", "Обложка", h("span", { class: "raf-ed-bg" }, h("img", { src: img, alt: "" }))], ["gradient", "Живой градиент", h("span", { class: "raf-ed-bg is-gradient" })], ["solid", "Один цвет", h("span", { class: "raf-ed-bg is-solid" })]], "is-big")),
          h("div", { class: "raf-ed-col" }, ctx.get("background") === "cover" ? range("bgBlur", "Размытие обложки") : null, range("shade", "Затемнение, чтобы текст читался")),
        ];
      },
      sub: () => [
        group("Под каждой строкой", flips(flip("trans", "Перевод на русский"), flip("say", "Произношение латиницей"))),
        ctx.get("trans") ? group("Если у Spotify перевода нет", flips(flip("transWeb", "Переводить через MyMemory")), h("div", { class: "raf-ed-note" }, "Текст песни отправится на сервер MyMemory. Бесплатно получается две-три песни в день, готовые переводы хранятся на компьютере.")) : null,
      ],
      sync: () => {
        const val = h("b", { class: "raf-ed-ms" });
        const paint = () => { const v = ctx.get("offset"); val.textContent = v === 0 ? "точно" : `${Math.abs(v) / 1000} с ${v > 0 ? "раньше" : "позже"}`; };
        const step = (n) => h("button", { class: "raf-btn", onClick: () => { setOpt("offset", clamp(ctx.get("offset") + n, -2000, 2000)); paint(); } }, n > 0 ? `Раньше на ${n / 1000} с` : `Позже на ${-n / 1000} с`);
        paint();
        ed.tap = h("button", { class: "raf-btn raf-btn-primary raf-ed-tap", onClick: () => {
          if (!ed.next) return;
          setOpt("offset", clamp(Math.round((ed.next.t - player.position()) / 50) * 50, -2000, 2000));
          paint();
          R.toast("Подогнал под голос");
        } });
        paintTap();
        return [
          group("Текст показывается", h("div", { class: "raf-row" }, step(-500), step(-100), val, step(100), step(500))),
          group("Или на слух: нажмите, когда начнут петь эту строку", ed.tap),
          group("Кнопка «Текст» в Spotify", flips(flip("replaceNative", "Пусть открывает эти тексты"))),
        ];
      },
    };
    // Какую строку ждём для подгонки на слух
    const paintTap = () => {
      if (!ed.on || ed.tab !== "sync" || !ed.tap) return;
      const arr = data && data.synced;
      ed.next = arr ? arr.slice(active + 1).find((l) => l.text) || null : null;
      ed.tap.disabled = !ed.next;
      ed.tap.textContent = ed.next ? `«${ed.next.text.length > 46 ? ed.next.text.slice(0, 44) + "…" : ed.next.text}»` : "У этого трека нет текста со временем";
    };

    const paintDock = () => {
      if (!ed.on) return;
      const keep = els.dockBody.scrollLeft;
      els.dock.querySelectorAll(".raf-ed-tab").forEach((b) => b.classList.toggle("is-active", b.dataset.tab === ed.tab));
      els.dockBody.replaceChildren(...DOCK[ed.tab]().filter(Boolean));
      els.dockBody.scrollLeft = keep;
      els.edUndo.disabled = !ed.undo.length;
      requestAnimationFrame(frameForTab);
    };
    const edTab = (id) => { if (ed.tab !== id) els.dockBody.scrollLeft = 0; ed.tab = id; paintDock(); };

    const buildDock = () => {
      els.frame = h("div", { class: "raf-ed-frame" });
      els.dockBody = h("div", { class: "raf-ed-body" });
      els.dockBody.addEventListener("wheel", (e) => { if (e.target.type !== "range" && els.dockBody.scrollWidth > els.dockBody.clientWidth) els.dockBody.scrollLeft += e.deltaY; }, { passive: true });
      els.edUndo = ui.button("Отменить", () => { const u = ed.undo.pop(); if (u) { apply(u.vals); paintDock(); } });
      els.dock = h("section", { class: "raf-ed", "aria-label": "Вид текстов" },
        h("header", { class: "raf-ed-head" },
          h("nav", { class: "raf-ed-tabs" }, ED_TABS.map(([id, label]) => h("button", { class: "raf-ed-tab", "data-tab": id, onClick: () => edTab(id) }, label))),
          els.edUndo,
          ui.button("Вернуть как было", () => { setMany(ed.start); paintDock(); }),
          ui.button("Готово", () => editMode(false), { kind: "primary" })),
        els.dockBody);
      root.append(els.frame, els.dock);
    };

    // Пример строк, если у трека нет текста: вид всё равно можно настроить
    const showSample = () => {
      if (!ed.on || (data && (data.synced || data.plain))) return;
      setStatus(null);
      root.classList.add("is-synced");
      root.classList.remove("is-plain");
      const els_ = SAMPLE.map((t, i) => h("div", { class: "raf-ly-line" + (i === 2 ? " is-active" : i < 2 ? " is-past" : ""), "data-d": String(Math.abs(i - 2)) }, h("span", { class: "raf-ly-text" }, t)));
      els.lines.style.transform = "none";
      els.lines.replaceChildren(h("div", { style: { height: "18vh" } }), ...els_);
    };

    const editMode = (on = !ed.on, tab) => {
      if (!root || on === ed.on) { if (on && tab) edTab(tab); return; }
      ed.on = on;
      if (on && !els.dock) buildDock();
      root.classList.toggle("editing", on);
      if (on) {
        ed.undo = [];
        ed.start = snapshot();
        root.style.setProperty("--ed-theme", getComputedStyle(document.documentElement).getPropertyValue("--raf-accent").trim() || "#a78bfa");
        if (tab) ed.tab = tab;
        paintDock();
        showSample();
      } else {
        els.frame.classList.remove("is-on");
        if (!data || !(data.synced || data.plain)) renderLines();
      }
      requestAnimationFrame(() => { applyScroll(false); drawWave(); frameForTab(); });
    };
    lyrics.edit = (tab) => { if (!root) lyrics.open(); editMode(true, tab); };

    // В режиме настройки клик по элементу открывает его настройки, а не перематывает трек
    const wireEditing = () => {
      const what = (e) => (e.target.closest(".raf-ly-scroller") ? "text" : e.target.closest(".raf-ly-info") ? "cover" : e.target.closest(".raf-ly-body, .raf-ly-bg") ? "bg" : null);
      root.addEventListener("click", (e) => {
        if (!ed.on || e.target.closest(".raf-ly-ctl, .raf-ly-vol, .raf-ed, .raf-ly-top, .raf-ly-grip")) return;
        const w = what(e);
        if (!w) return;
        e.preventDefault(); e.stopPropagation();
        edTab(w);
      }, true);
      root.addEventListener("pointermove", (e) => {
        if (!ed.on || e.buttons) return;
        const w = e.target.closest(".raf-ed, .raf-ly-top") ? null : what(e);
        if (w === ed.hover) return;
        ed.hover = w;
        showFrame(w || FRAME_OF[ed.tab]);
      });
      // Уголок обложки: потянуть — изменить размер
      els.grip.addEventListener("pointerdown", (e) => {
        e.preventDefault(); e.stopPropagation();
        els.grip.setPointerCapture(e.pointerId);
        const x = e.clientX, start = ctx.get("coverSize"), full = els.info.getBoundingClientRect().width;
        const move = (m) => { setOpt("coverSize", clamp(Math.round((start + ((m.clientX - x) * 2 / full) * 100) / 5) * 5, 40, 100)); };
        els.grip.addEventListener("pointermove", move);
        els.grip.addEventListener("lostpointercapture", () => { els.grip.removeEventListener("pointermove", move); edTab("cover"); }, { once: true });
      });
    };

    // ---------- Волна ----------
    let wave = null;   // { uri, bins }
    const loadWave = async (item) => {
      wave = null;
      els.progress.classList.remove("has-wave");
      if (ctx.get("progress") !== "wave" || !item) return;
      try {
        const bins = await getWave(item);
        if (!root || player.item()?.uri !== item.uri) return;
        wave = { uri: item.uri, bins };
        drawWave();
      } catch (e) {
        R.lyricsWaveError = String(e && e.message || e);
      }
    };
    const drawWave = () => {
      if (!wave || !root || ctx.get("progress") !== "wave") return;
      const w = els.progress.clientWidth, hgt = 44;
      if (!w) return;
      const dpr = window.devicePixelRatio || 1;
      const paint = (cv, fill) => {
        cv.width = Math.round(w * dpr); cv.height = Math.round(hgt * dpr);
        cv.style.width = w + "px"; cv.style.height = hgt + "px";
        const g = cv.getContext("2d");
        g.scale(dpr, dpr);
        g.fillStyle = fill;
        const n = wave.bins.length, step = w / n, bw = Math.max(1.5, step * 0.62);
        for (let i = 0; i < n; i++) {
          const bh = Math.max(3, wave.bins[i] * hgt);
          const x = i * step + (step - bw) / 2;
          g.beginPath();
          g.roundRect ? g.roundRect(x, (hgt - bh) / 2, bw, bh, bw / 2) : g.rect(x, (hgt - bh) / 2, bw, bh);
          g.fill();
        }
      };
      paint(els.waveBack, "rgba(255,255,255,0.22)");
      paint(els.waveFront, "#ffffff");
      els.progress.classList.add("has-wave");
    };

    const setStatus = (text, loading) => {
      els.status.replaceChildren(...(text ? [h("div", { class: "raf-ly-statusbox" + (loading ? " is-loading" : "") }, loading ? h("span", { class: "raf-ly-spinner" }) : h("span", { class: "raf-ly-note" }, "♪"), text)] : []));
      root.classList.toggle("has-status", !!text);
    };

    const renderLines = () => {
      els.source.textContent = data && data.source ? data.source : "";
      if (!data || data.instrumental) {
        setStatus(data ? "Инструментальная композиция" : "Текст для этого трека не найден");
        showSample();
        paintTap();
        return;
      }
      setStatus(null);
      const synced = !!data.synced;
      root.classList.toggle("is-synced", synced);
      root.classList.toggle("is-plain", !synced);
      const src = synced ? data.synced : data.plain.map((text) => ({ text }));
      // Пустые строки — паузы между куплетами
      lines = src.map((l, i) =>
        h("div", { class: "raf-ly-line" + (l.text ? "" : " is-gap"), "data-i": i, "data-d": "9" },
          h("span", { class: "raf-ly-text" }, l.text || "• • •")));
      els.lines.replaceChildren(h("div", { class: "raf-ly-pad" }), ...lines, h("div", { class: "raf-ly-pad" }));
      els.scroller.scrollTop = 0;
      active = -1;
      sync(true);
      paintSubs();
    };

    // Перевод и произношение: вторая строка под каждой, приходит чуть позже текста
    let subRun = 0;
    const paintSubs = async (asked) => {
      const my = ++subRun, item = player.item(), d = data;
      if (!root || !d) return;
      els.transBtn.classList.toggle("is-on", ctx.get("trans"));
      els.transBtn.setAttribute("aria-pressed", String(ctx.get("trans")));
      if (ctx.get("trans") || ctx.get("say")) els.source.textContent = [d.source, "ищу перевод"].filter(Boolean).join(", ");
      const x = await lyrics.layers(item, d, player.duration()).catch((e) => { warn("перевод", e); return null; });
      if (my !== subRun || !root || data !== d) return;
      lines.forEach((el, i) => {
        el.querySelectorAll(".raf-ly-sub").forEach((n) => n.remove());
        for (const [k, cls] of [["say", " is-say"], ["tr", ""]]) if (x && x[k] && x[k][i]) el.append(h("div", { class: "raf-ly-sub" + cls }, x[k][i]));
      });
      els.source.textContent = [d.source, x && x.from].filter(Boolean).join(", ");
      applyScroll(false);
      if (!asked || !ctx.get("trans") || !x) return;
      if (x.russian) R.toast("Песня уже на русском");
      else if (x.note === "none") editMode(true, "sub");
      else if (x.note) R.toast("Перевод: " + x.note, { ms: 4000 });
    };
    ctx.on(lyrics.events, "extra", () => { paintSubs(true); if (ed.on && ed.tab === "sub") paintDock(); });

    // ---------- Синхронизация ----------
    const findIndex = (t) => {
      const arr = data.synced;
      let lo = 0, hi = arr.length - 1, ans = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (arr[mid].t <= t) { ans = mid; lo = mid + 1; } else hi = mid - 1;
      }
      return ans;
    };

    const setActive = (i, restart) => {
      const prev = active;
      if (i !== prev) {
        const lo = Math.max(0, Math.min(prev, i) - 6), hi = Math.min(lines.length - 1, Math.max(prev, i) + 6);
        for (let j = lo; j <= hi; j++) {
          const el = lines[j];
          el.dataset.d = String(Math.min(Math.abs(j - i), 9));
          el.classList.toggle("is-active", j === i);
          el.classList.toggle("is-past", j < i);
        }
        if (prev === -1) for (let j = 0; j < lines.length; j++) if (j < lo || j > hi) { lines[j].dataset.d = "9"; lines[j].classList.toggle("is-past", j < i); }
        active = i;
        paintTap();
        applyScroll(true);
      }
      if (i >= 0 && (restart || i !== prev)) {
        const el = lines[i];
        const cur = data.synced[i], nxt = data.synced[i + 1];
        const dur = Math.max(300, (nxt ? nxt.t : cur.t + 5000) - cur.t);
        const into = clamp(pos() - cur.t, 0, dur);
        el.style.setProperty("--fill-dur", dur + "ms");
        el.style.setProperty("--fill-delay", -into + "ms");
        el.classList.remove("is-filling");
        void el.offsetWidth; // перезапуск CSS-анимации
        el.classList.add("is-filling");
      }
    };

    const applyScroll = (smooth) => {
      if (!data || !data.synced || !lines.length) return;
      const el = lines[Math.max(0, active)];
      const target = el.offsetTop + el.offsetHeight / 2 - els.scroller.clientHeight * 0.4 + manualOffset;
      els.lines.style.transition = smooth && performance.now() > manualUntil ? "" : "none";
      els.lines.style.transform = `translate3d(0, ${-Math.max(0, target)}px, 0)`;
    };

    function sync(restart) {
      clearTimeout(timer);
      if (!root || !data || !data.synced) return;
      const t = pos();
      const i = findIndex(t);
      setActive(i, restart);
      const s = player.state;
      if (!s || s.isPaused) return;
      const next = data.synced[i + 1];
      if (next) timer = setTimeout(() => sync(false), Math.max(20, (next.t - t) / (s.speed || 1)));
    }

    const paintProgress = () => {
      if (!root) return;
      const d = player.duration();
      const p = player.position();
      const frac = d ? clamp(p / d, 0, 1) : 0;
      const s = player.state;
      // Полоска и волна двигаются CSS-переходом до конца трека: ни одного кадра из JS
      const moving = [
        [els.bar, (f) => `scaleX(${f})`],
        [els.waveFill, (f) => `translateX(${(f - 1) * 100}%)`],
        [els.waveIn, (f) => `translateX(${(1 - f) * 100}%)`],
      ];
      for (const [el, tf] of moving) { el.style.transition = "none"; el.style.transform = tf(frac); }
      if (s && !s.isPaused && d) {
        void els.bar.offsetWidth;
        const tr = `transform ${Math.max(0, d - p) / (s.speed || 1)}ms linear`;
        for (const [el, tf] of moving) { el.style.transition = tr; el.style.transform = tf(1); }
      }
      els.cur.textContent = fmtTime(p);
      els.playBtn.replaceChildren(icon(s && s.isPaused ? "play" : "pause", 26));
      root.classList.toggle("is-paused", !!(s && s.isPaused));
    };

    const onUpdate = () => { paintProgress(); sync(true); };
    const onSong = () => { renderTrack(); };

    function toggleFullscreen() {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      else document.documentElement.requestFullscreen().catch(() => R.toast("Полный экран недоступен"));
    }

    // ---------- Открыть / закрыть ----------
    const unsubs = [];
    lyrics.open = () => {
      if (root) return;
      build();
      applyOptions();
      const fwd = findForwardButton();
      const fr = fwd && fwd.getBoundingClientRect();
      if (fr && fr.width) root.style.setProperty("--ly-top-left", Math.round(fr.right + 14) + "px");
      document.body.append(root);
      requestAnimationFrame(() => root && root.classList.add("raf-in"));
      unsubs.push(player.on("update", onUpdate), player.on("songchange", onSong));
      const onResize = () => { applyScroll(false); drawWave(); };
      window.addEventListener("resize", onResize, { passive: true });
      unsubs.push(() => window.removeEventListener("resize", onResize));
      clockTimer = setInterval(() => { if (root && player.state && !player.state.isPaused) els.cur.textContent = fmtTime(player.position()); }, 1000);
      renderTrack();
      paintProgress();
      els.syncVol();
    };
    lyrics.close = () => {
      if (!root) return;
      const el = root;
      root = null;
      ed.on = false;
      els.dock = els.frame = null;
      data = null;
      clearTimeout(timer);
      clearInterval(clockTimer);
      unsubs.splice(0).forEach((f) => f());
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      el.classList.remove("raf-in");
      setTimeout(() => el.remove(), 320);
    };
    lyrics.toggle = () => (root ? lyrics.close() : lyrics.open());
    lyrics.isOpen = () => !!root;
    ctx.onStop(() => { lyrics.edit = () => {}; });
    ctx.onStop(() => { lyrics.close(); lyrics.open = lyrics.close = lyrics.toggle = () => {}; });

    ctx.hotkey("ctrl+shift+l", () => lyrics.toggle(), "Тексты на весь экран");
    ctx.listen(window, "keydown", (e) => {
      if (!root || e.ctrlKey || e.altKey) return;
      if (e.target && /^(input|textarea)$/i.test(e.target.tagName)) return;
      if (e.target && e.target.closest && e.target.closest(".raf-ed") && e.key !== "Escape") return;
      if (e.key === "Escape") { e.stopPropagation(); if (ed.on) editMode(false); else lyrics.close(); }
      else if (e.code === "Space") { e.preventDefault(); e.stopPropagation(); player.toggle(); }
      else if (e.key === "f" || e.key === "а") toggleFullscreen();
    }, true);

    // ---------- Кнопка в панели плеера ----------
    const btn = h("button", { class: "raf-np-btn", "aria-label": "Тексты Rafferty", title: "Тексты на весь экран (Ctrl+Shift+L)", onClick: () => lyrics.toggle() }, icon("mic", 16), h("span", { class: "raf-np-spark" }));
    const mountBtn = (anchor) => {
      if (anchor.previousElementSibling !== btn) anchor.parentElement.insertBefore(btn, anchor);
    };
    ctx.watch('[data-testid="lyrics-button"]', mountBtn);
    ctx.watch('[data-testid="control-button-queue"]', (q) => {
      if (!document.querySelector('[data-testid="lyrics-button"]') && q.previousElementSibling !== btn) q.parentElement.insertBefore(btn, q);
    });
    ctx.onStop(() => btn.remove());

    ctx.listen(document, "click", (e) => {
      if (!ctx.get("replaceNative")) return;
      const b = e.target.closest && e.target.closest('[data-testid="lyrics-button"]');
      if (b) { e.preventDefault(); e.stopPropagation(); lyrics.open(); }
    }, true);

    ctx.css(STYLES.lyrics);

    if (DEV) {
      R.devTests.lyrics = async () => {
        lyrics.open();
        for (let i = 0; i < 40 && root && !data && !root.classList.contains("has-status"); i++) await sleep(250);
        await sleep(1500);
        const res = {
          opened: !!root,
          source: data && data.source,
          synced: !!(data && data.synced),
          lines: lines.length,
          active,
          activeText: active >= 0 && data && data.synced ? data.synced[active].text : null,
          status: root ? els.status.textContent : null,
          transform: root ? els.lines.style.transform : null,
          accent: root ? root.style.getPropertyValue("--ly-accent") : null,
          spotifyBlocked: spotifyLyricsBlocked,
          errors: lyricsErrors.slice(-5),
          editor: root ? ED_TABS.map(([id]) => { editMode(true, id); edTab(id); return `${id}:${els.dockBody.children.length}`; }).join(" ") : null,
          waveNow: await getWave(player.item()).then((b) => b.length, (e) => String(e)),
          wave: root ? { shown: els.progress.classList.contains("has-wave"), bins: wave && wave.bins.length, error: R.lyricsWaveError || null, w: els.progress.clientWidth } : null,
        };
        lyrics.close();
        return res;
      };
    }
  },
});
