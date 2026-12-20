// Корзина и автопропуск: треки и исполнители, которые вы больше не хотите слышать,
// плюс правила (explicit, ремиксы, live, sped up, короткие). Проверка — на смене трека, без опроса.

plugins.define({
  id: "trash",
  name: "Корзина и автопропуск",
  category: "sound",
  icon: "trash",
  tags: ["пропуск", "skip", "бан", "explicit"],
  description: "Пропускает скрытые вами треки и исполнителей в плейлистах, радио и миксах. По правилам может пропускать и ремиксы, концертные записи, ускоренные версии и слишком короткие треки.",
  settings: [
    { key: "explicit", type: "toggle", label: "Пропускать explicit (18+)", default: false },
    { key: "remix", type: "toggle", label: "Пропускать ремиксы", default: false },
    { key: "live", type: "toggle", label: "Пропускать live-версии", default: false },
    { key: "speed", type: "toggle", label: "Пропускать sped up / slowed / nightcore", default: false },
    { key: "minSec", type: "slider", label: "Пропускать короче", min: 0, max: 120, step: 10, default: 0, format: (v) => (v ? v + " с" : "выкл") },
    { key: "words", type: "text", label: "Слова в названии", default: "", placeholder: "через запятую: acoustic, karaoke", hint: "Трек с любым из этих слов в названии пропускается" },
    { key: "toast", type: "toggle", label: "Сообщать о пропуске", default: true },
  ],

  start(ctx) {
    const tracks = () => ctx.get("tracks") || [];
    const artists = () => ctx.get("artists") || [];
    const save = (k, v) => { ctx.set(k, v); listeners.forEach((f) => f()); };
    const listeners = new Set();

    const reason = (item) => {
      if (!item || !item.uri || player.isAd({ item })) return null;
      if (tracks().some((t) => t.uri === item.uri)) return "трек в корзине";
      const banned = (item.artists || []).find((a) => artists().some((b) => b.uri === a.uri));
      if (banned) return `исполнитель ${banned.name} в корзине`;
      const name = (item.name || "").toLowerCase();
      const md = item.metadata || {};
      if (ctx.get("explicit") && (item.isExplicit || md.is_explicit === "true")) return "explicit";
      if (ctx.get("remix") && /\bremix\b|\bремикс/.test(name)) return "ремикс";
      if (ctx.get("live") && /[(\[-]\s*live\b|\blive (at|from|in)\b|\(живое/.test(name)) return "live";
      if (ctx.get("speed") && /sped ?up|slowed|nightcore|speed ?up|ускоренн|замедленн/.test(name)) return "sped up / slowed";
      const min = ctx.get("minSec");
      if (min && player.duration() && player.duration() < min * 1000) return `короче ${min} с`;
      const words = (ctx.get("words") || "").toLowerCase().split(",").map((w) => w.trim()).filter(Boolean);
      const w = words.find((x) => name.includes(x));
      if (w) return `в названии «${w}»`;
      return null;
    };

    let skipping = null;
    const check = () => {
      const item = player.item();
      const why = reason(item);
      // На паузе не переключаем: пропуск сам включил бы музыку (например, при запуске Spotify)
      if (player.state && player.state.isPaused) return;
      if (!why || skipping === item.uri) return;
      skipping = item.uri;
      player.next();
      if (ctx.get("toast")) R.toast(`Пропущено: ${item.name} — ${why}`, { ms: 2200 });
    };
    ctx.on(player, "songchange", () => { skipping = null; check(); });
    ctx.on(player, "playpause", check);

    const banTrack = (item = player.item()) => {
      if (!item || !item.uri) return;
      if (!tracks().some((t) => t.uri === item.uri)) save("tracks", [...tracks(), { uri: item.uri, name: item.name, artist: player.artists(item) }]);
      R.toast(`«${item.name}» в корзине`);
      if (player.item() && player.item().uri === item.uri) player.next();
    };
    const banArtist = (a) => {
      if (!a || !a.uri) return;
      if (!artists().some((x) => x.uri === a.uri)) save("artists", [...artists(), { uri: a.uri, name: a.name }]);
      R.toast(`${a.name}: исполнитель в корзине`);
      const now = player.item();
      if (now && (now.artists || []).some((x) => x.uri === a.uri)) player.next();
    };

    // Кнопка у плеера
    const btn = h("button", { class: "raf-np-btn", "aria-label": "Корзина", title: "Больше не играть (Ctrl+Shift+D)" }, icon("trash", 16));
    btn.addEventListener("click", () => {
      const item = player.item();
      if (!item) return;
      ui.popover(btn, h("div", { class: "raf-pop-menu" },
        h("div", { class: "raf-pop-title" }, "Больше не играть"),
        ui.button(`Трек «${item.name}»`, () => { ui.closePopover(); banTrack(item); }, { iconName: "trash" }),
        (item.artists || []).map((a) => ui.button(`Исполнителя ${a.name}`, () => { ui.closePopover(); banArtist(a); }, { iconName: "eyeoff" }))));
    });
    // Левая часть плеера, рядом с названием трека и кнопкой «Добавить в любимые».
    // data-testid у этого блока в разных версиях Spotify разный, поэтому ищем от названия трека.
    btn.classList.add("raf-trash-btn");
    const TITLE = '[data-testid="context-item-info-title"], [data-testid="context-item-link"]';
    const leftColumn = () => {
      const title = document.querySelector(TITLE);
      const controls = document.querySelector('[data-testid="player-controls"], [data-testid="control-button-playpause"]');
      if (!title || !controls) return null;
      let col = title;
      while (col.parentElement && !col.parentElement.contains(controls)) col = col.parentElement;
      return col.parentElement ? col : null;
    };
    let alive = true;
    const mount = () => {
      if (!alive) return;
      const col = leftColumn();
      if (!col) return;
      const add = col.querySelector('[data-testid="add-button"], button[aria-checked], button[aria-label*="Liked" i], button[aria-label*="любим" i], button[aria-label*="медиатек" i]');
      if (add) { if (add.nextElementSibling !== btn) add.after(btn); return; }
      const title = col.querySelector(TITLE);
      // Нет кнопки «Добавить»: ставим справа от блока с названием
      let info = title;
      while (info.parentElement && info.parentElement !== col && info.parentElement.children.length < 2) info = info.parentElement;
      if (info.nextElementSibling !== btn) info.after(btn);
    };
    ctx.watch(TITLE, () => mount());
    ctx.on(player, "songchange", () => setTimeout(mount, 300));
    ctx.onStop(() => { alive = false; btn.remove(); ui.closePopover(); });
    R.trash = { banTrack };
    ctx.onStop(() => { delete R.trash; });
    ctx.hotkey("ctrl+shift+d", () => banTrack(), "Текущий трек в корзину");

    // Панель в карточке: что в корзине
    this.panel = () => {
      const box = h("div", { class: "raf-section" });
      const paint = () => {
        const t = tracks(), a = artists();
        const row = (label, onRemove) => h("div", { class: "raf-listrow" }, h("span", null, label), ui.button("Вернуть", onRemove));
        box.replaceChildren(
          h("div", { class: "raf-setting-label" }, `В корзине треков: ${t.length}, исполнителей: ${a.length}`),
          ...a.map((x) => row("👤 " + x.name, () => save("artists", artists().filter((y) => y.uri !== x.uri)))),
          ...t.map((x) => row(`♪ ${x.name} — ${x.artist}`, () => save("tracks", tracks().filter((y) => y.uri !== x.uri)))));
      };
      listeners.clear();
      listeners.add(paint);
      paint();
      return box;
    };
    ctx.onStop(() => { this.panel = null; });

    check();
    if (DEV) R.devTests.trash = async () => {
      const w = leftColumn();
      return { mounted: btn.isConnected, parent: btn.parentElement && (btn.parentElement.getAttribute("data-testid") || btn.parentElement.className), widget: !!w,
        widgetButtons: w ? [...w.querySelectorAll("button")].map((b) => (b.getAttribute("data-testid") || "") + "|" + (b.getAttribute("aria-label") || "")) : null,
        widgetKids: w ? [...w.children].map((c) => c.tagName + "." + (c.getAttribute("data-testid") || "")) : null, rulesOnCurrent: reason(player.item()) };
    };
  },
});
