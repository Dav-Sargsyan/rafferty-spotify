// Вторая строка под текстом песни: перевод на русский и произношение латиницей.
// Перевод берём у Spotify, если он есть для песни. Сторонний переводчик (MyMemory) работает только
// с разрешения в настройках: текст песни уходит на его сервер. Готовое храним на диске.
// Произношение для корейского, японской азбуки, греческого, грузинского и армянского считаем сами;
// для японского с иероглифами и китайского ищем запись латиницей в LRCLIB.

const SUB_KEYS = ["trans", "transWeb", "say"];
const subOn = (k) => settings.get("p:lyrics:" + k, false);

// ---------- Произношение ----------
const KO_L = "g kk n d tt r m b pp s ss - j jj ch k t p h".split(" ").map((x) => (x === "-" ? "" : x));
const KO_V = "a ae ya yae eo e yeo ye o wa wae oe yo u wo we wi yu eu ui i".split(" ");
const KO_T = ["", ..."k k k n n n t l k m l l l p l m p p t t ng t t k t p -".split(" ").map((x) => (x === "-" ? "" : x))];
// Перед гласной конец слога переходит в следующий: [что осталось, что перешло]
const KO_LINK = [["", ""], ..."-g -kk k,s -n n,j -n -d -r l,g l,m l,b l,s l,t l,p -r -m -b p,s -s -ss ng, -j -ch -k -t -p -".split(" ").map((x) => (x[0] === "-" ? ["", x.slice(1)] : x.split(",")))];
const KO_NASAL = { k: "ng", t: "n", p: "m" };
function sayKorean(text) {
  const syl = [...text].map((c) => { const n = c.codePointAt(0) - 0xac00; return n >= 0 && n < 11172 ? [Math.floor(n / 588), Math.floor((n % 588) / 28), n % 28] : c; });
  let out = "", lead = null;
  syl.forEach((s, i) => {
    if (typeof s === "string") { out += s; lead = null; return; }
    const next = Array.isArray(syl[i + 1]) ? syl[i + 1] : null;
    let [l, v, t] = s, end = KO_T[t];
    out += (lead ?? KO_L[l]) + KO_V[v];
    lead = null;
    if (next && t) {
      const n = next[0], nl = KO_L[n];
      if (n === 11) {
        [end, lead] = KO_LINK[t];
        if (next[1] === 20 && (t === 7 || t === 25)) lead = t === 7 ? "j" : "ch";
      } else if ([6, 15, 27].includes(t) && [0, 3, 12].includes(n)) { lead = { 0: "k", 3: "t", 12: "ch" }[n]; end = t === 6 ? "n" : t === 15 ? "l" : ""; }
      else if (n === 18 && KO_NASAL[end]) { lead = end; end = ""; }
      else if (n === 5) { if (KO_NASAL[end]) { end = KO_NASAL[end]; lead = "n"; } else if (end === "n" || end === "l") { end = "l"; lead = "l"; } else lead = "n"; }
      else if (n === 2 && end === "l") lead = "l";
      else if ((n === 2 || n === 6) && KO_NASAL[end]) { end = KO_NASAL[end]; lead = nl; }
    }
    out += end;
  });
  return out;
}

const KANA = {};
("あa いi うu えe おo かka きki くku けke こko さsa しshi すsu せse そso たta ちchi つtsu てte とto なna にni ぬnu ねne のno はha ひhi ふfu へhe ほho まma みmi むmu めme もmo やya ゆyu よyo らra りri るru れre ろro わwa ゐi ゑe をo んn " +
  "がga ぎgi ぐgu げge ごgo ざza じji ずzu ぜze ぞzo だda ぢji づzu でde どdo ばba びbi ぶbu べbe ぼbo ぱpa ぴpi ぷpu ぺpe ぽpo ゔvu ぁa ぃi ぅu ぇe ぉo ゃya ゅyu ょyo ゎwa ゕka ゖke").split(" ").forEach((x) => (KANA[x[0]] = x.slice(1)));
