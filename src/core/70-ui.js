// Компоненты интерфейса Rafferty: тосты, переключатели, слайдеры, поповеры.

R.toast = (msg, { ms = 2600, kind = "info" } = {}) => {
  let wrap = document.getElementById("raf-toasts");
  if (!wrap) document.body.append((wrap = h("div", { id: "raf-toasts" })));
  const t = h("div", { class: `raf-toast raf-toast-${kind}` }, msg);
  wrap.append(t);
  requestAnimationFrame(() => t.classList.add("raf-in"));
  setTimeout(() => { t.classList.remove("raf-in"); setTimeout(() => t.remove(), 300); }, ms);
};

const ui = (R.ui = {});

ui.toggle = (checked, onChange, label) => {
  const input = h("input", { type: "checkbox", class: "raf-switch-input", "aria-label": label || "" });
  input.checked = !!checked;
  input.addEventListener("change", () => onChange(input.checked));
  return h("label", { class: "raf-switch" }, input, h("span", { class: "raf-switch-track" }, h("span", { class: "raf-switch-thumb" })));
};

ui.slider = ({ min = 0, max = 100, step = 1, value = 0, format = (v) => v, onInput, onChange }) => {
  const out = h("span", { class: "raf-slider-value" }, format(value));
  const input = h("input", { type: "range", class: "raf-slider", min, max, step, value });
  const paint = () => {
    const pct = ((input.value - min) / (max - min)) * 100;
    input.style.setProperty("--pct", pct + "%");
    out.textContent = format(Number(input.value));
  };
  input.addEventListener("input", () => { paint(); onInput && onInput(Number(input.value)); });
  input.addEventListener("change", () => onChange && onChange(Number(input.value)));
  paint();
  const el = h("div", { class: "raf-slider-row" }, input, out);
  el.setValue = (v) => { input.value = v; paint(); };
  return el;
};

ui.select = (options, value, onChange) => {
  const s = h("select", { class: "raf-select" }, options.map((o) => h("option", { value: o.value }, o.label)));
  s.value = value;
  s.addEventListener("change", () => onChange(s.value));
  return s;
};

ui.button = (label, onClick, { kind = "ghost", iconName } = {}) =>
  h("button", { class: `raf-btn raf-btn-${kind}`, onClick }, iconName ? icon(iconName, 16) : null, label);

// Поле настройки по схеме плагина
ui.settingRow = (ctx, s) => {
  let control;
  const val = ctx.get(s.key);
  if (s.type === "toggle") control = ui.toggle(val, (v) => ctx.set(s.key, v), s.label);
  else if (s.type === "slider") control = ui.slider({ min: s.min, max: s.max, step: s.step || 1, value: val, format: s.format || ((v) => v), onInput: (v) => s.live !== false && ctx.set(s.key, v), onChange: (v) => ctx.set(s.key, v) });
  else if (s.type === "select") control = ui.select(s.options, val, (v) => ctx.set(s.key, v));
  else if (s.type === "color") {
    control = h("input", { type: "color", class: "raf-color", value: val });
    control.addEventListener("input", () => ctx.set(s.key, control.value));
  } else if (s.type === "text") {
    control = h("input", { type: "text", class: "raf-input", value: val || "", placeholder: s.placeholder || "" });
    control.addEventListener("change", () => ctx.set(s.key, control.value.trim()));
  }
  return h("div", { class: `raf-setting raf-setting-${s.type}` },
    h("div", { class: "raf-setting-text" }, h("div", { class: "raf-setting-label" }, s.label), s.hint ? h("div", { class: "raf-setting-hint" }, s.hint) : null),
    control);
};

// Поповер, привязанный к элементу (закрывается кликом мимо или Esc)
ui.popover = (anchor, content, { placement = "top" } = {}) => {
  ui.closePopover();
  const pop = h("div", { class: "raf-popover", role: "dialog" }, content);
  document.body.append(pop);
  const r = anchor.getBoundingClientRect();
  const pr = pop.getBoundingClientRect();
  let left = clamp(r.left + r.width / 2 - pr.width / 2, 8, innerWidth - pr.width - 8);
  let top = placement === "top" ? r.top - pr.height - 10 : r.bottom + 10;
  if (top < 8) top = r.bottom + 10;
  pop.style.left = left + "px";
  pop.style.top = top + "px";
  requestAnimationFrame(() => pop.classList.add("raf-in"));
  const away = (e) => { if (!pop.contains(e.target) && !anchor.contains(e.target)) ui.closePopover(); };
  const esc = (e) => { if (e.key === "Escape") ui.closePopover(); };
  setTimeout(() => document.addEventListener("pointerdown", away, true));
  document.addEventListener("keydown", esc, true);
  ui._pop = { pop, off: () => { document.removeEventListener("pointerdown", away, true); document.removeEventListener("keydown", esc, true); } };
  return pop;
};
ui.closePopover = () => {
  if (!ui._pop) return;
  ui._pop.off();
  ui._pop.pop.remove();
  ui._pop = null;
};
