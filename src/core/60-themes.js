// Темы: переопределяем CSS-переменные дизайн-системы Spotify (encore).
// Это стабильный слой: имена вроде --background-base не меняются от сборки к сборке,
// в отличие от классов. Тема — это только переменные, никакого JS в рантайме.

const THEMES = [
  { id: "spotify", name: "Spotify", note: "Оригинальные цвета" },
  { id: "midnight", name: "Midnight", note: "Фирменная тема Rafferty", bg: "#0b0a14", surface: "#16142a", accent: "#a78bfa", text: "#f4f1ff", sub: "#a7a1c9" },
  { id: "aurora", name: "Aurora", note: "Северное сияние", bg: "#06110e", surface: "#0f1f1a", accent: "#34e3a4", text: "#ecfff8", sub: "#8fb9ab" },
  { id: "rose", name: "Rose", note: "Тёплый розовый", bg: "#13090d", surface: "#22121a", accent: "#ff6b9a", text: "#fff1f5", sub: "#c79aa9" },
  { id: "sunset", name: "Sunset", note: "Закат", bg: "#120a07", surface: "#22140e", accent: "#ff9149", text: "#fff5ee", sub: "#c6a694" },
  { id: "ocean", name: "Ocean", note: "Глубокий синий", bg: "#050e18", surface: "#0c1b2b", accent: "#4cb2ff", text: "#eef7ff", sub: "#93afc8" },
  { id: "fjord", name: "Fjord", note: "Спокойный холодный", bg: "#1b202a", surface: "#252c39", accent: "#88c0d0", text: "#eceff4", sub: "#a3adc2" },
  { id: "crimson", name: "Crimson", note: "Красный неон", bg: "#0e0708", surface: "#1c0f11", accent: "#ff3b4e", text: "#fff0f1", sub: "#bf9a9e" },
  { id: "mono", name: "Mono", note: "Чёрно-белая", bg: "#000000", surface: "#121212", accent: "#ffffff", text: "#ffffff", sub: "#9a9a9a" },
  { id: "dracula", name: "Dracula", note: "Классика для ночи", bg: "#1e1f29", surface: "#282a36", accent: "#bd93f9", text: "#f8f8f2", sub: "#a4a8c2" },
  { id: "catppuccin", name: "Catppuccin", note: "Мягкая пастель", bg: "#1e1e2e", surface: "#2a2b3c", accent: "#cba6f7", text: "#cdd6f4", sub: "#a6adc8" },
  { id: "tokyo", name: "Tokyo Night", note: "Неон ночного города", bg: "#1a1b26", surface: "#24283b", accent: "#7aa2f7", text: "#c0caf5", sub: "#9aa5ce" },
  { id: "gruvbox", name: "Gruvbox", note: "Тёплый ретро", bg: "#1d2021", surface: "#282828", accent: "#fabd2f", text: "#ebdbb2", sub: "#a89984" },
  { id: "matcha", name: "Matcha", note: "Зелёный чай", bg: "#0f1410", surface: "#1a2219", accent: "#9ccc65", text: "#eef5e9", sub: "#9fb39a" },
  { id: "coffee", name: "Coffee", note: "Кофе с молоком", bg: "#16110d", surface: "#241b15", accent: "#d4a373", text: "#f5ebe0", sub: "#bfa892" },
  { id: "neon", name: "Neon", note: "Киберпанк", bg: "#07070d", surface: "#12121f", accent: "#00f0ff", text: "#eafcff", sub: "#8aa6b3" },
  // Темы с полем skin меняют не только цвета, но и весь вид Spotify (src/styles/skin-*.css)
  { id: "island", skin: "island", name: "Остров", note: "Плеер парит над страницей, фон берётся из обложки", bg: "#15131c", surface: "#211e2b", accent: "#ffffff", text: "#ffffff", sub: "#c9c4d6" },
  { id: "vinyl", skin: "vinyl", name: "Винил", note: "Деревянная дека, обложка крутится как пластинка", bg: "#1c1410", surface: "#2b1f17", accent: "#e8873a", text: "#f7ead8", sub: "#bfa78c" },
  { id: "win98", skin: "win98", name: "98", note: "Окна, кнопки и панель задач из девяностых", bg: "#ffffff", surface: "#c0c0c0", accent: "#000080", text: "#000000", sub: "#3c3c3c" },
  { id: "commander", skin: "commander", name: "Командир", note: "Синие панели, рамки и моноширинный текст", bg: "#0000a8", surface: "#000080", accent: "#fcfc54", text: "#54fcfc", sub: "#a8d8e8" },
  { id: "riso", skin: "riso", name: "Ризограф", note: "Светлая печать в две краски, обложки проявляются под мышью", bg: "#f3f4f6", surface: "#ffffff", accent: "#ff3f86", text: "#14256e", sub: "#43529a" },
  { id: "custom", name: "Своя", note: "Свои цвета: фон, панели, акцент, текст" },
];

