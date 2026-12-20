// Чистка плейлистов: находит повторы и недоступные песни, недоступные меняет на те же песни
// из другого релиза. Без подтверждения ничего не трогает.

plugins.define({
  id: "cleaner",
  name: "Чистка плейлистов",
  category: "lists",
  icon: "broom",
  description: "Находит в плейлистах повторы и недоступные песни. Недоступные меняет на те же песни из другого релиза, а что удалить, решаете вы.",
  settings: [],

  start(ctx) {
    const norm = (s) => String(s || "").toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();
    const artistOf = (t) => (t.artists && t.artists[0] && t.artists[0].name) || "";
    const artists = (t) => (t.artists || []).map((a) => a.name).filter(Boolean).join(", ");

    const load = (uri) => lib.tracks(uri);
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
      const sel = ui.playlists(() => check(), { value: lib.here() || "" });

      const check = async () => {
        const uri = sel.value;
        if (!uri) { out.replaceChildren(); return; }
        const name = sel.names.get(uri) || "";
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
        const group = (title, list, rows) => {
          if (!list.length) return null;
          const boxes = new Map(), full = () => list.every((t) => chosen.has(t));
          const all = ui.button("", () => {
            const on = !full();
            for (const t of list) { on ? chosen.add(t) : chosen.delete(t); boxes.get(t).checked = on; }
            armed = false; label(); mark();
          });
          const mark = () => { all.lastChild.textContent = full() ? "Снять все" : "Выбрать все"; };
          const body = list.map((t) => {
            const box = h("input", { type: "checkbox" });
            boxes.set(t, box);
            box.checked = chosen.has(t);
            box.addEventListener("change", () => { box.checked ? chosen.add(t) : chosen.delete(t); armed = false; label(); mark(); });
            const row = h("label", { class: "raf-listrow", style: { justifyContent: "flex-start", cursor: "pointer" } }, box, h("span", { title: `${artists(t)} – ${t.name}` }, `${t.name || "Без названия"}${artists(t) ? " – " + artists(t) : ""}`));
            rows.set(t, row);
            return row;
          });
          mark();
          return h("div", null, h("div", { class: "raf-row", style: { margin: "8px 0", justifyContent: "space-between" } }, h("h2", { style: { fontSize: "20px", margin: "0" } }, `${title}: ${list.length}`), all), body);
        };
        // Недоступные: сразу ищем ту же песню в другом релизе
        const twins = new Map(), rows = new Map(), found = h("p", { class: "raf-muted" }, "Ищу замену недоступным…");
        const fix = ui.button("Заменить", async () => {
          fix.disabled = true;
          let n = 0, bad = null;
          const pl = R.svc("PlaylistAPI"), have = new Set(items.map((t) => t.uri));
          for (const [t, x] of twins) {
            try {
              // Сначала ставим новую на то же место и только потом убираем старую
              if (!have.has(x.uri)) await pl.add(uri, [x.uri], { before: { uid: t.uid } });
              await pl.remove(uri, [{ uri: t.uri, uid: t.uid }]);
              have.add(x.uri); n++;
            } catch (e) { bad = e; }
          }
          R.toast(bad ? `Заменил ${n} из ${twins.size}: ${bad.message}` : `Заменил ${songs(n)} в «${name}»`, { kind: bad ? "err" : "ok" });
          check();
        }, { kind: "primary", iconName: "refresh" });
        fix.hidden = true;
        const replace = dead.length ? h("div", { class: "raf-stack" }, found, h("div", { class: "raf-row" }, fix)) : null;
        if (dead.length) (async () => {
          let done = 0;
          await pool(dead.slice(0, 200), 3, async (t) => {
            if (sel.value !== uri) return;
            try {
              const x = await lib.twin(t), row = rows.get(t);
              if (x) { twins.set(t, x); if (row) row.append(h("small", { class: "raf-twin" }, "есть: " + (x.album || x.name))); }
            } catch (e) { warn("замена", e); }
            found.textContent = `Ищу замену недоступным: ${++done} из ${dead.length}`;
          });
          found.textContent = twins.size ? `Нашёл в других релизах: ${twins.size} из ${dead.length}. Новые песни встанут на те же места.` : "В других релизах этих песен нет: остаётся ждать или убрать их.";
          fix.hidden = !twins.size; fix.lastChild.textContent = `Заменить ${songs(twins.size)}`;
        })();
        label();
        out.replaceChildren(...[group("Недоступные", dead, rows), replace, group("Повторы", dup, rows), h("div", { class: "raf-row" }, del)].filter(Boolean));
      };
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
