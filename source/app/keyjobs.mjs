// "Two jobs on one key" (Keymap page): tap-hold and toggle, set with the
// keyboard's own advanced keys (libhmk SET_ADVANCED_KEYS 133; fw/src/
// advanced_keys.c). Tap-hold: a tap sends one key, holding past the hold time
// sends another. Toggle: a tap keeps the key held down until the next tap;
// held longer than the hold time it works as a normal key.
// 3.0: double tap (libhmk's tap dance, one key per action) and a macro
// recorder with your own times (macrorec.mjs).
import { AK, AK_SIZE, NO_NODE, encodeTapHold, encodeToggle, encodeMacro, encodeTapDance, decodeAk, decodeNode } from "./protocol.mjs";
import { createRecorder, evenly, lengthMs, without, readSteps, freeNodes, placeSteps, STEPS_MAX } from "./macrorec.mjs";
import { catchKeys, pcText } from "./keycode.mjs";
import { esc, addStyle } from "./ui208.mjs";

export const TERM_DEFAULT = 200, TERM_MIN = 100, TERM_MAX = 1000;
const LAYER_NAMES = ["Main", "Fn", "Layer 2", "Layer 3", "Layer 4", "Layer 5", "Layer 6", "Layer 7"];

const OURS = new Set([AK.TAP_HOLD, AK.TOGGLE, AK.MACRO, AK.TAP_DANCE]);
// Which advanced key slot a new tap-hold or toggle for (layer, key) goes in,
// or why it can't: { slot } or { why: "socd" | "full" | "other" | "full-slots", type }
export function slotFor(aks, layer, key) {
  for (let i = 0; i < aks.length; i++) {
    const b = aks[i];
    if (b[2] === AK.NONE || b[0] !== layer) continue;
    const uses = b[1] === key || (b[2] === AK.NULL_BIND && b[3] === key);
    if (!uses) continue;
    if (OURS.has(b[2])) return { slot: i, replace: true };
    return { why: b[2] === AK.NULL_BIND ? "socd" : b[2] === AK.DKS ? "full" : "other", type: b[2] };
  }
  const free = aks.findIndex((b) => b[2] === AK.NONE);
  return free < 0 ? { why: "full-slots" } : { slot: free, replace: false };
}

// Every tap-hold, toggle, macro and tap dance on a profile: [{ slot, layer, key, type, ... }]
export const jobsOf = (aks) => aks.map((b, slot) => ({ slot, ...decodeAk(b) })).filter((a) => OURS.has(a.type));

addStyle("f8-keyjobs", `
  #jobbox .jobform { margin-top:10px; padding:12px 14px; border:1px solid var(--line, #2a2f3a); border-radius:8px; background:var(--s1, #12151c); }
  #jobbox .jobform .row > label:first-child { width:130px; flex:none; }
  #jobbox .jobform select { width:auto; min-width:180px; }
  #jobbox .jobform input[type=range] { flex:1; min-width:120px; max-width:280px; }
  #jobbox .joblist { margin-top:10px; display:flex; flex-direction:column; gap:6px; }
  #jobbox .joblist .pair { padding:6px 10px; display:flex; gap:8px; align-items:center; flex-wrap:wrap; }
  #jobbox .jobsteps { display:flex; flex-wrap:wrap; gap:4px 6px; align-items:center; max-height:170px; overflow:auto; margin:4px 0 10px; }
  #jobbox .jobsteps small { color:var(--faint, #888); font-variant-numeric:tabular-nums; }
  #jobbox .jobwarn { color:var(--warn, #f1c466); }
`);

