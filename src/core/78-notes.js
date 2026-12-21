// «Что нового»: экран на весь Spotify. Открывается сам один раз после обновления, потом из настроек.
// Новая версия — новая запись сверху NOTES. Версии без записи обновляются молча.
//   items: [название, что это даёт, кнопка?, действие?, картинка?]

const NOTES = [
  ["0.9.11", [
    ["Rafferty на английском", "Язык берётся из Spotify, а сменить его можно в настройках. Перевод песен теперь тоже идёт на ваш язык.", "Сменить язык", () => hub.open("settings")],
  ], ["Spotify больше не тормозит: в версиях 0.9.8–0.9.10 любое изменение на странице пересчитывало её целиком", "Тексты на весь экран нагружают компьютер в несколько раз меньше", "«Моя волна» не замолкает после перезапуска Spotify и сама добавляет песни, даже если с первого раза не вышло"]],
  ["0.9.10", [
    ["Плашка слышит музыку", "Полоски на плашке двигаются под настоящий звук, от баса до высоких, и намного плавнее."],
  ], ["Под кнопкой плашки теперь видна точка, когда плашка включена", "Новое окно установщика: меньше текста и одна кнопка"]],
  ["0.9.9", [
    ["Плашка с песней", "Вверху экрана поверх всех окон видно, что играет. Наведите мышь, и появятся кнопки: назад, пауза, вперёд. Включается своей кнопкой в плеере.", "Включить", () => (R.pill && R.pill.shown() ? hub.selectPlugin("pill") : pillBtn.click())],
  ], ["Из плеера убрана кнопка мини-плеера Spotify. Вернуть её можно в «Скрыть лишнее»"]],
  ["0.9.8", [
    ["Поделитесь своим видом", "Настроили тексты под себя? Скопируйте код и отправьте другу: он вставит его и получит такой же вид.", "Открыть виды", () => lyrics.edit("presets")],
    ["Громкость прямо в текстах", "Подведите мышь к левому краю экрана, и появится вертикальный ползунок. Колесо мыши там тоже меняет громкость. Работает во всех сценах и в видах без обложки.", "Открыть тексты", () => lyrics.open()],
  ], ["Под кнопками «свернуть» и «закрыть» больше нет тёмного прямоугольника"]],
  ["0.9.7", [
    ["Перевод песен без лимитов", "Если у Spotify перевода нет, песню переводит сам компьютер. Текст никуда не отправляется, и считать песни в день больше не нужно. В первый раз скачается около 33 МБ.", "Включить перевод", () => lyrics.edit("sub")],
  ], ["Проверка обновлений больше не пишет, что модуля нет, пока он перезапускается"]],
  ["0.9.6", [
    ["Любой фон в любом виде текстов", "Обложка, дым, светлый, свой цвет или своё фото теперь есть и в обычном виде, и в сценах. Выбранный фон можно оставить при смене вида.", "Выбрать фон", () => lyrics.edit("bg")],
  ], []],
  ["0.9.5", [
    ["Чистка плейлиста быстрее", "Все найденные повторы или недоступные песни отмечаются одной кнопкой «Выбрать все».", "Открыть чистку", () => hub.selectPlugin("cleaner")],
  ], ["У обложек на главной в теме «Остров» больше не торчат цветные уголки"]],
  ["0.9.4", [
    ["Что нового видно сразу", "После обновления Rafferty один раз показывает этот экран. Открыть его снова можно в настройках, в разделе «Обновления»."],
  ], []],
  ["0.9.3", [
    ["Музыка с клавиатуры прямо из игры", "Лайк, следующая песня, пауза и громкость, даже когда Spotify свёрнут. Клавиши можно поменять. Если какую-то держит другая программа, Rafferty об этом напишет.", "Настроить клавиши", () => hub.selectPlugin("keys"), "keys"],
    ["Свёрнутый Spotify отдаёт память", "Через три минуты после сворачивания лишняя память возвращается Windows. Музыка продолжает играть.", "Открыть Турбо-режим", () => hub.selectPlugin("turbo")],
  ], ["Клавиши из игры и «Ровная громкость» работают сразу после включения", "Пауза из игры переехала на Ctrl + Alt + P"]],
  ["0.9.2", [
    ["Своё фото за текстом песни", "Поставьте любую картинку с компьютера и выберите размытие. Подходит и к обычному виду, и к сценам.", "Выбрать фото", () => lyrics.edit("bg")],
    ["Текст поверх окон одной кнопкой", "Кнопка в плеере показывает строку песни над браузером или игрой. Правый клик по ней открывает настройки.", "Открыть настройки", () => hub.selectPlugin("overlay")],
    ["Обновления при запуске", "Новая версия ищется при каждом запуске Spotify и ставится сама."],
  ], ["Полоса песни больше не стоит заполненной после смены вида"]],
  ["0.9.1", [
    ["Десять сцен для текстов", "Плеер, винил, кассета, полароид, афиша, снег и дождь. Слова появляются вместе с голосом, а цвета берутся из обложки.", "Выбрать сцену", () => lyrics.edit("presets"), "scenes"],
    ["Выделенные песни — сразу в плейлист", "Проведите по списку с зажатой кнопкой мыши. Внизу появится кнопка «В плейлист», а сами песни можно перетащить."],
    ["Всё для плейлистов на одной вкладке", "Умные плейлисты, сортировка, чистка, копия и перенос из других сервисов.", "Открыть вкладку", () => hub.open("lists")],
  ], ["Последняя песня не прячется под плеером в теме «Остров»", "Клик по номеру песни включает её, а не выделяет"]],
  ["0.9.0", [
    ["Новинки и вся дискография", "Свежие релизы ваших исполнителей собраны вместе, а на странице исполнителя есть все его релизы по годам.", "Смотреть новинки", () => { const t = document.querySelector(".raf-wv-tile.is-fresh"); t ? t.click() : hub.selectPlugin("releases"); }],
    ["Звук под ваши наушники", "Выберите модель, и Rafferty выправит её звук по замерам. У каждого устройства настройки свои.", "Найти свою модель", () => hub.selectPlugin("headphones")],
    ["Итоги года", "Карточка года, которой можно поделиться, и загрузка архива Spotify за прошлые годы.", "Открыть статистику", () => hub.open("stats")],
  ], []],
];

