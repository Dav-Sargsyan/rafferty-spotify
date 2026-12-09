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

// Свободно ли место на экране: смотрим, что реально нарисовано в этих точках
// (скрытые и прозрачные элементы Spotify не мешают, в отличие от их размеров в DOM)
const INTERACTIVE = "button, a, input, [role='button'], [role='search'], [role='combobox'], [role='link']";
function isFree(x0, x1, y) {
  for (let x = x0; x <= x1; x += 6) {
    for (const e of document.elementsFromPoint(x, y)) {
      if (e.closest("#raf-brand, #raf-hub, .raf-lyrics, .raf-popover")) continue;
      if (e.closest(INTERACTIVE)) return false;
      break;   // самый верхний чужой элемент не кнопка — точка свободна
    }
  }
  return true;
}

brand.place = () => {
  const el = brand.el;
  if (!el) return;
  el.classList.remove("is-compact", "is-hidden");
  const fwd = findForwardButton();
  const r = fwd && fwd.getBoundingClientRect();
  if (!r || !r.width) {
    el.style.left = "112px";
    el.style.top = "32px";
    el.classList.add("is-placed");
    return;
  }
  const y = Math.round(r.top + r.height / 2);
  const left = Math.round(r.right + 14);
  el.style.top = y + "px";
  el.style.left = left + "px";
  const fits = () => isFree(left, left + el.getBoundingClientRect().width + 6, y);
  // Надпись не влезает после стрелок — логотип переезжает в правую группу кнопок
  // (раньше сжимался в значок у меню «•••», и его было не видно)
  if (!fits()) el.classList.add("is-hidden");
  el.classList.add("is-placed");
  brand.placeFallback(el.classList.contains("is-hidden"));
};

// Слева места нет (узкое окно, полный экран на 1440 и т.п.): логотип переезжает
// в правую группу кнопок верхней панели, рядом с «Моей волной» и аватаркой
brand.placeFallback = (need) => {
  if (!need) { if (brand.alt) brand.alt.remove(); return; }
  if (!brand.alt) {
    brand.alt = h("button", { class: "raf-brand-alt", "aria-label": "Открыть Rafferty", title: "Rafferty (Ctrl+Shift+K)", onClick: () => hub.toggle() }, icon("logo", 20));
  }
  brand.alt.classList.toggle("has-error", brand.el.classList.contains("has-error"));
  const avatar = document.querySelector('[data-testid="user-widget-link"]');
  if (!avatar) return;
  let item = avatar;
  while (item.parentElement && item.parentElement.children.length < 2 && item.parentElement !== document.body) item = item.parentElement;
  const row = item.parentElement;
  const first = row && (row.querySelector(":scope > .raf-wave-topbtn") || row.querySelector(":scope > .raf-cm-topbtn")) || item;
  if (first.previousElementSibling !== brand.alt) first.before(brand.alt);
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
    h("span", { class: "raf-brand-icon" }, icon("logo", 18)),
    h("span", { class: "raf-brand-dot" }));
  document.body.append(brand.el);
  brand.place();
  brand.updateHealth();
};

brand.unmount = () => { if (brand.el) { brand.el.remove(); brand.el = null; } };

brand.init = () => {
  brand.mount();
  let raf = 0, late = 0;
  // Spotify перестраивает верхнюю панель не сразу после resize: проверяем ещё раз чуть позже
  const replace = () => {
    cancelAnimationFrame(raf); raf = requestAnimationFrame(brand.place);
    clearTimeout(late); late = setTimeout(brand.place, 250);
  };
  window.addEventListener("resize", replace, { passive: true });
  watch('[data-testid="top-bar-forward-button"], [data-testid="topbar"]', replace, { once: true });
  plugins.on("change", brand.updateHealth);
  // React может пересоздать правую группу: возвращаем запасную кнопку, если она нужна
  watch('[data-testid="user-widget-link"]', () => { if (brand.el && brand.el.classList.contains("is-hidden")) brand.placeFallback(true); });
  settings.remove("brand:show");
};

if (DEV) {
  R.devTests = R.devTests || {};
  // Запасная кнопка: где встаёт и видна ли (окно может быть широким, поэтому включаем её принудительно)
  R.devTests.brand = async () => {
    const now = { w: innerWidth, hidden: brand.el.classList.contains("is-hidden"), alt: !!(brand.alt && brand.alt.isConnected) };
    brand.placeFallback(true);
    await sleep(100);
    const r = brand.alt && brand.alt.getBoundingClientRect();
    const forced = r ? { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), next: brand.alt.nextElementSibling && (brand.alt.nextElementSibling.className || brand.alt.nextElementSibling.tagName), top: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === brand.alt || brand.alt.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) } : null;
    brand.place();
    return { now, forced };
  };
}
