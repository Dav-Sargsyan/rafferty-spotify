// Центр управления Rafferty: магазин плагинов, темы, настройки, состояние.
// Открывается кликом по логотипу или Ctrl+Shift+K.

const hub = (R.hub = { el: null, tab: "market" });

const CATEGORIES = [
  { id: "all", label: "Все" },
  { id: "on", label: "Включённые" },
  { id: "sound", label: "Звук" },
  { id: "look", label: "Вид" },
  { id: "tools", label: "Утилиты" },
];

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
  const win = h("div", { class: "raf-hub-window", role: "dialog", "aria-label": "Rafferty" });
  hub.el = h("div", { id: "raf-hub", class: "raf-hub" }, h("div", { class: "raf-hub-backdrop", onClick: hub.close }), win);
  hub.win = win;
  document.body.append(hub.el);
  hub.render();
  requestAnimationFrame(() => hub.el.classList.add("raf-in"));
  hub.offChange = plugins.on("change", () => hub.tab === "market" || hub.tab === "status" ? hub.refreshStatuses() : null);
};

hub.close = () => {
  if (!hub.el) return;
  const el = hub.el;
  hub.el = null;
  hub.offChange && hub.offChange();
  clearInterval(hub.timer);
  el.classList.remove("raf-in");
  setTimeout(() => el.remove(), 220);
};
hub.toggle = (tab) => (hub.el ? hub.close() : hub.open(tab));

hub.render = () => {
  clearInterval(hub.timer);
  const nav = [
    ["market", "Маркет", "puzzle"],
    ["themes", "Темы", "palette"],
    ["sound", "Эквалайзер", "volume"],
    ["import", "Перенос", "import"],
    ["stats", "Статистика", "chart"],
    ["settings", "Настройки", "gear"],
    ["status", "Состояние", "pulse"],
  ];
  const side = h("aside", { class: "raf-hub-side" },
    h("div", { class: "raf-hub-brand" }, h("span", { class: "raf-wordmark" }, "rafferty"), h("span", { class: "raf-hub-ver" }, "v" + R.version)),
    h("nav", { class: "raf-hub-nav" }, nav.map(([id, label, ic]) =>
      h("button", { class: "raf-hub-navbtn" + (hub.tab === id ? " is-active" : ""), onClick: () => { hub.tab = id; hub.render(); } }, icon(ic, 18), label))),
    h("div", { class: "raf-hub-foot" }, `Spotify ${(R.platform && R.platform.version) || "?"}`));
  const page = { market: pageMarket, themes: pageThemes, sound: () => pluginPage("equalizer", "Эквалайзер выключен. Он работает через аудиомодуль Rafferty, как Sound Booster.", "Включить эквалайзер", "volume"), import: () => pluginPage("import", "Плагин «Перенос плейлистов» выключен.", "Включить перенос", "import"), stats: pageStats, settings: pageSettings, status: pageStatus }[hub.tab]();
  const title = nav.find((n) => n[0] === hub.tab)[1];
  const main = h("main", { class: "raf-hub-main" },
    h("header", { class: "raf-hub-head" }, h("h1", null, title), h("button", { class: "raf-iconbtn", "aria-label": "Закрыть", onClick: hub.close }, icon("close", 20))),
    h("div", { class: "raf-hub-scroll" }, page));
  hub.win.replaceChildren(side, main);
};

// ---------- Вкладка с панелью плагина (статистика, эквалайзер) ----------
function pluginPage(id, offText, btnText, ic) {
  const p = plugins.get(id);
  if (p && p.status === "running" && p.def.panel) {
    try { return h("div", { class: "raf-page" }, p.def.panel(p.ctx)); }
    catch (e) { return h("div", { class: "raf-page" }, h("div", { class: "raf-setting-hint" }, "Панель не загрузилась: " + e.message)); }
  }
  return h("div", { class: "raf-page" }, h("section", { class: "raf-section" },
    h("div", { class: "raf-setting-hint" }, offText),
    h("div", { class: "raf-row", style: { marginTop: "12px" } },
      ui.button(btnText, async () => { await plugins.setEnabled(id, true); hub.render(); }, { kind: "primary", iconName: ic }))));
}
const pageStats = () => pluginPage("stats", "Плагин «Статистика» выключен. Он считает прослушивания только у вас на компьютере.", "Включить статистику", "chart");

const statusText = (p) =>
  p.status === "running" ? `Работает · ${p.cpuMs ?? 0} мс` : p.status === "error" ? `Ошибка: ${p.error}` : "Выключен";

hub.refreshStatuses = () => {
  if (!hub.el) return;
  for (const el of hub.el.querySelectorAll("[data-plugin-status]")) {
    const p = plugins.get(el.dataset.pluginStatus);
    if (!p) continue;
    el.textContent = statusText(p);
    el.className = "raf-card-status is-" + p.status;
    const card = el.closest(".raf-card");
    if (card) card.classList.toggle("is-on", p.status === "running");
  }
};

