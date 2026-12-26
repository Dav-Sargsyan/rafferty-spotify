// Управление из игры: клавиши работают, даже когда Spotify свёрнут.
// Их ловит аудиомодуль (RegisterHotKey) и передаёт сюда, а сверху экрана пишет, что сделано.

// ---------- Клавиши Windows: названия и кнопка для выбора ----------
const KEY_NAMES = { 8: "Backspace", 9: "Tab", 13: "Enter", 19: "Pause", 32: "Пробел", 33: "PageUp", 34: "PageDown", 35: "End", 36: "Home", 37: "←", 38: "↑", 39: "→", 40: "↓", 45: "Insert", 46: "Delete", 106: "Num *", 107: "Num +", 109: "Num −", 110: "Num .", 111: "Num /", 145: "ScrollLock", 186: ";", 187: "=", 188: ",", 189: "−", 190: ".", 191: "/", 192: "`", 219: "[", 220: "\\", 221: "]", 222: "'" };
const keyName = (vk) => KEY_NAMES[vk] || (vk >= 112 && vk <= 135 ? "F" + (vk - 111) : vk >= 96 && vk <= 105 ? "Num " + (vk - 96) : (vk >= 48 && vk <= 57) || (vk >= 65 && vk <= 90) ? String.fromCharCode(vk) : "Клавиша " + vk);
const keyLabel = (c) => (c ? [c[0] & 2 && "Ctrl", c[0] & 1 && "Alt", c[0] & 4 && "Shift", keyName(c[1])].filter(Boolean).join(" + ") : "Не задано");
// Без Ctrl и Alt можно только то, чем не печатают
const keyAlone = (vk) => (vk >= 112 && vk <= 135) || (vk >= 96 && vk <= 111) || [19, 33, 34, 35, 36, 45, 145].includes(vk);
// Кнопка, которая ловит новое сочетание. get() — текущее, set(сочетание) — новое, reset() — вернуть обычное
const keyButton = (get, set, reset) => {
  const el = h("button", { class: "raf-kbd", title: "Нажмите, чтобы задать клавишу" });
  let off = null;
  const stop = () => { if (off) window.removeEventListener("keydown", off, true); off = null; R.hotkeyPaused = false; };
  const show = () => { stop(); el.classList.remove("is-listening"); el.textContent = keyLabel(get()); };
  el.addEventListener("click", () => {
    stop(); el.textContent = "Нажмите клавишу…"; el.classList.add("is-listening"); R.hotkeyPaused = true;
    off = (e) => {
      if (!el.isConnected) return stop();
      e.preventDefault(); e.stopPropagation();
      if (e.key === "Escape") return show();
      const mods = (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.shiftKey ? 4 : 0);
      if (e.key === "Backspace" && !mods) { reset(); set(undefined); return show(); }
      if ([16, 17, 18, 20, 91, 92, 144].includes(e.keyCode) || !e.keyCode || e.keyCode > 254) return;
      if (!(mods & 3) && !keyAlone(e.keyCode)) { el.textContent = "Добавьте Ctrl или Alt"; return; }
      set([mods, e.keyCode]); show();
    };
    window.addEventListener("keydown", off, true);
  });
  show();
  return { el, show };
};

const KEY_ACTIONS = [
  ["like", "В любимые", [3, 75]],
  ["trash", "Больше не играть", [3, 68]],
  ["play", "Пауза и продолжить", [3, 80]],
  ["next", "Следующая песня", [3, 39]],
  ["prev", "Предыдущая песня", [3, 37]],
  ["volup", "Громче", [3, 33]],
  ["voldown", "Тише", [3, 34]],
  ["overlay", "Текст поверх окон", null],
];

