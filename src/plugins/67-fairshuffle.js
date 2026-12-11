// Честное перемешивание: каждая песня ровно один раз, в настоящем случайном порядке.
// Обычный shuffle Spotify подсовывает одни и те же треки чаще других.

plugins.define({
  id: "fairshuffle",
  name: "Честное перемешивание",
  category: "sound",
  icon: "dice",
  description: "Перемешивает плейлист так, что каждая песня прозвучит ровно один раз. Кнопка с кубиком находится в шапке плейлиста.",
  settings: [
    { key: "spread", type: "toggle", label: "Не ставить одного исполнителя подряд", default: true },
  ],

  start(ctx) {
    ctx.css(`.raf-fair { display: inline-grid; place-items: center; width: 48px; height: 48px; padding: 0; border: 0; border-radius: 50%; background: none; color: var(--text-subdued, #b3b3b3); cursor: pointer; flex: none; }
.raf-fair:hover { color: var(--text-base, #fff); transform: scale(1.05); }
.raf-fair.is-busy { animation: raf-fair 0.7s linear infinite; }
@keyframes raf-fair { to { transform: rotate(360deg); } }`);

    const MAX = 500;   // столько песен ставим в очередь
    const path = () => { try { return R.platform.getHistory().location.pathname; } catch { return location.pathname; } };
    const source = () => {
      const p = path(), m = /^\/playlist\/(\w+)/.exec(p);
      return m ? { uri: "spotify:playlist:" + m[1] } : p.startsWith("/collection/tracks") ? { liked: true } : null;
    };

    const load = async (src) => {
      const out = [];
      for (let offset = 0; offset < 10000;) {
        const r = src.liked ? await R.svc("LibraryAPI").getTracks({ limit: 500, offset }) : await R.svc("PlaylistAPI").getContents(src.uri, { limit: 500, offset });
        const items = (r && r.items) || [];
        out.push(...items);
        offset += items.length;
        const total = Number(r && (r.totalLength ?? r.unfilteredTotalLength)) || 0;
        if (!items.length || offset >= total) break;
      }
      const seen = new Set();
      return out.filter((t) => t && t.uri && t.uri.startsWith("spotify:track:") && t.isPlayable !== false && !seen.has(t.uri) && seen.add(t.uri));
    };
    const rnd = (n) => { const a = new Uint32Array(1); const lim = Math.floor(0x100000000 / n) * n; do crypto.getRandomValues(a); while (a[0] >= lim); return a[0] % n; };
    const shuffle = (list) => {
      const a = [...list];
      for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
      if (!ctx.get("spread")) return a;
      // Соседа с тем же исполнителем меняем на ближайшего другого
      const who = (t) => (t.artists && t.artists[0] && (t.artists[0].uri || t.artists[0].name)) || "";
      for (let i = 1; i < a.length; i++) {
        if (!who(a[i]) || who(a[i]) !== who(a[i - 1])) continue;
        const j = a.findIndex((t, k) => k > i && who(t) !== who(a[i - 1]));
        if (j < 0) break;
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    };

    let busy = false;
    const run = async () => {
      const src = source();
      if (busy || !src) return;
      busy = true;
      btn.classList.add("is-busy");
      try {
        const tracks = shuffle(await load(src));
        if (!tracks.length) throw new Error("нет доступных песен");
        const part = tracks.slice(0, MAX);
        player.switching = true;
        try { await player.api.clearQueue(); } catch {}
        player.claimQueue(part[0].uri, part.map((t) => t.uri));
        await player.api.play({ uri: part[0].uri }, {}, {});
        for (let k = 0; k < 30 && !(player.item() && player.item().uri === part[0].uri); k++) await sleep(100);
        for (let i = 1; i < part.length; i += 100) await player.api.addToQueue(part.slice(i, i + 100).map((t) => ({ uri: t.uri })));
        R.toast(tracks.length > MAX ? `Перемешал ${tracks.length} песен, первые ${MAX} уже в очереди` : `Перемешал, песен: ${tracks.length}`);
      } catch (e) { R.toast("Не получилось перемешать: " + e.message, { kind: "err" }); }
      finally { busy = false; player.switching = false; btn.classList.remove("is-busy"); }
    };
    const btn = h("button", { class: "raf-fair", title: "Честно перемешать", "aria-label": "Честно перемешать", onClick: run }, icon("dice", 28));
    // Своё место — сразу после родной кнопки перемешивания
    ctx.watch('[data-testid="action-bar-row"]', (bar) => {
      if (!source()) { btn.remove(); return; }
      const slot = bar.querySelector('[data-testid="action-bar-row-actions"]') || bar;
      const sh = [...slot.querySelectorAll("button")].find((b) => /shuffle|перемеш/i.test(b.getAttribute("aria-label") || "") && b !== btn);
      if (sh) { if (sh.nextElementSibling !== btn) sh.after(btn); }
      else if (btn.parentElement !== slot) slot.append(btn);
    });
    ctx.onStop(() => btn.remove());

    if (DEV) R.devTests.fairshuffle = async () => {
      const r = await R.svc("RootlistAPI").getContents({ flatten: true });
      const pl = (r.items || []).find((x) => x.type === "playlist" && x.isOwnedBySelf);
      const tr = pl ? await load({ uri: pl.uri }) : [];
      const liked = await load({ liked: true });
      return { playlist: tr.length, liked: liked.length, mixed: new Set(shuffle(tr).map((t) => t.uri)).size, btn: btn.isConnected, path: path() };
    };
  },
});