// ---------- Маркет ----------
let marketFilter = "all";
let marketQuery = "";
const expanded = new Set();

function pluginCard(p) {
  const d = p.def;
  const enabled = plugins.isEnabled(d.id);
  const hasSettings = (d.settings && d.settings.length) || d.panel;
  const settingsBox = h("div", { class: "raf-card-settings" });
  const fillSettings = () => {
    settingsBox.replaceChildren(
      ...(d.settings || []).filter((s) => !s.hidden).map((s) => ui.settingRow(p.ctx, s)),
      d.panel ? (() => { try { return d.panel(p.ctx); } catch (e) { return h("div", { class: "raf-setting-hint" }, "Панель не загрузилась: " + e.message); } })() : null);
  };
  const card = h("article", { class: "raf-card" + (p.status === "running" ? " is-on" : "") + (expanded.has(d.id) ? " is-open" : "") },
    h("div", { class: "raf-card-head" },
      h("div", { class: "raf-card-icon" }, icon(d.icon || "puzzle", 22)),
      h("div", { class: "raf-card-title" },
        h("div", { class: "raf-card-name" }, d.name, p.user ? h("span", { class: "raf-chip" }, "свой") : null),
        h("div", { class: "raf-card-status is-" + p.status, "data-plugin-status": d.id }, statusText(p))),
      ui.toggle(enabled, async (on) => { await plugins.setEnabled(d.id, on); if (on && expanded.has(d.id)) fillSettings(); }, d.name)),
    h("p", { class: "raf-card-desc" }, d.description || ""),
    h("div", { class: "raf-card-foot" },
      (d.tags || []).map((t) => h("span", { class: "raf-tag" }, t)),
      h("span", { class: "raf-grow" }),
      p.user ? ui.button("Удалить", () => { plugins.removeUser(p.user); hub.render(); }, { iconName: "trash" }) : null,
      hasSettings ? ui.button(expanded.has(d.id) ? "Скрыть" : "Настроить", (e) => {
        const open = !expanded.has(d.id);
        open ? expanded.add(d.id) : expanded.delete(d.id);
        card.classList.toggle("is-open", open);
        e.currentTarget.lastChild.textContent = open ? "Скрыть" : "Настроить";
        if (open) fillSettings();
      }, { iconName: "gear" }) : null),
    settingsBox);
  if (expanded.has(d.id)) fillSettings();
  return card;
}

function pageMarket() {
  const grid = h("div", { class: "raf-grid" });
  const fill = () => {
    const q = marketQuery.toLowerCase();
    const list = plugins.list().filter((p) => {
      const d = p.def;
      if (d.hiddenInMarket) return false;
      if (marketFilter === "on" && !plugins.isEnabled(d.id)) return false;
      if (!["all", "on"].includes(marketFilter) && d.category !== marketFilter) return false;
      if (q && !(`${d.name} ${d.description} ${(d.tags || []).join(" ")}`.toLowerCase().includes(q))) return false;
      return true;
    });
    grid.replaceChildren(...(list.length ? list.map(pluginCard) : [h("div", { class: "raf-empty" }, "Ничего не найдено")]));
  };
  const search = h("input", { class: "raf-input raf-search", type: "search", placeholder: "Поиск плагинов…", value: marketQuery });
  search.addEventListener("input", () => { marketQuery = search.value; fill(); });
  const chips = h("div", { class: "raf-chips" }, CATEGORIES.map((c) =>
    h("button", { class: "raf-chipbtn" + (marketFilter === c.id ? " is-active" : ""), onClick: (e) => {
      marketFilter = c.id;
      chips.querySelectorAll(".raf-chipbtn").forEach((b) => b.classList.remove("is-active"));
      e.currentTarget.classList.add("is-active");
      fill();
    } }, c.label)));
  fill();
  return h("div", { class: "raf-page" },
    h("div", { class: "raf-toolbar" }, search, chips),
    grid,
    installSection(),
    catalogSection());
}

