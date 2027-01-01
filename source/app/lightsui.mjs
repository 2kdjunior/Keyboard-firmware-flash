// The Lights page (3.0): pick an effect by looking at it. The keyboard picture
// plays the chosen effect with the firmware's own arithmetic (rgbfx.mjs, checked
// against fw/src/rgb.c); pointing at another one plays that one. Your own
// colours per key, lights off when idle, and a check whether the lights make
// key readings wobble (KEY_STATS, 0xD6). Nothing reaches the keyboard before
// Save lights, but that check: it turns the lights off and on once.
import { createEffects, lightLayout, hsvToRgb, FRAME_MS } from "./rgbfx.mjs";
import { safeFloor } from "./calib.mjs";
import { esc, addStyle } from "./ui208.mjs";

// The firmware's effects in plain words, by what they do
export const GROUPS = [
  ["still", "Still", { SOLID_COLOR: "One colour", CUSTOM: "Your own colours", ALPHAS_MODS: "Two colours", GRADIENT_LEFT_RIGHT: "Fade across", GRADIENT_UP_DOWN: "Fade down" }],
  ["moving", "Moving", {
    BREATHING: "Breathing", CYCLE_ALL: "All colours", RAINBOW_PINWHEELS: "Pinwheels", CYCLE_PINWHEEL: "Pinwheel", CYCLE_LEFT_RIGHT: "Rainbow across", CYCLE_UP_DOWN: "Rainbow down",
    RAINBOW_MOVING_CHEVRON: "Arrow", CYCLE_OUT_IN: "Rings", CYCLE_OUT_IN_DUAL: "Double rings", CYCLE_SPIRAL: "Spiral", DUAL_BEACON: "Beacon", RAINBOW_BEACON: "Rainbow beacon",
    FLOWER_BLOOMING: "Flower", DIGITAL_RAIN: "Digital rain", JELLYBEAN_RAINDROPS: "Jellybeans", RAINDROPS: "Raindrops", PIXEL_RAIN: "Pixel rain", PIXEL_FLOW: "Pixel flow", PIXEL_FRACTAL: "Pixel burst",
    STARLIGHT: "Stars", STARLIGHT_SMOOTH: "Soft stars", STARLIGHT_DUAL_HUE: "Stars, two hues", STARLIGHT_DUAL_SAT: "Stars, two tints", RIVERFLOW: "River",
    BAND_VAL: "Sweep", BAND_SAT: "White sweep", BAND_PINWHEEL_VAL: "Propeller", BAND_PINWHEEL_SAT: "White propeller", BAND_SPIRAL_VAL: "Whirl", BAND_SPIRAL_SAT: "White whirl",
    HUE_BREATHING: "Slow tint", HUE_WAVE: "Tint wave", HUE_PENDULUM: "Tint swing" }],
  ["typing", "Reacts to typing", {
    SOLID_REACTIVE_SIMPLE: "Glow on press", SOLID_REACTIVE: "Colour on press", TYPING_HEATMAP: "Heat map", SPLASH: "Rainbow ripple", MULTISPLASH: "Rainbow ripples", SOLID_SPLASH: "Ripple", SOLID_MULTISPLASH: "Ripples",
    SOLID_REACTIVE_WIDE: "Wide glow", SOLID_REACTIVE_MULTIWIDE: "Wide glows", SOLID_REACTIVE_CROSS: "Cross", SOLID_REACTIVE_MULTICROSS: "Crosses", SOLID_REACTIVE_NEXUS: "Lines", SOLID_REACTIVE_MULTINEXUS: "Many lines" }],
];
const short = (e) => e.replace("RGB_EFFECT_", "");
const niceName = (s) => { const t = s.replace(/_/g, " ").toLowerCase(); return t[0].toUpperCase() + t.slice(1); };
export function groupOf(effect) {
  const s = short(effect);
  return s === "OFF" ? "off" : (GROUPS.find(([, , fx]) => fx[s]) || ["moving"])[0];
}
export const effectName = (effect) => { const s = short(effect); return s === "OFF" ? "Off" : GROUPS.map(([, , fx]) => fx[s]).find(Boolean) || niceName(s); };

// Do the lights make readings wobble? dark, lit: key stats with the lights off
// and with them on. The keys whose safe point has to go deeper with them on.
export function lightNoise(dark, lit, fallbackSpan = 800) {
  return lit.map((s, k) => {
    const span = Math.abs(s.rest - s.bottom) || fallbackSpan;
    return { k, before: safeFloor(dark[k], span).units, after: safeFloor(s, span).units, more: s.pp - dark[k].pp };
  }).filter((r) => r.more >= 3 && r.after >= r.before + 3);
}

