// Game keys, Controller: the keyboard also shows up as an Xbox (XInput) pad.
//
// Read from the firmware (fw/src xinput.c, layout.c, commands.c,
// usb_descriptors.c, include/eeconfig.h, usb_poll.h, hardware/any_f4):
// - On/off is saved option bit 0, for the whole keyboard. A job per key and the
//   curve and option bits are per profile; jobs act on layer 0 only.
// - Option bits: keyboard_enabled (off: NO key types), gamepad_override (on: a
//   key with a job doesn't type), square_joystick (else round),
//   snappy_joystick (opposite directions: the deeper key wins, like SOCD; off:
//   one minus the other). Firmware default: keys type too, and snappy on.
// - SET_OPTIONS only re-enumerates for the polling-rate bits, so the program
//   sends REBOOT (which sends no reply). The pad interface is listed only
//   then. The raw HID interface Soul HE uses stays as it is.
// - The polling rate setting stays. While the pad is up, every key is worked
//   through on every pass and reports wait for the whole pass (layout.c), so a
//   key can go out a little later. Not measured.
// - No pad: the small images (SOUL_NO_GAMEPAD, commands 136-139 refused), and
//   STM32F4 on its 4-endpoint full-speed core. any_f4 switches the bit off
//   again by itself. The STM32F401 builds (Keychron, Lemokey) have that core
//   and NO such guard: the pad's endpoint would not fit and the keyboard would
//   not come up on USB, so it is never offered there (and a backup can't switch
//   it on: share.mjs).
// - Room on the other cores (counted, not run): the 512-byte packet memory of
//   N32G43x and GD32F303 is filled exactly (64 table + 128 EP0 + 4 x 64 +
//   2 x 32); the MAD68's OTG_HS, F446, AT32 and the high-speed chips have 6 or
//   more endpoints.
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU General Public License as published by the Free Software
// Foundation, either version 3 of the License, or (at your option) any later
// version. See <https://www.gnu.org/licenses/>.
import { CMD, OPT, withOption } from "./protocol.mjs";
import { esc, addStyle } from "./ui208.mjs";
import { pcText } from "./keycode.mjs";
import { stopped, goneWords } from "./undo.mjs";

export const OPTION = { TYPE: 1, OVERRIDE: 2, SQUARE: 4, SNAPPY: 8 };
export const NO_PAD_NAME = /^(Keychron|Lemokey)/; // STM32F401, see above

// gamepad_button_t (include/common.h): value, name, what the keycap says
export const JOBS = [
  ["Stick", [[16, "Left stick up", "LS ↑"], [17, "Left stick down", "LS ↓"], [18, "Left stick left", "LS ←"], [19, "Left stick right", "LS →"],
    [20, "Right stick up", "RS ↑"], [21, "Right stick down", "RS ↓"], [22, "Right stick left", "RS ←"], [23, "Right stick right", "RS →"]]],
  ["Trigger", [[24, "Left trigger", "LT"], [25, "Right trigger", "RT"]]],
  ["Button", [[1, "A", "A"], [2, "B", "B"], [3, "X", "X"], [4, "Y", "Y"], [14, "Left bumper", "LB"], [15, "Right bumper", "RB"],
    [5, "D-pad up", "D ↑"], [6, "D-pad down", "D ↓"], [7, "D-pad left", "D ←"], [8, "D-pad right", "D →"], [9, "Start", "Start"], [10, "Back", "Back"],
    [11, "Xbox button", "Xbox"], [12, "Left stick click", "L3"], [13, "Right stick click", "R3"]]],
];
const SHORT = new Map(JOBS.flatMap(([, l]) => l.map(([v, , s]) => [v, s])));
export const PRESETS = {
  drive: { name: "Driving", keys: { KC_A: 18, KC_D: 19, KC_W: 25, KC_S: 24 } },
  walk: { name: "Walking", keys: { KC_W: 16, KC_S: 17, KC_A: 18, KC_D: 19 } },
};
// The two middle points' output: how the stick grows between start and full
export const SHAPES = { soft: [40, 120], straight: [85, 170], sharp: [135, 215] };
const PRESET_START = 13, PRESET_FULL = 230; // 0.20 and 3.60 mm of 4.0

