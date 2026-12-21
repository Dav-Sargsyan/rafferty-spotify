// Сцены для текстов на весь экран: карточка песни (плеер, винил, кассета, полароид, плашка), фон, частицы
// и слова, которые появляются вместе с голосом. Карточка раскрывается сама: в начале песни, в проигрышах
// и на паузе. Таймер один, на ближайшую смену вида: наклон, свет слов, пластинку, снег и полоски звука
// двигает браузер, без JS на каждый кадр.

const STAGE_STOP = new Set(("а без бы был была были было быть в вам вас весь во вот все всё всех вы где да даже для до его ее её если есть ещё же за и из или им их к как когда кто ли лишь меня мне мной мы на над надо нам нас не него нее неё нет ни них но ну о об от по под пока при про раз с сам свой своя свои себе себя со так там тебе тебя то тобой только ты тут у уже чем через что чтобы эта эти это этого этой этот я " +
  "a all am an and are as at be been but by can did do does for from had has have he her him his how i if in into is it its just me my no not of off oh on or our out she so some than that the their them then there they this to too up us was we were what when where who will with would you your").split(" "));

// Главное слово строки: самое длинное из значимых, при равенстве ближе к концу. Нет такого — −1
const stageKey = (words) => {
  if (words.length < 2) return -1;
  let best = -1, top = 0;
  words.forEach((w, i) => {
    const x = w.replace(/[^\p{L}\p{N}]/gu, ""), v = STAGE_STOP.has(x.toLowerCase()) ? 0 : x.length + (1.5 * i) / words.length;
    if (v >= 4 && v > top) { top = v; best = i; }
  });
  return best;
};

// Время слов внутри строки. У текстов есть только начало строк, поэтому делим строку по длине слов,
// а паузу после запятой и точки оставляем. Медленные строки не растягиваем до самой следующей.
const stageTiming = (words, dur) => {
  const cost = words.map((w) => 130 + 68 * [...w].length), rest = words.map((w, i) => (i < words.length - 1 && /[,.;:!?…—-]$/.test(w) ? 170 : 0));
  const sum = cost.reduce((a, b) => a + b, 0) + rest.reduce((a, b) => a + b, 0);
  const k = Math.min(dur * 0.94, sum * 1.3) / sum;
  let at = -90;   // чуть раньше голоса: иначе кажется, что слова опаздывают
  return words.map((w, i) => { const x = { at: Math.round(at), d: Math.round(clamp(cost[i] * k * 1.08, 150, 1100)) }; at += (cost[i] + rest[i]) * k; return x; });
};
// opt: { anim, marks, rows } — rows: [[размер, [номера слов]]] для крупных строк во всю ширину
const stageWords = (text, dur, { anim, marks, rows }) => {
  const words = text.split(/\s+/).filter(Boolean), t = stageTiming(words, dur), key = marks ? stageKey(words) : -1;
  const word = (i) => {
    const w = words[i], el = h("span", { class: "raf-ly-w" + (i === key ? " is-key" : ""), style: { "--at": t[i].at + "ms", "--wt": t[i].d + "ms", "--n": String([...w].length) } });
    if (anim === "type") el.append(h("span", null, w));
    else if (anim === "wave") el.append(...[...w].map((c, k) => h("i", { style: { "--i": String(k) } }, c)));
    else el.append(w);
    return el;
  };
  const line = (ids) => ids.flatMap((i, k) => (k ? [" ", word(i)] : [word(i)]));
  return rows ? rows.map(([size, ids]) => h("span", { class: "raf-ly-row", style: { fontSize: size.toFixed(1) + "px" } }, line(ids))) : line(words.map((_, i) => i));
};
// Поющуюся строку делим на буквы, чтобы они загорались по одной, а потом собираем обратно: лишние
// элементы держим только у одной строки. Арабские, индийские и подобные буквы меняют форму рядом
// с соседями, такие слова зажигаем целиком.
const JOINED = /[\u0590-\u109f\u1780-\u17ff\ufb1d-\ufefc]|\p{M}/u;
const lightLine = (el) => {
  const box = el.querySelector(".raf-ly-text");
  if (!box || el._lit) return;
  const cut = (text, at, all) => (JOINED.test(text) ? [text] : [...text]).map((c, k, l) => (/^\s+$/.test(c) ? c : h("i", { style: { "--x": ((at + k + 0.5) / (all || l.length)).toFixed(3) } }, c)));
  const words = [...box.querySelectorAll(".raf-ly-w")];
  el._lit = true;
  if (words.length) return words.forEach((w) => { if (!w.firstElementChild) w.replaceChildren(...cut(w.textContent, 0, 0)); });
  const text = box.textContent, all = [...text].length || 1;
  let at = 0;
  box.replaceChildren(...text.split(/(\s+)/).flatMap((w) => { const r = cut(w, at, all); at += [...w].length; return r; }));
};
const unlightLine = (el) => {
  if (!el._lit) return;
  el._lit = false;
  const words = el.querySelectorAll(".raf-ly-w"), box = el.querySelector(".raf-ly-text");
  if (words.length) words.forEach((w) => { w.textContent = w.textContent; }); else if (box) box.textContent = box.textContent;
};
// Крупные строки: сколько рядов взять, чтобы каждый растянулся на ширину и буквы вышли самыми большими
const stageRows = (words, font, { width, room, max }) => {
  const g = (stageRows.cv ||= document.createElement("canvas").getContext("2d"));
  g.font = font;
  const w = words.map((x) => g.measureText(x).width), gap = 26, one = Math.max(...w), whole = w.reduce((a, b) => a + b + gap, -gap);
  let best = null;
  for (let q = 1; q <= Math.min(6, words.length); q++) {
    const lim = Math.max(one, (whole / q) * 1.12), rows = [[]];
    let x = 0;
    w.forEach((v, i) => { if (x && x + v > lim) { rows.push([]); x = 0; } rows[rows.length - 1].push(i); x += v + gap; });
    let size = rows.map((r) => Math.min(max, (100 * width) / (r.reduce((a, i) => a + w[i] + gap, -gap) || 1)));
    const high = size.reduce((a, b) => a + b, 0) * 1.08;
    if (high > room) size = size.map((v) => (v * room) / high);
    const low = Math.min(...size);
    if (!best || low > best.low) best = { low, rows: rows.map((r, i) => [size[i], r]) };
  }
  return best.rows;
};

