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
  ],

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
      els.scroller = h("main", { class: "raf-ly-scroller" }, els.lines);
      els.status = h("div", { class: "raf-ly-status" });
      els.source = h("span", { class: "raf-ly-source" });

      const progress = h("div", { class: "raf-ly-bar", onClick: (e) => {
        const r = e.currentTarget.getBoundingClientRect();
        player.seek(((e.clientX - r.left) / r.width) * player.duration());
      } }, els.bar);

      root = h("div", { class: "raf-lyrics", role: "dialog", "aria-label": "Текст песни" },
        h("div", { class: "raf-ly-bg" }, els.bgImg, h("div", { class: "raf-ly-blob raf-ly-blob-a" }), h("div", { class: "raf-ly-blob raf-ly-blob-b" }), h("div", { class: "raf-ly-shade" })),
        h("header", { class: "raf-ly-top" },
          h("span", { class: "raf-wordmark raf-ly-mark" }, "rafferty"),
          els.source,
          h("span", { class: "raf-grow" }),
          h("button", { class: "raf-iconbtn", "aria-label": "Настройки текстов", title: "Настройки", onClick: () => { lyrics.close(); hub.open("market"); } }, icon("gear", 18)),
          h("button", { class: "raf-iconbtn", "aria-label": "Полный экран", title: "Полный экран (F)", onClick: toggleFullscreen }, icon("expand", 18)),
          h("button", { class: "raf-iconbtn", "aria-label": "Закрыть", title: "Закрыть (Esc)", onClick: () => lyrics.close() }, icon("close", 20))),
        h("div", { class: "raf-ly-body" },
          h("aside", { class: "raf-ly-info" },
            els.cover,
            h("div", { class: "raf-ly-meta" }, els.title, els.artist),
            h("div", { class: "raf-ly-progress" }, progress, h("div", { class: "raf-ly-times" }, els.cur, els.dur)),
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
      root.style.setProperty("--ly-size", ctx.get("fontSize") + "px");
      root.dataset.align = ctx.get("align");
      root.dataset.bg = ctx.get("background");
      root.classList.toggle("no-info", !ctx.get("showInfo"));
      root.classList.toggle("no-blur", !ctx.get("blurFar") || document.documentElement.classList.contains("raf-turbo-noblur"));
    };
    ["fontSize", "align", "background", "showInfo", "blurFar"].forEach((k) => ctx.onSetting(k, () => { applyOptions(); if (k === "fontSize" || k === "align") applyScroll(false); }));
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
      els.bar.style.transition = "none";
      els.bar.style.transform = `scaleX(${frac})`;
      if (s && !s.isPaused && d) {
        void els.bar.offsetWidth;
        els.bar.style.transition = `transform ${Math.max(0, d - p) / (s.speed || 1)}ms linear`;
        els.bar.style.transform = "scaleX(1)";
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
      const onResize = () => applyScroll(false);
      window.addEventListener("resize", onResize, { passive: true });
      unsubs.push(() => window.removeEventListener("resize", onResize));
      clockTimer = setInterval(() => { if (root && player.state && !player.state.isPaused) els.cur.textContent = fmtTime(player.position()); }, 1000);
      renderTrack();
      paintProgress();
    };
    lyrics.close = () => {
      if (!root) return;
      const el = root;
      root = null;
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
      if (e.key === "Escape") { e.stopPropagation(); lyrics.close(); }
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
        };
        lyrics.close();
        return res;
      };
    }
  },
});
