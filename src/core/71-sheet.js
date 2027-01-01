// Большое окно в стиле меню Rafferty: новинки, дискография, итоги.
//   R.sheet({ title, build(body, sheet) }) → { el, body, head, close }

R.sheet = ({ title, build, onClose, narrow = false }) => {
  if (R.sheet.now) R.sheet.now.close();
  const body = h("main", { class: "raf-hub-scroll raf-sheet-body" });
  const extra = h("div", { class: "raf-sheet-tools" });
  const win = h("div", { class: "raf-hub-window raf-sheet-win" + (narrow ? " is-narrow" : ""), role: "dialog", "aria-label": title },
    h("header", { class: "raf-sheet-top" }, h("h1", null, title), extra,
      h("button", { class: "raf-iconbtn raf-hub-close", "aria-label": "Закрыть", title: "Закрыть", onClick: () => s.close() }, icon("close", 18))),
    body);
  const el = h("div", { class: "raf-hub raf-sheet" }, h("div", { class: "raf-hub-backdrop", onClick: () => s.close() }), win);
  const onKey = (e) => { if (e.key === "Escape" && !ui._pop) { e.preventDefault(); e.stopImmediatePropagation(); s.close(); } };
  const s = {
    el, body, tools: extra, open: true,
    title: (t) => { win.querySelector("h1").textContent = t; },
    close: () => {
      if (!s.open) return;
      s.open = false; R.sheet.now = null;
      window.removeEventListener("keydown", onKey, true);
      el.classList.remove("raf-in");
      setTimeout(() => el.remove(), 260);
      if (onClose) onClose();
    },
  };
  R.sheet.now = s;
  document.body.append(el);
  window.addEventListener("keydown", onKey, true);
  requestAnimationFrame(() => el.classList.add("raf-in"));
  build(body, s);
  return s;
};

// Плитки над медиатекой: «Моя волна», «Новинки». Стоят по порядку order
const sideTiles = [], sideBox = h("div", { class: "raf-side" });
let sideWatch = null;
const mountSide = () => {
  const grid = document.querySelector('#Desktop_LeftSidebar_Id [role="grid"]'), side = document.getElementById("Desktop_LeftSidebar_Id");
  if (!sideTiles.length) return sideBox.remove();
  if (!grid || !grid.parentElement) return;
  if (grid.parentElement.previousElementSibling !== sideBox) grid.parentElement.before(sideBox);
  if (side && (!sideWatch || sideWatch._el !== side)) {
    if (sideWatch) sideWatch.disconnect();
    sideWatch = new ResizeObserver(() => sideBox.classList.toggle("is-narrow", side.getBoundingClientRect().width < 140));
    sideWatch._el = side; sideWatch.observe(side);
  }
};
ui.sideTile = ({ order, icon: ic, name, title, kind = "", onOpen }) => {
  const sub = h("div", { class: "raf-wv-sub" });
  const el = h("div", { class: "raf-wv-tile " + kind, role: "button", tabindex: "0", title, onClick: () => onOpen() },
    h("div", { class: "raf-wv-art" }, icon(ic, 24)),
    h("div", { class: "raf-wv-text" }, h("div", { class: "raf-wv-title" }, name), sub));
  el.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target === el) onOpen(); });
  const t = { el, sub, order, remove: () => { const i = sideTiles.indexOf(t); if (i >= 0) sideTiles.splice(i, 1); el.remove(); mountSide(); } };
  sideTiles.push(t); sideTiles.sort((a, b) => a.order - b.order);
  sideBox.replaceChildren(...sideTiles.map((x) => x.el));
  mountSide();
  return t;
};
watch('#Desktop_LeftSidebar_Id [role="grid"]', mountSide);

ui.loading = (text) => h("div", { class: "raf-wait", role: "status" }, h("i"), h("span", null, text));
ui.note = (text) => h("p", { class: "raf-muted" }, text);
ui.group = (...kids) => h("div", { class: "raf-group" }, kids);
ui.row = (label, hint, control) => h("div", { class: "raf-setting" }, h("div", { class: "raf-setting-text" }, h("div", { class: "raf-setting-label" }, label), hint ? h("div", { class: "raf-setting-hint" }, hint) : null), control);

// Плитка альбома: клик открывает, кнопка включает
ui.release = (x, { sub, onOpen } = {}) => h("div", { class: "raf-rel" },
  h("button", { class: "raf-rel-open", title: x.name, onClick: () => { if (onOpen) onOpen(); R.navigate(x.uri); } },
    x.cover ? h("img", { src: x.cover, alt: "", loading: "lazy", decoding: "async" }) : h("i"), h("b", null, x.name), h("span", null, sub)),
  h("button", { class: "raf-rel-play", "aria-label": "Включить «" + x.name + "»", title: "Включить «" + x.name + "»", onClick: () => player.api.play({ uri: x.uri }, {}, {}).catch((e) => R.toast("Не получилось включить: " + e.message, { kind: "err" })) }, icon("play", 18)));
ui.relType = (t) => (/SINGLE/i.test(t) ? "сингл" : /EP/i.test(t) ? "EP" : /COMPIL/i.test(t) ? "сборник" : "альбом");

// Выбор плейлиста. first — дополнительные строки сверху: [[значение, название]]
ui.playlists = (onPick, { first = [], value = "", own = true } = {}) => {
  const sel = h("select", { class: "raf-select", "aria-label": "Плейлист" }, h("option", { value: "" }, "Загружаю плейлисты…"));
  sel.names = new Map(first);
  lib.playlists({ own }).then((list) => {
    list.forEach((x) => sel.names.set(x.uri, x.name));
    sel.replaceChildren(...(first.length ? [] : [h("option", { value: "" }, list.length ? "Выберите плейлист" : "Своих плейлистов нет")]), ...[...sel.names].map(([v, n]) => h("option", { value: v }, n)));
    if (value && sel.names.has(value)) { sel.value = value; onPick(value); }
  }, (e) => { sel.replaceChildren(h("option", { value: "" }, "Плейлисты не загрузились")); warn("плейлисты", e); });
  sel.addEventListener("change", () => onPick(sel.value));
  return sel;
};
ui.chips = (list, value, onPick) => {
  const box = h("div", { class: "raf-chips" });
  const paint = (v) => box.replaceChildren(...list.map(([id, label]) => h("button", { class: "raf-chipbtn" + (id === v ? " is-active" : ""), "aria-pressed": String(id === v), onClick: () => { paint(id); onPick(id); } }, label)));
  paint(value);
  return box;
};
ui.when = (t) => {
  const day = (x) => new Date(x).setHours(0, 0, 0, 0), d = Math.round((day(Date.now()) - day(t)) / 864e5);
  return d <= 0 ? "сегодня" : d === 1 ? "вчера" : new Date(t).toLocaleDateString(LANG, { day: "numeric", month: "long", ...(d > 300 ? { year: "numeric" } : {}) });
};
