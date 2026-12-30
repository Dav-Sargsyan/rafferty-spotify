// Темы: переопределяем CSS-переменные дизайн-системы Spotify (encore).
// Это стабильный слой: имена вроде --background-base не меняются от сборки к сборке,
// в отличие от классов. Тема — это только переменные, никакого JS в рантайме.

const SANS = '"Segoe UI Variable Display", "Segoe UI", var(--encore-title-font-stack, sans-serif)', SERIF = '"Sitka Display", "Sitka", "Constantia", Georgia, serif';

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
  // Темы с полем skin меняют не только цвета, но и весь вид Spotify (src/styles/skin-*.css).
  // skin: "modern" — общая основа, отличия в полях:
  //   art    — фон за страницей: "cover" (обложка песни), "aura" (свет её цветов), "cinema" (она же, но только сверху), "mesh" (свои пятна света)
  //   mesh   — пятна [x, y, радиус, цвет, сила] в долях экрана
  //   bar    — плеер: "pill" парит, "dock" отдельной панелью, "line" полосой
  //   r, c   — скругление панелей и обложек; title — шрифт, жирность и плотность заголовков
  { id: "island", skin: "island", group: "song", art: "cover", name: "Остров", note: "Плеер парит над страницей, фон берётся из обложки", bg: "#15131c", surface: "#211e2b", accent: "#ffffff", text: "#ffffff", sub: "#c9c4d6" },
  { id: "aura", skin: "modern", group: "song", name: "Аура", note: "Чёрный экран и свет в цветах играющей песни", bg: "#050506", surface: "#141416", accent: "#ffffff", text: "#ffffff", sub: "#b4b4ba",
    art: "aura", bar: "line", barBg: "rgba(0,0,0,.35)", glass: "rgba(255,255,255,.045)", line: "rgba(255,255,255,.08)", r: 18, c: 14, gap: 8, title: [SANS, 700, "-.04em"] },
  { id: "glass", skin: "modern", group: "song", name: "Стекло", note: "Обложка во весь экран, панели как матовое стекло", bg: "#1a1a1e", surface: "#2c2c32", accent: "#ffffff", text: "#ffffff", sub: "#dcdce2",
    art: "cover", tone: "clear", bar: "dock", barBg: "rgba(255,255,255,.14)", glass: "rgba(255,255,255,.13)", line: "rgba(255,255,255,.2)", r: 16, c: 10, gap: 12, title: [SANS, 600, "-.03em"] },
  { id: "cinema", skin: "modern", group: "song", name: "Кино", note: "Обложка светит сверху и уходит в темноту, как титры", bg: "#070709", surface: "#17171a", accent: "#f2f2f4", text: "#ffffff", sub: "#b8b8be",
    art: "cinema", bar: "line", barBg: "#070709", glass: "rgba(255,255,255,.04)", line: "rgba(255,255,255,.07)", r: 12, c: 6, gap: 8, title: [SANS, 800, "-.05em"] },

  { id: "dusk", skin: "modern", group: "deep", name: "Сумерки", note: "Последний свет на горизонте, заголовки с засечками", bg: "#170d1c", surface: "#2a1a30", accent: "#ffb37a", text: "#fff4ec", sub: "#dcc3c8",
    art: "mesh", mesh: [[0.1, -0.1, 0.9, "#3c2a7a", 0.75], [0.3, 1.1, 0.8, "#b2386b", 0.6], [0.85, 1.15, 0.85, "#f08a4b", 0.62]], bar: "pill", barBg: "#241526", glass: "rgba(255,238,230,.065)", line: "rgba(255,228,214,.1)", r: 24, c: 16, gap: 10, title: [SERIF, 600, "-.02em"] },
  { id: "polar", skin: "modern", group: "deep", name: "Полярная ночь", note: "Зелёное и фиолетовое сияние в тёмном небе", bg: "#060b18", surface: "#121c30", accent: "#7ff0cf", text: "#eefaf8", sub: "#afc6d0",
    art: "mesh", mesh: [[0.1, 0.05, 0.7, "#5b4be0", 0.5], [0.72, -0.15, 0.75, "#1fbf9a", 0.5], [0.5, 1.2, 0.8, "#0e5a8a", 0.45]], bar: "pill", barBg: "#0e1628", glass: "rgba(220,245,255,.055)", line: "rgba(200,240,255,.1)", r: 24, c: 16, gap: 10, title: [SANS, 700, "-.04em"] },
  { id: "deep", skin: "modern", group: "deep", name: "Глубина", note: "Свет сверху уходит в тёмную воду", bg: "#03101c", surface: "#0d2233", accent: "#6fd0ff", text: "#eef8ff", sub: "#a5c2d6",
    art: "mesh", mesh: [[0.5, -0.25, 0.95, "#1c7fc0", 0.66], [0.05, 0.6, 0.7, "#0b3f78", 0.5], [0.95, 0.75, 0.6, "#0a5560", 0.4]], bar: "dock", barBg: "rgba(4,18,31,.55)", glass: "rgba(190,230,255,.055)", line: "rgba(180,225,255,.09)", r: 20, c: 14, gap: 10, title: [SANS, 600, "-.035em"] },
  { id: "orchid", skin: "modern", group: "deep", name: "Орхидея", note: "Тёплый розовый и фиолетовый свет", bg: "#160818", surface: "#2b1430", accent: "#ff9ccb", text: "#fff0f7", sub: "#dcb8d0",
    art: "mesh", mesh: [[0.95, 0, 0.8, "#c2347f", 0.6], [0, 0.4, 0.8, "#6a2bbf", 0.55], [0.55, 1.2, 0.65, "#f06a8a", 0.42]], bar: "dock", barBg: "rgba(24,8,28,.5)", glass: "rgba(255,225,245,.065)", line: "rgba(255,215,240,.11)", r: 22, c: 18, gap: 10, title: [SANS, 700, "-.04em"] },

  { id: "obsidian", skin: "modern", group: "strict", name: "Обсидиан", note: "Чистый чёрный и тонкие линии, экономит OLED-экран", bg: "#000000", surface: "#101011", accent: "#ededf0", text: "#ffffff", sub: "#a2a2a8",
    bar: "line", line: "rgba(255,255,255,.12)", panel: "#000000", r: 0, c: 4, gap: 8, title: [SANS, 600, "-.045em"] },
  { id: "graphite", skin: "modern", group: "strict", name: "Графит", note: "Нейтральный серый, приподнятые панели, серебро", bg: "#121315", surface: "#25282b", accent: "#cfd6de", text: "#f1f3f5", sub: "#a3aab2",
    bar: "dock", line: "rgba(255,255,255,.05)", panel: "#1b1d20", page: "#1b1d20", r: 14, c: 8, gap: 8, title: [SANS, 600, "-.03em"] },
  { id: "velvet", skin: "modern", group: "strict", name: "Бархат", note: "Тёмный бордовый, шампань и заголовки с засечками", bg: "#16060b", surface: "#2a0f18", accent: "#e3c08a", text: "#f8ece4", sub: "#cbaaa6",
    bar: "line", line: "rgba(227,192,138,.14)", panel: "#1c080f", r: 10, c: 3, gap: 8, title: [SERIF, 600, "-.02em"] },
  { id: "pine", skin: "modern", group: "strict", name: "Хвоя", note: "Глубокий зелёный и тёплая латунь", bg: "#0a1612", surface: "#182c24", accent: "#d8b36a", text: "#eef3ec", sub: "#a6baad",
    bar: "dock", line: "rgba(216,179,106,.1)", panel: "#10201a", page: "#0d1b16", r: 18, c: 12, gap: 10, title: [SANS, 700, "-.035em"] },

  { id: "daybreak", skin: "modern", group: "light", name: "Рассвет", note: "Светлое небо, голубой переходит в персиковый", bg: "#e3ebf8", surface: "#ffffff", accent: "#2f5bea", text: "#131a2b", sub: "#475270",
    art: "mesh", mesh: [[0.05, -0.1, 0.8, "#a4c5ff", 0.85], [0.98, 0.95, 0.85, "#ffcdb2", 0.95], [0.5, 1.2, 0.7, "#ffb5c8", 0.6], [0.55, 0.3, 0.55, "#f8fbff", 0.8]], bar: "pill", barBg: "#fbfcff", glass: "rgba(255,255,255,.52)", line: "rgba(255,255,255,.75)", r: 24, c: 16, gap: 10, title: [SANS, 700, "-.04em"] },
  { id: "lavender", skin: "modern", group: "light", name: "Лаванда", note: "Мягкий сиреневый свет, тёмный текст", bg: "#ebe6f8", surface: "#ffffff", accent: "#6a3fd6", text: "#1d1533", sub: "#544a70",
    art: "mesh", mesh: [[0, 0.1, 0.8, "#c9b6ff", 0.8], [1, 0.1, 0.7, "#f8cbe7", 0.85], [0.7, 1.15, 0.8, "#b9d3ff", 0.8]], bar: "dock", barBg: "rgba(255,255,255,.6)", glass: "rgba(255,255,255,.5)", line: "rgba(255,255,255,.7)", r: 20, c: 14, gap: 10, title: [SERIF, 600, "-.02em"] },
  { id: "porcelain", skin: "modern", group: "light", name: "Фарфор", note: "Белые панели и кобальтовый синий", bg: "#eaeef6", surface: "#ffffff", accent: "#1746d1", text: "#0e1526", sub: "#535d77",
    bar: "dock", line: "rgba(23,70,209,.09)", panel: "#ffffff", page: "#ffffff", r: 16, c: 10, gap: 10, title: [SANS, 700, "-.04em"] },
  { id: "gallery", skin: "modern", group: "light", name: "Галерея", note: "Спокойные светлые стены, тонкие заголовки, всё внимание обложкам", bg: "#e6e7e9", surface: "#f6f6f7", accent: "#111214", text: "#111214", sub: "#565a60",
    bar: "pill", barBg: "#fbfbfc", line: "rgba(17,18,20,.06)", panel: "#e6e7e9", r: 6, c: 2, gap: 8, title: [SANS, 300, "-.045em"] },

  { id: "vinyl", skin: "vinyl", group: "odd", name: "Винил", note: "Деревянная дека, обложка крутится как пластинка", bg: "#1c1410", surface: "#2b1f17", accent: "#e8873a", text: "#f7ead8", sub: "#bfa78c" },
  { id: "riso", skin: "riso", group: "odd", name: "Ризограф", note: "Светлая печать в две краски, обложки проявляются под мышью", bg: "#f3f4f6", surface: "#ffffff", accent: "#ff3f86", text: "#14256e", sub: "#43529a" },
  { id: "win98", skin: "win98", group: "odd", name: "98", note: "Окна, кнопки и панель задач из девяностых", bg: "#ffffff", surface: "#c0c0c0", accent: "#000080", text: "#000000", sub: "#3c3c3c" },
  { id: "commander", skin: "commander", group: "odd", name: "Командир", note: "Синие панели, рамки и моноширинный текст", bg: "#0000a8", surface: "#000080", accent: "#fcfc54", text: "#54fcfc", sub: "#a8d8e8" },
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
${t.page ? `.encore-dark-theme #main-view,.encore-dark-theme #main-view .encore-base-set{--background-base:${t.page} !important;}` : ""}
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