// Два приглушённых тёмных тона и светлый тёплый из обложки
const stageTones = async (url) => {
  const img = new Image();
  img.crossOrigin = "anonymous"; img.src = url;
  await img.decode();
  const c = h("canvas", { width: 40, height: 40 }), g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(img, 0, 0, 40, 40);
  const d = g.getImageData(0, 0, 40, 40).data, bins = Array.from({ length: 24 }, () => ({ w: 0, x: 0, y: 0, s: 0 }));
  for (let i = 0; i < d.length; i += 4) {
    const [r, gr, b] = [d[i] / 255, d[i + 1] / 255, d[i + 2] / 255], mx = Math.max(r, gr, b), df = mx - Math.min(r, gr, b);
    if (df < 0.04) continue;
    const hue = 60 * (mx === r ? ((gr - b) / df + 6) % 6 : mx === gr ? (b - r) / df + 2 : (r - gr) / df + 4), s = df / mx, w = (s + 0.05) * (mx + 0.15), q = bins[Math.floor(hue / 15) % 24], a = (hue * Math.PI) / 180;
    q.w += w; q.x += w * Math.cos(a); q.y += w * Math.sin(a); q.s += w * s;
  }
  const list = bins.filter((q) => q.w > 0).map((q) => ({ w: Math.sqrt(q.w), h: (Math.atan2(q.y, q.x) * 180) / Math.PI + (q.y < 0 ? 360 : 0), s: q.s / q.w })).sort((a, b) => b.w - a.w);
  const hsv = (hh, s, v) => { const f = (n) => { const k = (n + hh / 60) % 6; return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))); }; return `rgb(${f(5)}, ${f(3)}, ${f(1)})`; };
  const a = list[0];
  if (!a) return { base: "#17151a", warm: "#332f36", cool: "#262a35", key: "#ccb59e" };
  const far = (q) => Math.abs(((q.h - a.h + 540) % 360) - 180), b = list.slice(1, 5).filter((q) => q.w > a.w * 0.3).sort((x, y) => far(y) - far(x))[0];
  const warm = hsv(a.h, Math.min(a.s, 0.36), 0.24);
  const cool = b && far(b) > 25 ? hsv(b.h, Math.min(b.s, 0.34), 0.21) : a.h > 170 && a.h < 270 ? "#352a33" : "#262a35";
  return { base: "#17151a", warm, cool, key: `color-mix(in srgb, ${hsv(a.h, 0.3, 0.86)} 45%, #ccb59e)` };
};

