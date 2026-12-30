// Центр управления Rafferty: магазин плагинов, темы, настройки, состояние.
// Открывается кликом по логотипу или Ctrl+Shift+K.

const hub = (R.hub = { el: null, tab: "market" });

// ---------- Long tasks: счётчик подвисаний интерфейса ----------
const lag = (R.lag = { events: [] });
try {
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) lag.events.push({ t: performance.now(), d: e.duration });
    const cut = performance.now() - 60000;
    while (lag.events.length && lag.events[0].t < cut) lag.events.shift();
  }).observe({ type: "longtask", buffered: true });
} catch {}

hub.open = (tab) => {
  if (tab) hub.tab = tab;
  if (hub.el) { hub.render(); return; }
  hub.amb = h("div", { class: "raf-hub-amb", "aria-hidden": "true" });
  hub.thumb = h("span", { class: "raf-hub-thumb" });
  hub.nav = h("nav", { class: "raf-hub-nav" }, hub.thumb, HUB_TABS.map(([id, label]) =>
    h("button", { class: "raf-hub-navbtn", "data-tab": id, onClick: () => { hub.tab = id; hub.render(); } }, label)));
  hub.body = h("div", { class: "raf-hub-body" });
  hub.win = h("div", { class: "raf-hub-window", role: "dialog", "aria-label": "Rafferty" },
    hub.amb,
    h("header", { class: "raf-hub-top" },
      h("span", { class: "raf-wordmark", title: `Rafferty ${R.version}, Spotify ${(R.platform && R.platform.version) || "?"}` }, "rafferty"),
      hub.nav,
      h("button", { class: "raf-iconbtn raf-hub-close", "aria-label": "Закрыть", title: "Закрыть", onClick: hub.close }, icon("close", 18))),
    hub.body);
  hub.el = h("div", { id: "raf-hub", class: "raf-hub" }, h("div", { class: "raf-hub-backdrop", onClick: hub.close }), hub.win);
  document.body.append(hub.el);
  hub.shown = null;
  hub.render();
  paintAmbient();
  const el = hub.el;
  requestAnimationFrame(() => el.classList.add("raf-in"));
  const offs = [
    plugins.on("change", () => ["market", "lists", "status"].includes(hub.tab) ? hub.refreshStatuses() : null),
    player.on("songchange", paintAmbient),
  ];
  const onKey = (e) => {
    if (e.key !== "Escape" || R.hotkeyPaused || ui._pop || R.sheet.now || document.querySelector(".raf-lyrics, .raf-wv-modal, .raf-notes")) return;
    e.preventDefault(); e.stopPropagation();
    hub.close();
  };
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("resize", hub.placeThumbs);
  hub.offChange = () => { offs.forEach((f) => typeof f === "function" && f()); window.removeEventListener("keydown", onKey, true); window.removeEventListener("resize", hub.placeThumbs); };
};

hub.close = () => {
  if (!hub.el) return;
  const el = hub.el;
  hub.el = null;
  hub.offChange && hub.offChange();
  clearInterval(hub.timer);
  el.classList.remove("raf-in");
  setTimeout(() => el.remove(), 260);
};

