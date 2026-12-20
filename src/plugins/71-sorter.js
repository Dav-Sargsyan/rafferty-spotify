// Сортировка плейлиста по звучанию: темп, тональность, энергия или плавные переходы.

plugins.define({
  id: "sorter",
  name: "Сортировка плейлиста",
  category: "tools",
  icon: "sort",
  tags: ["темп", "bpm", "тональность", "энергия", "микс"],
  description: "Расставляет песни плейлиста по темпу, тональности или энергии, либо так, чтобы одна плавно переходила в другую. Порядок можно послушать, сохранить отдельно или применить к самому плейлисту.",
  settings: [],

  start(ctx) {
    const camNum = (f) => { const c = lib.camelot(f); return c ? c[0] * 2 + (c[1] === "A" ? 0 : 1) : 999; };
    // Насколько резко слышен переход: соседние тональности по кругу сочетаются, темп сравниваем в процентах
    const jump = (a, b) => {
      const x = lib.camelot(a), y = lib.camelot(b);
      let k = 3;
      if (x && y) { const d = Math.min(Math.abs(x[0] - y[0]), 12 - Math.abs(x[0] - y[0])); k = d + (x[1] === y[1] ? 0 : d ? 1 : 0.5); }
      const r = Math.abs(Math.log2(b.tempo / a.tempo)), tempo = Math.min(r, Math.abs(r - 1)) * 12;
      return k + tempo * 1.6 + Math.abs(a.energy - b.energy) * 4;
    };
    const smooth = (list) => {
      const left = list.slice().sort((a, b) => a.f.energy - b.f.energy), out = [left.shift()];
      while (left.length) {
        const last = out[out.length - 1].f;
        let bi = 0, bv = Infinity;
        for (let i = 0; i < left.length; i++) { const v = jump(last, left[i].f); if (v < bv) { bv = v; bi = i; } }
        out.push(left.splice(bi, 1)[0]);
      }
      return out;
    };
    const by = (fn) => (l) => l.slice().sort((a, b) => fn(a.f) - fn(b.f) || a.f.tempo - b.f.tempo);
    const ORDERS = {
      smooth: ["Плавные переходы", smooth],
      tempoUp: ["От медленных к быстрым", by((f) => f.tempo)],
      tempoDown: ["От быстрых к медленным", by((f) => -f.tempo)],
      energyUp: ["От спокойных к бодрым", by((f) => f.energy)],
      energyDown: ["От бодрых к спокойным", by((f) => -f.energy)],
      key: ["По тональности", by(camNum)],
    };
    // Песни без данных о звучании остаются в конце в прежнем порядке
    const arrange = (items, get, order) => {
      const known = [], rest = [];
      for (const t of items) { const f = get(t.uri); f && f.tempo ? known.push({ t, f }) : rest.push({ t, f: null }); }
      return [...(known.length ? ORDERS[order][1](known) : []), ...rest];
    };
    const sameOrder = (a, b) => a.length === b.length && a.every((x, i) => x.uid === b[i].uid);
    // Переставить в самом плейлисте. Spotify двигает пачку строк в том порядке, в каком их назвали;
    // что вышло на самом деле, сверяем по плейлисту.
    const reorder = async (uri, rows) => {
      const pl = R.svc("PlaylistAPI");
      for (let i = rows.length; i > 0; i -= 100) await pl.move(uri, rows.slice(Math.max(0, i - 100), i).map((t) => ({ uid: t.uid })), { before: "start" });
      for (let k = 0; k < 6; k++) { await sleep(500); if (sameOrder((await lib.tracks(uri)).filter((t) => t.uid), rows)) return true; }
      return false;
    };
    const fail = (e) => R.toast("Не получилось: " + e.message, { kind: "err" });

    this.panel = () => {
      let order = ctx.get("order") || "smooth", uri = "", items = [], get = null, run = 0;
      const out = h("div", { class: "raf-stack" });
      const about = (f) => { const c = lib.camelot(f); return [`${Math.round(f.tempo)} BPM`, c && c.join(""), `энергия ${Math.round(f.energy * 100)}`].filter(Boolean).join(", "); };
      const draw = () => {
        if (!get) return;
        const list = arrange(items, get, order), uris = list.map((x) => x.t.uri), name = sel.names.get(uri) || "Плейлист", unknown = list.filter((x) => !x.f).length, was = ctx.get("undo");
        const actions = h("div", { class: "raf-row" },
          ui.button("Слушать в этом порядке", () => player.playOwn(uris.slice(0, 500), "sorter").then(() => R.toast("Играет в новом порядке"), fail), { kind: "primary", iconName: "play" }),
          ui.button("Сохранить новым плейлистом", async (e) => {
            const b = e.currentTarget; b.disabled = true;
            try { const u = await lib.create(`${name}: ${ORDERS[order][0].toLowerCase()}`, uris); hub.close(); R.navigate(u); } catch (err) { fail(err); b.disabled = false; }
          }),
          ui.button("Переставить в самом плейлисте", async (e) => {
            const b = e.currentTarget;
            if (!b.dataset.armed) { b.dataset.armed = "1"; b.textContent = `Точно переставить ${songs(list.length)}?`; return; }
            b.disabled = true; b.textContent = "Переставляю…";
            ctx.set("undo", { uri, uids: items.map((t) => t.uid) });
            try {
              const ok = await reorder(uri, list.map((x) => x.t));
              R.toast(ok ? `Порядок в «${name}» изменён` : "Spotify переставил не всё. Попробуйте ещё раз или сохраните новым плейлистом", { kind: ok ? "ok" : "err" });
            } catch (err) { fail(err); }
            pick(uri);
          }),
          was && was.uri === uri ? ui.button("Вернуть прежний порядок", async (e) => {
            e.currentTarget.disabled = true;
            const all = new Map(items.map((t) => [t.uid, t])), old = was.uids.map((u) => all.get(u)).filter(Boolean), had = new Set(was.uids);
            try { await reorder(uri, [...old, ...items.filter((t) => !had.has(t.uid))]); ctx.set("undo", undefined); R.toast("Прежний порядок вернулся"); } catch (err) { fail(err); }
            pick(uri);
          }) : null);
        out.replaceChildren(...[chips, actions,
          h("div", { class: "raf-group" }, list.slice(0, 60).map(({ t, f }) => h("div", { class: "raf-songrow" }, h("span", null, t.name, " ", h("small", null, (t.artists || []).map((a) => a.name).join(", "))), h("em", null, f ? about(f) : "нет данных")))),
          list.length > 60 ? ui.note(`И ещё ${songs(list.length - 60)}.`) : null,
          unknown ? ui.note(`Звучание ${unknown} из ${list.length} Spotify не знает, такие песни останутся в конце.`) : null].filter(Boolean));
      };
      const chips = ui.chips(Object.entries(ORDERS).map(([k, v]) => [k, v[0]]), order, (k) => { order = k; ctx.set("order", k); draw(); });
      const pick = async (u) => {
        const my = ++run; uri = u; get = null;
        if (!u) return out.replaceChildren();
        const wait = ui.loading("Читаю плейлист…");
        out.replaceChildren(wait);
        try {
          const list = (await lib.tracks(u)).filter((t) => t.uid);
          if (my !== run) return;
          items = list;
          const g = await lib.features(items.map((t) => t.uri), (n, all) => { wait.lastChild.textContent = `Узнаю темп и тональность: ${n} из ${all}`; });
          if (my !== run) return;
          get = g;
          if (items.length) draw(); else out.replaceChildren(ui.note("В этом плейлисте пока нет песен."));
        } catch (e) { if (my === run) out.replaceChildren(ui.note("Не получилось прочитать плейлист: " + e.message)); }
      };
      const sel = ui.playlists(pick, { value: lib.here() || "" });
      return h("div", { class: "raf-stack" }, h("div", null, sel), out);
    };
    ctx.onStop(() => { this.panel = null; });
    R.sorter = { reorder };
    ctx.onStop(() => { delete R.sorter; });
    if (DEV) R.devTests.sorter = async () => {
      const p = (await lib.playlists({ own: true }))[0], it = (await lib.tracks(p.uri)).slice(0, 40), g = await lib.features(it.map((t) => t.uri));
      return { n: it.length, known: it.filter((t) => g(t.uri)).length, smooth: arrange(it, g, "smooth").slice(0, 8).map((x) => x.f && [Math.round(x.f.tempo), (lib.camelot(x.f) || []).join("")]) };
    };
  },
});
