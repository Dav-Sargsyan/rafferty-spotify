// Плеер: состояние и события по подписке (PlayerAPI.getEvents "update"), без опроса.
//   R.player.on("update" | "songchange" | "playpause", fn)
//   R.player.position()  — текущая позиция в мс, считается по timestamp

const player = (R.player = new Emitter());
player.state = null;
player.api = null;

const isAd = (s) => {
  const it = s && s.item;
  if (!it) return false;
  return (
    it.type === "ad" ||
    (typeof it.uri === "string" && it.uri.startsWith("spotify:ad:")) ||
    (it.metadata && (it.metadata.is_advertisement === "true" || it.metadata.is_advertisement === true))
  );
};
player.isAd = isAd;

player.init = async () => {
  const api = (player.api = R.svc("PlayerAPI"));
  if (!api) throw new Error("PlayerAPI не найден");

  const apply = (s) => {
    if (!s) return;
    const prev = player.state;
    player.state = s;
    player.emit("update", s, prev);
    const uri = s.item && s.item.uri, pUri = prev && prev.item && prev.item.uri;
    if (uri !== pUri) player.emit("songchange", s, prev);
    if (!prev || prev.isPaused !== s.isPaused) player.emit("playpause", s, prev);
  };

  // Включили другой альбом или плейлист — наших песен в очереди быть не должно.
  // Смотрим на контекст, а не на песню: песня альбома могла быть и в волне.
  player.on("update", (s) => {
    const c = ctxOf(s);
    if (own.ctx && c && c !== own.ctx && !player.switching && Date.now() > own.retryAt) player.releaseQueue();
  });
  apply(await api.getState());
  const ev = api.getEvents();
  ev.addListener("update", (e) => {
    const s = e && e.data && "item" in e.data ? e.data : null;
    if (s) apply(s);
    else api.getState().then(apply, () => {});
  });
};

// Очередь, которую поставил сам Rafferty (волна, честное перемешивание). Spotify играет
// очередь раньше альбома или плейлиста, поэтому, когда включают что-то другое, наши песни
// из неё убираем — иначе после первой песни альбома заиграло бы чужое.
// Spotify меняет очередь только по её текущей версии и молча отклоняет запрос, если очередь
// в этот момент обновилась (а при смене альбома так и есть). Поэтому каждое изменение
// проверяем и повторяем, а список своих песен помним, пока не убедимся, что их там нет.
const own = (() => { const o = settings.get("player:own"); return { ctx: (o && o.ctx) || null, uris: new Set((o && o.uris) || []), run: 0, owner: (o && o.owner) || null, dropping: false, retryAt: 0 }; })();
const saveOwn = () => settings.set("player:own", own.ctx ? { ctx: own.ctx, owner: own.owner, uris: [...own.uris].slice(-800) } : undefined);
const ctxOf = (s = player.state) => (s && s.context && s.context.uri) || null;
const queueNow = async () => { const q = (await player.api.getQueue()) || {}; return { current: q.current || null, queued: (q.queued || []).filter((x) => x && x.uri) }; };
const until = async (f, ms) => { for (const end = Date.now() + ms; ;) { if (await f()) return true; if (Date.now() > end) return false; await sleep(100); } };

player.switching = false;   // плагин сам переключает трек — это не «включили другое»
player.ownCtx = () => own.ctx;
player.ownsQueue = (owner) => !!own.ctx && own.owner === owner;
player.playsOwn = () => !!own.ctx && ctxOf() === own.ctx;   // играет наша подборка (или то, что в неё добавили вручную)
player.queueNow = () => queueNow();

// Убрать песни из очереди и убедиться, что их там больше нет. alive() === false — бросить.
player.dropFromQueue = async (mine, alive = () => true) => {
  let clean = 0;
  for (let i = 0; i < 25 && clean < 2; i++) {
    await sleep(i ? 450 : 150);
    if (!alive()) return false;
    const q = await queueNow(), it = player.item();
    const rm = q.queued.filter((x) => mine.has(x.uri));
    if (!rm.length) { clean = q.current && it && q.current.uri === it.uri ? clean + 1 : 0; continue; }
    clean = 0;
    // Без uid Spotify ищет по самой песне и убрал бы её и из альбома: uid появляется чуть позже
    const ready = rm.filter((x) => x.uid).map((x) => ({ uri: x.uri, uid: x.uid }));
    if (ready.length) { try { await player.api.removeFromQueue(ready); } catch (e) { warn("очередь: удаление", e); } }
  }
  return clean >= 2;
};

