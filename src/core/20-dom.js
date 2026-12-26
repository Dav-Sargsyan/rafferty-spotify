// DOM: создание элементов, стили, один общий наблюдатель за страницей.

function h(tag, props, ...kids) {
  const el = tag === "svg" || tag === "path" ? document.createElementNS("http://www.w3.org/2000/svg", tag) : document.createElement(tag);
  if (props) {
    for (const k in props) {
      const v = props[k];
      if (v == null || v === false) continue;
      if (k === "class") el.setAttribute("class", v);
      else if (k === "style" && typeof v === "object") {
        for (const s in v) s.startsWith("--") ? el.style.setProperty(s, v[s]) : (el.style[s] = v[s]);
      } else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === "html") el.innerHTML = v;
      else if (k === "text") el.textContent = v;
      else el.setAttribute(k, v === true ? "" : v);
    }
  }
  for (const c of kids.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c.nodeType ? c : String(c));
  }
  return el;
}
R.h = h;

// Иконки (24x24, stroke). Рисуются как SVG-строка, без внешних файлов.
const ICONS = {
  logo: '<path d="M12 3l2.3 5.7L20 11l-5.7 2.3L12 19l-2.3-5.7L4 11l5.7-2.3z"/>',
  puzzle: '<path d="M10 3h4v3a2 2 0 1 0 4 0V3h0a2 2 0 0 1 2 2v4h-3a2 2 0 1 0 0 4h3v4a2 2 0 0 1-2 2h-4v-3a2 2 0 1 0-4 0v3H5a2 2 0 0 1-2-2v-4h3a2 2 0 1 0 0-4H3V5a2 2 0 0 1 2-2z"/>',
  palette: '<path d="M12 3a9 9 0 1 0 0 18c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1.1.9-2 2-2h2.4A4.6 4.6 0 0 0 21 9.8C21 6 17 3 12 3z"/><circle cx="7.5" cy="11" r="1.2"/><circle cx="10" cy="7" r="1.2"/><circle cx="14.5" cy="7" r="1.2"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  pulse: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  volume: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>',
  mute: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M17 9.5l5 5M22 9.500l-5 5"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  moon: '<path d="M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10z"/>',
  brush: '<path d="M14 4l6 6-8.5 8.5a3 3 0 0 1-4.2 0l-1.8-1.8a3 3 0 0 1 0-4.2z"/><path d="M4 20c2 0 3-1 3-3"/>',
  expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  prev: '<path d="M6 5v14M19 5l-10 7 10 7z"/>',
  next: '<path d="M18 5v14M5 5l10 7-10 7z"/>',
  play: '<path d="M7 4l13 8-13 8z"/>',
  pause: '<path d="M7 4h4v16H7zM14 4h4v16h-4z"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  file: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  check: '<path d="M5 12l5 5 9-10"/>',
  minus: '<path d="M5 12h14"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  text: '<path d="M4 6h16M4 12h10M4 18h13"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  eyeoff: '<path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c5 0 9 4.5 10 7-.4 1-1.3 2.4-2.6 3.7M6.6 6.6C4.5 8 3 10.1 2 12c1 2.5 5 7 10 7 1.8 0 3.4-.6 4.8-1.4"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  heart: '<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z"/>',
  wave: '<path d="M2 12c2-4 4-4 6 0s4 4 6 0 4-4 6 0"/><path d="M2 17c2-3 4-3 6 0s4 3 6 0 4-3 6 0" opacity=".55"/><path d="M2 7c2-3 4-3 6 0s4 3 6 0 4-3 6 0" opacity=".55"/>',
  import: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>',
  mini: '<rect x="2.5" y="4.5" width="19" height="15" rx="2.5"/><rect x="11.5" y="11.5" width="7.5" height="5.5" rx="1.2" fill="currentColor" stroke="none"/>',
  dice: '<rect x="4" y="4" width="16" height="16" rx="3.5"/><g fill="currentColor" stroke="none"><circle cx="8.6" cy="8.6" r="1.4"/><circle cx="15.4" cy="8.6" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="8.6" cy="15.4" r="1.4"/><circle cx="15.4" cy="15.4" r="1.4"/></g>',
  bookmark: '<path d="M7 3.5h10a1 1 0 0 1 1 1V20l-6-4-6 4V4.5a1 1 0 0 1 1-1z"/>',
  broom: '<path d="M20 4l-7 7M9 10l5 5M11 9l4 4-3 6c-3 1.5-6 1.5-9 .5 1.500-1 2.500-2 3-4z"/>',
  metronome: '<path d="M8.500 3h7l3.500 18H5z"/><path d="M12 15l6-9M6 16h12"/>',
  skip: '<path d="M5 5l10 7-10 7zM19 5v14"/>',
  headphones: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="5" height="7" rx="2"/><rect x="16" y="14" width="5" height="7" rx="2"/>',
  gamepad: '<path d="M7.500 7h9a5 5 0 0 1 4.900 4.100l.6 3.700a2.700 2.700 0 0 1-4.700 2.200L15.500 15h-7l-1.800 2a2.700 2.700 0 0 1-4.700-2.200l.6-3.700A5 5 0 0 1 7.500 7z"/><path d="M8.300 9.800v3M6.800 11.300h3M15.200 10.200h.01M17 12.200h.01"/>',
  keyboard: '<rect x="2.5" y="6" width="19" height="12" rx="2.5"/><path d="M6.5 10h.01M10 10h.01M14 10h.01M17.5 10h.01M8 14h8"/>',
  scissors: '<circle cx="6" cy="6.5" r="2.8"/><circle cx="6" cy="17.5" r="2.8"/><path d="M8.3 8.100L20 17M8.3 15.900L20 7"/>',
  list: '<path d="M4 6h10M4 12h10M4 18h6"/><path d="M18 8l.9 2.6 2.6.9-2.6.9L18 15l-.9-2.6-2.6-.9 2.6-.9z"/>',
  sort: '<path d="M7 4v16M7 20l-3.5-3.500M7 20l3.5-3.500M13 6h8M13 12h6M13 18h3.5"/>',
  inlist: '<path d="M4 6h16M4 12h8M4 18h6"/><path d="M14 16.5l2.5 2.5 4.5-5.5"/>',
  disc: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/>',
  fresh: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4M12 13v4M10 15h4"/>',
  archive: '<rect x="3" y="4" width="18" height="5" rx="1.5"/><path d="M5 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 13h4"/>',
  pill: '<rect x="2" y="7" width="20" height="10" rx="5"/><circle cx="7.200" cy="12" r="1.900" fill="currentColor" stroke="none"/><path d="M12.500 11v2M15.200 10v4M17.900 11v2"/>',
  screen: '<rect x="3" y="4.5" width="18" height="12.5" rx="2"/><path d="M9 20.500h6M7.5 13.500h9"/>',
  eq: '<path d="M6 4v5M6 14v6M12 4v9M12 18v2M18 4v3M18 12v8"/><circle cx="6" cy="11.5" r="2.3"/><circle cx="12" cy="15.5" r="2.3"/><circle cx="18" cy="9.5" r="2.3"/>',
  shuffle: '<path d="M3 6.5h2.6c1.700 0 3.200.8 4.200 2.200l4.400 6.600c1 1.400 2.500 2.200 4.200 2.200H21M3 17.500h2.600c1.700 0 3.200-.8 4.200-2.200l.7-1M13.500 9.700l.7-1c1-1.400 2.500-2.200 4.200-2.200H21"/><path d="M18.500 4l2.500 2.500L18.500 9M18.500 15l2.500 2.500-2.500 2.500"/>',
  repeat: '<path d="M4 12V9.500A3.500 3.500 0 0 1 7.500 6H20M20 12v2.500a3.500 3.500 0 0 1-3.500 3.500H4"/><path d="M17 3l3 3-3 3M7 15l-3 3 3 3"/>',
  level: '<path d="M4 9v6M8 6v12M12 8v8M16 5v14M20 9v6"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.5-3.500L4 9M4 4.500V9h4.500M4 13a8 8 0 0 0 14.5 3.500L20 15M20 19.500V15h-4.5"/>',
};
const icon = (name, size = 18) => {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("width", size);
  s.setAttribute("height", size);
  s.setAttribute("fill", "none");
  s.setAttribute("stroke", "currentColor");
  s.setAttribute("stroke-width", "1.8");
  s.setAttribute("stroke-linecap", "round");
  s.setAttribute("stroke-linejoin", "round");
  s.setAttribute("class", "raf-icon");
  s.innerHTML = ICONS[name] || ICONS.logo;
  return s;
};
R.icon = icon;