const SMALL_Y = "ゃゅょ", SMALL_V = "ぁぃぅぇぉ";
function sayKana(text) {
  const src = [...text].map((c) => { const n = c.charCodeAt(0); return n >= 0x30a1 && n <= 0x30f6 ? String.fromCharCode(n - 0x60) : c; });
  let out = "", twice = false;
  src.forEach((c, i) => {
    if (c === "っ") { twice = true; return; }
    if (c === "ー") { const v = /[aeiou]$/.exec(out); if (v) out += v[0]; return; }
    let r = KANA[c];
    if (r === undefined) { out += { "、": ", ", "。": ". ", "　": " ", "「": "“", "」": "”", "・": " ", "！": "!", "？": "?", "～": "~" }[c] ?? c; twice = false; return; }
    const prev = src[i - 1];
    if (SMALL_Y.includes(c) && prev && /i$/.test(KANA[prev] || "")) { out = out.slice(0, -1) + (/(sh|ch|j)i$/.test(KANA[prev]) ? r.slice(1) : r); return; }
    if (SMALL_V.includes(c) && prev && KANA[prev]) { out = prev === "う" ? out.slice(0, -1) + "w" + r : out.replace(/[aeiou]$/, "") + r; return; }
    if (twice) { r = (r.startsWith("ch") ? "t" : r[0]) + r; twice = false; }
    out += r;
  });
  return out.replace(/ {2,}/g, " ").trim();
}
const letters = (s) => new Map(s.split(" ").map((x) => [x[0], x.slice(1)]));
const SAY_GE = letters("აa ბb გg დd ეe ვv ზz თt იi კk' ლl მm ნn ოo პp' ჟzh რr სs ტt' უu ფp ქk ღgh ყq' შsh ჩch ცts ძdz წts' ჭch' ხkh ჯj ჰh");
const SAY_AM = letters("աa բb գg դd եe զz էe ըy թt ժzh իi լl խkh ծts կk հh ձdz ղgh ճch մm յy նn շsh ոo չch պp ջj ռr սs վv տt րr ցts ւv փp քk օo ֆf ևev");
const SAY_GR = letters("αa βv γg δd εe ζz ηi θth ιi κk λl μm νn ξx οo πp ρr σs ςs τt υy φf χch ψps ωo άa έe ήi ίi όo ύy ώo ϊi ϋy ΐi ΰy");
const byLetters = (map, text, pairs) => {
  let t = text.toLowerCase();
  for (const [a, b] of pairs || []) t = t.replaceAll(a, b);
  t = [...t].map((c) => map.get(c) ?? c).join("");
  return t.charAt(0).toUpperCase() + t.slice(1);
};
const HAN = /[\u3400-\u4dbf\u4e00-\u9fff々]/, KANA_RE = /[\u3041-\u30ff]/, HANGUL = /[\uac00-\ud7a3]/;
// Строка → латиница; null, если сами прочитать не можем (иероглифы); "" — читать нечего
const sayLine = (t) => {
  if (!t) return "";
  if (HAN.test(t)) return null;
  if (HANGUL.test(t)) return sayKorean(t);
  if (KANA_RE.test(t)) return sayKana(t);
  if (/[\u10d0-\u10ff]/.test(t)) return byLetters(SAY_GE, t);
  if (/[\u0531-\u0587]/.test(t)) return byLetters(SAY_AM, t, [["ու", "u"]]);
  if (/[\u0370-\u03ff]/.test(t)) return byLetters(SAY_GR, t, [["ου", "u"], ["ού", "u"], ["αι", "e"], ["αί", "e"], ["ει", "i"], ["εί", "i"], ["οι", "i"], ["οί", "i"], ["μπ", "b"], ["ντ", "d"], ["γγ", "ng"], ["γκ", "g"], ["τζ", "tz"]]);
  return "";
};
const nearest = (list, t, max = 1500) => { let best = null, d = max; for (const x of list) { const k = Math.abs(x.t - t); if (k < d) { d = k; best = x; } } return best; };
// Какая доля букв a по порядку встречается в b (запись латиницей это или перевод)
const inOrder = (a, b) => {
  const x = a.replace(/[^a-z]/g, ""), y = b.toLowerCase().replace(/[^a-z]/g, "");
  if (!x) return null;
  let prev = new Uint16Array(y.length + 1);
  for (let i = 1; i <= x.length; i++) { const row = new Uint16Array(y.length + 1); for (let j = 1; j <= y.length; j++) row[j] = x[i - 1] === y[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], row[j - 1]); prev = row; }
  return (prev[y.length] / x.length) * Math.min(1, (x.length * 4) / Math.max(1, y.length));
};
const latinFromLrclib = async (item, synced, ms) => {
  const r = await fetch("https://lrclib.net/api/search?" + new URLSearchParams({ track_name: item.name, artist_name: (item.artists && item.artists[0] && item.artists[0].name) || "" }));
  if (!r.ok) return null;
  const cjk = new RegExp(`${HAN.source}|${KANA_RE.source}|${HANGUL.source}`);
  for (const x of await r.json()) {
    if (!x.syncedLyrics || cjk.test(x.syncedLyrics) || (ms && Math.abs(x.duration * 1000 - ms) > 4000)) continue;
    const l = parseLrc(x.syncedLyrics);
    if (!l) continue;
    const marks = [], named = /roman|pinyin|romaji/i.test(`${x.trackName} ${x.albumName}`);
    for (const a of synced) {
      const own = sayKana(a.text).replace(new RegExp(HAN.source, "g"), ""), b = nearest(l, a.t);
      const s = b && b.text && KANA_RE.test(a.text) ? inOrder(own, b.text) : null;
      if (s != null) marks.push(s);
    }
    const avg = marks.reduce((p, c) => p + c, 0) / (marks.length || 1);
    if (marks.length >= 3 ? avg > 0.72 : named) return l;
  }
  return null;
};
const sayAll = async (item, data, texts, ms) => {
  const out = texts.map(sayLine);
  if (out.includes(null) && data.synced) {
    const l = await latinFromLrclib(item, data.synced, ms).catch((e) => { warn("произношение", e); return null; });
    if (l) data.synced.forEach((a, i) => { if (a.text && out[i] !== "") { const b = nearest(l, a.t); if (b && b.text) out[i] = b.text; } });
  }
  return out.map((x) => x || "");
};

