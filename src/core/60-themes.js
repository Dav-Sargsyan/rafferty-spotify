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
  { id: "custom", name: "Своя", note: "Свои цвета фона и акцента" },
];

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

const themes = (R.themes = new Emitter());
themes.list = THEMES;
themes.currentId = () => settings.get("theme", "midnight");
themes.custom = () => settings.get("theme:custom", { bg: "#0d0d12", accent: "#a78bfa" });

themes.resolve = (id) => {
  const t = THEMES.find((x) => x.id === id) || THEMES[1];
  if (t.id !== "custom") return t;
  const c = themes.custom();
  const text = color.lum(c.bg) > 0.4 ? "#0b0b0b" : "#f5f5f7";
  return {
    ...t,
    bg: c.bg,
    surface: color.mix(c.bg, text, 0.06),
    accent: c.accent,
    text,
    sub: color.mix(text, c.bg, 0.38),
  };
};

let coverAccent = null;
themes.setCoverAccent = (hex) => { coverAccent = hex; themes.apply(); };

themes.apply = (id = themes.currentId()) => {
  const base = themes.resolve(id);
  if (!base.bg) {
    // Оригинал Spotify, но переменные Rafferty для своего UI всё равно нужны
    const acc = coverAccent || "#1ed760";
    addStyle("theme", `:root{--raf-accent:${acc};--raf-accent-rgb:${color.hexToRgb(acc).join(",")};--raf-bg:#121212;--raf-surface:#1f1f1f;--raf-text:#ffffff;--raf-sub:#b3b3b3;--raf-on-accent:${color.onColor(acc)};}`);
  } else {
    const t = coverAccent ? { ...base, accent: coverAccent } : base;
    addStyle("theme", themeCss(t));
  }
  themes.emit("change", id);
};

themes.set = (id) => { settings.set("theme", id); themes.apply(id); };
themes.setCustom = (c) => { settings.set("theme:custom", c); if (themes.currentId() === "custom") themes.apply("custom"); };
settings.on("theme:pageColors", () => themes.apply());
themes.paletteOf = (id) => themes.resolve(id);
