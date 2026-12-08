// Блокировщик рекламы.
// 1) CSS сразу при запуске: прячет баннеры, карточки и видео-рекламу по стабильным data-testid.
// 2) Рекламные менеджеры Spotify (Platform.getAdManagers) отключаются их собственными методами disable.
// 3) Страховка: если аудиореклама всё же началась, звук на время рекламы выключается.
// Статус аккаунта (free/premium) не подменяется.

const AD_SELECTORS = [
  '[data-testid="home-ads-container"]',
  '[data-testid="home-ad-card"]',
  '[data-testid="home-ad-display-asset"]',
  '[data-testid="home-ad-video-asset"]',
  '[data-testid="embedded-ad-carousel"]',
  '[data-testid="ad-companion-card"]',
  '[data-testid="canvas-ad-container"]',
  '[data-testid="canvas-ad-player"]',
  '[data-testid="video-player-ad-wrapper"]',
  '[data-testid="ads-video-player-npv"]',
  '[data-testid="standalone-video-ad-player"]',
  '[data-testid="leavebehind-advertiser"]',
  '[data-testid="sponsored-playlist-expand-video"]',
  '[data-testid="context-ad-logo"]',
  '[data-testid="video-takeover-link"]',
];
const UPSELL_SELECTORS = [
  '[data-testid="upsell-download-app-button"]',
  'button[data-testid*="upsell"]',
  'a[href*="spotify.com/premium"]',
  'a[href*="/premium?"]',
  'a[href$="/premium"]',
];

plugins.define({
  id: "adblock",
  name: "Без рекламы",
  category: "tools",
  icon: "shield",
  tags: ["реклама", "чистый интерфейс"],
  description: "Убирает баннеры, рекламные карточки и видео-рекламу, отключает рекламные модули клиента. Если аудиореклама всё же прорвалась, на её время выключает звук. Статус аккаунта не подменяется.",
  settings: [
    { key: "hideUpsell", type: "toggle", label: "Скрыть кнопки «Premium»", default: true },
    { key: "muteAds", type: "toggle", label: "Глушить прорвавшуюся аудиорекламу", default: true },
  ],

  early(ctx) {
    ctx.css(`${AD_SELECTORS.join(",")}{display:none !important;}`);
    const upsell = () => (ctx.get("hideUpsell") ? `${UPSELL_SELECTORS.join(",")}{display:none !important;}` : "");
    let off = ctx.css(upsell());
    ctx.onSetting("hideUpsell", () => { off(); off = ctx.css(upsell()); });
  },

  start(ctx) {
    const stats = { disabled: [], muted: 0 };
    const disableManagers = () => {
      const am = R.platform && R.platform.getAdManagers && R.platform.getAdManagers();
      if (!am) return;
      const tryCall = (obj, method, name) => {
        if (obj && typeof obj[method] === "function") {
          try { obj[method](); if (!stats.disabled.includes(name)) stats.disabled.push(name); } catch {}
        }
      };
      tryCall(am.audio, "disable", "audio");
      tryCall(am.audio && am.audio.inStreamApi, "disable", "inStream");
      tryCall(am.inStreamApi, "disable", "inStream");
      tryCall(am.leaderboard, "disableLeaderboard", "leaderboard");
      tryCall(am.billboard, "disable", "billboard");
      tryCall(am.sponsoredPlaylist, "disable", "sponsoredPlaylist");
      tryCall(am.vto && am.vto.manager, "disable", "videoTakeover");
    };
    disableManagers();
    ctx.on(player, "songchange", disableManagers);

    // Страховка: глушим звук, пока играет реклама
    const pb = R.svc("PlaybackAPI");
    let mutedFrom = null;
    ctx.on(player, "update", async (s) => {
      if (!ctx.get("muteAds") || !pb) return;
      const ad = player.isAd(s);
      if (ad && mutedFrom === null) {
        // getVolume асинхронный: пока ждём ответ, помечаем «глушим» (-1)
        mutedFrom = -1;
        const v = Number(await pb.getVolume());
        if (mutedFrom !== -1) return;          // реклама кончилась, пока ждали
        mutedFrom = Number.isFinite(v) ? v : 1;
        stats.muted++;
        await pb.setVolume(0);
      } else if (!ad && mutedFrom !== null) {
        const v = mutedFrom;
        mutedFrom = null;
        if (v >= 0) await pb.setVolume(v);
      }
    });
    ctx.onStop(() => { if (mutedFrom !== null && mutedFrom >= 0 && pb) pb.setVolume(mutedFrom); });

    if (DEV) R.devTests.adblock = async () => ({ disabled: stats.disabled, hiddenNow: document.querySelectorAll(AD_SELECTORS.join(",")).length });
  },
});