function installSection() {
  const url = h("input", { class: "raf-input", type: "url", placeholder: "https://…/plugin.js" });
  const file = h("input", { type: "file", accept: ".js,text/javascript", hidden: true });
  const install = (code, source, nameHint) => {
    const m = code.match(/id\s*:\s*["'`]([\w.-]+)["'`]/);
    const id = (m && m[1]) || nameHint.replace(/\W+/g, "-").toLowerCase();
    plugins.installUser({ id, name: nameHint, source, code, installedAt: Date.now() });
    R.toast(`Плагин «${id}» установлен`, { kind: "ok" });
    hub.render();
  };
  file.addEventListener("change", async () => {
    const f = file.files && file.files[0];
    if (!f) return;
    install(await f.text(), "file", f.name.replace(/\.js$/, ""));
  });
  return h("section", { class: "raf-section" },
    h("h2", null, "Установить свой плагин"),
    h("p", { class: "raf-muted" }, "Плагин — это обычный JS-файл, который вызывает Rafferty.plugins.define({...}). Устанавливайте только то, чему доверяете: плагин работает внутри Spotify с вашим аккаунтом."),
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
  fetch(url).then((r) => r.json()).then((items) => {
    box.replaceChildren(...items.map((it) => h("article", { class: "raf-card" },
      h("div", { class: "raf-card-head" }, h("div", { class: "raf-card-icon" }, icon(it.icon || "puzzle", 22)),
        h("div", { class: "raf-card-title" }, h("div", { class: "raf-card-name" }, it.name), h("div", { class: "raf-card-status" }, it.author ? "от " + it.author : ""))),
      h("p", { class: "raf-card-desc" }, it.description || ""),
      h("div", { class: "raf-card-foot" }, h("span", { class: "raf-grow" }),
        ui.button("Установить", async () => {
          try {
            const code = await (await fetch(it.url)).text();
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
  return h("div", { class: "raf-theme-preview", style: { "--p-bg": v.bg, "--p-surface": v.surface, "--p-accent": v.accent, "--p-text": v.text, "--p-sub": v.sub } },
    h("div", { class: "raf-tp-side" }, h("i"), h("i"), h("i")),
    h("div", { class: "raf-tp-main" }, h("b"), h("i"), h("i"), h("div", { class: "raf-tp-row" }, h("span"), h("span"), h("span"))),
    h("div", { class: "raf-tp-bar" }, h("span", { class: "raf-tp-play" }), h("span", { class: "raf-tp-progress" })));
}

function pageThemes() {
  const cur = themes.currentId();
  const grid = h("div", { class: "raf-theme-grid" }, themes.list.map((t) =>
    h("button", { class: "raf-theme" + (t.id === cur ? " is-active" : ""), onClick: () => { themes.set(t.id); hub.render(); } },
      themePreview(t),
      h("div", { class: "raf-theme-meta" }, h("b", null, t.name), h("span", null, t.note)),
      t.id === cur ? h("span", { class: "raf-theme-check" }, icon("check", 14)) : null)));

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

  return h("div", { class: "raf-page" }, grid,
    h("section", { class: "raf-section" }, h("h2", null, "Своя тема"), customRow),
    h("section", { class: "raf-section" }, h("h2", null, "Фон и шрифт"), bgSection),
    h("section", { class: "raf-section" }, h("h2", null, "Динамика"), coverRow, pageRow),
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

  return h("div", { class: "raf-page" },
    h("section", { class: "raf-section" }, h("h2", null, "Общие"),
      row("Каталог плагинов", "Адрес JSON-каталога сообщества: появится в Маркете", catalog)),
    updatesSection(row),
    h("section", { class: "raf-section" }, h("h2", null, "Горячие клавиши"),
      h("p", { class: "raf-muted" }, "Нажмите на сочетание и задайте новое. Backspace — отключить, Esc — отмена."),
      hotkeysBox(),
      h("div", { class: "raf-row", style: { marginTop: "10px" } }, ui.button("Вернуть стандартные", () => { R.resetHotkeys(); hub.render(); }))),
    h("section", { class: "raf-section" }, h("h2", null, "Резервная копия"),
      h("div", { class: "raf-row" },
        ui.button("Скопировать настройки", async () => {
          await navigator.clipboard.writeText(JSON.stringify(settings.exportAll()));
          R.toast("Настройки скопированы в буфер обмена", { kind: "ok" });
        }, { iconName: "file" }),
        ui.button("Импортировать", () => {
          try { settings.importAll(JSON.parse(io.value)); R.toast("Импортировано, перезапускаю…", { kind: "ok" }); setTimeout(() => location.reload(), 800); }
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
      await fetch(URL_ + "/update", { cache: "no-store" });
      R.toast("Проверяю обновления…");
      for (let i = 0; i < 40; i++) { await sleep(1500); const j = await load(); if (j && !j.updating) break; }
    } catch { R.toast("Модуль Rafferty не запущен", { kind: "err" }); }
  }, { iconName: "pulse" });
  const load = async () => {
    try {
      const j = await (await fetch(URL_ + "/status", { cache: "no-store" })).json();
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
      info.textContent = "Модуль Rafferty не запущен: автообновление не работает. Запустите «rafferty-spotify audio» или переустановите через RaffertySetup.exe.";
      toggleBox.replaceChildren();
      return null;
    }
  };
  load();
  return h("section", { class: "raf-section" }, h("h2", null, "Обновления"),
    row("Автообновление", "Модуль проверяет GitHub при входе в Windows и раз в 6 часов. Spotify не закрывается: новая версия заработает после перезапуска.", toggleBox),
    info,
    h("div", { class: "raf-row", style: { marginTop: "10px" } }, checkBtn,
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
  return h("div", { class: "raf-page" },
    stats,
    h("section", { class: "raf-section" }, h("h2", null, "Плагины"), list),
    h("p", { class: "raf-muted" }, "Подвисание — это задача дольше 50 мс в интерфейсе Spotify. Если их много, включите «Турбо-режим» в Маркете."));
}
