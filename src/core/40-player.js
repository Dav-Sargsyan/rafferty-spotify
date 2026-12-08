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
  const ev = api.getEvents();
  ev.addListener("update", (e) => {
    const s = e && e.data && "item" in e.data ? e.data : null;
    if (s) apply(s);
    else api.getState().then(apply, () => {});
  });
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
