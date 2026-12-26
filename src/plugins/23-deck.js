// Игровая панель: клавиша открывает её поверх игры, в ней поиск, очередь, плейлисты и громкость.
// Окно рисует аудиомодуль (tools/audio/Deck.cs), страница отвечает на его вопросы, и только пока оно открыто.

// После перехода на паузе Spotify так и остаётся на паузе. Сначала ждём саму песню: раньше ответ был бы про прошлую
const startSong = async (uri) => { await until(() => { const it = player.item(); return it && it.uri === uri; }, 1500); if (player.state && player.state.isPaused) await player.setPlaying(true); };

// Включить песню прямо сейчас, не сбивая того, что играет: вставляем её следующей и сразу переходим к ней.
// После неё продолжатся те же альбом, плейлист или волна.
player.playNow = async (uri) => {
  const api = player.api;
  if (!player.item() || !ctxOf()) return api.play({ uri }, {}, {});
  for (let k = 0; k < 3; k++) {
    const q = (await api.getQueue()) || {}, ahead = [...(q.queued || []), ...(q.nextUp || [])].filter((x) => x && x.uri), first = ahead[0];
    if (first && api.insertIntoQueue) await api.insertIntoQueue([{ uri }], { before: { uri: first.uri, uid: first.uid } });
    else await api.addToQueue([{ uri }]);
    // Если очередь в этот миг поменялась, Spotify молча отклоняет вставку: ждём песню и пробуем снова
    let mine = null;
    await until(async () => { const n = (await api.getQueue()) || {}; mine = [...(n.queued || []), ...(n.nextUp || [])].slice(0, 3).find((x) => x && x.uri === uri) || null; return !!mine; }, 900);
    if (mine) { await api.skipToNext({ uri, uid: mine.uid || null }); return startSong(uri); }
  }
  return api.play({ uri }, {}, {});
};

