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
const settings = (R.settings = {
  get(k, d) {
    try {
      const v = localStorage.getItem("rafferty:" + k);
      return v === null ? d : JSON.parse(v);
    } catch { return d; }
  },
  set(k, v) {
    try { localStorage.setItem("rafferty:" + k, JSON.stringify(v)); } catch {}
    bus.emit("setting:" + k, v);
  },
  remove(k) {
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
    for (const k of Object.keys(obj)) if (k.startsWith("rafferty:")) localStorage.setItem(k, obj[k]);
  },
  reset() {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith("rafferty:")) keys.push(k);
    }
    keys.forEach((k) => localStorage.removeItem(k));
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

// Картинка Spotify: spotify:image:ID -> https://i.scdn.co/image/ID
R.imageUrl = (item, prefer = "xlarge") => {
  const imgs = (item && (item.images || (item.album && item.album.images))) || [];
  if (!imgs.length) return null;
  const order = [prefer, "large", "xlarge", "standard", "small"];
  let pick = null;
  for (const l of order) { pick = imgs.find((i) => i.label === l); if (pick) break; }
  pick = pick || imgs[imgs.length - 1];
  const u = pick.url || "";
  return u.startsWith("spotify:image:") ? "https://i.scdn.co/image/" + u.slice(14) : u;
};
