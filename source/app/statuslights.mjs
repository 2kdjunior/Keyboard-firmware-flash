// What the firmware already does and no page showed (3.1). On the Lights page,
// "Status lights": the Caps Lock light (on/off, colour), the layer light
// (on/off, a colour per Fn layer) and what the other keys do while a layer is
// held (fw/src/rgb.c draws them, also with the lighting off). In Settings:
// Mac keyboard and Both Shifts = Caps Word (fw/src/hid.c). The switches are
// bits of libhmk's saved options, read, changed and written back with every
// other bit kept; the colours are GET/SET_RGB_CAPS and _LAYER. Everything
// saves at once, has an Undo (undo.mjs) and is in the whole-keyboard backup
// (share.mjs). A board without lights, or firmware that refuses a command,
// does not show what it can't do.
import { esc, addStyle } from "./ui208.mjs";
import { OPT } from "./protocol.mjs";
import { hsvToRgb } from "./rgbfx.mjs";
import { goneWords } from "./undo.mjs";

const KC_CAPS = 55, SP_MAC = 245;
export const MODES = ["Keep their effect", "Go dark", "Light in the layer's colour too", "Light up if they still work on that layer"];
export const modeOf = (raw) => (raw & OPT.LAYER_MODE) / (OPT.LAYER_MODE & -OPT.LAYER_MODE);
export const modeBits = (m) => (m * (OPT.LAYER_MODE & -OPT.LAYER_MODE)) & OPT.LAYER_MODE;

// Keep the colour the owner picked when it still means the same HSV the
// keyboard has: 8-bit RGB to HSV and back can move a channel by a few steps
export function shownHex(current, hsv, max = 255) {
  if (/^#[0-9a-fA-F]{6}$/.test(current || "")) {
    const got = hexToHsv(current, max);
    if (got[0] === hsv[0] && got[1] === hsv[1] && got[2] === hsv[2]) return current.toLowerCase();
  }
  return hsvToHex(hsv, max);
}

// The keyboard keeps hue, saturation, brightness (0-255, brightness up to
// max); the picker shows the colour as bright as this keyboard goes
export function hsvToHex([h, s, v], max = 255) {
  return "#" + hsvToRgb(h, s, Math.min(255, Math.round((v * 255) / (max || 255)))).map((x) => x.toString(16).padStart(2, "0")).join("");
}
export function hexToHsv(hex, max = 255) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const hi = Math.max(r, g, b), d = hi - Math.min(r, g, b);
  const h = !d ? 0 : hi === r ? (g - b) / d + (g < b ? 6 : 0) : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [Math.round((h / 6) * 255) % 256, hi ? Math.round((d / hi) * 255) : 0, Math.round((hi * (max || 255)) / 255)];
}

// Which keys light while layer l is held, as rgb.c picks them. maps: the
// layers' codes; aks: advanced keys; mode: see MODES
export function layerKeys(maps, aks, l, mode) {
  const lit = new Set();
  (maps[l] || []).forEach((code, k) => {
    let c = code;
    // pass through: what a transparent key falls to
    if (c === 1 && mode === 3) for (let d = l - 1; d >= 0 && c === 1; d--) c = maps[d][k];
    if (mode === 2 || c > 1) lit.add(k);
  });
  for (const b of aks || []) if (b[2] && b[0] === l) lit.add(b[1]);
  return lit;
}

addStyle("f31-status", `
  #stlights { grid-column:1 / -1; }
  #stlights details.tuck { margin:0; }
  .strow { display:flex; align-items:center; gap:10px 22px; flex-wrap:wrap; min-height:34px; margin-top:10px; font-size:13.5px; }
  .strow .switch { min-width:170px; }
  .strow .stcol { display:inline-flex; align-items:center; gap:8px; }
  .strow input[type=color] { width:44px; height:28px; padding:2px; background:var(--s3); border:1px solid var(--line); border-radius:7px; cursor:pointer; }
  .strow select { width:auto; }
  #stlights .note { margin:8px 0 0; }
  body[data-page=light] #kb .k[data-stlt] .fill { background-color:var(--stlt) !important; }
`);

