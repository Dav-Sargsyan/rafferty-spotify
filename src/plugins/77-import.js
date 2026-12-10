// Перенос плейлистов: из Яндекс Музыки (по ссылке) или из любого сервиса списком треков.
// Каждый трек ищется в Spotify, вы смотрите, что нашлось, и создаёте плейлист одним кликом.
// Ссылку Яндекса загружает аудиомодуль (страница Spotify не может читать чужие сайты).

plugins.define({
  id: "import",
  name: "Перенос плейлистов",
  category: "tools",
  icon: "import",
  tags: ["импорт", "яндекс", "vk", "перенос", "плейлист"],
  description: "Переносит плейлисты в Spotify: из Яндекс Музыки по ссылке, из VK, Apple Music и YouTube Music по списку песен.",
  settings: [],

  start(ctx) {
    const API = "https://api.spotify.com/v1";
    const idOf = (uri) => String(uri || "").split(":").pop();

    // ---------- Разбор входа ----------
    const norm = (s) => String(s || "").toLowerCase()
      .replace(/ё/g, "е")
      .replace(/\s*[([].*?(feat|ft\.|prod|remaster|version|верси|edit|mix|live)[^)\]]*[)\]]/gi, "")
      .replace(/\b(feat|ft)\.?\s.*$/i, "")
      .replace(/[^\p{L}\p{N}]+/gu, " ").trim();

    const parseText = (text) => {
      const out = [];
      for (let line of String(text).split(/\r?\n/)) {
        line = line.replace(/^\s*\d+[.)]\s*/, "").replace(/\s+\d{1,2}:\d{2}\s*$/, "").trim();
        if (!line || /^\d{1,2}:\d{2}$/.test(line)) continue;
        let m = line.split(/\s+[—–-]\s+|\t/);
        if (m.length >= 2) out.push({ artist: m[0].trim(), title: m.slice(1).join(" - ").trim() });
        else if ((m = /^(.+?)\s+by\s+(.+)$/i.exec(line))) out.push({ artist: m[2], title: m[1] });
        else if ((m = line.split(/\s*[;,]\s*/)).length === 2) out.push({ artist: m[1], title: m[0] });
        else out.push({ artist: "", title: line });
      }
      return out;
    };

    const yandexApi = (link) => {
      let m;
      if ((m = /music\.yandex\.[a-z]+\/users\/([^/]+)\/playlists\/(\d+)/.exec(link))) return { url: `https://api.music.yandex.net/users/${encodeURIComponent(m[1])}/playlists/${m[2]}?rich-tracks=true`, kind: "playlist" };
      if ((m = /music\.yandex\.[a-z]+\/playlists\/([\w.-]+)/.exec(link))) return { url: `https://api.music.yandex.net/playlist/${encodeURIComponent(m[1])}?rich-tracks=true`, kind: "playlist" };
      if ((m = /music\.yandex\.[a-z]+\/album\/(\d+)/.exec(link))) return { url: `https://api.music.yandex.net/albums/${m[1]}/with-tracks`, kind: "album" };
      return null;
    };
    const loadYandex = async (link) => {
      const y = yandexApi(link);
      const r = await fetch(`${AUDIO_URL}/fetch?url=${encodeURIComponent(y.url)}`, { cache: "no-store" }).catch(() => null);
      if (!r) throw new Error("звуковой модуль Rafferty не отвечает, а ссылку загружает он");
      const j = await r.json();
      if (j.ok === false) throw new Error(/404/.test(j.error) ? "плейлист не найден или он закрытый (откройте доступ по ссылке)" : j.error);
      const res = j.result || {};
      const raw = y.kind === "album" ? (res.volumes || []).flat() : (res.tracks || []).map((x) => x.track || x);
      return {
        name: res.title || "Из Яндекс Музыки",
        items: raw.filter((t) => t && t.title).map((t) => ({ title: t.title + (t.version ? ` (${t.version})` : ""), artist: (t.artists || []).map((a) => a.name).join(", ") })),
      };
    };

    // ---------- Поиск в Spotify ----------
    const similar = (a, b) => {
      a = norm(a); b = norm(b);
      if (!a || !b) return 0;
      if (a === b) return 1;
      if (a.includes(b) || b.includes(a)) return 0.85;
      const A = new Set(a.split(" ")), B = new Set(b.split(" "));
      let n = 0; A.forEach((x) => { if (B.has(x)) n++; });
      return n / Math.max(A.size, B.size);
    };
    // Поиск через GraphQL клиента (публичный веб-API для этого клиента ограничен)
    const gqlSearch = async (q) => {
      let res = null;
      for (const name of ["searchTracks", "searchDesktop"]) {
        if (!(await R.gqlDefAsync(name))) continue;
        res = await R.gql(name, { searchTerm: q, offset: 0, limit: 10, numberOfTopResults: 5, includeAudiobooks: false, includePreReleases: false, includeLocalConcertsField: false, includeArtistHasConcertsField: false });
        break;
      }
      if (!res) throw new Error("поиск Spotify недоступен");
      const tv = res.data && res.data.searchV2 && res.data.searchV2.tracksV2;
      return ((tv && tv.items) || []).map((x) => {
        const d = (x.item && x.item.data) || x.data || {};
        return { uri: d.uri, name: d.name, artists: ((d.artists && d.artists.items) || []).map((a) => ({ name: (a.profile && a.profile.name) || "" })) };
      }).filter((t) => t.uri && t.name);
    };
    const pick = (it, list) => {
      let best = null, bs = 0;
      for (const t of list) {
        const ar = it.artist ? Math.max(0, ...t.artists.map((a) => similar(it.artist.split(",")[0], a.name))) : 0.3;
        const sc = similar(it.title, t.name) * 0.6 + ar * 0.4;
        if (sc > bs) { bs = sc; best = t; }
      }
      return best && bs >= 0.55 ? { uri: best.uri, name: best.name, artist: best.artists.map((a) => a.name).join(", "), score: bs } : null;
    };
    const search = async (it) => {
      const q1 = `${norm(it.artist.split(",")[0])} ${norm(it.title)}`.trim();
      let m = pick(it, await gqlSearch(q1));
      // Второй заход только по названию: исполнитель мог быть записан иначе (латиницей/кириллицей)
      if (!m && it.artist) { const m2 = pick({ ...it, artist: "" }, await gqlSearch(norm(it.title))); if (m2 && m2.score >= 0.7) m = m2; }
      return m;
    };

    // ---------- Создание плейлиста ----------
    const createPlaylist = async (name, uris) => {
      let uri = null;
      const rl = R.svc("RootlistAPI"), pl = R.svc("PlaylistAPI");
      try { if (rl && rl.createPlaylist) uri = await rl.createPlaylist(name, { before: "start" }); } catch (e) { warn("импорт: RootlistAPI", e); }
      if (typeof uri === "object" && uri) uri = uri.uri;
      if (!uri) {
        const me = await (await R.spotifyFetch(`${API}/me`)).json();
        const r = await R.spotifyFetch(`${API}/users/${encodeURIComponent(me.id)}/playlists`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, public: false, description: "Перенесено через Rafferty" }) });
        if (!r.ok) throw new Error("не удалось создать плейлист: " + r.status);
        uri = (await r.json()).uri;
      }
      for (let i = 0; i < uris.length; i += 100) {
        const part = uris.slice(i, i + 100);
        let ok = false;
        try { if (pl && pl.add) { await pl.add(uri, part, { after: "end" }); ok = true; } } catch (e) { warn("импорт: PlaylistAPI.add", e); }
        if (!ok) {
          const r = await R.spotifyFetch(`${API}/playlists/${idOf(uri)}/tracks`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ uris: part }) });
          if (!r.ok) throw new Error("не удалось добавить треки: " + r.status);
        }
      }
      return uri;
    };
    const addToLiked = async (uris) => {
      const lib = R.svc("LibraryAPI");
      for (let i = 0; i < uris.length; i += 50) {
        const part = uris.slice(i, i + 50);
        try { await lib.add({ uris: part }); }
        catch {
          const r = await R.spotifyFetch(`${API}/me/tracks?ids=${part.map(idOf).join(",")}`, { method: "PUT" });
          if (!r.ok) throw new Error("не удалось добавить в Любимые: " + r.status);
        }
      }
    };

    // ---------- Панель ----------
    ctx.css(`
.raf-imp { display: grid; gap: 14px; }
.raf-imp textarea { width: 100%; min-height: 150px; resize: vertical; box-sizing: border-box; padding: 12px 14px; border-radius: 12px; border: 1px solid rgba(255,255,255,.12);
  background: rgba(0,0,0,.25); color: #fff; font: 13px/1.5 var(--raf-font); outline: none; }
.raf-imp textarea:focus, .raf-imp .raf-input:focus { border-color: var(--raf-accent, #a78bfa); }
.raf-imp-list { display: grid; gap: 2px; max-height: 360px; overflow-y: auto; padding-right: 4px; }
.raf-imp-row { display: grid; grid-template-columns: 22px 1fr 1fr; gap: 10px; align-items: center; padding: 6px 8px; border-radius: 8px; font: 13px var(--raf-font); }
.raf-imp-row:nth-child(odd) { background: rgba(255,255,255,.03); }
.raf-imp-row .src { color: rgba(255,255,255,.6); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.raf-imp-row .dst { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.raf-imp-row.is-miss .dst { color: #ffb4b4; }
.raf-imp-row.is-wait .dst { color: rgba(255,255,255,.35); }
.raf-imp-bar { height: 4px; border-radius: 4px; background: rgba(255,255,255,.1); overflow: hidden; }
.raf-imp-bar i { display: block; height: 100%; width: 0; background: var(--raf-accent, #a78bfa); transition: width .2s; }
.raf-imp-sum { font: 600 13px var(--raf-font); }
`);

    let job = null;   // { name, items: [{title, artist, match, keep}], done, running }

    this.panel = () => {
      const root = h("div", { class: "raf-imp" });
      const render = () => root.replaceChildren(...(job ? resultView() : inputView()));

      const inputView = () => {
        const ta = h("textarea", { placeholder: "Ссылка на плейлист или альбом Яндекс Музыки\n\nили список треков, по одному в строке:\nMiyaGi — Minor\nMACAN - IVL\nScally Milano — Эмоции" });
        const file = h("input", { type: "file", accept: ".txt,.csv,.m3u,.m3u8", style: { display: "none" } });
        file.addEventListener("change", async () => { const f = file.files[0]; if (f) ta.value = await f.text(); });
        const err = h("div", { class: "raf-setting-hint" });
        const go = async () => {
          const v = ta.value.trim();
          if (!v) return;
          err.textContent = "Загружаю…";
          try {
            let src;
            if (yandexApi(v)) src = await loadYandex(v);
            else if (/^https?:\/\//.test(v)) throw new Error("из этого сервиса по ссылке не перенести: откройте плейлист, скопируйте список треков и вставьте сюда текстом");
            else src = { name: "Перенесённый плейлист", items: parseText(v) };
            if (!src.items.length) throw new Error("не нашёл ни одного трека");
            job = { name: src.name, items: src.items.map((x) => ({ ...x, match: undefined, keep: true })), done: 0, running: true };
            render();
            runSearch();
          } catch (e) { err.textContent = "Не получилось: " + e.message; }
        };
        return [
          h("div", { class: "raf-setting-hint" }, "Яндекс Музыка: вставьте ссылку на открытый плейлист или альбом. VK, Apple Music, YouTube Music и другие: откройте плейлист, скопируйте названия треков и вставьте списком (или загрузите .txt / .csv / .m3u)."),
          ta,
          h("div", { class: "raf-row" },
            ui.button("Найти в Spotify", go, { kind: "primary", iconName: "search" }),
            ui.button("Загрузить файл", () => file.click(), { iconName: "import" }), file),
          err,
        ];
      };

      const resultView = () => {
        const bar = h("i");
        const sum = h("div", { class: "raf-imp-sum" });
        const list = h("div", { class: "raf-imp-list" });
        const name = h("input", { type: "text", class: "raf-input", value: job.name, style: { flex: "1" } });
        const rows = job.items.map((it) => {
          const cb = h("input", { type: "checkbox" });
          cb.checked = it.keep;
          cb.addEventListener("change", () => { it.keep = cb.checked; paint(it); });
          const dst = h("div", { class: "dst" });
          const row = h("div", { class: "raf-imp-row" }, cb, h("div", { class: "src", title: `${it.artist} — ${it.title}` }, (it.artist ? it.artist + " — " : "") + it.title), dst);
          row._p = () => {
            row.className = "raf-imp-row" + (it.match === undefined ? " is-wait" : it.match ? "" : " is-miss");
            dst.textContent = it.match === undefined ? "ищу…" : it.match ? `${it.match.artist} — ${it.match.name}` : "не найдено";
            cb.disabled = !it.match;
          };
          return row;
        });
        list.append(...rows);
        const actions = h("div", { class: "raf-row" });
        const paint = (it) => {
          // Обновляем только строку, которая изменилась: список бывает на тысячу песен
          if (it) { const r = rows[job.items.indexOf(it)]; if (r) r._p(); } else rows.forEach((r) => r._p());
          const found = job.items.filter((x) => x.match).length, chosen = job.items.filter((x) => x.match && x.keep).length;
          bar.style.width = (job.done / job.items.length) * 100 + "%";
          sum.textContent = job.running ? `Ищу: ${job.done} из ${job.items.length}…` : `Найдено ${found} из ${job.items.length}, выбрано ${chosen}`;
          actions.querySelectorAll("button:not(.is-cancel)").forEach((b) => (b.disabled = job.running || !chosen || !!job.saving));
        };
        const cancel = ui.button("Отмена", () => { if (job && job.saving) return; job = null; render(); });
        cancel.classList.add("is-cancel");
        const uris = () => job.items.filter((x) => x.match && x.keep).map((x) => x.match.uri);
        actions.append(
          ui.button("Создать плейлист", async () => {
            job.saving = true; paint();
            try { const uri = await createPlaylist(name.value.trim() || job.name, uris()); R.toast(`Плейлист «${name.value}» создан: ${uris().length} треков`); job = null; render(); R.navigate && R.navigate(uri); }
            catch (e) { R.toast("Не получилось: " + e.message, { ms: 4000 }); job.saving = false; paint(); }
          }, { kind: "primary", iconName: "plus" }),
          ui.button("Добавить в Любимые", async () => {
            job.saving = true; paint();
            try { await addToLiked(uris()); R.toast(`В Любимые добавлено ${uris().length}`); job = null; render(); }
            catch (e) { R.toast("Не получилось: " + e.message, { ms: 4000 }); job.saving = false; paint(); }
          }, { iconName: "heart" }),
          cancel);
        job.paint = paint;
        paint();
        return [h("div", { class: "raf-row" }, name), h("div", { class: "raf-imp-bar" }, bar), sum, list, actions];
      };

      render();
      return root;
    };

    // Ищем по 4 трека параллельно; панель можно закрыть — поиск продолжится
    const runSearch = async () => {
      const j = job;
      let i = 0;
      const worker = async () => {
        while (job === j && i < j.items.length) {
          const it = j.items[i++];
          try { it.match = await search(it); } catch (e) { it.match = null; warn("импорт: поиск", e.message); }
          j.done++;
          if (job === j && j.paint) j.paint(it);
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
      j.running = false;
      if (job === j && j.paint) j.paint();
    };

    if (DEV) R.devTests.import = async () => {
      const res = {};
      res.parse = parseText("1. MiyaGi — Minor 3:12\nMACAN - IVL\nЭмоции by Scally Milano\nDoja Cat").map((x) => x.artist + "|" + x.title);
      try { res.search = await search({ artist: "MiyaGi", title: "Minor" }); } catch (e) { res.search = "ERR " + e.message; }
      try { res.yandex = await loadYandex("https://music.yandex.ru/album/9944406"); res.yandex = res.yandex.name + ": " + res.yandex.items.length; } catch (e) { res.yandex = "ERR " + e.message; }
      const rl = R.svc("RootlistAPI"), pl = R.svc("PlaylistAPI");
      res.gql = { searchTracks: !!(await R.gqlDefAsync("searchTracks")), searchDesktop: !!(await R.gqlDefAsync("searchDesktop")) };
      res.api = { createPlaylist: rl ? typeof rl.createPlaylist : "нет", add: pl ? typeof pl.add : "нет", libAdd: R.svc("LibraryAPI") ? typeof R.svc("LibraryAPI").add : "нет" };
      return res;
    };
  },
});
