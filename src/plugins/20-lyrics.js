// Тексты на весь экран.
// Производительность: никакого requestAnimationFrame-цикла. Следующая строка включается
// одним setTimeout, рассчитанным по позиции трека. Заливка строки и прогресс-бар — CSS-анимации
// с вычисленной длительностью, поэтому браузер рисует их сам, без JS на каждый кадр.

const lyrics = (R.lyrics = { open: () => {}, close: () => {}, toggle: () => {} });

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
  const id = item.uri && item.uri.split(":")[2];
  if (!id) return null;
  const r = await R.spotifyFetch(`https://spclient.wg.spotify.com/color-lyrics/v2/track/${id}?format=json&vocalRemoval=false&market=from_token`);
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
  if (!item || !item.uri) return Promise.resolve(null);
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

// Волна громкости из анализа трека Spotify (тот же источник, что у Spicetify getAudioData)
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
  description: "Синхронизированные тексты на весь экран: размытая обложка или живой градиент на фоне, плавная прокрутка, строка заливается по ходу пения, клик по строке перематывает трек. Открывается кнопкой в панели плеера или Ctrl+Shift+L.",
  settings: [
    { key: "fontSize", type: "slider", label: "Размер текста", min: 24, max: 72, step: 2, default: 42, format: (v) => v + " px" },
    { key: "align", type: "select", label: "Выравнивание", default: "left", options: [{ value: "left", label: "По левому краю" }, { value: "center", label: "По центру" }] },
    { key: "background", type: "select", label: "Фон", default: "cover", options: [{ value: "cover", label: "Размытая обложка" }, { value: "gradient", label: "Живой градиент" }, { value: "solid", label: "Однотонный" }] },
    { key: "showInfo", type: "toggle", label: "Обложка и управление слева", default: true },
    { key: "blurFar", type: "toggle", label: "Размывать дальние строки", default: true, hint: "Красивее, но немного больше нагрузка на видеокарту" },
    { key: "offset", type: "slider", label: "Сдвиг синхронизации", min: -2000, max: 2000, step: 50, default: 0, format: (v) => (v > 0 ? "+" : "") + v + " мс", hint: "Если текст спешит или отстаёт от голоса" },
    { key: "replaceNative", type: "toggle", label: "Открывать вместо текста Spotify", default: false, hint: "Кнопка «Текст» Spotify будет открывать Rafferty" },
    // ----- Оформление -----
    { key: "font", type: "select", label: "Шрифт текста", default: "", options: [{ value: "", label: "Как в Spotify" }, { value: "Segoe UI Variable Display", label: "Segoe UI" }, { value: "Bahnschrift", label: "Bahnschrift" }, { value: "Trebuchet MS", label: "Trebuchet" }, { value: "Georgia", label: "Georgia (с засечками)" }, { value: "Gabriola", label: "Gabriola (рукописный)" }, { value: "Consolas", label: "Consolas (моноширинный)" }] },
    { key: "weight", type: "select", label: "Жирность", default: "700", options: [{ value: "400", label: "Обычный" }, { value: "600", label: "Полужирный" }, { value: "700", label: "Жирный" }, { value: "800", label: "Очень жирный" }] },
    { key: "upper", type: "toggle", label: "ЗАГЛАВНЫМИ БУКВАМИ", default: false },
    { key: "lineHeight", type: "slider", label: "Межстрочный интервал", min: 100, max: 180, step: 5, default: 125, format: (v) => (v / 100).toFixed(2) },
    { key: "gap", type: "slider", label: "Расстояние между строками", min: 0, max: 80, step: 2, default: 26, format: (v) => v + "%" },
    { key: "activeColor", type: "select", label: "Цвет текущей строки", default: "white", options: [{ value: "white", label: "Белый" }, { value: "cover", label: "Цвет обложки" }, { value: "accent", label: "Акцент темы" }] },
    { key: "dim", type: "slider", label: "Яркость остальных строк", min: 10, max: 80, step: 2, default: 34, format: (v) => v + "%" },
    { key: "glow", type: "toggle", label: "Свечение текущей строки", default: true },
    { key: "fill", type: "toggle", label: "Заливка строки по ходу пения", default: true },
    { key: "side", type: "select", label: "Обложка и управление", default: "left", options: [{ value: "left", label: "Слева" }, { value: "right", label: "Справа" }] },
    { key: "coverSize", type: "slider", label: "Размер обложки", min: 40, max: 100, step: 5, default: 100, format: (v) => v + "%" },
    { key: "progress", type: "select", label: "Полоса прогресса", default: "bar", options: [{ value: "bar", label: "Обычная полоса" }, { value: "wave", label: "Волна громкости (как в SoundCloud)" }, { value: "none", label: "Скрыть" }] },
    { key: "volume", type: "toggle", label: "Ползунок громкости", default: true },
    { key: "bgBlur", type: "slider", label: "Размытие фона-обложки", min: 0, max: 160, step: 10, default: 90, format: (v) => v + " px" },
    { key: "shade", type: "slider", label: "Затемнение фона", min: 0, max: 100, step: 5, default: 100, format: (v) => v + "%" },
  ],
  panel(ctx) {
    const keys = ["font", "weight", "upper", "lineHeight", "gap", "activeColor", "dim", "glow", "fill", "side", "coverSize", "progress", "volume", "bgBlur", "shade", "fontSize", "align", "background", "showInfo", "blurFar"];
    return h("div", { class: "raf-row", style: { marginTop: "12px" } },
      ui.button("Открыть тексты для просмотра", () => { hub.close(); lyrics.open(); }, { iconName: "mic" }),
      ui.button("Сбросить оформление", () => { keys.forEach((k) => settings.remove(`p:lyrics:${k}`)); hub.render(); R.toast("Оформление текстов сброшено"); }));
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
      els.bgImg = h("img", { class: "raf-ly-bgimg", alt: "", decoding: "async" });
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
          h("button", { class: "raf-iconbtn", "aria-label": "Настройки текстов", title: "Настройки", onClick: () => toggleDrawer() }, icon("gear", 18)),
          h("button", { class: "raf-iconbtn", "aria-label": "Полный экран", title: "Полный экран (F)", onClick: toggleFullscreen }, icon("expand", 18)),
          h("button", { class: "raf-iconbtn", "aria-label": "Закрыть", title: "Закрыть (Esc)", onClick: () => lyrics.close() }, icon("close", 20))),
        h("div", { class: "raf-ly-body" },
          h("aside", { class: "raf-ly-info" },
            els.cover,
            h("div", { class: "raf-ly-meta" }, els.title, els.artist),
            h("div", { class: "raf-ly-progress" }, progress, h("div", { class: "raf-ly-times" }, els.cur, els.dur)),
            els.volRow,
            h("div", { class: "raf-ly-controls" },
              h("button", { class: "raf-ly-ctl", "aria-label": "Предыдущий", onClick: () => player.prev() }, icon("prev", 22)),
              els.playBtn,
              h("button", { class: "raf-ly-ctl", "aria-label": "Следующий", onClick: () => player.next() }, icon("next", 22)))),
          els.scroller,
          els.status));

      els.scroller.addEventListener("wheel", (e) => {
        if (!data || !data.synced) return;
        manualUntil = performance.now() + 2500;
        manualOffset += e.deltaY;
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
      st.setProperty("--ly-bgblur", ctx.get("bgBlur") + "px");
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
      ctx.onSetting(k, () => { applyOptions(); if (LAYOUT.includes(k)) requestAnimationFrame(() => { applyScroll(false); drawWave(); }); }));
    ctx.onSetting("progress", () => { applyOptions(); if (root) loadWave(player.item()); });
    ctx.onSetting("offset", () => sync(true));

    // ---------- Трек ----------
    const renderTrack = async () => {
      const item = player.item();
      if (!root || !item) return;
      const big = R.imageUrl(item, "xlarge");
      const small = R.imageUrl(item, "small");
      if (big && els.cover.src !== big) { els.cover.src = big; els.bgImg.src = big; }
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

    // ---------- Панель настроек прямо в окне текстов ----------
    // Все изменения применяются сразу: каждая настройка уже подписана через ctx.onSetting
    const GROUPS = [
      ["Текст", ["fontSize", "font", "weight", "upper", "align"]],
      ["Строки", ["lineHeight", "gap", "activeColor", "dim", "glow", "fill", "blurFar"]],
      ["Обложка и управление", ["showInfo", "side", "coverSize", "progress", "volume"]],
      ["Фон", ["background", "bgBlur", "shade"]],
      ["Синхронизация", ["offset", "replaceNative"]],
    ];
    const buildDrawer = () => {
      const defs = new Map((plugins.get("lyrics").def.settings || []).map((x) => [x.key, x]));
      const body = h("div", { class: "raf-ly-drawer-body" },
        GROUPS.map(([title, keys]) => h("section", { class: "raf-ly-drawer-sec" }, h("h3", null, title),
          keys.filter((k) => defs.has(k)).map((k) => ui.settingRow(ctx, defs.get(k))))),
        h("div", { class: "raf-row", style: { margin: "8px 0 24px" } },
          ui.button("Сбросить оформление", () => {
            for (const [, keys] of GROUPS) for (const k of keys) if (k !== "replaceNative" && k !== "offset") ctx.set(k, defs.get(k).default);
            els.drawer.replaceWith((els.drawer = buildDrawer()));
            R.toast("Оформление текстов сброшено");
          })));
      return h("aside", { class: "raf-ly-drawer", "aria-label": "Настройки текстов" },
        h("header", { class: "raf-ly-drawer-head" }, h("b", null, "Настройки текстов"),
          h("button", { class: "raf-iconbtn", "aria-label": "Закрыть настройки", onClick: () => toggleDrawer(false) }, icon("close", 18))),
        body);
    };
    const toggleDrawer = (force) => {
      if (!root) return;
      const on = force === undefined ? !root.classList.contains("drawer-open") : force;
      if (on && !els.drawer) root.append((els.drawer = buildDrawer()));
      root.classList.toggle("drawer-open", on);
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
      if (!data) return setStatus("Текст для этого трека не найден");
      if (data.instrumental) return setStatus("Инструментальная композиция");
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
    };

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
      els.drawer = null;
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
    ctx.onStop(() => { lyrics.close(); lyrics.open = lyrics.close = lyrics.toggle = () => {}; });

    ctx.hotkey("ctrl+shift+l", () => lyrics.toggle(), "Тексты на весь экран");
    ctx.listen(window, "keydown", (e) => {
      if (!root || e.ctrlKey || e.altKey) return;
      if (e.target && /^(input|textarea)$/i.test(e.target.tagName)) return;
      if (e.target && e.target.closest && e.target.closest(".raf-ly-drawer") && e.key !== "Escape") return;
      if (e.key === "Escape") { e.stopPropagation(); if (root.classList.contains("drawer-open")) toggleDrawer(false); else lyrics.close(); }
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
          drawer: root ? (() => { toggleDrawer(true); const n = els.drawer ? els.drawer.querySelectorAll(".raf-setting").length : 0; const vis = els.drawer && getComputedStyle(els.drawer).pointerEvents; toggleDrawer(false); return { rows: n, pointer: vis }; })() : null,
          wave: root ? { shown: els.progress.classList.contains("has-wave"), bins: wave && wave.bins.length, error: R.lyricsWaveError || null, w: els.progress.clientWidth } : null,
        };
        lyrics.close();
        return res;
      };
    }
  },
});
