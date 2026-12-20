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

ui.loading = (text) => h("div", { class: "raf-wait", role: "status" }, h("i"), h("span", null, text));
ui.note = (text) => h("p", { class: "raf-muted" }, text);
ui.group = (...kids) => h("div", { class: "raf-group" }, kids);
ui.row = (label, hint, control) => h("div", { class: "raf-setting" }, h("div", { class: "raf-setting-text" }, h("div", { class: "raf-setting-label" }, label), hint ? h("div", { class: "raf-setting-hint" }, hint) : null), control);

// Плитка альбома: клик открывает, кнопка включает
ui.release = (x, { sub, onOpen } = {}) => h("div", { class: "raf-rel" },
  h("button", { class: "raf-rel-open", title: x.name, onClick: () => { if (onOpen) onOpen(); R.navigate(x.uri); } },
    x.cover ? h("img", { src: x.cover, alt: "", loading: "lazy", decoding: "async" }) : h("i"), h("b", null, x.name), h("span", null, sub)),
  h("button", { class: "raf-rel-play", "aria-label": "Включить «" + x.name + "»", title: "Включить", onClick: () => player.api.play({ uri: x.uri }, {}, {}).catch((e) => R.toast("Не получилось включить: " + e.message, { kind: "err" })) }, icon("play", 18)));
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
  return d <= 0 ? "сегодня" : d === 1 ? "вчера" : new Date(t).toLocaleDateString("ru", { day: "numeric", month: "long", ...(d > 300 ? { year: "numeric" } : {}) });
};
