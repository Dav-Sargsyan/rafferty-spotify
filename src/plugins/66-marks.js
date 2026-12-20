// Отрывки и закладки: правый клик по полосе трека.
// Отрывок — повтор куска песни по кругу, закладка — точка на полосе, чтобы вернуться к любимому месту,
// обрезка — песня всегда начинается или заканчивается там, где вы отметили.

plugins.define({
  id: "marks",
  name: "Отрывки и закладки",
  category: "sound",
  icon: "bookmark",
  tags: ["обрезать", "вступление", "повтор", "закладка"],
  description: "Пропускает длинные вступления, повторяет выбранный кусок песни и хранит закладки на любимых моментах. Нажмите правой кнопкой мыши на полосу воспроизведения.",
  settings: [],

  start(ctx) {
    const BAR = '[data-testid="playback-progressbar"]';
    ctx.css(`
${BAR} { position: relative; }
.raf-marks { position: absolute; inset: 0; z-index: 3; pointer-events: none; }
.raf-mark { position: absolute; top: 50%; width: 12px; height: 12px; margin: -6px 0 0 -6px; padding: 0; border: 2px solid var(--background-base, #000); border-radius: 50%; background: var(--raf-accent, #a78bfa); pointer-events: auto; cursor: pointer; box-sizing: border-box; }
.raf-mark:hover { transform: scale(1.35); }
.raf-loop { position: absolute; top: 50%; height: 12px; margin-top: -6px; border-left: 3px solid var(--raf-accent, #a78bfa); box-sizing: border-box; }
.raf-cut { position: absolute; top: 50%; height: 8px; margin-top: -4px; border-radius: 4px; background: repeating-linear-gradient(115deg, rgba(0,0,0,.75) 0 3px, rgba(255,255,255,.28) 3px 6px); }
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
    let timer = null;
    const stopTimer = () => { if (timer) timer(); timer = null; };
    const guard = () => {
      stopTimer();
      const s = player.state;
      if (!loop || loop.b == null || !s || !s.item || s.item.uri !== loop.uri || s.isPaused) return;
      const left = loop.b - player.position();
      if (left <= 0) { player.seek(loop.a); return; }
      timer = R.after(left / (s.speed || 1), () => { if (loop && player.item() && player.item().uri === loop.uri) player.seek(loop.a); });
    };

    // ---------- обрезка ----------
    const cuts = () => ctx.get("cuts") || {};
    const cutOf = (uri) => cuts()[uri] || null;
    let cutTimer = null, lastPos = 0, lastUri = null;
    const setCut = (item, patch) => {
      const c = { ...(cutOf(item.uri) || {}), ...patch, name: item.name, artist: item.artist || player.artists(item) }, all_ = { ...cuts() };
      if (c.a || c.b) all_[item.uri] = c; else delete all_[item.uri];
      ctx.set("cuts", all_);
      paint(); cutEnd(); listeners.forEach((f) => f());
    };
    // Песня началась: сразу прыгаем к отметке. Если вступление потом включат руками, не мешаем.
    const cutStart = async () => {
      const it = player.item(), c = it && cutOf(it.uri);
      if (!c || !c.a || (player.duration() && c.a > player.duration() - 3000)) return;
      for (let i = 0; i < 4; i++) {
        if (!player.item() || player.item().uri !== it.uri || player.position() > c.a - 300) return;
        player.seek(c.a);
        await sleep(500);
      }
    };
    const cutEnd = () => {
      if (cutTimer) cutTimer();
      cutTimer = null;
      const s = player.state, c = s && s.item && cutOf(s.item.uri);
      if (!c || !c.b || s.isPaused || (loop && loop.uri === s.item.uri)) return;
      const left = c.b - player.position(), uri = s.item.uri;
      if (left <= 0) return;   // перемотали дальше отметки сами: пусть доиграет
      cutTimer = R.after(left / (s.speed || 1), () => {
        if (!player.item() || player.item().uri !== uri || player.state.isPaused || player.position() < c.b - 400) return;
        if (player.state.repeat === 2) player.seek(c.a || 0); else player.next();
      });
    };
    ctx.on(player, "update", () => {
      const it = player.item(), pos = player.position(), d = player.duration();
      // Повтор одной песни: смены трека нет, но песня началась сначала
      if (it && it.uri === lastUri && pos < 1500 && d && lastPos > d - 4000) cutStart();
      lastUri = it && it.uri; lastPos = pos;
      cutEnd();
    });
    ctx.on(player, "songchange", (s, prev) => { if (prev) cutStart(); });
    ctx.onStop(() => { if (cutTimer) cutTimer(); });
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
      const lp = loop && loop.uri === item.uri ? loop : null, cut = cutOf(item.uri);
      if (!marks.length && !lp && !cut) { if (layer) layer.remove(); layer = null; return; }
      if (!layer) layer = h("div", { class: "raf-marks" });
      if (layer.parentElement !== bar) bar.append(layer);
      const pct = (t) => (t / d) * 100 + "%";
      layer.replaceChildren(
        ...(cut && cut.a ? [h("div", { class: "raf-cut", title: "Вступление пропускается", style: { left: 0, width: pct(cut.a) } })] : []),
        ...(cut && cut.b ? [h("div", { class: "raf-cut", title: "Конец пропускается", style: { left: pct(cut.b), right: 0 } })] : []),
        ...(lp ? [h("div", { class: "raf-loop" + (lp.b != null ? " is-full" : ""), style: { left: pct(lp.a), width: lp.b != null ? pct(lp.b - lp.a) : "3px" } })] : []),
        ...marks.map((t) => {
          const el = h("button", { class: "raf-mark", title: "Закладка " + time(t), "aria-label": "Закладка " + time(t), style: { left: pct(t) } });
          for (const ev of ["pointerdown", "mousedown", "click"]) el.addEventListener(ev, (e) => { if (e.button) return; e.stopPropagation(); if (ev === "click") player.seek(t); });
          return el;
        }));
    }
    ctx.watch(BAR, () => { if (!layer || !layer.isConnected) paint(); });
    ctx.onStop(() => { stopTimer(); if (layer) layer.remove(); loop = null; });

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
      const cut = cutOf(item.uri), dur = player.duration();
      ui.popover({ getBoundingClientRect: () => ({ left: e.clientX, right: e.clientX, width: 0, top: r.top, bottom: r.bottom }), contains: () => false },
        h("div", { class: "raf-pop-menu" }, h("div", { class: "raf-pop-title" }, `${item.name}, ${time(near ?? t)}`),
          lp && lp.b == null ? act("Закончить отрывок здесь и повторять", () => loopEnd(t)) : act("Повторять отрывок отсюда", () => loopStart(t)),
          lp ? act("Убрать повтор", () => setLoop(null)) : null,
          near != null ? act("Убрать закладку", () => saveMarks(item, marksOf(item.uri).filter((m) => m !== near))) : act("Поставить закладку", () => { saveMarks(item, [...marksOf(item.uri), t]); R.toast("Закладка " + time(t)); }),
          t > 1000 && t < dur - 3000 && !(cut && cut.b && cut.b - t < 3000) ? act("Всегда начинать отсюда", () => { setCut(item, { a: t }); R.toast(`«${item.name}» теперь начинается с ${time(t)}`); }) : null,
          t > 5000 && t < dur - 1000 && !(cut && cut.a && t - cut.a < 3000) ? act("Всегда заканчивать здесь", () => { setCut(item, { b: t }); R.toast(`«${item.name}» теперь заканчивается на ${time(t)}`); }) : null,
          cut ? act("Играть песню целиком", () => { setCut(item, { a: 0, b: 0 }); R.toast("Обрезка убрана"); }) : null));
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
        const list = Object.entries(all()), cutList = Object.entries(cuts());
        box.replaceChildren(h("h2", null, "Обрезанные песни"),
          ...(cutList.length ? cutList.map(([uri, x]) => h("div", { class: "raf-listrow" }, h("span", { title: `${x.artist} – ${x.name}` }, x.name),
            h("div", { class: "raf-row", style: { gap: "10px", flexWrap: "nowrap" } }, h("small", null, [x.a && "с " + time(x.a), x.b && "до " + time(x.b)].filter(Boolean).join(" ")),
              h("button", { class: "raf-iconbtn", title: "Играть целиком", "aria-label": "Играть целиком", style: { width: "28px", height: "28px" }, onClick: () => setCut({ ...x, uri }, { a: 0, b: 0 }) }, icon("close", 14)))))
            : [h("p", { class: "raf-muted" }, "Нажмите правой кнопкой на полосу трека и выберите «Всегда начинать отсюда»: вступление больше не будет играть.")]),
          h("h2", { style: { marginTop: "26px" } }, "Закладки"),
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

    if (DEV) R.devTests.marks = async () => ({ bar: !!document.querySelector(BAR), marks: Object.keys(all()).length, cuts: Object.keys(cuts()).length });
  },
});
