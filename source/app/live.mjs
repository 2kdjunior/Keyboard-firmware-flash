// Next to Lowest point mode (Key Print page), 2.10: live learning from the
// keyboard alone. Lowest point mode learns each key while you play; this card
// turns it on or off, locks what it learned, makes every key in the profile
// stricter or looser, and lists the Fn keys that do the same with the program
// closed (fw/src/soul_live.c, command 0xB5).
import { addStyle, esc } from "./ui208.mjs";

export const SP = { MISSED: 0xe1, TOURNAMENT: 0xf8, MISCLICK: 0xf9, LEARN: 0xfa, LEARN_RESET: 0xfb, STRICTER: 0xfc, LOOSER: 0xfd, NOISE_CHECK: 0xfe };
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
  [SP.TOURNAMENT, "Tournament mode", "Nothing is learned and the keys above are refused until you turn it off, so nothing changes in a match."],
];
const IS_CONTROL = new Set(CONTROLS.map(([c]) => c));

export const trimWords = (t) => t === 0 ? "Normal" : `${Math.abs(t)} step${Math.abs(t) > 1 ? "s" : ""} ${t > 0 ? "stricter" : "looser"}`;

// Which default Fn keys to add: the board's own Fn layer (keyboard.json),
// only where that key is still empty (transparent) and the control is not on
// the keymap yet. Returns { offset, codes, old, added: [key], taken: [key] }.
export function planFnControls(defaultFn, layers) {
  const fn = layers[1] || [];
  const added = [], taken = [];
  defaultFn.forEach((code, k) => {
    if (!IS_CONTROL.has(code) || layers.some((l) => l && l.includes(code))) return;
    if (fn[k] === KC_TRNS) added.push(k); else taken.push(k);
  });
  if (!added.length) return { offset: 0, codes: [], old: [], added, taken };
  const offset = Math.min(...added), end = Math.max(...added) + 1;
  const old = fn.slice(offset, end);
  const codes = old.map((c, i) => (added.includes(offset + i) ? defaultFn[offset + i] : c));
  return { offset, codes, old, added, taken };
}

addStyle("f10-live", `
  #livebox { border-top:1px solid var(--line, #2a2f3a); margin-top:12px; padding-top:12px; }
  #livebox h4 { margin:0 0 4px; font-size:15px; }
  #livebox p { margin:4px 0 8px; }
  #livebox .lv-row { display:flex; flex-wrap:wrap; gap:10px 22px; align-items:center; margin:8px 0; }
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
      box.innerHTML = `<h4>Live learning from the keyboard</h4><p class="note">Lock what Lowest point mode learned, make every key stricter or looser, and do it all from the keyboard with this program closed.</p>
        <p class="note f8-old">This needs Soul firmware 2.10. Install it from the Home page; your settings stay.</p>`;
      return;
    }
    const p = ctx.profile, on = !!(st.on >> p & 1), locked = !!(st.locked >> p & 1), trim = st.trim[p] ?? 0;
    const layers = await readLayers().catch(() => []);
    const rows = CONTROLS.map(([code, name, what]) => {
      const w = layers.length ? where(layers, code) : null;
      return `<li><span>${w || "not on your keymap"}</span> <span><b>${name}</b>: ${what}</span></li>`;
    }).join("");
    const plan = layers.length ? planFnControls(ctx.BOARD.defaultKeymap[1] || [], layers) : null;
    const showUndo = undo && undo.kb === ctx.kb && undo.profile === p;
    box.innerHTML = `<h4>Live learning from the keyboard <span class="chip ${st.frozen ? "warn" : on ? "ok" : ""}">${st.frozen ? (ctx.tournament ? "paused: Tournament mode" : "locked") : on ? "learning" : "off"} in profile ${p + 1}</span></h4>
      <p class="note">Lowest point mode learns each key while you play. Change how it learns here, or from the keyboard with this program closed (the keys below). The key lights show what changed.</p>
      <div class="lv-row">
        <label class="switch"><input type="checkbox" id="lvon" ${on ? "checked" : ""}> Learning</label>
        <label class="switch"><input type="checkbox" id="lvlock" ${locked ? "checked" : ""}> Lock what it learned</label>
        <span class="lv-trim"><button class="small" id="lvlooser" ${trim <= -TRIM_MAX ? "disabled" : ""}>Looser</button><b id="lvtrim">${trimWords(trim)}</b><button class="small" id="lvstricter" ${trim >= TRIM_MAX ? "disabled" : ""}>Stricter</button></span>
        <button class="small danger" id="lvreset">Forget what it learned</button>
      </div>
      <p class="note">${locked ? "Locked: every key keeps what it learned and nothing changes while you play. Looser and Stricter still work." : "Looser and Stricter move every key in this profile together, on top of what each key learned. The keyboard keeps learning under it."}${ctx.tournament ? " Tournament mode is on: nothing is learned until you turn it off." : ""}</p>
      <h4>Works with Soul HE closed</h4>
      ${st.menu ? `<ul class="lv-cheat">${rows}</ul>` : `<p class="note">This keyboard's firmware has no room for the keyboard-only keys. Use the switches above.</p>`}
      ${st.menu && plan && plan.added.length ? `<div class="row"><button class="small" id="lvadd">Add the keyboard-only controls to my Fn layer</button></div>
        <p class="note">Puts the ${plan.added.length === 1 ? "missing key" : `${plan.added.length} missing keys`} on empty Fn keys in profile ${p + 1}${plan.taken.length ? `. ${plan.taken.map((k) => `Fn + ${esc(ctx.keyName(k))}`).join(", ")} ${plan.taken.length > 1 ? "are" : "is"} already used and stay${plan.taken.length > 1 ? "" : "s"} as ${plan.taken.length > 1 ? "they are" : "it is"}` : ""}. Nothing else changes; W, A, S and D stay as they are.</p>` : ""}
      ${showUndo ? `<div class="f8-undo"><p class="note">${esc(undo.text)}</p><button class="small" id="lvundo">Undo</button></div>` : ""}`;

    $("lvon").addEventListener("change", (e) => {
      // The page's own Lowest point switch does the work (and reloads the profile)
      const sw = $("lpon");
      if (!sw || sw.disabled) { e.target.checked = !e.target.checked; return; }
      sw.checked = e.target.checked;
      sw.dispatchEvent(new Event("change"));
    });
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
    $("lvreset").addEventListener("click", () => $("lpreset")?.click());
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
  document.querySelector('[data-tab="print"]')?.addEventListener("click", () => render());
  return {
    connect() { undo = null; return render(); },
    refresh() { if (box && box.offsetParent) render(); },
  };
}