const FONTS = [
  { value: "", label: "Как в Spotify" },
  { value: "Segoe UI Variable Text", label: "Segoe UI" },
  { value: "Bahnschrift", label: "Bahnschrift" },
  { value: "Trebuchet MS", label: "Trebuchet" },
  { value: "Verdana", label: "Verdana" },
  { value: "Georgia", label: "Georgia (с засечками)" },
  { value: "Consolas", label: "Consolas (моноширинный)" },
];

// Оформление поверх любой темы: фон приложения, прозрачность панелей, шрифт, свой CSS
const LOOK_DEFAULTS = { bgMode: "theme", grad2: "#3b1d6e", gradAngle: 135, image: "", dim: 35, blur: 0, glass: 0, font: "", css: "" };

function paletteFor(t) {
  const { bg, surface, accent, text, sub } = t;
  const on = color.onColor(accent);
  return {
    base: {
      "--background-base": bg,
      "--background-highlight": color.mix(bg, text, 0.07),
      "--background-press": color.mix(bg, "#000000", 0.5),
      "--background-elevated-base": surface,
      "--background-elevated-highlight": color.mix(surface, text, 0.07),
      "--background-elevated-press": color.mix(surface, "#000000", 0.3),
      "--background-tinted-base": color.rgba(text, 0.1),
      "--background-tinted-highlight": color.rgba(text, 0.14),
      "--background-tinted-press": color.rgba(text, 0.21),
      "--text-base": text,
      "--text-subdued": sub,
      "--text-bright-accent": accent,
      "--text-positive": accent,
      "--essential-base": text,
      "--essential-subdued": color.mix(sub, bg, 0.3),
      "--essential-bright-accent": accent,
      "--essential-positive": accent,
      "--decorative-base": text,
      "--decorative-subdued": color.mix(bg, text, 0.12),
    },
    accentSet: {
      "--background-base": accent,
      "--background-highlight": color.mix(accent, "#ffffff", 0.15),
      "--background-press": color.mix(accent, "#000000", 0.15),
      "--background-elevated-base": color.mix(accent, "#ffffff", 0.15),
      "--background-elevated-highlight": color.mix(accent, "#ffffff", 0.15),
      "--background-elevated-press": color.mix(accent, "#000000", 0.15),
      "--background-tinted-base": accent,
      "--background-tinted-highlight": accent,
      "--background-tinted-press": accent,
      "--text-base": on, "--text-subdued": on, "--text-bright-accent": on,
      "--essential-base": on, "--essential-subdued": on, "--essential-bright-accent": on,
      "--decorative-base": on,
      "--decorative-subdued": color.mix(accent, "#000000", 0.15),
    },
  };
}

const varsToCss = (vars) => Object.entries(vars).map(([k, v]) => `${k}:${v} !important;`).join("");

