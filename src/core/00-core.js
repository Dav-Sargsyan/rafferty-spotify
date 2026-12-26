// Глобальный объект и общие утилиты.
// Весь проект собирается в одну функцию (build.mjs), поэтому файлы делят область видимости.

const T0 = performance.now();
const R = (window.Rafferty = window.Rafferty || {});
R.version = VERSION;
R.dev = DEV;
R.timings = { scriptStart: Math.round(T0) };

const log = (...a) => console.log("%c[rafferty]", "color:#a78bfa;font-weight:bold", ...a);
const warn = (...a) => console.warn("[rafferty]", ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

class Emitter {
  constructor() { this._m = new Map(); }
  on(e, f) {
    let s = this._m.get(e);
    if (!s) this._m.set(e, (s = new Set()));
    s.add(f);
    return () => s.delete(f);
  }
  off(e, f) { const s = this._m.get(e); if (s) s.delete(f); }
  emit(e, ...a) {
    const s = this._m.get(e);
    if (!s) return;
    for (const f of [...s]) {
      try { f(...a); } catch (x) { warn(`обработчик "${e}" упал:`, x); }
    }
  }
}

const bus = (R.bus = new Emitter());

// ---------- Настройки (localStorage, ключи rafferty:*) ----------
// Разобранные значения держим в памяти: настройки читаются очень часто (в том числе на каждое
// изменение страницы), а среди них есть большие: статистика, картинка фона.
// Прочитанный объект общий: изменили его — сохраните через set.
const settingsCache = new Map();
let storageWarned = false;
const settings = (R.settings = {
  get(k, d) {
    if (settingsCache.has(k)) return settingsCache.get(k);
    try {
      const raw = localStorage.getItem("rafferty:" + k);
      if (raw === null) return d;
      const v = JSON.parse(raw);
      settingsCache.set(k, v);
      return v;
    } catch { return d; }
  },
  set(k, v) {
    if (v === undefined) { settings.remove(k); bus.emit("setting:" + k, v); return; }
    settingsCache.set(k, v);
    try { localStorage.setItem("rafferty:" + k, JSON.stringify(v)); }
    catch (e) {
      // Место в хранилище Spotify кончилось: настройка доживёт только до перезапуска
      warn("не сохранилось:", k, e);
      if (!storageWarned && R.toast) { storageWarned = true; R.toast("Не хватает места для настроек. Уменьшите картинку фона или очистите статистику", { kind: "err", ms: 8000 }); }
    }
    bus.emit("setting:" + k, v);
  },
  remove(k) {
    settingsCache.delete(k);
    try { localStorage.removeItem("rafferty:" + k); } catch {}
  },
  on(k, f) { return bus.on("setting:" + k, f); },
  exportAll() {
    const out = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith("rafferty:") && !k.startsWith("rafferty:cache:")) out[k] = localStorage.getItem(k);
    }
    return out;
  },
  importAll(obj) {
    if (!obj || typeof obj !== "object") throw new Error("не резервная копия");
    const keys = Object.keys(obj).filter((k) => k.startsWith("rafferty:") && typeof obj[k] === "string");
    if (!keys.length) throw new Error("не резервная копия");
    for (const k of keys) JSON.parse(obj[k]);   // испорченную копию не применяем даже частично
    for (const k of keys) localStorage.setItem(k, obj[k]);
    settingsCache.clear();
  },
  reset() {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith("rafferty:")) keys.push(k);
    }
    keys.forEach((k) => localStorage.removeItem(k));
    settingsCache.clear();
  },
});

// ---------- Цвета ----------
const color = (R.color = {
  hexToRgb(hex) {
    let h = hex.replace("#", "");
    if (h.length === 3) h = h.split("").map((c) => c + c).join("");
    const n = parseInt(h.slice(0, 6), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  },
  rgbToHex([r, g, b]) {
    return "#" + [r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0")).join("");
  },
  mix(a, b, t) {
    const x = color.hexToRgb(a), y = color.hexToRgb(b);
    return color.rgbToHex(x.map((v, i) => v + (y[i] - v) * t));
  },
  lum(hex) {
    const c = color.hexToRgb(hex).map((v) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  },
  rgba(hex, a) {
    const [r, g, b] = color.hexToRgb(hex);
    return `rgba(${r},${g},${b},${a})`;
  },
  onColor(hex) { return color.lum(hex) > 0.45 ? "#000000" : "#ffffff"; },
  // Насыщенный цвет из картинки (для акцента по обложке и фона текстов)
  async fromImage(url) {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.src = url;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = c.height = 24;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(img, 0, 0, 24, 24);
    const d = g.getImageData(0, 0, 24, 24).data;
    let best = null, bestScore = -1, avg = [0, 0, 0];
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], gg = d[i + 1], b = d[i + 2];
      avg[0] += r; avg[1] += gg; avg[2] += b;
      const max = Math.max(r, gg, b), min = Math.min(r, gg, b);
      const sat = max === 0 ? 0 : (max - min) / max;
      const val = max / 255;
      const score = sat * 0.7 + val * 0.3 - (val < 0.25 ? 1 : 0);
      if (score > bestScore) { bestScore = score; best = [r, gg, b]; }
    }
    const n = d.length / 4;
    return { vibrant: color.rgbToHex(best || [167, 139, 250]), average: color.rgbToHex(avg.map((v) => v / n)) };
  },
});

// Размытая обложка одним готовым рисунком. CSS-фильтр blur на весь экран видеокарта
// пересчитывает в каждом кадре, а здесь размытие делается один раз на песню.
// size — сторона картинки на экране, blur — размытие в пикселях экрана.
R.softCover = async (url, cv, { blur = 90, saturate = 1.7, brightness = 0.62, size = 2400 } = {}) => {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.decoding = "async";
  img.src = url;
  await img.decode();
  const n = blur ? Math.round(clamp((6 * size) / blur, 64, 640)) : 640;
  const b = (blur * n) / size, pad = b * 2;
  cv.width = cv.height = n;
  const g = cv.getContext("2d");
  g.filter = `blur(${b.toFixed(2)}px) saturate(${saturate}) brightness(${brightness})`;
  g.drawImage(img, -pad, -pad, n + pad * 2, n + pad * 2);
  return cv;
};

// Картинка Spotify: spotify:image:ID -> https://i.scdn.co/image/ID, у плейлиста из четырёх обложек — spotify:mosaic:ID:ID:ID:ID
R.imageUrl = (item, prefer = "xlarge") => {
  const imgs = (item && (item.images || (item.album && item.album.images))) || [];
  if (!imgs.length) return null;
  const order = [prefer, "large", "xlarge", "standard", "small"];
  let pick = null;
  for (const l of order) { pick = imgs.find((i) => i.label === l); if (pick) break; }
  pick = pick || imgs[imgs.length - 1];
  const u = pick.url || "";
  if (u.startsWith("spotify:mosaic:")) return "https://mosaic.scdn.co/300/" + u.slice(15).split(":").join("");
  return u.startsWith("spotify:image:") ? "https://i.scdn.co/image/" + u.slice(14) : u;
};
