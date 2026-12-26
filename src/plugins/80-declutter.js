// Скрыть лишнее: подкасты, аудиокниги и кнопки, которыми вы не пользуетесь.
// Кнопки прячутся через CSS (data-testid и подписи на русском и английском),
// вкладки-фильтры — по тексту, через общий наблюдатель DOM.

plugins.define({
  id: "declutter",
  name: "Скрыть лишнее",
  category: "look",
  icon: "eyeoff",
  tags: ["подкасты", "аудиокниги", "чисто"],
  description: "Скрывает то, чем вы не пользуетесь: подкасты и аудиокниги, лишние кнопки в плеере, «Что нового», «Друзья» и предложение установить приложение.",
  settings: [
    { key: "podcasts", type: "toggle", label: "Фильтры «Подкасты» и «Аудиокниги»", default: true },
    { key: "lyrics", type: "toggle", label: "Микрофон Spotify в плеере", hint: "Тексты Rafferty открывает соседняя кнопка", default: true },
    { key: "full", type: "toggle", label: "Кнопка «Во весь экран» в плеере", default: true },
    { key: "overlayBtn", type: "toggle", label: "Кнопка «Текст поверх окон» в плеере", default: false },
    { key: "pillBtn", type: "toggle", label: "Кнопка «Плашка с песней» в плеере", default: false },
    { key: "pip", type: "toggle", label: "Кнопка мини-плеера Spotify", hint: "Вместо неё есть компактный режим Rafferty", default: true },
    { key: "whatsNew", type: "toggle", label: "Кнопка «Что нового» (колокольчик)", default: false },
    { key: "friends", type: "toggle", label: "Кнопка «Друзья»", default: false },
    { key: "install", type: "toggle", label: "«Установить приложение»", default: true },
  ],

  start(ctx) {
    const RULES = {
      lyrics: '[data-testid="lyrics-button"]',
      full: '[data-testid="fullscreen-mode-button"]',
      overlayBtn: ".raf-ov-btn",
      pillBtn: ".raf-pill-btn",
      pip: '[data-testid="pip-toggle-button"]',
      whatsNew: '[data-testid="whats-new-feed-button"], button[aria-label="What\'s New"], button[aria-label="Что нового"]',
      friends: '[data-testid="friend-activity-button"], button[aria-label="Friend Activity"], button[aria-label="Действия друзей"], button[aria-label="Друзья"]',
      install: 'a[href*="/download"], button[aria-label="Install App"], button[aria-label="Установить приложение"]',
    };
    let remove = null;
    const applyCss = () => {
      if (remove) remove();
      const sel = Object.keys(RULES).filter((k) => ctx.get(k) && (k !== "lyrics" || plugins.isEnabled("lyrics"))).map((k) => RULES[k]).join(",");
      remove = sel ? addStyle("p-declutter", `${sel}{display:none !important;}`) : null;
    };
    ctx.onStop(() => remove && remove());

    // Фильтры-«чипсы» по тексту: главная и библиотека
    const WORDS = /^(podcasts|audiobooks|podcasts & shows|подкасты|аудиокниги|подкасты и шоу)$/;   // слова самого Spotify, на обоих языках
    const hideChips = () => {
      const on = ctx.get("podcasts");
      for (const b of document.querySelectorAll('[role="listbox"] button, [role="tablist"] button, [data-testid="home-chips-row"] button, [aria-label] > button[role="checkbox"], button[role="checkbox"]')) {
        const t = (b.textContent || "").trim().toLowerCase();
        if (!WORDS.test(t)) continue;
        const item = b.closest('[role="presentation"], [role="option"], [role="listitem"]') || b;
        item.classList.toggle("raf-hidden", on);
      }
    };
    ctx.css(".raf-hidden{display:none !important;}");
    ctx.watch('[data-testid="home-chips-row"], [role="listbox"], [role="tablist"], button[role="checkbox"]', hideChips);

    ["lyrics", "full", "overlayBtn", "pillBtn", "pip", "whatsNew", "friends", "install"].forEach((k) => ctx.onSetting(k, applyCss));
    ctx.on(plugins, "change", applyCss);   // без наших текстов родной микрофон нужен
    ctx.onSetting("podcasts", hideChips);
    ctx.onStop(() => document.querySelectorAll(".raf-hidden").forEach((e) => e.classList.remove("raf-hidden")));
    applyCss();
    hideChips();

    if (DEV) R.devTests.declutter = async () => ({
      hiddenChips: document.querySelectorAll(".raf-hidden").length,
      topbarTestIds: [...document.querySelectorAll("[data-testid]")].filter((e) => e.getBoundingClientRect().top < 64 && e.getBoundingClientRect().height > 0).map((e) => e.getAttribute("data-testid")).slice(0, 30),
      topbarLabels: [...document.querySelectorAll("button[aria-label]")].filter((e) => e.getBoundingClientRect().top < 64 && e.getBoundingClientRect().height > 0).map((e) => e.getAttribute("aria-label")).slice(0, 30),
    });
  },
});
