// «Оформление»: аккуратная полировка интерфейса поверх любой темы.
// Только CSS по стабильным селекторам (data-testid, data-encore-id, переменные encore).

plugins.define({
  id: "style",
  name: "Оформление",
  category: "look",
  core: true,
  icon: "brush",
  tags: ["вид", "CSS"],
  description: "Мягкое свечение на фоне, тонкие полосы прокрутки, скруглённые обложки и подсветка кнопки воспроизведения. Сочетается с любой цветовой темой.",
  settings: [
    { key: "ambient", type: "toggle", label: "Свечение акцента на фоне", default: true },
    { key: "radius", type: "slider", label: "Скругление обложек", min: 0, max: 16, step: 2, default: 8, format: (v) => v + " px" },
    { key: "glow", type: "toggle", label: "Подсветка Play и прогресса", default: true },
    { key: "winbtn", type: "toggle", label: "Без тёмного прямоугольника под кнопками окна", default: true, hint: "Spotify затемняет угол, где «свернуть» и «закрыть»" },
  ],

  early(ctx) {
    ctx.css(STYLES.style);
    const vars = () => {
      document.documentElement.style.setProperty("--raf-cover-radius", ctx.get("radius") + "px");
      document.documentElement.classList.toggle("raf-style-ambient", !!ctx.get("ambient"));
      document.documentElement.classList.toggle("raf-style-glow", !!ctx.get("glow"));
    };
    vars();
    ["radius", "ambient", "glow"].forEach((k) => ctx.onSetting(k, vars));
    ctx.onStop(() => {
      document.documentElement.classList.remove("raf-style-ambient", "raf-style-glow", "raf-style-on");
      document.documentElement.style.removeProperty("--raf-cover-radius");
    });
    document.documentElement.classList.add("raf-style-on");

    // Кнопки окна рисует не страница, а сама программа, и накрывает угол чёрным на 53%. Убрать его нельзя,
    // поэтому осветляем страницу под ним ровно во столько же раз: 1 / (1 − 0,535)
    const corner = h("div", { id: "raf-wincorner", "aria-hidden": "true" });
    const full = () => corner.classList.toggle("is-full", !!document.fullscreenElement);
    document.addEventListener("fullscreenchange", full); full();
    const place = () => { if (ctx.get("winbtn") && document.body) { if (!corner.isConnected) document.body.append(corner); } else corner.remove(); };
    if (document.body) place(); else document.addEventListener("DOMContentLoaded", place, { once: true });
    ctx.onSetting("winbtn", place);
    ctx.onStop(() => corner.remove());
    // Когда Spotify сам прячет кнопки (видео на весь экран), затемнения тоже нет
    this.hookCorner = () => {
      for (const name of ["UpdateAPI", "ControlMessageAPI"]) {
        let api = null;
        try { api = R.svc(name); } catch {}
        if (!api || typeof api.setWindowButtonsVisibility !== "function") continue;
        const orig = api.setWindowButtonsVisibility;
        api.setWindowButtonsVisibility = function (on) { corner.hidden = on === false; return orig.apply(this, arguments); };
        ctx.onStop(() => { delete api.setWindowButtonsVisibility; if (api.setWindowButtonsVisibility !== orig) api.setWindowButtonsVisibility = orig; });
        return;
      }
    };
  },

  start() { this.hookCorner(); },
});
