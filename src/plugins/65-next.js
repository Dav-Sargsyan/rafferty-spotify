// Что дальше: карточка следующего трека. Появляется под конец песни и при наведении на кнопку «Следующий».

plugins.define({
  id: "next",
  name: "Что дальше",
  category: "tools",
  icon: "skip",
  description: "Перед концом песни показывает, что заиграет дальше, и позволяет убрать этот трек. Наведите на кнопку «Следующий», чтобы узнать, сколько музыки осталось в очереди.",
  settings: [
    { key: "auto", type: "toggle", label: "Показывать перед концом песни", default: true },
    { key: "lead", type: "slider", label: "За сколько секунд", min: 5, max: 30, step: 1, default: 12, format: (v) => v + " с" },
  ],

  start(ctx) {
    ctx.css(`
.raf-nextcard { position: fixed; z-index: 8500; display: flex; align-items: center; gap: 12px; max-width: 360px; padding: 10px 14px 10px 10px; border-radius: 10px;
  background: var(--background-elevated-base, #1f1f1f); color: var(--text-base, #fff); box-shadow: 0 14px 40px rgba(0,0,0,.5); font: 500 13px/1.3 var(--raf-font);
  opacity: 0; transform: translateY(6px); pointer-events: none; transition: opacity .18s, transform .18s; }
.raf-nextcard.is-on { opacity: 1; transform: none; pointer-events: auto; }
.raf-nextcard img { width: 48px; height: 48px; border-radius: 4px; object-fit: cover; flex: none; background: rgba(127,127,127,.2); }
.raf-nextcard > div { min-width: 0; flex: 1; }
.raf-nextcard b { display: block; font-weight: 700; font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.raf-nextcard span { display: block; color: var(--text-subdued, #b3b3b3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.raf-nextcard button { flex: none; display: grid; place-items: center; width: 32px; height: 32px; border: 0; border-radius: 50%; background: none; color: var(--text-subdued, #b3b3b3); cursor: pointer; }
.raf-nextcard button:hover { color: var(--text-base, #fff); background: rgba(127,127,127,.2); }`);

    const NEXT = '[data-testid="control-button-skip-forward"]';
    let card = null, timer = 0, hideT = 0, hoverT = 0;

    const ms = (it) => Number(it && it.duration && it.duration.milliseconds) || 0;
    const span = (t) => {
      const m = Math.round(t / 60000);
      return m >= 60 ? `${Math.floor(m / 60)} ч ${m % 60} мин` : `${Math.max(1, m)} мин`;
    };
    const plural = (n) => { const a = n % 10, b = n % 100; return a === 1 && b !== 11 ? "трек" : a >= 2 && a <= 4 && (b < 12 || b > 14) ? "трека" : "треков"; };

    const hide = () => { clearTimeout(hideT); if (!card) return; const c = card; card = null; c.classList.remove("is-on"); setTimeout(() => c.remove(), 200); };
    const hideSoon = (t = 300) => { clearTimeout(hideT); hideT = setTimeout(hide, t); };

    const show = async (withQueue) => {
      let q = null;
      try { q = await player.api.getQueue(); } catch {}
      const list = q ? [...(q.queued || []), ...(q.nextUp || [])] : (player.state && player.state.nextItems) || [];
      const real = list.filter((x) => x && x.uri && x.uri.startsWith("spotify:track:"));
      const nx = real[0] || (player.state && player.state.nextItems && player.state.nextItems[0]);
      if (!nx || !nx.uri || player.isAd({ item: nx })) return;
      hide();
      const left = Math.max(0, player.duration() - player.position()) + real.reduce((s, x) => s + ms(x), 0);
      const el = h("div", { class: "raf-nextcard", role: "status" },
        h("img", { src: R.imageUrl(nx, "small") || "", alt: "" }),
        h("div", null, h("b", null, "Дальше: " + (nx.name || "")), h("span", null, player.artists(nx)),
          withQueue && real.length ? h("span", null, `Ещё ${real.length} ${plural(real.length)}, ${span(left)}`) : null),
        h("button", { title: "Убрать из очереди", "aria-label": "Убрать из очереди", onClick: async () => {
          try { await player.api.removeFromQueue([{ uri: nx.uri, uid: nx.uid }]); R.toast(`Убрал «${nx.name}» из очереди`); }
          catch (e) { R.toast("Не получилось убрать: " + e.message, { kind: "err" }); }
          hide();
        } }, icon("close", 16)));
      el.addEventListener("pointerenter", () => clearTimeout(hideT));
      el.addEventListener("pointerleave", () => hideSoon());
      document.body.append(el);
      const btn = document.querySelector(NEXT);
      const r = btn && btn.getBoundingClientRect();
      const er = el.getBoundingClientRect();
      const x = r && r.width ? r.left + r.width / 2 - er.width / 2 : innerWidth / 2 - er.width / 2;
      const y = r && r.width ? r.top - er.height - 14 : innerHeight - er.height - 110;
      el.style.left = clamp(x, 8, innerWidth - er.width - 8) + "px";
      el.style.top = y + "px";
      card = el;
      requestAnimationFrame(() => el.classList.add("is-on"));
    };

    // Перед концом песни: один таймер, пересчитывается при паузе и перемотке
    let shownFor = null;
    const plan = () => {
      clearTimeout(timer);
      const s = player.state;
      if (!ctx.get("auto") || !s || !s.item || s.isPaused || Number(s.repeat) === 2 || player.isAd(s)) return;
      const left = (player.duration() - player.position()) / (s.speed || 1);
      const wait = left - ctx.get("lead") * 1000;
      if (left < 2500) return;
      timer = setTimeout(async () => {
        if (shownFor === s.item.uri || document.hidden) return;
        shownFor = s.item.uri;
        await show(false);
        hideSoon(7000);
      }, Math.max(0, wait));
    };
    ctx.on(player, "update", plan);
    ctx.on(player, "songchange", () => { shownFor = null; hide(); });
    ctx.onSetting("auto", plan);
    ctx.onSetting("lead", plan);
    plan();

    ctx.listen(document, "pointerover", (e) => {
      const on = e.target.closest && e.target.closest(NEXT);
      if (on) { clearTimeout(hideT); if (!card && !hoverT) hoverT = setTimeout(async () => {
          hoverT = 0;
          await show(true);
          const btn = document.querySelector(NEXT);
          if (card && !(btn && btn.matches(":hover")) && !card.matches(":hover")) hideSoon();   // мышь уже ушла
        }, 350); }
      else { clearTimeout(hoverT); hoverT = 0; if (card && !card.contains(e.target) && e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest(NEXT)) hideSoon(); }
    });
    ctx.onStop(() => { clearTimeout(timer); clearTimeout(hoverT); hide(); });

    if (DEV) R.devTests.next = async () => { await show(true); const t = card && card.textContent; hide(); return { text: t }; };
  },
});
