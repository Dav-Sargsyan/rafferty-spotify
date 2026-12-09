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

    // Рекламные слоты клиента (аудиореклама между треками, баннеры): выключаем каждый слот,
    // ставим интервал показа 0 и пустой адрес рекламного сервера, очищаем уже загруженное.
    // Так же делают блокировщики Spicetify; подписка на слот ловит новые попытки.
    const slotsState = { slots: [], settingsClient: false, slotsClient: false, errors: [] };
    const am = () => R.platform && R.platform.getAdManagers && R.platform.getAdManagers();
    const coreConn = () => { const a = am(); return a && ((a.audio && a.audio.inStreamApi && a.audio.inStreamApi.adsCoreConnector) || (a.inStreamApi && a.inStreamApi.adsCoreConnector)); };
    let settingsClient = null, slotsClient = null;
    const findClients = () => {
      if (!settingsClient) { const m = modules.find((e) => e.settingsClient && typeof e.settingsClient.updateSlotEnabled === "function"); settingsClient = m && m.settingsClient; }
      if (!slotsClient) { const m = modules.find((e) => e.slotsClient && typeof e.slotsClient.clearAllAds === "function"); slotsClient = m && m.slotsClient; }
      // Готовых экземпляров нет — создаём клиенты сервисов рекламы поверх транспорта Esperanto
      const transport = R.svc("EsperantoTransport");
      const make = (re) => { const C = modules.find((e) => typeof e === "function" && typeof e.SERVICE_ID === "string" && re.test(e.SERVICE_ID)); try { return C && transport ? new C(transport) : null; } catch (e) { err(e); return null; } };
      if (!settingsClient) settingsClient = make(/^spotify\.ads\.esperanto\.(settings\.)?proto\.Settings$/);
      if (!slotsClient) slotsClient = make(/^spotify\.ads\.esperanto\.(slots\.)?proto\.Slots$/);
      slotsState.settingsClient = !!settingsClient; slotsState.slotsClient = !!slotsClient;
    };
    const err = (e) => { if (slotsState.errors.length < 6) slotsState.errors.push(String(e && e.message || e).slice(0, 80)); };
    const killSlot = async (slotId) => {
      if (!slotId) return;
      try { const c = coreConn(); c && c.clearSlot && c.clearSlot(slotId); } catch (e) { err(e); }
      try { slotsClient && (await slotsClient.clearAllAds({ slotId })); } catch (e) { err(e); }
      if (!settingsClient) return;
      try { await settingsClient.updateAdServerEndpoint({ slotIds: [slotId], url: "http://localhost/no/thanks" }); } catch (e) { err(e); }
      try { await settingsClient.updateStreamTimeInterval({ slotId, timeInterval: 0 }); } catch (e) { try { await settingsClient.updateStreamTimeInterval({ slotId, timeInterval: BigInt(0) }); } catch { err(e); } }
      try { await settingsClient.updateSlotEnabled({ slotId, enabled: false }); } catch (e) { err(e); }
      try { await settingsClient.updateDisplayTimeInterval({ slotId, timeInterval: 0 }); } catch (e) { try { await settingsClient.updateDisplayTimeInterval({ slotId, timeInterval: BigInt(0) }); } catch { err(e); } }
    };
    const subscribed = new Set();
    const listSlots = async () => {
      const cosmos = R.svc("Cosmos");
      try {
        const r = cosmos && (await (cosmos.get ? cosmos.get("sp://ads/v1/slots") : cosmos.resolve && cosmos.resolve({ method: "GET", uri: "sp://ads/v1/slots" })));
        const body = r && (r.body !== undefined ? (typeof r.body === "string" ? JSON.parse(r.body) : r.body) : r);
        const list = Array.isArray(body) ? body : (body && body.slots) || [];
        return list.map((x) => x.slotId || x.slot_id).filter(Boolean);
      } catch (e) { err(e); return []; }
    };
    const blockSlots = async () => {
      findClients();
      const ids = new Set([...(await listSlots()), "stream", "preroll", "midroll", "watchnow", "leaderboard", "sponsored_playlist", "marquee"]);
      slotsState.slots = [...ids];
      const c = coreConn();
      for (const id of ids) {
        await killSlot(id);
        if (c && c.subscribeToSlot && !subscribed.has(id)) {
          try { c.subscribeToSlot(id, (d) => { const sid = (d && d.adSlotEvent && d.adSlotEvent.slotId) || id; killSlot(sid); disableManagers(); }); subscribed.add(id); } catch (e) { err(e); }
        }
      }
      // Меньше накопленного «времени без рекламы» — реже запрос аудиорекламы
      try {
        const a = am();
        const cc = a && ((a.audio && a.audio.audioApi && a.audio.audioApi.cosmosConnector) || (a.audio && a.audio.cosmosConnector) || (a.inStreamApi && a.inStreamApi.cosmosConnector));
        if (cc && cc.increaseStreamTime) cc.increaseStreamTime(-100000000000);
      } catch (e) { err(e); }
      try { const a = am(); if (a && a.audio) a.audio.isNewAdsNpvEnabled = false; } catch {}
    };
    blockSlots();
    // Если реклама всё же началась — ещё раз гасим слоты (клиент мог их пересоздать)
    ctx.on(player, "update", (s) => { if (player.isAd(s)) blockSlots(); });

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

    if (DEV) R.devTests.adblock = async () => {
      await sleep(1500);
      const a = am();
      return { disabled: stats.disabled, hiddenNow: document.querySelectorAll(AD_SELECTORS.join(",")).length, slots: slotsState, subscribed: [...subscribed],
        managers: a ? Object.keys(a) : null, audioKeys: a && a.audio ? Object.keys(a.audio).slice(0, 20) : null,
        services: (() => { const out = []; const t = modules.require && modules.require.m; for (const e of [1]) { const f = modules.find((x) => typeof x === "function" && typeof x.SERVICE_ID === "string" && /ads/.test(x.SERVICE_ID)); if (f) out.push(f.SERVICE_ID); } return out; })(), core: !!coreConn(), cosmos: R.svc("Cosmos") ? Object.keys(Object.getPrototypeOf(R.svc("Cosmos")) || {}).concat(Object.keys(R.svc("Cosmos"))).slice(0, 20) : null };
    };
  },
});