// ctx: { $, kb, profile, sel, layer() (keymap layer shown), keyName, label,
// kcList ([[code, name]]), keymap, BOARD, status, loadProfile, N }
export function createKeyJobs(ctx) {
  const { $ } = ctx;
  const box = $("jobbox");
  // form: { layer, key, kind, tap, hold, kc, term, other, dbl, dtap, dhold, steps, fast }
  let aks = [], raw = null, form = null, ready = false, playsOut = 0, rec = null, uncatch = null;
  const kcOpts = (sel) => ctx.kcList().map(([v, n]) => `<option value="${v}"${v === sel ? " selected" : ""}>${esc(v === 0 ? "nothing" : n)}</option>`).join("");
  const kcText = (c) => ctx.label(c) || (c === 42 ? "Space" : c === 0 ? "nothing" : ctx.kcList().find(([v]) => v === c)?.[1] || `code ${c}`);
  const where = (layer, key) => `${ctx.keyName(key)}${layer ? ` (${LAYER_NAMES[layer] || "layer " + layer})` : ""}`;
  const movement = () => new Set((ctx.BOARD.pairs || []).flat());
  // what the key does on that layer now (the layer below when it is transparent)
  const ownCode = (layer, key) => {
    for (let l = layer; l >= 0; l--) { const c = ctx.keymap[l]?.[key] ?? ctx.BOARD.defaultKeymap[l]?.[key]; if (c !== undefined && c !== 1) return c; }
    return 0;
  };

  async function read() {
    if (!ctx.kb) { aks = []; return; }
    try { aks = await ctx.kb.advancedKeys(ctx.profile); } catch { aks = []; }
    raw = null;
    if (aks.some((b) => b[2] === AK.MACRO || b[2] === AK.TAP_DANCE)) raw = await ctx.kb.macros(ctx.profile).catch(() => null);
  }
  // one key a tap dance action sends (0: none, null: more than one)
  const danceKey = (head) => { if (head === NO_NODE || !raw) return 0; const n = decodeNode(raw, head); return n.next === NO_NODE ? n.keycode : null; };
  const danceText = (head) => { const c = danceKey(head); return c === null ? "a macro" : c ? kcText(c) : ""; };
  const describe = (j) => j.type === AK.TAP_HOLD ? `tap ${kcText(j.tap)}, hold ${kcText(j.hold)} (${j.termMs} ms${j.holdOnOther ? ", or another key" : ""})`
    : j.type === AK.TOGGLE ? `tap to keep ${kcText(j.keycode)} down`
    : j.type === AK.TAP_DANCE ? [["tap", j.tap], ["double tap", j.double], ["hold", j.hold], ["tap then hold", j.tapHold]].map(([w, h]) => danceText(h) && `${w} ${danceText(h)}`).filter(Boolean).join(", ") + ` (${j.termMs} ms)`
    : `macro: ${macroText(raw ? readSteps(raw, j.head) : [])}`;
  // a tap dance with more in it than this form has: left as it is
  const deeper = (a) => a.type === AK.TAP_DANCE && (a.tapHold !== NO_NODE || [a.tap, a.double, a.hold].some((h) => danceKey(h) === null));
  const macroText = (steps) => { const n = steps.filter((x) => x.down).map((x) => kcText(x.kc)); return n.length ? `${n.slice(0, 12).join(" ")}${n.length > 12 ? " …" : ""} (${(lengthMs(steps) / 1000).toFixed(1)} s)` : "empty"; };

  function render() {
    if (!box) return;
    if (!ctx.kb) { box.innerHTML = ""; return; }
    keep();   // a read-back must not undo what you just picked in the form
    const one = ctx.sel.size === 1 ? [...ctx.sel][0] : null, L = ctx.layer();
    const jobs = jobsOf(aks);
    const open = box.querySelector("details[data-fold]")?.open;
    box.innerHTML = `<h4>Two jobs on one key, or a macro</h4>
      <p class="note" style="margin:0 0 8px">Tap for one key, hold or double tap for another. Or record keys and play them back with one press.</p>
      <div class="row"><button id="jobnew" ${one === null ? "disabled" : ""}>${one === null ? "Pick one key on the picture" : `Set up ${esc(where(L, one))}`}</button></div>
      <div id="jobform"></div>
      <div class="joblist" id="joblist">${jobs.map((j) => `<div class="pair"><b>${esc(where(j.layer, j.key))}</b><span>${esc(describe(j))}</span><span class="spacer"></span>
        ${deeper(j) ? "" : `<button class="small" data-jobedit="${j.slot}">Change</button>`}<button class="small danger" data-jobdel="${j.slot}">Remove</button></div>`).join("")}</div>
      <details class="tuck" data-fold="jobs"${open ? " open" : ""}><summary>How it works</summary>
        <p class="note"><b>Tap / hold:</b> a quick tap sends the first key when you let go; holding past the hold time sends the second key for as long as you hold.
        For example Caps Lock: tap for Esc, hold for Ctrl. With "another key counts as hold", pressing any other key while it is down makes it the hold key at once.</p>
        <p class="note"><b>Toggle:</b> a tap keeps the key held down (for example Shift to keep walking, or Ctrl to stay crouched) until you tap it again. Held longer than the hold time, it is a normal key.</p>
        <p class="note"><b>Double tap:</b> one tap sends the first key, two quick taps the second. The first waits for the double tap time, so keep it off keys you need at once.</p>
        <p class="note"><b>Macro:</b> press Record, type, press Stop. One tap plays it with your own times. Nearly every game bans macros: keep them for typing and work, or give the game a profile without them.</p>
        <p class="note">Tap-hold and toggle send one key a press. Not on movement keys: a tap-hold key only sends its tap when you let go, so ${pcText("W A S D")} would move late.
        A key can have one of these, a SOCD pair or a full press, not two. This is per profile and per layer: pick the layer above first.</p></details>`;
    $("jobnew").addEventListener("click", () => { if (ctx.sel.size === 1) openForm(ctx.layer(), [...ctx.sel][0]); });
    box.querySelectorAll("[data-jobedit]").forEach((b) => b.addEventListener("click", () => { const a = decodeAk(aks[+b.dataset.jobedit]); openForm(a.layer, a.key); }));
    box.querySelectorAll("[data-jobdel]").forEach((b) => b.addEventListener("click", () => ctx.save(() => remove(+b.dataset.jobdel))));
    drawForm();
  }

  function openForm(layer, key) {
    if (key === null || key === undefined) return;
    const s = slotFor(aks, layer, key);
    if (s.replace && deeper(decodeAk(aks[s.slot]))) s.why = "other";
    if (s.why) {
      const n = ctx.keyName(key);
      const msg = s.why === "socd" ? `${n} is in a SOCD pair. A key can't have both: remove the pair on Game keys, SOCD first.`
        : s.why === "full" ? `${n} has a full press key. A key can't have both: remove it on Game keys, Quick Stop and more first.`
        : s.why === "other" ? `${n} already has a job set in another app. Remove it first, or pick another key.`
        : "Every advanced key slot is in use (32). Remove one first.";
      stopRec(); form = null; drawForm();
      return ctx.status(msg, "bad");
    }
    stopRec();
    const a = s.replace ? decodeAk(aks[s.slot]) : null;
    const own = ownCode(layer, key), td = a?.type === AK.TAP_DANCE;
    form = {
      layer, key, kind: a?.type === AK.TOGGLE ? "tg" : td ? "dt" : a?.type === AK.MACRO ? "mc" : "th",
      dtap: td ? danceKey(a.tap) || 0 : own, dbl: td ? danceKey(a.double) || 0 : 39 /* Esc */, dhold: td ? danceKey(a.hold) || 0 : 0,
      steps: a?.type === AK.MACRO && raw ? readSteps(raw, a.head) : [], fast: false,
      tap: a?.type === AK.TAP_HOLD ? a.tap : own, hold: a?.type === AK.TAP_HOLD ? a.hold : 123 /* Left Ctrl */,
      kc: a?.type === AK.TOGGLE ? a.keycode : own, term: a?.termMs || TERM_DEFAULT, other: a?.type === AK.TAP_HOLD ? a.holdOnOther : false,
    };
    drawForm();
  }

  function drawForm() {
    const el = $("jobform");
    if (!el) return;
    if (!form) { el.innerHTML = ""; return; }
    const f = form, warn = movement().has(f.key) && (f.kind === "th" || f.kind === "dt");
    el.innerHTML = `<div class="jobform">
      <div class="row"><label>${esc(where(f.layer, f.key))}</label><span class="seg" role="group" aria-label="Kind">
        <button data-jk="th" aria-pressed="${f.kind === "th"}">Tap / hold</button><button data-jk="tg" aria-pressed="${f.kind === "tg"}">Toggle</button>
        <button data-jk="dt" aria-pressed="${f.kind === "dt"}">Double tap</button><button data-jk="mc" aria-pressed="${f.kind === "mc"}">Macro</button></span></div>
      ${f.kind === "th" ? `
        <div class="row"><label for="jobtap">Tap sends</label><select id="jobtap">${kcOpts(f.tap)}</select></div>
        <div class="row"><label for="jobhold">Hold sends</label><select id="jobhold">${kcOpts(f.hold)}</select></div>
        <div class="row"><label for="jobterm">Hold time</label><input type="range" id="jobterm" min="${TERM_MIN}" max="${TERM_MAX}" step="10" value="${f.term}"><span class="val" id="jobtermv">${f.term} ms</span></div>
        <label class="optline"><input type="checkbox" id="jobother" ${f.other ? "checked" : ""}><span>Another key pressed while it is down counts as hold</span></label>`
      : f.kind === "dt" ? `
        <div class="row"><label for="jobdtap">Tap sends</label><select id="jobdtap">${kcOpts(f.dtap)}</select></div>
        <div class="row"><label for="jobdbl">Double tap sends</label><select id="jobdbl">${kcOpts(f.dbl)}</select></div>
        <div class="row"><label for="jobdhold">Hold sends</label><select id="jobdhold">${kcOpts(f.dhold)}</select></div>
        <div class="row"><label for="jobterm">Double tap time</label><input type="range" id="jobterm" min="${TERM_MIN}" max="${TERM_MAX}" step="10" value="${f.term}"><span class="val" id="jobtermv">${f.term} ms</span></div>`
      : f.kind === "mc" ? macroForm(f) : `
        <div class="row"><label for="jobkc">Key to keep down</label><select id="jobkc">${kcOpts(f.kc)}</select></div>
        <div class="row"><label for="jobterm">Normal key after</label><input type="range" id="jobterm" min="${TERM_MIN}" max="${TERM_MAX}" step="10" value="${f.term}"><span class="val" id="jobtermv">${f.term} ms</span></div>`}
      ${warn ? `<p class="note jobwarn" id="jobwarn">${esc(ctx.keyName(f.key))} is a movement key: its tap would only go out ${f.kind === "dt" ? "after the double tap time" : "when you let go"}, so you would move late.</p>` : ""}
      <div class="row" style="margin-top:8px"><button class="primary" id="jobsave">Save to the keyboard</button><button id="jobcancel">Cancel</button></div></div>`;
    $("jobrec")?.addEventListener("click", () => (rec ? stopRec() : startRec()));
    el.querySelectorAll("[data-jfast]").forEach((b) => b.addEventListener("click", () => { form.fast = b.dataset.jfast === "1"; drawForm(); }));
    el.querySelectorAll("[data-jstep]").forEach((b) => b.addEventListener("click", () => { form.steps = without(form.steps, +b.dataset.jstep); drawForm(); }));
    el.querySelectorAll("[data-jk]").forEach((b) => b.addEventListener("click", () => { stopRec(); keep(); form.kind = b.dataset.jk; drawForm(); }));
    $("jobterm")?.addEventListener("input", () => { $("jobtermv").textContent = `${$("jobterm").value} ms`; });
    $("jobsave").addEventListener("click", () => ctx.save(save));
    $("jobcancel").addEventListener("click", () => { stopRec(); form = null; drawForm(); });
  }

  // The macro part of the form: Record, what was typed, whose times
  function macroForm(f) {
    const st = f.fast ? evenly(f.steps) : f.steps;
    return `<div class="row"><button id="jobrec" class="${rec ? "danger" : ""}" aria-pressed="${!!rec}" title="${rec ? "Hold Esc for a second to stop" : ""}">${rec ? "Stop" : f.steps.length ? "Record again" : "Record"}</button>
        <span class="note" id="jobrecnote">${rec ? "Type now. Everything you press is recorded, nothing else happens. Hold Esc for a second to stop." : f.steps.length ? `${f.steps.filter((x) => x.down).length} presses, ${(lengthMs(st) / 1000).toFixed(2)} s` : "Press it, then type what the key should play."}</span></div>
      ${st.length ? `<div class="jobsteps" id="jobsteps">${st.map((x, i) => `<button class="small" data-jstep="${i}" ${rec ? "disabled" : ""} title="Take ${esc(kcText(x.kc))} out">${x.down ? "↓" : "↑"} ${esc(kcText(x.kc))}</button>${i < st.length - 1 ? `<small>${x.ms}</small>` : ""}`).join("")}</div>
      ${rec ? "" : `<div class="row"><label>Speed</label><span class="seg" role="group" aria-label="Speed"><button data-jfast="0" aria-pressed="${!f.fast}">As I typed it</button><button data-jfast="1" aria-pressed="${f.fast}">Fast</button></span><span class="note">Small numbers: ms until the next step.</span></div>`}` : ""}
      <p class="note jobwarn" id="jobgames">Nearly every game bans macros. Keep this for typing and work.</p>
      ${playsOut ? "" : `<p class="note" id="jobhold1">On this keyboard's firmware a macro stops when you let go of the key: hold it until it is done. Newer firmware plays it to the end.</p>`}`;
  }
  function startRec() {
    keep();
    const r = createRecorder(ctx.BOARD.keycodes);
    rec = r; form.steps = r.steps; form.fast = false;
    document.activeElement?.blur?.();
    uncatch = catchKeys({
      onDown: (code, t) => {
        const no = r.down(code, t);
        if (no === "code") ctx.status("The keyboard has no code for that key, so it was left out.", "bad");
        if (no === "full") { ctx.status(`That is all a macro can hold (${STEPS_MAX} steps).`, "bad"); return stopRec(); }
        drawForm();
      },
      onUp: (code, t) => { r.up(code, t); drawForm(); },
      onLost: stopRec,
    });
    drawForm();
  }
  function stopRec() {
    if (!rec) return;
    rec.stop(performance.now()); rec = null; uncatch?.(); uncatch = null;
    drawForm();
  }
  // what the form shows now, into `form` (before it is drawn again)
  function keep() {
    if (!form) return;
    if ($("jobterm")) form.term = +$("jobterm").value;
    if ($("jobdtap")) { form.dtap = +$("jobdtap").value; form.dbl = +$("jobdbl").value; form.dhold = +$("jobdhold").value; }
    if ($("jobtap")) { form.tap = +$("jobtap").value; form.hold = +$("jobhold").value; form.other = $("jobother").checked; }
    if ($("jobkc")) form.kc = +$("jobkc").value;
  }

  // Put step lists on free macro nodes; answers their heads, or null (said why).
  // Other keys keep their steps. This key's old steps stay until the new ones
  // are on the keyboard, unless there is not enough room without them.
  async function writeSteps(lists, slot) {
    const all = await ctx.kb.macros(ctx.profile), need = lists.reduce((t, l) => t + l.length, 0);
    const spare = freeNodes(aks, all), own = freeNodes(aks, all, slot);
    if (need > own.length) { ctx.status(`Not enough room: ${own.length} of ${STEPS_MAX} macro steps are free on this profile. Take a macro off first.`, "bad"); return null; }
    const reuse = need > spare.length;
    if (reuse && aks[slot][2] !== AK.NONE) await ctx.kb.setAdvancedKey(ctx.profile, slot, new Uint8Array(AK_SIZE));
    const free = reuse ? own : spare, heads = [];
    for (const l of lists) {
      const p = placeSteps(l, free.splice(0, l.length));
      for (const [first, bytes] of p.writes) await ctx.kb.setMacros(ctx.profile, Uint8Array.from(bytes), first);
      heads.push(p.head);
    }
    return heads;
  }
  async function save() {
    stopRec(); keep();
    const f = form;
    if (f.kind === "mc" && !f.steps.length) return ctx.status("Nothing recorded yet. Press Record and type.", "bad");
    if (f.kind === "dt" && !f.dbl) return ctx.status("Pick what the double tap should send.", "bad");
    let snapAk = null, snapMacros = null, slot = -1, wrote = false;
    try {
      await read();
      const s = slotFor(aks, f.layer, f.key);
      if (s.why) { openForm(f.layer, f.key); return; }
      slot = s.slot;
      snapAk = Uint8Array.from(aks[s.slot]);
      if (f.kind === "mc" || f.kind === "dt") snapMacros = await ctx.kb.macros(ctx.profile);
      const where1 = where(f.layer, f.key);
      let b, said;
      if (f.kind === "mc") {
        const heads = await writeSteps([f.fast ? evenly(f.steps) : f.steps], s.slot);
        if (!heads) return;
        b = encodeMacro({ layer: f.layer, key: f.key, head: heads[0] }); said = `${where1} plays your macro (profile ${ctx.profile + 1}).`;
      } else if (f.kind === "dt") {
        const heads = await writeSteps([f.dtap, f.dhold, f.dbl].map((kc) => (kc ? [{ kc, down: true, ms: 0 }] : [])), s.slot);
        if (!heads) return;
        b = encodeTapDance({ layer: f.layer, key: f.key, tap: heads[0], hold: heads[1], double: heads[2], termMs: f.term });
        said = `${where1}: tap for ${kcText(f.dtap)}, double tap for ${kcText(f.dbl)} (profile ${ctx.profile + 1}).`;
      } else b = f.kind === "th"
        ? encodeTapHold({ layer: f.layer, key: f.key, tap: f.tap, hold: f.hold, termMs: f.term, holdOnOther: f.other })
        : encodeToggle({ layer: f.layer, key: f.key, keycode: f.kc, termMs: f.term });
      await ctx.kb.setAdvancedKey(ctx.profile, s.slot, b);
      wrote = true;
      form = null;
      await ctx.loadProfile();
      ctx.status(said || (f.kind === "th" ? `${where(f.layer, f.key)}: tap for ${kcText(f.tap)}, hold for ${kcText(f.hold)} (profile ${ctx.profile + 1}).`
        : `${where(f.layer, f.key)}: a tap keeps ${kcText(f.kc)} down until the next tap (profile ${ctx.profile + 1}).`), "ok");
    } catch (e) {
      // A read-back that failed must not undo a job that is already on the keyboard
      if (!wrote) {
        if (snapMacros) await ctx.kb.setMacros(ctx.profile, snapMacros).catch(() => {});
        if (snapAk && slot >= 0) await ctx.kb.setAdvancedKey(ctx.profile, slot, snapAk).catch(() => {});
      }
      ctx.status(e.message, "bad");
    }
  }
  async function remove(slot) {
    const a = decodeAk(aks[slot]);
    try {
      await ctx.kb.setAdvancedKey(ctx.profile, slot, new Uint8Array(AK_SIZE));
      if (form && form.key === a.key && form.layer === a.layer) form = null;
      await ctx.loadProfile();
      ctx.status(`${where(a.layer, a.key)} is a normal key again.`, "ok");
    } catch (e) { ctx.status(e.message, "bad"); }
  }

  return {
    async connect() { stopRec(); form = null; ready = true; playsOut = (await ctx.kb?.keysVersion?.()) || 0; await read(); render(); },
    // after every profile load; not before connect() (start() is still reading then)
    async refresh() { if (!ready) return; await read(); render(); },
    // another page: a recording must not go on taking your keys
    left() { stopRec(); },
    // the picked keys or the layer changed: only the button follows
    picked() {
      const b = $("jobnew");
      if (!b) return;
      const one = ctx.sel.size === 1 ? [...ctx.sel][0] : null;
      b.disabled = one === null;
      b.textContent = one === null ? "Pick one key on the picture" : `Set up ${where(ctx.layer(), one)}`;
    },
  };
}