// Свет в окне: обложка играющей песни, размытая в маленьком canvas. Рисуется один раз на песню, дальше ничего не стоит.
function paintAmbient() {
  const it = player.item(), box = hub.amb;
  const url = it && (R.imageUrl(it, "large") || R.imageUrl(it, "small"));
  if (!hub.el || !url || box.dataset.url === url) return;
  box.dataset.url = url;
  hub.el.style.setProperty("--hb-cover", `url("${url}")`);
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.onload = () => {
    if (box.dataset.url !== url) return;
    const c = h("canvas", { width: 96, height: 64 });
    const g = c.getContext("2d");
    g.filter = "blur(13px) saturate(1.4)";
    g.drawImage(img, -16, -32, 128, 128);
    // Чем светлее обложка, тем плотнее затемнение: текст должен читаться на любой
    let lum = 0.5;
    try { const d = g.getImageData(0, 0, 96, 64).data; let n = 0; for (let i = 0; i < d.length; i += 64) { lum = (lum * n + (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / 255) / (n + 1); n++; } } catch {}
    hub.win.style.setProperty("--hb-shade", (0.36 + 0.44 * Math.min(1, lum * 1.2)).toFixed(3));
    const prev = [...box.children];
    box.append(c);
    requestAnimationFrame(() => requestAnimationFrame(() => c.classList.add("raf-in")));
    setTimeout(() => prev.forEach((x) => x.remove()), 900);
  };
  img.src = url;
}
hub.toggle = (tab) => (hub.el ? hub.close() : hub.open(tab));

const HUB_TABS = [
  ["market", "Плагины"],
  ["lists", "Плейлисты"],
  ["themes", "Темы"],
  ["sound", "Эквалайзер"],
  ["stats", "Статистика"],
  ["settings", "Настройки"],
  ["status", "Состояние"],
];

hub.render = () => {
  clearInterval(hub.timer);
  if (!hub.el) return;
  // Перерисовка той же вкладки не должна отматывать её наверх
  const scroller = () => hub.body.querySelector(".raf-hub-scroll, .raf-list");
  const old = scroller();
  const same = hub.shown === hub.tab;
  const keep = old && same ? old.scrollTop : 0;
  hub.shown = hub.tab;
  hub.nav.querySelectorAll("[data-tab]").forEach((b) => { const on = b.dataset.tab === hub.tab; b.classList.toggle("is-active", on); on ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"); });
  const page = { market: () => pagePlugins("market"), lists: () => pagePlugins("lists"), themes: pageThemes, sound: () => pluginPage("equalizer"), stats: () => pluginPage("stats"), settings: pageSettings, status: pageStatus }[hub.tab]();
  hub.body.replaceChildren(["market", "lists"].includes(hub.tab) ? page : h("main", { class: "raf-hub-scroll" }, page));
  hub.body.classList.toggle("is-fresh", !same);
  const now = scroller();
  if (now && keep) now.scrollTop = keep;
  hub.placeThumbs();
};

// Подсветка выбранной вкладки и выбранного плагина плавно переезжает
hub.placeThumbs = () => {
  if (!hub.win || !hub.win.isConnected) return;
  const tab = hub.nav.querySelector(".is-active");
  if (tab) { hub.thumb.style.width = tab.offsetWidth + "px"; hub.thumb.style.transform = `translateX(${tab.offsetLeft}px)`; }
  const row = hub.body.querySelector(".raf-list-row.is-selected"), mark = hub.body.querySelector(".raf-list-thumb");
  if (mark) { mark.style.opacity = row ? 1 : 0; if (row) { mark.style.height = row.offsetHeight + "px"; mark.style.transform = `translateY(${row.offsetTop}px)`; } }
};

// ---------- Вкладка с панелью плагина (статистика, эквалайзер) ----------
function pluginPage(id) {
  const p = plugins.get(id);
  if (p && p.status === "running" && p.def.panel) {
    try { return h("div", { class: "raf-page" }, p.def.panel(p.ctx)); }
    catch (e) { return h("div", { class: "raf-page" }, h("div", { class: "raf-setting-hint" }, "Панель не загрузилась: " + e.message)); }
  }
  return h("div", { class: "raf-page" }, h("section", { class: "raf-section" },
    h("div", { class: "raf-setting-hint" }, p && p.status === "error" ? statusText(p) : "Ещё запускается"),
    h("div", { class: "raf-row", style: { marginTop: "12px" } },
      ui.button("Запустить ещё раз", async () => { await plugins.restart(id); hub.render(); }, { kind: "primary" }))));
}

const statusText = (p) =>
  p.status === "running" ? `Работает, ${p.cpuMs ?? 0} мс` : p.status === "error" ? `Ошибка: ${p.error}` : "Выключен";

hub.refreshStatuses = () => {
  if (!hub.el) return;
  for (const el of hub.el.querySelectorAll("[data-plugin-status]")) {
    const p = plugins.get(el.dataset.pluginStatus);
    if (!p) continue;
    el.textContent = statusText(p);
    el.className = "raf-card-status is-" + p.status;
  }
  for (const el of hub.el.querySelectorAll("[data-plugin]")) {
    const p = plugins.get(el.dataset.plugin);
    if (!p) continue;
    el.classList.toggle("is-on", p.status === "running");
    el.classList.toggle("is-error", p.status === "error");
    el.querySelector("input").checked = plugins.isEnabled(p.def.id);
  }
};

// ---------- Плагины: слева список, справа выбранный плагин ----------
// Встроенные плагины: у этих своя вкладка, у остальных настройки открываются окном
const CORE_TAB = { equalizer: "sound", stats: "stats", style: "themes" };
const isCore = (p) => !!p && p.def.core && !p.user;
const settingRows = (p) => { const l = (p.def.settings || []).filter((s) => !s.hidden); return l.length ? h("div", { class: "raf-group" }, l.map((s) => ui.settingRow(p.ctx, s))) : null; };
const openCore = (p) => R.sheet({ title: p.def.name, narrow: true, build: (body) => {
  const box = h("div", { class: "raf-stack" }, ui.note(p.def.description));
  body.append(box);
  if (p.status !== "running") return box.append(ui.note(p.status === "error" ? statusText(p) : "Ещё запускается"));
  if (p.def.panel) box.append(p.def.panel(p.ctx));
  const rows = settingRows(p);
  if (rows) box.append(rows);
} });

let selectedPlugin = null;
const lastPlugin = {};   // что было открыто на каждой вкладке
const pageOf = (id) => { const p = plugins.get(id); return p && !p.user && p.def.category === "lists" ? "lists" : "market"; };

// Переключатель строки не должен заодно открывать её
const pluginSwitch = (p) => {
  const t = ui.toggle(plugins.isEnabled(p.def.id), async (on) => { await plugins.setEnabled(p.def.id, on); hub.refreshStatuses(); hub.paintInspector(); }, p.def.name);
  t.addEventListener("click", (e) => e.stopPropagation());
  return t;
};

function pluginRow(p) {
  const d = p.def;
  const st = p.status === "running" ? " is-on" : p.status === "error" ? " is-error" : "";
  return h("div", { class: "raf-list-row" + st + (selectedPlugin === d.id ? " is-selected" : ""), "data-plugin": d.id, onClick: () => hub.selectPlugin(d.id) },
    h("span", { class: "raf-list-ic" }, icon(d.icon || "puzzle", 20)),
    h("button", { class: "raf-list-name" }, d.name),
    h("span", { class: "raf-list-off" }, "выключен"),
    pluginSwitch(p));
}

// Что умеет выбранный плагин и его настройки
function inspector(id) {
  if (id === "+") return [h("h1", null, "Свой плагин"), installSection(), catalogSection()];
  const p = plugins.get(id);
  if (!p) return [];
  const d = p.def;
  const on = p.status === "running";
  let panel = null;
  if (d.panel && on) {
    try { panel = d.panel(p.ctx); } catch (e) { panel = h("div", { class: "raf-setting-hint" }, "Панель не загрузилась: " + e.message); }
  }
  return [
    h("div", { class: "raf-detail-head" }, h("div", { class: "raf-detail-title" }, h("h1", null, d.name), pluginSwitch(p)), h("p", null, d.description || "")),
    p.status === "error" ? h("p", { class: "raf-detail-error" }, statusText(p)) : null,
    on ? settingRows(p) : null,
    panel,
    p.user ? h("div", null, ui.button("Удалить плагин", () => { plugins.removeUser(p.user); selectedPlugin = null; hub.render(); }, { iconName: "trash", kind: "danger" })) : null,
  ];
}

hub.paintInspector = () => {
  const box = hub.el && hub.el.querySelector(".raf-detail");
  if (!box) return;
  const same = box.dataset.for === selectedPlugin;
  const keep = same ? box.scrollTop : 0;
  box.dataset.for = selectedPlugin || "";
  box.replaceChildren(h("div", { class: "raf-detail-in" + (same ? "" : " is-fresh") }, inspector(selectedPlugin)));
  box.scrollTop = keep;
};
hub.selectPlugin = (id) => {
  const core = plugins.get(id);
  if (isCore(core)) return CORE_TAB[id] ? hub.open(CORE_TAB[id]) : openCore(core);
  const page = pageOf(id);
  if (!hub.el || hub.tab !== page) { lastPlugin[page] = id; return hub.open(page); }
  if (selectedPlugin === id) return;
  selectedPlugin = lastPlugin[page] = id;
  hub.el.querySelectorAll(".raf-list-row").forEach((e) => e.classList.toggle("is-selected", (e.dataset.plugin || "+") === id));
  hub.placeThumbs();
  hub.paintInspector();
};

// Одна и та же страница для «Плагинов» и «Плейлистов»: на второй только то, что работает с плейлистами
function pagePlugins(page) {
  const all = plugins.list().filter((p) => !p.def.hiddenInMarket && !isCore(p) && pageOf(p.def.id) === page);
  selectedPlugin = lastPlugin[page];
  if (selectedPlugin === "+" ? page !== "market" : !all.some((p) => p.def.id === selectedPlugin)) selectedPlugin = all[0] && all[0].def.id;
  const group = (p) => (p.user ? "user" : ["sound", "look"].includes(p.def.category) ? p.def.category : "tools");
  const part = (id, title) => {
    const list = all.filter((p) => group(p) === id).map(pluginRow);
    return list.length ? [h("h2", null, title), list] : null;
  };
  const add = h("div", { class: "raf-list-row is-add" + (selectedPlugin === "+" ? " is-selected" : ""), onClick: () => hub.selectPlugin("+") },
    h("span", { class: "raf-list-ic" }, icon("plus", 20)), h("button", { class: "raf-list-name" }, "Добавить свой"));
  const side = h("section", { class: "raf-detail" });
  side.dataset.for = selectedPlugin || "";
  side.append(h("div", { class: "raf-detail-in" }, inspector(selectedPlugin)));
  if (page === "lists") return h("div", { class: "raf-split" }, h("div", { class: "raf-list" }, h("span", { class: "raf-list-thumb" }), all.map(pluginRow)), side);
  return h("div", { class: "raf-split" },
    h("div", { class: "raf-list" }, h("span", { class: "raf-list-thumb" }), part("sound", "Звук"), part("look", "Вид"), part("tools", "Удобства"), part("user", "Свои"), add),
    side);
}

function installSection() {
  const url = h("input", { class: "raf-input", type: "url", placeholder: "https://…/plugin.js" });
  const file = h("input", { type: "file", accept: ".js,text/javascript", hidden: true });
  const install = (code, source, nameHint) => {
    const m = code.match(/id\s*:\s*["'`]([\w.-]+)["'`]/);
    const id = (m && m[1]) || nameHint.replace(/\W+/g, "-").toLowerCase();
    try { plugins.installUser({ id, name: nameHint, source, code, installedAt: Date.now() }); }
    catch (e) { return R.toast("Не установлен: " + e.message, { kind: "err" }); }
    R.toast(`Плагин «${id}» установлен`, { kind: "ok" });
    hub.render();
  };
  file.addEventListener("change", async () => {
    const f = file.files && file.files[0];
    if (!f) return;
    install(await f.text(), "file", f.name.replace(/\.js$/, ""));
  });
  return h("section", { class: "raf-section" },
    h("p", { class: "raf-muted" }, "Плагином может быть любой JavaScript-файл, который вызывает Rafferty.plugins.define. Устанавливайте только то, чему доверяете: плагин получает доступ к вашему Spotify."),
    h("div", { class: "raf-row" },
      url,
      ui.button("По ссылке", async () => {
        const u = url.value.trim();
        if (!/^https:\/\//.test(u)) return R.toast("Нужна ссылка https://", { kind: "err" });
        try {
          const r = await fetch(u);
          if (!r.ok) throw new Error("HTTP " + r.status);
          install(await r.text(), u, u.split("/").pop().replace(/\.js.*$/, ""));
        } catch (e) { R.toast("Не удалось скачать: " + e.message, { kind: "err" }); }
      }, { kind: "primary", iconName: "link" }),
      ui.button("Из файла", () => file.click(), { iconName: "file" }),
      file));
}

function catalogSection() {
  const url = settings.get("catalog-url", "");
  if (!url) return null;
  const box = h("div", { class: "raf-grid" }, h("div", { class: "raf-empty" }, "Загружаю каталог…"));
  fetch(url).then((r) => { if (!/^https:/.test(r.url)) throw new Error("нужен адрес https"); return r.json(); }).then((items) => {
    box.replaceChildren(...items.map((it) => h("article", { class: "raf-card" },
      h("div", { class: "raf-card-head" }, h("div", { class: "raf-card-icon" }, icon(it.icon || "puzzle", 22)),
        h("div", { class: "raf-card-title" }, h("div", { class: "raf-card-name" }, it.name), h("div", { class: "raf-card-status" }, it.author ? "от " + it.author : ""))),
      h("p", { class: "raf-card-desc" }, it.description || ""),
      h("div", { class: "raf-card-foot" }, h("span", { class: "raf-grow" }),
        ui.button("Установить", async () => {
          try {
            if (!/^https:\/\//.test(it.url)) throw new Error("ссылка не https");
            const r = await fetch(it.url);
            if (!r.ok) throw new Error("HTTP " + r.status);
            const code = await r.text();
            plugins.installUser({ id: it.id, name: it.name, source: it.url, code, installedAt: Date.now() });
            R.toast(`«${it.name}» установлен`, { kind: "ok" });
            hub.render();
          } catch (e) { R.toast("Ошибка: " + e.message, { kind: "err" }); }
        }, { kind: "primary" })))));
  }).catch((e) => box.replaceChildren(h("div", { class: "raf-empty" }, "Каталог недоступен: " + e.message)));
  return h("section", { class: "raf-section" }, h("h2", null, "Каталог сообщества"), box);
}

// ---------- Темы ----------
function themePreview(t) {
  const p = themes.resolve(t.id);
  const isOrig = !p.bg;
  const v = isOrig ? { bg: "#121212", surface: "#1f1f1f", accent: "#1ed760", text: "#ffffff", sub: "#b3b3b3" } : p;
  const rgba = (hex, a) => `rgba(${color.hexToRgb(hex).join(",")},${a})`;
  // Пятна света рисуем теми же цветами, что и настоящий фон
  const lights = t.mesh || (t.art === "aura" ? [[0.12, 0, 0.6, "#ff7a45", 0.5], [0.95, 0.95, 0.6, "#3f7bff", 0.45]] : null);
  const own = t.skin !== "modern" ? {} : {
    "--p-wall": lights ? lights.map(([x, y, r, c, a]) => `radial-gradient(circle at ${x * 100}% ${y * 100}%, ${rgba(c, a)}, ${rgba(c, a * 0.55)} ${r * 45}%, ${rgba(c, 0)} ${r * 100}%)`).join(",") : "none",
    "--p-panel": t.art ? t.glass : t.panel, "--p-page": t.art ? "transparent" : t.page || t.bg, "--p-line": t.line, "--p-barbg": t.barBg || t.panel, "--p-r": (t.r / 30).toFixed(2) + "em", "--p-c": (t.c / 24).toFixed(2) + "em", "--p-gap": (t.gap / 22).toFixed(2) + "em" };
  return h("div", { class: "raf-theme-preview" + (t.skin ? " is-" + t.skin : "") + (t.skin === "modern" ? ` is-bar-${t.bar} is-art-${t.art || "none"}` : ""), style: { ...own, "--p-bg": v.bg, "--p-surface": v.surface, "--p-accent": v.accent, "--p-text": v.text, "--p-sub": v.sub } },
    h("div", { class: "raf-tp-side" }, h("i"), h("i"), h("i")),
    h("div", { class: "raf-tp-main" }, h("b"), h("i"), h("i"), h("div", { class: "raf-tp-row" }, h("span"), h("span"), h("span"))),
    h("div", { class: "raf-tp-bar" }, h("span", { class: "raf-tp-play" }), h("span", { class: "raf-tp-progress" })));
}

function pageThemes() {
  const cur = themes.currentId();
  const pick = (t) => () => { themes.set(t.id); hub.render(); };
  // Темы, которые переделывают весь Spotify: показываем, каким он станет
  const skins = (group) => h("div", { class: "raf-skins" }, themes.list.filter((t) => t.group === group).map((t) =>
    h("button", { class: "raf-skin" + (t.id === cur ? " is-active" : ""), "aria-pressed": String(t.id === cur), onClick: pick(t) },
      themePreview(t), h("b", t.title ? { style: { fontFamily: t.title[0], fontWeight: Math.max(400, t.title[1]) } } : null, t.name), h("span", null, t.note))));
  // Только цвета: плитка в цветах самой темы
  const swatches = h("div", { class: "raf-swatches" }, themes.list.filter((t) => !t.skin).map((t) => {
    const r = themes.resolve(t.id);
    const v = r.bg ? r : { bg: "#121212", surface: "#1f1f1f", accent: "#1ed760", text: "#ffffff", sub: "#b3b3b3" };
    return h("button", { class: "raf-swatch" + (t.id === cur ? " is-active" : ""), "aria-pressed": String(t.id === cur), title: t.note, onClick: pick(t), style: { "--p-bg": v.bg, "--p-surface": v.surface, "--p-accent": v.accent, "--p-text": v.text } },
      h("i"), t.name);
  }));

  // Своя тема: 5 цветов. Пустые (панели, текст) подбираются от фона автоматически.
  const c = themes.custom();
  const shown = themes.resolve("custom");
  const colorField = (key, label) => {
    const inp = h("input", { type: "color", class: "raf-color", value: c[key] || shown[key] });
    inp.addEventListener("change", () => {
      if (key === "accent" && settings.get("theme:coverAccent", false)) {
        // Выбрали акцент сами — обложка не должна его перебивать
        settings.set("theme:coverAccent", false);
        R.toast("«Акцент из обложки» выключен: теперь акцент ваш");
      }
      themes.setCustom({ ...themes.custom(), [key]: inp.value });
      if (themes.currentId() !== "custom") themes.set("custom");
      hub.render();
    });
    return h("label", { class: "raf-colorlabel" }, inp, label);
  };
  const customRow = h("div", { class: "raf-row raf-wrap" },
    colorField("bg", "Фон"), colorField("surface", "Панели"), colorField("accent", "Акцент"), colorField("text", "Текст"), colorField("sub", "Второй текст"),
    ui.button("Авто-подбор", () => { const x = themes.custom(); themes.setCustom({ bg: x.bg, accent: x.accent }); hub.render(); }, { iconName: "pulse" }));

  // Фон приложения
  const L = themes.look();
  const lookRow = (label, hint, control) => h("div", { class: "raf-setting" },
    h("div", { class: "raf-setting-text" }, h("div", { class: "raf-setting-label" }, label), hint ? h("div", { class: "raf-setting-hint" }, hint) : null), control);
  const withGlass = (patch) => (themes.look().glass === 0 && patch.bgMode && patch.bgMode !== "theme" ? { ...patch, glass: 40 } : patch);
  const setLook = (patch, rerender) => { themes.setLook(withGlass(patch)); if (rerender) hub.render(); };
  const modeSel = ui.select([
    { value: "theme", label: "Цвет темы" },
    { value: "gradient", label: "Градиент" },
    { value: "image", label: "Своя картинка" },
    { value: "cover", label: "Обложка трека" },
  ], L.bgMode, (v) => setLook({ bgMode: v }, true));
  const bgSection = [lookRow("Фон приложения", "Виден за панелями, если сделать их прозрачными", modeSel)];
  if (L.bgMode === "gradient") {
    const g2 = h("input", { type: "color", class: "raf-color", value: L.grad2 });
    g2.addEventListener("change", () => setLook({ grad2: g2.value }));
    bgSection.push(lookRow("Второй цвет градиента", null, g2));
    bgSection.push(lookRow("Угол градиента", null, ui.slider({ min: 0, max: 360, step: 15, value: L.gradAngle, format: (v) => v + "°", onChange: (v) => setLook({ gradAngle: v }) })));
  }
  if (L.bgMode === "image") {
    const url = h("input", { type: "text", class: "raf-input", placeholder: "https://… ссылка на картинку", value: L.image.startsWith("data:") ? "" : L.image });
    url.addEventListener("change", () => setLook({ image: url.value.trim() }));
    const file = h("input", { type: "file", accept: "image/*", style: { display: "none" } });
    file.addEventListener("change", async () => {
      const f = file.files && file.files[0];
      if (!f) return;
      try { setLook({ image: await shrinkImage(f) }, true); R.toast("Фон обновлён"); }
      catch (e) { R.toast("Не удалось открыть картинку: " + e.message, { kind: "error" }); }
    });
    bgSection.push(lookRow("Картинка", L.image.startsWith("data:") ? "Сейчас: картинка из файла" : "Ссылка или файл с компьютера",
      h("div", { class: "raf-row" }, url, file, ui.button("Файл…", () => file.click(), { iconName: "file" }))));
  }
  if (L.bgMode !== "theme") {
    bgSection.push(lookRow("Затемнение", null, ui.slider({ min: 0, max: 90, step: 5, value: L.dim, format: (v) => v + "%", onChange: (v) => setLook({ dim: v }) })));
    bgSection.push(lookRow("Размытие", null, ui.slider({ min: 0, max: 60, step: 2, value: L.blur, format: (v) => v + " px", onChange: (v) => setLook({ blur: v }) })));
  }
  bgSection.push(lookRow("Прозрачность панелей", "0% — обычные панели. Больше — сквозь них виден фон", ui.slider({ min: 0, max: 90, step: 5, value: L.glass, format: (v) => v + "%", onChange: (v) => setLook({ glass: v }) })));
  bgSection.push(lookRow("Шрифт интерфейса", null, ui.select(themes.fonts, L.font, (v) => setLook({ font: v }))));

  // Свой CSS
  const css = h("textarea", { class: "raf-input raf-textarea raf-cssbox", spellcheck: "false", placeholder: "/* Например: */\n.main-view-container { border-radius: 16px; }" });
  css.value = L.css;
  const cssSection = h("section", { class: "raf-section" }, h("h2", null, "Свой CSS"),
    css,
    h("div", { class: "raf-row" },
      ui.button("Применить", () => { themes.setLook({ css: css.value }); R.toast("CSS применён"); }, { kind: "primary", iconName: "check" }),
      ui.button("Очистить", () => { css.value = ""; themes.setLook({ css: "" }); })));

  // Поделиться темой
  const code = h("input", { type: "text", class: "raf-input", placeholder: "Вставьте код темы RAFTHEME:…" });
  const shareSection = h("section", { class: "raf-section" }, h("h2", null, "Поделиться темой"),
    h("div", { class: "raf-row" },
      ui.button("Скопировать код темы", async () => {
        try { await navigator.clipboard.writeText(themes.exportCode()); R.toast("Код темы скопирован"); }
        catch { code.value = themes.exportCode(); code.select(); R.toast("Скопируйте код из поля"); }
      }, { iconName: "link" }),
      code,
      ui.button("Применить код", () => {
        try { themes.importCode(code.value); hub.render(); R.toast("Тема применена"); }
        catch (e) { R.toast(e.message, { kind: "error" }); }
      })));

  const coverOn = settings.get("theme:coverAccent", false);
  const coverRow = h("div", { class: "raf-setting" },
    h("div", { class: "raf-setting-text" }, h("div", { class: "raf-setting-label" }, "Акцент из обложки"),
      h("div", { class: "raf-setting-hint" }, coverOn ? "Включено: цвет кнопок и подсветки сейчас берётся из обложки, а не из темы" : "Цвет кнопок и подсветки будет браться из обложки текущего трека")),
    ui.toggle(coverOn, (v) => { settings.set("theme:coverAccent", v); hub.render(); }));
  const pageRow = h("div", { class: "raf-setting" },
    h("div", { class: "raf-setting-text" }, h("div", { class: "raf-setting-label" }, "Цвета страниц из обложек"),
      h("div", { class: "raf-setting-hint" }, "Как в обычном Spotify: шапки плейлистов и альбомов окрашиваются под обложку. Выключено — везде фон темы")),
    ui.toggle(settings.get("theme:pageColors", false), (v) => settings.set("theme:pageColors", v)));

  return h("div", { class: "raf-page is-wide is-split" },
    [["song", "Меняются вместе с песней"], ["deep", "Глубокий свет"], ["strict", "Строгие"], ["light", "Светлые"], ["odd", "Необычные"]].map(([g, name]) =>
      h("section", { class: "raf-section is-full" }, h("h2", null, name), skins(g))),
    h("section", { class: "raf-section is-full" }, h("h2", null, "Только цвета"), swatches),
    h("section", { class: "raf-section" }, h("h2", null, "Своя тема"), customRow),
    h("section", { class: "raf-section" }, h("h2", null, "Фон и шрифт"), bgSection),
    h("section", { class: "raf-section" }, h("h2", null, "Динамика"), coverRow, pageRow),
    h("section", { class: "raf-section" }, h("h2", null, "Оформление"), plugins.get("style").def.settings.map((s) => ui.settingRow(plugins.get("style").ctx, s))),
    cssSection,
    shareSection);
}

// Картинка из файла → JPEG до 1920 px, чтобы поместиться в настройки
function shrinkImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1920 / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("формат не поддерживается")); };
    img.src = url;
  });
}

// ---------- Настройки ----------
function pageSettings() {
  const row = (label, hint, control) => h("div", { class: "raf-setting" },
    h("div", { class: "raf-setting-text" }, h("div", { class: "raf-setting-label" }, label), hint ? h("div", { class: "raf-setting-hint" }, hint) : null), control);

  const catalog = h("input", { class: "raf-input", type: "url", placeholder: "https://…/catalog.json", value: settings.get("catalog-url", "") });
  catalog.addEventListener("change", () => settings.set("catalog-url", catalog.value.trim()));

  const io = h("textarea", { class: "raf-input raf-textarea", placeholder: "Сюда вставьте резервную копию для импорта" });
  let resetArmed = false;

  return h("div", { class: "raf-page is-split" },
    h("section", { class: "raf-section" }, h("h2", null, "Общие"),
      row("Язык", "Spotify перезагрузит окно, музыка не прервётся", ui.select([{ value: "auto", label: "Как в Spotify" }, { value: "en", label: "English" }, { value: "ru", label: "Русский" }], settings.get("lang", "auto"), (v) => {
        settings.set("lang", v === "auto" ? undefined : v); setTimeout(() => location.reload(), 250);
      })),
      row("Каталог плагинов", "Адрес JSON-каталога сообщества: появится во вкладке «Плагины»", catalog)),
    updatesSection(row),
    h("section", { class: "raf-section" }, h("h2", null, "Тексты и плашка"),
      ["lyrics", "overlay", "pill"].map((id) => plugins.get(id)).filter(Boolean).map((p) => row(p.def.name, null, ui.button("Настроить", () => openCore(p))))),
    h("section", { class: "raf-section" }, h("h2", null, "Горячие клавиши"),
      h("p", { class: "raf-muted" }, "Нажмите на сочетание и задайте новое. Backspace — отключить, Esc — отмена."),
      hotkeysBox(),
      h("div", { class: "raf-row", style: { marginTop: "10px" } }, ui.button("Вернуть стандартные", () => { R.resetHotkeys(); hub.render(); }))),
    h("section", { class: "raf-section" }, h("h2", null, "Резервная копия"),
      h("div", { class: "raf-row" },
        ui.button("Скопировать настройки", async () => {
          try { await navigator.clipboard.writeText(JSON.stringify(settings.exportAll())); R.toast("Настройки скопированы в буфер обмена", { kind: "ok" }); }
          catch { io.value = JSON.stringify(settings.exportAll()); io.select(); R.toast("Скопируйте копию из поля"); }
        }, { iconName: "file" }),
        ui.button("Импортировать", () => {
          try {
            const copy = JSON.parse(io.value);
            // Сторонние плагины — это чужой код: в чужой копии они могут оказаться без ведома владельца
            const extra = JSON.parse(copy["rafferty:user-plugins"] || "[]");
            if (extra.length && !confirm(`В копии есть сторонние плагины: ${extra.map((x) => x.name || x.id).join(", ")}. Они получат доступ к вашему Spotify. Установить их?`)) delete copy["rafferty:user-plugins"];
            settings.importAll(copy); R.toast("Импортировано, перезапускаю…", { kind: "ok" }); setTimeout(() => location.reload(), 800); }
          catch { R.toast("Это не похоже на резервную копию Rafferty", { kind: "err" }); }
        })),
      io),
    h("section", { class: "raf-section" }, h("h2", null, "Сброс"),
      h("p", { class: "raf-muted" }, "Вернёт все плагины, темы и настройки Rafferty к стандартным. Spotify не затрагивается."),
      ui.button("Сбросить всё", (e) => {
        if (!resetArmed) { resetArmed = true; e.currentTarget.lastChild.textContent = "Точно сбросить? Нажмите ещё раз"; return; }
        settings.reset();
        location.reload();
      }, { kind: "danger", iconName: "trash" })));
}

// ---------- Горячие клавиши: переназначение ----------
function hotkeysBox() {
  const box = h("div", { class: "raf-keys" });
  let listening = null;   // { btn, id, off }
  const stop = () => {
    if (!listening) return;
    window.removeEventListener("keydown", listening.off, true);
    R.hotkeyPaused = false;
    listening = null;
  };
  const paint = () => {
    stop();
    box.replaceChildren(...R.hotkeyList().map((k) => {
      const btn = h("button", { class: "raf-kbd" + (k.combo ? "" : " is-off"), title: "Нажмите, чтобы задать сочетание" }, R.formatCombo(k.combo));
      btn.addEventListener("click", () => {
        stop();
        btn.textContent = "Нажмите сочетание…";
        btn.classList.add("is-listening");
        R.hotkeyPaused = true;
        const off = (e) => {
          if (!box.isConnected) return stop();   // меню закрыли, не дождавшись сочетания
          e.preventDefault(); e.stopPropagation();
          if (e.key === "Escape") return paint();
          if (e.key === "Backspace" && !e.ctrlKey && !e.altKey && !e.shiftKey) { R.setHotkey(k.id, ""); return paint(); }
          const combo = R.comboFromEvent(e);
          if (!combo) return;   // ждём основную клавишу после модификаторов
          if (!/^(ctrl|alt)\+/.test(combo) && !/^f\d+$/.test(combo.split("+").pop())) {
            btn.textContent = "Нужен Ctrl или Alt (или F1–F12)";
            return;
          }
          R.setHotkey(k.id, combo);
          paint();
        };
        listening = { off };
        window.addEventListener("keydown", off, true);
      });
      return h("div", { class: "raf-keyrow" }, h("span", null, k.label),
        h("div", { class: "raf-row", style: { gap: "6px", flexWrap: "nowrap" } },
          k.custom ? h("button", { class: "raf-iconbtn raf-keyreset", title: "Вернуть: " + R.formatCombo(k.id), "aria-label": "Вернуть стандартное", onClick: () => { R.setHotkey(k.id, null); paint(); } }, icon("close", 14)) : null,
          btn));
    }));
  };
  paint();
  return box;
}

// ---------- Обновления (через аудиомодуль) ----------
function updatesSection(row) {
  const URL_ = "http://127.0.0.1:47801";
  const info = h("div", { class: "raf-setting-hint" }, "Проверяю…");
  const toggleBox = h("div");
  const checkBtn = ui.button("Проверить сейчас", async () => {
    try {
      busy = true; fails = 0; checkBtn.disabled = true;
      info.textContent = "Проверяю…";
      for (let i = 0; ; i++) { try { await fetch(URL_ + "/update", { cache: "no-store" }); break; } catch (e) { if (i > 3) throw e; await sleep(1500); } }
      for (let i = 0; i < 80; i++) { await sleep(1500); const j = await load(); if (j && !j.updating) break; }
    } catch { R.toast("Модуль Rafferty не запущен", { kind: "err" }); }
    finally { busy = false; checkBtn.disabled = false; load(); }
  }, { iconName: "pulse" });
  let busy = false, fails = 0;
  const load = async () => {
    try {
      const j = await (await fetch(URL_ + "/status", { cache: "no-store" })).json();
      fails = 0;
      const newer = j.installed && j.installed !== R.version && j.installed.localeCompare(R.version, undefined, { numeric: true }) > 0;
      info.textContent = (j.updating ? "Идёт проверка… " : "") +
        (newer ? `Скачана версия ${j.installed}: перезапустите Spotify, чтобы она заработала. ` : `Сейчас работает ${R.version}. `) +
        (j.updateLog ? "Последнее: " + j.updateLog.replace(/^\S+ \S+ update: /, "") : "");
      if (typeof j.autoUpdate === "boolean") {
        toggleBox.replaceChildren(ui.toggle(j.autoUpdate, async (on) => {
          try { await fetch(URL_ + "/autoupdate?on=" + (on ? 1 : 0), { cache: "no-store" }); R.toast(on ? "Автообновление включено" : "Автообновление выключено"); }
          catch { R.toast("Модуль Rafferty не запущен", { kind: "err" }); }
        }, "Автообновление"));
      } else toggleBox.replaceChildren(h("span", { class: "raf-muted" }, "обновите модуль"));
      return j;
    } catch {
      // Пока ставится новая версия, модуль перезапускается. Пишем, что его нет, только если он так и не вернулся
      if (++fails < (busy ? 20 : 4)) { info.textContent = busy ? "Проверяю… Модуль перезапускается, это несколько секунд." : "Жду модуль Rafferty…"; if (!busy) setTimeout(() => info.isConnected && load(), 2000); return null; }
      info.textContent = "Модуль Rafferty не запущен: автообновление не работает. Запустите «rafferty-spotify audio» или переустановите через RaffertySetup.exe.";
      toggleBox.replaceChildren();
      return null;
    }
  };
  load();
  return h("section", { class: "raf-section" }, h("h2", null, "Обновления"),
    row("Автообновление", "Проверяется при каждом запуске Spotify, при входе в Windows и раз в 6 часов. Spotify не закрывается: новая версия заработает после перезапуска.", toggleBox),
    info,
    h("div", { class: "raf-row", style: { marginTop: "10px" } }, checkBtn, ui.button("Что нового", () => { hub.close(); notes.open(); }),
      ui.button("Все версии", () => window.open("https://github.com/Dav-Sargsyan/rafferty-spotify/releases"), { iconName: "link" })));
}

// ---------- Состояние ----------
function pageStatus() {
  const stats = h("div", { class: "raf-stats" });
  const list = h("div", { class: "raf-status-list" });
  const paint = () => {
    const cut = performance.now() - 60000;
    const ev = lag.events.filter((e) => e.t > cut);
    const longest = ev.reduce((m, e) => Math.max(m, e.d), 0);
    const mem = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) + " МБ" : "—";
    const stat = (v, l, cls) => h("div", { class: "raf-stat " + (cls || "") }, h("b", null, v), h("span", null, l));
    stats.replaceChildren(
      stat(`${R.timings.ownMs ?? "…"} мс`, "работа Rafferty при запуске"),
      stat(`${((R.timings.bootMs || 0) / 1000).toFixed(1)} с`, "до готовности (вместе со Spotify)"),
      stat(String(ev.length), "подвисаний за минуту", ev.length > 5 ? "is-warn" : ""),
      stat(`${Math.round(longest)} мс`, "самое долгое", longest > 200 ? "is-warn" : ""),
      stat(mem, "память JS"),
      stat(String(plugins.list().filter((p) => p.status === "running").length), "плагинов работает"));
    list.replaceChildren(...plugins.list().map((p) =>
      h("div", { class: "raf-status-row" },
        h("span", { class: "raf-dot is-" + p.status }),
        h("span", { class: "raf-status-name" }, p.def.name),
        h("span", { class: "raf-card-status is-" + p.status, "data-plugin-status": p.def.id }, statusText(p)))));
  };
  paint();
  hub.timer = setInterval(() => { if (hub.el && hub.tab === "status") paint(); }, 2000);
  return h("div", { class: "raf-page is-split" },
    stats,
    h("section", { class: "raf-section" }, h("h2", null, "Плагины"), list),
    h("p", { class: "raf-muted" }, "Подвисание — это задача дольше 50 мс в интерфейсе Spotify. Если их много, включите «Турбо-режим» во вкладке «Плагины»."));
}
