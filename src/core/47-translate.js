// Переводчик, который работает на самом компьютере: движок и модели Firefox Translations (MPL 2.0).
// Текст никуда не отправляется, лимитов нет. Модели качает и хранит аудиомодуль (vendor/bergamot/README.md).
//   R.translate(строки, (что происходит) => …) → { lines, note }

// Тело рабочего потока. Перед ним в тот же поток кладём код движка: он ждёт, пока придёт wasm
const trPrelude = () => {
  const FALLBACK = { int8_prepare_a: "int8PrepareAFallback", int8_prepare_b: "int8PrepareBFallback", int8_prepare_b_from_transposed: "int8PrepareBFromTransposedFallback", int8_prepare_b_from_quantized_transposed: "int8PrepareBFromQuantizedTransposedFallback", int8_prepare_bias: "int8PrepareBiasFallback", int8_multiply_and_add_bias: "int8MultiplyAndAddBiasFallback", int8_select_columns_of_b: "int8SelectColumnsOfBFallback" };
  let wasmReady, engineReady;
  const wasm = new Promise((r) => (wasmReady = r)), engine = new Promise((r) => (engineReady = r)), models = [];
  let service = null;
  const fail = (e) => self.postMessage({ error: String((e && e.message) || e) });
  self.Module = {
    print() {}, printErr() {}, onAbort: fail, onRuntimeInitialized: () => engineReady(self.Module),
    instantiateWasm(info, accept) {
      const gemm = Object.fromEntries(Object.entries(FALLBACK).map(([k, f]) => [k, (...a) => self.Module.asm[f](...a)]));
      wasm.then((w) => WebAssembly.instantiate(w, { ...info, wasm_gemm: gemm })).then((r) => accept(r.instance)).catch(fail);
      return {};
    },
  };
  const CONF = "beam-size: 1\nnormalize: 1.0\nword-penalty: 0\ncpu-threads: 0\ngemm-precision: int8shiftAlphaAll\nskip-cost: true\nalignment: soft\nquiet: true\nquiet-translation: true\nmax-length-break: 128\nmini-batch-words: 1024\nworkspace: 128\nmax-length-factor: 2.0\n";
  self.onmessage = async ({ data }) => {
    try {
      if (data.wasm) return wasmReady(data.wasm);
      const M = await engine;
      service ||= new M.BlockingService({ cacheSize: 0 });
      if (data.model) {
        const mem = (buf, align) => { const m = new M.AlignedMemory(buf.byteLength, align); m.getByteArrayView().set(new Int8Array(buf)); return m; };
        const list = new M.AlignedMemoryList();
        data.vocabs.forEach((v) => list.push_back(mem(v, 64)));
        models.push(new M.TranslationModel(CONF, mem(data.model, 256), mem(data.lex, 64), list, null));
        return;
      }
      const input = new M.VectorString(), opt = new M.VectorResponseOptions();
      for (const t of data.texts) { input.push_back(t); opt.push_back({ alignment: false, html: false, qualityScores: false }); }
      const r = models.length > 1 ? service.translateViaPivoting(...models, input, opt) : service.translate(models[0], input, opt);
      const out = data.texts.map((_, i) => r.get(i).getTranslatedText());
      input.delete(); opt.delete(); r.delete();
      self.postMessage({ out });
    } catch (e) { fail(e); }
  };
};

