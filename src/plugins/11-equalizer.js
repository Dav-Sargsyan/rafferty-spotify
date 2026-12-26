// Эквалайзер: 10 полос, усилитель баса, реверберация и 8D.
// Звук Spotify обрабатывает аудиомодуль (тот же, что у Sound Booster). Пока эквалайзер
// выключен или всё на нуле, модуль звук не трогает вообще.

const EQ_FREQ = ["31", "62", "125", "250", "500", "1к", "2к", "4к", "8к", "16к"];
const EQ_PRESETS = [
  ["Ровно", [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
  ["Бас", [6, 5, 4, 2, 0, 0, 0, 0, 0, 0]],
  ["Хип-хоп", [5, 4, 1, 3, -1, -1, 1, -1, 2, 3]],
  ["Электроника", [4, 3, 1, 0, -2, 2, 1, 1, 4, 4]],
  ["Рок", [4, 3, -2, -3, -1, 2, 4, 5, 5, 5]],
  ["Поп", [-1, 1, 3, 4, 3, 0, -1, -1, -1, -1]],
  ["Вокал", [-2, -3, -2, 1, 3, 4, 4, 3, 1, 0]],
  ["Акустика", [3, 3, 2, 1, 2, 2, 3, 3, 2, 1]],
  ["Ночью тихо", [-3, -2, 0, 1, 2, 2, 1, 0, -2, -4]],
  ["Наушники", [3, 2, 0, -1, -1, 0, 1, 2, 3, 2]],
];

plugins.define({
  id: "equalizer",
  name: "Эквалайзер",
  category: "sound",
  core: true,
  icon: "volume",
  tags: ["эквалайзер", "eq", "бас", "8d", "реверб"],
  description: "Десять полос, готовые пресеты, усиление баса, реверберация и 8D-звук. Для колонок и наушников настройки могут быть разными.",
  settings: [],

  start(ctx) {
    const st = { online: null };
    const val = () => ({
      on: ctx.get("on") ?? false,
      bands: ctx.get("bands") || EQ_PRESETS[0][1].slice(),
      bass: ctx.get("bass") ?? 0,
      rev: ctx.get("rev") ?? 0,
      d8: ctx.get("d8") ?? false,
      d8s: ctx.get("d8s") ?? 0.08,
      preset: ctx.get("preset") ?? "Ровно",
    });

    let sendT = 0;
    const send = () => {
      clearTimeout(sendT);
      sendT = setTimeout(async () => {
        const v = val();
        const q = `b=${v.bands.map((x) => x.toFixed(1)).join(",")}&bass=${v.bass}&rev=${v.rev}&d8=${v.d8 ? 1 : 0}&d8s=${v.d8s}&on=${v.on ? 1 : 0}`;
        try { const r = await fetch(`${AUDIO_URL}/eq?${q}`, { cache: "no-store" }); st.online = !!(await r.json()).ok; }
        catch { st.online = false; }
        paintStatus();
      }, 60);
    };
    const KEYS = ["on", "bands", "bass", "rev", "d8", "d8s", "preset"];
    const patch = (p) => { for (const k in p) ctx.set(k, p[k]); keep(); send(); };

    // У колонок и наушников свои настройки: сменилось устройство — вернули то, что было на нём.
    // На новом устройстве начинаем с того, что играет сейчас.
    let dev = null;
    const keep = () => { if (dev && dev.id && ctx.get("byDevice") !== false) { const v = val(); ctx.set("devices", { ...(ctx.get("devices") || {}), [dev.id]: Object.fromEntries(KEYS.map((k) => [k, v[k]])) }); } };
    const follow = async () => {
      const j = await link.quiet("/status");
      if (!j || !j.device || !j.device.id || (dev && dev.id === j.device.id)) return;
      dev = j.device;
      const own = ctx.get("byDevice") !== false && (ctx.get("devices") || {})[dev.id];
      if (own) { for (const k of KEYS) if (k in own) ctx.set(k, own[k]); send(); } else keep();
      if (panelEl && panelEl.isConnected) panelEl.replaceWith(this.panel());
    };
    let panelEl = null;
    ctx.onStop(link.listen((e) => { if (e === "online") send(); if (e === "online" || e === "device") follow(); }));

    // Модуль помнит настройки сам, но после обновления Rafferty сверяемся
    send();
    ctx.listen(window, "focus", () => { if (val().on && st.online === false) send(); });
    ctx.onStop(() => { clearTimeout(sendT); fetch(`${AUDIO_URL}/eq?on=0`).catch(() => {}); });

    let statusEl = null;
    const paintStatus = () => {
      if (!statusEl || !statusEl.isConnected) return;
      const v = val();
      statusEl.className = "raf-eq-status" + (st.online === false ? " is-bad" : "");
      statusEl.textContent = st.online === false
        ? "Звуковой модуль Rafferty не отвечает, эквалайзер не слышно. Если не заработает после перезагрузки, переустановите Rafferty."
        : v.on ? "Эквалайзер включён" : "Выключен: звук идёт как есть";
    };

    ctx.css(`
.raf-eq { display: grid; gap: 18px; }
.raf-eq-top { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.raf-eq-status { font: 500 12px/1.4 var(--raf-font); color: rgba(255,255,255,.6); }
.raf-eq-status.is-bad { color: #ffb4b4; }
.raf-eq-presets { display: flex; flex-wrap: wrap; gap: 6px; }
.raf-eq-presets .raf-btn { padding: 6px 12px; }
.raf-eq-presets .raf-btn.is-active { background: var(--raf-accent, #a78bfa); color: var(--raf-on-accent, #000); }
.raf-eq-bands { display: grid; grid-template-columns: repeat(10, 1fr); gap: 6px; padding: 16px 12px 10px; border-radius: 14px; background: rgba(255,255,255,.04); }
.raf-eq.is-off .raf-eq-bands, .raf-eq.is-off .raf-eq-fx { opacity: .45; }
.raf-eq-band { display: flex; flex-direction: column; align-items: center; gap: 8px; }
.raf-eq-db { font: 700 11px var(--raf-font); color: rgba(255,255,255,.75); font-variant-numeric: tabular-nums; min-height: 14px; }
.raf-eq-band input { -webkit-appearance: none; appearance: none; writing-mode: vertical-lr; direction: rtl; width: 6px; height: 150px; border-radius: 6px; cursor: pointer;
  background: linear-gradient(to top, rgba(255,255,255,.15) 0 var(--lo), var(--raf-accent, #a78bfa) var(--lo) var(--hi), rgba(255,255,255,.15) var(--hi)); }
.raf-eq-band input::-webkit-slider-thumb { -webkit-appearance: none; width: 16px; height: 16px; border-radius: 50%; background: #fff; box-shadow: 0 0 0 4px rgba(var(--raf-accent-rgb,167,139,250),.25); }
.raf-eq-hz { font: 600 11px var(--raf-font); color: rgba(255,255,255,.5); }
.raf-eq-fx { display: grid; gap: 4px; }
`);

    this.panel = () => {
      const v = val();
      const root = (panelEl = h("div", { class: "raf-eq" + (v.on ? "" : " is-off") }));
      statusEl = h("div", { class: "raf-eq-status" });
      const presetBtns = EQ_PRESETS.map(([name, bands]) => {
        const b = ui.button(name, () => { patch({ bands: bands.slice(), preset: name, on: true }); rerender(); });
        if (bands.every((x, i) => x === v.bands[i])) b.classList.add("is-active");
        return b;
      });
      const bands = v.bands.map((db, i) => {
        const out = h("div", { class: "raf-eq-db" });
        const input = h("input", { type: "range", min: -12, max: 12, step: 0.5, value: db, "aria-label": EQ_FREQ[i] + " Гц" });
        const paint = () => {
          const x = +input.value, mid = 50, pos = ((x + 12) / 24) * 100;
          input.style.setProperty("--lo", Math.min(mid, pos) + "%");
          input.style.setProperty("--hi", Math.max(mid, pos) + "%");
          out.textContent = (x > 0 ? "+" : "") + x;
        };
        paint();
        input.addEventListener("input", () => {
          paint();
          const b = val().bands.slice(); b[i] = +input.value;
          patch({ bands: b, preset: "Свой", on: true });
          presetBtns.forEach((p) => p.classList.remove("is-active"));
          root.classList.remove("is-off");
        });
        input.addEventListener("dblclick", () => { input.value = 0; input.dispatchEvent(new Event("input")); });
        return h("div", { class: "raf-eq-band" }, out, input, h("div", { class: "raf-eq-hz" }, EQ_FREQ[i]));
      });
      const row = (label, hint, control) => h("div", { class: "raf-setting" },
        h("div", { class: "raf-setting-text" }, h("div", { class: "raf-setting-label" }, label), hint ? h("div", { class: "raf-setting-hint" }, hint) : null), control);
      const rerender = () => { if (root.isConnected) root.replaceWith(this.panel()); };

      root.append(
        h("div", { class: "raf-eq-top" },
          h("div", null, h("div", { class: "raf-setting-label" }, "Эквалайзер"), statusEl),
          ui.toggle(v.on, (on) => { patch({ on }); root.classList.toggle("is-off", !on); paintStatus(); }, "Эквалайзер")),
        h("div", { class: "raf-eq-presets" }, presetBtns),
        h("div", { class: "raf-eq-bands" }, bands),
        h("div", { class: "raf-setting-hint" }, "Двойной клик по ползунку — вернуть в ноль. Сильный подъём не хрипит: на выходе стоит ограничитель."),
        h("div", { class: "raf-eq-fx" },
          row("Усилитель баса", "Мягкий подъём ниже 90 Гц", ui.slider({ min: 0, max: 12, step: 0.5, value: v.bass, format: (x) => (x ? "+" + x + " дБ" : "выкл"), onInput: (x) => patch({ bass: x, on: true }) })),
          row("Реверберация", "Звук как в зале", ui.slider({ min: 0, max: 100, step: 5, value: Math.round(v.rev * 100), format: (x) => (x ? x + "%" : "выкл"), onInput: (x) => patch({ rev: x / 100, on: true }) })),
          row("8D-звук", "Звук медленно ходит вокруг головы. Слушать в наушниках", ui.toggle(v.d8, (d8) => patch({ d8, on: true }), "8D")),
          row("Скорость 8D", null, ui.slider({ min: 2, max: 30, step: 1, value: Math.round(v.d8s * 100), format: (x) => (x / 100).toFixed(2) + " Гц", onInput: (x) => patch({ d8s: x / 100 }) }))),
        h("div", { class: "raf-eq-fx" }, row("Свои настройки для каждого устройства", dev && dev.name ? `Сейчас: ${dev.name}` : "Колонки и наушники запоминаются отдельно", ui.toggle(ctx.get("byDevice") !== false, (on) => { ctx.set("byDevice", on); keep(); }, "Свои настройки для каждого устройства")),
          row("Звук под наушники", "Выправить звук по замерам вашей модели", ui.button("Выбрать модель", () => hub.selectPlugin("headphones")))),
        h("div", { class: "raf-row" }, ui.button("Сбросить всё", () => { patch({ bands: EQ_PRESETS[0][1].slice(), preset: "Ровно", bass: 0, rev: 0, d8: false }); rerender(); })));
      paintStatus();
      return root;
    };

    const eqBtn = h("button", { class: "raf-np-btn raf-eq-btn", "aria-label": "Эквалайзер включён", title: "Эквалайзер включён (Ctrl+Shift+E)", onClick: () => hub.open("sound") }, icon("eq", 18));
    const mountEq = () => {
      const rep = document.querySelector('[data-testid="control-button-repeat"]');
      if (!rep || !val().on) return eqBtn.remove();
      if (rep.nextElementSibling !== eqBtn) rep.after(eqBtn);
    };
    ctx.watch('[data-testid="control-button-repeat"]', mountEq);
    ctx.onSetting("on", mountEq);
    ctx.onStop(() => eqBtn.remove());

    ctx.hotkey("ctrl+shift+e", () => hub.open("sound"), "Эквалайзер");
    R.eq = { set: patch, get: val };
  },
});
