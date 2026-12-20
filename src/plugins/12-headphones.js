// Звук под ваши наушники: коррекция из открытой базы AutoEq (Jaakko Pasanen, лицензия MIT).
// Выбираете модель — фильтры считает аудиомодуль. Для каждого устройства вывода своя модель:
// вынули наушники, заиграли колонки — коррекция выключилась сама.

const AUTOEQ = "https://raw.githubusercontent.com/jaakkopasanen/AutoEq/master/results/";

plugins.define({
  id: "headphones",
  name: "Звук под наушники",
  category: "sound",
  icon: "headphones",
  tags: ["наушники", "autoeq", "коррекция", "эквалайзер"],
  description: "Выберите модель наушников, и Rafferty выправит их звук по замерам: уберёт гул и резкость, которые добавляют сами наушники. Для колонок и каждых наушников настройка своя.",
  settings: [],

  start(ctx) {
    const st = { online: null, dev: null, hp: "", busy: "" };
    // { устройство: { name, path, preamp, filters, off, device } }
    const saved = () => ctx.get("devices") || {};
    const mine = () => (st.dev && saved()[st.dev.id]) || null;
    const listeners = new Set();
    const notify = () => listeners.forEach((f) => f());
    const take = (j) => { st.online = !!(j && j.device); if (st.online) { st.dev = j.device.id ? j.device : null; st.hp = j.hp || ""; } notify(); return j; };
    const status = async () => take(await link.quiet("/status"));
    const apply = async (dev, p) => take(await link.quiet("/hp?" + link.query(p && !p.off ? { dev, name: p.name, p: p.preamp, f: p.filters } : { dev })));
    const all = async () => { for (const [dev, p] of Object.entries(saved())) await apply(dev, p); await status(); };
    const save = (p) => { const s = { ...saved() }; if (p) s[st.dev.id] = { ...p, device: st.dev.name }; else delete s[st.dev.id]; ctx.set("devices", s); return apply(st.dev.id, p); };

    ctx.onStop(link.listen((e) => { if (e === "online") all(); else if (e === "device") status(); }));
    ctx.onStop(async () => { for (const dev of Object.keys(saved())) await link.quiet("/hp?" + link.query({ dev })); });
    all();

    // ----- список моделей -----
    // Одну модель мерили разные люди. Показываем один замер, самый надёжный, остальные по кнопке не нужны.
    const RANK = ["oratory1990", "crinacle", "Rtings", "Super Review", "HypetheSonics", "Innerfidelity", "Headphone.com Legacy"];
    const rank = (by) => { const i = RANK.indexOf(by); return i < 0 ? RANK.length : i; };
    const parse = (text) => {
      const best = new Map();
      for (const l of text.split("\n")) {
        const m = /^- \[(.+)\]\(\.\/(.+)\) by (.+?)(?: on .+)?$/.exec(l.trim());
        if (!m) continue;
        const key = m[1].toLowerCase(), had = best.get(key);
        if (!had || rank(m[3]) < rank(had[2])) best.set(key, [m[1], m[2], m[3]]);
      }
      return [...best.values()];
    };
    let models = null;
    const load = async () => {
      if (models) return models;
      const c = await store.get("autoeq");
      if (c && c.list && Date.now() - c.t < 30 * 864e5) return (models = c.list);
      try {
        const r = await fetch(AUTOEQ + "INDEX.md");
        if (!r.ok) throw new Error("HTTP " + r.status);
        const list = parse(await r.text());
        if (list.length < 500) throw new Error("список пустой");
        store.set("autoeq", { t: Date.now(), list }).catch(() => {});
        return (models = list);
      } catch (e) { if (c && c.list) return (models = c.list); throw e; }
    };
    const search = (list, q) => {
      const words = q.toLowerCase().split(/[\s-]+/).filter(Boolean);
      return list.map((m) => { const n = m[0].toLowerCase(), flat = n.replace(/[\s-]+/g, ""); return words.every((w) => n.includes(w) || flat.includes(w)) ? [m, (n.startsWith(words[0]) ? 0 : 1) + (/\(/.test(n) ? 2 : 0), n.length] : null; })
        .filter(Boolean).sort((a, b) => a[1] - b[1] || a[2] - b[2]).map((x) => x[0]);
    };
    const profile = (text) => {
      const pre = /Preamp:\s*(-?[\d.]+)/i.exec(text), filters = [];
      for (const m of text.matchAll(/Filter \d+: ON (PK|LSC|HSC) Fc ([\d.]+) Hz Gain (-?[\d.]+) dB Q ([\d.]+)/g)) filters.push([m[1], m[2], m[3], m[4]].join(","));
      if (!filters.length) throw new Error("в файле нет фильтров");
      return { preamp: pre ? pre[1] : "0", filters: filters.join(";") };
    };
    const choose = async ([name, path]) => {
      if (!st.dev) return;
      const r = await fetch(AUTOEQ + path + "/" + path.split("/").pop() + "%20ParametricEQ.txt");
      if (!r.ok) throw new Error("HTTP " + r.status);
      await save({ name, path, ...profile(await r.text()) });
    };

    this.panel = () => {
      const now = h("div"), list = h("div"), input = h("input", { class: "raf-input", type: "search", placeholder: "Модель, например HD 650 или AirPods Pro", "aria-label": "Модель наушников", spellcheck: "false" });
      const box = h("div", { class: "raf-stack" }, now, input, list, h("p", { class: "raf-muted" }, "Замеры из открытой базы AutoEq. Список моделей скачивается с GitHub, когда вы начинаете искать."));
      const paintNow = () => {
        if (!box.isConnected && now.childNodes.length) return listeners.delete(paintNow);
        const p = mine();
        input.disabled = !st.dev;
        if (st.online === false) return now.replaceChildren(ui.note("Звуковой модуль Rafferty не отвечает, а звук меняет он. Перезапустите Spotify или переустановите Rafferty."));
        if (!st.dev) return now.replaceChildren(ui.note(st.online === null ? "Смотрю, куда идёт звук…" : "Не вижу, куда идёт звук. Включите наушники или колонки."));
        now.replaceChildren(ui.group(ui.row(p ? p.name : "Без коррекции", `Сейчас звук идёт на «${st.dev.name || "устройство без названия"}»`,
          p ? h("div", { class: "raf-row" }, ui.button(p.off ? "Включить" : "Сравнить без неё", () => save({ ...p, off: !p.off })), ui.button("Убрать", () => save(null))) : null)));
      };
      listeners.add(paintNow);
      paintNow(); status();
      let t = 0;
      const find = async () => {
        const q = input.value.trim();
        if (q.length < 2) return list.replaceChildren();
        if (!models) list.replaceChildren(ui.loading("Загружаю список моделей…"));
        let all_;
        try { all_ = await load(); } catch (e) { return list.replaceChildren(ui.note("Список моделей не скачался: " + e.message + ". Проверьте интернет и попробуйте ещё раз.")); }
        if (input.value.trim() !== q) return;
        const found = search(all_, q);
        if (!found.length) return list.replaceChildren(ui.note("Такой модели в базе нет. Попробуйте короче: только номер модели."));
        list.replaceChildren(ui.group(found.slice(0, 12).map((m) => h("div", { class: "raf-listrow" }, h("span", { title: "Замер: " + m[2] }, m[0]), ui.button("Выбрать", async (e) => {
          const b = e.currentTarget; b.disabled = true;
          try { await choose(m); input.value = ""; list.replaceChildren(); R.toast("Звук настроен под " + m[0], { kind: "ok" }); }
          catch (err) { b.disabled = false; R.toast("Не получилось: " + err.message, { kind: "err" }); }
        })))), found.length > 12 ? ui.note(`Ещё ${found.length - 12}. Уточните название.`) : null);
      };
      input.addEventListener("input", () => { clearTimeout(t); t = setTimeout(find, 180); });
      return box;
    };
    ctx.onStop(() => { this.panel = null; listeners.clear(); });
    if (DEV) R.devTests.headphones = async () => {
      await status();
      const l = await load(), f = search(l, "hd 650");
      const r = await fetch(AUTOEQ + f[0][1] + "/" + f[0][1].split("/").pop() + "%20ParametricEQ.txt");
      return { ...st, models: l.length, first: f.slice(0, 3).map((x) => x[0]), profile: profile(await r.text()) };
    };
  },
});
