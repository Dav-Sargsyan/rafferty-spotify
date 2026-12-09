// Компакт-режим: только трек и управление, без остального интерфейса.
// Интерфейс Spotify под ним не рисуется (content-visibility: hidden), поэтому нагрузка минимальная:
// ни списков, ни анимаций, ни видео-обложек. Прогресс двигается CSS-переходом, без таймеров.
// Spotify не даёт сделать окно меньше 800×600, так что это «мини-плеер» внутри окна.

plugins.define({
  id: "compact",
  name: "Компакт-режим",
  category: "look",
  icon: "mini",
  tags: ["мини-плеер", "минимализм", "производительность"],
  description: "Только обложка, название, прогресс и кнопки — ничего лишнего, интерфейс Spotify под ним не рисуется и не нагружает компьютер. Ctrl+Shift+M или кнопка вверху, слева от аватарки. Space — пауза, ←/→ — перемотка, ↑/↓ — громкость, Esc — выйти.",
  settings: [
    { key: "bg", type: "select", label: "Фон", default: "color", options: [{ value: "color", label: "Цвет обложки (легче всего)" }, { value: "cover", label: "Размытая обложка" }, { value: "black", label: "Чёрный" }] },
    { key: "progress", type: "toggle", label: "Полоса прогресса", default: true },
    { key: "volume", type: "toggle", label: "Громкость", default: true },
    { key: "lite", type: "toggle", label: "Освобождать память", default: true, hint: "Spotify уходит на пустую страницу и закрывает правую панель, а аудиомодуль возвращает Windows неиспользуемую память (около 1 ГБ → меньше 100 МБ). При выходе всё возвращается как было" },
    { key: "button", type: "toggle", label: "Кнопка в верхней панели", default: true, hint: "Слева от аватарки" },
  ],

  start(ctx) {
    const pb = R.svc("PlaybackAPI");
    let root = null, els = {}, unsubs = [];

    ctx.css(`
html.raf-compact-on body > *:not(.raf-compact):not(#raf-toasts):not(.raf-lyrics):not(#raf-hub):not(.raf-popover):not(script):not(style) { content-visibility: hidden; visibility: hidden; }
.raf-compact { position: fixed; inset: 0; z-index: 7900; display: grid; place-items: center; overflow: hidden; color: #fff; font-family: var(--raf-font);
  background: color-mix(in srgb, var(--cm-avg, #1a1726) 55%, #050507); opacity: 0; transition: opacity .25s, background-color .8s; }
.raf-compact.raf-in { opacity: 1; }
.raf-compact[data-bg="black"] { background: #000; }
.raf-cm-bgimg { position: absolute; inset: -12%; width: 124%; height: 124%; object-fit: cover; filter: blur(70px) saturate(1.5) brightness(.5); opacity: 0; transition: opacity .6s; }
.raf-compact[data-bg="cover"] .raf-cm-bgimg { opacity: 1; }
.raf-cm-top { position: absolute; top: 0; left: 0; right: 0; height: 56px; display: flex; align-items: center; gap: 8px; padding: 0 150px 0 var(--ly-top-left, 142px); -webkit-app-region: drag; z-index: 2; }
.raf-cm-top button { -webkit-app-region: no-drag; }
.raf-cm-card { position: relative; z-index: 1; display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: clamp(18px, 4vw, 44px); width: min(860px, 86vw); }
.raf-cm-cover { width: clamp(150px, 34vh, 300px); aspect-ratio: 1; border-radius: 14px; object-fit: cover; background: rgba(255,255,255,.06); box-shadow: 0 24px 60px rgba(0,0,0,.5); transition: transform .4s var(--raf-ease); }
.raf-compact.is-paused .raf-cm-cover { transform: scale(.96); }
.raf-cm-main { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.raf-cm-title { font: 800 clamp(22px, 4.2vh, 36px)/1.15 var(--raf-font); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.raf-cm-artist { margin-top: -6px; font: 500 16px var(--raf-font); color: rgba(255,255,255,.7); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.raf-cm-bar { position: relative; height: 5px; border-radius: 5px; background: rgba(255,255,255,.18); overflow: hidden; cursor: pointer; }
.raf-cm-bar::before { content: ""; position: absolute; inset: -8px 0; }
.raf-cm-fill { height: 100%; background: #fff; transform-origin: left; transform: scaleX(0); will-change: transform; }
.raf-cm-bar:hover .raf-cm-fill { background: var(--raf-accent, #a78bfa); }
.raf-cm-times { display: flex; justify-content: space-between; margin-top: -6px; font: 600 12px var(--raf-font); font-variant-numeric: tabular-nums; color: rgba(255,255,255,.55); }
.raf-compact.no-progress .raf-cm-bar, .raf-compact.no-progress .raf-cm-times { display: none; }
.raf-cm-row { display: flex; align-items: center; gap: 16px; }
.raf-cm-ctl { display: grid; place-items: center; width: 42px; height: 42px; border: 0; border-radius: 50%; background: none; color: rgba(255,255,255,.82); cursor: pointer; transition: transform .15s, color .15s; flex: 0 0 auto; }
.raf-cm-ctl:hover { color: #fff; transform: scale(1.08); }
.raf-cm-play { width: 54px; height: 54px; background: #fff; color: #000; }
.raf-cm-play:hover { color: #000; }
.raf-cm-vol { display: flex; align-items: center; gap: 8px; margin-left: auto; width: min(200px, 30%); }
.raf-compact.no-volume .raf-cm-vol { display: none; }
.raf-cm-vol input { -webkit-appearance: none; appearance: none; flex: 1; height: 4px; border-radius: 4px; cursor: pointer; background: linear-gradient(90deg, #fff var(--v, 50%), rgba(255,255,255,.2) var(--v, 50%)); }
.raf-cm-vol input::-webkit-slider-thumb { -webkit-appearance: none; width: 12px; height: 12px; border-radius: 50%; background: #fff; }
@media (max-width: 700px), (max-height: 420px) {
  .raf-cm-card { grid-template-columns: 1fr; justify-items: center; text-align: center; }
  .raf-cm-cover { width: clamp(110px, 26vh, 200px); }
  .raf-cm-main { width: 100%; }
  .raf-cm-row { justify-content: center; }
  .raf-cm-vol { margin-left: 0; }
}
.raf-cm-topbtn { flex: 0 0 auto; display: inline-grid; place-items: center; width: 40px; height: 40px; margin: 0 8px 0 4px; border: 0; border-radius: 50%;
  background: rgba(255,255,255,.07); color: var(--text-subdued, #b3b3b3); cursor: pointer; -webkit-app-region: no-drag; transition: color .15s, transform .15s, background-color .15s; }
.raf-cm-topbtn:hover { color: #fff; background: rgba(255,255,255,.12); transform: scale(1.05); }
html.raf-compact-on .raf-cm-topbtn { color: var(--raf-accent, #a78bfa); }
`);

    const fmt = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };

    const paintVol = (v) => { if (!els.vol) return; els.vol.value = String(Math.round(v * 100)); els.vol.style.setProperty("--v", v * 100 + "%"); };
    const syncVol = async () => { try { const v = Number(await pb.getVolume()); if (Number.isFinite(v)) paintVol(v); } catch {} };
    const setVol = (v) => { v = clamp(v, 0, 1); paintVol(v); pb && pb.setVolume(v); };

    const renderTrack = () => {
      const it = player.item();
      if (!root || !it) return;
      const big = R.imageUrl(it, "xlarge");
      if (big && els.cover.src !== big) { els.cover.src = big; els.bg.src = big; }
      els.title.textContent = it.name || "";
      els.artist.textContent = player.artists(it);
      els.dur.textContent = fmt(player.duration());
      const small = R.imageUrl(it, "small");
      if (small) color.fromImage(small).then((c) => root && root.style.setProperty("--cm-avg", c.average)).catch(() => {});
    };
    const paintProgress = () => {
      if (!root) return;
      const d = player.duration(), p = player.position(), s = player.state;
      els.fill.style.transition = "none";
      els.fill.style.transform = `scaleX(${d ? clamp(p / d, 0, 1) : 0})`;
      if (s && !s.isPaused && d) {
        void els.fill.offsetWidth;
        els.fill.style.transition = `transform ${Math.max(0, d - p) / (s.speed || 1)}ms linear`;
        els.fill.style.transform = "scaleX(1)";
      }
      els.cur.textContent = fmt(p);
      els.play.replaceChildren(icon(s && s.isPaused ? "play" : "pause", 24));
      root.classList.toggle("is-paused", !!(s && s.isPaused));
    };
    const applyOptions = () => {
      if (!root) return;
      root.dataset.bg = ctx.get("bg");
      root.classList.toggle("no-progress", !ctx.get("progress"));
      root.classList.toggle("no-volume", !ctx.get("volume"));
    };
    ["bg", "progress", "volume"].forEach((k) => ctx.onSetting(k, applyOptions));

    // Выгрузка интерфейса: страница (картинки, сетки карточек) и правая панель (видео, обложки)
    // размонтируются React-ом, и память под них освобождается. При выходе возвращаем как было.
    const RIGHT_PANEL = ["control-button-npv", "control-button-queue", "lyrics-button", "control-button-connect-device"];
    const unload = () => {
      try {
        const hist = R.platform.getHistory();
        const loc = hist.location || {};
        els.prevPath = (loc.pathname || "/") + (loc.search || "");
        if (els.prevPath !== "/rafferty-compact") hist.push("/rafferty-compact");
      } catch (e) { warn("компакт: страница", e); }
      els.panels = [];
      for (const id of RIGHT_PANEL) {
        const b = document.querySelector(`[data-testid="${id}"]`) || (id === "control-button-npv" ? document.querySelector('button[aria-label="Now playing view"], button[aria-label="Экран «Сейчас играет»"]') : null);
        if (b && (b.getAttribute("aria-pressed") === "true" || b.classList.contains("control-button--active") || b.getAttribute("data-active") === "true")) { b.click(); els.panels.push(id); }
      }
    };
    // Chromium не спешит отдавать освобождённое: просим аудиомодуль сбросить рабочий набор
    // Spotify — после выгрузки страницы и ещё раз, когда отработает сборщик мусора
    const trim = async () => {
      try { const r = await fetch(`${AUDIO_URL}/trim`, { cache: "no-store" }); const j = await r.json(); if (DEV) (els.trimmed = els.trimmed || []).push(j.freedMB); } catch {}
    };
    const scheduleTrim = () => {
      const a = setTimeout(trim, 2500), b = setTimeout(trim, 30000);
      unsubs.push(() => { clearTimeout(a); clearTimeout(b); });
    };
    const reload = () => {
      // Сначала панель (кнопки живут в плеере и не размонтированы), потом страница
      for (const id of els.panels || []) { const b = document.querySelector(`[data-testid="${id}"]`) || (id === "control-button-npv" ? document.querySelector('button[aria-label="Now playing view"], button[aria-label="Экран «Сейчас играет»"]') : null); if (b) b.click(); }
      try { if (els.prevPath) R.platform.getHistory().push(els.prevPath); } catch (e) { warn("компакт: возврат", e); }
    };

    const open = () => {
      if (root) return;
      els = {};
      els.bg = h("img", { class: "raf-cm-bgimg", alt: "" });
      els.cover = h("img", { class: "raf-cm-cover", alt: "" });
      els.title = h("div", { class: "raf-cm-title" });
      els.artist = h("div", { class: "raf-cm-artist" });
      els.fill = h("div", { class: "raf-cm-fill" });
      els.cur = h("span", null, "0:00");
      els.dur = h("span", null, "0:00");
      els.play = h("button", { class: "raf-cm-ctl raf-cm-play", "aria-label": "Пауза/воспроизведение", onClick: () => player.toggle() });
      els.vol = h("input", { type: "range", min: "0", max: "100", step: "1", "aria-label": "Громкость" });
      els.vol.addEventListener("input", () => setVol(Number(els.vol.value) / 100));
      els.vol.addEventListener("wheel", (e) => { e.preventDefault(); setVol(Number(els.vol.value) / 100 + (e.deltaY < 0 ? 0.05 : -0.05)); }, { passive: false });
      const bar = h("div", { class: "raf-cm-bar", onClick: (e) => { const r = e.currentTarget.getBoundingClientRect(); player.seek(((e.clientX - r.left) / r.width) * player.duration()); } }, els.fill);
      root = h("div", { class: "raf-compact", role: "dialog", "aria-label": "Компакт-режим" },
        els.bg,
        h("header", { class: "raf-cm-top" },
          h("span", { class: "raf-grow" }),
          h("button", { class: "raf-iconbtn", title: "Тексты (Ctrl+Shift+L)", "aria-label": "Тексты", onClick: () => R.lyrics && R.lyrics.open() }, icon("mic", 18)),
          h("button", { class: "raf-iconbtn", title: "Обычный режим (Esc)", "aria-label": "Выйти из компакт-режима", onClick: close }, icon("expand", 18))),
        h("div", { class: "raf-cm-card" },
          els.cover,
          h("div", { class: "raf-cm-main" },
            h("div", null, els.title, els.artist),
            bar, h("div", { class: "raf-cm-times" }, els.cur, els.dur),
            h("div", { class: "raf-cm-row" },
              h("button", { class: "raf-cm-ctl", "aria-label": "Предыдущий", onClick: () => player.prev() }, icon("prev", 22)),
              els.play,
              h("button", { class: "raf-cm-ctl", "aria-label": "Следующий", onClick: () => player.next() }, icon("next", 22)),
              h("div", { class: "raf-cm-vol" }, icon("volume", 16), els.vol)))));
      const fwd = typeof findForwardButton === "function" && findForwardButton();
      if (fwd) root.style.setProperty("--ly-top-left", Math.round(fwd.getBoundingClientRect().right + 14) + "px");
      document.body.append(root);
      document.documentElement.classList.add("raf-compact-on");
      // Скрытый интерфейс не рисуется (content-visibility), а ещё: не следим за DOM и
      // останавливаем видео-обложки Canvas — они декодируются даже когда их не видно
      R.pauseWatch(true);
      els.videos = [...document.querySelectorAll("video")].filter((v) => !v.paused);
      els.videos.forEach((v) => { try { v.pause(); } catch {} });
      if (ctx.get("lite")) { unload(); scheduleTrim(); }
      applyOptions();
      renderTrack();
      paintProgress();
      syncVol();
      unsubs.push(player.on("songchange", () => { renderTrack(); paintProgress(); }), player.on("update", paintProgress));
      const tick = setInterval(() => { if (root && player.state && !player.state.isPaused) els.cur.textContent = fmt(player.position()); }, 1000);
      unsubs.push(() => clearInterval(tick));
      requestAnimationFrame(() => root && root.classList.add("raf-in"));
    };
    function close() {
      if (!root) return;
      const el = root;
      root = null;
      unsubs.splice(0).forEach((f) => f());
      document.documentElement.classList.remove("raf-compact-on");
      R.pauseWatch(false);
      reload();
      (els.videos || []).forEach((v) => { if (v.isConnected) v.play().catch(() => {}); });
      el.classList.remove("raf-in");
      setTimeout(() => el.remove(), 260);
    }
    const toggle = () => (root ? close() : open());
    R.compact = { open, close, toggle, isOpen: () => !!root };
    ctx.onStop(() => { close(); delete R.compact; });
    ctx.hotkey("ctrl+shift+m", toggle, "Компакт-режим");

    // Клавиши внутри компакт-режима (не мешают полям ввода и окнам Rafferty поверх)
    ctx.listen(window, "keydown", (e) => {
      if (!root || e.ctrlKey || e.altKey || e.metaKey || document.querySelector(".raf-lyrics, #raf-hub")) return;
      const k = e.key;
      const act = { " ": () => player.toggle(), Escape: close, ArrowLeft: () => player.seek(player.position() - 5000), ArrowRight: () => player.seek(player.position() + 5000),
        ArrowUp: () => setVol(Number(els.vol.value) / 100 + 0.05), ArrowDown: () => setVol(Number(els.vol.value) / 100 - 0.05) }[k];
      if (!act) return;
      e.preventDefault(); e.stopPropagation();
      act();
    }, true);

    // Кнопка в верхней панели, слева от аватарки — как родные круглые кнопки Spotify
    const btn = h("button", { class: "raf-cm-topbtn", "aria-label": "Компакт-режим", title: "Компакт-режим (Ctrl+Shift+M)", onClick: toggle }, icon("mini", 20));
    const mount = () => {
      if (!ctx.get("button")) return btn.remove();
      const avatar = document.querySelector('[data-testid="user-widget-link"]');
      if (!avatar) return;
      // Поднимаемся до элемента, который лежит в одном ряду с другими кнопками панели
      let item = avatar;
      while (item.parentElement && item.parentElement.children.length < 2 && item.parentElement !== document.body) item = item.parentElement;
      if (item.previousElementSibling !== btn) item.before(btn);
    };
    ctx.watch('[data-testid="user-widget-link"]', mount);
    ctx.onSetting("button", mount);
    ctx.onStop(() => btn.remove());

    // Замер нагрузки: 10 с обычный режим, 10 с компакт. Процессор Spotify снимает снаружи PowerShell
    // Замер памяти: обычный режим → компакт без выгрузки → обычный → компакт с выгрузкой.
    // Память процессов снимает снаружи PowerShell по меткам времени из отчёта.
    if (DEV) R.devTests.compactMem = async () => {
      const snap = (name) => ({ name, t: Date.now(), heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null, nodes: document.getElementsByTagName("*").length, imgs: document.images.length, path: (R.platform.getHistory().location || {}).pathname });
      const out = [];
      const lite = ctx.get("lite");
      R.platform.getHistory().push("/");
      await sleep(12000); out.push(snap("normal"));
      ctx.set("lite", false); open(); await sleep(20000); out.push(snap("compact"));
      close(); await sleep(12000); out.push(snap("back"));
      ctx.set("lite", true); open(); await sleep(8000); out.push(snap("liteTrim1")); await sleep(27000); out.push(snap("compactLite"));
      const npv = document.querySelector('[data-testid="control-button-npv"]');
      out.push({ panelsClosed: els.panels, trimmed: els.trimmed, rightButtons: [...document.querySelectorAll('[data-testid="now-playing-bar"] button, footer button')].slice(-12).map((b) => `${b.getAttribute("data-testid") || "-"}|${b.getAttribute("aria-label")}|${b.getAttribute("aria-pressed")}|${b.className.slice(0, 40)}`) });
      close(); await sleep(3000); out.push(snap("restored"));
      ctx.set("lite", lite);
      return out;
    };
    if (DEV) R.devTests.compact = async () => {
      open(); await sleep(600);
      const r = { open: !!root, title: root && els.title.textContent, hiddenMain: getComputedStyle(document.querySelector("body > div:not(.raf-compact)") || document.body).contentVisibility, btn: btn.isConnected };
      close(); await sleep(300);
      r.closed = !document.documentElement.classList.contains("raf-compact-on");
      return r;
    };
  },
});
