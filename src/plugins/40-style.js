// «Оформление»: аккуратная полировка интерфейса поверх любой темы.
// Только CSS по стабильным селекторам (data-testid, data-encore-id, переменные encore).

plugins.define({
  id: "style",
  name: "Оформление",
  category: "look",
  icon: "brush",
  tags: ["вид", "CSS"],
  description: "Мягкое свечение акцентного цвета на фоне, тонкие полосы прокрутки, скруглённые обложки, подсветка кнопки Play и прогресс-бара. Работает с любой темой.",
  settings: [
    { key: "ambient", type: "toggle", label: "Свечение акцента на фоне", default: true },
    { key: "radius", type: "slider", label: "Скругление обложек", min: 0, max: 16, step: 2, default: 8, format: (v) => v + " px" },
    { key: "glow", type: "toggle", label: "Подсветка Play и прогресса", default: true },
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
  },
});
