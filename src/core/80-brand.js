// Логотип «rafferty» в верхней панели, справа от стрелок «назад/вперёд».
// Не вставляется внутрь дерева React: это отдельный слой поверх, привязанный к
// координатам кнопки «вперёд». Поэтому перерисовки Spotify его не ломают.

const brand = (R.brand = { el: null });

function findForwardButton() {
  return (
    document.querySelector('[data-testid="top-bar-forward-button"]') ||
    [...document.querySelectorAll("button[aria-label]")].find((b) => {
      const l = b.getAttribute("aria-label").toLowerCase();
      return (l.includes("вперёд") || l.includes("вперед") || l.includes("forward")) && b.getBoundingClientRect().top < 80;
    }) ||
    null
  );
}

// Левый край ближайшего элемента верхней панели в промежутке (from, to) по горизонтали
function topBarObstacle(from, to) {
  let min = to;
  for (const e of document.querySelectorAll("button, a, input, form, [role='search']")) {
    if (e.closest("#raf-brand, #raf-hub, .raf-lyrics")) continue;
    const r = e.getBoundingClientRect();
    if (!r.width || r.top > 64 || r.bottom < 4) continue;
    if (r.right > from && r.left < min) min = Math.max(from, r.left);
  }
  return min;
}

brand.place = () => {
  const el = brand.el;
  if (!el) return;
  const fwd = findForwardButton();
  const r = fwd && fwd.getBoundingClientRect();
  if (!r || !r.width) {
    el.style.left = "112px";
    el.style.top = "32px";
    el.classList.remove("is-compact", "is-hidden");
    el.classList.add("is-placed");
    return;
  }
  const top = Math.round(r.top + r.height / 2) + "px";
  const left = Math.round(r.right + 14);
  // В узком окне Spotify сдвигает «Главную» и поиск влево: полная надпись не влезает
  const free = topBarObstacle(r.right, window.innerWidth) - left - 8;
  el.classList.remove("is-compact", "is-hidden");
  el.style.top = top;
  el.style.left = left + "px";
  if (el.getBoundingClientRect().width > free) {
    el.classList.add("is-compact");
    if (el.getBoundingClientRect().width > free) {
      // Даже буква не влезает после стрелок: ставим её в промежуток перед стрелкой «назад»
      const back = document.querySelector('[data-testid="top-bar-back-button"]');
      const br = back && back.getBoundingClientRect();
      let placed = false;
      if (br && br.width) {
        let prev = 0;
        for (const e of document.querySelectorAll("button")) {
          if (e.closest("#raf-brand")) continue;
          const q = e.getBoundingClientRect();
          if (q.width && q.top < 64 && q.right <= br.left && q.right > prev) prev = q.right;
        }
        const w = el.getBoundingClientRect().width;
        if (br.left - prev - 8 >= w) { el.style.left = Math.round((prev + br.left - w) / 2) + "px"; placed = true; }
      }
      if (!placed) el.classList.add("is-hidden");
    }
  }
  el.classList.add("is-placed");
};

brand.updateHealth = () => {
  if (!brand.el) return;
  const bad = plugins.list().some((p) => p.status === "error");
  brand.el.classList.toggle("has-error", bad);
  brand.el.title = bad
    ? "Rafferty: у одного из плагинов ошибка, откройте «Состояние» (Ctrl+Shift+K)"
    : "Rafferty работает: плагины, темы и настройки (Ctrl+Shift+K)";
};

brand.mount = () => {
  // Логотип нельзя выключить: это главный вход в Rafferty
  if (brand.el) return;
  brand.el = h("button", { id: "raf-brand", class: "raf-brand", "aria-label": "Открыть Rafferty", onClick: () => hub.toggle() },
    h("span", { class: "raf-wordmark raf-wordmark-full" }, "rafferty"),
    h("span", { class: "raf-wordmark raf-wordmark-short" }, "r"),
    h("span", { class: "raf-brand-dot" }));
  document.body.append(brand.el);
  brand.place();
  brand.updateHealth();
};

brand.unmount = () => { if (brand.el) { brand.el.remove(); brand.el = null; } };

brand.init = () => {
  brand.mount();
  let raf = 0;
  const replace = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(brand.place); };
  window.addEventListener("resize", replace, { passive: true });
  watch('[data-testid="top-bar-forward-button"], [data-testid="topbar"]', replace, { once: true });
  plugins.on("change", brand.updateHealth);
  settings.remove("brand:show");
};
