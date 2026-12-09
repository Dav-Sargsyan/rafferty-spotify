// Sound Booster: громкость Spotify до 400%.
// Spotify играет звук нативным движком, мимо страницы, поэтому усиливает его отдельный
// аудиомодуль (tools/audio, rafferty-audio.exe): берёт звук только Spotify, усиливает,
// пропускает через ограничитель и отдаёт на колонки. Плагин — его пульт управления.

const AUDIO_URL = "http://127.0.0.1:47801";

plugins.define({
  id: "sound-booster",
  name: "Sound Booster",
  category: "sound",
  icon: "volume",
  tags: ["громкость", "усилитель", "boost"],
  description: "Громкость выше 100%, до 400%, как Sound Booster в браузере. Включается сразу, без «звука из банки»: ограничитель не даёт хрипеть. Кнопка «%» рядом с громкостью, колесо мыши, Ctrl+Alt+↑/↓. Работает через аудиомодуль Rafferty.",
  settings: [
    { key: "boost", type: "slider", label: "Усиление", min: 100, max: 400, step: 10, default: 100, format: (v) => v + "%" },
  ],

  start(ctx) {
    const st = { online: null, active: false, error: "", pct: ctx.get("boost") };
    const listeners = new Set();
    const notify = () => listeners.forEach((f) => f());

    const call = async (path) => {
      try {
        const r = await fetch(AUDIO_URL + path, { cache: "no-store" });
        const j = await r.json();
        st.online = !!j.ok;
        st.active = !!j.active;
        st.error = j.error || "";
      } catch {
        st.online = false;
        st.active = false;
      }
      notify();
    };

    let sendT = 0;
    const send = (pct) => {
      clearTimeout(sendT);
      sendT = setTimeout(() => call(`/boost?v=${pct}`), 40);
    };

    const set = (pct, { toast = false } = {}) => {
      pct = clamp(Math.round(pct / 10) * 10, 100, 400);
      st.pct = pct;
      ctx.set("boost", pct);
      send(pct);
      notify();
      if (toast) R.toast(`Громкость ${pct}%`, { ms: 1200 });
    };
    ctx.onSetting("boost", (v) => { if (v !== st.pct) { st.pct = v; send(v); notify(); } });

    // ----- кнопка у громкости -----
    ctx.css(`
.raf-boost-chip { height: 24px; min-width: 46px; padding: 0 8px; margin-right: 6px; border-radius: 999px; border: 1px solid rgba(255,255,255,.14);
  background: transparent; color: rgba(255,255,255,.7); font: 700 11px/22px var(--raf-font); letter-spacing: .02em; cursor: pointer;
  transition: background-color .15s, color .15s, border-color .15s; flex: 0 0 auto; }
.raf-boost-chip:hover { color: #fff; border-color: rgba(255,255,255,.35); }
.raf-boost-chip.is-on { color: var(--raf-on-accent, #000); background: var(--raf-accent, #a78bfa); border-color: transparent; box-shadow: 0 0 12px rgba(var(--raf-accent-rgb, 167,139,250), .45); }
.raf-boost-chip.is-off-line { color: #ffb4b4; border-color: rgba(255,84,112,.6); background: rgba(255,84,112,.12); }
.raf-boost-pop { width: 280px; display: grid; gap: 12px; }
.raf-boost-head { display: flex; align-items: baseline; justify-content: space-between; }
.raf-boost-title { font: 700 14px var(--raf-font); color: #fff; }
.raf-boost-value { font: 800 26px var(--raf-font); color: var(--raf-accent, #a78bfa); font-variant-numeric: tabular-nums; }
.raf-boost-presets { display: flex; gap: 6px; }
.raf-boost-presets .raf-btn { flex: 1; padding: 6px 0; justify-content: center; }
.raf-boost-presets .raf-btn.is-active { background: #fff; color: #000; }
.raf-boost-status { font: 500 12px/1.4 var(--raf-font); color: rgba(255,255,255,.6); }
.raf-boost-status.is-bad { color: #ffb4b4; }
.raf-boost-status code { font: 600 12px ui-monospace, Consolas, monospace; color: #fff; background: rgba(255,255,255,.08); padding: 1px 5px; border-radius: 4px; }
`);

    const chip = h("button", { class: "raf-boost-chip", "aria-label": "Sound Booster", title: "Sound Booster: громкость выше 100% (колесо мыши меняет)" });
    const paintChip = () => {
      chip.textContent = st.pct + "%";
      chip.classList.toggle("is-on", st.pct > 100 && st.online !== false);
      chip.classList.toggle("is-off-line", st.pct > 100 && st.online === false);
    };
    listeners.add(paintChip);
    paintChip();

    chip.addEventListener("click", () => (ui._pop && ui._pop.pop.classList.contains("raf-boost-wrap") ? ui.closePopover() : openPop()));
    chip.addEventListener("wheel", (e) => { e.preventDefault(); set(st.pct + (e.deltaY < 0 ? 10 : -10)); }, { passive: false });

    const statusText = () => {
      if (st.online === false) return ["bad", "Аудиомодуль не отвечает. Он запускается сам вместе с Windows и после установки; жду, проверяю каждые 2 секунды. Если не появится — переустановите Rafferty."];
      if (st.error && st.pct > 100) return ["bad", "Модуль: " + st.error];
      if (st.pct <= 100) return ["", "Обычная громкость Spotify. Модуль ждёт и звук не трогает."];
      return ["", st.active ? "Усиление работает" : "Включаю…"];
    };

    const openPop = () => {
      call("/status");
      const value = h("div", { class: "raf-boost-value" });
      const slider = ui.slider({ min: 100, max: 400, step: 10, value: st.pct, format: (v) => v + "%", onInput: (v) => set(v) });
      const presets = [100, 150, 200, 300, 400].map((p) => {
        const b = ui.button(p + "%", () => set(p));
        b.dataset.p = p;
        return b;
      });
      const status = h("div", { class: "raf-boost-status" });
      const paint = () => {
        value.textContent = st.pct + "%";
        slider.setValue(st.pct);
        presets.forEach((b) => b.classList.toggle("is-active", +b.dataset.p === st.pct));
        const [kind, html] = statusText();
        status.className = "raf-boost-status" + (kind === "bad" ? " is-bad" : "");
        status.innerHTML = html;
      };
      listeners.add(paint);
      paint();
      // Пока открыт поповер и модуля нет — переспрашиваем: модуль мог перезапускаться при обновлении
      const retry = setInterval(() => { if (!pop.isConnected) clearInterval(retry); else if (st.online === false) call(st.pct > 100 ? `/boost?v=${st.pct}` : "/status"); }, 2000);
      const pop = ui.popover(chip, h("div", { class: "raf-boost-pop" },
        h("div", { class: "raf-boost-head" }, h("div", { class: "raf-boost-title" }, "Sound Booster"), value),
        slider,
        h("div", { class: "raf-boost-presets" }, presets),
        status));
      pop.classList.add("raf-boost-wrap");
      // Поповер закрыли — перестаём его перерисовывать
      const mo = new MutationObserver(() => { if (!pop.isConnected) { listeners.delete(paint); mo.disconnect(); } });
      mo.observe(document.body, { childList: true });
    };

    ctx.watch('[data-testid="volume-bar"]', (vb) => {
      if (!vb || !vb.parentElement || chip.isConnected) return;
      vb.parentElement.insertBefore(chip, vb);
    });
    ctx.onStop(() => { chip.remove(); ui.closePopover(); });

    ctx.hotkey("ctrl+alt+arrowup", () => set(st.pct + 10, { toast: true }), "Громкость +10%");
    ctx.hotkey("ctrl+alt+arrowdown", () => set(st.pct - 10, { toast: true }), "Громкость −10%");

    // Модуль мог запуститься позже Spotify: проверяем при возврате в окно, без таймеров
    ctx.listen(window, "focus", () => { if (st.pct > 100 && !st.active) send(st.pct); });

    // При выключении плагина звук возвращается к обычному
    ctx.onStop(() => { clearTimeout(sendT); if (st.online) fetch(AUDIO_URL + "/boost?v=100").catch(() => {}); });

    call(st.pct > 100 ? `/boost?v=${st.pct}` : "/status");

    R.soundBooster = { set, state: st };
    ctx.onStop(() => { delete R.soundBooster; });

    if (DEV) R.devTests.booster = async () => { await call("/status"); return { ...st, chip: !!chip.isConnected }; };
  },
});