// Сменить текст, не трогая разметку: замена самого узла заставила бы Chrome перепроверять все правила :has()
const setText = (el, t) => {
  const n = el.firstChild;
  if (!n || n.nodeType !== 3 || n.nextSibling) el.textContent = t;
  else if (n.data !== t) n.data = t;
};

// Стили: <style id="raf-style-ID">. Повторный вызов с тем же id заменяет текст.
const addStyle = (R.addStyle = (id, css) => {
  let s = document.getElementById("raf-style-" + id);
  if (!s) {
    s = document.createElement("style");
    s.id = "raf-style-" + id;
    (document.head || document.documentElement).appendChild(s);
  }
  if (s.textContent !== css) s.textContent = css;
  return () => s.remove();
});

// Один MutationObserver на всё приложение. Колбэки вызываются пачкой не чаще
// раза в 150 мс и только когда DOM реально менялся: без таймеров-опросов.
const watchers = new Set();
let watchScheduled = false;
let observer = null;

function runWatchers() {
  watchScheduled = false;
  if (watchPaused) return;
  for (const w of watchers) {
    const el = document.querySelector(w.sel);
    if (!el) { w.last = null; continue; }
    if (el === w.last && w.once) continue;
    w.last = el;
    try { w.cb(el); } catch (e) { warn(`watch(${w.sel}):`, e); }
  }
}
function scheduleWatchers() {
  if (watchScheduled) return;
  watchScheduled = true;
  setTimeout(runWatchers, 150);
}
function ensureObserver() {
  if (observer || watchPaused || !document.body) return;
  observer = new MutationObserver(scheduleWatchers);
  observer.observe(document.body, { childList: true, subtree: true });
}
// Пауза наблюдателя (компакт-режим): интерфейс под ним скрыт, следить за ним незачем
let watchPaused = false;
R.pauseWatch = (on) => {
  watchPaused = !!on;
  if (on) { if (observer) { observer.disconnect(); observer = null; } }
  else { ensureObserver(); scheduleWatchers(); }
};
// cb(el) вызывается, когда элемент появился или DOM изменился, пока он есть.
// Колбэк должен быть идемпотентным (сам проверять, вставлено ли уже своё).
const watch = (R.watch = (sel, cb, opts = {}) => {
  const w = { sel, cb, last: null, once: !!opts.once };
  watchers.add(w);
  if (document.body) { ensureObserver(); scheduleWatchers(); }
  return () => watchers.delete(w);
});
document.addEventListener("DOMContentLoaded", () => { ensureObserver(); scheduleWatchers(); }, { once: true });

