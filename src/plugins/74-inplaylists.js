// «Уже в плейлистах»: значок у песен, которые уже лежат в ваших плейлистах, и где именно.

plugins.define({
  id: "inplaylists",
  name: "Уже в плейлистах",
  category: "tools",
  icon: "inlist",
  tags: ["плейлист", "повторы", "где лежит"],
  description: "Помечает песни, которые уже есть в ваших плейлистах. Нажмите на значок, чтобы увидеть, в каких именно, и открыть нужный.",
  settings: [{ key: "similar", type: "toggle", label: "Узнавать ту же песню из другого релиза", default: true }],

  start(ctx) {
    const ROW = '[data-testid="tracklist-row"]';
    ctx.css(`
${ROW} [aria-colindex="2"].raf-inl-cell { position: relative; padding-right: 32px; }
.raf-inl { position: absolute; right: 2px; top: 50%; width: 28px; height: 28px; margin-top: -14px; display: grid; place-items: center; padding: 0; border: 0; border-radius: 50%; background: none; color: var(--text-subdued, #b3b3b3); cursor: pointer; }
.raf-inl:hover { color: var(--text-base, #fff); background: rgba(127,127,127,.2); }
.raf-inl-pop { max-height: 300px; overflow: auto; }`);
    let byUri = new Map(), byName = new Map(), ready = false;
    const key = (name, artist) => lib.norm(name) + "|" + String(artist || "").toLowerCase().trim();
    const put = (m, k, p) => { const l = m.get(k); if (!l) m.set(k, [p]); else if (!l.includes(p)) l.push(p); };
    const build = async (fresh) => {
      const s = await lib.snapshot(fresh), u = new Map(), n = new Map(), auto = new Set((settings.get("p:smart:rules", []) || []).map((r) => r.uri));
      for (const l of s.lists) {
        if (auto.has(l.uri)) continue;   // умные плейлисты собираются сами, отмечать их песни незачем
        for (const x of l.uris) { put(u, x, l); const m = s.meta.get(x); if (m) put(n, key(m[0], m[1].split(", ")[0]), l); }
      }
      byUri = u; byName = n; ready = true;
      mark();
    };
    // Адрес песни в разметке не написан, берём его из данных, по которым Spotify нарисовал строку
    const uriOf = (row) => {
      const k = Object.keys(row).find((x) => x.startsWith("__reactFiber$"));
      for (let f = k && row[k], i = 0; f && i < 14; f = f.return, i++) {
        const p = f.memoizedProps;
        if (!p || typeof p !== "object") continue;
        for (const v of [p.uri, p.item && p.item.uri, p.track && p.track.uri, p.data && p.data.uri]) if (typeof v === "string" && v.startsWith("spotify:track:")) return v;
      }
      return null;
    };
    const find = (row, cell) => {
      const title = cell.querySelector('[dir="auto"]'), artist = cell.querySelector('a[href^="/artist/"]');
      const sig = (title ? title.textContent : "") + "|" + (artist ? artist.textContent : "");
      return { sig, get: () => { const u = uriOf(row); return (u && byUri.get(u)) || (ctx.get("similar") && title && byName.get(key(title.textContent, artist ? artist.textContent : (ctx._artist || "")))) || []; } };
    };
    const clear = (cell) => { const b = cell.querySelector(":scope > .raf-inl"); if (b) b.remove(); cell.classList.remove("raf-inl-cell"); };
    const open = (btn, lists) => ui.popover(btn, h("div", { class: "raf-pop-menu raf-inl-pop" }, h("div", { class: "raf-pop-title" }, "Уже лежит здесь"),
      lists.map((l) => ui.button(l.name, () => { ui.closePopover(); R.navigate(l.uri); }))));
    let gen = 0;
    const mark = () => {
      if (!ready) return;
      const here = lib.here(), g = `${gen}|${here}`;
      // На странице исполнителя у строк нет имени исполнителя: он один на всю страницу
      const at = document.querySelector('[data-testid="artist-page"] h1, [data-testid="adaptiveEntityTitle"]');
      ctx._artist = /^\/artist\//.test((R.platform.getHistory().location || {}).pathname || "") && at ? at.textContent : "";
      for (const row of document.querySelectorAll(ROW)) {
        const cell = row.querySelector('[aria-colindex="2"]');
        if (!cell) continue;
        const f = find(row, cell), sig = g + "|" + f.sig;
        if (cell._rafInl === sig && (!cell._rafHas || cell.querySelector(":scope > .raf-inl"))) continue;
        cell._rafInl = sig;
        const lists = f.get().filter((l) => l.uri !== here);
        clear(cell);
        cell._rafHas = !!lists.length;
        if (!lists.length) continue;
        const names = lists.map((l) => l.name), btn = h("button", { class: "raf-inl", tabindex: "-1", title: "Уже в плейлистах: " + names.slice(0, 5).join(", ") + (names.length > 5 ? ` и ещё ${names.length - 5}` : ""), "aria-label": "Уже в плейлистах: " + names.join(", ") }, icon("inlist", 17));
        for (const ev of ["pointerdown", "mousedown", "dblclick", "click"]) btn.addEventListener(ev, (e) => { e.stopPropagation(); if (ev === "click") open(btn, lists); });
        cell.append(btn); cell.classList.add("raf-inl-cell");
      }
    };
    ctx.watch(ROW, mark);
    ctx.onSetting("similar", () => { gen++; mark(); });
    lib.watchEdits();
    ctx.on(lib, "playlist", () => { gen++; build(false).catch((e) => warn("уже в плейлистах", e)); });
    // Плейлисты читаем не сразу: запуск Spotify важнее
    const go = () => build(false).catch((e) => { warn("уже в плейлистах", e); ctx.timeout(go, 120000); });
    ctx.timeout(() => requestIdleCallback(go, { timeout: 8000 }), DEV ? 4000 : 15000);
    const hourly = R.after(36e5, function again() { gen++; build(true).catch(() => {}); ctx.onStop(R.after(36e5, again)); });
    ctx.onStop(hourly);
    ctx.onStop(() => { ready = false; document.querySelectorAll(ROW + " .raf-inl-cell").forEach((c) => { clear(c); delete c._rafInl; }); });
    if (DEV) R.devTests.inplaylists = async () => {
      if (!ready) await build(false);
      mark();
      const rows = [...document.querySelectorAll(ROW)];
      return { songs: byUri.size, rows: rows.length, marks: document.querySelectorAll(".raf-inl").length, uris: rows.slice(0, 5).map((r) => !!uriOf(r)), path: (R.platform.getHistory().location || {}).pathname };
    };
  },
});