// ---------- Перевод ----------
const isRussian = (texts) => { const t = texts.join(" "), cyr = (t.match(/[а-яё]/gi) || []).length, all = (t.match(/\p{L}/gu) || []).length; return !all || cyr / all > 0.6; };
const plainKey = (t) => String(t || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const trSpotify = async (item, data, texts) => {
  const id = /^spotify:track:(\w+)$/.exec(item.uri);
  if (!id || spotifyLyricsBlocked) return null;
  const r = await R.spotifyFetch(`https://spclient.wg.spotify.com/color-lyrics/v2/track/${id[1]}?format=json&vocalRemoval=false&market=from_token`);
  if (!r.ok) return null;
  const l = (await r.json()).lyrics || {}, alt = (l.alternatives || []).find((x) => /^ru/i.test(x.language || ""));
  if (!alt || !alt.lines || !l.lines) return null;
  const val = (x) => (typeof x === "string" ? x : (x && x.words) || ""), src = l.lines.map((x, i) => ({ t: Number(x.startTimeMs) || 0, key: plainKey(x.words), tr: val(alt.lines[i]) })), byText = new Map(src.map((x) => [x.key, x.tr]));
  const out = texts.map((t, i) => { if (!t) return ""; const near = data.synced && l.syncType === "LINE_SYNCED" ? nearest(src, data.synced[i].t, 1200) : null; return byText.get(plainKey(t)) || (near && near.tr) || ""; });
  return out.filter(Boolean).length >= texts.filter(Boolean).length * 0.5 ? out : null;
};
let webEmptyUntil = 0;
const trWeb = async (item, texts) => {
  const key = "tr:" + idOf(item.uri), have = (await store.get(key)) || {}, bytes = (s) => new TextEncoder().encode(s).length;
  const need = [...new Set(texts.filter((t) => t && /\p{L}/u.test(t) && !(t in have) && bytes(t) < 480))], parts = [[]];
  for (const t of need) { const last = parts[parts.length - 1]; if (last.length && bytes(last.join("\n") + "\n" + t) > 480) parts.push([t]); else last.push(t); }
  const ask = async (q) => {
    const j = await (await fetch("https://api.mymemory.translated.net/get?" + new URLSearchParams({ q, langpair: "autodetect|ru" }))).json();
    const text = (j.responseData && j.responseData.translatedText) || "";
    if (Number(j.responseStatus) === 429 || j.quotaFinished || /^MYMEMORY WARNING/i.test(text)) { webEmptyUntil = Date.now() + 3600e3; throw new Error("на сегодня лимит переводов закончился"); }
    if (Number(j.responseStatus) !== 200) throw new Error(j.responseDetails || "HTTP " + j.responseStatus);
    return text;
  };
  let note = "", fresh = false;
  if (need.length && Date.now() < webEmptyUntil) note = "лимит переводов на сегодня закончился";
  else if (need.length) try {
    for (const p of parts) {
      const l = (await ask(p.join("\n"))).split(/\r?\n/).map((x) => x.trim());
      // Сервис иногда склеивает строки: тогда каждую спрашиваем отдельно
      if (l.length === p.length) p.forEach((t, i) => (have[t] = l[i])); else for (const t of p) have[t] = (await ask(t)).trim();
      fresh = true;
    }
  } catch (e) { note = e.message; warn("перевод", e); }
  if (fresh) store.set(key, have).catch(() => {});
  return { lines: texts.map((t) => have[t] || ""), note };
};

const subCache = new Map();
// → { tr: [], say: [], from, note } — строки под каждой строкой текста
lyrics.layers = (item, data, ms) => {
  const texts = data && !data.instrumental ? (data.synced ? data.synced.map((l) => l.text) : data.plain || []) : [];
  if (!item || !texts.length || !(subOn("trans") || subOn("say"))) return Promise.resolve(null);
  const key = [item.uri, texts.length, ...SUB_KEYS.map(subOn)].join("|");
  if (subCache.has(key)) return subCache.get(key);
  const p = (async () => {
    const out = { tr: null, say: null, from: "", note: "", russian: isRussian(texts) };
    if (subOn("say")) { const s = await sayAll(item, data, texts, ms || 0); if (s.some(Boolean)) out.say = s; }
    if (subOn("trans") && !out.russian) {
      out.tr = await trSpotify(item, data, texts).catch((e) => { warn("перевод Spotify", e); return null; });
      if (out.tr) out.from = "перевод Spotify";
      else if (subOn("transWeb")) {
        const w = await trWeb(item, texts);
        if (w.lines.some(Boolean)) { out.tr = w.lines; out.from = "перевод MyMemory"; }
        out.note = w.note;
      } else out.note = "none";
      // Перевод, который повторяет строку, не нужен
      if (out.tr) out.tr = out.tr.map((x, i) => (plainKey(x) === plainKey(texts[i]) ? "" : x));
    }
    return out;
  })();
  subCache.set(key, p);
  p.then((x) => { if (x.note && x.note !== "none") subCache.delete(key); }, () => subCache.delete(key));
  if (subCache.size > 20) subCache.delete(subCache.keys().next().value);
  return p;
};
// Для текста поверх окон: одна строка под строкой, перевод важнее произношения
lyrics.extra = async (item, data) => {
  const x = await lyrics.layers(item, data, player.duration());
  return x && (x.tr || x.say) ? (x.tr || x.say).map((t, i) => t || (x.say && x.say[i]) || "") : null;
};
SUB_KEYS.forEach((k) => settings.on("p:lyrics:" + k, () => lyrics.events.emit("extra")));

if (DEV) R.devTests.sublines = async () => ({
  ko: ["사랑해요", "안녕하세요", "좋아", "같이 가", "신라", "독립문", "한국말", "못 해", "없어"].map(sayLine),
  ja: ["ありがとう", "きょうはいいてんき", "ずっと", "まって", "スーパーマーケット", "しゃしん", "ウィンク", "さくらんぼ"].map(sayLine),
  other: ["გამარჯობა", "Բարեւ ձեզ", "καλημέρα κόσμε", "hello", "夜に駆ける"].map(sayLine),
});