// ---------- Какой это язык ----------
const TR_SCRIPTS = [[/[\uac00-\ud7a3\u3131-\u318e]/, "ko"], [/[\u3040-\u30ff]/, "ja"], [/[\u4e00-\u9fff]/, "zh"], [/[پچژگ]/, "fa"], [/[\u0600-\u06ff]/, "ar"], [/[\u0590-\u05ff]/, "he"], [/[\u0370-\u03ff]/, "el"], [/[\u0900-\u097f]/, "hi"], [/[\u0980-\u09ff]/, "bn"], [/[\u0e00-\u0e7f]/, "th"], [/[\u0b80-\u0bff]/, "ta"], [/[\u0c00-\u0c7f]/, "te"], [/[\u0530-\u058f\u10a0-\u10ff]/, "?"], [/[а-яёіїєґўјљњћђџ]/i, "cyr"], [/[a-zà-žა]/i, "latin"]];
const TR_WORDS = {
  en: "the you and i to my me it in we is on your that all be i'm don't", es: "que de la el no y en te mi me lo un por con tu se es yo como", fr: "je de la le et que tu les pas un est dans mon des ne pour moi c'est j'ai", de: "ich und die der du nicht das ist ein mich mir zu wir auf dich",
  it: "che di non la il e mi ti un per sono è come più io sei", pt: "que não de o eu e a você me um meu pra do com te é", pl: "nie w się i to na jest że mnie ja z co jak", tr: "bir ve bu ben sen ne gibi için beni seni var yok", nl: "ik je de het een niet en dat van jij mijn voor",
  sv: "jag du och det är inte som en på mig dig", cs: "je se na to já ne jsem mi v že jak", ro: "și nu în să de mă ca pe te eu ești", id: "aku kau yang dan di ku tak ini cinta kamu", vi: "có anh em không là một tôi yêu", fi: "minä sinä ja on ei en se mun sun", hu: "nem és egy hogy én te az mert",
};
const trLatin = (text) => {
  const words = text.toLowerCase().match(/[\p{L}']+/gu) || [], score = {}, own = new Map();
  for (const [l, s] of Object.entries(TR_WORDS)) for (const w of s.split(" ")) own.set(w, [...(own.get(w) || []), l]);
  for (const w of words) for (const l of own.get(w) || []) score[l] = (score[l] || 0) + 1 / own.get(w).length;
  const top = Object.entries(score).sort((a, b) => b[1] - a[1])[0];
  return top ? top[0] : "en";
};
// Язык каждой строки: в песнях часто смешаны два
const trLangs = (texts) => {
  const all = texts.join("\n"), latin = trLatin(texts.filter((t) => !/[\uac00-\ud7a3\u3040-\u30ff\u4e00-\u9fff\u0400-\u04ff]/.test(t)).join(" ")), kana = /[\u3040-\u30ff]/.test(all);
  const cyr = (all.match(/[а-яё]/gi) || []).length, uk = (all.match(/[іїєґ]/gi) || []).length, cyrLang = uk > cyr * 0.025 ? (/ў/i.test(all) ? "be" : "uk") : /[јљњћђџ]/i.test(all) ? "sr" : "ru";
  return texts.map((t) => {
    const s = TR_SCRIPTS.find(([re]) => re.test(t || ""));
    if (!s) return null;
    return s[1] === "latin" ? latin : s[1] === "cyr" ? cyrLang : s[1] === "zh" && kana ? "ja" : s[1];
  });
};

// ---------- Движок и модели ----------
const trFile = async (path, onBytes) => {
  let r;
  try { r = await fetch(`${link.url}/translate?f=${encodeURIComponent(path)}`, { cache: "no-store" }); } catch { throw new Error("модуль Rafferty не отвечает, а модели хранит он"); }
  if (!r.ok || !/octet-stream/.test(r.headers.get("content-type") || "")) throw new Error("не скачалась модель, проверьте интернет");
  const parts = [], rd = r.body.getReader(), want = Number(r.headers.get("content-length")) || 0;
  let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; onBytes && onBytes(value.length); }
  if (want && n !== want) throw new Error("модель скачалась не полностью, попробуйте ещё раз");
  const blob = new Blob(parts);
  return /\.gz$/.test(path) ? new Response(blob.stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer() : blob.arrayBuffer();
};
let trList = null;
const trModels = () => (trList ||= trFile("db/models.json").then((b) => JSON.parse(new TextDecoder().decode(b)).models).catch((e) => { trList = null; throw e; }));
const trPick = (models, pair) => {
  const l = models[pair] || [], by = (a) => l.find((x) => x.architecture === a && /^Release/.test(x.releaseStatus || ""));
  // Английский → русский нужен всегда, для него берём модель получше. Остальные — поменьше
  return (pair === "en-ru" ? by("base") || by("base-memory") : by("base-memory") || by("tiny") || by("base")) || l[0] || null;
};
const trLoad = async (m, say, label) => {
  const f = m.files, vocabs = (f.vocab ? [f.vocab] : [f.srcVocab, f.trgVocab]).filter(Boolean), list = [f.model, f.lexicalShortlist, ...vocabs];
  let got = 0, shown = 0;
  const t0 = performance.now(), tick = (n) => { got += n; if (performance.now() - t0 > 900 && performance.now() - shown > 250) { shown = performance.now(); say(`скачиваю ${label}: ${Math.round(got / 1048576)} МБ`); } };
  const [model, lex, ...v] = await Promise.all(list.map((x) => trFile(x.path, tick)));
  if (f.model.uncompressedHash) {
    const h16 = [...new Uint8Array(await crypto.subtle.digest("SHA-256", model))].map((x) => x.toString(16).padStart(2, "0")).join("");
    if (h16 !== f.model.uncompressedHash) throw new Error("модель скачалась с ошибкой, попробуйте ещё раз");
  }
  return { model, lex, vocabs: v };
};
let trQueue = Promise.resolve();
const trRun = async (lang, texts, say) => {
  const models = await trModels(), pairs = EN ? [lang + "-en"] : lang === "en" ? ["en-ru"] : models[lang + "-ru"] ? [lang + "-ru"] : [lang + "-en", "en-ru"], picks = pairs.map((p) => trPick(models, p));
  if (picks.includes(null)) return null;   // такого языка у переводчика нет
  const [glue, wasm] = await Promise.all([trFile("engine.js.gz"), trFile("engine.wasm.gz")]), loaded = [];
  for (let i = 0; i < picks.length; i++) loaded.push(await trLoad(picks[i], say, EN || pairs[i] === "en-ru" ? "переводчик" : "ещё один язык"));
  say("перевожу");
  const url = URL.createObjectURL(new Blob([`(${trPrelude})();\n`, glue], { type: "text/javascript" })), w = new Worker(url);
  try {
    let fire;
    const next = () => new Promise((ok, no) => { fire = { ok, no }; });
    w.onmessage = (e) => (e.data.error ? fire.no(new Error("переводчик: " + e.data.error)) : fire.ok(e.data.out));
    w.onerror = (e) => fire && fire.no(new Error("переводчик не запустился: " + e.message));
    const out = [];
    let wait = next();
    w.postMessage({ wasm }, [wasm]);
    for (const m of loaded) w.postMessage(m, [m.model, m.lex, ...m.vocabs]);
    for (let i = 0; i < texts.length; i += 12) { if (i) wait = next(); w.postMessage({ texts: texts.slice(i, i + 12) }); out.push(...(await wait)); }
    return out;
  } finally { w.terminate(); URL.revokeObjectURL(url); }   // вместе с потоком уходит и занятая память
};

R.translate = (texts, say = () => {}) => (trQueue = trQueue.catch(() => {}).then(async () => {
  const langs = trLangs(texts), out = texts.map(() => ""), groups = new Map();
  texts.forEach((t, i) => { const l = langs[i]; if (l && l !== LANG) { if (!groups.has(l)) groups.set(l, new Map()); const g = groups.get(l), k = t.trim(); g.set(k, [...(g.get(k) || []), i]); } });
  let missing = 0, done = 0;
  for (const [lang, lines] of groups) {
    const list = [...lines.keys()];
    // В песнях baby — обращение, а модель видит ребёнка
    const ask = lang === "en" ? list.map((x) => x.replace(/(\b(?:a|the|newborn|your|our) )?\bbab(?:y|e)\b/gi, (m, art) => (art ? m : "darling"))) : list;
    const r = lang === "?" ? null : await trRun(lang, ask, say);
    if (!r) { missing++; continue; }
    done++;
    // Модель любит ставить точку в конце, даже когда в строке её нет
    list.forEach((t, k) => { const x = /[.。]$/.test(t) ? r[k] : r[k].replace(/(?<!\.)\.$/, ""); lines.get(t).forEach((i) => (out[i] = x.trim())); });
  }
  return { lines: out, note: missing && !done ? "этого языка у переводчика пока нет" : "" };
}));
