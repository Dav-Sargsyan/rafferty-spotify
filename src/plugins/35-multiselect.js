// Быстрое выделение песен.
// Выделили одну песню — слева у строк появляются точки: клик по точке или по самой строке
// добавляет/убирает песню (выделение не сбрасывается). Снять всё — клик мимо списка или Esc.
// Зажали ЛКМ на песне и ведёте вверх/вниз — выделяется весь диапазон.
// Выделение настоящее, спотифаевское (как Ctrl+клик): потом работают его меню, «Добавить в плейлист»,
// перетаскивание в плейлист. Мы только нажимаем Ctrl+клик за пользователя.

plugins.define({
  id: "multiselect",
  name: "Выделение песен",
  category: "tools",
  icon: "check",
  tags: ["выделение", "плейлист", "мышь"],
  description: "Помогает выбрать сразу много песен. Выделите одну, и у остальных появятся точки для отметки. Чтобы выделить песни подряд, зажмите кнопку мыши и ведите по списку.",
  settings: [
    { key: "drag", type: "toggle", label: "Выделение протягиванием", default: true, hint: "Зажмите кнопку мыши на песне и ведите вверх или вниз" },
  ],

  start(ctx) {
    const ROW = '[role="row"][aria-selected]';   // без строки заголовков
    const GUTTER = '[aria-colindex="1"]';

    ctx.css(`
[role="grid"].raf-ms-on ${ROW} ${GUTTER} { position: relative; cursor: pointer; }
[role="grid"].raf-ms-on ${ROW} ${GUTTER} > * { visibility: hidden; }
[role="grid"].raf-ms-on ${ROW} ${GUTTER}::after {
  content: ""; position: absolute; left: 50%; top: 50%; width: 18px; height: 18px; margin: -9px 0 0 -9px; box-sizing: border-box;
  border-radius: 50%; border: 2px solid rgba(255,255,255,.45); transition: background-color .12s, border-color .12s, transform .12s; }
[role="grid"].raf-ms-on ${ROW}:hover ${GUTTER}::after { border-color: #fff; transform: scale(1.08); }
[role="grid"].raf-ms-on ${ROW}[aria-selected="true"] ${GUTTER}::after {
  border-color: var(--raf-accent, #a78bfa); transform: none;
  background: var(--raf-accent, #a78bfa) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='3.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5 12l5 5 9-10'/%3E%3C/svg%3E") center / 12px no-repeat; }
.raf-ms-dragging, .raf-ms-dragging * { user-select: none !important; cursor: ns-resize !important; }
`);

    // Только списки песен. Медиатека слева и карусели на главной — тоже role="grid", и открытый
    // плейлист там отмечен aria-selected: без этой проверки вместо обложек и названий были бы точки.
    const isTracks = (grid) => !!grid && !grid.closest("#Desktop_LeftSidebar_Id") && !!grid.querySelector('[data-testid="tracklist-row"]');
    const gridOf = (el) => { const g = el && el.closest('[role="grid"]'); return isTracks(g) ? g : null; };
    const rowOf = (el) => el && el.closest(ROW);
    const isSel = (row) => row && row.getAttribute("aria-selected") === "true";
    const idxOf = (row) => Number(row && row.getAttribute("aria-rowindex")) || 0;

    // Режим точек включён, пока в списке есть выделенные песни
    const refresh = (grid) => {
      if (!grid) return;
      grid.classList.toggle("raf-ms-on", !!grid.querySelector(`${ROW}[aria-selected="true"]`));
    };
    const refreshSoon = (grid) => requestAnimationFrame(() => requestAnimationFrame(() => refresh(grid)));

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

    // ----- клик по точке -----
    const onGutter = (e) => {
      if (e.__raf || e.button !== 0) return false;
      const gut = e.target.closest && e.target.closest(GUTTER);
      const grid = gridOf(gut);
      if (!gut || !grid || !grid.classList.contains("raf-ms-on") || !rowOf(gut)) return false;
      return true;
    };
    for (const type of ["pointerdown", "mousedown", "mouseup", "pointerup", "dblclick"]) {
      ctx.listen(window, type, (e) => { if (onGutter(e)) { e.stopImmediatePropagation(); e.preventDefault(); if (type === "pointerdown") beginDrag(e, true); } }, true);
    }
    // Пока есть выделение, обычный клик по любому месту строки тоже добавляет/убирает песню,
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
      if (onGutter(e)) {
        e.stopImmediatePropagation(); e.preventDefault();
        if (performance.now() - dragEndedAt >= 120) { const row = rowOf(e.target); ctrlClick(row); refreshSoon(gridOf(row)); }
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
    // Esc снимает всё выделение: обычный клик оставляет одну песню, Ctrl+клик снимает и её
    ctx.listen(window, "keydown", (e) => {
      if (e.key !== "Escape" || document.querySelector(".raf-lyrics, #raf-hub, .raf-popover")) return;
      const grid = document.querySelector('[role="grid"].raf-ms-on');
      const row = grid && grid.querySelector(`${ROW}[aria-selected="true"]`);
      if (!row) return;
      ctrlClick(row, true);
      ctrlClick(row);
      refreshSoon(grid);
    }, true);
    ctx.listen(window, "keyup", (e) => {
      if (e.target && /^(input|textarea)$/i.test(e.target.tagName)) return;
      document.querySelectorAll('[role="grid"]').forEach((g) => { if (isTracks(g)) refresh(g); });
    }, true);

    // ----- протягивание -----
    let drag = null;   // { grid, anchor, toggled:Set<idx>, x, y, moved, active }
    let dragEndedAt = -1e9;
    const beginDrag = (e, fromGutter) => {
      if (!ctx.get("drag")) return;
      const row = rowOf(e.target);
      const grid = gridOf(row);
      if (!row || !grid) return;
      drag = { grid, anchor: idxOf(row), anchorRow: row, toggled: new Set(), x: e.clientX, y: e.clientY, moved: false, active: fromGutter, fromGutter };
    };
    ctx.listen(window, "pointerdown", (e) => {
      if (e.__raf || e.button !== 0 || drag) return;
      const t = e.target;
      // Ссылки и кнопки внутри строки (исполнитель, лайк, «…») работают как обычно
      if (!rowOf(t) || !gridOf(t) || t.closest('a, button, input, [role="button"]')) return;
      beginDrag(e, false);
    }, true);

    const startSelecting = () => {
      drag.active = true;
      document.documentElement.classList.add("raf-ms-dragging");
      // Начальная песня тоже должна быть выделена
      if (!isSel(drag.anchorRow)) {
        const grid = drag.grid;
        const anySel = grid.querySelector(`${ROW}[aria-selected="true"]`);
        ctrlClick(drag.anchorRow, !anySel && !drag.fromGutter);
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
      // Сняли выделение с песен, которые вышли из диапазона
      for (const i of [...drag.toggled]) {
        if (i >= lo && i <= hi) continue;
        const r = drag.grid.querySelector(`${ROW}[aria-rowindex="${i}"]`);
        if (r && isSel(r)) ctrlClick(r);
        drag.toggled.delete(i);
      }
      for (const r of drag.grid.querySelectorAll(ROW)) {
        const i = idxOf(r);
        if (i < lo || i > hi || isSel(r)) continue;
        ctrlClick(r);
        drag.toggled.add(i);
      }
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