// ctx: the page's block and layerName(l)
export function createStatusLights(ctx) {
  const { $ } = ctx;
  // what the keyboard has; null = not there on this one
  let opts = null, lit = null, caps = null, layers = null, shown = 0;
  // The hex the owner chose, and a pick that is still waiting to be written.
  // A redraw must not compare that pick with the HSV from before the write.
  let keptCaps = "", pendingCaps = "";
  let keptLayers = [], pendingLayers = [];
  let q = Promise.resolve();
  // Undo waits for writes already queued, and a later change waits for Undo
  let undoWait = Promise.resolve();
  const one = (f) => { const p = q.then(f, f); q = p.catch(() => {}); return p; };
  const ask = async (f) => { try { return await f(); } catch { return null; } };

  // ---- Settings
  const row = (id, title, note) => `<div class="lrow hidden" id="${id}row"><div><b>${title}</b><small id="${id}note">${note}</small></div>
    <div class="pollctl"><button class="small hidden" data-stundo="typing" id="${id}undo">Undo</button><label class="switch"><span class="sr">${title}</span><input type="checkbox" id="${id}on"></label></div></div>`;
  $("importrow").insertAdjacentHTML("beforebegin", row("mac", "Mac keyboard", "") +
    row("cword", "Both Shifts = Caps Word", "Press both Shifts: letters come out capital and - types _ until you press Space or another key that ends the word, or type nothing for 5 seconds."));

  // ---- Lights
  const box = document.createElement("div");
  box.id = "stlights";
  box.innerHTML = `<details class="tuck" id="stfold"><summary>Status lights: Caps Lock and layers</summary>
    <div class="strow" id="stcapsrow"><label class="switch"><input type="checkbox" id="stcapson"><span>Caps Lock light</span></label>
      <span class="stcol" data-stshow="caps"><label for="stcaps">Colour</label><input type="color" id="stcaps"></span></div>
    <div class="strow" id="stlayerrow"><label class="switch"><input type="checkbox" id="stlayeron"><span>Layer light</span></label><span class="strow" id="stcols" style="margin:0"></span></div>
    <div class="strow" id="stmoderow"><label for="stmode">Other keys while a layer is held</label><select id="stmode">${MODES.map((m, i) => `<option value="${i}">${m}</option>`).join("")}</select></div>
    <p class="note">Saved as you change them, and they work with the lighting off too. Caps lights with Caps Lock or Caps Word. A held layer lights the keys that do something on it.</p>
    <div class="strow hidden" id="stundorow"><button class="small" data-stundo="lights" id="stundo">Undo</button><span class="note" id="stundonote" style="margin:0"></span></div>
  </details>`;
  document.querySelector("[data-panel=light] .lightgrid").append(box);

  const capsKey = () => ctx.BOARD.defaultKeymap[0].slice(0, ctx.N).indexOf(KC_CAPS);
  const hasCaps = () => !!caps && capsKey() >= 0;
  const hexOk = (h) => /^#[0-9a-fA-F]{6}$/.test(h || "");
  // A pick that has not been written yet stays on the picker. After that,
  // keep the owner's hex only while it still means the keyboard HSV.
  function paintColour(el, pending, kept, hsv) {
    if (hexOk(pending)) { el.value = pending.toLowerCase(); return kept; }
    const next = shownHex(kept || "", hsv, lit.max);
    el.value = next;
    return next;
  }
  function settleColour(l, hex, colour, picked) {
    if (l) {
      if (layers) layers[l - 1] = colour;
      keptLayers[l - 1] = hex;
      if (!picked || pendingLayers[l - 1] === picked) pendingLayers[l - 1] = "";
    } else {
      caps = colour;
      keptCaps = hex;
      if (!picked || pendingCaps === picked) pendingCaps = "";
    }
  }

  function render() {
    const has = !!ctx.kb && opts !== null;
    for (const [id, bit] of [["mac", OPT.MAC], ["cword", OPT.SHIFT_CAPS_WORD]]) {
      $(id + "row").classList.toggle("hidden", !has);
      $(id + "on").checked = !!(opts & bit);
    }
    if (has) {
      // Fn + the key with Mac mode on the Fn layer flips the same bit
      const k = (ctx.keymap[1] || []).indexOf(SP_MAC);
      $("macnote").textContent = "Alt and the Windows key trade places, left and right. Nothing else changes."
        + (opts & OPT.MAC && opts & OPT.GUI_LOCK ? " With the Windows key lock on too, it is the Alt keys that do nothing." : "")
        + (k >= 0 ? ` Fn + ${ctx.label(ctx.BOARD.defaultKeymap[0][k]) || ctx.keyName(k)} flips it too.` : "");
    }
    const anyCaps = hasCaps(), anyLayer = !!layers;
    box.classList.toggle("hidden", !ctx.kb || !lit || (!anyCaps && !anyLayer));
    $("stcapsrow").classList.toggle("hidden", !anyCaps);
    $("stlayerrow").classList.toggle("hidden", !anyLayer);
    $("stmoderow").classList.toggle("hidden", !anyLayer || opts === null);
    for (const id of ["stcapson", "stlayeron"]) $(id).closest(".switch").classList.toggle("hidden", opts === null);
    if (lit) {
      $("stcapson").checked = !(opts & OPT.CAPS_LIGHT_OFF);
      $("stlayeron").checked = !(opts & OPT.LAYER_LIGHT_OFF);
      $("stmode").value = modeOf(opts || 0);
      if (caps) keptCaps = paintColour($("stcaps"), pendingCaps, keptCaps, caps);
      const n = layers?.length || 0;
      if ($("stcols").children.length !== n) $("stcols").innerHTML = [...Array(n).keys()].map((i) =>
        `<span class="stcol" data-stshow="${i + 1}"><label for="stlayer${i + 1}">${esc(ctx.layerName(i + 1))}</label><input type="color" id="stlayer${i + 1}" data-stlayer="${i + 1}"></span>`).join("");
      layers?.forEach((c, i) => { keptLayers[i] = paintColour($("stlayer" + (i + 1)), pendingLayers[i], keptLayers[i], c); });
    }
    for (const owner of ["typing", "lights"]) {
      const u = ctx.undoAll.of(owner);
      document.querySelectorAll(`[data-stundo=${owner}]`).forEach((b) => b.classList.toggle("hidden", !u || (owner === "typing" && b.id !== u.row + "undo")));
      if (owner === "lights") { $("stundorow").classList.toggle("hidden", !u); $("stundonote").textContent = u ? `Last change: ${u.name}.` : ""; }
    }
    if (shown !== 0) show(shown);
  }
  ctx.undoAll.onChange(render);

  const read = () => one(async () => {
    const kb = ctx.kb;
    let o = null, rgb = null, c = null, l = null;
    if (kb) {
      o = await ask(() => kb.options());
      rgb = await ask(() => kb.rgb());
      if (rgb && rgb.count) {
        c = await ask(() => kb.rgbCaps());
        const all = [];
        for (let i = 1; i < ctx.BOARD.numLayers; i++) { const x = await ask(() => kb.rgbLayer(i)); if (!x) break; all.push(x); }
        l = all.length ? all : null;
      } else rgb = null;
    }
    if (kb !== ctx.kb) return;
    opts = o; lit = rgb; caps = c; layers = l;
    render();
  });

  // One change: do it, offer the way back, read what the keyboard has now
  async function change(owner, row_, name, redo, back) {
    try {
      await undoWait;
      await one(async () => {
        await redo();
        const u = ctx.undoAll.note(owner, name, back);
        u.row = row_;
        ctx.undoAll.done();
      });
      ctx.status(`Saved: ${name}.`, "ok");
    } catch (e) { ctx.status(`Not saved: ${goneWords(e)}.`, "bad"); }
    await read();
  }
  // the bits of `mask` in the saved options become `bits`; the rest stays
  function setBits(owner, row_, name, mask, bits) {
    let was = 0;
    return change(owner, row_, name, async () => { was = (await ctx.kb.options()) & mask; await ctx.kb.setOptionBits(mask, bits); },
      async () => { await ctx.kb.setOptionBits(mask, was); });
  }
  const onOff = (id, what, owner, rowName, bit, inverted = false) => $(id).addEventListener("change", () => {
    const on = $(id).checked;
    setBits(owner, rowName, `${what} ${on ? "on" : "off"}`, bit, on !== inverted ? bit : 0);
  });
  onOff("macon", "Mac keyboard", "typing", "mac", OPT.MAC);
  onOff("cwordon", "Both Shifts = Caps Word", "typing", "cword", OPT.SHIFT_CAPS_WORD);
  onOff("stcapson", "Caps Lock light", "lights", "", OPT.CAPS_LIGHT_OFF, true);
  onOff("stlayeron", "layer light", "lights", "", OPT.LAYER_LIGHT_OFF, true);
  $("stmode").addEventListener("change", () => setBits("lights", "", "the other keys while a layer is held", OPT.LAYER_MODE, modeBits(+$("stmode").value)));
  box.addEventListener("change", (e) => {
    if (e.target.type !== "color") return;
    const l = +e.target.dataset.stlayer || 0, picked = e.target.value.toLowerCase(), hsv = hexToHsv(picked, lit.max);
    // A pick still waiting to be written is the shade Undo of the next pick
    // must restore. Keep that shade with this change: a later pick, including
    // one whose write fails, must not replace it.
    const before = l ? (pendingLayers[l - 1] || keptLayers[l - 1] || "") : (pendingCaps || keptCaps);
    if (l) pendingLayers[l - 1] = picked; else pendingCaps = picked;
    let was = null;
    const put = (c) => (l ? ctx.kb.setRgbLayer(l, c) : ctx.kb.setRgbCaps(c));
    change("lights", "", `${l ? ctx.layerName(l) : "Caps Lock"} colour`, async () => {
      try {
        was = l ? await ctx.kb.rgbLayer(l) : await ctx.kb.rgbCaps();
        await put(hsv);
        // A refresh can drop `layers` while the write is in flight
        settleColour(l, picked, hsv, picked);
      } catch (err) {
        if (l) { if (pendingLayers[l - 1] === picked) pendingLayers[l - 1] = ""; }
        else if (pendingCaps === picked) pendingCaps = "";
        throw err;
      }
    }, async () => {
      await put(was);
      // Put back the shade from before this pick. A nearby pick can round to
      // the same HSV, and shownHex would otherwise keep the undone shade.
      settleColour(l, before, was);
    });
  });
  document.querySelectorAll("[data-stundo]").forEach((b) => b.addEventListener("click", () => {
    undoWait = undoWait.then(async () => {
      try {
        // A colour chosen while a refresh is still reading has not been written
        // yet. Undo after that write, or the write lands on top of the Undo.
        await q.catch(() => {});
        const u = await ctx.undoAll.undo(b.dataset.stundo);
        if (u) ctx.status(`Undone: ${u.name}.`, "ok");
      } catch (e) { ctx.status(`Undo stopped: ${goneWords(e)}. Press Undo again.`, "bad"); }
      await read();
    }, () => {});
    return undoWait;
  }));

  // ---- The picture: pointing at a colour shows which keys take it
  function show(what) {
    shown = what;
    const els = ctx.keyEls();
    let keys = new Set(), hex = "", rest = false;
    if (what === "caps" && hasCaps()) { keys = new Set([capsKey()]); hex = $("stcaps").value; }
    else if (what > 0 && layers) {
      // A refresh can come back with fewer layer colours and drop that picker
      const picker = $("stlayer" + what);
      if (!picker) shown = 0;
      else {
        const mode = modeOf(opts || 0);
        keys = layerKeys(ctx.keymap, ctx.aks, +what, mode); hex = picker.value; rest = mode === 1;
      }
    }
    els.forEach((el, k) => {
      if (!el) return;
      const c = keys.has(k) ? hex : rest ? "rgb(48, 51, 58)" : "";
      if (c) { el.style.setProperty("--stlt", c); el.dataset.stlt = keys.has(k) ? "on" : "dark"; }
      else { el.style.removeProperty("--stlt"); delete el.dataset.stlt; }
    });
  }
  const target = (e) => e.target.closest?.("[data-stshow]")?.dataset.stshow || 0;
  for (const type of ["pointerover", "focusin", "input"]) box.addEventListener(type, (e) => { const w = target(e); if (w) show(w); });
  for (const type of ["pointerout", "focusout"]) box.addEventListener(type, (e) => { if (target(e) && !e.target.closest("[data-stshow]").contains(e.relatedTarget)) show(0); });

  return {
    async connect() { await read(); },
    refresh() { read().catch(() => {}); },
    // Fn + the Mac key may have flipped a bit: read again when shown
    page(name) { if (name === "light" || name === "board") read().catch(() => {}); if (name !== "light" && shown !== 0) show(0); },
  };
}
