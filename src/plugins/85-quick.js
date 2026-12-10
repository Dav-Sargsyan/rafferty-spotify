// Быстрые действия: скопировать трек, громкость в процентах, колесо мыши на громкости.

plugins.define({
  id: "quick",
  name: "Быстрые действия",
  category: "tools",
  icon: "copy",
  tags: ["копировать", "ссылка", "громкость"],
  description: "Ctrl+Shift+C копирует «Исполнитель — Трек» со ссылкой, чтобы скинуть другу. Громкость в процентах рядом с ползунком, а колесо мыши над ползунком меняет её по 5%.",
  settings: [
    { key: "volPct", type: "toggle", label: "Громкость в процентах", default: true },
    { key: "wheel", type: "toggle", label: "Колесо мыши меняет громкость", default: true },
    { key: "copyFormat", type: "select", label: "Что копировать", default: "both", options: [
      { value: "both", label: "Название и ссылку" }, { value: "link", label: "Только ссылку" }, { value: "name", label: "Только название" }] },
  ],

  start(ctx) {
    const pb = R.svc("PlaybackAPI");

    // ----- копировать трек -----
    const copy = async () => {
      const it = player.item();
      if (!it || !it.uri) return;
      const id = it.uri.split(":")[2];
      const link = `https://open.spotify.com/track/${id}`;
      const name = `${player.artists(it)} — ${it.name}`;
      const f = ctx.get("copyFormat");
      const text = f === "link" ? link : f === "name" ? name : `${name}\n${link}`;
      try { await navigator.clipboard.writeText(text); R.toast("Скопировано: " + name); }
      catch { R.toast("Не удалось скопировать", { kind: "error" }); }
    };
    ctx.hotkey("ctrl+shift+c", copy, "Скопировать трек и ссылку");

    // ----- громкость -----
    if (!pb) return;
    const label = h("span", { class: "raf-volpct" });
    ctx.css(`.raf-volpct { min-width: 34px; margin-left: 6px; font: 600 11px var(--raf-font); font-variant-numeric: tabular-nums; color: var(--text-subdued, #b3b3b3); text-align: right; flex: 0 0 auto; }`);
    // Громкость берём у Spotify. Во время движения ползунка он отвечает с опозданием, поэтому
    // после каждого действия перечитываем несколько раз, а отпускание мыши ловим на всём окне:
    // на 100% курсор обычно уже за краем ползунка.
    let vol = null;
    let wheelAt = 0;
    const show = (v) => { vol = v; label.textContent = Math.round(v * 100) + "%"; };
    const paint = async () => {
      try {
        const v = Number(await pb.getVolume());
        if (Number.isFinite(v) && performance.now() - wheelAt > 400) show(v);
      } catch {}
    };
    let timers = [];
    const repaint = () => {
      timers.forEach(clearTimeout);
      timers = [40, 200, 600, 1500].map((ms) => setTimeout(paint, ms));
    };
    ctx.onStop(() => timers.forEach(clearTimeout));
    let dragging = false;
    const live = () => { if (dragging) { paint(); setTimeout(live, 120); } };
    ctx.listen(window, "pointerdown", (e) => {
      const t = e.target && e.target.closest && e.target.closest('[data-testid="volume-bar"], [data-testid="volume-bar-toggle-mute-button"]');
      if (!t) return;
      dragging = true;
      live();
      repaint();
    }, true);
    const release = () => { if (dragging) { dragging = false; repaint(); } };
    ctx.listen(window, "pointerup", release, true);
    ctx.listen(window, "pointercancel", release, true);
    ctx.listen(window, "blur", release);
    // Клавиши громкости Spotify: Ctrl+↑ / Ctrl+↓ и стрелки на самом ползунке
    ctx.listen(window, "keyup", (e) => { if (/^Arrow/.test(e.key) && (e.ctrlKey || (e.target && e.target.closest && e.target.closest('[data-testid="volume-bar"]')))) repaint(); }, true);
    // Изменение с телефона или другого устройства
    try { const ev = pb.getEvents && pb.getEvents(); if (ev && ev.addListener) { ev.addListener("volume", repaint); ctx.onStop(() => ev.removeListener && ev.removeListener("volume", repaint)); } } catch {}

    ctx.watch('[data-testid="volume-bar"]', (vb) => {
      if (!vb || vb.dataset.rafQuick) return;
      vb.dataset.rafQuick = "1";
      vb.addEventListener("wheel", (e) => {
        if (!alive || !ctx.get("wheel")) return;
        e.preventDefault();
        if (vol === null) return;
        wheelAt = performance.now();
        show(clamp(Math.round((vol + (e.deltaY < 0 ? 0.05 : -0.05)) * 100) / 100, 0, 1));
        Promise.resolve(pb.setVolume(vol)).then(repaint, repaint);
      }, { passive: false });
      if (ctx.get("volPct") && !label.isConnected) vb.after(label);
      paint();
    });
    ctx.onSetting("volPct", (on) => { const vb = document.querySelector('[data-testid="volume-bar"]'); if (on && vb) { vb.after(label); paint(); } else label.remove(); });
    ctx.on(player, "update", () => { if (label.isConnected) paint(); });
    let alive = true;
    ctx.onStop(() => {
      alive = false;
      label.remove();
      const vb = document.querySelector('[data-testid="volume-bar"]');
      if (vb) delete vb.dataset.rafQuick;
    });

    if (DEV) R.devTests.quick = async () => {
      // Имитация: громкость меняется, мышь отпущена за краем ползунка
      const before = Number(await pb.getVolume());
      const vb = document.querySelector('[data-testid="volume-bar"]');
      const out = { before, label0: label.textContent, events: pb.getEvents ? Object.getOwnPropertyNames(Object.getPrototypeOf(pb)).slice(0, 30) : null };
      if (vb) {
        vb.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        await pb.setVolume(clamp(before + 0.03, 0, 1) === before ? before - 0.03 : clamp(before + 0.03, 0, 1));
        window.dispatchEvent(new PointerEvent("pointerup"));
        await sleep(900);
        out.after = Number(await pb.getVolume()); out.label1 = label.textContent;
        await pb.setVolume(before);
      }
      return out;
    };
  },
});