// ---------- Горячие клавиши ----------
// Каждое действие регистрируется со своим сочетанием по умолчанию (оно же id).
// Пользователь может переназначить или отключить его: settings "hotkeys" = { id: "ctrl+alt+x" | "" }.
const hotkeys = new Map();
const hotkeyOverrides = () => settings.get("hotkeys", {});
const hotkeyCombo = (id) => { const o = hotkeyOverrides(); return id in o ? o[id] : id; };
R.hotkey = (combo, fn, label) => {
  const id = combo.toLowerCase();
  hotkeys.set(id, { fn, label, id });
  return () => hotkeys.delete(id);
};
R.hotkeyList = () => [...hotkeys.values()].filter((h) => h.label).map((h) => ({ id: h.id, combo: hotkeyCombo(h.id), label: h.label, custom: h.id in hotkeyOverrides() }));
R.setHotkey = (id, combo) => {
  const o = { ...hotkeyOverrides() };
  if (combo === null || combo === id) delete o[id]; else o[id] = combo;
  // Сочетание может принадлежать только одному действию: у прежнего владельца оно снимается
  if (combo) for (const h of hotkeys.values()) if (h.id !== id && hotkeyCombo(h.id) === combo) o[h.id] = "";
  settings.set("hotkeys", o);
};
R.resetHotkeys = () => settings.set("hotkeys", {});
R.hotkeyPaused = false;   // пока в настройках ждём новое сочетание

// Сочетание из события. Буквы и цифры берём по физической клавише (e.code),
// чтобы Ctrl+Shift+K работал и в русской раскладке.
R.comboFromEvent = (e) => {
  let key = e.key;
  const m = /^(?:Key([A-Z])|Digit(\d))$/.exec(e.code || "");
  if (m) key = (m[1] || m[2]).toLowerCase();
  else key = key === " " ? "space" : key.toLowerCase();
  if (["control", "shift", "alt", "meta"].includes(key)) return null;
  const parts = [];
  if (e.ctrlKey) parts.push("ctrl");
  if (e.altKey) parts.push("alt");
  if (e.shiftKey) parts.push("shift");
  parts.push(key);
  return parts.join("+");
};
R.formatCombo = (c) => (c ? c.replace(/arrow/g, "").split("+").map((x) => (x === "space" ? "Пробел" : x[0].toUpperCase() + x.slice(1))).join(" + ") : "—");

window.addEventListener("keydown", (e) => {
  if (!hotkeys.size || R.hotkeyPaused) return;
  const t = e.target;
  if (t && (t.isContentEditable || /^(input|textarea|select)$/i.test(t.tagName)) && e.key !== "Escape") return;
  const combo = R.comboFromEvent(e);
  if (!combo) return;
  for (const k of hotkeys.values()) {
    if (hotkeyCombo(k.id) !== combo) continue;
    e.preventDefault(); e.stopPropagation();
    try { k.fn(e); } catch (x) { warn(x); }
    return;
  }
}, true);
