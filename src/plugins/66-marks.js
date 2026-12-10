// Отрывки и закладки: правый клик по полосе трека.
// Отрывок — повтор куска песни по кругу, закладка — точка на полосе, чтобы вернуться к любимому месту.

plugins.define({
  id: "marks",
  name: "Отрывки и закладки",
  category: "sound",
  icon: "bookmark",
  description: "Нажмите правой кнопкой на полосу трека внизу. Можно повторять по кругу кусок песни: отметьте, где он начинается и где кончается. Или поставить закладку: на полосе появится точка, клик по ней перематывает к этому месту. Закладки запоминаются для каждой песни.",
  settings: [],

  start(ctx) {
    const BAR = '[data-testid="playback-progressbar"]';
    ctx.css(`
${BAR} { position: relative; }
.raf-marks { position: absolute; inset: 0; z-index: 3; pointer-events: none; }
.raf-mark { position: absolute; top: 50%; width: 12px; height: 12px; margin: -6px 0 0 -6px; padding: 0; border: 2px solid var(--background-base, #000); border-radius: 50%; background: var(--raf-accent, #a78bfa); pointer-events: auto; cursor: pointer; box-sizing: border-box; }
.raf-mark:hover { transform: scale(1.35); }
.raf-loop { position: absolute; top: 50%; height: 12px; margin-top: -6px; border-left: 3px solid var(--raf-accent, #a78bfa); box-sizing: border-box; }
.raf-loop.is-full { border-right: 3px solid var(--raf-accent, #a78bfa); background: color-mix(in srgb, var(--raf-accent, #a78bfa) 35%, transparent); }`);

    const time = (t) => { const s = Math.floor(t / 1000); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
    const all = () => ctx.get("list") || {};
    const listeners = new Set();
    const marksOf = (uri) => ((all()[uri] || {}).marks || []);
    const saveMarks = (item, marks) => {
      const l = { ...all() };
      if (marks.length) l[item.uri] = { name: item.name, artist: player.artists ? (item.artist || player.artists(item)) : "", marks: marks.sort((a, b) => a - b) };
      else delete l[item.uri];
      ctx.set("list", l);
      paint();
      listeners.forEach((f) => f());
    };

    // ---------- повтор отрывка ----------
    let loop = null;   // { uri, a, b }
    let timer = 0;
    const guard = () => {
      clearTimeout(timer);
      const s = player.state;
      if (!loop || loop.b == null || !s || !s.item || s.item.uri !== loop.uri || s.isPaused) return;
      const left = loop.b - player.position();
      if (left <= 0) { player.seek(loop.a); return; }
      timer = setTimeout(() => { if (loop && player.item() && player.item().uri === loop.uri) player.seek(loop.a); }, left / (s.speed || 1));
    };
    const setLoop = (l) => { loop = l; paint(); guard(); };
    const loopStart = (t) => { setLoop({ uri: player.item().uri, a: t, b: null }); R.toast("Начало отрывка " + time(t) + ". Теперь отметьте конец"); };
    const loopEnd = (t) => {
      const a = Math.min(loop.a, t), b = Math.max(loop.a, t);
      if (b - a < 1000) return R.toast("Отрывок короче секунды: отметьте конец подальше", { kind: "err" });
      setLoop({ uri: loop.uri, a, b });
      player.seek(a);
      R.toast(`Повторяю ${time(a)} – ${time(b)}`);
    };
    ctx.on(player, "update", guard);
    ctx.on(player, "songchange", () => { if (loop && player.item() && player.item().uri !== loop.uri) loop = null; paint(); });

    // ---------- точки на полосе ----------
    let layer = null;
    function paint() {
      const bar = document.querySelector(BAR);
      const item = player.item(), d = player.duration();
      if (!bar || !item || !d) { if (layer) layer.remove(); return; }
      const marks = marksOf(item.uri);
      const lp = loop && loop.uri === item.uri ? loop : null;
      if (!marks.length && !lp) { if (layer) layer.remove(); layer = null; return; }
      if (!layer) layer = h("div", { class: "raf-marks" });
      if (layer.parentElement !== bar) bar.append(layer);
      const pct = (t) => (t / d) * 100 + "%";
      layer.replaceChildren(
        ...(lp ? [h("div", { class: "raf-loop" + (lp.b != null ? " is-full" : ""), style: { left: pct(lp.a), width: lp.b != null ? pct(lp.b - lp.a) : "3px" } })] : []),
        ...marks.map((t) => {
          const el = h("button", { class: "raf-mark", title: "Закладка " + time(t), "aria-label": "Закладка " + time(t), style: { left: pct(t) } });
          for (const ev of ["pointerdown", "mousedown", "click"]) el.addEventListener(ev, (e) => { if (e.button) return; e.stopPropagation(); if (ev === "click") player.seek(t); });
          return el;
        }));
    }
    ctx.watch(BAR, () => { if (!layer || !layer.isConnected) paint(); });
    ctx.onStop(() => { clearTimeout(timer); if (layer) layer.remove(); loop = null; });

    // ---------- меню по правому клику ----------
    ctx.listen(window, "contextmenu", (e) => {
      const bar = e.target.closest && e.target.closest(BAR);
      const item = player.item();
      if (!bar || !item || !player.duration() || player.isAd({ item })) return;
      e.preventDefault(); e.stopPropagation();
      const r = (bar.querySelector('[data-testid="progress-bar"]') || bar).getBoundingClientRect();
      const t = Math.round(clamp((e.clientX - r.left) / r.width, 0, 1) * player.duration());
      const near = marksOf(item.uri).find((m) => Math.abs(m - t) < (player.duration() / r.width) * 10);
      const lp = loop && loop.uri === item.uri ? loop : null;
      const act = (label, fn) => ui.button(label, () => { ui.closePopover(); fn(); });
      ui.popover({ getBoundingClientRect: () => ({ left: e.clientX, right: e.clientX, width: 0, top: r.top, bottom: r.bottom }), contains: () => false },
        h("div", { class: "raf-pop-menu" }, h("div", { class: "raf-pop-title" }, `${item.name}, ${time(near ?? t)}`),
          lp && lp.b == null ? act("Закончить отрывок здесь и повторять", () => loopEnd(t)) : act("Повторять отрывок отсюда", () => loopStart(t)),
          lp ? act("Убрать повтор", () => setLoop(null)) : null,
          near != null ? act("Убрать закладку", () => saveMarks(item, marksOf(item.uri).filter((m) => m !== near))) : act("Поставить закладку", () => { saveMarks(item, [...marksOf(item.uri), t]); R.toast("Закладка " + time(t)); })));
    }, true);

    // С клавиатуры: A — начало, ещё раз — конец, ещё раз — убрать
    ctx.hotkey("ctrl+shift+a", () => {
      const it = player.item();
      if (!it) return;
      const t = Math.round(player.position());
      if (loop && loop.uri === it.uri && loop.b != null) { setLoop(null); R.toast("Повтор отрывка убран"); }
      else if (loop && loop.uri === it.uri) loopEnd(t);
      else loopStart(t);
    }, "Повтор отрывка: начало, конец, убрать");
    ctx.hotkey("ctrl+shift+b", () => {
      const it = player.item();
      if (!it || player.isAd({ item: it })) return;
      const t = Math.round(player.position());
      saveMarks(it, [...marksOf(it.uri), t]);
      R.toast("Закладка " + time(t));
    }, "Поставить закладку в песне");

    // ---------- список закладок ----------
    const goTo = async (uri, t) => {
      if (!player.item() || player.item().uri !== uri) {
        await player.api.play({ uri }, {}, {});
        for (let i = 0; i < 40 && !(player.item() && player.item().uri === uri && player.duration()); i++) await sleep(100);
      }
      player.seek(t);
    };
    this.panel = () => {
      const box = h("div", { class: "raf-section" });
      const fill = () => {
        const list = Object.entries(all());
        box.replaceChildren(h("h2", null, "Закладки"),
          ...(list.length ? list.map(([uri, x]) => h("div", { class: "raf-listrow" },
            h("span", { title: `${x.artist} – ${x.name}` }, x.name),
            h("div", { class: "raf-row", style: { gap: "6px", justifyContent: "flex-end" } }, x.marks.map((t) => h("button", { class: "raf-chipbtn", title: "Включить с этого места", onClick: () => goTo(uri, t) }, time(t))),
              h("button", { class: "raf-iconbtn", title: "Убрать закладки этой песни", "aria-label": "Убрать закладки", style: { width: "28px", height: "28px" }, onClick: () => saveMarks({ ...x, uri }, []) }, icon("close", 14)))))
            : [h("p", { class: "raf-muted" }, "Пока пусто. Нажмите правой кнопкой на полосу трека и выберите «Поставить закладку».")]));
      };
      listeners.clear();
      listeners.add(fill);
      fill();
      return box;
    };
    ctx.onStop(() => { this.panel = null; });

    if (DEV) R.devTests.marks = async () => ({ bar: !!document.querySelector(BAR), marks: Object.keys(all()).length });
  },
});
