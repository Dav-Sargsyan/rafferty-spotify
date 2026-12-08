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
    // getVolume в этой версии Spotify асинхронный: держим последнее значение
    let vol = null;
    const paint = async () => {
      try {
        const v = Number(await pb.getVolume());
        if (!Number.isFinite(v)) return;
        vol = v;
        label.textContent = Math.round(v * 100) + "%";
      } catch {}
    };

    ctx.watch('[data-testid="volume-bar"]', (vb) => {
      if (!vb || vb.dataset.rafQuick) return;
      vb.dataset.rafQuick = "1";
      const upd = () => setTimeout(paint, 30);
      vb.addEventListener("pointerup", upd);
      vb.addEventListener("input", upd);
      vb.addEventListener("keyup", upd);
      vb.addEventListener("wheel", (e) => {
        if (!alive || !ctx.get("wheel")) return;
        e.preventDefault();
        if (vol === null) return;
        vol = clamp(Math.round((vol + (e.deltaY < 0 ? 0.05 : -0.05)) * 100) / 100, 0, 1);
        label.textContent = Math.round(vol * 100) + "%";
        Promise.resolve(pb.setVolume(vol)).then(upd, upd);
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

    if (DEV) R.devTests.quick = async () => { await paint(); return { label: label.isConnected ? label.textContent : null, raw: String(await pb.getVolume()) }; };
  },
});
