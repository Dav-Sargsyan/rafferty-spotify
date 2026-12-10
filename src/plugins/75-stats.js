// Статистика прослушиваний: считается локально, никуда не отправляется.
// Прослушиванием считается трек, сыгранный 30 секунд или половину длины.

plugins.define({
  id: "stats",
  name: "Статистика",
  category: "tools",
  icon: "chart",
  tags: ["итоги", "топ", "история"],
  description: "Считает, сколько музыки вы слушаете, и показывает любимые треки и исполнителей за неделю, месяц и всё время. Данные хранятся только на вашем компьютере.",
  settings: [],

  start(ctx) {
    const MAX_PLAYS = 8000;
    // Журнал держим в памяти, на диск пишем в свободный момент: запись большого журнала
    // прямо при смене песни давала бы заметную заминку
    let P = null, M = null, saveT = 0;
    const plays = () => P || (P = ctx.get("plays") || []);          // [{u, t, ms}]
    const meta = () => M || (M = ctx.get("meta") || {});            // u → {n, a, au, img}
    const save = () => { clearTimeout(saveT); saveT = 0; if (M) ctx.set("meta", M); if (P) ctx.set("plays", P); };
    const saveSoon = () => { if (!saveT) saveT = setTimeout(() => requestIdleCallback(() => { if (saveT) save(); }, { timeout: 5000 }), 2000); };

    let cur = null;          // { item, start, ms }
    let since = 0;           // начало текущего отрезка воспроизведения
    const now = () => Date.now();

    const flush = () => { if (cur && since) { cur.ms += now() - since; since = now(); } };
    const commit = () => {
      if (!cur) return;
      flush();
      const dur = cur.dur || 0;
      if (cur.ms >= 30000 || (dur && cur.ms >= dur * 0.5)) {
        const it = cur.item;
        const m = meta();
        const a0 = (it.artists || [])[0] || {};
        m[it.uri] = { n: it.name, a: player.artists(it), au: a0.uri || "", an: a0.name || "", img: R.imageUrl(it, "small") || "" };
        const p = plays();
        p.push({ u: it.uri, t: cur.start, ms: Math.min(cur.ms, dur || cur.ms) });
        if (p.length > MAX_PLAYS) {
          // Заодно забываем песни, которых в журнале больше нет
          p.splice(0, p.length - MAX_PLAYS);
          const used = new Set(p.map((x) => x.u));
          for (const u of Object.keys(m)) if (!used.has(u)) delete m[u];
        }
        saveSoon();
      }
      cur = null;
    };
    const begin = () => {
      const it = player.item();
      const s = player.state;
      if (!it || !it.uri || player.isAd(s) || !it.uri.startsWith("spotify:track:")) { cur = null; since = 0; return; }
      cur = { item: it, start: now(), ms: 0, dur: player.duration() };
      since = s && !s.isPaused ? now() : 0;
    };
    ctx.on(player, "songchange", () => { commit(); begin(); });
    ctx.on(player, "playpause", (s) => { if (s.isPaused) { flush(); since = 0; } else if (cur) since = now(); });
    ctx.listen(window, "beforeunload", () => { commit(); save(); });
    ctx.onStop(() => { commit(); save(); });
    begin();

    // ----- итоги -----
    const summary = (days) => {
      const from = days ? now() - days * 86400000 : 0;
      const m = meta();
      const list = plays().filter((p) => p.t >= from);
      const byTrack = new Map(), byArtist = new Map();
      let ms = 0;
      for (const p of list) {
        ms += p.ms;
        const tr = byTrack.get(p.u) || { u: p.u, c: 0, ms: 0 };
        tr.c++; tr.ms += p.ms; byTrack.set(p.u, tr);
        const info = m[p.u];
        if (info && info.au) {
          const ar = byArtist.get(info.au) || { name: info.an, c: 0, ms: 0 };
          ar.c++; ar.ms += p.ms; byArtist.set(info.au, ar);
        }
      }
      const top = (map) => [...map.values()].sort((a, b) => b.c - a.c || b.ms - a.ms).slice(0, 10);
      return { plays: list.length, ms, tracks: top(byTrack).map((t) => ({ ...t, ...(m[t.u] || {}) })), artists: top(byArtist), uniq: byTrack.size };
    };
    const perDay = (n = 14) => {
      const out = [];
      const d0 = new Date(); d0.setHours(0, 0, 0, 0);
      for (let i = n - 1; i >= 0; i--) {
        const a = d0.getTime() - i * 86400000, b = a + 86400000;
        out.push({ day: new Date(a), ms: plays().reduce((s, p) => (p.t >= a && p.t < b ? s + p.ms : s), 0) });
      }
      return out;
    };
    const fmtH = (ms) => { const m = Math.round(ms / 60000); return m >= 60 ? `${Math.floor(m / 60)} ч ${m % 60} мин` : `${m} мин`; };

    ctx.css(`
.raf-stats-kpis { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin: 12px 0; }
.raf-stats-kpi { background: rgba(255,255,255,.05); border-radius: 12px; padding: 12px 14px; }
.raf-stats-kpi b { display: block; font: 800 22px var(--raf-font); color: #fff; }
.raf-stats-kpi span { font: 500 12px var(--raf-font); color: rgba(255,255,255,.55); }
.raf-stats-days { display: flex; align-items: flex-end; gap: 4px; height: 70px; margin: 6px 0 16px; }
.raf-stats-day { flex: 1; background: var(--raf-accent, #a78bfa); border-radius: 4px 4px 2px 2px; min-height: 2px; opacity: .85; }
.raf-stats-cols { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; }
.raf-stats-top { display: grid; gap: 6px; counter-reset: n; }
.raf-stats-item { display: grid; grid-template-columns: 18px 32px 1fr auto; align-items: center; gap: 8px; font: 500 13px var(--raf-font); color: #fff; min-width: 0; }
.raf-stats-item::before { counter-increment: n; content: counter(n); color: rgba(255,255,255,.4); font-weight: 700; text-align: right; }
.raf-stats-item img, .raf-stats-item i { width: 32px; height: 32px; border-radius: 6px; background: rgba(255,255,255,.08); object-fit: cover; }
.raf-stats-item div { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.raf-stats-item small { display: block; color: rgba(255,255,255,.5); font-size: 12px; overflow: hidden; text-overflow: ellipsis; }
.raf-stats-item em { font-style: normal; color: rgba(255,255,255,.55); font-size: 12px; }
`);

    this.panel = () => {
      let days = 7;
      const box = h("div", { class: "raf-section" });
      const paint = () => {
        const s = summary(days);
        const pd = perDay(14);
        const maxDay = Math.max(1, ...pd.map((d) => d.ms));
        const chips = h("div", { class: "raf-chips" }, [[7, "Неделя"], [30, "Месяц"], [0, "Всё время"]].map(([d, l]) =>
          h("button", { class: "raf-chipbtn" + (d === days ? " is-active" : ""), onClick: () => { days = d; paint(); } }, l)));
        box.replaceChildren(
          chips,
          h("div", { class: "raf-stats-kpis" },
            h("div", { class: "raf-stats-kpi" }, h("b", null, fmtH(s.ms)), h("span", null, "музыки")),
            h("div", { class: "raf-stats-kpi" }, h("b", null, String(s.plays)), h("span", null, "прослушиваний")),
            h("div", { class: "raf-stats-kpi" }, h("b", null, String(s.uniq)), h("span", null, "разных треков"))),
          h("div", { class: "raf-setting-hint" }, "Последние 14 дней"),
          h("div", { class: "raf-stats-days" }, pd.map((d) => h("div", { class: "raf-stats-day", title: `${d.day.toLocaleDateString()}: ${fmtH(d.ms)}`, style: { height: Math.round((d.ms / maxDay) * 100) + "%" } }))),
          s.plays ? h("div", { class: "raf-stats-cols" },
            h("div", null, h("div", { class: "raf-setting-label" }, "Топ треков"),
              h("div", { class: "raf-stats-top" }, s.tracks.map((t) => h("div", { class: "raf-stats-item" },
                t.img ? h("img", { src: t.img, alt: "" }) : h("i"), h("div", null, t.n || t.u, h("small", null, t.a || "")), h("em", null, "×" + t.c))))),
            h("div", null, h("div", { class: "raf-setting-label" }, "Топ исполнителей"),
              h("div", { class: "raf-stats-top" }, s.artists.map((a) => h("div", { class: "raf-stats-item" },
                h("i"), h("div", null, a.name, h("small", null, fmtH(a.ms))), h("em", null, "×" + a.c))))))
            : h("div", { class: "raf-setting-hint" }, "Пока пусто. Трек засчитывается, когда вы переключаете его, если он сыграл 30 секунд или половину длины."),
          h("div", { class: "raf-row", style: { marginTop: "14px" } },
            ui.button("Очистить статистику", () => { if (confirm("Удалить всю статистику прослушиваний?")) { P = []; M = {}; save(); paint(); } }, { kind: "danger", iconName: "trash" })));
      };
      paint();
      return box;
    };
    ctx.onStop(() => { this.panel = null; });

    R.stats = { summary, perDay };
    ctx.onStop(() => { delete R.stats; });
    if (DEV) R.devTests.stats = async () => ({ plays: plays().length, tracking: !!cur, week: summary(7).plays });
  },
});
