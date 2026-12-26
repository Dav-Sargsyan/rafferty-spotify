// Плашка с песней поверх окон: обложка, название и полоски звука, под мышью — кнопки.
// Рисует её аудиомодуль (Pill в tools/audio/Overlay.cs). Страница один раз на песню присылает
// обложку и громкость полосок, дальше модуль двигает их сам.

// Кнопка в панели плеера, рядом с «Текстом поверх окон». Работает и при выключенном плагине
const pillBtn = h("button", { class: "raf-np-btn raf-pill-btn", onClick: async () => {
  if (R.pill) R.pill.toggle();
  else { settings.set("p:pill:shown", true); await plugins.setEnabled("pill", true); }
  paintPillBtn();
  if (R.pill && R.pill.shown() && !(await link.quiet("/status"))) return R.toast("Модуль Rafferty не отвечает, а плашку рисует он. Перезапустите Spotify", { kind: "err" });
  R.toast(R.pill && R.pill.shown() ? "Плашка с песней включена" : "Плашка с песней скрыта");
}, onContextmenu: (e) => { e.preventDefault(); hub.selectPlugin("pill"); } }, icon("pill", 18));
const paintPillBtn = () => {
  const on = !!(R.pill && R.pill.shown());
  pillBtn.classList.toggle("is-on", on);
  pillBtn.setAttribute("aria-pressed", String(on));
  pillBtn.setAttribute("aria-label", "Плашка с песней");
  pillBtn.title = `Плашка с песней поверх окон: ${on ? "включена" : "выключена"}. Правый клик — настройки`;
};
watch('[data-testid="control-button-queue"]', () => { if (overlayBtn.isConnected && overlayBtn.nextElementSibling !== pillBtn) overlayBtn.after(pillBtn); });
plugins.on("change", paintPillBtn);
paintPillBtn();

// Окна модуля рисует Windows, цветных смайликов там нет: они выходят чёрно-белыми и налезают друг на друга
const plainText = (t) => { const s = String(t || "").replace(/\s+/g, " ").trim(); return s.replace(/(?![©®™])\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\uFE0F\u200D\u20E3]/gu, "").replace(/\s+/g, " ").trim() || s; };

plugins.define({
  id: "pill",
  name: "Плашка с песней",
  category: "look",
  core: true,
  icon: "pill",
  tags: ["оверлей", "игра", "остров", "пауза"],
  description: "Вверху экрана поверх всех окон видно, что играет. Наведите мышь, и появятся кнопки: назад, пауза, вперёд. В играх видна, если игра идёт в окне или в окне без рамки.",
  settings: [
    { key: "at", type: "select", label: "Где показывать", default: "center", options: [{ value: "left", label: "Слева" }, { value: "center", label: "По центру" }, { value: "right", label: "Справа" }] },
    { key: "buttons", type: "toggle", label: "Кнопки при наведении", default: true, hint: "Если выключить, щелчки проходят сквозь плашку в окно под ней" },
    { key: "paused", type: "toggle", label: "Прятать на паузе", default: false },
    { key: "inspotify", type: "toggle", label: "Прятать, пока открыт Spotify", default: false },
  ],

  start(ctx) {
    const KEYS = ["at", "buttons", "paused", "inspotify"];
    let shown = plugins.coreShown(ctx), run = 0, chain = Promise.resolve(), online = null, paint = () => {};
    const send = (path, body) => (chain = chain.then(async () => {
      try { online = typeof (await link.call(path, body)).pill === "boolean"; } catch { online = false; }
      paint();
    }));
    const style = () => send("/pill/set?" + link.query({ on: shown, ...Object.fromEntries(KEYS.map((k) => [k, ctx.get(k)])) }));
    const sync = () => {
      const s = player.state;
      if (shown && s) send(`/pill/sync?pos=${Math.round(player.position())}&play=${s.isPaused ? 0 : 1}&load=${s.isBuffering ? 1 : 0}&rate=${s.speed || 1}`);
    };
    const cover64 = async (url) => {
      const img = new Image();
      img.crossOrigin = "anonymous"; img.src = url;
      await img.decode();
      const c = h("canvas", { width: 160, height: 160 });
      c.getContext("2d").drawImage(img, 0, 0, 160, 160);
      return c.toDataURL("image/jpeg", 0.9).split(",")[1];
    };
    const song = async () => {
      const my = ++run, item = player.item();
      if (!shown) return;
      if (!item || player.isAd(player.state)) return send("/pill/song", "\n\n\n");
      const url = R.imageUrl(item, "large") || R.imageUrl(item, "small"), one = plainText;
      const [art, a] = await Promise.all([url ? cover64(url).catch(() => "") : "", getAnalysis(item).catch(() => null)]);
      if (my !== run) return;
      let lv = "";
      if (a) { const v = songLevels(a); for (let i = 0; i < v[0].length; i++) for (let k = 0; k < 5; k++) lv += Math.round(v[k][i] * 9); }
      send("/pill/song", [one(item.name), one(player.artists(item)), art, lv].join("\n"));
      sync();
    };
    const all = () => { style(); song(); };
    const show = (on) => { shown = on; ctx.set("shown", on); all(); paintPillBtn(); };

    ctx.on(player, "songchange", song);
    ctx.on(player, "update", sync);
    KEYS.forEach((k) => ctx.onSetting(k, style));
    const DO = { prev: () => player.prev(), play: (v) => player.setPlaying(v === "1"), next: () => player.next() };
    ctx.onStop(link.listen((e) => {
      if (e === "online") return all();
      const m = /^pill:(\w+?)(?::(\d))?$/.exec(e);
      if (m && DO[m[1]]) { DO[m[1]](m[2]); if (m[1] === "play") setTimeout(sync, 1300); }
    }));
    ctx.onStop(() => { run++; send("/pill/set?on=0"); });
    R.pill = { toggle: () => { show(!shown); return shown; }, shown: () => shown };
    ctx.onStop(() => { delete R.pill; paintPillBtn(); });
    paintPillBtn();
    all();

    this.panel = () => {
      const note = h("p", { class: "raf-muted" });
      const btn = ui.button(shown ? "Скрыть плашку" : "Показать плашку", () => { show(!shown); btn.textContent = shown ? "Скрыть плашку" : "Показать плашку"; }, { kind: "primary" });
      const box = h("div", { class: "raf-stack" }, h("div", { class: "raf-row" }, btn), note);
      paint = () => {
        note.textContent = online === false ? "Звуковой модуль Rafferty не отвечает, плашку рисует он. Перезапустите Spotify или переустановите Rafferty."
          : "Быстрее всего включать её кнопкой в плеере, рядом с «Текстом поверх окон».";
      };
      paint();
      return box;
    };
    ctx.onStop(() => { this.panel = null; paint = () => {}; });
  },
});
