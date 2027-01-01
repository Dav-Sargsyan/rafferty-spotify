// BPM и тональность играющей песни: рядом со временем в плеере.

plugins.define({
  id: "bpm",
  name: "BPM и тональность",
  category: "look",
  icon: "metronome",
  enabledByDefault: false,
  description: "Показывает темп и тональность песни рядом с её длительностью. Пригодится диджеям, музыкантам и на тренировках.",
  settings: [
    { key: "notes", type: "select", label: "Как писать тональность", default: EN ? "en" : "ru", options: [{ value: "ru", label: "ля минор" }, { value: "en", label: "Am" }, { value: "camelot", label: "8A (Camelot, для диджеев)" }] },
  ],

  start(ctx) {
    ctx.css(`.raf-bpm { position: absolute; left: calc(100% + 10px); top: 0; white-space: nowrap; font: 500 12px/17px var(--raf-font); color: var(--text-subdued, #b3b3b3); font-variant-numeric: tabular-nums; pointer-events: none; }
.raf-bpm-box { position: relative; }
@media (max-width: 1250px) { .raf-bpm { display: none; } }`);
    const RU = ["до", "до♯", "ре", "ре♯", "ми", "фа", "фа♯", "соль", "соль♯", "ля", "ля♯", "си"];
    const NOTE_EN = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
    const CAM = { 1: [8, 3, 10, 5, 12, 7, 2, 9, 4, 11, 6, 1], 0: [5, 12, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10] };
    const keyName = (k, mode) => {
      if (!(k >= 0)) return "";
      const f = ctx.get("notes");
      return f === "en" ? NOTE_EN[k] + (mode ? "" : "m") : f === "camelot" ? CAM[mode ? 1 : 0][k] + (mode ? "B" : "A") : `${(LANG === "en" ? NOTE_EN : RU)[k]} ${mode ? "мажор" : "минор"}`;
    };
    const cache = new Map();
    const get = (id) => {
      if (!cache.has(id)) {
        cache.set(id, R.spotifyFetch(`https://spclient.wg.spotify.com/audio-attributes/v1/audio-features/${id}?format=json`).then((r) => (r.ok ? r.json() : null)).catch(() => null));
        if (cache.size > 60) cache.delete(cache.keys().next().value);
      }
      return cache.get(id);
    };
    const el = h("span", { class: "raf-bpm" });
    const mount = () => {
      const d = document.querySelector('[data-testid="playback-duration"]');
      if (d && d.parentElement && el.parentElement !== d.parentElement) { d.parentElement.classList.add("raf-bpm-box"); d.parentElement.append(el); }
    };
    const paint = async () => {
      const it = player.item();
      const uri = it && it.uri;
      el.textContent = "";
      if (!uri || !uri.startsWith("spotify:track:")) return;
      const f = await get(uri.split(":")[2]);
      if (!f || !f.tempo || !player.item() || player.item().uri !== uri) return;
      el.textContent = [Math.round(f.tempo) + " BPM", keyName(f.key, f.mode)].filter(Boolean).join(", ");
    };
    ctx.watch('[data-testid="playback-duration"]', mount);
    ctx.on(player, "songchange", paint);
    ctx.onSetting("notes", paint);
    ctx.onStop(() => { if (el.parentElement) el.parentElement.classList.remove("raf-bpm-box"); el.remove(); });
    paint();
  },
});
