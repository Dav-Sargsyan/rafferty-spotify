// Запуск. Этот файл собирается последним, после ядра и всех встроенных плагинов.

R.devTests = R.devTests || {};

// DEV: проверка, через что Spotify играет звук (аудиоэлемент страницы или нативный движок).
// Ставится до кода Spotify, только записывает факты.
const audioProbe = { media: [], plays: 0, audioContexts: 0, mediaSources: 0, elementSources: 0 };
if (DEV) {
  const track = (el) => { if (!audioProbe.media.some((r) => r.deref() === el)) audioProbe.media.push(new WeakRef(el)); };
  const ce = Document.prototype.createElement;
  Document.prototype.createElement = function (tag, ...a) {
    const el = ce.call(this, tag, ...a);
    if (/^(audio|video)$/i.test(tag)) track(el);
    return el;
  };
  const NativeAudio = window.Audio;
  window.Audio = function (...a) { const el = new NativeAudio(...a); track(el); return el; };
  window.Audio.prototype = NativeAudio.prototype;
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (...a) { audioProbe.plays++; track(this); return play.apply(this, a); };
  const AC = window.AudioContext;
  if (AC) {
    window.AudioContext = function (...a) { audioProbe.audioContexts++; return new AC(...a); };
    window.AudioContext.prototype = AC.prototype;
    const mes = AC.prototype.createMediaElementSource;
    AC.prototype.createMediaElementSource = function (...a) { audioProbe.elementSources++; return mes.apply(this, a); };
  }
  const MS = window.MediaSource;
  if (MS) { window.MediaSource = function (...a) { audioProbe.mediaSources++; return new MS(...a); }; window.MediaSource.prototype = MS.prototype; window.MediaSource.isTypeSupported = MS.isTypeSupported.bind(MS); }
}

async function devAudioReport() {
  // Ждём, пока музыка поиграет 8 секунд подряд (до 5 минут)
  let playingSince = 0;
  for (let i = 0; i < 150; i++) {
    const s = player.state || {};
    const playing = s.isPaused === false && !!s.item;
    playingSince = playing ? playingSince || Date.now() : 0;
    if (playingSince && Date.now() - playingSince > 8000) break;
    await sleep(2000);
  }
  document.querySelectorAll("audio,video").forEach((el) => { if (!audioProbe.media.some((r) => r.deref() === el)) audioProbe.media.push(new WeakRef(el)); });
  const media = audioProbe.media.map((r) => r.deref()).filter(Boolean).map((el) => ({
    tag: el.tagName, inDom: el.isConnected, paused: el.paused, t: +el.currentTime.toFixed(1), dur: +(el.duration || 0).toFixed(1),
    src: (el.currentSrc || el.src || "").slice(0, 40), volume: el.volume, muted: el.muted, testid: el.closest("[data-testid]")?.getAttribute("data-testid") || null,
  }));
  const s = player.state || {};
  const rep = {
    playerPlaying: s.isPaused === false, playerPos: Math.round(player.position() / 1000), track: s.item?.name,
    ...audioProbe, media,
  };
  try { await fetch("http://127.0.0.1:47800/report?stage=audio", { method: "POST", mode: "no-cors", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(rep) }); } catch {}
}

