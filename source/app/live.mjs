// "Tune how it learns" card under Lowest point mode (Key Print page), 2.10.
// Lowest point mode learns each key while you play (its own switch turns that
// on); this card makes every key in the profile stricter or looser, locks what
// was learned, and lists the Fn keys that do the same with the program closed
// (fw/src/soul_live.c, command 0xB5).
import { addStyle, esc } from "./ui208.mjs";
import { openFolds } from "./guard.mjs";

export const SP = { MISSED: 0xe1, MISCLICK: 0xf9, LEARN: 0xfa, LEARN_RESET: 0xfb, STRICTER: 0xfc, LOOSER: 0xfd, NOISE_CHECK: 0xfe,
  // 2.25: actuation and Rapid Trigger from the keyboard (fw/src/soul_live.c)
  DEEPER: 0xe2, HIGHER: 0xe3, RT_LESS: 0xe4, RT_MORE: 0xe5, RTP_PLUS: 0xe6 };
const KC_TRNS = 1;
export const TRIM_MAX = 4;

// The keyboard-only controls, in the order of the cheat sheet
export const CONTROLS = [
  [SP.LEARN, "Learn", "Tap: live learning on or off in this profile. Hold for 1 second: lock what it learned, so it stops changing (hold again to unlock). While you hold it, every key shows how strict it is: green loose, red strict, purple only past its firm point."],
  [SP.LOOSER, "Looser", "Every key in this profile one step looser: fires earlier. The number keys show where you are (5 is normal, 1 the loosest)."],
  [SP.STRICTER, "Stricter", "Every key in this profile one step stricter: fewer misclicks (9 the strictest)."],
  [SP.MISCLICK, "Misclick", "A key just fired when you didn't mean it: that key gets stricter at once and flashes red."],
  [SP.MISSED, "Missed it", "A press you meant didn't fire: that key gets looser at once and flashes green."],
  [SP.LEARN_RESET, "Reset a key", "Tap, then press the key that should start learning again (that press is not sent; Esc cancels). Hold for 3 seconds: every key starts again."],
  [SP.NOISE_CHECK, "Noise check", "While you hold it, every key shows how still its sensor is: green still, yellow and orange some noise, red noisy."],
  [SP.HIGHER, "Fire sooner", "Every key in this profile fires about 0.1 mm higher. Hold it to keep going. Each key keeps its own difference."],
  [SP.DEEPER, "Fire later", "Every key in this profile fires about 0.1 mm deeper. While you press, the number row shows W's point: white the millimetres, blue the tenths (1.8 mm: 1 white, 8 blue)."],
  [SP.RT_MORE, "Rapid Trigger more", "Keys with Rapid Trigger on react to about 0.05 mm less movement. The number row shows W's distance: white the tenths, blue the hundredths."],
  [SP.RT_LESS, "Rapid Trigger less", "Keys with Rapid Trigger on need about 0.05 mm more movement to press again or let go."],
  [SP.RTP_PLUS, "Rapid Trigger +", "Tap, then press a key. Hold it lightly, the way you hold it in a game, then hard. The key's light shows how much its floor gives. Tap again to turn Rapid Trigger + on or off for that key. Esc cancels."],
];
// The actuation and Rapid Trigger keys: only on firmware that has them
export const ONBOARD = new Set([SP.HIGHER, SP.DEEPER, SP.RT_MORE, SP.RT_LESS]);
const IS_CONTROL = new Set(CONTROLS.map(([c]) => c));

export const trimWords = (t) => t === 0 ? "Normal" : `${Math.abs(t)} step${Math.abs(t) > 1 ? "s" : ""} ${t > 0 ? "stricter" : "looser"}`;

// Which default Fn keys to add: the board's own Fn layer (keyboard.json),
// only where that key is still empty (transparent) and the control is not on
// the keymap yet. Returns { offset, codes, old, added: [key], taken: [key] }.
// onboard false: firmware without the actuation keys (they are left out).
export function planFnControls(defaultFn, layers, onboard = true) {
  const fn = layers[1] || [];
  const added = [], taken = [];
  defaultFn.forEach((code, k) => {
    if (!IS_CONTROL.has(code) || (!onboard && ONBOARD.has(code)) || layers.some((l) => l && l.includes(code))) return;
    if (fn[k] === KC_TRNS) added.push(k); else taken.push(k);
  });
  if (!added.length) return { offset: 0, codes: [], old: [], added, taken };
  const offset = Math.min(...added), end = Math.max(...added) + 1;
  const old = fn.slice(offset, end);
  const codes = old.map((c, i) => (added.includes(offset + i) ? defaultFn[offset + i] : c));
  return { offset, codes, old, added, taken };
}

