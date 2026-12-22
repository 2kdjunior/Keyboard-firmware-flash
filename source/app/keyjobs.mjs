// "Two jobs on one key" (Keymap page): tap-hold and toggle, set with the
// keyboard's own advanced keys (libhmk SET_ADVANCED_KEYS 133; fw/src/
// advanced_keys.c). Tap-hold: a tap sends one key, holding past the hold time
// sends another. Toggle: a tap keeps the key held down until the next tap;
// held longer than the hold time it works as a normal key. Both stay on in
// Tournament mode (layout.c layout_ak_allowed): each press still sends one
// key. Macros and tap dance are left to other apps; this card only shows them.
import { AK, AK_SIZE, encodeTapHold, encodeToggle, decodeAk } from "./protocol.mjs";
import { esc, addStyle } from "./ui208.mjs";

export const TERM_DEFAULT = 200, TERM_MIN = 100, TERM_MAX = 1000;
const LAYER_NAMES = ["Main", "Fn", "Layer 2", "Layer 3", "Layer 4", "Layer 5", "Layer 6", "Layer 7"];

// Which advanced key slot a new tap-hold or toggle for (layer, key) goes in,
// or why it can't: { slot } or { why: "socd" | "full" | "other" | "full-slots", type }
export function slotFor(aks, layer, key) {
  for (let i = 0; i < aks.length; i++) {
    const b = aks[i];
    if (b[2] === AK.NONE || b[0] !== layer) continue;
    const uses = b[1] === key || (b[2] === AK.NULL_BIND && b[3] === key);
    if (!uses) continue;
    if (b[2] === AK.TAP_HOLD || b[2] === AK.TOGGLE) return { slot: i, replace: true };
    return { why: b[2] === AK.NULL_BIND ? "socd" : b[2] === AK.DKS ? "full" : "other", type: b[2] };
  }
  const free = aks.findIndex((b) => b[2] === AK.NONE);
  return free < 0 ? { why: "full-slots" } : { slot: free, replace: false };
}

// Every tap-hold and toggle on a profile: [{ slot, layer, key, type, ... }]
export const jobsOf = (aks) => aks.map((b, slot) => ({ slot, ...decodeAk(b) })).filter((a) => a.type === AK.TAP_HOLD || a.type === AK.TOGGLE);

addStyle("f8-keyjobs", `
  #jobbox .jobform { margin-top:10px; padding:12px 14px; border:1px solid var(--line, #2a2f3a); border-radius:8px; background:var(--s1, #12151c); }
  #jobbox .jobform .row > label:first-child { width:130px; flex:none; }
  #jobbox .jobform select { width:auto; min-width:180px; }
  #jobbox .jobform input[type=range] { flex:1; min-width:120px; max-width:280px; }
  #jobbox .joblist { margin-top:10px; display:flex; flex-direction:column; gap:6px; }
  #jobbox .joblist .pair { padding:6px 10px; display:flex; gap:8px; align-items:center; flex-wrap:wrap; }
  #jobbox .jobwarn { color:var(--warn, #f1c466); }
`);