plugins.define({
  id: "deck",
  name: "Игровая панель",
  category: "tools",
  icon: "gamepad",
  enabledByDefault: false,
  tags: ["оверлей", "игра", "поиск", "очередь", "клавиши"],
  description: "Одна клавиша, и поверх игры открывается панель: найдите песню, выберите из очереди или плейлистов, поменяйте громкость. Esc возвращает в игру. Нужна игра в окне или в окне без рамки.",
  settings: [],

  start(ctx) {
    const combo = () => ctx.get("combo") || [1, 88];   // Alt + X
    const st = { online: null, busy: false, open: false };
    let paint = () => {}, chain = Promise.resolve(), told = "";
    const send = (path, body) => (chain = chain.then(() => link.call(path, body)).catch(() => null));
    const setup = async () => {
      const [mods, vk] = combo(), j = await link.quiet("/deck/set?" + link.query({ on: 1, mods, vk, lang: LANG }));
      st.online = !!(j && typeof j.deck === "boolean"); st.busy = !!(j && j.deckBusy);
      const key = combo().join();
      if (st.busy && told !== key) R.toast(`Клавиши ${keyLabel(combo())} заняты другой программой. Задайте другие в «Игровой панели»`, { kind: "err", ms: 8000 });
      told = st.busy ? key : "";
      paint(); coverOf_ = null; listsAt = 0; warm();
    };

    // ---------- Что играет ----------
    const one = plainText;
    // Картинку уменьшаем здесь: модулю уходит несколько килобайт. Работает и в свёрнутом Spotify
    const pics = new Map();   // уже уменьшенные: очередь сдвигается на одну песню, остальные обложки те же
    const small = (url, size) => {
      const k = size + url;
      if (!pics.has(k)) { const p = shrink(url, size); pics.set(k, p); p.catch(() => pics.delete(k)); if (pics.size > 240) pics.delete(pics.keys().next().value); }
      return pics.get(k);
    };
    const shrink = async (url, size) => {
      const c = new OffscreenCanvas(size, size), g = c.getContext("2d");
      if (url === "wave") {
        const f = g.createLinearGradient(0, 0, size, size); f.addColorStop(0, "#5b4bd6"); f.addColorStop(1, "#c2518f"); g.fillStyle = f; g.fillRect(0, 0, size, size);
        g.strokeStyle = "#fff"; g.lineWidth = size * 0.055; g.lineCap = "round";
        for (const y of [0.36, 0.5, 0.64]) { g.beginPath(); for (let x = 0.22; x <= 0.781; x += 0.02) g.lineTo(x * size, (y + Math.sin((x - 0.22) / 0.56 * 4 * Math.PI) * 0.045) * size); g.stroke(); }
      } else {
        // Картинки плейлистов лежат на разных серверах, и не каждый отдаёт их странице. Те же картинки есть на основном
        const id = (/\/image\/(\w+)/.exec(url) || [])[1];
        let r = await fetch(url, { signal: AbortSignal.timeout(5000) }).catch(() => null);
        if (!(r && r.ok) && id) r = await fetch("https://i.scdn.co/image/" + id, { signal: AbortSignal.timeout(5000) });
        if (!(r && r.ok)) throw new Error("нет картинки");
        const b = await createImageBitmap(await r.blob()), q = Math.min(b.width, b.height);
        g.drawImage(b, (b.width - q) / 2, (b.height - q) / 2, q, q, 0, 0, size, size); b.close();
      }
      const u = new Uint8Array(await (await c.convertToBlob({ type: "image/jpeg", quality: 0.86 })).arrayBuffer());
      let s = ""; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192));
      return btoa(s);
    };
    let coverOf_ = null, run = 0;
    const isLiked = async (it) => { try { const r = await R.svc("LibraryAPI").contains(it.uri); return !!(Array.isArray(r) ? r[0] : r); } catch { return false; } };
    const now = async () => {
      const my = ++run, it = player.item(), ad = player.isAd(player.state);
      const [like, vol] = await Promise.all([it && !ad ? isLiked(it) : false, Promise.resolve(R.svc("PlaybackAPI").getVolume()).catch(() => 0.5)]);
      if (my !== run) return;
      const s = player.state || {}, line = (pic) => [one(it && it.name), one(it && player.artists(it)), like ? 1 : 0, Math.round((Number(vol) || 0) * 100), player.shuffleMode(s) ? 1 : 0, Number(s.repeat) || 0, pic].join("\n");
      send("/deck/now", line("")); sync();
      const url = it ? R.imageUrl(it, "large") || R.imageUrl(it, "small") : "";
      if (url === coverOf_) return;
      const pic = url ? await small(url, 300).catch(() => "-") : "-";
      if (my === run) { coverOf_ = url; send("/deck/now", line(pic)); }
    };
    const sync = () => {
      const s = player.state;
      if (s) send(`/deck/sync?pos=${Math.round(player.position())}&dur=${Math.round(player.duration())}&play=${s.isPaused ? 0 : 1}&load=${s.isBuffering ? 1 : 0}&rate=${s.speed || 1}`);
    };

    // ---------- Списки ----------
    // Ключ строки модуль возвращает как есть, поэтому в нём всё, что нужно, чтобы её включить
    const pic = (t) => (t.cover || R.imageUrl(t, "small") || "");
    const song = (kind, t) => ({ key: [kind, t.uri, kind === "skip" ? t.uid || "" : ""].join(" "), title: t.name, sub: (t.artists || []).map((a) => a.name).join(", "), pic: pic(t) });
    let lists = null;
    const VIEWS = {
      next: async () => {
        const q = (await player.api.getQueue()) || {}, l = [...(q.queued || []), ...(q.nextUp || [])].filter((t) => t && /^spotify:track:/.test(t.uri || "") && t.name);
        return { rows: l.slice(0, 40).map((t) => song("skip", t)), head: "", empty: "Очередь пуста. Начните печатать, чтобы найти песню" };
      },
      lists: async () => {
        if (!lists || Date.now() - lists.t > 300000) lists = { t: Date.now(), l: await lib.playlists() };
        const rows = lists.l.slice(0, 80).map((p) => ({ key: "list " + p.uri, title: p.name, sub: Number(p.totalLength) ? songs(Number(p.totalLength)) : "Плейлист", pic: R.imageUrl(p, "small") || "" }));
        if (R.wave) rows.unshift({ key: "wave", title: "Моя волна", sub: "Музыка под ваш вкус", pic: "wave" });
        return { rows, head: "", empty: "Плейлистов пока нет" };
      },
      liked: async () => {
        const r = await R.svc("LibraryAPI").getTracks({ limit: 50, offset: 0 });
        return { rows: (r.items || []).filter((t) => t && t.uri && t.name).slice(0, 60).map((t) => song("play", t)), head: "Последние добавленные", empty: "В любимых пока пусто" };
      },
      // Песни плейлиста: первые сто сразу, остальные следом
      tracks: async (uri, more) => {
        const p = ((lists && lists.l) || []).find((x) => x.uri === uri) || {}, name = p.name || "Плейлист";
        const list = (items) => items.filter((t) => t && /^spotify:track:/.test(t.uri || "") && t.name && t.isPlayable !== false).map((t) => ({ ...song("in", t), key: ["in", t.uri, t.uid || "-", uri].join(" ") }));
        const wrap = (items, total) => { const l = list(items); return { rows: l.length ? [{ key: "list " + uri, title: "Включить плейлист", sub: songs(total), pic: R.imageUrl(p, "small") || "" }, ...l] : l, head: name, empty: "В этом плейлисте пока нет песен" }; };
        const r = (await R.svc("PlaylistAPI").getContents(uri, { limit: 100, offset: 0 })) || {}, items = r.items || [], total = Number(r.totalLength) || items.length;
        if (total > items.length && items.length) lib.tracks(uri, 2000).then((all) => more(wrap(all.slice(0, 2000), total))).catch((e) => warn("панель: плейлист", e));
        return wrap(items, total);
      },
      find: async (text) => ({ rows: (await lib.search(text)).filter((t) => t.playable).map((t) => song("play", t)), head: "Найдено в Spotify", empty: "Ничего не нашлось. Попробуйте короче" }),
    };
    // Обложки уходят в панель по мере загрузки: одна медленная не держит остальные. Не вышло — пробуем ещё раз
    const cover = (r) => (r && r.pic ? small(r.pic, 80).catch(() => sleep(900).then(() => small(r.pic, 80))).catch(() => "") : Promise.resolve(""));
    const ready = new Map();
    let readyT = 0;
    const deliver = (kind, u, b) => {
      if (!ready.has(kind)) ready.set(kind, new Map());
      ready.get(kind).set(u, b);
      if (!readyT) readyT = setTimeout(() => { readyT = 0; for (const [k, m] of ready) send("/deck/pics?view=" + k, [...m].map((x) => x.join("\t")).join("\n")); ready.clear(); }, 30);
    };
    // Следующие строки готовим заранее, чтобы при листании они уже были
    const ahead = (rows, from, n) => { for (const r of rows.slice(from, from + n)) if (r.pic) small(r.pic, 80).catch(() => {}); };
    ctx.onStop(() => clearTimeout(readyT));
    let asked = 0;
    const shown = new Map();   // строки каждого списка: обложки модуль просит сам, для тех, что на экране
    const idOf = (r) => r.key.split(" ")[1] || r.key;
    let warned = false;
    const show = async (id, kind, text) => {
      if (id) asked = id;
      let v;
      const put = (v) => {
        shown.set(kind, v.rows);
        send("/deck/rows?" + link.query({ view: kind, id, head: v.head, empty: v.empty }), v.rows.map((r) => [r.key, one(r.title), one(r.sub)].join("\t")).join("\n"));
      };
      try { v = await VIEWS[kind](text, (full) => { if (asked === id) put(full); }); } catch (e) { warn("панель: " + kind, e); if (!id) return; v = { rows: [], head: "", empty: "Spotify не ответил, попробуйте ещё раз" }; }
      if ((kind === "find" || kind === "tracks") && asked !== id) return;
      put(v);
    };
    // Готовим панель заранее, когда сменилась песня: открывается она уже заполненной
    let warmT = 0, listsAt = 0;
    const warm = () => {
      clearTimeout(warmT);
      warmT = setTimeout(() => { now(); show(0, "next"); if (Date.now() - listsAt > 600000) { listsAt = Date.now(); show(0, "lists"); show(0, "liked"); } }, st.open ? 60 : 900);
    };
    ctx.onStop(() => clearTimeout(warmT));
    const go = async (key) => {
      if (key === "wave") return R.wave && R.wave.start();
      const [kind, uri, uid, from] = key.split(" ");
      if (!/^spotify:(track:\w+|playlist:\w+|user:.+)$/.test(uri || "")) return;
      if (kind === "skip") { await player.api.skipToNext({ uri, uid: uid || null }); await startSong(uri); }
      // Песня играет внутри плейлиста: дальше пойдут его же песни
      else if (kind === "in") { if (!/^spotify:(playlist:\w+|user:.+)$/.test(from || "")) return; await player.api.play({ uri: from }, {}, { skipTo: { uri, ...(uid && uid !== "-" ? { uid } : {}) } }); await startSong(uri); }
      else if (kind === "list") await player.api.play({ uri }, {}, {});
      else await player.playNow(uri);
    };

    // Панель меняет кнопку сразу, не дожидаясь Spotify. Через секунду присылаем, как вышло на самом деле
    let settleT = 0;
    const settle = () => { clearTimeout(settleT); settleT = setTimeout(() => { now(); show(0, "next"); }, 1000); };
    ctx.onStop(() => clearTimeout(settleT));
    const DO = {
      open: () => { st.open = true; now(); },
      close: () => { st.open = false; asked = 0; },
      prev: () => player.prev(), next: () => player.next(), play: (v) => { setTimeout(sync, 1300); return player.setPlaying(v === "1"); }, shuffle: () => player.toggleShuffle().then(settle), repeat: () => { player.toggleRepeat(); settle(); },
      like: async () => { const it = player.item(), api = R.svc("LibraryAPI"); if (!it || player.isAd(player.state)) return; if (await isLiked(it)) await api.remove({ uris: [it.uri] }); else await api.add({ uris: [it.uri] }); },
      seek: (v) => player.seek(Number(v)),
      vol: (v) => R.svc("PlaybackAPI").setVolume(clamp(Number(v) / 100, 0, 1)),
      go: (v) => go(v),
      need: (v) => {
        const i = v.indexOf(":"), kind = v.slice(0, i), rows = shown.get(kind) || [];
        const want = v.slice(i + 1).split(" ").map((u) => rows.findIndex((x) => idOf(x) === u)).filter((n) => n >= 0);
        for (const n of want) cover(rows[n]).then((b) => { if (b) deliver(kind, idOf(rows[n]), b); });
        ahead(rows, Math.max(...want, 0) + 1, 24);
      },
      covered: () => { if (!warned) { warned = true; R.toast("Игра занимает экран целиком, и Windows не показывает поверх неё другие окна. Выберите в игре «Окно без рамки»", { ms: 9000 }); } },
      view: (v) => { const m = /^(\d+):(next|lists|liked|find|tracks):([\s\S]*)$/.exec(v); if (m) return show(Number(m[1]), m[2], m[3]); },
    };
    ctx.onStop(link.listen(async (e) => {
      if (e === "online") return setup();
      const m = /^deck:(\w+)(?::([\s\S]*))?$/.exec(e);
      if (m && DO[m[1]]) try { await DO[m[1]](m[2]); } catch (err) { warn("панель: " + m[1], err); link.quiet("/flash?t=" + encodeURIComponent("Не получилось: " + (err.message || err))); }
    }));
    ctx.on(player, "songchange", () => { warm(); if (st.open) settle(); });   // очередь Spotify отстаёт от песни: через секунду сверяем
    let mode = "";
    ctx.on(player, "update", (s) => {
      if (st.open) sync();
      const m = player.shuffleMode(s) + s.repeat;
      if (m !== mode) { mode = m; warm(); }
    });
    ctx.onStop(() => { st.open = false; link.quiet("/deck/set?on=0"); });

    this.panel = () => {
      const note = h("p", { class: "raf-muted" });
      const key = keyButton(combo, (c) => { ctx.set("combo", c); setup(); }, () => ctx.set("combo", undefined));
      paint = () => {
        key.show();
        note.textContent = st.online === false ? "Звуковой модуль Rafferty не отвечает, а панель рисует он. Перезапустите Spotify или переустановите Rafferty."
          : st.busy ? "Эти клавиши держит другая программа. Нажмите на сочетание и задайте другое."
          : "Игра должна идти в окне или в «Окне без рамки». Поверх настоящего полноэкранного режима Windows ничего не показывает, там панель не откроется.";
      };
      paint();
      return h("div", { class: "raf-stack" }, ui.row("Открыть панель", "Нажмите на сочетание, чтобы сменить его", key.el), note);
    };
    ctx.onStop(() => { this.panel = null; paint = () => {}; });
    if (DEV) R.devTests.deck = async () => ({ ...st, status: await link.quiet("/status") });
  },
});
