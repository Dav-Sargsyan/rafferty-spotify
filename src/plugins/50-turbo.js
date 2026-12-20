// «Турбо-режим»: убирает из интерфейса Spotify то, что грузит видеокарту и процессор.

plugins.define({
  id: "turbo",
  name: "Турбо-режим",
  category: "tools",
  icon: "bolt",
  tags: ["скорость", "без лагов"],
  enabledByDefault: true,
  description: "Ускоряет Spotify на слабых компьютерах. Отключает видео на обложках, а при желании ещё размытия и анимации. Пока Spotify свёрнут, возвращает память Windows.",
  settings: [
    { key: "noVideo", type: "toggle", label: "Без видео-обложек и автоплея видео", default: true, hint: "Зацикленные видео в панели «Сейчас играет» и на главной нагружают компьютер сильнее всего" },
    { key: "noBlur", type: "toggle", label: "Без размытий", default: false, hint: "Убирает размытые фоны окон и панелей" },
    { key: "noAnim", type: "toggle", label: "Без анимаций", default: false, hint: "Мгновенные переходы и наведение" },
    { key: "trim", type: "toggle", label: "Освобождать память, пока Spotify свёрнут", default: true, hint: "Через три минуты после сворачивания. Музыка не прерывается, а когда развернёте, картинки могут появиться чуть позже" },
  ],

  early(ctx) {
    const root = document.documentElement;
    const apply = () => {
      root.classList.toggle("raf-turbo-novideo", !!ctx.get("noVideo"));
      root.classList.toggle("raf-turbo-noblur", !!ctx.get("noBlur"));
      root.classList.toggle("raf-turbo-noanim", !!ctx.get("noAnim"));
    };
    apply();
    ["noVideo", "noBlur", "noAnim"].forEach((k) => ctx.onSetting(k, apply));
    ctx.onStop(() => root.classList.remove("raf-turbo-novideo", "raf-turbo-noblur", "raf-turbo-noanim"));

    ctx.css(`
.raf-turbo-novideo [data-testid="video-player-npv"],
.raf-turbo-novideo [data-testid="canvas-image-container"] video,
.raf-turbo-novideo [data-testid="home-ad-video-asset"],
.raf-turbo-novideo [data-testid="related-video-card-placeholder"] video { display: none !important; }
.raf-turbo-noblur *:not(.raf-lyrics *):not(.raf-hub *) { backdrop-filter: none !important; -webkit-backdrop-filter: none !important; }
.raf-turbo-noanim *:not(.raf-ly-barfill):not(.raf-ly-text):not(.raf-ly-lines):not(.raf-ly-spinner):not(.raf-lp-run),
.raf-turbo-noanim *::before, .raf-turbo-noanim *::after {
  animation-duration: 0.001s !important; animation-iteration-count: 1 !important; transition-duration: 0.001s !important;
}
`);
  },

  start(ctx) {
    // Следит за окном и чистит память аудиомодуль: страница в свёрнутом окне спит
    const trim = () => link.quiet("/autotrim?on=" + (ctx.get("trim") ? 1 : 0));
    ctx.onStop(link.listen((e) => { if (e === "online") trim(); }));
    ctx.onSetting("trim", trim);
    ctx.onStop(() => link.quiet("/autotrim?on=0"));

    // Видео, которые всё же успели появиться, ставим на паузу (один раз на элемент)
    const seen = new WeakSet();
    const VIDEO = '[data-testid="video-player-npv"] video, [data-testid="canvas-image-container"] video';
    const pauseAll = () => {
      if (!ctx.get("noVideo")) return;
      for (const v of document.querySelectorAll(VIDEO)) {
        if (seen.has(v)) continue;
        seen.add(v);
        try { v.pause(); v.removeAttribute("autoplay"); v.preload = "none"; } catch {}
      }
    };
    ctx.watch(VIDEO, pauseAll);
    ctx.onSetting("noVideo", pauseAll);
  },
});
