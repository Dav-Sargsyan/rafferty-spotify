// Два языка в одной сборке. Тексты в исходниках русские, английские лежат в src/i18n/en.json:
//   { "русская строка": "english", "«{0}» установлен": "“{0}” installed", "служебное": null }
// {0}, {1} — места вставок ${…}; null — оставить как есть (журнал, поисковые запросы, селекторы).
// При сборке каждая такая строка становится выбором (EN ? "english" : "русская"), поэтому на скорость
// это не влияет. Нет перевода — сборка останавливается и показывает, чего не хватает.

const RU = /[а-яё«»№]/i;
const WORD = /[\w$]/;
const KEYWORD = /^(return|typeof|case|in|of|delete|void|throw|new|else|do)$/;

// Строки и шаблоны в JS. Комментарии и регулярные выражения пропускаем
export function scan(src) {
  let i = 0;
  const code = (out, inner) => {
    let depth = 0, prev = "";   // prev — последний значимый знак: после него «/» это деление или начало регулярки
    while (i < src.length) {
      const c = src[i], d = src[i + 1];
      if (/\s/.test(c)) { i++; continue; }
      if (c === "/" && d === "/") { while (i < src.length && src[i] !== "\n") i++; continue; }
      if (c === "/" && d === "*") { i = src.indexOf("*/", i) + 2; continue; }
      if (c === '"' || c === "'") {
        const s = i++;
        while (src[i] !== c) i += src[i] === "\\" ? 2 : 1;
        i++; out.push({ s, e: i, parts: [src.slice(s + 1, i - 1)], quote: c, inner: [], key: /[{,]$/.test(prev) && /^\s*:/.test(src.slice(i, i + 20)) }); prev = "x"; continue;
      }
      if (c === "`") { out.push(template()); prev = "x"; continue; }
      if (c === "/") {
        if (prev === "" || /[(,=:[!&|?{};+\-*%~^<>]$/.test(prev) || KEYWORD.test(prev)) {
          let set = false;
          for (i++; src[i] !== "/" || set; i++) { if (src[i] === "\\") i++; else if (src[i] === "[") set = true; else if (src[i] === "]") set = false; }
          i++; while (WORD.test(src[i])) i++;
          prev = "x"; continue;
        }
        i++; prev = "/"; continue;
      }
      if (WORD.test(c)) { const s = i; while (i < src.length && WORD.test(src[i])) i++; const w = src.slice(s, i); prev = KEYWORD.test(w) ? w : "x"; continue; }
      if (c === "{") depth++;
      if (c === "}") { if (inner && !depth) return; depth--; }
      prev = c === ")" || c === "]" ? "x" : c === "}" ? ";" : c;
      i++;
    }
  };
  const template = () => {
    const t = { s: i, parts: [], quote: "`", inner: [] };
    let from = ++i;
    while (src[i] !== "`") {
      if (src[i] === "\\") { i += 2; continue; }
      if (src[i] === "$" && src[i + 1] === "{") {
        t.parts.push(src.slice(from, i)); i += 2;
        const e = { s: i, list: [] }; code(e.list, true); e.e = i; t.inner.push(e);
        from = ++i; continue;
      }
      i++;
    }
    t.parts.push(src.slice(from, i)); t.e = ++i;
    return t;
  };
  const list = []; code(list, false); return list;
}

const text = (raw, quote) => (0, eval)(quote + raw.replace(/\r\n/g, "\n") + quote);
const keyOf = (t) => t.parts.map((p, k) => (k ? `{${k - 1}}` : "") + text(p, t.quote)).join("");
const isRu = (t) => t.parts.some((p) => RU.test(p));

export function translate(src, dict, file, missing, used) {
  const render = (from, to, list) => {
    let out = "", at = from;
    for (const t of list) { out += src.slice(at, t.s) + one(t); at = t.e; }
    return out + src.slice(at, to);
  };
  const one = (t) => {
    const inner = t.inner.map((e) => render(e.s, e.e, e.list));
    const same = t.quote + t.parts.map((p, k) => (k ? "${" + inner[k - 1] + "}" : "") + p).join("") + t.quote;
    if (!isRu(t)) return same;
    const key = keyOf(t);
    used.add(key);
    if (!(key in dict)) { missing.push(`${file}:${src.slice(0, t.s).split("\n").length}  ${JSON.stringify(key)}`); return same; }
    const en = dict[key];
    if (en === null) return same;
    if (!t.inner.length) return (t.key ? (x) => `[${x}]` : (x) => `(${x})`)(`EN?${JSON.stringify(en)}:${same}`);   // имя поля объекта пишем в скобках [ ]
    const esc = (s) => s.replace(/[\\`]/g, "\\$&").replace(/\$\{/g, "\\${");
    return "(EN?`" + en.split(/(\{\d+\})/).map((p) => { const m = /^\{(\d+)\}$/.exec(p); return m && inner[m[1]] !== undefined ? "${" + inner[m[1]] + "}" : esc(p); }).join("") + "`:" + same + ")";
  };
  return render(0, src.length, scan(src));
}