plugins.define({
  id: "keys",
  name: "Управление из игры",
  category: "tools",
  icon: "keyboard",
  enabledByDefault: false,
  tags: ["клавиши", "игра", "громкость", "лайк"],
  description: "Лайк, корзина, следующая песня и громкость с клавиатуры, даже когда Spotify свёрнут или вы в игре. Клавиши выбираете сами.",
  settings: [{ key: "flash", type: "toggle", label: "Писать сверху экрана, что сделано", default: true }],

  start(ctx) {
    const label = keyLabel, alone = keyAlone;
    const combos = () => { const own = ctx.get("combos") || {}; return Object.fromEntries(KEY_ACTIONS.map(([id, , d]) => [id, id in own ? own[id] : d])); };
    const st = { online: null, busy: [] };
    let paint = () => {};

    const send = async () => {
      const set = Object.entries(combos()).filter(([, c]) => c).map(([id, c]) => `${id}:${c[0]}:${c[1]}`).join(";");
      const j = await link.quiet("/keys?set=" + encodeURIComponent(set));
      st.online = !!(j && typeof j.busy === "string"); st.busy = st.online && j.busy ? j.busy.split(",") : [];
      // Клавишу держит другая программа: молча это выглядит как поломка
      const taken = st.busy.join();
      if (taken && taken !== ctx.get("told")) R.toast(`Занято другой программой: ${st.busy.map((id) => { const a = KEY_ACTIONS.find((x) => x[0] === id); return `${label(combos()[id])} (${a ? a[1].toLowerCase() : id})`; }).join(", ")}. Задайте другую клавишу в «Управлении из игры»`, { kind: "err", ms: 9000 });
      if (taken !== (ctx.get("told") || "")) ctx.set("told", taken);
      paint();
    };
    const say = (t) => { if (ctx.get("flash")) link.quiet("/flash?t=" + encodeURIComponent(t)); };
    const volume = async (d) => {
      const pb = R.svc("PlaybackAPI"), v = clamp(Math.round((Number(await pb.getVolume()) + d) * 20) / 20, 0, 1);
      await pb.setVolume(v); say(`Громкость ${Math.round(v * 100)}%`);
    };
    const DO = {
      like: async () => {
        const it = player.item(), api = R.svc("LibraryAPI");
        if (!it || player.isAd(player.state)) return;
        const r = await api.contains(it.uri), has = Array.isArray(r) ? r[0] : r;
        if (has) await api.remove({ uris: [it.uri] }); else await api.add({ uris: [it.uri] });
        say(has ? `Убрано из любимых: ${it.name}` : `В любимых: ${it.name}`);
      },
      trash: () => { const it = player.item(); if (!it) return; if (!R.trash) return say("Включите плагин «Корзина и автопропуск»"); R.trash.banTrack(it); say(`Больше не сыграет: ${it.name}`); },
      play: () => { const p = player.state && player.state.isPaused; player.toggle(); say(p ? "Играет" : "Пауза"); },
      next: () => { want = true; player.next(); },
      prev: () => { want = true; player.prev(); },
      volup: () => volume(0.05),
      voldown: () => volume(-0.05),
      overlay: () => (R.overlay ? say(R.overlay.toggle() ? "Текст включён" : "Текст скрыт") : say("Включите плагин «Текст поверх окон»")),
    };
    let want = false;
    ctx.on(player, "songchange", (s) => { if (want && s.item) { want = false; say(`${s.item.name} — ${player.artists(s.item)}`); } });
    ctx.onStop(link.listen(async (e) => {
      if (e === "online") return send();
      const a = /^key:(\w+)$/.exec(e);
      if (a && DO[a[1]]) try { await DO[a[1]](); } catch (err) { warn("клавиша " + a[1], err); say("Не получилось: " + (err.message || err)); }
    }));
    ctx.onStop(() => link.quiet("/keys?set="));

    this.panel = () => {
      const box = h("div", { class: "raf-keys" }), note = h("p", { class: "raf-muted" });
      let off = null;
      const stop = () => { if (off) window.removeEventListener("keydown", off, true); off = null; R.hotkeyPaused = false; };
      const setKey = (id, c) => {
        const own = { ...(ctx.get("combos") || {}), [id]: c };
        if (c) for (const [k, v] of Object.entries(combos())) if (k !== id && v && v[0] === c[0] && v[1] === c[1]) own[k] = null;
        ctx.set("combos", own); send();
      };
      paint = () => {
        stop();
        const cur = combos();
        box.replaceChildren(...KEY_ACTIONS.map(([id, text]) => {
          const btn = h("button", { class: "raf-kbd" + (cur[id] ? "" : " is-off"), title: "Нажмите, чтобы задать клавишу" }, label(cur[id]));
          btn.addEventListener("click", () => {
            stop(); btn.textContent = "Нажмите клавишу…"; btn.classList.add("is-listening"); R.hotkeyPaused = true;
            off = (e) => {
              if (!box.isConnected) return stop();
              e.preventDefault(); e.stopPropagation();
              if (e.key === "Escape") return paint();
              const mods = (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.shiftKey ? 4 : 0);
              if (e.key === "Backspace" && !mods) { setKey(id, null); return paint(); }
              if ([16, 17, 18, 20, 91, 92, 144].includes(e.keyCode) || !e.keyCode || e.keyCode > 254) return;
              if (!(mods & 3) && !alone(e.keyCode)) { btn.textContent = "Добавьте Ctrl или Alt"; return; }
              setKey(id, [mods, e.keyCode]); paint();
            };
            window.addEventListener("keydown", off, true);
          });
          return h("div", { class: "raf-keyrow" }, h("span", null, text, st.busy.includes(id) && cur[id] ? h("small", { class: "raf-busy" }, "занято другой программой") : null), btn);
        }));
        note.textContent = st.online === false ? "Звуковой модуль Rafferty не отвечает, а клавиши ловит он. Перезапустите Spotify или переустановите Rafferty."
          : "Нажмите на сочетание и задайте своё. Backspace убирает клавишу, Esc отменяет.";
      };
      paint();
      return h("div", { class: "raf-stack" }, h("div", { class: "raf-group" }, box), note, h("div", { class: "raf-row" }, ui.button("Вернуть стандартные", () => { ctx.set("combos", {}); send(); })));
    };
    ctx.onStop(() => { this.panel = null; paint = () => {}; R.hotkeyPaused = false; });
    if (DEV) R.devTests.keys = async () => { await send(); return st; };
  },
});
