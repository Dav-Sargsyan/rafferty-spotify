// Текст поверх окон: строка песни видна над браузером, игрой в окне, чем угодно.
// Рисует аудиомодуль (tools/audio/Overlay.cs), страница только присылает текст и место в песне.

// Кнопка в панели плеера. Живёт отдельно от плагина: нажали, когда он выключен, — включится сам.
const overlayBtn = h("button", { class: "raf-np-btn raf-ov-btn", onClick: async () => {
  if (R.overlay) R.overlay.toggle();
  else { settings.set("p:overlay:shown", true); await plugins.setEnabled("overlay", true); }
  paintOverlayBtn();
  if (R.overlay && R.overlay.shown() && !(await link.quiet("/status"))) return R.toast("Модуль Rafferty не отвечает, а текст рисует он. Перезапустите Spotify", { kind: "err" });
  R.toast(R.overlay && R.overlay.shown() ? "Текст поверх окон включён" : "Текст поверх окон скрыт");
}, onContextmenu: (e) => { e.preventDefault(); hub.selectPlugin("overlay"); } }, icon("screen", 18));
const paintOverlayBtn = () => {
  const on = !!(R.overlay && R.overlay.shown());
  overlayBtn.classList.toggle("is-on", on);
  overlayBtn.setAttribute("aria-pressed", String(on));
  overlayBtn.setAttribute("aria-label", "Текст поверх окон");
  overlayBtn.title = `Текст поверх окон: ${on ? "включён" : "выключен"}. Правый клик — настройки`;
};
// Рядом с кнопкой текстов. Встаём после родного микрофона: место перед ним занимает она
watch('[data-testid="control-button-queue"]', (q) => {
  const mic = document.querySelector('[data-testid="lyrics-button"]'), at = mic || q;
  if (at.nextElementSibling !== overlayBtn) at.after(overlayBtn);
});
plugins.on("change", paintOverlayBtn);
paintOverlayBtn();