player.releaseQueue = async () => {
  if (!own.ctx || own.dropping) return;
  own.dropping = true;
  const run = own.run, from = own.ctx, mine = own.uris, alive = () => own.run === run;
  const was = own.owner;
  own.owner = null; saveOwn();   // подборку остановили: сама она больше не продолжится, даже после перезапуска
  player.emit("ownlost", was);
  let ok = false;
  try { ok = await player.dropFromQueue(mine, alive); } catch (e) { warn("очередь", e); }
  if (!alive()) return;   // тем временем запустили новую волну
  own.dropping = false;
  if (!ok) { own.retryAt = Date.now() + 4000; return; }   // попробуем ещё раз при следующем событии
  own.ctx = null; own.uris = new Set(); saveOwn();
  // Успели переключить раньше, чем очередь очистилась, и попали на нашу песню — идём дальше по альбому
  const it = player.item();
  if (it && it.provider === "queue" && mine.has(it.uri) && ctxOf() !== from && player.state && !player.state.isPaused) player.next();
};

// Добавить свои песни в конец очереди. false — включили другое или Spotify песни не принял.
player.queueOwn = async (uris) => {
  const run = own.run, alive = () => own.run === run && !own.dropping && own.ctx && ctxOf() === own.ctx;
  if (!own.ctx) return false;
  uris.forEach((u) => own.uris.add(u)); saveOwn();
  let all = true;
  for (let i = 0; i < uris.length; i += 100) {
    const part = uris.slice(i, i + 100);
    let ok = false;
    for (let k = 0; k < 4; k++) {
      if (!alive()) return false;
      await player.api.addToQueue(part.map((uri) => ({ uri })));
      if (i) { await sleep(400); ok = true; break; }   // дальше первой сотни Spotify очередь не показывает — проверить нечем
      if (await until(async () => { const q = await queueNow(); return part.some((u) => q.queued.some((x) => x.uri === u)); }, 1500)) { ok = true; break; }
    }
    all = all && ok;
  }
  return !!alive() && all;
};

// Включить свою подборку: первая песня сразу, остальные в очередь. owner — id плагина;
// когда подборку сменили, придёт событие "ownlost" с id того, чья она была
player.playOwn = async (uris, owner) => {
  const prev = own.ctx && own.owner !== owner ? own.owner : null;
  own.owner = owner;
  if (prev) player.emit("ownlost", prev);
  own.run++; own.dropping = false; own.retryAt = 0;
  own.ctx = uris[0]; own.uris = new Set(uris); saveOwn();
  player.switching = true;
  const ctx0 = ctxOf();
  try {
    for (let k = 0; k < 4; k++) {
      try { await player.api.clearQueue(); } catch {}
      if (await until(async () => !(await queueNow()).queued.length, 700)) break;
    }
    await player.api.play({ uri: uris[0] }, {}, {});
    // Очередь добавляем, когда Spotify уже переключился, иначе он может её сбросить
    // Бывает, что песня играет под другим адресом (в вашей стране у неё другая версия): берём тот, что вышел
    if (!(await until(() => ctxOf() === uris[0], 5000)) && ctxOf() && (ctxOf() !== ctx0 || (player.item() && player.item().uri === uris[0]))) { own.ctx = ctxOf(); saveOwn(); }
  } finally { player.switching = false; }
  return player.queueOwn(uris.slice(1));
};

// Проверка в живом Spotify: очередь наших песен и переход с неё на альбом. Без звука, только в dev-сборке.
if (DEV) player.devQueueTest = async () => {
  const log = [], api = player.api, vol = R.svc("PlaybackAPI");
  const snap = async (step) => { const q = await queueNow(), it = player.item(); const r = { step, ctx: ctxOf(), item: it && it.name, prov: it && it.provider, queued: q.queued.length, mine: q.queued.filter((x) => test.has(x.uri)).length, own: own.ctx }; log.push(r); return r; };
  const test = new Set();
  const s0 = player.state, it0 = s0 && s0.item, q0 = (await queueNow()).queued.map((x) => x.uri), v0 = await vol.getVolume(), pos0 = player.position(), paused0 = !s0 || s0.isPaused, c0 = ctxOf();
  if (!paused0) return { skipped: "играет музыка" };
  const album = it0 && it0.album && it0.album.uri;
  if (!album) return { skipped: "нет альбома" };
  try {
    await vol.setVolume(0);
    await api.play({ uri: album }, {}, {});
    await until(() => ctxOf() === album, 6000); await sleep(1200);
    const inAlbum = [player.item(), ...(player.state.nextItems || [])].filter((x) => x && x.provider !== "queue").map((x) => x.uri);
    const others = [...new Set((settings.get("p:stats:plays", []) || []).map((p) => p.u))].filter((u) => /^spotify:track:/.test(u) && !inAlbum.includes(u)).slice(-7);
    if (others.length < 5) return { skipped: "мало песен" };
    await snap("альбом " + inAlbum.length);
    // 1. Своя подборка играет и переключается, ложного сброса нет
    let mix = [...others, inAlbum[0]]; mix.forEach((u) => test.add(u));
    log.push({ added: await player.playOwn(mix, "test") }); await snap("своя подборка");
    player.next(); await sleep(1500); await snap("своя: следующий");
    // 2. Включили альбом и сразу нажали «дальше», пока очередь ещё не очищена
    await api.play({ uri: album }, {}, {}); await sleep(250); await snap("альбом включён"); player.next(); await sleep(6000); await snap("сразу «дальше»");
    player.next(); await sleep(1200); await snap("ещё «дальше»");
    // 3. Та же песня, но уже из альбома: названия совпадают, меняется только контекст
    if (inAlbum[1]) {
      mix = [inAlbum[1], ...others]; mix.forEach((u) => test.add(u));
      log.push({ added: await player.playOwn(mix, "test") }); await snap("подборка с песней альбома");
      await api.play({ uri: album }, {}, { skipTo: { uri: inAlbum[1] } }); await sleep(4000); await snap("та же песня из альбома");
      player.next(); await sleep(1200); await snap("«дальше» после неё");
    }
  } catch (e) { log.push({ error: String(e && e.stack || e).slice(0, 300) }); }
  finally {
    try {
      if (c0) { await api.play({ uri: c0 }, {}, { skipTo: { uri: it0.uri } }); await until(() => player.item() && player.item().uri === it0.uri, 4000); }
      await api.pause(); player.seek(pos0);
      if (q0.length) { await sleep(600); await api.addToQueue(q0.map((uri) => ({ uri }))); }
    } catch (e) { log.push({ restore: String(e) }); }
    await api.pause().catch(() => {});
    await vol.setVolume(v0);
    await sleep(800); await snap("вернул как было");
  }
  return { album, hadQueue: q0.length, ctx0: c0, log };
};