// Свои цвета вместо цветов обложки
const STAGE_TONES = {
  snow: { base: "#10151d", warm: "#2a3a4c", cool: "#1f2c3f", key: "#a9c4da" },
  rain: { base: "#0f1318", warm: "#26313b", cool: "#1b2430", key: "#b9c7cf" },
  amber: { key: "#d9a066" },
};
const STAGE_OPTIONS = {
  card: [["player", "Плеер"], ["vinyl", "Винил"], ["cassette", "Кассета"], ["photo", "Полароид"], ["mini", "Плашка"], ["none", "Без карточки"]],
  back: [["glow", "Переливы"], ["cover", "Обложка"], ["smoke", "Дым"], ["solid", "Ровный"], ["paper", "Светлый"], ["color", "Свой цвет"], ["image", "Своё фото"]],
  lay: [["flow", "Лента"], ["center", "По центру"], ["big", "Крупно"], ["bottom", "Под карточкой"]],
  anim: [["light", "Свет по буквам"], ["karaoke", "Караоке"], ["fade", "Проявление"], ["rise", "Снизу вверх"], ["zoom", "Наезд"], ["type", "Печать"], ["wave", "Волна"]],
  fx: [["dust", "Пыль"], ["snow", "Снег"], ["rain", "Дождь"], ["stars", "Звёзды"], ["none", "Нет"]],
  tone: [["", "Из обложки"], ["amber", "Янтарь"], ["snow", "Зима"], ["rain", "Дождь"]],
};
const STAGE_KEYS = ["scene", ...Object.keys(STAGE_OPTIONS)];