plugins.define({
  id: "overlay",
  name: "Текст поверх окон",
  category: "look",
  icon: "screen",
  enabledByDefault: false,
  tags: ["тексты", "оверлей", "игра", "караоке"],
  description: "Строка песни и плашка с обложкой висят поверх других окон и не мешают мыши. В играх видна, если игра идёт в окне или в окне без рамки.",
  settings: [
    { key: "pill", type: "toggle", label: "Плашка с песней вверху экрана", default: true, hint: "Обложка, название и полоски звука, как в сценах текстов" },
    { key: "pillAt", type: "select", label: "Где плашка", default: "center", options: [{ value: "left", label: "Слева" }, { value: "center", label: "По центру" }, { value: "right", label: "Справа" }] },
    { key: "lines", type: "toggle", label: "Строки песни", default: true, hint: "Выключите, если нужна только плашка" },
    { key: "size", type: "slider", label: "Размер", min: 18, max: 80, step: 2, default: 34, format: (v) => v + "" },
    { key: "color", type: "color", label: "Цвет строки", default: "#ffffff" },
    { key: "next", type: "toggle", label: "Показывать следующую строку", default: true },
    { key: "sub", type: "toggle", label: "Показывать перевод под строкой", default: true, hint: "Если перевод или произношение включены в «Текстах на весь экран»" },
    { key: "plate", type: "toggle", label: "Тёмная подложка", default: false, hint: "Когда за текстом пёстрая картинка" },
    { key: "paused", type: "toggle", label: "Прятать на паузе", default: true },
    { key: "inspotify", type: "toggle", label: "Прятать, пока открыт Spotify", default: false },
  ],

  start(ctx) {
    const KEYS = ["pill", "pillAt", "lines", "size", "color", "next", "sub", "plate", "paused", "inspotify"];
    const st = { online: null, moving: false, lines: 0 };
    let shown = ctx.get("shown") !== false, run = 0, chain = Promise.resolve(), paint = () => {};
    // Запросы идут строго по очереди: место в песне не должно обогнать её текст
    const send = (path, body) => (chain = chain.then(async () => {
      try { const j = await link.call(path, body); st.online = typeof j.overlay === "boolean"; st.moving = !!j.moving; } catch { st.online = false; }
      paint();
    }));
    const style = () => send("/overlay/set?" + link.query({ on: shown, ...Object.fromEntries(KEYS.map((k) => [k, k === "color" ? String(ctx.get(k)).slice(1) : ctx.get(k)])) }));
    const sync = () => {
      const s = player.state;
      if (!shown || !s) return;
      const off = settings.get("p:lyrics:offset", 0);
      send(`/overlay/sync?pos=${Math.round(player.position() + off)}&play=${s.isPaused || s.isBuffering ? 0 : 1}&rate=${s.speed || 1}`);
    };
    const song = async () => {
      const my = ++run, item = player.item();
      st.lines = 0;
      if (!shown) return;
      send("/overlay/song?title=", "");
      if (!item || player.isAd(player.state)) return;
      const res = await getLyrics(item, player.duration()).catch(() => null);
      if (my !== run || !res || !res.synced) return paint();
      const push = (sub) => {
        st.lines = res.synced.length;
        send("/overlay/song?title=" + encodeURIComponent(`${item.name} — ${player.artists(item)}`), res.synced.map((l, i) => `${Math.round(l.t)}\t${(l.text || "").replace(/\s+/g, " ")}\t${((sub && sub[i]) || "").replace(/\s+/g, " ")}`).join("\n"));
        sync();
      };
      push(null);
      const sub = lyrics.extra && ctx.get("sub") ? await lyrics.extra(item, res).catch(() => null) : null;
      if (sub && my === run) push(sub);
    };
    // Плашка: всё, что ей нужно, отправляем один раз на песню, дальше модуль рисует её сам
    let pillRun = 0;
    const cover64 = async (url) => {
      const img = new Image();
      img.crossOrigin = "anonymous"; img.src = url;
      await img.decode();
      const c = h("canvas", { width: 160, height: 160 });
      c.getContext("2d").drawImage(img, 0, 0, 160, 160);
      return c.toDataURL("image/jpeg", 0.9).split(",")[1];
    };
    const pill = async () => {
      const my = ++pillRun, item = player.item();
      if (!shown || !ctx.get("pill")) return;
      if (!item || player.isAd(player.state)) return send("/overlay/pill", "\n\n\n");
      const url = R.imageUrl(item, "large") || R.imageUrl(item, "small"), one = (t) => String(t || "").replace(/\s+/g, " ");
      const [art, a] = await Promise.all([url ? cover64(url).catch(() => "") : "", getAnalysis(item).catch(() => null)]);
      if (my !== pillRun) return;
      let lv = "";
      if (a) { const v = songLevels(a); for (let i = 0; i < v[0].length; i++) for (let k = 0; k < 5; k++) lv += Math.round(v[k][i] * 9); }
      send("/overlay/pill", [one(item.name), one(player.artists(item)), art, lv].join("\n"));
      sync();
    };
    ctx.on(player, "songchange", pill);
    ctx.onSetting("pill", pill);
    const all = () => { style(); pill(); song(); };
    const show = (on) => { shown = on; ctx.set("shown", on); all(); paintOverlayBtn(); };

    ctx.on(player, "songchange", song);
    ctx.on(player, "update", sync);
    KEYS.forEach((k) => ctx.onSetting(k, style));
    ctx.onSetting("sub", song);
    ctx.onStop(settings.on("p:lyrics:offset", sync));
    ctx.on(lyrics.events, "extra", song);
    ctx.onStop(link.listen((e) => { if (e === "online") all(); else if (e === "overlay:placed") { st.moving = false; paint(); R.toast("Запомнил место текста"); } }));
    ctx.onStop(() => { run++; send("/overlay/set?on=0"); });
    ctx.hotkey("ctrl+shift+o", () => { show(!shown); R.toast(shown ? "Текст поверх окон включён" : "Текст поверх окон скрыт"); }, "Текст поверх окон");
    R.overlay = { toggle: () => { show(!shown); return shown; }, shown: () => shown };
    paintOverlayBtn();
    ctx.onStop(() => { delete R.overlay; paintOverlayBtn(); });
    all();

    this.panel = () => {
      const note = h("p", { class: "raf-muted" });
      const move = ui.button("Передвинуть", () => send("/overlay/move?on=" + (st.moving ? 0 : 1)), { kind: "primary" });
      const box = h("div", { class: "raf-stack" },
        h("div", { class: "raf-row" }, move, ui.button("Вернуть на место", () => send("/overlay/reset")), ui.button(shown ? "Скрыть текст" : "Показать текст", (e) => { show(!shown); e.currentTarget.textContent = shown ? "Скрыть текст" : "Показать текст"; })), note);
      paint = () => {
        if (!box.isConnected && note.textContent) return;
        move.textContent = st.moving ? "Готово" : "Передвинуть";
        note.textContent = st.online === false ? "Звуковой модуль Rafferty не отвечает, текст рисует он. Перезапустите Spotify или переустановите Rafferty."
          : st.moving ? "Перетащите текст мышью. Когда место понравится, нажмите на нём правой кнопкой."
          : !shown ? "Текст скрыт. Показать его можно здесь или сочетанием Ctrl+Shift+O."
          : player.item() && !st.lines && ctx.get("lines") ? "Для этой песни нет текста со временем, поэтому на экране пусто." : "Над игрой в полноэкранном режиме Windows ничего показать не даёт. Переключите её в «Окно без рамки».";
      };
      paint();
      return box;
    };
    ctx.onStop(() => { this.panel = null; paint = () => {}; });
    if (DEV) R.devTests.overlay = async () => { await chain; return { ...st, shown, status: await link.quiet("/status") }; };
  },
});