addStyle("f30-lights", `
  .lightgrid { display:grid; grid-template-columns:minmax(0, 1.25fr) minmax(0, 1fr); gap:16px 48px; align-items:start; }
  @media (max-width:860px) { .lightgrid { grid-template-columns:minmax(0, 1fr); } }
  .fxtabs { display:flex; align-items:center; gap:12px; flex-wrap:wrap; margin-bottom:14px; }
  .fxlist { display:flex; flex-wrap:wrap; gap:6px; align-content:flex-start; min-height:112px; }
  .fxlist button { padding:6px 12px; font-size:13px; background:var(--s2); }
  .fxlist button[aria-pressed=true] { background:var(--accent-soft); box-shadow:inset 0 0 0 1px var(--accent-line); }
  .lightset .row { display:grid; grid-template-columns:112px minmax(0, 1fr) auto; gap:14px; min-height:36px; margin:0; } .lightset .row > label:first-child { width:auto; } .lightset .row > input[type=range] { max-width:none; }
  .lightset .row.lrow2 { grid-template-columns:112px auto minmax(0, 1fr); } .lightset select { width:auto; }
  .lightset .row .val { min-width:3.2em; }
  .lightsave { display:flex; align-items:center; gap:14px; margin-top:12px; } .lightsave .note { color:var(--warn); }
  #lightnoise { grid-column:1 / -1; display:flex; align-items:center; gap:8px 16px; flex-wrap:wrap; padding-top:14px; border-top:1px solid var(--line); font-size:13.5px; color:var(--dim); }
  #lightnoise > div { flex:1; min-width:280px; } #lightnoise b { color:var(--text); font-weight:600; } #lightnoise b.ok { color:var(--ok); } #lightnoise b.warn { color:var(--warn); }
  /* the light shines from under the cap; its letter stays readable */
  body[data-page=light]:not(.nolights) #kb .k .fill { transform:none; background:var(--key-top); -webkit-mask:linear-gradient(#0000 12px, #000d 62%, #000); mask:linear-gradient(#0000 12px, #000d 62%, #000); }
  body[data-page=light]:not(.nopick) #kb .k { cursor:pointer; } body[data-page=light] #kb .k .lab { color:var(--text); }
  body[data-page=light] #kb .k.sel::before { background:var(--key-top); } body.nopick:not([data-page=live]) #kb .k.sel { background:var(--key-side); } body.nopick:not([data-page=live]) #kb .k.sel::before { background:var(--key-top); }
`);

