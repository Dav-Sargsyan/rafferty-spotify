// Ровная громкость: тихие песни громче, громкие тише, и ночной режим без резких скачков.
// Поправку для песни считает страница по громкости записи, плавно применяет её аудиомодуль.

plugins.define({
  id: "level",
  name: "Ровная громкость",
  category: "sound",
  icon: "level",
  enabledByDefault: false,
  tags: ["громкость", "ночь", "нормализация"],
  description: "Все песни звучат одинаково громко. Ночной режим дополнительно приглушает резкие места и поднимает тихие, чтобы никого не разбудить.",
  settings: [
    { key: "even", type: "toggle", label: "Одинаковая громкость песен", default: true },
    { key: "night", type: "select", label: "Ночной режим", default: "0", options: [{ value: "0", label: "Выключен" }, { value: "1", label: "Мягкий" }, { value: "2", label: "Сильный" }] },
    { key: "auto", type: "toggle", label: "Включать ночной режим по времени", default: false, hint: "С 23:00 до 7:00, мягкий" },
  ],

  start(ctx) {
    const TARGET = -11;   // дБ: средняя громкость современных записей
    const st = { online: null, native: null, gain: 0, night: 0, loud: null };
    let run = 0, paint = () => {}, clock = null;
    // В Spotify есть своё выравнивание. Если оно включено, второй раз поправку не добавляем
    const native = () => { try { const v = R.svc("SettingsAPI").quality.normalizeVolume.getValue(); return typeof v === "boolean" ? v : true; } catch { return true; } };
    const night = () => { const n = Number(ctx.get("night")) || 0, hr = new Date().getHours(); return n || (ctx.get("auto") && (hr >= 23 || hr < 7) ? 1 : 0); };
    const send = async () => {
      const my = ++run, item = player.item();
      st.native = native(); st.night = night(); st.gain = 0; st.loud = null;
      const even = ctx.get("even") && !st.native;
      if (even && item && /^spotify:track:/.test(item.uri)) {
        const next = (player.state.nextItems || [])[0];
        const f = (await lib.features([item.uri]))(item.uri);
        if (my !== run) return;
        if (f && f.loudness) { st.loud = f.loudness; st.gain = clamp(TARGET - f.loudness, -9, 9); }
        if (next && next.uri) lib.features([next.uri]);
      }
      const j = await link.quiet("/level?" + link.query({ on: even || st.night > 0, gain: st.gain.toFixed(2), night: st.night }));
      st.online = !!(j && j.level);
      paint();
    };
    ctx.on(player, "songchange", send);
    ["even", "night", "auto"].forEach((k) => ctx.onSetting(k, send));
    ctx.onStop(link.listen((e) => { if (e === "online") send(); }));
    // Передвинули громкость: ночной режим заново привыкает к уровню, иначе он боролся бы с ползунком
    try {
      const ev = R.svc("PlaybackAPI").getEvents(), fn = () => { if (st.night) link.quiet("/level?relearn=1"); };
      ev.addListener("volume", fn); ctx.onStop(() => ev.removeListener && ev.removeListener("volume", fn));
    } catch (e) { warn("громкость: события", e); }
    const tick = () => { clock = R.after(10 * 60000, () => { if (ctx.get("auto") && night() !== st.night) send(); tick(); }); };
    tick();
    ctx.onStop(() => { run++; if (clock) clock(); link.quiet("/level?on=0&gain=0&night=0"); });
    send();

    this.panel = () => {
      const p = h("p", { class: "raf-muted" });
      paint = () => {
        p.textContent = st.online === false ? "Звуковой модуль Rafferty не отвечает, а громкость меняет он. Перезапустите Spotify или переустановите Rafferty."
          : ctx.get("even") && st.native ? "Песни сейчас уже ровняет сам Spotify (настройка «Нормализация громкости»), поэтому Rafferty добавляет только ночной режим."
          : st.loud !== null ? `Эта песня записана ${Math.abs(st.gain) < 0.5 ? "с обычной громкостью" : st.gain > 0 ? "тише обычного, поднимаю на " + st.gain.toFixed(1) + " дБ" : "громче обычного, убавляю на " + (-st.gain).toFixed(1) + " дБ"}.` : "";
      };
      paint();
      return p;
    };
    ctx.onStop(() => { this.panel = null; paint = () => {}; });
    if (DEV) R.devTests.level = async () => { await send(); return st; };
  },
});