(async () => {
  // 0.1.1: в 0.1.0 «акцент из обложки» перебивал выбранный вручную акцент своей темы.
  // Один раз возвращаем выбранный цвет.
  const firstRun = !settings.get("migrated:0.1.1", false);
  if (firstRun) {
    if (settings.get("theme", "midnight") === "custom" && settings.get("theme:coverAccent", false)) settings.set("theme:coverAccent", false);
    settings.set("migrated:0.1.1", true);
  }

  // Скрипт стоит первым в <head>: стили и тема применяются до первой отрисовки Spotify
  addStyle("ui", STYLES.ui);
  addStyle("hub", STYLES.hub);
  addStyle("sheet", STYLES.sheet);
  addStyle("notes", STYLES.notes);
  try { themes.apply(); } catch (e) { warn("тема не применилась:", e); }
  plugins.loadUserPlugins();

  try {
    await R.waitForPlatform();
    await player.init();
  } catch (e) {
    warn("Spotify не готов, плагины, которым нужен плеер, не запустятся:", e);
  }

  restoreEqualizerAfterBoost();
  await plugins.startAll();
  R.hotkey("ctrl+shift+k", () => hub.toggle(), "Открыть Rafferty");
  brand.init();
  notes.afterUpdate(firstRun);

  // Акцент из обложки текущего трека
  const coverAccent = async () => {
    if (!settings.get("theme:coverAccent", false)) return;
    const url = R.imageUrl(player.item(), "small");
    if (!url) return;
    try { themes.setCoverAccent((await color.fromImage(url)).vibrant); } catch {}
  };
  player.on("songchange", coverAccent);
  // Фон приложения «обложка трека»: большая версия обложки
  const wallCover = () => themes.setWallCover(R.imageUrl(player.item(), "large"));
  player.on("songchange", wallCover);
  wallCover();
  // Играет ли музыка: для тем с движением (пластинка крутится только под музыку)
  const markPlaying = () => document.documentElement.toggleAttribute("data-raf-playing", !!(player.state && player.state.isPaused === false && player.item()));
  player.on("playpause", markPlaying);
  player.on("songchange", markPlaying);
  markPlaying();
  settings.on("theme:coverAccent", (v) => (v ? coverAccent() : themes.setCoverAccent(null)));
  coverAccent();

  R.timings.bootMs = Math.round(performance.now() - T0);
  R.timings.ownMs = +(plugins.list().reduce((s, p) => s + (p.cpuMs || 0), 0) + (R.timings.hookMs || 0)).toFixed(1);
  log(`готов за ${R.timings.bootMs} мс (собственная работа ${R.timings.ownMs} мс)`);

  // При каждом запуске Spotify просим модуль посмотреть, нет ли новой версии. Он ставит её сам,
  // не закрывая Spotify, а мы подсказываем перезапустить
  setTimeout(checkUpdateOnStart, 6000);
  let lastCheck = Date.now();
  window.addEventListener("focus", () => { if (Date.now() - lastCheck > 30 * 60000) { lastCheck = Date.now(); checkUpdateNotice(); } });

  if (DEV) {
    let boot = null;
    setTimeout(async () => { const q = await player.api.getQueue(); boot = { ctx: player.state && player.state.context && player.state.context.uri, queued: q.queued.map((x) => x.name), swept: settings.get("p:wave:swept") }; }, 2500);
    setTimeout(async () => {
      let r; try { r = { boot, queuedBefore: (await player.api.getQueue()).queued.map((x) => x.name), test: await player.devQueueTest() }; } catch (e) { r = { error: String(e && e.stack || e) }; }
      try { await fetch("http://127.0.0.1:47800/report?stage=queue", { method: "POST", mode: "no-cors", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(r) }); } catch {}
    }, 12000);
    setTimeout(devReport, 75000); devAudioReport(); devLayoutWatch(); }
})();

async function checkUpdateOnStart() {
  let j = null;
  // Модуль мог ещё не подняться: после включения компьютера Spotify бывает быстрее
  for (let i = 0; i < 6 && !j; i++) { j = await link.quiet("/status"); if (!j) await sleep(10000); }
  if (!j) return;
  await checkUpdateNotice();
  const recent = Date.now() - settings.get("update:asked", 0) < 5 * 60000;   // страницу просто перезагрузили
  if (updateNoticeShown || j.autoUpdate === false || recent) return;
  settings.set("update:asked", Date.now());
  if (!j.updating) { try { await fetch(link.url + "/update", { cache: "no-store" }); } catch { return; } }
  // Во время установки модуль перезапускается и ненадолго пропадает, это не ошибка
  for (let i = 0; i < 60; i++) { await sleep(3000); const s = await link.quiet("/status"); if (s && !s.updating) break; }
  await checkUpdateNotice();
}

let updateNoticeShown = false;
async function checkUpdateNotice() {
  if (updateNoticeShown) return;
  try {
    const j = await (await fetch("http://127.0.0.1:47801/status", { cache: "no-store" })).json();
    const inst = String(j.installed || "").replace(/-dev$/, "");
    const num = (v) => v.split(".").map((x) => parseInt(x, 10) || 0);
    const [a, b] = [num(inst), num(VERSION)];
    const newer = inst && (a[0] - b[0] || a[1] - b[1] || a[2] - b[2]) > 0;
    if (!newer) return;
    updateNoticeShown = true;
    R.toast(`Rafferty обновлён до ${inst}. Перезапустите Spotify, чтобы включить новую версию`, { ms: 12000 });
  } catch {}
}

