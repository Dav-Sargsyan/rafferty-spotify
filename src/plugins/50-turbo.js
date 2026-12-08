// «Турбо-режим»: убирает из интерфейса Spotify то, что грузит видеокарту и процессор.

plugins.define({
  id: "turbo",
  name: "Турбо-режим",
  category: "tools",
  icon: "bolt",
  tags: ["скорость", "без лагов"],
  enabledByDefault: true,
  description: "Делает Spotify отзывчивее на слабых и загруженных компьютерах: отключает фоновые видео-обложки (Canvas) и автоплей видео, по желанию убирает размытия и анимации. Счётчик подвисаний во вкладке «Состояние» покажет разницу.",
  settings: [
    { key: "noVideo", type: "toggle", label: "Без видео-обложек и автоплея видео", default: true, hint: "Самое тяжёлое в интерфейсе: зацикленные видео в панели «Сейчас играет» и на главной" },
    { key: "noBlur", type: "toggle", label: "Без размытий", default: false, hint: "Убирает backdrop-filter и размытые фоны" },
    { key: "noAnim", type: "toggle", label: "Без анимаций", default: false, hint: "Мгновенные переходы и наведение" },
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
.raf-turbo-noanim *:not(.raf-ly-barfill):not(.raf-ly-text):not(.raf-ly-lines):not(.raf-ly-spinner),
.raf-turbo-noanim *::before, .raf-turbo-noanim *::after {
  animation-duration: 0.001s !important; animation-iteration-count: 1 !important; transition-duration: 0.001s !important;
}
`);
  },

  start(ctx) {
    if (!ctx.get("noVideo")) return;
    // Видео, которые всё же успели появиться, ставим на паузу (один раз на элемент)
    const seen = new WeakSet();
    ctx.watch('[data-testid="video-player-npv"] video, [data-testid="canvas-image-container"] video', () => {
      for (const v of document.querySelectorAll('[data-testid="video-player-npv"] video, [data-testid="canvas-image-container"] video')) {
        if (seen.has(v)) continue;
        seen.add(v);
        try { v.pause(); v.removeAttribute("autoplay"); v.preload = "none"; } catch {}
      }
    });
  },
});