// Картинки для частиц и дыма рисуем один раз, дальше их только двигаем
const stageRnd = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const stageCanvas = (w, hgt, draw) => { const c = h("canvas", { width: w, height: hgt }); draw(c.getContext("2d")); return `url(${c.toDataURL()})`; };
const stageBits = (kind, layer) => {
  const r = stageRnd(11 + layer * 97 + kind.length * 13);
  return stageCanvas(900, 900, (g) => {
    const n = { dust: 9, snow: 26, rain: 22, stars: 34 }[kind];
    for (let i = 0; i < n; i++) {
      const x = r() * 900, v = r(), y = kind === "stars" ? Math.pow(r(), 1.5) * 900 : r() * 900;
      if (kind === "rain") { const len = 34 + 34 * v, m = g.createLinearGradient(x, y, x - len * 0.08, y + len); m.addColorStop(0, "rgba(220,232,245,0)"); m.addColorStop(1, `rgba(220,232,245,${0.12 + 0.12 * v})`); g.strokeStyle = m; g.lineWidth = 1.3; g.beginPath(); g.moveTo(x, y); g.lineTo(x - len * 0.08, y + len); g.stroke(); continue; }
      const size = kind === "snow" ? 2.2 + 3 * v + layer : kind === "stars" ? 1.4 + 1.6 * v : 1.6 + 2 * v, a = kind === "snow" ? 0.3 + 0.35 * v : kind === "stars" ? 0.35 + 0.5 * v : 0.12 + 0.16 * v;
      for (const oy of [0, -900, 900]) { const m = g.createRadialGradient(x, y + oy, 0, x, y + oy, size); m.addColorStop(0, `rgba(245,248,255,${a})`); m.addColorStop(1, "rgba(245,248,255,0)"); g.fillStyle = m; g.fillRect(x - size, y + oy - size, size * 2, size * 2); }
    }
  });
};
// Дым: мягкий бесшовный шум, подкрашенный тоном обложки
const stageFog = (rgb, seed) => {
  const r = stageRnd(seed), N = 256, oct = [[4, 1], [8, 0.55], [16, 0.3], [32, 0.14]].map(([k, a]) => ({ k, a, v: Array.from({ length: k * k }, r) }));
  const at = (o, x, y) => { const fx = (x / N) * o.k, fy = (y / N) * o.k, i = Math.floor(fx), j = Math.floor(fy), s = (t) => t * t * (3 - 2 * t), u = s(fx - i), v = s(fy - j), q = (a, b) => o.v[((b + o.k) % o.k) * o.k + ((a + o.k) % o.k)]; return (q(i, j) * (1 - u) + q(i + 1, j) * u) * (1 - v) + (q(i, j + 1) * (1 - u) + q(i + 1, j + 1) * u) * v; };
  return stageCanvas(N, N, (g) => {
    const im = g.createImageData(N, N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const v = oct.reduce((s, o) => s + o.a * at(o, x, y), 0) / 1.99, k = (y * N + x) * 4;
      im.data[k] = rgb[0]; im.data[k + 1] = rgb[1]; im.data[k + 2] = rgb[2]; im.data[k + 3] = 255 * Math.pow(clamp((v - 0.43) / 0.35, 0, 1), 1.25) * 0.62;
    }
    g.putImageData(im, 0, 0);
  });
};
const stageGrain = () => stageCanvas(180, 180, (g) => {
  const im = g.createImageData(180, 180);
  for (let i = 0; i < im.data.length; i += 4) { im.data[i] = im.data[i + 1] = im.data[i + 2] = Math.random() * 255; im.data[i + 3] = 9; }
  g.putImageData(im, 0, 0);
});