// Усилитель громкости (0.1.0) поднимал полосы эквалайзера Spotify. Плагин удалён:
// один раз возвращаем эквалайзер к тому, каким он был до усиления, и стираем его настройки.
async function restoreEqualizerAfterBoost() {
  const P = "p:volume-boost:";
  const boost = settings.get(P + "boost", null);
  const base = settings.get(P + "base", null);
  const wasOff = settings.get(P + "eqWasOff", false);
  if (boost === null && base === null && !wasOff) return;
  try {
    const eq = R.svc("EqualizerAPI");
    if (eq) {
      if (boost !== null && boost > 100 && Array.isArray(base)) {
        const f = await eq.getFilters();
        for (let i = 0; i < f.length; i++) await eq.setFilterGain(f[i].key, base[i] || 0);
      }
      if (wasOff) eq.setEnabledState(false);
    }
  } catch (e) {
    warn("не удалось вернуть эквалайзер:", e);
    return;
  }
  ["boost", "base", "eqWasOff", "chip"].forEach((k) => settings.remove(P + k));
  settings.remove("plugin:volume-boost:enabled");
}

// Отчёт для разработки: только в dev-сборке (node build.mjs --dev).
// Отправляется на локальный сервер tools/dev-server.mjs, команд обратно не принимает.
// DEV: после каждого изменения размера окна — какие элементы плеера и верхней панели наползают друг на друга
function devLayoutWatch() {
  let t = 0;
  const name = (el) => el.getAttribute("data-testid") || el.getAttribute("aria-label") || (el.className && String(el.className).split(" ").find((c) => c.startsWith("raf-"))) || el.tagName.toLowerCase();
  const check = () => {
    const zones = { bar: document.querySelector('[data-testid="now-playing-bar"]') || document.querySelector("footer"), top: document.querySelector('[data-testid="global-nav-bar"]') };
    const top = (x, y) => { const e = document.elementFromPoint(x, y); return e ? name(e) + " < " + (e.parentElement ? name(e.parentElement) : "") : null; };
    const out = { w: innerWidth, h: innerHeight, dpr: devicePixelRatio, htmlClass: document.documentElement.className, overlays: [...document.querySelectorAll(".raf-compact, .raf-lyrics, #raf-hub")].map((e) => e.className), atTop: top(200, 30), atBar: top(innerWidth - 300, innerHeight - 40), zones: {} };
    for (const [z, root] of Object.entries(zones)) {
      if (!root) continue;
      const rb = root.getBoundingClientRect();
      const els = [...root.querySelectorAll('button, a, input, [data-testid="volume-bar"], [data-testid="playback-progressbar"], [data-testid="now-playing-widget"], .raf-volpct, .raf-boost-chip, #raf-brand')]
        .filter((e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 2 && r.height > 2 && cs.visibility !== "hidden" && cs.display !== "none"; });
      if (z === "top") { const b = document.getElementById("raf-brand"); if (b && !els.includes(b)) els.push(b); }
      const rects = els.map((e) => ({ e, r: e.getBoundingClientRect() }));
      const overlaps = [];
      for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
        const A = rects[i], B = rects[j];
        if (A.e.contains(B.e) || B.e.contains(A.e)) continue;
        const ix = Math.min(A.r.right, B.r.right) - Math.max(A.r.left, B.r.left);
        const iy = Math.min(A.r.bottom, B.r.bottom) - Math.max(A.r.top, B.r.top);
        if (ix > 2 && iy > 2) overlaps.push(`${name(A.e)} x ${name(B.e)} (${Math.round(ix)}x${Math.round(iy)})`);
      }
      const outside = rects.filter(({ r }) => r.left < rb.left - 1 || r.right > rb.right + 1).map(({ e }) => name(e));
      const ours = rects.filter(({ e }) => /raf-/.test(String(e.className)) || e.id === "raf-brand").map(({ e, r }) => `${name(e)}@${Math.round(r.left)}-${Math.round(r.right)}`);
      out.zones[z] = { overlaps: overlaps.slice(0, 30), outside, ours };
    }
    fetch(`http://127.0.0.1:47800/report?stage=layout-${innerWidth}`, { method: "POST", mode: "no-cors", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(out) }).catch(() => {});
  };
  window.addEventListener("resize", () => { clearTimeout(t); t = setTimeout(check, 900); });
  setTimeout(check, 8000);
}

