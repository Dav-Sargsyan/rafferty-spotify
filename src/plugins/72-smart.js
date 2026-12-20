// Умные плейлисты: вы задаёте правило, Rafferty сам подбирает песни и обновляет плейлист.
// Меняются только плейлисты, которые создал этот плагин.

plugins.define({
  id: "smart",
  name: "Умные плейлисты",
  category: "lists",
  icon: "list",
  tags: ["правила", "автоматически", "забытые", "зал"],
  description: "Плейлисты, которые наполняются сами: забытые любимые, быстрые песни для зала, новое от любимых исполнителей или ваше собственное правило.",
  settings: [],

  start(ctx) {
    const DAY = 864e5, MONTH = 30 * DAY;
    const BASE = { src: "liked", tempoMin: 0, tempoMax: 0, energy: "", quiet: 0, added: "", limit: 50, order: "random", every: 1 };
    const READY = [
      ["Забытые любимые", "Лайкнули, но не слушали два месяца", { ...BASE, quiet: 2, order: "old" }],
      ["Для зала", "Быстрые и бодрые из любимых", { ...BASE, tempoMin: 125, energy: "high" }],
      ["Новое от любимых", "Свежие песни исполнителей, которых вы слушаете", { ...BASE, src: "new", order: "new" }],
      ["На повторе", "Что вы чаще всего слушали за месяц", { ...BASE, src: "top", order: "often", limit: 30 }],
      ["Спокойный вечер", "Тихие песни из любимых", { ...BASE, energy: "low" }],
      ["Своё правило", "Выберите всё сами", { ...BASE }],
    ];
    const rules = () => ctx.get("rules") || [];
    const save = (r) => { ctx.set("rules", [...rules().filter((x) => x.id !== r.id), r].sort((a, b) => a.id - b.id)); paint(); };
    const drop = (id) => { ctx.set("rules", rules().filter((x) => x.id !== id)); paint(); };
    let paint = () => {};
    const busy = new Map();   // id → что делаем сейчас

    const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } };
    const ms = (t) => new Date(t || 0).getTime() || 0;
    const ago = (t) => Date.now() - ms(t);

    // ----- откуда берём -----
    const fresh = async (say) => {
      const top = await lib.favArtists(30), albums = new Map();
      let done = 0;
      try { for (const x of await lib.followed()) if (ago(x.date) < 2 * MONTH) albums.set(x.uri, x); } catch (e) { warn("новинки", e); }
      await pool(top, 4, async (a) => {
        try { for (const x of await lib.discography(a.uri, 4, a)) if (x.date && ago(x.date) < 2 * MONTH) albums.set(x.uri, x); } catch (e) { warn("новинки " + a.name, e); }
        say(`Смотрю новое: ${++done} из ${top.length} исполнителей`);
      });
      const out = [], seen = new Set();
      for (const x of [...albums.values()].sort((a, b) => ms(b.date) - ms(a.date)).slice(0, 60)) {
        try {
          for (const t of (await lib.album(x.uri)).slice(0, 3)) {
            const k = lib.norm(t.name) + "|" + ((t.artists[0] || {}).name || "");
            if (!seen.has(k)) { seen.add(k); out.push({ ...t, addedAt: x.date }); }
          }
        } catch (e) { warn("новинки: альбом", e); }
      }
      return out;
    };
    const source = async (r, say) => {
      if (r.src === "new") return fresh(say);
      if (r.src === "top") {
        if (!R.stats) throw new Error("включите плагин «Статистика»: он считает, что вы слушаете");
        return R.stats.top(30, 400).tracks.map((t) => ({ uri: t.u, name: t.n, artists: [{ name: t.a }], plays: t.c }));
      }
      if (r.src === "liked") return lib.liked();
      if (r.src === "all") {
        const s = await lib.snapshot(), mine = new Set(rules().map((x) => x.uri)), out = new Map();
        for (const t of await lib.liked()) out.set(t.uri, t);
        for (const p of s.lists) if (!mine.has(p.uri)) for (const u of p.uris) if (!out.has(u)) { const m = s.meta.get(u) || ["", ""]; out.set(u, { uri: u, name: m[0], artists: [{ name: m[1] }] }); }
        return [...out.values()];
      }
      return lib.tracks(r.src);
    };

    const collect = async (r, say = () => {}) => {
      say("Собираю песни…");
      const uniq = new Map();
      for (const t of await source(r, say)) if (/^spotify:track:/.test(t.uri) && t.isPlayable !== false) uniq.set(t.uri, t);
      let list = [...uniq.values()];
      if (r.added === "month") list = list.filter((t) => t.addedAt && ago(t.addedAt) < MONTH);
      if (r.added === "old") list = list.filter((t) => t.addedAt && ago(t.addedAt) > 6 * MONTH);
      const heard = r.quiet || r.order === "old" ? await lib.lastHeard() : null;
      const last = (t) => heard.get(t.uri) || ms(t.addedAt);   // не слушали при нас: считаем от дня, когда добавили
      if (r.quiet) list = list.filter((t) => Date.now() - last(t) > r.quiet * MONTH);
      let get = () => null;
      if (r.tempoMin || r.tempoMax || r.energy || r.order === "tempo") {
        get = await lib.features(list.map((t) => t.uri), (n, all) => say(`Узнаю темп и энергию: ${n} из ${all}`));
        const ok = (v) => (!r.tempoMin || v >= r.tempoMin) && (!r.tempoMax || v <= r.tempoMax);
        list = list.filter((t) => {
          const f = get(t.uri);
          if (!f) return false;
          // Spotify часто считает темп вдвое медленнее, чем он слышится
          if (!ok(f.tempo) && !(f.energy > 0.6 && f.tempo < 100 && ok(f.tempo * 2))) return false;
          return r.energy === "high" ? f.energy >= 0.65 : r.energy === "low" ? f.energy <= 0.45 : true;
        });
      }
      const found = list.length;
      if (r.order === "random" || r.order === "tempo") shuffle(list);
      if (r.order === "old") list.sort((a, b) => last(a) - last(b));
      if (r.order === "new") list.sort((a, b) => ms(b.addedAt) - ms(a.addedAt));
      if (r.order === "often") list.sort((a, b) => (b.plays || 0) - (a.plays || 0));
      list = list.slice(0, r.limit);
      if (r.order === "tempo") list.sort((a, b) => ((get(a.uri) || {}).tempo || 0) - ((get(b.uri) || {}).tempo || 0));
      return { list, found };
    };

    const update = async (r, quiet) => {
      if (busy.has(r.id)) return;
      const say = (t) => { busy.set(r.id, t); paint(); };
      say("Собираю песни…");
      try {
        if (r.uri && !(await lib.playlists()).some((p) => p.uri === r.uri)) {
          // Плейлист удалили в Spotify: сами его не воскрешаем
          if (quiet) return save({ ...r, t: Date.now(), gone: true, note: "Плейлист удалён. «Обновить» создаст его заново." });
          r = { ...r, uri: null };
        }
        const want = (await collect(r, say)).list.map((t) => t.uri);
        if (!want.length) { save({ ...r, t: Date.now(), gone: false, note: "Под правило пока не подошла ни одна песня." }); return; }
        say("Записываю в плейлист…");
        if (!r.uri) r = { ...r, uri: await lib.create(r.name, want) };
        else {
          const now = await lib.tracks(r.uri), set = new Set(want), have = new Set(now.map((t) => t.uri)), pl = R.svc("PlaylistAPI");
          const add = want.filter((u) => !have.has(u)), out = now.filter((t) => !set.has(t.uri));
          // Сначала добавляем, потом убираем: если связь оборвётся, плейлист не останется пустым
          for (let i = add.length; i > 0; i -= 100) await pl.add(r.uri, add.slice(Math.max(0, i - 100), i), { before: "start" });
          if (out.length) await lib.remove(r.uri, out);
        }
        save({ ...r, t: Date.now(), n: want.length, gone: false, note: "" });
        if (!quiet) R.toast(`«${r.name}»: ${songs(want.length)}`, { kind: "ok" });
      } catch (e) {
        warn("умный плейлист", e);
        // Не вышло само: попробуем через несколько часов, а не через день
        save({ ...r, t: quiet ? Date.now() - (r.every || 1) * DAY + 4 * 36e5 : r.t, note: "Не получилось обновить: " + e.message });
        if (!quiet) R.toast("Не получилось: " + e.message, { kind: "err" });
      } finally { busy.delete(r.id); paint(); }
    };

    // Сами обновляем раз в день или неделю, через пару минут после запуска и по очереди
    let alive = true, clock = null;
    const tick = async () => {
      for (const r of rules()) if (alive && r.auto !== false && r.uri && !r.gone && ago(r.t) > (r.every || 1) * DAY - 36e5) await update(r, true);
      if (alive) clock = R.after(36e5, tick);
    };
    clock = R.after(150000, tick);
    ctx.onStop(() => { alive = false; if (clock) clock(); });

    // ----- панель -----
    this.panel = () => {
      const box = h("div", { class: "raf-stack" });
      let form = null;
      const editor = () => {
        const r = form;
        const num = (key, ph) => { const i = h("input", { class: "raf-input", type: "number", min: 0, max: 250, placeholder: ph, value: r[key] || "" }); i.addEventListener("input", () => { r[key] = clamp(Number(i.value) || 0, 0, 250); }); return i; };
        const opt = (key, list) => ui.select(list.map(([v, l]) => ({ value: String(v), label: l })), String(r[key]), (v) => { r[key] = typeof BASE[key] === "number" ? Number(v) : v; });
        const field = (label, el) => h("label", null, label, el);
        const name = h("input", { class: "raf-input", type: "text", value: r.name, maxlength: 80 });
        name.addEventListener("input", () => { r.name = name.value; });
        const src = ui.playlists((v) => { r.src = v; }, { first: [["liked", "Любимые"], ["all", "Все мои плейлисты и любимые"], ["top", "Что слушали за месяц"], ["new", "Новое от любимых исполнителей"]], value: r.src });
        const often = ui.select([{ value: "1", label: "Каждый день" }, { value: "7", label: "Раз в неделю" }, { value: "0", label: "Только вручную" }], r.auto === false ? "0" : String(r.every), (v) => { r.auto = v !== "0"; r.every = Number(v) || 1; });
        const res = h("p", { class: "raf-muted" });
        return h("div", { class: "raf-stack" }, h("h2", { class: "raf-h" }, r.id ? "Изменить правило" : "Новый умный плейлист"),
          h("div", { class: "raf-form" },
            field("Название", name), field("Откуда брать песни", src),
            field("Темп, ударов в минуту", h("div", { class: "raf-pair" }, num("tempoMin", "от"), num("tempoMax", "до"))),
            field("Энергия", opt("energy", [["", "Любая"], ["high", "Бодрые"], ["low", "Спокойные"]])),
            field("Давно не слушали", opt("quiet", [[0, "Не важно"], [1, "Месяц"], [2, "Два месяца"], [3, "Три месяца"], [6, "Полгода"], [12, "Год"]])),
            field("Когда добавлена", opt("added", [["", "Не важно"], ["month", "За последний месяц"], ["old", "Больше полугода назад"]])),
            field("Порядок", opt("order", [["random", "Вперемешку"], ["old", "Сначала самые забытые"], ["new", "Сначала новые"], ["tempo", "От медленных к быстрым"], ["often", "Сначала частые"]])),
            field("Сколько песен", opt("limit", [[25, "25"], [30, "30"], [50, "50"], [100, "100"], [200, "200"]])),
            field("Обновлять", often)),
          res,
          h("div", { class: "raf-row" },
            ui.button(r.uri ? "Сохранить и обновить" : "Создать плейлист", () => {
              if (!r.name.trim()) return name.focus();
              const old = rules().find((y) => y.id === r.id), x = { ...r, name: r.name.trim(), id: r.id || Date.now() };
              form = null; save(x);
              if (x.uri && old && old.name !== x.name) R.svc("PlaylistAPI").updateDetails(x.uri, { name: x.name }).catch((e) => warn("имя плейлиста", e));
              update(x);
            }, { kind: "primary" }),
            ui.button("Посмотреть, что попадёт", async (e) => {
              const b = e.currentTarget; b.disabled = true;
              try {
                const { list, found } = await collect({ ...r }, (t) => { res.textContent = t; });
                res.textContent = found ? `Подходит ${songs(found)}. Например: ${list.slice(0, 4).map((t) => `${((t.artists || [])[0] || {}).name || ""} – ${t.name}`).join(", ")}` : "Под правило не подошла ни одна песня.";
              } catch (err) { res.textContent = "Не получилось: " + err.message; }
              b.disabled = false;
            }),
            ui.button("Отмена", () => { form = null; paint(); })));
      };
      const row = (r) => h("div", { class: "raf-setting" },
        h("div", { class: "raf-setting-text" }, h("div", { class: "raf-setting-label" }, r.name), h("div", { class: "raf-setting-hint" }, busy.get(r.id) || r.note || (r.t ? `${songs(r.n || 0)}, обновлён ${ui.when(r.t)}` : ""))),
        h("div", { class: "raf-row", style: { justifyContent: "flex-end", flexWrap: "nowrap" } },
          r.uri && !r.gone ? ui.button("Открыть", () => { hub.close(); R.navigate(r.uri); }) : null,
          ui.button("Обновить", () => update(rules().find((x) => x.id === r.id) || r)),
          h("button", { class: "raf-iconbtn", title: "Изменить правило", "aria-label": "Изменить правило", onClick: () => { form = { ...BASE, ...r }; paint(); } }, icon("gear", 16)),
          h("button", { class: "raf-iconbtn", title: "Больше не обновлять. Сам плейлист останется", "aria-label": "Убрать правило", onClick: () => { drop(r.id); R.toast(`«${r.name}» больше не обновляется, сам плейлист остался`); } }, icon("close", 16))));
      paint = () => {
        if (!box.isConnected && box.childNodes.length) return;
        if (form) { if (form !== box._form) { box._form = form; box.replaceChildren(editor()); } return; }
        box._form = null;
        const list = rules();
        box.replaceChildren(...[
          list.length ? h("div", { class: "raf-group" }, list.map(row)) : null,
          list.length ? ui.note("Песни в этих плейлистах меняет Rafferty. Свои туда лучше не добавлять: при обновлении они уйдут.") : null,
          h("h2", { class: "raf-h" }, list.length ? "Добавить ещё" : "С чего начать"),
          h("div", { class: "raf-group" }, READY.map(([name, text, r]) => ui.row(name, text, ui.button("Выбрать", () => { form = { ...r, name: name === "Своё правило" ? "Мой плейлист" : name }; paint(); })))),
        ].filter(Boolean));
      };
      paint();
      return box;
    };
    ctx.onStop(() => { this.panel = null; paint = () => {}; });
    if (DEV) R.devTests.smart = async () => {
      const out = {};
      for (const [name, , r] of READY.slice(0, 4)) {
        const t = performance.now();
        try { const x = await collect(r); out[name] = { found: x.found, took: Math.round(performance.now() - t), uniq: new Set(x.list.map((y) => y.uri)).size }; } catch (e) { out[name] = String(e); }
      }
      return out;
    };
  },
});
