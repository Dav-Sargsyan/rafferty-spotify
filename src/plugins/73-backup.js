// Копия плейлистов на компьютере. Раз в день сверяет плейлисты и любимые с прошлой копией
// и записывает, какие песни и плейлисты пропали. Вернуть можно одной кнопкой.
// Хранится в браузере Spotify и файлом рядом с Rafferty: переустановку Spotify копия переживёт.

plugins.define({
  id: "backup",
  name: "Копия плейлистов",
  category: "lists",
  icon: "archive",
  tags: ["резервная копия", "пропали песни", "восстановить"],
  description: "Каждый день запоминает ваши плейлисты и любимые. Если песня или целый плейлист пропали, видно, когда и что именно, и всё можно вернуть. Копия хранится только на вашем компьютере.",
  settings: [],

  start(ctx) {
    // B = { t, lists: { uri: { n, u: [id], gone: [[время, id, место]], dead? } }, meta: { id: [название, исполнители] } }
    const LIKED = "liked", DAY = 864e5;
    const short = (u) => (/^spotify:track:/.test(u) ? idOf(u) : u), long = (id) => (id.includes(":") ? id : "spotify:track:" + id);
    let B = null, busy = false, error = "", paint = () => {};
    const load = async () => {
      if (B) return B;
      let b = await store.get("backup");
      if (!b || !b.lists) { const f = await link.quiet("/backup"); b = f && f.lists ? f : { t: 0, lists: {}, meta: {} }; }
      return (B = B || b);
    };
    const save = async () => {
      // Названия храним только у песен, которые есть в копии
      const used = new Set();
      for (const l of Object.values(B.lists)) { l.u.forEach((x) => used.add(x)); l.gone.forEach((g) => used.add(g[1])); }
      for (const id of Object.keys(B.meta)) if (!used.has(id)) delete B.meta[id];
      await store.set("backup", B);
      link.quiet("/backup", JSON.stringify(B));
    };
    const compare = (key, name, uris, now) => {
      const ids = uris.map(short), old = B.lists[key];
      if (!old) { B.lists[key] = { n: name, u: ids, gone: [] }; return; }
      const set = new Set(ids), noted = new Set();
      old.u.forEach((id, i) => { if (!set.has(id) && !noted.has(id)) { noted.add(id); old.gone.push([now, id, i]); } });
      old.gone = old.gone.filter((g) => !set.has(g[1])).slice(-1000);   // вернулась — больше не пропажа
      old.n = name; old.u = ids; delete old.dead;
    };
    const run = async () => {
      if (busy) return;
      busy = true; error = ""; paint();
      try {
        await load();
        const snap = await lib.snapshot(true), liked = await lib.liked(), now = Date.now(), seen = new Set();
        const smart = new Set((settings.get("p:smart:rules", []) || []).map((r) => r.uri));   // эти плейлисты меняются сами
        for (const l of snap.lists) { if (!l.own) continue; seen.add(l.uri); if (!l.failed && !smart.has(l.uri)) compare(l.uri, l.name, l.uris, now); }
        if (liked.length) compare(LIKED, "Любимые", liked.map((t) => t.uri), now);
        for (const [u, m] of snap.meta) B.meta[short(u)] = m;
        for (const t of liked) B.meta[short(t.uri)] = [t.name, (t.artists || []).map((a) => a.name).join(", ")];
        // Пустой ответ похож на сбой, а не на удаление всех плейлистов разом
        if (seen.size) for (const [k, l] of Object.entries(B.lists)) {
          if (k === LIKED || l.dead) continue;
          if (smart.has(k)) delete B.lists[k]; else if (!seen.has(k)) l.dead = now;
        }
        B.t = now;
        await save();
      } catch (e) { error = e.message; warn("копия плейлистов", e); }
      finally { busy = false; paint(); }
    };
    let clock = null, alive = true;
    const tick = async () => {
      await load();
      if (alive && Date.now() - (B.t || 0) > DAY) await run();
      if (alive) clock = R.after(36e5, tick);
    };
    clock = R.after(100000, tick);
    ctx.onStop(() => { alive = false; if (clock) clock(); });

    const back = async (key, gone) => {
      const l = B.lists[key], uris = gone.map((g) => long(g[1]));
      if (key === LIKED) for (let i = 0; i < uris.length; i += 50) await R.svc("LibraryAPI").add({ uris: uris.slice(i, i + 50) });
      else for (let i = 0; i < uris.length; i += 100) await R.svc("PlaylistAPI").add(key, uris.slice(i, i + 100), { after: "end" });
      l.gone = l.gone.filter((g) => !gone.includes(g)); l.u.push(...gone.map((g) => g[1]));
      await save();
    };

    this.panel = () => {
      const box = h("div", { class: "raf-stack" });
      let open = null;
      const act = (label, fn, o) => ui.button(label, async (e) => {
        const b = e.currentTarget; b.disabled = true;
        try { await fn(); } catch (err) { R.toast("Не получилось: " + err.message, { kind: "err" }); }
        paint();
      }, o);
      const detail = (key) => {
        const l = B.lists[key], days = new Map();
        for (const g of l.gone.slice().reverse()) { const d = ui.when(g[0]); days.set(d, [...(days.get(d) || []), g]); }
        return [
          h("div", { class: "raf-row" }, ui.button("Назад", () => { open = null; paint(); }),
            act(`Вернуть ${songs(l.gone.length)}`, async () => { const n = l.gone.length; await back(key, l.gone.slice()); R.toast(`Вернул ${songs(n)} в «${l.n}»`, { kind: "ok" }); }, { kind: "primary" }),
            act("Забыть о них", async () => { l.gone = []; await save(); })),
          h("h2", { class: "raf-h" }, l.n),
          ...[...days].map(([d, list]) => h("div", { class: "raf-stack" }, ui.note("Пропали " + d), h("div", { class: "raf-group" }, list.slice(0, 200).map((g) => {
            const m = B.meta[g[1]] || [long(g[1]), ""];
            return h("div", { class: "raf-songrow" }, h("span", null, m[0], " ", h("small", null, m[1])), act("Вернуть", () => back(key, [g])));
          })))),
        ];
      };
      const deadRow = ([k, l]) => ui.row(l.n, `${songs(l.u.length)}, нет с ${ui.when(l.dead)}`, h("div", { class: "raf-row", style: { flexWrap: "nowrap" } },
        act("Вернуть", async () => { const u = await lib.create(l.n, l.u.map(long)); delete B.lists[k]; B.lists[u] = { n: l.n, u: l.u, gone: [] }; await save(); R.toast(`«${l.n}» снова в медиатеке`, { kind: "ok" }); }),
        h("button", { class: "raf-iconbtn", title: "Забыть этот плейлист", "aria-label": "Забыть этот плейлист", onClick: async () => { delete B.lists[k]; await save(); paint(); } }, icon("close", 16))));
      paint = () => {
        if (!box.isConnected && box.childNodes.length) return;
        if (!B) return box.replaceChildren(ui.loading("Открываю копию…"));
        if (open && B.lists[open] && B.lists[open].gone.length) return box.replaceChildren(...detail(open));
        open = null;
        const all = Object.entries(B.lists), last = (l) => l.gone[l.gone.length - 1][0];
        const gone = all.filter(([, l]) => !l.dead && l.gone.length).sort((a, b) => last(b[1]) - last(a[1])), dead = all.filter(([, l]) => l.dead), n = all.filter(([k, l]) => !l.dead && k !== LIKED).length;
        box.replaceChildren(...[
          ui.group(ui.row(busy ? "Сверяю плейлисты…" : B.t ? `Копия сделана ${ui.when(B.t)} в ${new Date(B.t).toLocaleTimeString(LANG, { hour: "2-digit", minute: "2-digit" })}` : "Копии ещё нет",
            error ? "Не получилось: " + error : B.t ? `${n} ${plural(n, "плейлист", "плейлиста", "плейлистов")} и любимые, ${songs(new Set(all.flatMap(([, l]) => l.u)).size)}` : "Первая сделается сама через пару минут после запуска Spotify",
            ui.button("Сверить сейчас", run, { kind: "primary" }))),
          dead.length ? h("h2", { class: "raf-h" }, "Удалённые плейлисты") : null,
          dead.length ? h("div", { class: "raf-group" }, dead.map(deadRow)) : null,
          gone.length ? h("h2", { class: "raf-h" }, "Где пропали песни") : null,
          gone.length ? h("div", { class: "raf-group" }, gone.map(([k, l]) => ui.row(l.n, `${songs(l.gone.length)}, последний раз ${ui.when(last(l))}`, ui.button("Посмотреть", () => { open = k; paint(); })))) : null,
          B.t && !gone.length && !dead.length ? ui.note("Всё на месте: ни одна песня и ни один плейлист не пропали.") : null,
        ].filter(Boolean));
      };
      paint(); load().then(() => paint());
      return box;
    };
    ctx.onStop(() => { this.panel = null; paint = () => {}; });
    if (DEV) R.devTests.backup = async () => {
      await run();
      return { t: B.t, error, lists: Object.keys(B.lists).length, gone: Object.values(B.lists).map((l) => l.gone.length), songs: Object.keys(B.meta).length, kb: Math.round(JSON.stringify(B).length / 1024) };
    };
  },
});
