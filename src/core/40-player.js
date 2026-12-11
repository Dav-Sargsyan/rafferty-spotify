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

  apply(await api.getState());
  // Остатки нашей очереди с прошлого запуска: если играет уже не наша подборка — убираем
  const o = own.ctx && player.state && player.state.context;
  if (o && o.uri !== own.ctx && !own.uris.has(player.item() && player.item().uri)) player.releaseQueue();
  player.on("songchange", (s) => {
    if (!own.ctx || player.switching || !s.item || own.uris.has(s.item.uri)) return;
    if (s.context && s.context.uri && s.context.uri !== own.ctx) player.releaseQueue();
  });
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
const own = (() => { const o = settings.get("player:own"); return { ctx: (o && o.ctx) || null, uris: new Set((o && o.uris) || []) }; })();
const saveOwn = () => settings.set("player:own", own.ctx ? { ctx: own.ctx, uris: [...own.uris].slice(-800) } : undefined);
player.switching = false;   // плагин сам переключает трек — это не «включили другое»
player.claimQueue = (ctxUri, uris) => { own.ctx = ctxUri; own.uris = new Set(uris); saveOwn(); };
player.addClaim = (uris) => { if (!own.ctx) return; uris.forEach((u) => own.uris.add(u)); saveOwn(); };
player.ownsQueue = (ctxUri) => own.ctx === ctxUri;
player.releaseQueue = async () => {
  const mine = own.uris;
  own.ctx = null; own.uris = new Set(); saveOwn();
  if (!mine.size) return;
  try {
    const q = await player.api.getQueue(), cur = player.item() && player.item().uri;
    const rm = ((q && q.queued) || []).filter((x) => x && x.uri && x.uri !== cur && mine.has(x.uri)).map((x) => ({ uri: x.uri, uid: x.uid }));
    for (let i = 0; i < rm.length; i += 100) await player.api.removeFromQueue(rm.slice(i, i + 100));
  } catch (e) { warn("очередь", e); }
};

if (DEV) (R.devTests = R.devTests || {}).queue = async () => {
  const q = await player.api.getQueue();
  const first = ((q && q.queued) || [])[0];
  return { own: own.ctx, ownN: own.uris.size, ctx: player.state && player.state.context && player.state.context.uri, queued: ((q && q.queued) || []).length, keys: first ? Object.keys(first) : null, uid: !!(first && first.uid) };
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
player.next = () => player.api.skipToNext();
player.prev = () => player.api.skipToPrevious();
player.seek = (ms) => player.api.seekTo(Math.max(0, Math.round(ms)));
player.artists = (item) => ((item && item.artists) || []).map((a) => a.name).join(", ");