function themeCss(t) {
  const p = paletteFor(t);
  // Spotify красит шапки страниц и панели под обложку: пишет --background-base и соседей
  // прямо в style элемента. Если «цвета страниц» выключены, возвращаем туда цвета темы.
  const pageVars = ["--background-base", "--background-highlight", "--background-press", "--background-elevated-base", "--background-elevated-highlight", "--background-elevated-press"];
  const neutral = settings.get("theme:pageColors", false) ? "" :
    `.encore-dark-theme [style*="--background-base"]{${pageVars.map((k) => `${k}:${p.base[k]} !important;`).join("")}}
.encore-dark-theme [style*="--background-base-high-contrast"]{--background-base-high-contrast:${p.base["--background-elevated-base"]} !important;}`;
  return neutral + `
:root{--raf-accent:${t.accent};--raf-accent-rgb:${color.hexToRgb(t.accent).join(",")};--raf-bg:${t.bg};--raf-surface:${t.surface};--raf-text:${t.text};--raf-sub:${t.sub};--raf-on-accent:${color.onColor(t.accent)};}
.encore-dark-theme,.encore-dark-theme .encore-base-set,.encore-dark-theme .encore-app-frame-set{${varsToCss(p.base)}}
.encore-dark-theme .encore-bright-accent-set{${varsToCss(p.accentSet)}}
body,#main{background-color:${t.bg} !important;}
::selection{background:${color.rgba(t.accent, 0.35)};}
`;
}

let wallCover = null;