export function curveFor(start, full, shape = "straight") {
  const x0 = Math.max(0, Math.min(246, Math.round(start))), x3 = Math.max(x0 + 9, Math.min(255, Math.round(full)));
  const [y1, y2] = SHAPES[shape], d = x3 - x0;
  return [x0, 0, x0 + Math.round(d / 3), y1, x0 + Math.round((2 * d) / 3), y2, x3, 255];
}
export const shapeOf = (o) => Object.keys(SHAPES).find((s) => o[1] === 0 && o[7] === 255 && o[3] === SHAPES[s][0] && o[5] === SHAPES[s][1]) || null;

// A preset's buttons; null when this keyboard lacks one of its keys
export function presetButtons(id, BOARD, N) {
  const code = new Map(BOARD.keycodes), out = new Array(N).fill(0);
  for (const [n, job] of Object.entries(PRESETS[id].keys)) {
    const k = BOARD.defaultKeymap[0].indexOf(code.get(n));
    if (k < 0 || k >= N) return null;
    out[k] = job;
  }
  return out;
}
// Options written by every change on this page: opposite keys never "snappy",
// typing stays on for every key without a job
export const optionByte = (old, stillType) => ((old & ~(OPTION.OVERRIDE | OPTION.SNAPPY)) | OPTION.TYPE | (stillType ? 0 : OPTION.OVERRIDE)) & 255;

// ---- the firmware's maths (xinput.c), same integers; tests/padui_check.mjs
// compares it with the C ----
const isqrt = (x) => Math.floor(Math.sqrt(x));
// curve: 8 bytes x0 y0 .. x3 y3. { v: output, end: past the last point }
export function applyCurve(value, c) {
  if (value > c[6]) return { v: 255, end: true };
  if (value <= c[0]) return { v: 0, end: false };
  let i = 0;
  for (; i < 2; i++) if (c[(i + 1) * 2] >= value) break;
  const x1 = c[i * 2], y1 = c[i * 2 + 1], x2 = c[i * 2 + 2], y2 = c[i * 2 + 3];
  if (x2 <= x1) return { v: y2, end: false };
  return { v: Math.max(0, Math.min(255, y1 + Math.trunc(((y2 - y1) * (value - x1)) / (x2 - x1)))), end: false };
}
const round = (x, y) => Math.floor((x * isqrt(255 * 255 - ((y * y) >> 1))) / 255) & 255;
// The report for these travels: buttons = each key's job, options = 9 bytes,
// dist = each key's travel 0-255. Sticks -32768..32767, triggers 0..255.
export function padState(buttons, options, dist) {
  const a = new Array(26).fill(0);
  buttons.forEach((j, k) => { if (j >= 16) a[j] = Math.max(a[j], dist[k] || 0); });
  const axes = [[18, 19], [17, 16], [22, 23], [21, 20]]; // lx ly rx ry: [minus, plus]
  const s = axes.map(([n, p]) => (options[8] & OPTION.SNAPPY ? Math.max(a[n], a[p]) : Math.abs(a[p] - a[n])));
  for (let i = 0; i < 4; i += 2) {
    let x = s[i], y = s[i + 1];
    const mag = isqrt(x * x + y * y);
    if (!mag) continue;
    const mx = x > y ? 255 : Math.floor((x * 255) / y), my = y > x ? 255 : Math.floor((y * 255) / x);
    const c = applyCurve(Math.floor((mag * 255) / isqrt(mx * mx + my * my)) & 255, options);
    if (c.end) { x = x ? 255 : 0; y = y ? 255 : 0; } else { x = Math.floor((mx * c.v) / 255); y = Math.floor((my * c.v) / 255); }
    if (options[8] & OPTION.SQUARE) { s[i] = x; s[i + 1] = y; } else { s[i] = round(x, y); s[i + 1] = round(y, x); }
  }
  const [lx, ly, rx, ry] = axes.map(([n, p], i) => (a[p] > a[n] ? (s[i] >= 255 ? 32767 : s[i] << 7) : s[i] >= 255 ? -32768 : 0 - (s[i] << 7)));
  return { lt: applyCurve(a[24], options).v, rt: applyCurve(a[25], options).v, lx, ly, rx, ry };
}

addStyle("f31-pad", `
  body[data-page=pad] #kb .k .sub2, body[data-page=pad] #kb .k .marks { display:none; }
  #padbox .two { gap:0 40px; }
  #padbox .padline { display:flex; align-items:center; gap:14px; flex-wrap:wrap; margin-bottom:10px; }
  #padbox .padline .note { margin:0; }
  #padbox .padline label.note { display:flex; align-items:center; gap:8px; }
  #padbox .padline label.note input { margin:0; }
  #padbox .padlive { display:flex; align-items:center; gap:18px; }
  #padbox .padlive figure { margin:0; text-align:center; font-size:12px; color:var(--dim); }
  #padbox .padlive svg { display:block; width:64px; height:64px; margin-bottom:2px; }
  #padbox .padlive circle.rim, #padbox .padlive rect.rim { fill:none; stroke:var(--line-2); stroke-width:1.5; }
  #padbox .padlive circle.dot, #padbox .padlive rect.fill { fill:var(--accent); }
  #padbox .padlive .trig svg { width:18px; }
`);

