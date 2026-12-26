// Статистика прослушиваний: считается локально, никуда не отправляется.
// Прослушиванием считается трек, сыгранный 30 секунд или половину длины.

plugins.define({
  id: "stats",
  name: "Статистика",
  category: "tools",
  core: true,
  icon: "chart",
  tags: ["итоги", "топ", "история"],
  description: "Считает, сколько музыки вы слушаете, и показывает любимые треки и исполнителей за неделю, месяц и всё время. Данные хранятся только на вашем компьютере.",
  settings: [],

  start(ctx) {
    const MAX_PLAYS = 8000;
    // Журнал держим в памяти, на диск пишем в свободный момент: запись большого журнала
    // прямо при смене песни давала бы заметную заминку
    let P = null, M = null, saveT = 0;
    const plays = () => P || (P = ctx.get("plays") || []);          // [{u, t, ms}]
    const meta = () => M || (M = ctx.get("meta") || {});            // u → {n, a, au, img}
    const save = () => { clearTimeout(saveT); saveT = 0; if (M) ctx.set("meta", M); if (P) ctx.set("plays", P); };
    const saveSoon = () => { if (!saveT) saveT = setTimeout(() => requestIdleCallback(() => { if (saveT) save(); }, { timeout: 5000 }), 2000); };

    let cur = null;          // { item, start, ms }
    let since = 0;           // начало текущего отрезка воспроизведения
    const now = () => Date.now();

    const flush = () => { if (cur && since) { cur.ms += now() - since; since = now(); } };
    const commit = () => {
      if (!cur) return;
      flush();
      const dur = cur.dur || 0;
      if (cur.ms >= 30000 || (dur && cur.ms >= dur * 0.5)) {
        const it = cur.item;
        const m = meta();
        const a0 = (it.artists || [])[0] || {};
        m[it.uri] = { n: it.name, a: player.artists(it), au: a0.uri || "", an: a0.name || "", img: R.imageUrl(it, "small") || "" };
        const p = plays();
        p.push({ u: it.uri, t: cur.start, ms: Math.min(cur.ms, dur || cur.ms) });
        if (p.length > MAX_PLAYS) {
          // Заодно забываем песни, которых в журнале больше нет
          p.splice(0, p.length - MAX_PLAYS);
          const used = new Set(p.map((x) => x.u));
          for (const u of Object.keys(m)) if (!used.has(u)) delete m[u];
        }
        saveSoon();
      }
      cur = null;
    };
    const begin = () => {
      const it = player.item();
      const s = player.state;
      if (!it || !it.uri || player.isAd(s) || !it.uri.startsWith("spotify:track:")) { cur = null; since = 0; return; }
      cur = { item: it, start: now(), ms: 0, dur: player.duration() };
      since = s && !s.isPaused ? now() : 0;
    };
    ctx.on(player, "songchange", () => { commit(); begin(); });
    ctx.on(player, "playpause", (s) => { if (s.isPaused) { flush(); since = 0; } else if (cur) since = now(); });
    ctx.listen(window, "beforeunload", () => { commit(); save(); });
    ctx.onStop(() => { commit(); save(); });
    begin();

    // ----- архив Spotify: то, что слушали до Rafferty -----
    // { to, last: { uri: время }, names: { ключ: [название, исполнитель] }, years: { 2024: { ms, plays, t: { ключ: [раз, мс] } } } }
    // Ключ — id песни, а в старых архивах без id «название|исполнитель».
    let H = null;
    store.get("history").then((x) => { H = x || null; });
    const unzip = async (buf) => {
      const v = new DataView(buf), td = new TextDecoder(), out = [];
      let e = buf.byteLength - 22;
      while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
      if (e < 0) throw new Error("это не zip-архив");
      for (let i = 0, p = v.getUint32(e + 16, true), n = v.getUint16(e + 10, true); i < n; i++) {
        const size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), name = td.decode(new Uint8Array(buf, p + 46, nl)), off = v.getUint32(p + 42, true), method = v.getUint16(p + 10, true);
        if (/streaming_?history[^/]*\.json$/i.test(name) && !/video|podcast/i.test(name)) {
          const at = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true), raw = new Blob([new Uint8Array(buf, at, size)]);
          out.push({ name, text: method ? await new Response(raw.stream().pipeThrough(new DecompressionStream("deflate-raw"))).text() : await raw.text() });
        }
        p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
      }
      return out;
    };
    const importFiles = async (files) => {
      const parts = [];
      for (const f of files) { if (/\.zip$/i.test(f.name)) parts.push(...(await unzip(await f.arrayBuffer()))); else parts.push({ name: f.name, text: await f.text() }); }
      const n = { to: 0, last: {}, names: {}, years: {}, plays: 0 }, seen = new Set();
      for (const part of parts) {
        let list; try { list = JSON.parse(part.text); } catch { continue; }
        if (!Array.isArray(list)) continue;
        for (const x of list) {
          const name = x.master_metadata_track_name || x.trackName, artist = x.master_metadata_album_artist_name || x.artistName, ms = Number(x.ms_played ?? x.msPlayed) || 0;
          const t = Date.parse(x.ts || (x.endTime ? x.endTime.replace(" ", "T") + "Z" : ""));
          if (!name || !t) continue;   // подкасты и видео
          const id = x.spotify_track_uri ? idOf(x.spotify_track_uri) : `${name}|${artist}`, one = t + id;
          if (seen.has(one)) continue;
          seen.add(one);
          const y = (n.years[new Date(t).getFullYear()] ||= { ms: 0, plays: 0, t: {} }), k = (y.t[id] ||= [0, 0]);
          y.ms += ms; k[1] += ms;
          if (ms >= 30000) { y.plays++; k[0]++; n.plays++; if (x.spotify_track_uri && t > (n.last[x.spotify_track_uri] || 0)) n.last[x.spotify_track_uri] = t; }
          n.names[id] = [name, artist]; n.to = Math.max(n.to, t);
        }
      }
      if (!n.plays) throw new Error("в файлах нет истории прослушиваний. Нужны файлы Streaming_History_Audio_….json");
      await store.set("history", n);
      H = n;
      return n;
    };
    // Итоги за год или за всё время: архив плюс то, что Rafferty посчитал после него
    const yearly = (year, count = 10) => {
      const m = meta(), tr = new Map(), ar = new Map(), to = H ? H.to : 0;
      let ms = 0, n = 0;
      const add = (k, name, artist, c, t, info) => {
        ms += t; n += c;
        const x = tr.get(k) || { u: k.includes("|") ? "" : "spotify:track:" + k, n: name, a: artist, img: "", c: 0, ms: 0 };
        x.c += c; x.ms += t; if (info && info.img) x.img = info.img; tr.set(k, x);
        const a = ar.get(artist) || { name: artist, c: 0, ms: 0 }; a.c += c; a.ms += t; ar.set(artist, a);
      };
      if (H) for (const [y, v] of Object.entries(H.years)) if (!year || +y === year) for (const [k, [c, t]] of Object.entries(v.t)) { const i = H.names[k] || [k, ""]; add(k, i[0], i[1], c, t, m["spotify:track:" + k]); }
      for (const p of plays()) if (p.t > to && (!year || new Date(p.t).getFullYear() === year)) { const i = m[p.u] || {}; add(idOf(p.u), i.n || "", i.an || i.a || "", 1, p.ms, i); }
      const top = (map) => [...map.values()].filter((x) => x.c).sort((a, b) => b.c - a.c || b.ms - a.ms).slice(0, count);
      return { plays: n, ms, tracks: top(tr), artists: top(ar), uniq: [...tr.values()].filter((x) => x.c).length };
    };
    const years = () => [...new Set([...(H ? Object.keys(H.years).map(Number) : []), ...plays().map((p) => new Date(p.t).getFullYear())])].sort((a, b) => b - a);

    // ----- обложки и фото -----
    // В архиве Spotify картинок нет, а у исполнителей их нет и в журнале. Находим сами и запоминаем:
    // { t: { ключ песни: [адрес, когда] }, a: { имя: [адрес, когда, uri] } }. Не нашли — спросим снова через неделю
    let pics = null, picsT = 0;
    const picsLoad = () => (pics ||= store.get("pics").then((x) => ({ t: {}, a: {}, ...x })).catch(() => ({ t: {}, a: {} })));
    const picsSave = async () => { const x = await picsLoad(); clearTimeout(picsT); picsT = setTimeout(() => store.set("pics", x).catch(() => {}), 1500); };
    const known = (x) => x && (x[0] || now() - x[1] < 7 * 86400000);
    const same = (a, b) => a.toLowerCase() === b.toLowerCase() || lib.similar(a, b) >= 0.85;
    const findSong = async (name, artist, uri) => {
      const l = (await lib.search(`${artist} ${name}`)).filter((x) => x.cover);
      return l.find((x) => x.uri === uri) || l.find((x) => same(x.name, name) && x.artists.some((a) => same(a.name, artist))) || null;
    };
    const asked = new Map();   // одну и ту же картинку не ищем дважды одновременно
    const once = (key, f) => { if (!asked.has(key)) asked.set(key, f().finally(() => asked.delete(key))); return asked.get(key); };
    const songPic = (x, broken) => once("t" + x.u + x.n + x.a, async () => {
      if (x.img && !broken) return x.img;
      const all = (await picsLoad()).t, key = x.u ? idOf(x.u) : `${x.n}|${x.a}`;
      if (known(all[key]) && !broken) return all[key][0];
      const f = await findSong(x.n, String(x.a || "").split(", ")[0], x.u);
      all[key] = [(f && f.cover) || "", now()]; picsSave();
      return all[key][0];
    });
    const artistPic = (a, song) => once("a" + a.name, async () => {
      const all = (await picsLoad()).a, was = all[a.name];
      if (known(was)) return was[0];
      // Адрес исполнителя: из журнала, а если его там нет — по его же песне
      let uri = a.uri || (was && was[2]) || (Object.values(meta()).find((m) => m.an === a.name && m.au) || {}).au;
      if (!uri) {
        const s = song || Object.values((H && H.names) || {}).find((x) => x[1] === a.name);
        const f = s && (await findSong(s[0], a.name));
        uri = f && (f.artists.find((x) => same(x.name, a.name)) || {}).uri;
      }
      let img = "";
      if (uri) {
        const u = ((await R.gql("queryArtistOverview", { uri, locale: "", includePrerelease: false })).data || {}).artistUnion || {};
        const l = (((u.visuals || {}).avatarImage || {}).sources || []).slice().sort((x, y) => (x.width || 0) - (y.width || 0));
        img = (l.find((x) => x.width >= 150) || l[l.length - 1] || {}).url || "";
      }
      all[a.name] = [img, now(), uri || ""]; picsSave();
      return img;
    });
    // Место под картинку видно сразу, сама она появляется, когда нашлась. Не больше четырёх запросов разом
    let queue = [], active = 0;
    const pump = () => { while (active < 4 && queue.length) { const f = queue.shift(); active++; f().finally(() => { active--; pump(); }); } };
    const pic = (src, find, cls) => {
      const el = h("i", { class: "raf-stats-pic " + (cls || "") });
      const show = (url, last) => {
        if (!url) return;
        const im = h("img", { alt: "", draggable: "false" });
        im.onload = () => el.replaceChildren(im);
        im.onerror = () => { if (!last) seek(true); };
        im.src = url;
      };
      const seek = (broken) => { queue.push(async () => { if (!el.isConnected) await sleep(400); if (el.isConnected) try { show(await find(broken), true); } catch (e) { warn("статистика: картинка", e); } }); setTimeout(pump); };
      if (src) show(src); else seek(false);
      return el;
    };

    // ----- карточка года -----
    const card = async (year) => {
      const s = yearly(year, 5), W = 1080, HT = 1350, cv = h("canvas", { width: W, height: HT }), g = cv.getContext("2d");
      const css = getComputedStyle(document.documentElement), font = (css.getPropertyValue("--raf-font") || "sans-serif").trim();
      const img = (src) => new Promise((ok) => { if (!src) return ok(null); const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
      await pool(s.tracks, 3, async (t) => { try { t.img = await songPic(t); } catch {} });
      await pool(s.artists, 3, async (a) => { try { a.img = await artistPic(a); } catch {} });
      const big = (u) => String(u || "").replace(/ab67616d0000[0-9a-f]{4}/, "ab67616d0000b273");
      const [hero, ...covers] = await Promise.all([img(s.tracks[0] && big(s.tracks[0].img)), ...s.tracks.map((t) => img(t.img))]), faces = await Promise.all(s.artists.map((a) => img(a.img)));
      let base = [24, 24, 28];
      try { if (s.tracks[0] && s.tracks[0].img) base = color.hexToRgb((await color.fromImage(s.tracks[0].img)).vibrant); } catch {}
      const peak = Math.max(...base, 1), dark = base.map((x) => Math.round((x / peak) * 46 + 8)), rgba = (a) => `rgba(${dark.join(",")},${a})`;
      g.fillStyle = rgba(1); g.fillRect(0, 0, W, HT);
      if (hero) { g.drawImage(hero, 0, hero.height * 0.12, hero.width, hero.height * 0.6, 0, 0, W, W * 0.6); }
      const fade = g.createLinearGradient(0, 120, 0, W * 0.6); fade.addColorStop(0, rgba(0.1)); fade.addColorStop(0.55, rgba(0.62)); fade.addColorStop(1, rgba(1));
      g.fillStyle = fade; g.fillRect(0, 0, W, W * 0.6 + 2);
      const text = (t, x, y, size, weight, fill, max) => {
        g.font = `${weight} ${size}px ${font}`; g.fillStyle = fill; g.textBaseline = "alphabetic";
        if (max && g.measureText(t).width > max) { while (t.length > 1 && g.measureText(t + "…").width > max) t = t.slice(0, -1); t = t.trimEnd() + "…"; }
        g.fillText(t, x, y);
      };
      const L = 72, soft = "rgba(255,255,255,.68)", min = Math.round(s.ms / 60000);
      text(String(year), L, 118, 40, 600, "#fff");
      g.letterSpacing = "-6px"; text(min.toLocaleString(LANG), L - 6, 520, 190, 700, "#fff", W - L * 2); g.letterSpacing = "0px";
      text(`${plural(min, "минута", "минуты", "минут")} музыки, ${songs(s.uniq)} и ${s.plays.toLocaleString(LANG)} ${plural(s.plays, "прослушивание", "прослушивания", "прослушиваний")}`, L, 586, 32, 500, soft, W - L * 2);
      const col = 560;
      text("Песни", L, 706, 34, 700, "#fff"); text("Исполнители", L + col, 706, 34, 700, "#fff");
      s.tracks.forEach((t, i) => {
        const y = 742 + i * 102;
        g.save(); g.beginPath(); g.roundRect(L, y, 78, 78, 10); g.clip(); g.fillStyle = "rgba(255,255,255,.12)"; g.fillRect(L, y, 78, 78); if (covers[i]) g.drawImage(covers[i], L, y, 78, 78); g.restore();
        text(t.n, L + 100, y + 36, 29, 600, "#fff", col - 140); text(t.a, L + 100, y + 68, 24, 500, soft, col - 140);
      });
      s.artists.forEach((a, i) => {
        const y = 742 + i * 102, x = L + col, f = faces[i], q = f ? Math.min(f.width, f.height) : 0;
        g.save(); g.beginPath(); g.arc(x + 39, y + 39, 39, 0, 7); g.clip(); g.fillStyle = "rgba(255,255,255,.12)"; g.fillRect(x, y, 78, 78); if (f) g.drawImage(f, (f.width - q) / 2, (f.height - q) / 2, q, q, x, y, 78, 78); g.restore();
        text(a.name, x + 100, y + 36, 29, 600, "#fff", W - L - x - 100);
        text(`${a.c} ${plural(a.c, "прослушивание", "прослушивания", "прослушиваний")}`, x + 100, y + 68, 24, 500, soft, W - L - x - 100);
      });
      text("rafferty", L, HT - 44, 28, 700, soft);
      return cv;
    };
    const openCard = (year) => R.sheet({ title: `Итоги ${year}`, narrow: true, build: async (body, sh) => {
      body.append(ui.loading("Рисую карточку…"));
      let cv;
      try { cv = await card(year); } catch (e) { return body.replaceChildren(ui.note("Карточка не получилась: " + e.message)); }
      const blob = () => new Promise((ok) => cv.toBlob(ok, "image/png"));
      cv.className = "raf-year-card";
      body.replaceChildren(cv);
      sh.tools.append(
        ui.button("Скопировать", async () => { try { await navigator.clipboard.write([new ClipboardItem({ "image/png": await blob() })]); R.toast("Картинка скопирована: вставьте её в чат", { kind: "ok" }); } catch (e) { R.toast("Скопировать не вышло, сохраните файлом", { kind: "err" }); } }, { kind: "primary", iconName: "copy" }),
        ui.button("Сохранить", async () => {
          try { const j = await link.call(`/picture?name=rafferty-${year}`, cv.toDataURL("image/png").split(",")[1]); R.toast("Сохранено: " + j.path, { kind: "ok", ms: 5000 }); }
          catch { R.toast("Сохранить не вышло: звуковой модуль Rafferty не отвечает", { kind: "err" }); }
        }, { iconName: "import" }));
    } });

    // ----- итоги -----
    const summary = (days, count = 10) => {
      const from = days ? now() - days * 86400000 : 0;
      const m = meta();
      const list = plays().filter((p) => p.t >= from);
      const byTrack = new Map(), byArtist = new Map();
      let ms = 0;
      for (const p of list) {
        ms += p.ms;
        const tr = byTrack.get(p.u) || { u: p.u, c: 0, ms: 0 };
        tr.c++; tr.ms += p.ms; byTrack.set(p.u, tr);
        const info = m[p.u];
        if (info && info.au) {
          const ar = byArtist.get(info.au) || { uri: info.au, name: info.an, c: 0, ms: 0 };
          ar.c++; ar.ms += p.ms; byArtist.set(info.au, ar);
        }
      }
      const top = (map) => [...map.values()].sort((a, b) => b.c - a.c || b.ms - a.ms).slice(0, count);
      return { plays: list.length, ms, tracks: top(byTrack).map((t) => ({ ...t, ...(m[t.u] || {}) })), artists: top(byArtist), uniq: byTrack.size };
    };
    const perDay = (n = 14) => {
      const out = [];
      const d0 = new Date(); d0.setHours(0, 0, 0, 0);
      for (let i = n - 1; i >= 0; i--) {
        const a = d0.getTime() - i * 86400000, b = a + 86400000;
        out.push({ day: new Date(a), ms: plays().reduce((s, p) => (p.t >= a && p.t < b ? s + p.ms : s), 0) });
      }
      return out;
    };
    const fmtH = (ms) => { const m = Math.round(ms / 60000); return m >= 60 ? `${Math.floor(m / 60)} ч ${m % 60} мин` : `${m} мин`; };

    ctx.css(`
.raf-stats-kpis { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin: 12px 0; }
.raf-stats-kpi { background: rgba(255,255,255,.05); border-radius: 12px; padding: 12px 14px; }
.raf-stats-kpi b { display: block; font: 800 22px var(--raf-font); color: #fff; }
.raf-stats-kpi span { font: 500 12px var(--raf-font); color: rgba(255,255,255,.55); }
.raf-stats-days { display: flex; align-items: flex-end; gap: 4px; height: 70px; margin: 6px 0 16px; }
.raf-stats-day { flex: 1; background: var(--raf-accent, #a78bfa); border-radius: 4px 4px 2px 2px; min-height: 2px; opacity: .85; }
.raf-stats-cols { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; }
.raf-stats-top { display: grid; gap: 6px; counter-reset: n; }
.raf-stats-item { display: grid; grid-template-columns: 18px 32px 1fr auto; align-items: center; gap: 8px; font: 500 13px var(--raf-font); color: #fff; min-width: 0; }
.raf-stats-item::before { counter-increment: n; content: counter(n); color: rgba(255,255,255,.4); font-weight: 700; text-align: right; }
.raf-stats-pic { display: block; width: 32px; height: 32px; border-radius: 6px; background: rgba(255,255,255,.08); overflow: hidden; }
.raf-stats-pic img { display: block; width: 100%; height: 100%; object-fit: cover; animation: raf-stats-in .25s; }
.raf-stats-pic.is-round { border-radius: 50%; }
@keyframes raf-stats-in { from { opacity: 0; } }
.raf-stats-item div { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.raf-stats-item small { display: block; color: rgba(255,255,255,.5); font-size: 12px; overflow: hidden; text-overflow: ellipsis; }
.raf-year-card { display: block; width: min(100%, 560px); margin: 0 auto; border-radius: 18px; }
.raf-stats-year { display: flex; align-items: center; justify-content: space-between; gap: 18px; flex-wrap: wrap; margin-top: 34px; }
.raf-stats-item em { font-style: normal; color: rgba(255,255,255,.55); font-size: 12px; }
`);

    this.panel = () => {
      let days = 7;
      const box = h("div", { class: "raf-section" });
      const pick = h("input", { type: "file", accept: ".zip,.json", multiple: true, hidden: true });
      pick.addEventListener("change", async () => {
        if (!pick.files.length) return;
        R.toast("Читаю архив…");
        try { const n = await importFiles([...pick.files]); R.toast(`Загружено: ${n.plays.toLocaleString(LANG)} ${plural(n.plays, "прослушивание", "прослушивания", "прослушиваний")}`, { kind: "ok" }); } catch (e) { R.toast("Не получилось: " + e.message, { kind: "err", ms: 5000 }); }
        pick.value = ""; paint();
      });
      const paint = () => {
        const s = days === 7 || days === 30 ? summary(days) : yearly(days);
        const pd = perDay(14), yr = years();
        const maxDay = Math.max(1, ...pd.map((d) => d.ms));
        const chips = h("div", { class: "raf-chips" }, [[7, "Неделя"], [30, "Месяц"], ...yr.slice(0, 12).map((y) => [y, String(y)]), [0, "Всё время"]].map(([d, l]) =>
          h("button", { class: "raf-chipbtn" + (d === days ? " is-active" : ""), onClick: () => { days = d; paint(); } }, l)));
        box.replaceChildren(
          chips,
          h("div", { class: "raf-stats-kpis" },
            h("div", { class: "raf-stats-kpi" }, h("b", null, fmtH(s.ms)), h("span", null, "музыки")),
            h("div", { class: "raf-stats-kpi" }, h("b", null, String(s.plays)), h("span", null, "прослушиваний")),
            h("div", { class: "raf-stats-kpi" }, h("b", null, String(s.uniq)), h("span", null, "разных треков"))),
          days === 7 || days === 30 ? h("div", { class: "raf-setting-hint" }, "Последние 14 дней") : "",
          days === 7 || days === 30 ? h("div", { class: "raf-stats-days" }, pd.map((d) => h("div", { class: "raf-stats-day", title: `${d.day.toLocaleDateString()}: ${fmtH(d.ms)}`, style: { height: Math.round((d.ms / maxDay) * 100) + "%" } }))) : "",
          s.plays ? h("div", { class: "raf-stats-cols" },
            h("div", null, h("div", { class: "raf-setting-label" }, "Топ треков"),
              h("div", { class: "raf-stats-top" }, s.tracks.map((t) => h("div", { class: "raf-stats-item" },
                pic(t.img, (broken) => songPic(t, broken)), h("div", null, t.n || t.u, h("small", null, t.a || "")), h("em", null, "×" + t.c))))),
            h("div", null, h("div", { class: "raf-setting-label" }, "Топ исполнителей"),
              h("div", { class: "raf-stats-top" }, s.artists.map((a) => h("div", { class: "raf-stats-item" },
                pic("", () => artistPic(a), "is-round"), h("div", null, a.name, h("small", null, fmtH(a.ms))), h("em", null, "×" + a.c))))))
            : h("div", { class: "raf-setting-hint" }, "Пока пусто. Трек засчитывается, когда вы переключаете его, если он сыграл 30 секунд или половину длины."),
          h("div", { class: "raf-group", style: { marginTop: "36px" } },
            ui.row("Карточка года", "Картинка с любимыми песнями и исполнителями, чтобы поделиться", h("div", { class: "raf-row" }, yr.slice(0, 4).map((y) => ui.button(String(y), () => openCard(y), y === yr[0] ? { kind: "primary" } : {})), yr.length ? null : ui.note("Появится, когда послушаете музыку"))),
            ui.row("Прошлые годы", H ? `Загружено: ${H.plays.toLocaleString(LANG)} ${plural(H.plays, "прослушивание", "прослушивания", "прослушиваний")} до ${new Date(H.to).toLocaleDateString(LANG)}` : "Запросите у Spotify «Расширенную историю прослушиваний» в настройках конфиденциальности аккаунта. Архив придёт на почту, загрузите его сюда целиком.",
              h("div", { class: "raf-row", style: { justifyContent: "flex-end" } }, pick, ui.button(H ? "Заменить архив" : "Загрузить архив", () => pick.click()), H ? null : ui.button("Страница Spotify", () => window.open("https://www.spotify.com/account/privacy/"), { iconName: "link" })))),
          h("div", { class: "raf-row", style: { marginTop: "14px" } },
            ui.button("Очистить статистику", () => { if (confirm("Удалить всю статистику прослушиваний, вместе с загруженным архивом?")) { P = []; M = {}; H = null; store.set("history", undefined); save(); paint(); } }, { kind: "danger", iconName: "trash" })));
      };
      paint();
      return box;
    };
    ctx.onStop(() => { this.panel = null; });

    R.stats = { summary, perDay, top: summary, yearly, years };
    ctx.onStop(() => { delete R.stats; });
    if (DEV) R.devTests.stats = async () => ({ plays: plays().length, tracking: !!cur, week: summary(7).plays, years: years(), year: (() => { const y = yearly(years()[0] || 0, 3); return { plays: y.plays, uniq: y.uniq, top: y.tracks.length }; })(), card: await card(years()[0] || new Date().getFullYear()).then((c) => c.toDataURL("image/png").length, (e) => String(e)) });
  },
});
