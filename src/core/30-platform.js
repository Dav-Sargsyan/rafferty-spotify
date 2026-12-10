// Platform Spotify: ищем в дереве React (проп "platform"), сервисы берём из реестра.

const looksLikePlatform = (v) =>
  v && typeof v === "object" && typeof v.getRegistry === "function" && typeof v.getHistory === "function";

function findPlatform() {
  const roots = [document.getElementById("main"), document.body && document.body.firstElementChild, ...document.querySelectorAll("body > div")];
  let fiber = null;
  for (const el of roots) {
    if (!el) continue;
    const key = Object.keys(el).find((k) => k.startsWith("__reactContainer$") || k.startsWith("__reactFiber$"));
    if (key) { fiber = el[key]; break; }
  }
  if (!fiber) return null;
  const stack = [fiber];
  let visited = 0;
  while (stack.length && visited < 20000) {
    const f = stack.pop();
    visited++;
    const p = f.memoizedProps;
    if (p && typeof p === "object") {
      if (looksLikePlatform(p.platform)) return p.platform;
      if (looksLikePlatform(p.value)) return p.value;
    }
    if (f.sibling) stack.push(f.sibling);
    if (f.child) stack.push(f.child);
  }
  return null;
}

let registrySymbols = null, registrySize = 0;
const services = new Map();

R.svc = (name) => {
  if (services.get(name)) return services.get(name);
  const p = R.platform;
  if (!p) return null;
  const reg = p.getRegistry();
  if (!registrySymbols || (!registrySymbols.has(name) && reg._map.size !== registrySize)) {
    registrySymbols = new Map();
    registrySize = reg._map.size;
    for (const [k] of reg._map.entries()) if (typeof k === "symbol" && k.description) registrySymbols.set(k.description, k);
  }
  const sym = registrySymbols.get(name);
  let inst = null;
  if (sym) { try { inst = reg.resolve(sym); } catch (e) { warn(`сервис ${name}:`, e); } }
  // Неудачу не запоминаем: сервис мог просто ещё не появиться
  if (inst) services.set(name, inst);
  return inst;
};
R.serviceNames = () => (registrySymbols ? [...registrySymbols.keys()].sort() : []);

R.waitForPlatform = async () => {
  for (let i = 0; i < 400; i++) {
    const p = findPlatform();
    if (p) {
      R.platform = p;
      R.timings.platformMs = Math.round(performance.now() - T0);
      return p;
    }
    await sleep(i < 40 ? 50 : 250);
  }
  throw new Error("Platform Spotify не найден");
};

// Запросы к API Spotify от имени пользователя (токен клиента)
R.spotifyFetch = async (url, opts = {}) => {
  // Токен входа уходит только на серверы Spotify и только по https
  const u = new URL(url);
  if (u.protocol !== "https:" || !/(^|\.)spotify\.com$/.test(u.hostname)) throw new Error("адрес не Spotify: " + u.hostname);
  const auth = R.svc("AuthorizationAPI");
  const token = auth && auth.getState().token && auth.getState().token.accessToken;
  const headers = Object.assign(
    { Authorization: `Bearer ${token}`, "App-Platform": "Win32_x86_64", "Spotify-App-Version": (R.platform && R.platform.version) || "" },
    opts.headers || {},
  );
  return fetch(url, Object.assign({}, opts, { headers }));
};

// Переход внутри Spotify: spotify:playlist:ID → /playlist/ID
R.navigate = (uri) => {
  try {
    const parts = String(uri).split(":");
    const path = uri.startsWith("/") ? uri : "/" + parts.slice(1).join("/");
    R.platform.getHistory().push(path);
  } catch (e) { warn("navigate:", e); }
};
