// Таймер сна: пауза через N минут или в конце трека, с плавным затуханием громкости.

plugins.define({
  id: "sleep-timer",
  name: "Таймер сна",
  category: "tools",
  icon: "moon",
  tags: ["таймер", "затухание"],
  description: "Останавливает музыку через выбранное время или в конце трека. Громкость перед этим плавно убавляется.",
  settings: [{ key: "fade", type: "toggle", label: "Плавное затухание", default: true }],

  start(ctx) {
    const st = { endAt: 0, endOfTrack: false, timer: 0, fading: 0 };
    const pb = R.svc("PlaybackAPI");
    const listeners = new Set();
    const notify = () => listeners.forEach((f) => f());

    const clear = () => {
      clearTimeout(st.timer);
      clearInterval(st.fading);
      // Отменили во время затухания: громкость возвращается
      if (st.volume != null && pb) pb.setVolume(st.volume);
      st.volume = null;
      st.endAt = 0;
      st.endOfTrack = false;
      notify();
    };

    const stop = async () => {
      const vol = pb ? Number(await pb.getVolume()) : null;
      if (ctx.get("fade") && pb && vol > 0) {
        st.volume = vol;
        await new Promise((res) => {
          let step = 0;
          st.fading = setInterval(() => {
            step++;
            pb.setVolume(vol * Math.max(0, 1 - step / 20));
            if (step >= 20) { clearInterval(st.fading); res(); }
          }, 1000);
        });
      }
      await player.api.pause();
      st.volume = null;
      if (pb && Number.isFinite(vol)) setTimeout(() => pb.setVolume(vol), 400);
      clear();
      R.toast("Таймер сна: спокойной ночи", { ms: 4000 });
    };

    const startIn = (minutes) => {
      clear();
      st.endAt = Date.now() + minutes * 60000;
      const lead = ctx.get("fade") ? 20000 : 0;
      st.timer = setTimeout(stop, Math.max(0, minutes * 60000 - lead));
      R.toast(`Таймер сна: ${minutes} мин`);
      notify();
    };

    const endOfTrack = () => {
      clear();
      st.endOfTrack = true;
      R.toast("Остановлю в конце трека");
      notify();
    };
    ctx.on(player, "songchange", (s, prev) => {
      if (st.endOfTrack && prev && prev.item) { player.api.pause(); clear(); R.toast("Таймер сна: трек закончился"); }
    });
    ctx.onStop(clear);

    R.sleepTimer = { startIn, endOfTrack, clear, state: st };
    ctx.onStop(() => { delete R.sleepTimer; this.panel = null; });

    // Панель в карточке магазина
    this.panel = () => {
      const label = h("div", { class: "raf-setting-label" });
      const paint = () => {
        label.textContent = st.endOfTrack ? "Остановлю в конце трека" : st.endAt ? `Осталось ~${Math.max(1, Math.round((st.endAt - Date.now()) / 60000))} мин` : "Таймер не запущен";
      };
      paint();
      listeners.clear();
      listeners.add(paint);
      return h("div", { class: "raf-section" },
        label,
        h("div", { class: "raf-row" },
          [15, 30, 45, 60, 90].map((m) => ui.button(m + " мин", () => startIn(m))),
          ui.button("Конец трека", endOfTrack),
          ui.button("Отменить таймер", clear, { kind: "danger" })));
    };
  },
});