// Полоса, которая идёт вместе с песней. Не CSS-переход: у скрытого элемента он сразу встаёт в конец,
// и полоса появлялась заполненной. Эта анимация знает своё время, даже пока её не видно.
const onScreen = (el) => el.isConnected && (!el.checkVisibility || el.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
const runWithSong = (el, from) => {
  const s = player.state, d = player.duration();
  let a = el._song;
  // Невидимое видеокарта не двигает, и браузер считал бы каждый его кадр на процессоре
  if (!onScreen(el)) { if (a) { a.cancel(); el._song = null; } return; }
  if (!a || a._d !== d || a.playState === "idle") {
    if (a) a.cancel();
    a = el._song = el.animate([{ transform: from }, { transform: "none" }], { duration: Math.max(1, d), fill: "both" });
    a._d = d;
  }
  a.playbackRate = (s && s.speed) || 1;
  a.currentTime = d ? clamp(player.position(), 0, d) : 0;
  !s || s.isPaused || !d ? a.pause() : a.play();
};

// Громкость пяти полосок по ходу песни, 0..1, шесть раз в секунду. Берём из анализа Spotify
const songLevels = (a, max = 6000) => {
  const N = Math.min(max, Math.ceil(a.dur * 6)), val = [0, 1, 2, 3, 4].map(() => new Float32Array(N));
  for (const s of a.segs) for (let i = Math.floor((s.t / a.dur) * N), z = Math.ceil(((s.t + s.d) / a.dur) * N); i < z && i < N; i++) for (let k = 0; k < 5; k++) val[k][i] = s.l * (0.35 + 0.65 * s.p[k]);
  return val.map((v) => { const top = [...v].sort((x, y) => x - y)[Math.floor(N * 0.95)] || 1; return v.map((x) => Math.min(1, x / top)); });
};

// api: { root(), data(), pos(), editing(), browsing(), loading(), scroller() }
const lyricStage = (ctx, api) => {
  const on = () => ctx.get("scene") === "stage", is = (k, ...v) => v.includes(ctx.get(k));
  const tri = (dir) => { const s = h("span", { class: "raf-lp-tri" }); s.innerHTML = `<svg viewBox="0 0 44 32"><path d="${dir < 0 ? "M22 0v32L0 16zM44 0v32L22 16z" : "M0 0v32l22-16zM22 0v32l22-16z"}"/></svg>`; return s; };
  const ctl = (cls, label, fn, ...kids) => h("button", { class: "raf-lp-b " + cls, "aria-label": label, title: label, onClick: (e) => { e.stopPropagation(); fn(); } }, kids);
  const prev = () => ctl("", "Предыдущая песня", () => player.prev(), tri(-1)), next = () => ctl("", "Следующая песня", () => player.next(), tri(1)), play = () => ctl("is-play", "Пауза и продолжить", () => player.toggle());

  // ---------- Управление: полоса, время, кнопки ----------
  const transport = (cls) => {
    const t = { run: h("div", { class: "raf-lp-run" }, h("i")), cur: h("span"), left: h("span"), play: play(), shuffle: ctl("raf-ly-mode", "Перемешивание", () => player.toggleShuffle(), icon("shuffle", 20)), repeat: ctl("raf-ly-mode", "Повтор", () => player.toggleRepeat(), icon("repeat", 20)) };
    const line = h("div", { class: "raf-lp-line", onClick: (x) => { const r = line.getBoundingClientRect(); player.seek(clamp((x.clientX - r.left) / r.width, 0, 1) * player.duration()); } }, t.run);
    t.el = h("div", { class: cls }, line, h("div", { class: "raf-lp-times" }, t.cur, t.left), h("div", { class: "raf-lp-ctl" }, t.shuffle, prev(), t.play, next(), t.repeat));
    return t;
  };
  // У винила, кассеты и полароида своих кнопок нет: полоска внизу появляется, когда двигают мышь
  const strip = transport("raf-lp-strip");

  // ---------- Карточки ----------
  const e = { names: [], artists: [], covers: [], trans: [] };
  const name = (tag) => { const x = h(tag); e.names.push(x); return x; }, artist = (tag) => { const x = h(tag); e.artists.push(x); return x; };
  const cover = (cls) => { const x = h("img", { class: cls, alt: "", decoding: "async" }); e.covers.push(x); return x; };
  const CARDS = {
    player: () => {
      const full = transport("raf-lp-trans");
      e.trans.push(full); e.quick = play();
      return [(e.cap = h("div", { class: "raf-lp-cap" }, "сейчас играет")), cover("raf-lp-cover"),
        h("div", { class: "raf-lp-mini" }, name("b"), artist("span")), (e.bars = h("div", { class: "raf-lp-bars", "aria-hidden": "true" }, [0, 1, 2, 3, 4].map(() => h("i")))),
        h("div", { class: "raf-lp-quick" }, prev(), e.quick, next()), h("div", { class: "raf-lp-full" }, name("b"), artist("span"), full.el)];
    },
    vinyl: () => [h("div", { class: "raf-vn" }, h("div", { class: "raf-vn-label" }, cover("")), h("i", { class: "raf-vn-gloss" }), h("i", { class: "raf-vn-hole" })), h("div", { class: "raf-lp-under" }, name("b"), artist("span"))],
    photo: () => [h("div", { class: "raf-ph" }, cover(""), name("b"), artist("span"))],
    cassette: () => {
      const reel = () => { const s = h("span", { class: "raf-cs-reel" }); s.innerHTML = `<svg viewBox="-40 -40 80 80"><circle r="40" fill="#e6e0d9"/><circle r="25" fill="#0f0e10"/>${[0, 1, 2, 3, 4, 5].map((k) => `<rect x="-4" y="15" width="8" height="14" fill="#e6e0d9" transform="rotate(${k * 60})"/>`).join("")}</svg>`; return s; };
      const hole = (x, y) => h("i", { class: "raf-cs-hole", style: { left: x + "px", top: y + "px" } });
      return [h("div", { class: "raf-cs" }, hole(19, 19), hole(743, 19), hole(19, 453), hole(743, 453),
        h("div", { class: "raf-cs-label" }, cover(""), h("div", { class: "raf-cs-top" }, name("b"), artist("span")), h("div", { class: "raf-cs-window" }, (e.tapeA = h("i", { class: "raf-cs-tape is-a" })), (e.tapeB = h("i", { class: "raf-cs-tape is-b" })), reel(), reel())),
        h("div", { class: "raf-cs-foot" }, [105, 175, 295, 365].map((x) => h("i", { style: { left: x + "px" } }))))];
    },
    none: () => [],
  };
  CARDS.mini = CARDS.player;
  const inner = h("div", { class: "raf-lp-in" }), el = h("section", { class: "raf-lp", "aria-label": "Сейчас играет" }, inner);
  let kind = null;
  const build = () => {
    const k = ctx.get("card");
    if (kind === k) return;
    kind = k;
    Object.assign(e, { names: [], artists: [], covers: [], trans: [strip], cap: null, bars: null, quick: null, tapeA: null, tapeB: null });
    inner.replaceChildren(...CARDS[k]());
    el.dataset.card = k === "mini" ? "player" : k;
  };

  // Громкость колесом мыши над карточкой
  let capT = 0, capText = "сейчас играет";
  const caption = (t) => { capText = t; if (!capT && e.cap) e.cap.textContent = t; };
  el.addEventListener("wheel", async (x) => {
    x.preventDefault(); x.stopPropagation();
    const pb = R.svc("PlaybackAPI");
    if (!pb) return;
    const v = clamp(Math.round((Number(await pb.getVolume()) + (x.deltaY < 0 ? 0.05 : -0.05)) * 20) / 20, 0, 1), root = api.root();
    pb.setVolume(v);
    const t = `громкость ${Math.round(v * 100)}%`;
    if (e.cap && root && root.classList.contains("lp-full")) e.cap.textContent = t; else R.toast(t[0].toUpperCase() + t.slice(1), { ms: 900 });
    clearTimeout(capT); capT = setTimeout(() => { capT = 0; if (e.cap) e.cap.textContent = capText; }, 1400);
  }, { passive: false });

  // ---------- Когда раскрыта карточка ----------
  let gaps = [], hold = 0, clock = 0;
  const plan = () => {
    const d = api.data(), s = d && d.synced;
    gaps = [];
    if (!s) return;
    const words = s.map((l, i) => ({ ...l, i })).filter((l) => l.text), first = words[0];
    if (!first) return;
    if (first.t > 2600) gaps.push([-1e9, first.t - 800]);
    words.forEach((l, k) => {
      const after = s[l.i + 1], nx = words[k + 1], len = l.text.split(/\s+/).reduce((a, w) => a + 170 + 90 * w.length, 0);
      const end = after && !after.text ? after.t : Math.min(l.t + len, after ? after.t : Infinity), from = end + 1300, to = nx ? nx.t - 800 : Infinity;
      if (to - from > 6500) gaps.push([from, to]);
    });
  };
  const paint = () => {
    clearTimeout(clock);
    const root = api.root();
    if (!root || !on()) return;
    const d = api.data(), s = player.state, now = performance.now(), p = api.pos(), paused = !!(s && s.isPaused), edit = api.editing();
    const text = d && (d.synced || d.plain), flat = is("card", "mini", "none"), stay = is("lay", "bottom") && !flat;
    const gap = gaps.some(([a, b]) => p >= a && p < b);
    const open = flat || stay ? false : edit ? edit === "cover" : !text ? true : d.plain && !d.synced ? false : api.browsing() ? false : paused || now < hold || gap;
    root.classList.toggle("lp-open", open);
    root.classList.toggle("lp-full", open || stay);
    root.classList.toggle("lp-rest", gap && !edit && !api.browsing());   // никто не поёт
    caption(d && d.instrumental ? "без слов" : d === null && !api.loading() ? "текста пока нет" : paused ? "на паузе" : "сейчас играет");
    // Ближайшая смена вида
    const sp = (s && s.speed) || 1, at = [];
    if (hold > now) at.push(hold - now);
    if (!paused) for (const [a, b] of gaps) for (const x of [a, b]) if (x > p && x < 1e9) at.push((x - p) / sp);
    if (at.length) clock = setTimeout(paint, Math.max(30, Math.min(...at) + 20));
  };

  const tick = () => {
    const p = player.position(), d = player.duration(), k = d ? clamp(p / d, 0, 1) : 0;
    for (const t of e.trans) { setText(t.cur, fmtTime(p)); setText(t.left, "-" + fmtTime(Math.max(0, d - p))); }
    settle();
    if (e.tapeA) { e.tapeA.style.scale = String((104 - 42 * k) / 104); e.tapeB.style.scale = String((62 + 42 * k) / 104); }
  };
  // Раз в секунду и сразу после движения мыши: что появилось — запускаем, что скрылось — останавливаем
  const settle = () => {
    const s = player.state, live = !!s && !s.isPaused;
    for (const { run } of e.trans) if (!!run._song !== onScreen(run)) runWithSong(run, "translateX(-100%)");
    if (bars.length) { const show = live && on() && onScreen(e.bars); if (show !== (bars[0].playState === "running")) for (const a of bars) { if (show) { a.currentTime = player.position(); a.play(); } else a.pause(); } }
  };
  const progress = () => {
    const s = player.state, p = player.position(), paused = !s || s.isPaused;
    for (const { run } of e.trans) runWithSong(run, "translateX(-100%)");
    tick();
    for (const b of [...e.trans.map((t) => t.play), e.quick]) if (b) b.replaceChildren(icon(paused ? "play" : "pause", 24));
    for (const a of bars) { a.currentTime = p; a.playbackRate = (s && s.speed) || 1; paused || !on() || !onScreen(e.bars) ? a.pause() : a.play(); }
    paint();
  };

  // ---------- Полоски звука: громкость и ноты песни, посчитанные Spotify ----------
  let bars = [];
  const loadBars = async (item) => {
    bars.forEach((a) => a.cancel()); bars = [];
    const box = e.bars;
    if (!box) return;
    box.classList.add("is-loose");
    const a = await getAnalysis(item).catch(() => null);
    if (!a || !api.root() || !on() || e.bars !== box || !player.item() || player.item().uri !== item.uri) return;
    const val = songLevels(a, 1600);
    bars = [...box.children].map((b, k) => b.animate(Array.from(val[k], (v) => ({ transform: `scaleY(${(0.16 + 0.84 * v).toFixed(2)})` })), { duration: a.dur * 1000, fill: "both" }));
    box.classList.remove("is-loose");
    progress();
  };

  // ---------- Фон ----------
  const bits = [0, 1, 2].map((k) => h("div", { class: "raf-lp-bits", "data-l": String(k) })), fog = [0, 1].map((k) => h("div", { class: "raf-lp-fog", "data-l": String(k) })), grainEl = h("div", { class: "raf-lp-grain" });
  const back = [...fog, ...bits, h("div", { class: "raf-lp-dim" }), grainEl];
  let bitsKind = null, fogKey = null;
  const paintBack = () => {
    const root = api.root(), fx = ctx.get("fx");
    if (!root) return;
    if (on() && !grainEl.style.backgroundImage) grainEl.style.backgroundImage = stageGrain();
    if (on() && bitsKind !== fx) { bitsKind = fx; bits.forEach((b, k) => { b.style.backgroundImage = fx === "none" ? "" : stageBits(fx, k); }); }
    if (api.kind() !== "smoke") return;
    const c = getComputedStyle(root), key = c.getPropertyValue("--lp-warm") + c.getPropertyValue("--lp-cool");
    if (fogKey === key) return;
    fogKey = key;
    const rgb = (v) => { const g = h("canvas", { width: 1, height: 1 }).getContext("2d"); g.fillStyle = v; g.fillRect(0, 0, 1, 1); return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3).map((x) => Math.min(255, Math.round(x * 1.75 + 8))); };
    fog.forEach((f, k) => { f.style.backgroundImage = stageFog(rgb(c.getPropertyValue(k ? "--lp-cool" : "--lp-warm").trim()), 5 + k * 40); });
  };

  // Верхние кнопки, управление и курсор прячутся, пока мышь не трогают
  let idleT = 0;
  const wake = () => {
    const root = api.root();
    if (!root) return;
    if (root.classList.contains("is-idle")) setTimeout(settle, 90);
    root.classList.remove("is-idle"); clearTimeout(idleT);
    if (on()) idleT = setTimeout(() => { const r = api.root(); if (r && on() && !api.editing() && !r.querySelector(":is(.raf-ly-top, .raf-lp-strip) :is(:focus-visible, :hover)")) r.classList.add("is-idle"); }, 2600);
  };

  let lastUri = null, tones = {};
  const paintTones = () => {
    const r = api.root(), t = { ...tones, ...(on() ? STAGE_TONES[ctx.get("tone")] : null) };
    if (!r) return;
    for (const k of ["base", "warm", "cool", "key"]) t[k] ? r.style.setProperty("--lp-" + k, t[k]) : r.style.removeProperty("--lp-" + k);
    paintBack();
  };
  const song = (item, quiet) => {
    if (!on() || !item) return;
    build();
    const big = R.imageUrl(item, "xlarge") || R.imageUrl(item, "large");
    e.covers.forEach((x) => { if (big && x.src !== big) x.src = big; });
    e.names.forEach((x) => { x.textContent = item.name || ""; });
    e.artists.forEach((x) => { x.textContent = player.artists(item); });
    if (lastUri === item.uri) return;
    lastUri = item.uri;
    if (!quiet) { hold = performance.now() + 1500; gaps = []; }
    loadBars(item);
  };
  // Цвета обложки нужны и обычному виду: на них держится дым
  let toneUri = null;
  const tone = (item) => {
    const small = item && R.imageUrl(item, "small");
    if (!small || toneUri === item.uri) return;
    toneUri = item.uri;
    stageTones(small).then((t) => { if (toneUri === item.uri) { tones = t; paintTones(); } }).catch(() => {});
  };

  // ---------- Строка: слова со своим временем ----------
  const measure = () => {
    const f = ctx.get("font"), w = innerWidth, hh = innerHeight - (api.editing() ? 280 : 0);
    return { font: `${ctx.get("italic") ? "italic " : ""}${ctx.get("weight")} 100px ${f ? `"${f}", ` : ""}${getComputedStyle(api.root()).fontFamily}`, width: Math.min(w * 0.8, 1280), room: hh * (is("card", "none") ? 0.62 : 0.52), max: hh * 0.27 * (ctx.get("fontSize") / 64) };
  };
  const line = (text, dur) => {
    const words = text.split(/\s+/).filter(Boolean), cs = ctx.get("upper") ? (x) => x.toUpperCase() : ctx.get("lower") ? (x) => x.toLowerCase() : (x) => x;
    return stageWords(text, dur, { anim: ctx.get("anim"), marks: ctx.get("keyWord"), rows: is("lay", "big") ? stageRows(words.map(cs), measure().font, measure()) : null });
  };
  const size = () => { const r = api.root(); if (r) r.style.setProperty("--u", String(is("lay", "bottom") ? clamp((innerHeight - 330) / 1030, 0.26, 0.56) : clamp((innerHeight - 220) / 1030, 0.28, 0.622))); };
  return {
    el, back, strip: strip.el, on, plan, paint, progress, tick, settle, song, wake, line, size, paintTones, tone,
    get modes() { return e.trans; },
    anchor: () => (!on() ? 0.4 : is("lay", "bottom") && !is("card", "mini", "none") ? 0.84 : is("lay", "flow") ? 0.5 : is("card", "none") ? 0.47 : 0.54),
    attrs: (root) => { for (const k of Object.keys(STAGE_OPTIONS)) root.dataset[k] = ctx.get(k); },
    start: () => { if (!on()) return; build(); size(); paintTones(); wake(); },
    restage: () => { kind = null; lastUri = null; },
    reset: () => { lastUri = toneUri = null; hold = 0; clearTimeout(clock); clearTimeout(idleT); bars.forEach((a) => a.cancel()); bars = []; },
  };
};