player.position = () => {
  const s = player.state;
  if (!s) return 0;
  const base = Number(s.positionAsOfTimestamp) || 0;
  if (s.isPaused || s.isBuffering) return base;
  return Math.min(base + (Date.now() - Number(s.timestamp)) * (s.speed || 1), Number(s.duration) || Infinity);
};
player.duration = () => Number(player.state && player.state.duration) || 0;
player.item = () => (player.state && player.state.item) || null;
player.toggle = () => (player.state && player.state.isPaused ? player.api.resume() : player.api.pause());
// Точная команда вместо «переключить»: пока песня грузится, по кнопке не понять, что именно переключится
let wantPlay = 0;
player.setPlaying = async (on) => {
  const my = ++wantPlay;
  for (let i = 0; i < 3 && my === wantPlay; i++) {
    await (on ? player.api.resume() : player.api.pause());
    if (await until(() => my !== wantPlay || (player.state && !!player.state.isPaused === !on), 1200)) return;
  }
};
player.next = () => player.api.skipToNext();
player.prev = () => player.api.skipToPrevious();
// Перемешивание и повтор переключаем родными кнопками: Spotify помнит их для каждого плейлиста отдельно
const barButton = {
  shuffle: () => { const b = document.querySelector('[data-testid="control-button-skip-back"]'), p = b && b.previousElementSibling; return document.querySelector('[data-testid="control-button-shuffle"]') || (p && (p.matches("button") ? p : p.querySelector("button"))); },
  repeat: () => document.querySelector('[data-testid="control-button-repeat"]'),
};
player.canToggle = (what) => { const b = barButton[what](); return !b || !(b.disabled || b.getAttribute("aria-disabled") === "true"); };
// Какое перемешивание идёт: "" | "on" | "smart". Умное Spotify отмечает то в состоянии, то в данных плейлиста
player.shuffleMode = (s = player.state) => (!s ? "" : s.smartShuffle || (s.context && s.context.metadata && s.context.metadata.enhanced_context === "true") ? "smart" : s.shuffle ? "on" : "");
// Кнопка Spotify идёт по кругу: выключено → обычное → умное. Нам нужно просто включить или выключить,
// поэтому нажимаем, пока Spotify не подтвердит нужное
let shuffling = false;
player.toggleShuffle = async () => {
  if (shuffling) return;
  shuffling = true;
  try {
    const want = !player.shuffleMode();
    for (let i = 0; i < 3 && !!player.shuffleMode() !== want; i++) {
      const was = player.shuffleMode(), b = barButton.shuffle();
      if (b) b.click(); else await player.api.setShuffle(want);
      await until(() => player.shuffleMode() !== was, 1500);
    }
  } finally { shuffling = false; }
};
player.toggleRepeat = () => { const b = barButton.repeat(); return b ? b.click() : player.api.setRepeat((((player.state && player.state.repeat) || 0) + 1) % 3); };
player.seek = (ms) => player.api.seekTo(Math.max(0, Math.round(ms)));
player.artists = (item) => ((item && item.artists) || []).map((a) => a.name).join(", ");
