// Связь с аудиомодулем, точные таймеры и большое хранилище.

// ---------- Аудиомодуль ----------
// link.call("/eq?…") — запрос; link.listen(fn) — события модуля: "key:next", "device".
// Событий ждём одним висящим запросом: модуль отвечает, когда что-то случилось.
const link = (R.link = new Emitter());
link.url = "http://127.0.0.1:47801";
link.call = async (path, body) => {
  const r = await fetch(link.url + path, body === undefined ? { cache: "no-store" } : { method: "POST", cache: "no-store", headers: { "Content-Type": "text/plain" }, body });
  if (!r.ok) throw new Error("модуль: " + r.status);
  return r.json();
};
link.quiet = (path, body) => link.call(path, body).catch(() => null);
link.query = (o) => Object.entries(o).map(([k, v]) => `${k}=${encodeURIComponent(v === true ? 1 : v === false ? 0 : v)}`).join("&");
const linkEars = new Set();
let linkLoop = false, linkUp = false;
link.listen = (fn) => {
  linkEars.add(fn);
  if (!linkLoop) { linkLoop = true; linkWait(); }
  // Плагин включили на ходу, связь уже есть: «online» для него больше не придёт, сообщаем сами
  else if (linkUp) setTimeout(() => { if (linkUp && linkEars.has(fn)) { try { const r = fn("online"); if (r && r.catch) r.catch((e) => warn("событие модуля", e)); } catch (e) { warn("событие модуля", e); } } });
  return () => linkEars.delete(fn);
};
async function linkWait() {
  let seq = -1, wait = 2000, was = false;
  while (linkEars.size) {
    let j = null;
    try { j = await link.call("/events?after=" + seq); } catch {}
    if (!j || typeof j.seq !== "number") { was = linkUp = false; await sleep(wait); wait = Math.min(30000, wait * 1.6); seq = -1; continue; }   // модуль старый или закрыт
    wait = 2000; seq = j.seq;
    const items = j.items || [];
    if (!was) { was = linkUp = true; items.unshift("online"); }   // модуль появился: плагины присылают ему свои настройки заново
    for (const what of items) for (const f of [...linkEars]) { try { f(what); } catch (e) { warn("событие модуля", e); } }
  }
  linkLoop = linkUp = false;
}

// ---------- Точный таймер ----------
// Свёрнутое окно Chromium срабатывает раз в секунду, а потом и раз в минуту. В отдельном
// потоке таймеры не замедляются. Возвращает функцию отмены.
let clockWorker, clockN = 0;
const clockJobs = new Map();
R.after = (ms, fn) => {
  if (clockWorker === undefined) {
    try {
      const url = URL.createObjectURL(new Blob(["const t={};onmessage=e=>{const[i,m]=e.data;if(m<0){clearTimeout(t[i]);delete t[i]}else t[i]=setTimeout(()=>{delete t[i];postMessage(i)},m)}"], { type: "text/javascript" }));
      clockWorker = new Worker(url);
      clockWorker.onmessage = (e) => { const f = clockJobs.get(e.data); clockJobs.delete(e.data); if (f) f(); };
      clockWorker.onerror = () => { clockWorker = null; const jobs = [...clockJobs.values()]; clockJobs.clear(); jobs.forEach((f) => f()); };
    } catch { clockWorker = null; }
  }
  if (!clockWorker) { const t = setTimeout(fn, ms); return () => clearTimeout(t); }
  const id = ++clockN;
  clockJobs.set(id, fn);
  clockWorker.postMessage([id, Math.max(0, ms)]);
  return () => { if (clockJobs.delete(id)) clockWorker && clockWorker.postMessage([id, -1]); };
};
R.exactTimers = () => !!clockWorker;

// ---------- Большое хранилище (IndexedDB) ----------
// Для того, что не влезает в настройки: копии плейлистов, история за годы, звучание песен.
const store = (R.store = {
  _db: null,
  open() {
    return (store._db ||= new Promise((ok, no) => {
      const q = indexedDB.open("rafferty", 1);
      q.onupgradeneeded = () => q.result.createObjectStore("kv");
      q.onsuccess = () => ok(q.result);
      q.onerror = () => { store._db = null; no(q.error); };
    }));
  },
  async _tx(mode, fn) {
    const db = await store.open();
    return new Promise((ok, no) => {
      const t = db.transaction("kv", mode), r = fn(t.objectStore("kv"));
      t.oncomplete = () => ok(r && r.result);
      t.onerror = t.onabort = () => no(t.error);
    });
  },
  async get(k, d) { try { const v = await store._tx("readonly", (s) => s.get(k)); return v === undefined ? d : v; } catch (e) { warn("хранилище", e); return d; } },
  set: (k, v) => store._tx("readwrite", (s) => (v === undefined ? s.delete(k) : s.put(v, k))),
});