function lookCss(t, L) {
  let css = "";
  // Прозрачные панели нужны только когда есть свой фон приложения: без него сквозь них
  // видно чёрное окно, и градиенты страниц Spotify обрываются полосой
  const hasWall = L.bgMode !== "theme";
  if (hasWall && L.glass > 0 && t.bg) {
    const p = paletteFor(t).base;
    const a = 1 - L.glass / 100;
    const keys = ["--background-base", "--background-press", "--background-highlight", "--background-elevated-base", "--background-elevated-highlight", "--background-elevated-press"];
    const sel = ".encore-dark-theme,.encore-dark-theme .encore-base-set,.encore-dark-theme .encore-app-frame-set" +
      (settings.get("theme:pageColors", false) ? "" : ',.encore-dark-theme [style*="--background-base"]');
    css += `${sel}{${keys.map((k) => `${k}:${color.rgba(p[k], k.includes("elevated") ? Math.min(1, a + 0.15) : a)} !important;`).join("")}}`;
  }
  // Фон приложения
  const safeUrl = (u) => String(u).replace(/["\\\n\r]/g, "");
  let wall = null;
  if (L.bgMode === "gradient") wall = `linear-gradient(${L.gradAngle}deg, ${t.bg || "#121212"}, ${L.grad2})`;
  else if (L.bgMode === "image" && L.image) wall = `url("${safeUrl(L.image)}") center / cover no-repeat`;
  else if (L.bgMode === "cover" && wallCover) wall = `url("${safeUrl(wallCover)}") center / cover no-repeat`;
  if (wall) {
    const pad = L.blur ? -L.blur * 2 : 0;
    css += `body::before{content:"";position:fixed;inset:${pad}px;z-index:0;pointer-events:none;background:${wall};${L.blur ? `filter:blur(${L.blur}px);` : ""}}
body::after{content:"";position:fixed;inset:0;z-index:0;pointer-events:none;background:rgba(0,0,0,${L.dim / 100});}
#main{position:relative;z-index:1;background:transparent !important;}
.raf-clear,#global-nav-bar{background:transparent !important;}`;
  }
  // Шрифт интерфейса
  if (L.font) {
    const st = `"${L.font.replace(/"/g, "")}", system-ui, sans-serif`;
    css += `:root,.encore-dark-theme,.encore-base-set{--encore-body-font-stack:${st} !important;--encore-title-font-stack:${st} !important;--encore-variable-font-stack:${st} !important;}
body{font-family:${st} !important;}`;
  }
  return css;
}

const themes = (R.themes = new Emitter());
themes.list = THEMES;
themes.fonts = FONTS;
themes.currentId = () => settings.get("theme", "midnight");
// Оформление приходит и из чужих кодов тем: проверяем всё, иначе одно кривое значение
// сломало бы запуск Rafferty целиком
const HEX = /^#[0-9a-f]{6}$/i;
themes.custom = () => {
  const c = settings.get("theme:custom", null), out = { bg: "#0d0d12", accent: "#a78bfa" };
  if (c && typeof c === "object") for (const k of ["bg", "surface", "accent", "text", "sub"]) if (HEX.test(c[k])) out[k] = c[k];
  return out;
};
const cleanLook = (x) => {
  const L = { ...LOOK_DEFAULTS };
  if (x && typeof x === "object") for (const k in LOOK_DEFAULTS) if (typeof x[k] === typeof LOOK_DEFAULTS[k]) L[k] = x[k];
  if (!["theme", "gradient", "image", "cover"].includes(L.bgMode)) L.bgMode = "theme";
  if (!HEX.test(L.grad2)) L.grad2 = LOOK_DEFAULTS.grad2;
  for (const [k, a, b] of [["gradAngle", 0, 360], ["dim", 0, 100], ["blur", 0, 100], ["glass", 0, 100]]) L[k] = Number.isFinite(L[k]) ? clamp(L[k], a, b) : LOOK_DEFAULTS[k];
  if (!/^(https?:\/\/|data:image\/)/i.test(L.image)) L.image = "";
  L.font = L.font.replace(/["'\\;{}<>\r\n]/g, "");
  return L;
};
themes.look = () => cleanLook(settings.get("theme:look", null));
themes.setLook = (patch) => { settings.set("theme:look", { ...themes.look(), ...patch }); themes.apply(); };

// Свой фон закрывают сплошные контейнеры Spotify между #main и #main-view (у них хешированные
// классы). Помечаем их классом raf-clear, когда фон включён; React их почти не пересоздаёт.
const markWallClear = () => {
  const on = themes.look().bgMode !== "theme";
  document.querySelectorAll(".raf-clear").forEach((e) => { if (!on) e.classList.remove("raf-clear"); });
  if (!on) return;
  const mv = document.getElementById("main-view");
  for (let e = mv && mv.parentElement; e && e.id !== "main" && e !== document.body; e = e.parentElement) e.classList.add("raf-clear");
};
R.watch("#main-view", markWallClear);
themes.on("change", markWallClear);

// «Остров» показывает за страницей обложку, а Spotify кладёт под содержимое сплошную подложку (на
// странице исполнителя, в правой панели). Классы у неё меняются от версии к версии, поэтому узнаём
// её по виду: сплошной цвет во всю ширину. Карточки уже, липкие шапки должны закрывать список — их не трогаем.
const clearPlates = (root, box, depth = 0) => {
  for (const el of box.children) {
    if (el.nodeType !== 1 || el.offsetHeight < 60 || el.offsetWidth < root.offsetWidth * 0.95) { if (el.offsetWidth || !el.firstElementChild || depth > 7) continue; }
    const s = getComputedStyle(el);
    if (s.position === "sticky" || s.position === "fixed") continue;
    if (!el.classList.contains("raf-plate")) {
      const m = /^rgba?\(([^)]+)\)$/.exec(s.backgroundColor), a = m ? m[1].split(",") : [];
      if (a.length && (a.length < 4 || +a[3] > 0.5) && !s.backgroundImage.includes("url(")) el.classList.add("raf-plate");
    }
    if (depth < 8) clearPlates(root, el, depth + 1);
  }
};
// Верхние строки страницы и панели повторяют фон: кладём картинку так, чтобы она совпала с той, что позади
let artSize = null, artBox = null;
const ART_BARS = ['#main-view [data-testid="topbar"] > div:first-child', "#Desktop_PanelContainer_Id [data-npv-root] > div:first-child"];
const seatArt = () => {
  const on = artSize && document.documentElement.dataset.rafSkin === "island" && !document.documentElement.hasAttribute("data-raf-wall");
  if (!on) { for (const s of ART_BARS) { const el = document.querySelector(s); if (el) el.style.removeProperty("background-image"); } return; }
  const k = Math.max(innerWidth / artSize[0], innerHeight / artSize[1]), w = artSize[0] * k, hh = artSize[1] * k;
  const bars = ART_BARS.map((s) => document.querySelector(s)).filter(Boolean), at = bars.map((el) => el.getBoundingClientRect());
  bars.forEach((el, i) => {
    // У панели поверх картинки то же стекло, что у неё самой
    el.style.setProperty("background-image", (el.closest("#Desktop_PanelContainer_Id") ? "linear-gradient(rgba(255,255,255,.07),rgba(255,255,255,.07))," : "") + `url("${artBlob}")`, "important");
    el.style.setProperty("--art-size", `${w.toFixed(1)}px ${hh.toFixed(1)}px`);
    el.style.setProperty("--art-at", `${((innerWidth - w) / 2 - at[i].left).toFixed(1)}px ${((innerHeight - hh) / 2 - at[i].top).toFixed(1)}px`);
  });
};
// Окно или панели поменяли размер
let seatT = 0;
const seatLater = () => { clearTimeout(seatT); seatT = setTimeout(seatArt, 120); };
window.addEventListener("resize", seatLater, { passive: true });
const plates = {};
const plateWatch = (sel) => R.watch(sel, (el) => {
  if (document.documentElement.dataset.rafSkin !== "island") { plates[sel] = null; return; }
  const path = (R.platform && R.platform.getHistory && (R.platform.getHistory().location || {}).pathname) || "", now = performance.now();
  let p = plates[sel];
  if (!p || p.el !== el || p.path !== path || p.first !== el.firstElementChild) {
    p = plates[sel] = { el, path, first: el.firstElementChild, till: now + 12000, last: -1e9 };
    if (!artBox) artBox = new ResizeObserver(seatLater);
    artBox.observe(el);
  }
  // Страница догружается первые секунды. Дальше не трогаем: замеры при прокрутке стоили бы кадров
  if (now > p.till) return;
  if (now - p.last < 700) { clearTimeout(p.late); p.late = setTimeout(() => { if (plates[sel] === p && el.isConnected) { clearPlates(el, el); seatArt(); } }, 750); return; }
  p.last = now;
  clearPlates(el, el);
  seatArt();
});
plateWatch("#main-view main");
plateWatch("#Desktop_PanelContainer_Id");
themes.on("change", () => { for (const k in plates) plates[k] = null; seatArt(); });

if (DEV) {
  // Какие слои Spotify закрывают фон приложения: на секунду включаем градиент и смотрим, что над ним
  R.devTests = R.devTests || {};
  R.devTests.wallpaper = async () => {
    const saved = settings.get("theme:look", undefined);
    themes.setLook({ bgMode: "gradient", glass: 40 });
    await sleep(400);
    const opaque = [];
    for (const [x, y] of [[innerWidth * 0.5, innerHeight * 0.5], [innerWidth * 0.12, innerHeight * 0.5], [innerWidth * 0.5, 30]]) {
      const stack = document.elementsFromPoint(x, y);
      const row = [];
      for (const e of stack) {
        const cs = getComputedStyle(e);
        const bg = cs.backgroundColor, img = cs.backgroundImage;
        const m = /rgba?\(([^)]+)\)/.exec(bg);
        const a = m ? (m[1].split(",")[3] === undefined ? 1 : parseFloat(m[1].split(",")[3])) : 0;
        if (a > 0.05 || (img && img !== "none")) row.push(`${e.tagName.toLowerCase()}${e.id ? "#" + e.id : ""}.${String(e.className).split(" ").slice(0, 2).join(".")}[${e.getAttribute("data-testid") || ""}] bg=${bg} img=${img === "none" ? "" : img.slice(0, 40)}`);
        if (e === document.body) break;
      }
      opaque.push({ at: [Math.round(x), Math.round(y)], layers: row.slice(0, 12) });
    }
    const before = getComputedStyle(document.body, "::before");
    const res = { mainExists: !!document.getElementById("main"), bodyKids: [...document.body.children].map((c) => c.tagName + (c.id ? "#" + c.id : "")).slice(0, 10),
      beforeBg: before.backgroundImage.slice(0, 60), beforeZ: before.zIndex, opaque };
    if (saved === undefined) settings.remove("theme:look"); else settings.set("theme:look", saved);
    themes.apply();
    return res;
  };
}
themes.setWallCover = (url) => {
  if (url === wallCover) return;
  wallCover = url;
  if (themes.look().bgMode === "cover") themes.apply();
  themes.paintArt();
};

// Фон «Острова»: обложка, размытая один раз в маленьком canvas. Живой CSS-фильтр на весь экран
// пересчитывался бы видеокартой в каждом кадре прокрутки.
// Картинку раскодирует и сжимает браузер в фоне, а ставим её прямо на элементы: новая таблица стилей
// на каждую песню заставляла бы пересчитывать страницу.
let artUrl = null, artEl = null, artBlob = "", artRun = 0;
themes.paintArt = async () => {
  const url = wallCover, my = ++artRun;
  if (!url || url === artUrl || document.documentElement.dataset.rafSkin !== "island" || themes.look().bgMode !== "theme") return;
  try {
    const pic = await createImageBitmap(await (await fetch(url)).blob(), { resizeWidth: 110, resizeHeight: 110, resizeQuality: "medium" });
    if (my !== artRun) return pic.close();
    const c = new OffscreenCanvas(192, 120), g = c.getContext("2d", { willReadFrequently: true });
    g.filter = "blur(6.5px) saturate(1.6) brightness(0.5)";
    g.drawImage(pic, -14, -50, 220, 220); pic.close();
    const next = URL.createObjectURL(await c.convertToBlob({ type: "image/webp", quality: 0.92 })), ready = new Image();
    ready.src = next; await ready.decode();   // меняем, когда картинка готова: без чёрного кадра между песнями
    if (my !== artRun) return URL.revokeObjectURL(next);
    const old = artBlob;
    artUrl = url; artBlob = next; artSize = [192, 120];
    if (!artEl) artEl = h("div", { id: "raf-art", "aria-hidden": "true" });
    if (!artEl.isConnected) document.body.prepend(artEl);
    artEl.style.backgroundImage = `url("${next}")`;
    seatArt();
    if (old) setTimeout(() => URL.revokeObjectURL(old), 3000);
  } catch (e) { warn("фон «Острова»", e); }
};

// Метки для тем: по ним стили находят панель плеера и правую панель без дорогих :has()
const mark = (el, name) => { if (el && el.dataset.rafEl !== name) el.dataset.rafEl = name; };
watch('[data-testid="now-playing-bar"]', (el) => mark(el.parentElement, "bar"));
watch("#Desktop_PanelContainer_Id", (el) => {
  const root = el.closest('[data-testid="root"]');
  let col = el;
  while (root && col && col.parentElement && col.parentElement.parentElement !== root) col = col.parentElement;
  if (root && col) mark(col.firstElementChild, "side");
});

themes.resolve = (id) => {
  const t = THEMES.find((x) => x.id === id) || THEMES[1];
  if (t.id !== "custom") return t;
  const c = themes.custom();
  // Не заданные цвета подбираются автоматически от фона
  const text = c.text || (color.lum(c.bg) > 0.4 ? "#0b0b0b" : "#f5f5f7");
  return {
    ...t,
    bg: c.bg,
    surface: c.surface || color.mix(c.bg, text, 0.06),
    accent: c.accent,
    text,
    sub: c.sub || color.mix(text, c.bg, 0.38),
  };
};

let coverAccent = null;
themes.setCoverAccent = (hex) => { if (hex === coverAccent) return; coverAccent = hex; themes.apply(); };

themes.apply = (id = themes.currentId()) => {
  const base = themes.resolve(id);
  const L = themes.look();
  if (!base.bg) {
    // Оригинал Spotify, но переменные Rafferty для своего UI всё равно нужны
    const acc = coverAccent || "#1ed760";
    addStyle("theme", `:root{--raf-accent:${acc};--raf-accent-rgb:${color.hexToRgb(acc).join(",")};--raf-bg:#121212;--raf-surface:#1f1f1f;--raf-text:#ffffff;--raf-sub:#b3b3b3;--raf-on-accent:${color.onColor(acc)};}` + lookCss({}, L));
  } else {
    const t = coverAccent ? { ...base, accent: coverAccent } : base;
    addStyle("theme", themeCss(t) + lookCss(t, L));
  }
  const root = document.documentElement;
  const skin = base.skin || "";
  skin ? (root.dataset.rafSkin = skin) : delete root.dataset.rafSkin;
  L.bgMode !== "theme" ? (root.dataset.rafWall = "") : delete root.dataset.rafWall;
  const light = !!base.bg && color.lum(base.bg) > 0.4;
  root.toggleAttribute("data-raf-light", light);
  addStyle("skin", (light ? STYLES.light : "") + (skin ? STYLES["skin-" + skin] || "" : ""));
  addStyle("user-css", L.css || "");
  themes.emit("change", id);
  themes.paintArt();
};

themes.set = (id) => { settings.set("theme", id); themes.apply(id); };
themes.setCustom = (c) => { settings.set("theme:custom", c); if (themes.currentId() === "custom") themes.apply("custom"); };
settings.on("theme:pageColors", () => themes.apply());
themes.paletteOf = (id) => themes.resolve(id);

// Поделиться темой: всё оформление одной строкой (картинка из файла не входит — слишком большая)
themes.exportCode = () => {
  const look = themes.look();
  if (look.image.startsWith("data:")) look.image = "";
  const data = { v: 1, theme: themes.currentId(), custom: themes.custom(), look, coverAccent: settings.get("theme:coverAccent", false) };
  return "RAFTHEME:" + btoa(unescape(encodeURIComponent(JSON.stringify(data))));
};
themes.importCode = (code) => {
  const m = String(code).trim().match(/^RAFTHEME:([A-Za-z0-9+/=]+)$/);
  if (!m) throw new Error("Это не код темы Rafferty");
  let d;
  try { d = JSON.parse(decodeURIComponent(escape(atob(m[1])))); } catch { throw new Error("Код темы повреждён"); }
  if (!d || d.v !== 1) throw new Error("Неизвестная версия кода темы");
  if (d.custom && /^#[0-9a-f]{6}$/i.test(d.custom.bg) && /^#[0-9a-f]{6}$/i.test(d.custom.accent)) settings.set("theme:custom", d.custom);
  if (d.look) {
    const look = cleanLook(d.look);
    // Чужой CSS не должен ничего загружать из интернета, чужая картинка — только по https
    if (/url\s*\(|image-set|@import|@font-face|\\/i.test(look.css)) look.css = "";
    if (!/^https:\/\//i.test(look.image)) look.image = "";
    settings.set("theme:look", look);
  }
  settings.set("theme:coverAccent", !!d.coverAccent);
  themes.set(THEMES.some((t) => t.id === d.theme) ? d.theme : "custom");
};
