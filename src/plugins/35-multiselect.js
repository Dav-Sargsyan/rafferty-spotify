// Быстрое выделение песен.
// Зажали ЛКМ на песне и ведёте вверх/вниз — выделяется весь диапазон. Когда выделено две песни и больше,
// обычный клик по строке добавляет/убирает песню, а не сбрасывает остальные. Снять всё — Esc или крестик внизу.
// Слева, где номер и кнопка Play, клик всегда включает песню и ничего не выделяет.
// Выделение настоящее, спотифаевское (как Ctrl+клик): работают его меню и перетаскивание в плейлист.

plugins.define({
  id: "multiselect",
  name: "Выделение песен",
  category: "tools",
  icon: "check",
  tags: ["выделение", "плейлист", "мышь"],
  description: "Помогает выбрать сразу много песен: зажмите кнопку мыши и ведите по списку или щёлкайте с Ctrl. Дальше песни добавляются обычным кликом, а выделенное уходит в плейлист кнопкой внизу или перетаскиванием. Клик слева, по номеру, всегда включает песню.",
  settings: [
    { key: "drag", type: "toggle", label: "Выделение протягиванием", default: true, hint: "Зажмите кнопку мыши на песне и ведите вверх или вниз" },
  ],

  start(ctx) {
    const ROW = '[role="row"][aria-selected]';   // без строки заголовков
    const GUTTER = '[aria-colindex="1"]';

    ctx.css(`
[data-testid="tracklist-row"] ${GUTTER} { cursor: pointer; }
.raf-ms-dragging, .raf-ms-dragging * { user-select: none !important; cursor: ns-resize !important; }
`);

    // Только списки песен. Медиатека слева и карусели на главной — тоже role="grid", и открытый
    // плейлист там отмечен aria-selected: без этой проверки вместо обложек и названий были бы кружки.
    const isTracks = (grid) => !!grid && !grid.closest("#Desktop_LeftSidebar_Id") && !!grid.querySelector('[data-testid="tracklist-row"]');
    const gridOf = (el) => { const g = el && el.closest('[role="grid"]'); return isTracks(g) ? g : null; };
    const rowOf = (el) => el && el.closest(ROW);
    const isSel = (row) => row && row.getAttribute("aria-selected") === "true";
    const idxOf = (row) => Number(row && row.getAttribute("aria-rowindex")) || 0;

    // Несколько выделенных: клик по строке добавляет к ним. С одной песней Spotify ведёт себя как обычно.
    // Строк за краем экрана на странице нет, поэтому помним их номера сами.
    let marks = { grid: null, idx: new Set() }, picked = [];
    const refresh = (grid) => {
      if (!grid) return;
      if (marks.grid !== grid) marks = { grid, idx: new Set() };
      const shown = [...grid.querySelectorAll(ROW)], sel = shown.filter(isSel);
      for (const row of shown) marks.idx[isSel(row) ? "add" : "delete"](idxOf(row));
      if (sel.length) { picked = selection(grid); if (picked.length <= sel.length) marks.idx = new Set(sel.map(idxOf)); }
      else if (!marks.idx.size) picked = [];
      grid.classList.toggle("raf-ms-on", Math.max(picked.length, sel.length) > 1);
      paintBar();
    };
    // Spotify снял выделение сам: песня на экране, а уже не выделена
    const stale = (grid) => [...grid.querySelectorAll(ROW)].some((x) => isSel(x) !== marks.idx.has(idxOf(x)));
    const refreshSoon = (grid) => setTimeout(() => refresh(grid), 40);

    // Ctrl+клик за пользователя: по ячейке названия, мимо ссылок
    const ctrlClick = (row, plain = false) => {
      const cell = row.querySelector('[aria-colindex="2"]') || row.querySelector('[data-testid="tracklist-row"]') || row;
      const r = cell.getBoundingClientRect();
      const o = { bubbles: true, cancelable: true, view: window, ctrlKey: !plain, button: 0, buttons: 1, clientX: r.right - 6, clientY: r.top + r.height / 2 };
      for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
        const e = type.startsWith("pointer") ? new PointerEvent(type, { ...o, pointerId: 1, isPrimary: true }) : new MouseEvent(type, o);
        e.__raf = true;
        cell.dispatchEvent(e);
      }
    };

    // ----- слева от песни: всегда «включить» -----
    // Кнопка Play у Spotify маленькая: промахнулся, и песня выделилась. Теперь включает вся ячейка.
    const gutterOf = (e) => { const g = !e.__raf && e.button === 0 && !e.ctrlKey && !e.shiftKey && !e.metaKey && e.target.closest && e.target.closest(GUTTER); return g && rowOf(g) && gridOf(g) ? g : null; };
    ctx.listen(window, "dblclick", (e) => { if (gutterOf(e)) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
    // Пока выделено несколько песен, обычный клик по любому месту строки тоже добавляет/убирает песню,
    // а не сбрасывает выделение. Ссылки и кнопки (исполнитель, лайк, «…») работают как обычно,
    // Ctrl/Shift+клик — по-спотифаевски. Выделение Spotify ставит на click, поэтому mousedown
    // не трогаем: перетаскивание выделенных песен в плейлист продолжает работать.
    const onRow = (e) => {
      if (e.__raf || e.button !== 0 || e.ctrlKey || e.shiftKey || e.metaKey || e.altKey) return null;
      if (performance.now() - dragEndedAt < 120) return null;   // отпускание после протягивания
      const row = rowOf(e.target);
      const grid = gridOf(row);
      if (!row || !grid || !grid.classList.contains("raf-ms-on")) return null;
      if (e.target.closest('a, button, input, [role="button"], [role="link"]')) return null;
      return row;
    };
    ctx.listen(window, "click", (e) => {
      const gut = gutterOf(e);
      if (gut) {
        const play = gut.querySelector("button");
        if (e.detail > 1) { e.stopImmediatePropagation(); e.preventDefault(); return; }   // второй клик двойного поставил бы паузу
        if (e.target.closest("button") || !play) return;
        e.stopImmediatePropagation(); e.preventDefault();
        if (performance.now() - dragEndedAt >= 120) play.click();
        return;
      }
      const row = onRow(e);
      if (row) {
        e.stopImmediatePropagation(); e.preventDefault();
        ctrlClick(row);
        refreshSoon(gridOf(row));
        return;
      }
      if (!e.__raf && gridOf(e.target)) refreshSoon(gridOf(e.target));
    }, true);
    // Снять всё выделение: обычный клик оставляет одну песню, Ctrl+клик снимает и её
    const clearAll = (grid) => {
      marks.idx.clear(); picked = [];
      const row = grid && (grid.querySelector(`${ROW}[aria-selected="true"]`) || grid.querySelector(ROW));
      if (!row) return;
      ctrlClick(row, true);
      if (isSel(row)) ctrlClick(row); else requestAnimationFrame(() => { if (isSel(row)) ctrlClick(row); });
      refreshSoon(grid);
    };
    ctx.listen(window, "keydown", (e) => {
      if (e.key !== "Escape" || document.querySelector(".raf-lyrics, .raf-hub, .raf-popover")) return;
      const grid = document.querySelector('[role="grid"].raf-ms-on');
      if (grid) clearAll(grid);
    }, true);
    ctx.listen(window, "keyup", (e) => {
      if (e.target && /^(input|textarea)$/i.test(e.target.tagName)) return;
      document.querySelectorAll('[role="grid"]').forEach((g) => { if (isTracks(g)) refresh(g); });
    }, true);

    // ----- что делать с выделенным -----
    // Какие песни выделены, знает только Spotify (строк за краем экрана на странице нет). Спрашиваем его же
    // способом: начинаем «перетаскивание» без мыши, и он сам складывает туда адреса всех выделенных песен.
    const KINDS = ["text/x-spotify-tracks", "text/x-spotify-episodes", "text/x-spotify-local-tracks"];
    const selection = (grid) => {
      const row = grid && grid.querySelector(`${ROW}[aria-selected="true"]`), el = row && row.querySelector('[data-testid="tracklist-row"]');
      if (!el) return [];
      const ask = (quiet) => {
        const dt = new DataTransfer(), e = new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer: dt });
        e.__raf = true;
        const stop = (x) => { if (x === e) x.preventDefault(); };   // «отменённое» перетаскивание не меняет вид страницы
        if (quiet) window.addEventListener("dragstart", stop, true);
        try { el.dispatchEvent(e); } finally { window.removeEventListener("dragstart", stop, true); document.body.removeAttribute("data-dragging-type"); }
        if (!quiet) el.dispatchEvent(new DragEvent("dragend", { bubbles: true, dataTransfer: dt }));
        return KINDS.flatMap((k) => dt.getData(k).split("\n")).filter(Boolean);
      };
      let list = ask(true);
      if (!list.length) list = ask(false);
      const seen = [...grid.querySelectorAll(`${ROW}[aria-selected="true"]`)];
      // Старая или новая версия Spotify может ответить иначе: тогда хотя бы то, что видно
      return list.length >= seen.length ? list : seen.map(lib.rowUri).filter(Boolean);
    };

    const count = h("b"), toList = h("button", { class: "raf-ms-do" }, icon("plus", 18), "В плейлист");
    const bar = h("div", { class: "raf-ms-bar", role: "toolbar", "aria-label": "Выделенные песни" }, count, toList,
      h("button", { class: "raf-ms-x", "aria-label": "Снять выделение", title: "Снять выделение (Esc)", onClick: () => clearAll(now) }, icon("close", 16)));
    let now = null, clock = 0;
    const paintBar = () => {
      const grid = [...document.querySelectorAll('[role="grid"].raf-ms-on')].find(isTracks) || null;
      now = grid;
      if (!grid) { bar.remove(); clearInterval(clock); clock = 0; return; }
      count.textContent = songs(Math.max(picked.length, marks.idx.size));
      place();
      if (bar.isConnected) return;
      document.body.append(bar);
      clearInterval(clock);
      // Ушли на другую страницу или Spotify сам снял выделение — панель не должна остаться
      clock = setInterval(() => { if (!now || !now.isConnected) paintBar(); else if (stale(now)) refresh(now); else place(); }, 500);
    };
    const place = () => {
      const view = document.getElementById("main-view") || document.body, v = view.getBoundingClientRect(), np = document.querySelector('[data-testid="now-playing-bar"]');
      const low = Math.min(v.bottom, np ? np.getBoundingClientRect().top : innerHeight);
      bar.style.left = v.left + v.width / 2 + "px"; bar.style.bottom = innerHeight - low + 16 + "px";
    };
    toList.addEventListener("click", async () => {
      const grid = now, uris = picked.slice();
      if (!uris.length) return R.toast("Не вижу выделенных песен. Выделите их ещё раз", { kind: "err" });
      const list = h("div", { class: "raf-ms-lists" }, ui.loading("Загружаю плейлисты…"));
      const find = h("input", { class: "raf-input", type: "search", placeholder: "Найти плейлист", "aria-label": "Найти плейлист" });
      const put = async (name, add) => {
        ui.closePopover(); toList.disabled = true;
        try {
          const n = await add();
          R.toast(!n ? `Все эти песни уже есть в «${name}»` : `Добавлено в «${name}»: ${songs(n)}` + (n < uris.length ? `, остальные там уже были` : ""), { kind: "ok" });
          clearAll(grid);
        } catch (e) { warn("выделенное в плейлист", e); R.toast("Не получилось добавить: " + e.message, { kind: "err" }); }
        toList.disabled = false;
      };
      const fresh = () => { const name = find.value.trim() || "Подборка от " + new Date().toLocaleDateString(LANG, { day: "numeric", month: "long" }); put(name, async () => { await lib.create(name, [...new Set(uris)]); return new Set(uris).size; }); };
      const pop = ui.popover(toList, h("div", { class: "raf-ms-pick" }, h("div", { class: "raf-pop-title" }, `Куда добавить ${uris.length} ${plural(uris.length, "песню", "песни", "песен")}`), find, list));
      pop.style.top = "auto"; pop.style.bottom = innerHeight - toList.getBoundingClientRect().top + 14 + "px";   // список растёт вверх
      find.focus();
      try {
        const here = lib.here(), auto = new Set((settings.get("p:smart:rules", []) || []).map((r) => r.uri)), all = (await lib.playlists({ own: true })).filter((p) => p.uri !== here && !auto.has(p.uri));
        const row = (ic, name, fn) => h("button", { class: "raf-ms-list", onClick: fn }, icon(ic, 18), h("span", null, name));
        const draw = () => {
          const q = find.value.trim().toLowerCase(), hit = all.filter((p) => p.name.toLowerCase().includes(q));
          list.replaceChildren(row("plus", q ? `Новый плейлист «${find.value.trim()}»` : "Новый плейлист", fresh),
            ...("любимые треки".includes(q) && !/^\/collection/.test((R.platform.getHistory().location || {}).pathname || "") ? [row("heart", "Любимые треки", () => put("Любимые треки", () => lib.likeNew(uris)))] : []),
            ...hit.map((p) => row("text", p.name, () => put(p.name, () => lib.addNew(p.uri, uris)))));
        };
        find.addEventListener("input", draw);
        draw();
      } catch (e) { list.replaceChildren(ui.note("Плейлисты не загрузились: " + e.message)); }
    });
    ctx.css(`
.raf-ms-bar { position: fixed; z-index: 60; transform: translateX(-50%); display: flex; align-items: center; gap: 6px; padding: 6px 6px 6px 20px; border-radius: 999px; background: #26242c; color: #fff;
  box-shadow: 0 14px 40px rgba(0,0,0,.5), inset 0 0 0 1px rgba(255,255,255,.1); font: 600 14px var(--raf-font); white-space: nowrap; animation: raf-ms-in .2s var(--raf-ease); }
@keyframes raf-ms-in { from { opacity: 0; translate: 0 8px; } }
.raf-ms-bar b { margin-right: 12px; font-weight: 600; font-variant-numeric: tabular-nums; }
.raf-ms-do { display: inline-flex; align-items: center; gap: 8px; height: 38px; padding: 0 18px 0 14px; border: 0; border-radius: 999px; background: #fff; color: #000; font: inherit; cursor: pointer; }
.raf-ms-do:hover { background: #e9e9ec; }
.raf-ms-do:disabled { opacity: .5; cursor: default; }
.raf-ms-x { display: grid; place-items: center; width: 38px; height: 38px; border: 0; border-radius: 50%; background: none; color: rgba(255,255,255,.75); cursor: pointer; }
.raf-ms-x:hover { background: rgba(255,255,255,.1); color: #fff; }
.raf-ms-pick { display: grid; gap: 10px; width: 300px; }
.raf-ms-pick .raf-pop-title { padding: 0 2px; }
.raf-ms-lists { max-height: min(46vh, 380px); overflow: auto; margin: 0 -8px; scrollbar-width: thin; }
.raf-ms-list { display: flex; align-items: center; gap: 12px; width: 100%; padding: 10px; border: 0; border-radius: 10px; background: none; color: #fff; font: 600 14px var(--raf-font); text-align: left; cursor: pointer; }
.raf-ms-list:hover, .raf-ms-list:focus-visible { background: rgba(255,255,255,.09); outline: 0; }
.raf-ms-list svg { flex: none; opacity: .75; }
.raf-ms-list span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.raf-ms-dragging .raf-ms-bar { pointer-events: none; }
`);
    ctx.onStop(() => { clearInterval(clock); bar.remove(); });

    // ----- протягивание -----
    let drag = null;   // { grid, anchor, toggled:Set<idx>, x, y, moved, active }
    let dragEndedAt = -1e9;
    const beginDrag = (e) => {
      if (!ctx.get("drag")) return;
      const row = rowOf(e.target);
      const grid = gridOf(row);
      if (!row || !grid) return;
      drag = { grid, anchor: idxOf(row), anchorRow: row, toggled: new Set(), x: e.clientX, y: e.clientY, moved: false, active: false };
    };
    ctx.listen(window, "pointerdown", (e) => {
      if (e.__raf || e.button !== 0 || drag) return;
      const t = e.target;
      // Ссылки и кнопки внутри строки (исполнитель, лайк, «…») работают как обычно
      if (!rowOf(t) || !gridOf(t) || t.closest('a, button, input, [role="button"]')) return;
      // Выделенную песню тащат, чтобы положить в плейлист: не мешаем, куда бы ни повели мышь
      if (isSel(rowOf(t))) return;
      beginDrag(e);
    }, true);

    const startSelecting = () => {
      drag.active = true;
      document.documentElement.classList.add("raf-ms-dragging");
      // Начальная песня тоже должна быть выделена
      if (!isSel(drag.anchorRow)) {
        const grid = drag.grid;
        const anySel = grid.querySelector(`${ROW}[aria-selected="true"]`);
        ctrlClick(drag.anchorRow, !anySel);
        drag.toggled.add(drag.anchor);
      }
      refreshSoon(drag.grid);
    };

    // Вертикальное движение — выделяем; горизонтальное — пусть Spotify тащит песни в плейлист
    ctx.listen(window, "dragstart", (e) => {
      if (!drag || e.__raf) return;
      const dx = Math.abs(e.clientX - drag.x), dy = Math.abs(e.clientY - drag.y);
      if (drag.active || dy >= dx) { e.preventDefault(); e.stopImmediatePropagation(); if (!drag.active) startSelecting(); }
      else drag = null;
    }, true);

    ctx.listen(window, "pointermove", (e) => {
      if (!drag || e.__raf) return;
      if (!(e.buttons & 1)) { endDrag(); return; }
      const dy = Math.abs(e.clientY - drag.y), dx = Math.abs(e.clientX - drag.x);
      if (!drag.active) {
        if (dy > 8 && dy > dx) startSelecting(); else return;
      }
      if (!drag.moved) { drag.moved = true; document.documentElement.classList.add("raf-ms-dragging"); }
      const under = document.elementFromPoint(drag.x, e.clientY);
      const row = rowOf(under);
      if (!row || gridOf(row) !== drag.grid) return;
      const cur = idxOf(row);
      const lo = Math.min(drag.anchor, cur), hi = Math.max(drag.anchor, cur);
      let changed = false;
      // Сняли выделение с песен, которые вышли из диапазона
      for (const i of [...drag.toggled]) {
        if (i >= lo && i <= hi) continue;
        const r = drag.grid.querySelector(`${ROW}[aria-rowindex="${i}"]`);
        if (r && isSel(r)) ctrlClick(r);
        drag.toggled.delete(i);
        changed = true;
      }
      for (const r of drag.grid.querySelectorAll(ROW)) {
        const i = idxOf(r);
        if (i < lo || i > hi || isSel(r)) continue;
        ctrlClick(r);
        drag.toggled.add(i);
        changed = true;
      }
      if (changed) refreshSoon(drag.grid);
      // Автопрокрутка у краёв списка
      const sc = drag.grid.closest('[data-overlayscrollbars-viewport], .main-view-container__scroll-node, [data-testid="playlist-tracklist"]') || document.scrollingElement;
      const box = sc.getBoundingClientRect ? sc.getBoundingClientRect() : { top: 0, bottom: innerHeight };
      if (e.clientY > box.bottom - 40) sc.scrollBy && sc.scrollBy(0, 24);
      else if (e.clientY < box.top + 40) sc.scrollBy && sc.scrollBy(0, -24);
    }, true);

    const endDrag = () => {
      if (!drag) return;
      const g = drag.grid;
      document.documentElement.classList.remove("raf-ms-dragging");
      // Клик после протягивания не должен сбросить выделение
      if (drag.active && drag.moved) {
        dragEndedAt = performance.now();
        const eat = (e) => { e.stopImmediatePropagation(); e.preventDefault(); };
        window.addEventListener("click", eat, { capture: true, once: true });
        setTimeout(() => window.removeEventListener("click", eat, true), 50);
      }
      drag = null;
      refreshSoon(g);
    };
    ctx.listen(window, "pointerup", (e) => { if (!e.__raf) endDrag(); }, true);
    ctx.listen(window, "blur", endDrag);
    ctx.onStop(() => document.querySelectorAll(".raf-ms-on").forEach((g) => g.classList.remove("raf-ms-on")));

    if (DEV) {
      // Проверка на «Любимых треках»: какие события Spotify понимает как Ctrl+клик
      R.devTests.multiselect = async () => {
        const diag = { hasHistory: !!(R.platform && R.platform.getHistory) };
        const hist = diag.hasHistory ? R.platform.getHistory() : null;
        const from = hist && hist.location ? hist.location.pathname : null;
        const findRows = () => [...document.querySelectorAll(`[role="grid"] ${ROW}`)].filter((r) => r.querySelector('[aria-colindex="2"]'));
        let rows = findRows();
        if (rows.length < 4 && hist) { hist.push("/collection/tracks"); diag.navigated = true; }
        for (let i = 0; i < 60 && rows.length < 4; i++) { await sleep(250); rows = findRows(); }
        diag.path = location.pathname;
        diag.grids = document.querySelectorAll('[role="grid"]').length;
        diag.rowsAny = document.querySelectorAll(ROW).length;
        diag.rows = rows.length;
        const r0 = document.querySelector(`[role="grid"] ${ROW}:not([aria-rowindex="1"])`) || document.querySelector(ROW);
        diag.sample = r0 ? { attrs: [...r0.attributes].map((a) => a.name + "=" + a.value).join(" ").slice(0, 300), cells: [...r0.querySelectorAll("[aria-colindex]")].map((c) => c.getAttribute("aria-colindex")).join(","), html: r0.outerHTML.slice(0, 400) } : null;
        if (rows.length < 4) { if (diag.navigated && from) hist.push(from); return diag; }
        const grid = gridOf(rows[1]);
        const [a, b, c] = [rows[1], rows[2], rows[3]];
        const fire = (el, types, extra) => {
          const r = el.getBoundingClientRect();
          const o = { bubbles: true, cancelable: true, view: window, button: 0, buttons: 1, clientX: r.right - 6, clientY: r.top + r.height / 2, ...extra };
          for (const t of types) el.dispatchEvent(t.startsWith("pointer") ? new PointerEvent(t, { ...o, pointerId: 1, isPrimary: true }) : new MouseEvent(t, o));
        };
        const cell = (row) => row.querySelector('[aria-colindex="2"]') || row;
        const variants = {
          full: (row, ctrl) => fire(cell(row), ["pointerdown", "mousedown", "pointerup", "mouseup", "click"], { ctrlKey: ctrl }),
          clickOnly: (row, ctrl) => fire(cell(row), ["click"], { ctrlKey: ctrl }),
          mouseOnly: (row, ctrl) => fire(cell(row), ["mousedown", "mouseup", "click"], { ctrlKey: ctrl }),
          rowClick: (row, ctrl) => fire(row, ["mousedown", "click"], { ctrlKey: ctrl }),
        };
        const sel = () => [isSel(a), isSel(b), isSel(c)];
        diag.before = sel();
        diag.variants = {};
        for (const [name, fn] of Object.entries(variants)) {
          fn(a, false); await sleep(120);
          const plain = sel();
          fn(c, true); await sleep(120);
          const ctrl = sel();
          fn(c, true); await sleep(120);
          const unctrl = sel();
          diag.variants[name] = { plain, ctrl, unctrl };
        }
        refresh(grid);
        diag.dots = grid.classList.contains("raf-ms-on");
        window.dispatchEvent(new KeyboardEvent("keyup", { key: "Shift" }));
        diag.dotsOutsideTracks = [...document.querySelectorAll(".raf-ms-on")].filter((g) => !isTracks(g)).length;   // должно быть 0
        // Снять выделение: Escape, как сделал бы пользователь
        document.activeElement && document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        await sleep(120);
        diag.afterEsc = sel();
        if (diag.navigated && from) hist.push(from);
        return diag;
      };
    }
  },
});