// ctx: { $, kb, profile, sel, layer() (keymap layer shown), keyName, label,
// kcList ([[code, name]]), keymap, BOARD, status, loadProfile, N }
export function createKeyJobs(ctx) {
  const { $ } = ctx;
  const box = $("jobbox");
  let aks = [], form = null, ready = false; // form: { layer, key, kind, tap, hold, kc, term, other }
  const kcOpts = (sel) => ctx.kcList().map(([v, n]) => `<option value="${v}"${v === sel ? " selected" : ""}>${esc(n)}</option>`).join("");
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
  }

  function render() {
    if (!box) return;
    if (!ctx.kb) { box.innerHTML = ""; return; }
    const one = ctx.sel.size === 1 ? [...ctx.sel][0] : null, L = ctx.layer();
    const jobs = jobsOf(aks);
    const others = aks.map(decodeAk).filter((a) => a.type === AK.MACRO || a.type === AK.TAP_DANCE);
    const open = box.querySelector("details[data-fold]")?.open;
    box.innerHTML = `<h4>Two jobs on one key</h4>
      <p class="note" style="margin:0 0 8px">Tap for one key, hold for another. Or tap once to keep a key held down.</p>
      <div class="row"><button id="jobnew" ${one === null ? "disabled" : ""}>${one === null ? "Pick one key on the picture" : `Set up ${esc(where(L, one))}`}</button></div>
      <div id="jobform"></div>
      <div class="joblist" id="joblist">${jobs.map((j) => `<div class="pair"><b>${esc(where(j.layer, j.key))}</b><span>${j.type === AK.TAP_HOLD
        ? `tap ${esc(kcText(j.tap))}, hold ${esc(kcText(j.hold))} (${j.termMs} ms${j.holdOnOther ? ", or another key" : ""})`
        : `tap to keep ${esc(kcText(j.keycode))} down`}</span><span class="spacer"></span>
        <button class="small" data-jobedit="${j.slot}">Change</button><button class="small danger" data-jobdel="${j.slot}">Remove</button></div>`).join("")}
        ${others.length ? `<p class="note" style="margin:4px 0 0">Also on this profile, set in another app: ${others.map((a) => `${esc(where(a.layer, a.key))} (${a.type === AK.MACRO ? "macro" : "tap dance"})`).join(", ")}. They stay as they are.</p>` : ""}</div>
      <details class="tuck" data-fold="jobs"${open ? " open" : ""}><summary>How it works</summary>
        <p class="note"><b>Tap / hold:</b> a quick tap sends the first key when you let go; holding past the hold time sends the second key for as long as you hold.
        For example Caps Lock: tap for Esc, hold for Ctrl. With "another key counts as hold", pressing any other key while it is down makes it the hold key at once.</p>
        <p class="note"><b>Toggle:</b> a tap keeps the key held down (for example Shift to keep walking, or Ctrl to stay crouched) until you tap it again. Held longer than the hold time, it is a normal key.</p>
        <p class="note">Both stay on in Tournament mode: each press still sends one key. Not on movement keys: a tap-hold key only sends its tap when you let go, so W A S D would move late.
        A key can have one of these, a SOCD pair or a full press, not two. This is per profile and per layer: pick the layer above first.</p></details>`;
    $("jobnew").addEventListener("click", () => { if (ctx.sel.size === 1) openForm(ctx.layer(), [...ctx.sel][0]); });
    box.querySelectorAll("[data-jobedit]").forEach((b) => b.addEventListener("click", () => { const a = decodeAk(aks[+b.dataset.jobedit]); openForm(a.layer, a.key); }));
    box.querySelectorAll("[data-jobdel]").forEach((b) => b.addEventListener("click", () => remove(+b.dataset.jobdel)));
    drawForm();
  }

  function openForm(layer, key) {
    if (key === null || key === undefined) return;
    const s = slotFor(aks, layer, key);
    if (s.why) {
      const n = ctx.keyName(key);
      const msg = s.why === "socd" ? `${n} is in a SOCD pair. A key can't have both: remove the pair on Games, SOCD first.`
        : s.why === "full" ? `${n} has a full press key. A key can't have both: remove it on Games, Extra keys first.`
        : s.why === "other" ? `${n} already has a ${s.type === AK.MACRO ? "macro" : s.type === AK.TAP_DANCE ? "tap dance" : "advanced key"} set in another app. Pick another key.`
        : "Every advanced key slot is in use (32). Remove one first.";
      form = null; drawForm();
      return ctx.status(msg, "bad");
    }
    const a = s.replace ? decodeAk(aks[s.slot]) : null;
    const own = ownCode(layer, key);
    form = {
      layer, key, kind: a?.type === AK.TOGGLE ? "tg" : "th",
      tap: a?.type === AK.TAP_HOLD ? a.tap : own, hold: a?.type === AK.TAP_HOLD ? a.hold : 123 /* Left Ctrl */,
      kc: a?.type === AK.TOGGLE ? a.keycode : own, term: a?.termMs || TERM_DEFAULT, other: a?.type === AK.TAP_HOLD ? a.holdOnOther : false,
    };
    drawForm();
  }

  function drawForm() {
    const el = $("jobform");
    if (!el) return;
    if (!form) { el.innerHTML = ""; return; }
    const f = form, warn = movement().has(f.key) && f.kind === "th";
    el.innerHTML = `<div class="jobform">
      <div class="row"><label>${esc(where(f.layer, f.key))}</label><span class="seg" role="group" aria-label="Kind">
        <button data-jk="th" aria-pressed="${f.kind === "th"}">Tap / hold</button><button data-jk="tg" aria-pressed="${f.kind === "tg"}">Toggle</button></span></div>
      ${f.kind === "th" ? `
        <div class="row"><label for="jobtap">Tap sends</label><select id="jobtap">${kcOpts(f.tap)}</select></div>
        <div class="row"><label for="jobhold">Hold sends</label><select id="jobhold">${kcOpts(f.hold)}</select></div>
        <div class="row"><label for="jobterm">Hold time</label><input type="range" id="jobterm" min="${TERM_MIN}" max="${TERM_MAX}" step="10" value="${f.term}"><span class="val" id="jobtermv">${f.term} ms</span></div>
        <label class="optline"><input type="checkbox" id="jobother" ${f.other ? "checked" : ""}><span>Another key pressed while it is down counts as hold</span></label>`
      : `
        <div class="row"><label for="jobkc">Key to keep down</label><select id="jobkc">${kcOpts(f.kc)}</select></div>
        <div class="row"><label for="jobterm">Normal key after</label><input type="range" id="jobterm" min="${TERM_MIN}" max="${TERM_MAX}" step="10" value="${f.term}"><span class="val" id="jobtermv">${f.term} ms</span></div>`}
      ${warn ? `<p class="note jobwarn" id="jobwarn">${esc(ctx.keyName(f.key))} is a movement key: its tap would only go out when you let go, so you would move late.</p>` : ""}
      <div class="row" style="margin-top:8px"><button class="primary" id="jobsave">Save to the keyboard</button><button id="jobcancel">Cancel</button></div></div>`;
    el.querySelectorAll("[data-jk]").forEach((b) => b.addEventListener("click", () => { keep(); form.kind = b.dataset.jk; drawForm(); }));
    $("jobterm").addEventListener("input", () => { $("jobtermv").textContent = `${$("jobterm").value} ms`; });
    $("jobsave").addEventListener("click", save);
    $("jobcancel").addEventListener("click", () => { form = null; drawForm(); });
  }
  // what the form shows now, into `form` (before it is drawn again)
  function keep() {
    if (!form) return;
    form.term = +$("jobterm").value;
    if ($("jobtap")) { form.tap = +$("jobtap").value; form.hold = +$("jobhold").value; form.other = $("jobother").checked; }
    if ($("jobkc")) form.kc = +$("jobkc").value;
  }

  async function save() {
    keep();
    const f = form;
    try {
      await read();
      const s = slotFor(aks, f.layer, f.key);
      if (s.why) { openForm(f.layer, f.key); return; }
      const b = f.kind === "th"
        ? encodeTapHold({ layer: f.layer, key: f.key, tap: f.tap, hold: f.hold, termMs: f.term, holdOnOther: f.other })
        : encodeToggle({ layer: f.layer, key: f.key, keycode: f.kc, termMs: f.term });
      await ctx.kb.setAdvancedKey(ctx.profile, s.slot, b);
      form = null;
      await ctx.loadProfile();
      ctx.status(f.kind === "th" ? `${where(f.layer, f.key)}: tap for ${kcText(f.tap)}, hold for ${kcText(f.hold)} (profile ${ctx.profile + 1}).`
        : `${where(f.layer, f.key)}: a tap keeps ${kcText(f.kc)} down until the next tap (profile ${ctx.profile + 1}).`, "ok");
    } catch (e) { ctx.status(e.message, "bad"); }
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
    async connect() { form = null; ready = true; await read(); render(); },
    // after every profile load; not before connect() (start() is still reading then)
    async refresh() { if (!ready) return; await read(); render(); },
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