async function devReport() {
  const rect = (sel) => {
    const el = typeof sel === "string" ? document.querySelector(sel) : sel;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
  };
  const rep = {
    version: R.version,
    spotify: R.platform && R.platform.version,
    timings: R.timings,
    plugins: plugins.list().map((p) => ({ id: p.def.id, status: p.status, error: p.error, startMs: p.startMs })),
    theme: (() => {
      const cs = (el, p) => (el ? getComputedStyle(el).getPropertyValue(p).trim() : null);
      const bgOf = (sel) => { const el = document.querySelector(sel); return el ? getComputedStyle(el).backgroundColor + " | " + getComputedStyle(el).backgroundImage.slice(0, 120) : null; };
      const enc = document.querySelector(".encore-dark-theme");
      const inline = [...document.querySelectorAll("[style*='--background-base'], [style*='--essential-bright-accent'], [style*='--raf-accent']")].slice(0, 6)
        .map((e) => (e.getAttribute("data-testid") || e.className.toString().slice(0, 40)) + " :: inline " + (e.getAttribute("style").match(/--background-base:\s*([^;]+)/) || [])[1] + " → итог " + getComputedStyle(e).getPropertyValue("--background-base").trim());
      return {
        id: themes.currentId(),
        custom: themes.custom(),
        coverAccentSetting: settings.get("theme:coverAccent", false),
        themeCssHead: (document.getElementById("raf-style-theme") || {}).textContent?.slice(0, 260),
        rootRafAccent: cs(document.documentElement, "--raf-accent"),
        encBackgroundBase: cs(enc, "--background-base"),
        encBrightAccent: cs(enc, "--essential-bright-accent"),
        encoreClassOn: enc ? enc.tagName + "." + enc.className.toString().slice(0, 80) : null,
        body: bgOf("body"),
        main: bgOf("#main"),
        mainView: bgOf("#main-view, [data-testid='main-view'], main"),
        nowPlaying: bgOf('[data-testid="now-playing-bar"]'),
        playBtnInner: (() => { const b = document.querySelector('[data-testid="control-button-playpause"]'); return b ? getComputedStyle(b).backgroundColor + " / " + cs(b, "--background-base") : null; })(),
        inlineVarElements: inline,
        styleOrder: [...document.querySelectorAll("style[id^='raf-style'], link[rel=stylesheet]")].map((s) => s.id || s.getAttribute("href")).slice(0, 20),
      };
    })(),
    brand: { rect: rect("#raf-brand"), forwardButton: rect(findForwardButton()), font: getComputedStyle(document.querySelector("#raf-brand .raf-wordmark") || document.body).fontFamily },
    player: {
      hasState: !!player.state,
      timestampDeltaMs: player.state ? Date.now() - Number(player.state.timestamp) : null,
      positionMs: Math.round(player.position()),
      isPaused: player.state && player.state.isPaused,
      track: player.item() && player.item().name,
    },
    lag: { longTasksLastMinute: lag.events.length },
    dom: {
      lyricsButton: rect(".raf-np-btn"),
      nativeLyricsButton: !!document.querySelector('[data-testid="lyrics-button"]'),
      volumeBar: !!document.querySelector('[data-testid="volume-bar"]'),
    },
    tests: {},
  };
  for (const [name, fn] of Object.entries(R.devTests)) {
    try { rep.tests[name] = await Promise.race([fn(), sleep(150000).then(() => ({ error: "зависла" }))]); } catch (e) { rep.tests[name] = { error: String(e && e.stack || e).slice(0, 400) }; }
  }
  try {
    await fetch("http://127.0.0.1:47800/report?stage=final", { method: "POST", mode: "no-cors", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(rep) });
  } catch {}
}