const notes = (R.notes = { el: null });
const NOTE_ART = {
  scenes: () => { const list = lyrics.previews ? lyrics.previews(["Плеер", "Винил", "Полароид", "Афиша"]) : []; return list.length ? h("div", { class: "raf-nt-scenes" }, list) : null; },
  keys: () => h("div", { class: "raf-nt-keys" }, [["K", "в любимые"], ["→", "следующая"], ["P", "пауза"], ["PageUp", "громче"]].map(([k, t]) => h("div", null, h("span", null, h("kbd", null, "Ctrl"), h("kbd", null, "Alt"), h("kbd", null, k)), h("small", null, t)))),
};
const versionOver = (a, b) => a.localeCompare(b, undefined, { numeric: true }) > 0;

// since — версия, после которой всё считается новым. Без неё новой считаем только последнюю
notes.open = (since) => {
  if (notes.el) return;
  const bg = h("canvas", { class: "raf-nt-bg" }), it = player.item(), cover = it && (R.imageUrl(it, "xlarge") || R.imageUrl(it, "small"));
  if (cover) R.softCover(cover, bg, { blur: 120, saturate: 1.5, brightness: 0.5 }).then(() => bg.classList.add("raf-in")).catch(() => {});
  const list = NOTES.filter(([v]) => !versionOver(v, VERSION)), fresh = list.filter(([v], i) => (since ? versionOver(v, since) : i === 0)).length;
  const go = (fn) => { notes.close(); setTimeout(() => { try { fn(); } catch (e) { warn("что нового", e); } }, 180); };
  const part = ([v, items, fixes]) => h("section", { class: "raf-nt-ver" }, h("h2", null, v), h("div", { class: "raf-nt-items" },
    items.map(([title, text, btn, fn, art]) => h("article", null, h("h3", null, title), h("p", null, text), art ? NOTE_ART[art]() : null, btn ? ui.button(btn, () => go(fn)) : null)),
    fixes.length ? h("article", { class: "raf-nt-fix" }, h("h3", null, "Исправлено"), h("ul", null, fixes.map((x) => h("li", null, x)))) : null));
  const done = ui.button("Продолжить", () => notes.close(), { kind: "primary" });
  const el = (notes.el = h("div", { class: "raf-notes", role: "dialog", "aria-modal": "true", "aria-label": "Что нового в Rafferty" }, bg, h("div", { class: "raf-nt-shade" }),
    h("header", { class: "raf-nt-top" }, h("span", { class: "raf-wordmark" }, "rafferty"), h("button", { class: "raf-iconbtn", "aria-label": "Закрыть", title: "Закрыть (Esc)", onClick: () => notes.close() }, icon("close", 20))),
    h("main", { class: "raf-nt-scroll", tabindex: "-1" }, h("div", { class: "raf-nt-in" },
      h("div", { class: "raf-nt-head" }, h("h1", null, "Что нового"), done),
      list.slice(0, Math.max(1, fresh)).map(part),
      list.length > Math.max(1, fresh) ? [h("h4", { class: "raf-nt-old" }, "В прошлых версиях"), list.slice(Math.max(1, fresh)).map(part)] : null))));
  notes.key = (e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); notes.close(); }
  };
  window.addEventListener("keydown", notes.key, true);
  document.body.append(el);
  requestAnimationFrame(() => el.classList.add("raf-in"));
  done.focus({ preventScroll: true });
};
notes.close = () => {
  const el = notes.el;
  if (!el) return;
  notes.el = null;
  window.removeEventListener("keydown", notes.key, true);
  el.classList.remove("raf-in");
  setTimeout(() => el.remove(), 300);
};
// Первый запуск новой версии. На только что установленном Rafferty рассказывать не о чем: для человека новое всё
notes.afterUpdate = (firstRun) => {
  const seen = settings.get("notes:seen");
  if (seen === VERSION) return;
  settings.set("notes:seen", VERSION);
  if (firstRun || (seen && !versionOver(VERSION, seen)) || !NOTES.some(([v]) => v === VERSION)) return;
  // Ждём, пока на Spotify посмотрят: его могли запустить свёрнутым
  const show = () => {
    if (document.hidden) return document.addEventListener("visibilitychange", show, { once: true });
    if (!document.querySelector(".raf-lyrics, .raf-compact, .raf-hub")) notes.open(seen || "0.9.0");   // до 0.9.4 виденную версию не запоминали
  };
  setTimeout(show, 1800);
};