const stick = (id, t) => `<figure><svg viewBox="-34 -34 68 68" aria-hidden="true"><circle class="rim" r="30"/><circle class="dot" id="${id}" r="5"/></svg>${t}</figure>`;
const trig = (id, t) => `<figure class="trig"><svg viewBox="0 0 18 64" aria-hidden="true"><rect class="rim" x="2" y="2" width="14" height="60" rx="4"/><rect class="fill" id="${id}" x="4" y="60" width="10" height="0" rx="2"/></svg>${t}</figure>`;

// ctx: the page's ctx208 plus usbName(), sleepMs, hidDevices, device(),
// reconnect(), setBusy(on), goPage
export function createPad(ctx) {
  const { $ } = ctx;
  const box = $("padbox");
  const tab = () => document.querySelector('.subtabs [data-tab="pad"]');
  let ok = false, on = false, buttons = [], options = [], custom = false, stillType = false;
  let working = false, gen = 0, noRoom = "", choice = 0;

  const hasJobs = () => buttons.some(Boolean);
  const current = () => (custom ? "custom" : Object.keys(PRESETS).find((id) => String(presetButtons(id, ctx.BOARD, ctx.N)) === String(buttons)) || (hasJobs() ? "custom" : null));

  async function read() {
    const kb = ctx.kb;
    if (!kb || NO_PAD_NAME.test(ctx.usbName())) { ok = false; return; }
    try {
      const p = ctx.profile;
      const o = await kb.gamepadOptions(p), b = await kb.gamepadButtons(p);
      on = !!((await kb.options()) & OPT.XINPUT);
      options = o; buttons = b; ok = true;
      stillType = hasJobs() && !(o[8] & OPTION.OVERRIDE);
    } catch { ok = false; } // small or older Soul: it refuses, no pad
  }

  function draw() {
    tab()?.classList.toggle("hidden", !ok);
    if (!ok) { box.innerHTML = ""; if (ctx.kb && ctx.page() === "pad") ctx.goPage("socd"); return; }
    const cur = current(), start = options[0], full = options[6], shape = shapeOf(options);
    const u = ctx.undoAll.of("pad");
    const mm = (v) => `${ctx.toMm(v, ctx.travelUm).toFixed(2)} mm`;
    const preset = (id, name) => `<button type="button" data-pad="${id}" aria-pressed="${cur === id}" ${working || (id !== "custom" && !presetButtons(id, ctx.BOARD, ctx.N)) ? "disabled" : ""}>${name}</button>`;
    box.innerHTML = `<div class="padline"><label class="switch"><input type="checkbox" id="padon" ${on ? "checked" : ""} ${working ? "disabled" : ""}> Act as a controller</label>
        <span class="note">Whole keyboard. It restarts once and reconnects.</span></div>
      <p class="note">For racing, flying and third person games. <b>Turn it off for CS2 and Valorant.</b></p>
      ${noRoom && noRoom === ctx.kbId ? `<p class="note f8-old">This keyboard's USB has no room for a controller, so it stays off.</p>` : ""}
      <div class="two">
        <div>
          <div class="padline"><span class="seg" role="group" aria-label="Which keys move the controller">${preset("drive", "Driving")}${preset("walk", "Walking")}${preset("custom", "Custom")}</span>
            <span class="note">Profile ${ctx.profile + 1}</span></div>
          <p class="note" id="padwhat">${cur === "drive" ? pcText("A and D steer, W is gas, S is brake.") : cur === "walk" ? pcText("W A S D are the left stick: press lightly to walk.") : cur === "custom" ? "Click a key on the picture, then pick its job." : "Pick how your keys move the controller."}</p>
          <div class="padline ${cur === "custom" ? "" : "hidden"}" id="padpick"></div>
          <div class="padline"><label class="note"><input type="checkbox" id="padtype" ${stillType ? "checked" : ""} ${working ? "disabled" : ""}> Keys still type too</label></div>
          <details class="tuck"><summary>What changes when it is on</summary><p class="note">A key with a job moves the controller and, unless you tick the box, stops typing. Other keys type as before, and holding Fn gives the normal Fn keys.
            Two opposite directions cancel out. The polling rate setting stays, but the keyboard does a little more work, so a key can go out slightly later. Soul HE stays connected.</p></details>
        </div>
        <div class="pgroup">
          <div class="row"><label for="padstart">Starts at</label><input type="range" id="padstart" min="0" max="120" value="${start}" ${working ? "disabled" : ""}><span class="val">${mm(start)}</span></div>
          <div class="row"><label for="padfull">Full at</label><input type="range" id="padfull" min="40" max="255" value="${full}" ${working ? "disabled" : ""}><span class="val">${mm(full)}</span></div>
          <div class="padline"><span class="seg" role="group" aria-label="How it grows">${[["soft", "Softer"], ["straight", "Straight"], ["sharp", "Sharper"]].map(([s, n]) => `<button type="button" data-shape="${s}" aria-pressed="${shape === s}" ${working ? "disabled" : ""}>${n}</button>`).join("")}</span></div>
          <div class="padlive" id="padlive" title="Press a key with a job: this is what the game gets">${stick("padls", "Left stick")}${stick("padrs", "Right stick")}${trig("padlt", "LT")}${trig("padrt", "RT")}</div>
        </div>
      </div>
      <div class="f8-undo ${u && u.profile === ctx.profile ? "" : "hidden"}"><button type="button" id="padundo">Undo ${esc(u?.name || "")}</button></div>`;
    $("padon").addEventListener("change", (e) => setOn(e.target.checked));
    box.querySelectorAll("[data-pad]").forEach((b) => b.addEventListener("click", () => choose(b.dataset.pad)));
    box.querySelectorAll("[data-shape]").forEach((b) => b.addEventListener("click", () => curve(options[0], options[6], b.dataset.shape)));
    for (const id of ["padstart", "padfull"]) {
      $(id).addEventListener("input", (e) => { e.target.nextElementSibling.textContent = mm(+e.target.value); });
      $(id).addEventListener("change", () => curve(+$("padstart").value, +$("padfull").value, shapeOf(options) || "straight"));
    }
    $("padtype").addEventListener("change", (e) => {
      stillType = e.target.checked;
      if (hasJobs()) change("Keys still type", () => write(buttons, options));
    });
    $("padundo").addEventListener("click", async () => {
      // Undo reads the keyboard back before it returns. A Custom pick made
      // during that read must stay: clearing it afterwards hid the job list.
      const mine = choice;
      try {
        const s = await ctx.undoAll.undo("pad", ctx.loadProfile);
        if (s) { if (mine === choice) custom = false; ctx.status(`${s.name} undone.`, "ok"); }
      } catch (e) { ctx.status(`Undo stopped: ${goneWords(e)}. Press Undo again.`, "bad"); }
      await refresh();
    });
    drawPick();
    if (ctx.page() === "pad") ctx.repaint(); // never redraws another page's picture
  }

  // Custom: the job of the one picked key
  function drawPick() {
    const at = $("padpick");
    if (!at) return;
    const k = ctx.sel.size === 1 ? [...ctx.sel][0] : null;
    if (k === null) { at.innerHTML = `<span class="note">No key picked.</span>`; return; }
    at.innerHTML = `<label for="padjob">${esc(ctx.keyName(k))}</label><select id="padjob" ${working ? "disabled" : ""}><option value="0">No job: it types</option>${JOBS.map(([g, l]) =>
      `<optgroup label="${g}">${l.map(([v, n]) => `<option value="${v}">${n}</option>`).join("")}</optgroup>`).join("")}</select>`;
    $("padjob").value = buttons[k] || 0;
    $("padjob").addEventListener("change", (e) => {
      const next = buttons.slice(); next[k] = +e.target.value;
      custom = true; choice++;
      change(`${ctx.keyName(k)}'s job`, () => write(next, options));
    });
  }

  async function write(b, o) {
    const p = ctx.profile, next = [...o.slice(0, 8), optionByte(o[8], stillType)];
    await ctx.kb.setGamepadButtons(p, b);
    await ctx.kb.setGamepadOptions(p, next);
  }
  // One change with Undo (undo.mjs keeps the profile's gamepad settings)
  async function change(name, f) {
    if (working || !ctx.kb) return;
    working = true;
    try {
      const last = ctx.undoAll.of("pad");
      await ctx.save(async () => {
        // a run of slider moves is one change to undo
        if (!(name === "the curve" && last?.name === name && last.profile === ctx.profile)) await ctx.undoAll.begin("pad", name);
        await f();
        ctx.undoAll.done();
      });
    } catch (e) { ctx.undoAll.done(); ctx.status(stopped(name, e), "bad"); }
    working = false;
    await refresh();
  }
  const curve = (start, full, shape) => change("the curve", () => ctx.kb.setGamepadOptions(ctx.profile, [...curveFor(start, full, shape), options[8]]));
  function choose(id) {
    choice++;
    if (id === "custom") { custom = true; return draw(); }
    custom = false;
    return change(PRESETS[id].name, () => write(presetButtons(id, ctx.BOARD, ctx.N), [...curveFor(PRESET_START, PRESET_FULL), options[8]]));
  }

  // The keyboard reads its USB descriptors again only after a restart
  async function restart() {
    ctx.setBusy(true);
    try {
      const sent = ctx.kb.cmd(CMD.REBOOT).catch(() => {}); // a real one restarts without a reply
      if (ctx.pretend) await sent;
      else {
        const was = ctx.device();
        for (let t = 0; t < 3000 && was && (await ctx.hidDevices()).includes(was); t += 50) await ctx.sleepMs(50);
        await ctx.reconnect();
      }
    } finally { ctx.setBusy(false); }
    return !!ctx.kb;
  }

  async function setOn(want) {
    if (working || !ctx.kb) return;
    working = true;
    draw();
    const id = ctx.kbId;
    try {
      const raw = await ctx.kb.options(), next = withOption(raw, OPT.XINPUT, want);
      if (next !== raw) {
        await ctx.kb.setOptions(next);
        ctx.status("Restarting the keyboard…");
        if (!(await restart())) throw new Error("The keyboard hasn't come back. Unplug it and plug it back in");
      }
      const now = !!((await ctx.kb.options()) & OPT.XINPUT);
      noRoom = want && !now ? id : "";
      if (noRoom) ctx.status("This keyboard's USB has no room for a controller, so it stays off.", "bad");
      else ctx.status(now ? (hasJobs() ? "The controller is on." : "The controller is on. Now pick which keys move it.") : "The controller is off.", "ok");
    } catch (e) { ctx.status(`${goneWords(e)}.`.replace(/^./, (c) => c.toUpperCase()), "bad"); }
    working = false;
    await refresh();
  }

  // The live picture: what the game would get, from the keys' travel now
  async function watch() {
    const my = ++gen;
    const dist = [];
    while (my === gen && ok && ctx.kb && ctx.page() === "pad") {
      if (!working && !document.hidden) {
        try {
          // only the packets (21 keys) that hold a key with a job
          for (let off = 0; off < ctx.N; off += 21) {
            if (!buttons.slice(off, off + 21).some(Boolean)) continue;
            const r = await ctx.kb.cmd(CMD.ANALOG_INFO, off);
            for (let i = 0; i < Math.min(21, ctx.N - off); i++) dist[off + i] = r[3 + i * 3];
          }
        } catch { break; }
        if (my !== gen || !$("padls")) break;
        show(padState(buttons, options, dist));
      }
      await ctx.sleepMs(40);
    }
  }
  function show(s) {
    for (const [id, x, y] of [["padls", s.lx, s.ly], ["padrs", s.rx, s.ry]]) {
      $(id).setAttribute("cx", ((x / 32767) * 25).toFixed(1));
      $(id).setAttribute("cy", ((-y / 32767) * 25).toFixed(1));
    }
    for (const [id, v] of [["padlt", s.lt], ["padrt", s.rt]]) {
      const h = (v / 255) * 56;
      $(id).setAttribute("height", h.toFixed(1)); $(id).setAttribute("y", (60 - h).toFixed(1));
    }
  }

  async function refresh() {
    await read();
    draw();
    watch();
  }

  return {
    get ok() { return ok; },
    restart,
    async connect() { custom = false; await refresh(); },
    // after every profile load; other pages don't wait for this one's reads (page() reads on the way in)
    refresh() { if (ctx.page() === "pad") refresh().catch(() => {}); },
    page(name) { if (name === "pad") refresh().catch(() => {}); else gen++; },
    // after the picture was painted: each key shows its job; Custom follows the pick
    painted() {
      if (ctx.page() !== "pad") return;
      ctx.keyEls().forEach((d, k) => { if (d) d.querySelector(".sub").textContent = SHORT.get(buttons[k]) || ""; });
      drawPick();
    },
  };
}
