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