// ctx: the page's 2.08 block, plus keyEls() and labels redraw
export function createLights(ctx) {
  const { $ } = ctx, effects = ctx.BOARD.effects, calm = matchMedia("(prefers-reduced-motion: reduce)");
  let fx = null, fxFor = null, raf = 0, last = 0, clock = 0, group = "moving", hover = null, colors = null, savedColors = null, range = 255, saved = "", watching = false, pressed = 0, typeAt = 0, noise = "", run = 0, idleWas = null, checkWait = Promise.resolve(), saving = false, checking = false;
  const down = new Set();
  const now = () => ({ effect: effects[+$("eff").value] || "RGB_EFFECT_OFF", hue: +$("hue").value, sat: +$("sat").value, val: +$("val").value, speed: +$("spd").value, range });
  const print = () => JSON.stringify([now(), colors, $("lightidle").value]);
  const painting = () => ctx.page() === "light" && now().effect === "RGB_EFFECT_CUSTOM" && !!colors;
  const here = () => ctx.page() === "light" && !!ctx.kb && !document.body.classList.contains("nolights") && !document.hidden;

  $("eff").innerHTML = `<option value="0">Off</option>` + GROUPS.map(([, name, list]) => `<optgroup label="${name}">${Object.keys(list).map((s) => effects.indexOf("RGB_EFFECT_" + s)).filter((i) => i > 0).map((i) => `<option value="${i}">${effectName(effects[i])}</option>`).join("")}</optgroup>`).join("");
  const known = new Set([...$("eff").options].map((o) => +o.value));
  effects.forEach((e, i) => { if (!known.has(i)) $("eff").add(new Option(effectName(e), i)); });
  for (const id of ["val", "hue", "sat", "spd"]) {
    const row = $(id).closest(".row");
    if (row && !row.querySelector(".val")) row.insertAdjacentHTML("beforeend", `<span class="val" id="${id}v"></span>`);
  }
  const paintVals = () => {
    const max = +$("val").max || 255;
    $("valv").textContent = `${Math.round((100 * +$("val").value) / max)}%`;
    $("huev").textContent = `${Math.round((+$("hue").value * 360) / 255)}°`;
    $("satv").textContent = `${Math.round((100 * +$("sat").value) / 255)}%`;
    $("spdv").textContent = `${Math.round((100 * +$("spd").value) / 255)}%`;
  };

  function drawList() {
    const e = now().effect, opts = [["off", "Off"], ...GROUPS];
    $("fxgroups").innerHTML = opts.map(([id, name]) => `<button type="button" data-fxg="${id}" aria-pressed="${id === group}">${name}</button>`).join("");
    const g = GROUPS.find(([id]) => id === group);
    $("fxlist").innerHTML = !g ? `<p class="note" style="margin:4px 0">Every light stays dark. The Caps Lock and layer lights still work.</p>`
      : Object.keys(g[2]).map((s) => "RGB_EFFECT_" + s).filter((x) => effects.includes(x) && (x !== "RGB_EFFECT_CUSTOM" || colors)).map((x) => `<button type="button" data-fx="${effects.indexOf(x)}" aria-pressed="${x === e}">${effectName(x)}</button>`).join("");
  }
  function choose(i) {
    $("eff").value = i; hover = null; fx?.reset();
    $("eff").dispatchEvent(new Event("input", { bubbles: true }));
    document.querySelectorAll("#fxlist [data-fx]").forEach((b) => b.setAttribute("aria-pressed", String(+b.dataset.fx === +i)));
  }
  $("fxgroups").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-fxg]");
    if (!b) return;
    group = b.dataset.fxg;
    if (group === "off") choose(0);
    drawList(); $("fxgroups").querySelector(`[data-fxg=${group}]`).focus();
  });
  $("fxlist").addEventListener("click", (ev) => { const b = ev.target.closest("[data-fx]"); if (b) choose(b.dataset.fx); });
  // Pointing at an effect plays it; leaving goes back to the chosen one
  if (matchMedia("(hover:hover)").matches) {
    $("fxlist").addEventListener("pointerover", (ev) => { const b = ev.target.closest("[data-fx]"), i = b ? +b.dataset.fx : null; if (i !== hover) { hover = i; paint(); } });
    $("fxlist").addEventListener("pointerleave", () => { hover = null; paint(); });
  }

  // The words and rows that fit the effect
  function paint() {
    const e = now().effect, g = groupOf(e), s = short(e);
    const own = s === "CUSTOM", show = (id, on) => $(id).closest(".row").classList.toggle("hidden", !on);
    show("hue", g !== "off" && s !== "TYPING_HEATMAP"); show("sat", g !== "off"); show("val", g !== "off");
    show("spd", g !== "off" && !["SOLID_COLOR", "CUSTOM"].includes(s));
    $("spdname").textContent = g === "still" ? "Colour spread" : "Speed";
    $("huename").textContent = own ? "Key colour" : "Colour";
    paintVals();
    const dirty = !!saved && saved !== print();
    $("lightdirty").textContent = dirty ? "Not saved yet" : "";
    paintNoise();
    ctx.repaint();
    if (!raf) kick();
  }
  function say() {   // the line under the picture
    if (document.body.classList.contains("nolights")) return "";
    const e = hover !== null ? effects[hover] : now().effect, name = `<span class="picked">${esc(effectName(e))}</span>`;
    if (groupOf(e) === "off") return `${name}: the lights stay dark.`;
    if (e === "RGB_EFFECT_CUSTOM" && painting()) return ctx.sel.size ? `<span class="picked">${ctx.sel.size} key${ctx.sel.size > 1 ? "s" : ""} picked.</span> Now move Key colour.` : `${name}: click keys, then move Key colour. None picked colours every key.`;
    if (groupOf(e) === "typing") return `${name}: ${pressed ? "press keys to see it." : "Soul HE is typing for you. Press keys to try it yourself."}`;
    return `${name}, as your keyboard will show it.`;
  }

  for (const id of ["eff", "val", "spd", "hue", "sat"]) $(id).addEventListener("input", () => {
    if (painting() && (id === "hue" || id === "sat")) {
      const c = hsvToRgb(+$("hue").value, +$("sat").value, 255);
      for (const k of ctx.sel.size ? ctx.sel : colors.keys()) if (colors[k]) colors[k] = [...c];
    }
    if (id === "eff" && groupOf(now().effect) !== group) { group = groupOf(now().effect); drawList(); }
    noise = "";
    paint();
  });

  // ---- The picture
  // A light at half power looks brighter than half: the screen's own curve
  const glow = Array.from({ length: 256 }, (_, v) => Math.round(255 * (v / 255) ** (1 / 2.2)));
  function draw() {
    const cfg = { ...now(), colors: colors || [] };
    if (hover !== null) cfg.effect = effects[hover];
    const f = fx.draw(cfg, clock), els = ctx.keyEls();
    for (let k = 0; k < ctx.N; k++) {
      const el = els[k]?.querySelector(".fill"), l = fx.keyLed[k];
      if (!el || l === undefined) continue;
      const r = glow[f[l * 3]], g = glow[f[l * 3 + 1]], b = glow[f[l * 3 + 2]];
      const c = `rgb(${Math.max(48, r)} ${Math.max(51, g)} ${Math.max(58, b)})`;
      if (el.dataset.c !== c) { el.dataset.c = c; el.style.backgroundColor = c; }
    }
  }
  function step(t) {
    raf = 0;
    if (!here()) return stop();
    const e = hover !== null ? effects[hover] : now().effect, g = groupOf(e);
    const still = g === "off" || g === "still";
    // Asked for less motion: one picture of it, no movement (typing still shows)
    const frozen = calm.matches && g === "moving";
    if (t - last >= FRAME_MS - 2) {
      const gone = Math.min(100, t - last); last = t;
      if (g === "typing" && !pressed && t > typeAt) { typeAt = t + 260 + Math.random() * 380; hit(Math.floor(Math.random() * ctx.N), e); }
      clock = Math.round(clock + (frozen ? 0 : gone));
      if (frozen && clock < 3000) clock = 3000;
      draw();
    }
    if (g === "typing" && !watching) watch();
    if (!still && !frozen) raf = requestAnimationFrame(step);
  }
  function hit(k, effect) { fx.hit(k, effect); }
  function kick() {
    if (!here()) return;
    if (fxFor !== ctx.BOARD.layout) { fxFor = ctx.BOARD.layout; fx = createEffects(lightLayout(fxFor, ctx.N > 80 ? 24 : 15)); }
    if (!raf) { last = Math.min(last, performance.now() - FRAME_MS); raf = requestAnimationFrame(step); }
  }
  function stop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0; hover = null; down.clear(); pressed = 0;
    for (const el of ctx.keyEls()) { const f = el?.querySelector(".fill"); if (f) { f.style.backgroundColor = ""; delete f.dataset.c; } }
  }
  // Real presses, for the effects that react to them
  async function watch() {
    watching = true;
    while (here() && groupOf(hover !== null ? effects[hover] : now().effect) === "typing") {
      try {
        (await ctx.kb.live()).forEach((s, k) => {
          if (s.pressed && !down.has(k)) { down.add(k); if (!pressed++) ctx.repaint(); hit(k, hover !== null ? effects[hover] : now().effect); }
          else if (!s.pressed) down.delete(k);
        });
      } catch { break; }
      await new Promise((r) => setTimeout(r, 25));
    }
    watching = false;
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) kick(); });

  // ---- Do the lights disturb the keys?
  function paintNoise(busy = "") {
    const box = $("lightnoise"), g = groupOf(now().effect);
    box.classList.toggle("hidden", !ctx.v208 || g === "off");
    if (checking && !busy) return;
    if (busy) { box.innerHTML = `<div role="status">${busy}</div><button class="small" id="lncancel">Cancel</button>`; $("lncancel").addEventListener("click", () => { run++; }); return; }
    const bright = +$("val").value >= 0.75 * (+$("val").max || 255) && g !== "still";
    box.innerHTML = `<div>${noise || `<b>Do the lights disturb the keys?</b> ${bright ? "Bright moving lights like these can, on some keyboards." : "These rarely do."} The check takes 6 seconds.`}</div><button class="small" id="lngo">${noise ? "Check again" : "Check it"}</button>`;
    $("lngo").addEventListener("click", () => check().catch((e) => { noise = ""; paintNoise(); ctx.status("The check stopped: " + e.message, "bad"); }));
  }
  async function check() {
    if (saving || checking) return;
    checking = true;
    let done;
    checkWait = new Promise((r) => { done = r; });
    try {
      const my = ++run, kb = ctx.kb, was = await kb.rgb(), want = now();
      const wait = async (ms, text) => { for (let t = 0; t < ms; t += 100) { if (my !== run || kb !== ctx.kb) return false; if (t % 1000 === 0) paintNoise(`<b>Hands off the keyboard.</b> ${text}`); await new Promise((r) => setTimeout(r, 100)); } return true; };
      const measure = async (text) => { if (!(await wait(400, text))) return null; await kb.resetKeyStats(); return (await wait(2600, text)) ? (await kb.keyStats()).slice(0, ctx.N) : null; };
      let dark = null, lit = null;
      try {
        await kb.setRgb({ ...was, effect: 0 });
        dark = await measure("Listening to the keys with the lights off.");
        if (dark) { await kb.setRgb({ ...want, effect: effects.indexOf(want.effect) }); lit = await measure("Now with these lights on."); }
      } finally { await kb.setRgb(was).catch(() => {}); }
      checking = false;
      if (!lit) { noise = ""; paintNoise(); return; }
      const bad = lightNoise(dark, lit), mm = (u) => ctx.toMm(u, ctx.travelUm).toFixed(2);
      if (!bad.length) noise = `<b class="ok">These lights don't disturb the keys.</b> Every key reads as steadily as with the lights off.`;
      else {
        const worst = bad.reduce((a, b) => (b.after > a.after ? b : a)), names = bad.slice(0, 8).map((r) => esc(ctx.keyName(r.k))).join(", ") + (bad.length > 8 ? ` and ${bad.length - 8} more` : "");
        const still = groupOf(want.effect) === "still";
        noise = `<b class="warn">These lights make ${bad.length} key${bad.length > 1 ? "s" : ""} less steady: ${names}.</b> The lowest point that is safe for ${esc(ctx.keyName(worst.k))} goes from ${mm(worst.before)} to ${mm(worst.after)} mm. ${still ? "Turn the brightness down" : "Pick a still effect or turn the brightness down"}, then check again.`;
      }
      paintNoise();
    } finally { checking = false; done(); }
  }

  // ---- To and from the keyboard
  $("rgbsave").addEventListener("click", async () => {
    if (saving) return;
    saving = true;
    const btn = $("rgbsave");
    btn.disabled = true;
    try {
      run++;
      await checkWait;
      const c = now();
      // Snapshot first: painting can change `colors` while the packets go out
      const snap = colors ? colors.map((x) => x.slice()) : null;
      const want = JSON.stringify([c, snap, $("lightidle").value]);
      // Key colours stay on the keyboard even if Save is pressed on another effect
      if (snap && JSON.stringify(snap) !== JSON.stringify(savedColors)) {
        await ctx.kb.setKeyColors(snap);
        // The snapshot is what went out. If the keys changed meanwhile, leave
        // them dirty so a later Save still sends the colours on the screen.
        if (colors && JSON.stringify(colors) === JSON.stringify(snap)) savedColors = snap.map((x) => x.slice());
      }
      await ctx.kb.setRgb({ ...c, effect: effects.indexOf(c.effect) });
      if (idleWas !== null && +$("lightidle").value !== idleWas) { await ctx.kb.setRgbIdle(+$("lightidle").value); idleWas = +$("lightidle").value; }
      if (JSON.stringify([now(), colors, $("lightidle").value]) !== want) {
        paint();
        ctx.status("The lights were not saved: they changed while they were being written.", "bad");
      } else {
        saved = print(); paint();
        ctx.status(`Lights saved: ${effectName(c.effect)}.${idleWas ? " Any key wakes them after they go dark." : ""}`, "ok");
      }
    } catch (e) { ctx.status("The lights were not saved: " + e.message, "bad"); }
    finally {
      saving = false;
      btn.disabled = document.body.classList.contains("nolights");
    }
  });
  $("lightidle").addEventListener("change", paint);

  return {
    say, painting, stop,
    page(name) { if (name === "light") { group = groupOf(now().effect); drawList(); paint(); kick(); } else { run++; stop(); } },
    // The lights as the keyboard has them (rgb: kb.rgb())
    async show(rgb) {
      $("val").max = rgb.max || 255;
      for (const [id, v] of [["eff", rgb.effect], ["val", rgb.val], ["spd", rgb.speed], ["hue", rgb.hue], ["sat", rgb.sat]]) $(id).value = v;
      range = rgb.range; noise = ""; colors = null; savedColors = null; saved = "";
      const kb = ctx.kb;
      if (kb && !rgb.none) {
        colors = await kb.keyColors().then((c) => (c.length >= ctx.N ? c.slice(0, ctx.N).map((x) => x.slice()) : null)).catch(() => null);
        savedColors = colors ? colors.map((x) => x.slice()) : null;
        const idle = idleWas = await kb.rgbIdle().catch(() => null), sel = $("lightidle");
        sel.closest(".row").classList.toggle("hidden", idle === null);
        if (idle !== null) { if (![...sel.options].some((o) => +o.value === idle)) sel.add(new Option(`${idle} minutes`, idle)); sel.value = idle; }
      }
      group = groupOf(now().effect); saved = print(); drawList(); paint();
    },
    get dirty() { return !!saved && saved !== print(); },
  };
}
