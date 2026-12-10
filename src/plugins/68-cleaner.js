// Чистка плейлистов: находит повторы и недоступные песни. Ничего не удаляет без подтверждения.

plugins.define({
  id: "cleaner",
  name: "Чистка плейлистов",
  category: "tools",
  icon: "broom",
  description: "Находит в плейлисте одинаковые песни и те, что больше нельзя послушать. Вы отмечаете, что убрать, и подтверждаете: сам плагин ничего не удаляет.",
  settings: [],

  start(ctx) {
    const norm = (s) => String(s || "").toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();
    const artistOf = (t) => (t.artists && t.artists[0] && t.artists[0].name) || "";
    const artists = (t) => (t.artists || []).map((a) => a.name).filter(Boolean).join(", ");

    const load = async (uri) => {
      const out = [];
      for (let offset = 0; offset < 10000;) {
        const r = await R.svc("PlaylistAPI").getContents(uri, { limit: 500, offset });
        const items = (r && r.items) || [];
        out.push(...items);
        offset += items.length;
        if (!items.length || offset >= (Number(r.totalLength) || 0)) break;
      }
      return out;
    };
    // Первая копия остаётся, остальные — кандидаты на удаление
    const analyse = (items) => {
      const seen = new Set(), dup = [], dead = [];
      for (const t of items) {
        if (!t || !t.uri || !t.uid) continue;
        if (t.isPlayable === false) { dead.push(t); continue; }
        const keys = [t.uri, t.name && artistOf(t) ? norm(t.name) + "|" + norm(artistOf(t)) : null].filter(Boolean);
        if (keys.some((k) => seen.has(k))) dup.push(t);
        keys.forEach((k) => seen.add(k));
      }
      return { dup, dead };
    };

    this.panel = () => {
      const out = h("div", { class: "raf-section" });
      const sel = h("select", { class: "raf-select" }, h("option", { value: "" }, "Загружаю плейлисты…"));
      let lists = [];
      (async () => {
        try {
          const r = await R.svc("RootlistAPI").getContents({ flatten: true });
          lists = (r.items || []).filter((x) => x.type === "playlist" && x.uri && (x.isOwnedBySelf || x.canEditItems));
          sel.replaceChildren(h("option", { value: "" }, lists.length ? "Выберите плейлист" : "Своих плейлистов нет"), ...lists.map((x) => h("option", { value: x.uri }, x.name)));
        } catch (e) { sel.replaceChildren(h("option", { value: "" }, "Не удалось загрузить плейлисты")); warn("чистка", e); }
      })();

      const check = async () => {
        const uri = sel.value;
        if (!uri) { out.replaceChildren(); return; }
        const name = (lists.find((x) => x.uri === uri) || {}).name || "";
        out.replaceChildren(h("p", { class: "raf-muted" }, "Проверяю…"));
        let items;
        try { items = await load(uri); } catch (e) { out.replaceChildren(h("p", { class: "raf-muted" }, "Не удалось прочитать плейлист: " + e.message)); return; }
        if (sel.value !== uri) return;
        const { dup, dead } = analyse(items);
        if (!dup.length && !dead.length) { out.replaceChildren(h("p", { class: "raf-muted" }, `Песен: ${items.length}. Повторов и недоступных нет.`)); return; }
        const chosen = new Set(dup);   // повторы отмечены, недоступные — на усмотрение
        let armed = false;
        const del = ui.button("", async () => {
          if (!chosen.size) return;
          if (!armed) { armed = true; label(); return; }
          del.disabled = true;
          const list = [...chosen];
          try {
            for (let i = 0; i < list.length; i += 100) await R.svc("PlaylistAPI").remove(uri, list.slice(i, i + 100).map((t) => ({ uri: t.uri, uid: t.uid })));
            R.toast(`Убрал из «${name}» песен: ${list.length}`, { kind: "ok" });
            check();
          } catch (e) { R.toast("Не получилось: " + e.message, { kind: "err" }); del.disabled = false; armed = false; label(); }
        }, { kind: "danger", iconName: "trash" });
        const label = () => { del.lastChild.textContent = !chosen.size ? "Ничего не отмечено" : armed ? `Точно убрать ${chosen.size} из «${name}»? Нажмите ещё раз` : `Убрать отмеченные: ${chosen.size}`; };
        const group = (title, list) => list.length ? h("div", null, h("h2", { style: { fontSize: "20px", margin: "8px 0" } }, `${title}: ${list.length}`),
          list.slice(0, 200).map((t) => {
            const box = h("input", { type: "checkbox" });
            box.checked = chosen.has(t);
            box.addEventListener("change", () => { box.checked ? chosen.add(t) : chosen.delete(t); armed = false; label(); });
            return h("label", { class: "raf-listrow", style: { justifyContent: "flex-start", cursor: "pointer" } }, box, h("span", { title: `${artists(t)} – ${t.name}` }, `${t.name || "Без названия"}${artists(t) ? " – " + artists(t) : ""}`));
          })) : null;
        label();
        out.replaceChildren(...[group("Повторы", dup), group("Недоступные", dead), h("div", { class: "raf-row" }, del)].filter(Boolean));
      };
      sel.addEventListener("change", check);
      return h("div", { class: "raf-section" }, sel, out);
    };
    ctx.onStop(() => { this.panel = null; });

    if (DEV) R.devTests.cleaner = async () => {
      const r = await R.svc("RootlistAPI").getContents({ flatten: true });
      const own = (r.items || []).filter((x) => x.type === "playlist" && x.isOwnedBySelf).slice(0, 3);
      const res = [];
      for (const p of own) { const it = await load(p.uri); const a = analyse(it); res.push({ n: it.length, dup: a.dup.length, dead: a.dead.length, uid: !!(it[0] && it[0].uid), artists: !!(it[0] && it[0].artists) }); }
      return res;
    };
  },
});