// Темы с полем art показывают за страницей картинку, а Spotify кладёт под содержимое сплошную подложку (на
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
let artGlass = "rgba(255,255,255,.07)", artSize = null, artBox = null;
const ART_BARS = ['#main-view [data-testid="topbar"] > div:first-child', "#Desktop_PanelContainer_Id [data-npv-root] > div:first-child"];
const seatArt = () => {
  const on = artSize && "rafArt" in document.documentElement.dataset && !document.documentElement.hasAttribute("data-raf-wall");
  if (!on) { for (const s of ART_BARS) { const el = document.querySelector(s); if (el) el.style.removeProperty("background-image"); } return; }
  const k = Math.max(innerWidth / artSize[0], innerHeight / artSize[1]), w = artSize[0] * k, hh = artSize[1] * k;
  const bars = ART_BARS.map((s) => document.querySelector(s)).filter(Boolean), at = bars.map((el) => el.getBoundingClientRect());
  bars.forEach((el, i) => {
    // У панели поверх картинки то же стекло, что у неё самой
    el.style.setProperty("background-image", (el.closest("#Desktop_PanelContainer_Id") ? `linear-gradient(${artGlass},${artGlass}),` : "") + `url("${artBlob}")`, "important");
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
  if (!("rafArt" in document.documentElement.dataset)) { plates[sel] = null; return; }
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

// Фон тем с полем art рисуем один раз в маленьком canvas: для обложки — на песню, для своих пятен света —
// на тему. Живой CSS-фильтр на весь экран пересчитывался бы видеокартой в каждом кадре прокрутки.
// Картинку раскодирует и сжимает браузер в фоне, а ставим её прямо на элементы: новая таблица стилей
// на каждую песню заставляла бы пересчитывать страницу.
let artKey = null, artEl = null, artBlob = "", artRun = 0;
const blob = (g, w, hh, [x, y, r, hex, a]) => {
  const R = r * w, c = g.createRadialGradient(x * w, y * hh, 0, x * w, y * hh, R), rgb = color.hexToRgb(hex).join(",");
  // Плавное затухание: у обычного градиента виден край пятна
  for (const [s, k] of [[0, 1], [0.2, 0.86], [0.4, 0.58], [0.6, 0.29], [0.8, 0.08], [1, 0]]) c.addColorStop(s, `rgba(${rgb},${(a * k).toFixed(3)})`);
  g.fillStyle = c; g.fillRect(0, 0, w, hh);
};
// Мелкое зерно: без него большие тёмные переходы ложатся ступеньками. Одна плитка на все темы
let grainUrl = "";
const grain = async () => {
  if (grainUrl) return grainUrl;
  const n = new OffscreenCanvas(128, 128), m = n.getContext("2d", { willReadFrequently: true }), d = m.createImageData(128, 128);
  for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() < 0.5 ? 0 : 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = Math.random() * 7; }
  m.putImageData(d, 0, 0);
  return (grainUrl = URL.createObjectURL(await n.convertToBlob({ type: "image/png" })));
};
// Два заметных и непохожих цвета обложки
const coverLights = (g) => {
  const d = g.getImageData(0, 0, 12, 12).data, px = [];
  for (let i = 0; i < d.length; i += 4) { const r = d[i], y = d[i + 1], b = d[i + 2], hi = Math.max(r, y, b), lo = Math.min(r, y, b); px.push({ c: [r, y, b], s: (hi ? (hi - lo) / hi : 0) * 0.75 + hi / 255 * 0.35 }); }
  px.sort((a, b) => b.s - a.s);
  const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), one = px[0].c, two = (px.find((p) => far(p.c, one) > 110) || px[px.length >> 1]).c;
  return [one, two].map((c) => { const k = 205 / Math.max(60, ...c); return "#" + c.map((v) => Math.min(255, Math.round(v * k)).toString(16).padStart(2, "0")).join(""); });
};
themes.paintArt = async () => {
  const t = themes.resolve(themes.currentId()), url = t.art === "mesh" ? "" : wallCover, my = ++artRun, key = t.id + " " + url;
  if (!t.art || (t.art !== "mesh" && !url) || key === artKey || themes.look().bgMode !== "theme") return;
  try {
    let c, g;
    if (t.art === "cover") {
      const pic = await createImageBitmap(await (await fetch(url)).blob(), { resizeWidth: 110, resizeHeight: 110, resizeQuality: "medium" });
      if (my !== artRun) return pic.close();
      c = new OffscreenCanvas(192, 120); g = c.getContext("2d", { willReadFrequently: true });
      // «Стекло» светлее «Острова», но белая обложка не должна съесть белый текст
      let light = 0.5;
      if (t.tone === "clear") { g.drawImage(pic, 0, 0, 8, 8); const d = g.getImageData(0, 0, 8, 8).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; light = clamp(78 / (s / 64 + 1), 0.36, 0.85); }
      g.filter = `blur(6.5px) saturate(${t.tone === "clear" ? 1.35 : 1.6}) brightness(${light.toFixed(2)})`;
      g.drawImage(pic, -14, -50, 220, 220); pic.close();
    } else {
      c = new OffscreenCanvas(240, 150); g = c.getContext("2d", { willReadFrequently: true });
      let mesh = t.mesh || [];
      g.fillStyle = t.bg; g.fillRect(0, 0, 240, 150);
      if (t.art === "aura") {
        const pic = await createImageBitmap(await (await fetch(url)).blob(), { resizeWidth: 12, resizeHeight: 12, resizeQuality: "medium" });
        if (my !== artRun) return pic.close();
        g.drawImage(pic, 0, 0); pic.close();
        const [a, b] = coverLights(g);
        g.fillStyle = t.bg; g.fillRect(0, 0, 240, 150);
        mesh = [[0.12, -0.05, 0.62, a, 0.5], [0.95, 0.95, 0.6, b, 0.42], [0.6, -0.3, 0.45, b, 0.28]];
      }
      if (t.art === "cinema") {
        const pic = await createImageBitmap(await (await fetch(url)).blob(), { resizeWidth: 120, resizeHeight: 120, resizeQuality: "medium" });
        if (my !== artRun) return pic.close();
        g.filter = "blur(11.5px) saturate(1.5) brightness(0.62)"; g.drawImage(pic, -30, -105, 300, 300); g.filter = "none"; pic.close();
        const f = g.createLinearGradient(0, 0, 0, 150), rgb = color.hexToRgb(t.bg).join(",");
        for (const [s, a] of [[0, 0], [0.18, 0.12], [0.36, 0.45], [0.54, 0.8], [0.72, 0.96], [0.85, 1]]) f.addColorStop(s, `rgba(${rgb},${a})`);
        g.fillStyle = f; g.fillRect(0, 0, 240, 150);
      }
      for (const m of mesh) blob(g, 240, 150, m);
    }
    const size = [c.width, c.height], next = URL.createObjectURL(await c.convertToBlob({ type: "image/webp", quality: t.art === "cover" ? 0.92 : 1 })), ready = new Image();
    ready.src = next; await ready.decode();   // меняем, когда картинка готова: без чёрного кадра между песнями
    const dust = t.art === "cover" ? "" : await grain();
    if (my !== artRun) return URL.revokeObjectURL(next);
    const old = artBlob;
    artKey = key; artBlob = next; artSize = size; artGlass = t.glass || "rgba(255,255,255,.07)";
    if (!artEl) artEl = h("div", { id: "raf-art", "aria-hidden": "true" });
    if (!artEl.isConnected) document.body.prepend(artEl);
    artEl.style.background = `${dust ? `url("${dust}") 0 0 / 128px 128px repeat,` : ""}url("${next}") center / cover no-repeat`;
    seatArt();
    if (old) setTimeout(() => URL.revokeObjectURL(old), 3000);
  } catch (e) { warn("фон темы", e); }
};

// Метки для тем: по ним стили находят панель плеера и правую панель без дорогих :has()
const mark = (el, name) => { if (el && el.dataset.rafEl !== name) el.dataset.rafEl = name; };
watch('[data-testid="now-playing-bar"]', (el) => mark(el.parentElement, "bar"));
watch("#Desktop_PanelContainer_Id", (el) => {
  const root = el.closest('[data-testid="root"]');
  let col = el;
  while (root && col && col.parentElement && col.parentElement.parentElement !== root) col = col.parentElement;
  if (root && col) { mark(col.firstElementChild, "side"); mark(col, "sidebox"); }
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

// Значения темы для skin-modern.css
const modernCss = (t, light) => {
  const card = light ? (t.art ? "rgba(255,255,255,.5)" : color.mix(t.panel, t.text, 0.045)) : t.art ? "rgba(255,255,255,.07)" : t.surface, [font, weight, space] = t.title;
  const v = { r: t.r + "px", c: t.c + "px", cs: Math.min(t.c, 10) + "px", gap: t.gap + "px", line: t.line, panel: t.art ? t.glass : t.panel, page: t.page || t.bg, card, bar: t.barBg || t.panel, shade: light ? "rgba(20,26,45,.2)" : "rgba(0,0,0,.45)", title: font, "title-w": weight, "title-s": space };
  return `html{${Object.entries(v).map(([k, x]) => `--rf-${k}:${x};`).join("")}}`;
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
  for (const [k, v] of [["rafArt", base.art], ["rafBar", base.bar], ["rafTheme", skin === "modern" ? base.id : ""]]) v ? (root.dataset[k] = v) : delete root.dataset[k];
  L.bgMode !== "theme" ? (root.dataset.rafWall = "") : delete root.dataset.rafWall;
  const light = !!base.bg && color.lum(base.bg) > 0.4;
  root.toggleAttribute("data-raf-light", light);
  addStyle("skin", (light ? STYLES.light : "") + (base.art ? STYLES["skin-art"] : "") + (skin ? STYLES["skin-" + skin] || "" : "") + (skin === "modern" ? modernCss(base, light) : ""));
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