addStyle("f10-live", `
  #livebox h4 { display:flex; align-items:center; gap:10px; margin:0 0 4px; font-size:16px; }
  #livebox p { margin:4px 0 8px; }
  #livebox .lv-row { display:flex; flex-wrap:wrap; gap:12px 28px; align-items:center; margin:12px 0 4px; }
  #livebox .lv-row > .switch { margin-left:auto; }
  #livebox .lv-trim { display:inline-flex; align-items:center; gap:8px; }
  #livebox .lv-trim b { min-width:118px; text-align:center; font-variant-numeric:tabular-nums; }
  #livebox kbd { border:1px solid var(--line, #2a2f3a); border-bottom-width:2px; border-radius:4px; padding:0 5px; font:inherit; font-size:12px; color:var(--text, #e8eaf0); }
  #livebox .lv-cheat { list-style:none; margin:6px 0 8px; padding:0; display:grid; gap:6px; font-size:13px; color:var(--dim, #9aa3b2); }
  #livebox .lv-cheat b { color:var(--text, #e8eaf0); font-weight:600; }
  #livebox .lv-cheat li { display:grid; grid-template-columns:116px 1fr; gap:8px; align-items:baseline; }
`);

export function createLive(ctx) {
  const { $ } = ctx;
  const guard = $("guardbox");
  let box = $("livebox");
  if (!box && guard) {
    box = document.createElement("div");
    box.id = "livebox";
    guard.after(box);
  }
  let undo = null; // { kb, profile, offset, old, text }

  // Where each control is on this profile's keymap: "Fn + L", "Caps", ...
  async function readLayers() {
    const layers = [];
    for (let l = 0; l < ctx.BOARD.numLayers; l++) layers.push(l === 0 && ctx.keymap[0] ? ctx.keymap[0] : await ctx.kb.keymap(ctx.profile, l));
    return layers;
  }
  const layerName = (l) => (l === 1 ? "Fn" : `Layer ${l}`);
  function where(layers, code) {
    for (let l = 0; l < layers.length; l++) {
      const k = layers[l].indexOf(code);
      if (k >= 0 && k < ctx.N) return l ? `<kbd>${layerName(l)}</kbd> + <kbd>${esc(ctx.keyName(k))}</kbd>` : `<kbd>${esc(ctx.keyName(k))}</kbd>`;
    }
    return null;
  }

  async function render() {
    if (!box) return;
    if (!ctx.kb || !ctx.v208) { box.innerHTML = ""; return; }
    let st;
    try { st = await ctx.kb.learn(); } catch {
      box.innerHTML = `<div class="auto"><h4>Tune how it learns</h4><p class="note">Lock what Lowest point mode learned, make every key stricter or looser, and do it all from the keyboard with this program closed.</p>
        <p class="note f8-old">This needs Soul firmware 2.10 or newer. Update it under Settings, Firmware; your settings stay.</p></div>`;
      return;
    }
    // (learning: Lowest point mode is on, or from Soul 2.18 every key adjusts itself)
    const p = ctx.profile, on = !!((st.on | st.adjustOn) >> p & 1), locked = !!(st.locked >> p & 1), trim = st.trim[p] ?? 0;
    const layers = await readLayers().catch(() => []);
    const rows = CONTROLS.filter(([code]) => st.onboard || !ONBOARD.has(code)).map(([code, name, what]) => {
      const w = layers.length ? where(layers, code) : null;
      return `<li><span>${w || "not on your keymap"}</span> <span><b>${name}</b>: ${what}</span></li>`;
    }).join("");
    const plan = layers.length ? planFnControls(ctx.BOARD.defaultKeymap[1] || [], layers, st.onboard) : null;
    const showUndo = undo && undo.kb === ctx.kb && undo.profile === p;
    const addable = st.menu && plan && plan.added.length;
    const said = locked ? "Locked: every key keeps what it learned. Looser and Stricter still work." : "Looser fires earlier. Stricter means fewer misclicks.";
    const open = openFolds(box);
    box.innerHTML = `<div class="auto"><h4>Tune how it learns <span class="chip ${st.frozen ? "warn" : on ? "ok" : ""}">${st.frozen ? "locked" : on ? "learning" : "off"} in profile ${p + 1}</span></h4>
      <p class="note">${said}</p>
      <div class="lv-row">
        <span class="lv-trim"><button class="small" id="lvlooser" ${trim <= -TRIM_MAX ? "disabled" : ""}>Looser</button><b id="lvtrim">${trimWords(trim)}</b><button class="small" id="lvstricter" ${trim >= TRIM_MAX ? "disabled" : ""}>Stricter</button></span>
        <label class="switch">Lock what it learned<input type="checkbox" id="lvlock" ${locked ? "checked" : ""}></label>
      </div>
      ${addable ? `<div class="row" style="margin:12px 0 4px"><button class="small" id="lvadd">Add the keyboard-only controls to my Fn layer</button></div>
        <p class="note">Puts the ${plan.added.length === 1 ? "missing key" : `${plan.added.length} missing keys`} on empty Fn keys in profile ${p + 1}${plan.taken.length ? `. ${plan.taken.map((k) => `Fn + ${esc(ctx.keyName(k))}`).join(", ")} ${plan.taken.length > 1 ? "are" : "is"} already used and stay${plan.taken.length > 1 ? "" : "s"} as ${plan.taken.length > 1 ? "they are" : "it is"}` : ""}. Nothing else changes; W, A, S and D stay as they are.</p>` : ""}
      ${showUndo ? `<div class="f8-undo"><p class="note">${esc(undo.text)}</p><button class="small" id="lvundo">Undo</button></div>` : ""}
      <details class="tuck" data-fold="keys"><summary>Keys that work with Soul HE closed</summary>
        ${st.menu ? `<ul class="lv-cheat">${rows}</ul>` : `<p class="note">This keyboard's firmware has no room for the keyboard-only keys. Use the switches above.</p>`}</details>
      <details class="tuck" data-fold="how"><summary>How it works</summary>
        <p class="note">Lowest point mode learns each key while you play. Change how it learns here, or from the keyboard with this program closed. The key lights show what changed.</p>
        <p class="note">Looser and Stricter move every key in this profile together, on top of what each key learned, and the keyboard keeps learning under it. While it is locked, every key keeps what it learned and nothing changes while you play.</p>
        ${st.onboard ? `<p class="note">Fire sooner, Fire later and the Rapid Trigger keys change the actuation point and Rapid Trigger of every key in this profile, as the Actuation page does. The keyboard saves them 2 seconds after your last press, once no key is down; this program shows them the next time you open Actuation. In Lowest point mode or with Intent Trigger, the actuation point is where a slow press fires. They are refused (the key flashes red) while learning is locked.</p>` : ""}</details></div>`;
    box.querySelectorAll("details[data-fold]").forEach((d) => { d.open = open.has(d.dataset.fold); });

    $("lvlock").addEventListener("change", async (e) => {
      try {
        const r = await ctx.kb.setLearn(p, e.target.checked, trim);
        ctx.status(r.locked >> p & 1 ? `Profile ${p + 1} keeps what it learned: nothing changes while you play.` : `Profile ${p + 1} learns again as you play.`, "ok");
      } catch (err) { ctx.status(err.message, "bad"); }
      render();
    });
    const setTrim = async (d) => {
      try {
        // From what the keyboard has now (a quick second click, Fn + [ / ])
        const now = await ctx.kb.learn();
        const t = Math.max(-TRIM_MAX, Math.min(TRIM_MAX, (now.trim[p] ?? 0) + d));
        const r = await ctx.kb.setLearn(p, !!(now.locked >> p & 1), t);
        ctx.status(`Every key in profile ${p + 1}: ${trimWords(r.trim[p]).toLowerCase()}.`, "ok");
      } catch (err) { ctx.status(err.message, "bad"); }
      render();
    };
    $("lvlooser").addEventListener("click", () => setTrim(-1));
    $("lvstricter").addEventListener("click", () => setTrim(1));
    $("lvadd")?.addEventListener("click", async () => {
      try {
        await ctx.kb.setKeys(p, 1, plan.offset, plan.codes);
        undo = { kb: ctx.kb, profile: p, offset: plan.offset, old: plan.old,
          text: `Added ${plan.added.map((k) => `Fn + ${ctx.keyName(k)}`).join(", ")} in profile ${p + 1}.` };
        ctx.status(`The keyboard-only controls are on your Fn layer in profile ${p + 1}.`, "ok");
      } catch (err) { ctx.status(err.message, "bad"); }
      render();
    });
    $("lvundo")?.addEventListener("click", async () => {
      const u = undo;
      try {
        await u.kb.setKeys(u.profile, 1, u.offset, u.old);
        undo = null;
        ctx.status(`Your Fn layer in profile ${u.profile + 1} is back as it was.`, "ok");
      } catch (err) { ctx.status(err.message, "bad"); }
      render();
    });
  }

  // Fn + L and the other keys change this on the keyboard itself: read it
  // again whenever the page is shown
  document.querySelector('[data-tab="lowest"]')?.addEventListener("click", () => render());
  return {
    connect() { undo = null; return render(); },
    refresh() { if (box && box.offsetParent) render(); },
  };
}
