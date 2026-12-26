// Система плагинов.
//
// Rafferty.plugins.define({
//   id: "my-plugin", name: "Название", description: "…", icon: "puzzle",
//   enabledByDefault: true,
//   settings: [{ key: "level", type: "slider", label: "…", min: 0, max: 10, step: 1, default: 5 }],
//   early(ctx) { /* до загрузки Platform: только CSS */ },
//   start(ctx) { /* после загрузки Platform и плеера */ },
//   stop(ctx)  { /* необязательно: ctx.onStop() уже всё уберёт */ },
//   panel(ctx) { /* необязательно: свой блок в карточке магазина, вернуть элемент */ },
// });
//
// core: true — часть Rafferty: работает всегда, в списке плагинов её нет.
//
// Каждый плагин изолирован: ошибка выключает только его, а в «Состоянии» видно, что случилось.

const plugins = (R.plugins = new Emitter());
const registry = new Map();
let platformReady = false;

function makeCtx(p) {
  const id = p.def.id;
  const defaults = {};
  for (const s of p.def.settings || []) if ("default" in s) defaults[s.key] = s.default;
  let styleN = 0;
  const ctx = {
    id,
    R,
    get: (k, d) => settings.get(`p:${id}:${k}`, k in defaults ? defaults[k] : d),
    set: (k, v) => settings.set(`p:${id}:${k}`, v),
    onSetting: (k, fn) => ctx.onStop(settings.on(`p:${id}:${k}`, fn)),
    onStop: (fn) => { if (typeof fn === "function") p.cleanups.push(fn); return fn; },
    css: (text) => ctx.onStop(addStyle(`p-${id}-${styleN++}`, text)),
    watch: (sel, cb, o) => ctx.onStop(watch(sel, cb, o)),
    on: (em, evt, fn) => ctx.onStop(em.on(evt, fn)),
    listen: (target, evt, fn, o) => { target.addEventListener(evt, fn, o); ctx.onStop(() => target.removeEventListener(evt, fn, o)); },
    hotkey: (combo, fn, label) => ctx.onStop(R.hotkey(combo, fn, label)),
    timeout: (fn, ms) => { const t = setTimeout(fn, ms); ctx.onStop(() => clearTimeout(t)); return t; },
    toast: (msg, o) => R.toast && R.toast(msg, o),
    log: (...a) => log(`[${id}]`, ...a),
  };
  return ctx;
}

const runCleanups = (p) => {
  const list = p.cleanups.splice(0).reverse();
  for (const fn of list) { try { fn(); } catch (e) { warn(`${p.def.id}: очистка`, e); } }
};

async function startPlugin(p, phase) {
  if (p.status === "error" || (p.starting && phase === "start")) return;
  const t = performance.now();
  const run = p.run || 0;   // выключили, пока запускался: результат запуска уже не нужен
  try {
    if (phase === "early") {
      if (p.def.early && !p.earlyDone) { p.def.early(p.ctx); p.earlyDone = true; }
    } else {
      if (p.status === "running") return;
      if (p.def.early && !p.earlyDone) { p.def.early(p.ctx); p.earlyDone = true; }
      p.starting = true;
      const r = p.def.start ? p.def.start(p.ctx) : null;
      // cpuMs — синхронная работа плагина; ожидание ответов Spotify сюда не входит
      p.cpuMs = +((p.cpuMs || 0) + performance.now() - t).toFixed(2);
      if (r && typeof r.then === "function") await r;
      if ((p.run || 0) !== run) { if (!p.starting) runCleanups(p); return; }
      p.starting = false;
      p.status = "running";
      p.startMs = +(performance.now() - t).toFixed(2);
      plugins.emit("change", p);
      return;
    }
    p.cpuMs = +((p.cpuMs || 0) + performance.now() - t).toFixed(2);
    p.startMs = +(p.startMs + performance.now() - t).toFixed(2);
  } catch (e) {
    if ((p.run || 0) !== run) return;
    p.starting = false;
    p.status = "error";
    p.error = String((e && e.message) || e);
    warn(`плагин ${p.def.id} упал при запуске:`, e);
    runCleanups(p);
    p.earlyDone = false;
  }
  plugins.emit("change", p);
}

