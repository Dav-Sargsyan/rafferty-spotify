// Доступ к модулям Spotify (Rspack) без правки его файлов.
// Заранее кладём в очередь self.rspackChunk свой «чанк»: рантайм Spotify выполняет его
// при старте и передаёт нам require, до того как запустится первый модуль приложения.

const modules = (R.modules = { require: null, cache: new Map(), hooked: false });

(() => {
  const wrap = (id, f) => {
    if (typeof f !== "function" || f.__raf) return f;
    const w = function (m, e, r) {
      modules.cache.set(id, m);
      return f.call(this, m, e, r);
    };
    w.__raf = true;
    w.__orig = f;
    return w;
  };
  const onRuntime = (req) => {
    const t = performance.now();
    modules.require = req;
    const target = req.m;
    for (const id of Object.keys(target)) target[id] = wrap(id, target[id]);
    req.m = new Proxy(target, {
      set(o, k, v) { o[k] = wrap(k, v); return true; },
    });
    modules.hooked = true;
    R.timings.hookMs = +(performance.now() - t).toFixed(2);
  };
  try {
    const g = typeof self !== "undefined" ? self : globalThis;
    (g.rspackChunk ||= []).push([["rafferty"], {}, onRuntime]);
  } catch (e) {
    warn("не удалось подключиться к модулям:", e);
  }
})();

function* allExports() {
  for (const m of modules.cache.values()) {
    const e = m && m.exports;
    if (!e || (typeof e !== "object" && typeof e !== "function")) continue;
    yield e;
    if (typeof e === "object") {
      for (const k in e) {
        let v;
        try { v = e[k]; } catch { continue; }
        if (v && (typeof v === "object" || typeof v === "function")) yield v;
      }
    }
  }
}

// Найти экспорт, у которого есть все перечисленные свойства
modules.findByProps = (...props) => {
  for (const e of allExports()) {
    try { if (props.every((p) => p in e)) return e; } catch {}
  }
  return null;
};

// Найти экспорт по условию
modules.find = (pred) => {
  for (const e of allExports()) {
    try { if (pred(e)) return e; } catch {}
  }
  return null;
};

// Запросы GraphQL клиента Spotify (поиск и др.): определения берём из самого клиента,
// поэтому хеши запросов всегда совпадают с версией Spotify
const gqlDefs = new Map();
const gqlMissing = new Map();   // имя → когда искали: полный поиск дорогой, повторяем не чаще раза в 5 минут
R.gqlDef = (name) => {
  if (gqlDefs.get(name)) return gqlDefs.get(name);
  if (performance.now() - (gqlMissing.get(name) ?? -1e9) < 300000) return null;
  let def = modules.find((e) => e.name === name && typeof e.sha256Hash === "string" && e.operation === "query");
  if (!def) {
    // В исходнике клиента: new X("searchDesktop","query","<sha256>",null)
    const t = modules.require && modules.require.m;
    const re = new RegExp(`"${name}","(query|mutation)","([0-9a-f]{64})"`);
    for (const id of Object.keys(t || {})) {
      const m = re.exec(Function.prototype.toString.call(t[id].__orig || t[id]));
      if (m) { def = { name, operation: m[1], sha256Hash: m[2], value: null }; break; }
    }
  }
  if (def) gqlDefs.set(name, def);
  return def;
};
// Если модуль с запросом ещё не загружен (страница поиска не открывалась) — читаем исходник
// его чанка напрямую: файлы клиента лежат на том же адресе, что и страница
R.gqlDefAsync = async (name) => {
  let def = R.gqlDef(name);
  if (def) return def;
  if (performance.now() - (gqlMissing.get(name) ?? -1e9) < 300000) return null;
  const files = [...new Set(["xpui-routes-search.js", "xpui-routes-artist.js", "xpui-routes-album.js", "dwp-whats-new-feed.js", ...performance.getEntriesByType("resource").map((e) => e.name).filter((n) => /\/[\w-]+\.js$/.test(n) && n.startsWith(location.origin)).map((n) => n.split("/").pop())])];
  const re = new RegExp(`"${name}","(query|mutation)","([0-9a-f]{64})"`);
  for (const f of files) {
    try {
      const src = await (await fetch("/" + f)).text();
      const m = re.exec(src);
      if (m) { def = { name, operation: m[1], sha256Hash: m[2], value: null }; gqlDefs.set(name, def); return def; }
    } catch {}
  }
  gqlMissing.set(name, performance.now());
  return null;
};
R.gql = async (name, vars) => {
  const def = await R.gqlDefAsync(name);
  if (!def) throw new Error("нет запроса " + name);
  const load = R.svc("GraphQLLoader");
  const res = await load(def, vars);
  if (res && res.errors && res.errors.length && !res.data) throw new Error(res.errors[0].message);
  return res;
};

// Найти id модуля по строкам в его исходнике
modules.findIdByCode = (...needles) => {
  const t = modules.require && modules.require.m;
  if (!t) return null;
  for (const id of Object.keys(t)) {
    const f = t[id];
    const src = Function.prototype.toString.call(f.__orig || f);
    if (needles.every((n) => src.includes(n))) return id;
  }
  return null;
};
