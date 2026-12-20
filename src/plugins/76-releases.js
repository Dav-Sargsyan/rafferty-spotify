// Новинки и дискография. Новинки: всё, что выпустили ваши исполнители, на одной странице и без
// подкастов. Дискография: все релизы исполнителя списком по годам, кнопка на его странице.

plugins.define({
  id: "releases",
  name: "Новинки и дискография",
  category: "tools",
  icon: "fresh",
  tags: ["новые релизы", "альбомы", "синглы", "дискография"],
  description: "Новые альбомы и синглы исполнителей, на которых вы подписаны или которых часто слушаете, без подкастов. А на странице исполнителя появляется кнопка «Все релизы»: вся дискография по годам.",
  settings: [],

  start(ctx) {
    const DAY = 864e5;
    const time = (x) => new Date(x.date || 0).getTime() || 0;
    const fail = (e) => R.toast("Не получилось: " + e.message, { kind: "err" });
    const kind = (x) => ({ "сингл": "single", EP: "single", "альбом": "album", "сборник": "comp" })[ui.relType(x.type)];
    const KINDS = [["all", "Всё"], ["album", "Альбомы"], ["single", "Синглы и EP"]];

    // Один и тот же релиз Spotify часто держит в двух копиях: с пометкой E и без
    const unique = (list) => {
      const seen = new Map();
      for (const x of list) { const k = lib.norm(x.name) + "|" + ((x.artists[0] || {}).uri || "") + "|" + x.type + "|" + String(x.date).slice(0, 10); if (!seen.has(k)) seen.set(k, x); }
      return [...seen.values()];
    };

    // ---------- Новинки ----------
    let loading = null;
    const load = (say, force) => (loading ||= (async () => {
      const c = await store.get("releases");
      if (!force && c && Date.now() - c.t < 6 * 36e5) return c.list;
      const all = new Map(), from = Date.now() - 120 * DAY, put = (x) => { if (time(x) > from && time(x) < Date.now() + DAY) all.set(x.uri, { ...x, artists: x.artists.slice(0, 4) }); };
      let feed = true, done = 0;
      try { (await lib.followed()).forEach(put); } catch (e) { feed = false; warn("новинки", e); }
      const fav = await lib.favArtists(40);
      let bad = 0;
      await pool(fav, 5, async (a) => {
        try { (await lib.discography(a.uri, 5, a)).forEach(put); } catch (e) { bad++; warn("новинки " + a.name, e); }
        say(`Смотрю, что нового: ${++done} из ${fav.length}`);
      });
      if (!feed && (!fav.length || bad === fav.length)) throw new Error("Spotify не отвечает");
      const list = unique([...all.values()].sort((a, b) => time(b) - time(a)));
      await store.set("releases", { t: Date.now(), list }).catch(() => {});
      return list;
    })().finally(() => { loading = null; }));

    const groups = (list) => {
      const today = new Date().setHours(0, 0, 0, 0), out = [["Сегодня и вчера", []], ["На этой неделе", []], ["За месяц", []], ["Раньше", []]];
      for (const x of list) { const d = (today - time(x)) / DAY; out[d <= 1 ? 0 : d <= 7 ? 1 : d <= 31 ? 2 : 3][1].push(x); }
      return out.filter((g) => g[1].length);
    };
    const freshBody = (close) => {
      let list = null, show = ctx.get("kind") || "all";
      const box = h("div", { class: "raf-stack raf-fresh" }), wait = ui.loading("Смотрю, что нового…");
      const chips = ui.chips(KINDS, show, (k) => { show = k; ctx.set("kind", k); draw(); });
      const get = async (force) => {
        wait.lastChild.textContent = "Смотрю, что нового…"; box.replaceChildren(wait);
        try { list = await load((t) => { wait.lastChild.textContent = t; }, force); draw(); }
        catch (e) { box.replaceChildren(ui.note("Новинки не загрузились: " + e.message), h("div", { class: "raf-row" }, ui.button("Попробовать ещё раз", () => get(true)))); }
      };
      const draw = () => {
        if (!list) return;
        const part = list.filter((x) => show === "all" || kind(x) === show || (show === "album" && kind(x) === "comp"));
        const head = h("div", { class: "raf-row raf-fresh-top" }, chips, h("span", { class: "raf-grow" }), ui.button("Обновить", () => get(true), { iconName: "refresh" }));
        if (!part.length) return box.replaceChildren(head, ui.note(list.length ? "Такого за последние месяцы не выходило." : "Пока пусто. Подпишитесь на исполнителей или послушайте любимых: их новые релизы появятся здесь."));
        box.replaceChildren(head, ...groups(part).map(([t, l]) => h("section", null, h("h2", { class: "raf-h" }, t), h("div", { class: "raf-rels" }, l.map((x) => ui.release(x, { sub: `${x.artists.map((a) => a.name).join(", ")}, ${ui.relType(x.type)}`, onOpen: close }))))));
      };
      get(false);
      return box;
    };
    ctx.css(`.raf-fresh { gap: 34px !important; }
.raf-fresh section .raf-h { margin-bottom: 20px; }`);
    let sheet = null;
    const openFresh = () => {
      if (sheet && sheet.open) return sheet.close();
      sheet = R.sheet({ title: "Новинки", build: (body, s) => body.append(freshBody(() => { s.close(); hub.close(); })), onClose: () => paintTile() });
    };
    ctx.hotkey("ctrl+shift+n", openFresh, "Новинки");
    const side = ui.sideTile({ order: 2, icon: "fresh", kind: "is-fresh", name: "Новинки", title: "Новинки (Ctrl+Shift+N)", onOpen: openFresh });
    // Сколько вышло за неделю, берём из прошлой загрузки: ради подписи в сеть не ходим
    const paintTile = async () => {
      side.sub.textContent = "От ваших исполнителей";
      const c = await store.get("releases").catch(() => null), n = c && c.list ? c.list.filter((x) => time(x) > Date.now() - 7 * DAY).length : 0;
      if (n) side.sub.textContent = `${n} ${plural(n, "релиз", "релиза", "релизов")} за неделю`;
    };
    paintTile();
    ctx.onStop(() => { side.remove(); if (sheet) sheet.close(); });
    this.panel = () => h("div", { class: "raf-row" }, ui.button("Открыть новинки", openFresh, { kind: "primary" }));

    // ---------- Дискография ----------
    const tracksOf = async (list, say) => {
      const out = new Array(list.length).fill(null);
      let done = 0;
      await pool(list, 4, async (x, i) => { try { out[i] = (await lib.album(x.uri)).map((t) => t.uri); } catch (e) { warn("альбом " + x.name, e); } say(`${++done} из ${list.length}`); });
      return [...new Set(out.flat().filter(Boolean))];
    };
    const openDisco = (uri, name) => R.sheet({ title: name, build: (body, s) => {
      let list = null, show = "all", newest = true;
      const part = () => { const l = list.filter((x) => show === "all" || kind(x) === show); return newest ? l : l.slice().reverse(); };
      const act = (label, ic, fn) => ui.button(label, async (e) => {
        const b = e.currentTarget, was = b.lastChild.textContent; b.disabled = true;
        try { const l = part(); await fn(await tracksOf(l, (t) => { b.lastChild.textContent = "Собираю: " + t; })); } catch (err) { fail(err); }
        b.disabled = false; b.lastChild.textContent = was;
      }, { iconName: ic, kind: ic === "play" ? "primary" : "ghost" });
      const order = ui.chips([["new", "Сначала новые"], ["old", "Сначала старые"]], "new", (k) => { newest = k === "new"; draw(); });
      const chips = ui.chips([...KINDS, ["comp", "Сборники"]], show, (k) => { show = k; draw(); });
      const out = h("div");
      const draw = () => {
        const years = new Map();
        for (const x of part()) { const y = String(x.date || "").slice(0, 4) || "Без даты"; years.set(y, [...(years.get(y) || []), x]); }
        out.replaceChildren(...(years.size ? [...years].flatMap(([y, l]) => [h("h2", null, y), h("div", { class: "raf-rels" }, l.map((x) => ui.release(x, { sub: `${ui.relType(x.type)}, ${songs(x.total)}`, onOpen: s.close })))]) : [ui.note("Таких релизов нет.")]));
      };
      body.append(ui.loading("Загружаю релизы…"));
      lib.discography(uri).then((l) => {
        if (!s.open) return;
        list = unique(l.sort((a, b) => time(b) - time(a)));
        s.tools.append(act("Слушать всё", "play", async (u) => { if (!u.length) throw new Error("нет доступных песен"); await player.playOwn(u.slice(0, 500), "discography"); R.toast(u.length > 500 ? "Играют первые 500 песен" : `Играет ${songs(u.length)}`); }),
          act("Собрать в плейлист", "plus", async (u) => { if (!u.length) throw new Error("нет доступных песен"); const p = await lib.create(`${name}: все песни`, u); s.close(); R.navigate(p); }));
        body.replaceChildren(h("div", { class: "raf-row", style: { marginBottom: "26px" } }, chips, h("span", { class: "raf-grow" }), order), out);
        draw();
      }, (e) => body.replaceChildren(ui.note("Релизы не загрузились: " + e.message)));
    } });
    const here = () => { const m = /^\/artist\/(\w+)/.exec((R.platform.getHistory().location || {}).pathname || ""); return m ? m[1] : null; };
    const btn = h("button", { class: "raf-disco-btn", onClick: () => { const id = here(), t = document.querySelector('[data-testid="adaptiveEntityTitle"], main h1'); if (id) openDisco("spotify:artist:" + id, (t && t.textContent) || "Дискография"); } }, "Все релизы");
    ctx.css(`.raf-disco-btn { flex: none; height: 32px; padding: 0 16px; margin-inline: 4px; border: 1px solid var(--essential-subdued, #7c7c7c); border-radius: 999px; background: none; color: var(--text-base, #fff); font: 700 14px var(--raf-font); white-space: nowrap; cursor: pointer; }
.raf-disco-btn:hover { border-color: var(--text-base, #fff); transform: scale(1.03); }`);
    const mount = () => {
      const bar = document.querySelector('[data-testid="action-bar-row"]');
      if (!here() || !bar) { btn.remove(); return; }
      // Встаём перед «…», чтобы не оказаться у правого края
      const more = bar.querySelector('[data-testid="more-button"]');
      const ref = more ? [...bar.children].find((c) => c.contains(more)) : null;
      if (btn.parentElement !== bar || (ref && btn.nextElementSibling !== ref)) ref ? ref.before(btn) : bar.append(btn);
    };
    ctx.watch('[data-testid="action-bar-row"]', mount);
    ctx.onStop(() => { btn.remove(); this.panel = null; });

    if (DEV) R.devTests.releases = async () => {
      const r = {}, t = performance.now();
      try { r.feed = (await lib.followed()).slice(0, 3); } catch (e) { r.feed = String(e); }
      try { const f = await lib.favArtists(3); r.fav = f.length; const d = await lib.discography(f[0].uri); r.disco = { n: d.length, first: d[0], years: new Set(d.map((x) => x.date.slice(0, 4))).size }; r.album = (await lib.album(d[0].uri)).length; } catch (e) { r.disco = String(e); }
      try { const l = await load(() => {}, true); r.list = { n: l.length, newest: l[0] && l[0].date, took: Math.round(performance.now() - t) }; } catch (e) { r.list = String(e); }
      return r;
    };
  },
});