function stopPlugin(p) {
  try { if (p.def.stop) p.def.stop(p.ctx); } catch (e) { warn(`${p.def.id}: stop`, e); }
  runCleanups(p);
  p.run = (p.run || 0) + 1;
  p.starting = false;
  p.earlyDone = false;
  p.status = "off";
  p.error = null;
  p.startMs = 0;
  p.cpuMs = 0;
  plugins.emit("change", p);
}

plugins.define = (def) => {
  if (!def || !def.id) throw new Error("у плагина нет id");
  const old = registry.get(def.id);
  if (old && (old.status === "running" || old.earlyDone)) stopPlugin(old);
  const p = { def, status: "off", error: null, startMs: 0, cleanups: [], earlyDone: false };
  p.ctx = makeCtx(p);
  registry.set(def.id, p);
  if (plugins.isEnabled(def.id)) {
    startPlugin(p, "early");
    if (platformReady) startPlugin(p, "start");
  }
  plugins.emit("change", p);
  return p;
};

plugins.get = (id) => registry.get(id);
plugins.list = () => [...registry.values()];
plugins.isEnabled = (id) => {
  const p = registry.get(id);
  if (p && p.def.core && !p.user) return true;
  return settings.get(`plugin:${id}:enabled`, p ? p.def.enabledByDefault !== false : true);
};
plugins.setEnabled = async (id, on) => {
  const p = registry.get(id);
  if (p && p.def.core && !p.user) { if (p.status === "running") return; on = true; }
  else settings.set(`plugin:${id}:enabled`, !!on);
  if (!p) return;
  if (on) {
    p.status = p.status === "error" ? "off" : p.status;
    await startPlugin(p, platformReady ? "start" : "early");
  } else stopPlugin(p);
};
// Окно поверх экрана (текст, плашка) у встроенного плагина показывают и прячут его кнопкой.
// Раньше его выключали целиком: переносим тот выбор, чтобы после обновления ничего не выскочило само
plugins.coreShown = (ctx) => {
  const key = `plugin:${ctx.id}:enabled`, was = settings.get(key, null);
  if (was !== null) { if (!was) ctx.set("shown", false); else if (ctx.get("shown") === undefined) ctx.set("shown", true); settings.remove(key); }
  return ctx.get("shown") === true;
};
plugins.restart = async (id) => {
  const p = registry.get(id);
  if (!p) return;
  stopPlugin(p);
  if (plugins.isEnabled(id)) await startPlugin(p, platformReady ? "start" : "early");
};
plugins.startAll = async () => {
  platformReady = true;
  // Параллельно: если один плагин ждёт ответа Spotify, остальные не стоят в очереди
  await Promise.all([...registry.values()].filter((p) => plugins.isEnabled(p.def.id)).map((p) => startPlugin(p, "start")));
};

// ---------- Пользовательские плагины (магазин: «установить по ссылке / из файла») ----------
const USER_KEY = "user-plugins";
plugins.userList = () => settings.get(USER_KEY, []);
plugins.installUser = (entry) => {
  // entry: { id, name, source: url|"file", code }
  const same = registry.get(entry.id);
  if (same && !same.user) throw new Error(`плагин «${entry.id}» уже есть в Rafferty`);
  plugins.removeUser(entry.id);
  const list = plugins.userList();
  list.push(entry);
  settings.set(USER_KEY, list);
  runUserPlugin(entry);
};
plugins.removeUser = (entryId) => {
  for (const [pid, p] of [...registry.entries()]) {
    if (p.user !== entryId) continue;
    stopPlugin(p);
    registry.delete(pid);
    settings.remove(`plugin:${pid}:enabled`);
  }
  settings.set(USER_KEY, plugins.userList().filter((x) => x.id !== entryId));
  plugins.emit("change");
};
function runUserPlugin(entry) {
  try {
    const fn = new Function("Rafferty", `"use strict";\n${entry.code}\n//# sourceURL=rafferty-user/${entry.id}.js`);
    const before = new Set(registry.keys());
    fn(R);
    for (const id of registry.keys()) {
      if (!before.has(id)) registry.get(id).user = entry.id;
    }
  } catch (e) {
    warn(`пользовательский плагин ${entry.id} упал:`, e);
    const p = { def: { id: entry.id, name: entry.name || entry.id, description: "Не удалось загрузить" }, status: "error", error: String(e && e.message || e), startMs: 0, cleanups: [], user: entry.id };
    p.ctx = makeCtx(p);
    registry.set(entry.id, p);
  }
}
plugins.loadUserPlugins = () => { for (const e of plugins.userList()) runUserPlugin(e); };
