// "Misclick protection" card under Lowest point mode (Key Print page): one
// row each for the neighbour guard and the misclick key (2.08), Echo Guard and
// the Proof Recorder (2.11), with the long explanation folded under each row.
import { addStyle, needs208 } from "./ui208.mjs";
import { pcText } from "./keycode.mjs";

export const SP_MISCLICK = 0xf9;
const KC_BACKSPACE = 40;

addStyle("f8-guard", `
  #guardbox h4 { display:flex; align-items:center; gap:10px; margin:0 0 4px; font-size:16px; }
  #guardbox .gd-row { display:grid; grid-template-columns:minmax(0, 1fr) auto; gap:4px 20px; align-items:center; padding:14px 0; border-top:1px solid var(--line, #2a2f3a); }
  #guardbox h4 + .gd-row { border-top:0; }
  #guardbox .gd-row:last-child { padding-bottom:0; }
  #guardbox .gd-row b.gd-name { display:block; font-size:14px; }
  #guardbox .gd-row .gd-line { margin:0; color:var(--dim, #9aa3b2); font-size:13px; }
  #guardbox .gd-row > details { grid-column:1 / -1; margin:0; }
  #guardbox .gd-row > details > summary { font-size:12.5px; color:var(--faint, #7f889b); }
  #guardbox .gd-row > details p { margin:6px 0 0; }
  #guardbox .gd-row > details .row { margin:10px 0 0; }
`);

// The folds that are open (by name), so a redraw leaves them open
export const openFolds = (box) => new Set([...box.querySelectorAll("details[data-fold][open]")].map((d) => d.dataset.fold));

// 2.11 Proof Recorder: is the depth floor proven on this player's hands?
// Worth it when it would have stopped at least 30% of the misclicks they
// marked and blocked at most 0.2% of their other presses, from 30 marks on.
export const PROOF_MIN_MARKS = 30;
export function proofVerdict(p) {
  const others = Math.max(0, p.fires - p.marked);
  const blocked = Math.max(0, p.refused - p.markedRefused);
  const caught = p.marked ? p.markedRefused / p.marked : 0;
  const cost = others ? blocked / others : 0;
  const state = p.marked < PROOF_MIN_MARKS ? "collecting" : caught >= 0.3 && cost <= 0.002 ? "earned" : "no";
  return { state, others, blocked, caught, cost };
}

export function createGuard(ctx) {
  const { $ } = ctx;
  const box = $("guardbox");
  let bits = 0;

  // Where the misclick key is now (layer, key) in this profile, if anywhere
  async function findMisclick() {
    for (let l = 0; l < ctx.BOARD.numLayers; l++) {
      const km = l === 0 && ctx.keymap[0] ? ctx.keymap[0] : await ctx.kb.keymap(ctx.profile, l);
      const k = km.indexOf(SP_MISCLICK);
      if (k >= 0 && k < ctx.N) return { l, k };
    }
    return null;
  }

  async function render() {
    if (!box) return;
    if (!ctx.kb) { box.innerHTML = ""; return; }
    if (!ctx.v208) {
      box.innerHTML = `<div class="auto"><h4>Misclick protection</h4><p class="note">A key can't fire early while the key next to it is going down hard, and one key on your keymap marks a misclick.</p>${needs208("This")}</div>`;
      return;
    }
    try { bits = await ctx.kb.neighbourGuard(); } catch { bits = 0; }
    const on = !!(bits & (1 << ctx.profile));
    const where = await findMisclick().catch(() => null);
    const bksp = (ctx.keymap[0] || []).indexOf(KC_BACKSPACE);
    let echo = null;
    if (ctx.echoGuard) { try { echo = await ctx.kb.echoGuard(); } catch { echo = null; } }
    const eon = !!echo && !!(echo.bits & (1 << ctx.profile));
    const fold = (name, html) => `<details class="tuck" data-fold="${name}"><summary>How it works</summary>${html}</details>`;
    const echoHtml = !echo ? "" : `<div class="gd-row" id="echobox"><div><b class="gd-name">Echo Guard</b>
        <p class="gd-line" id="echostats">Stops a finger dragged along by its neighbour. <b>${echo.caught}</b> finger dips stopped${echo.passed ? `, ${echo.passed} of them pressed on through` : ""} since you plugged it in.</p>
        ${echo.positions ? "" : `<p class="gd-line">This build doesn't know where its keys sit, so Echo Guard can't act on it.</p>`}</div>
        <label class="switch"><span class="sr">Echo Guard</span><input type="checkbox" id="eguard" ${eon ? "checked" : ""}></label>
        ${fold("echo", `<p class="note">Your fingers are linked: when one finger hits a key hard, the fingers next to it dip a little too. Echo Guard spots that dip and doesn't let it press the key. Hit ${pcText("W")} and the finger resting on ${pcText("A")} or D no longer fires it. A real press still goes through: a fast one at once, a slow one once it's ${ctx.toMm(echo.depth, ctx.travelUm).toFixed(1)} mm deep. It also works between W, A, S and D, but never between A and D or W and S, so counter-strafing is never touched. On out of the box.</p>
        ${echo.changed ? `<div class="row"><button class="small" id="eforget">Undo what the misclick keys taught it</button><span class="note">Your misclick and missed-it keys have adjusted ${echo.changed} key${echo.changed === 1 ? "" : "s"}.</span></div>` : ""}`)}</div>`;
    let proof = null;
    if (ctx.proof) { try { proof = await ctx.kb.proof(); } catch { proof = null; } }
    const proofHtml = !proof ? "" : (() => {
      const v = proofVerdict(proof);
      const mm = ctx.toMm(proof.trialFloor || proof.defaultFloor, ctx.travelUm).toFixed(2);
      const fon = !!(proof.floorBits & (1 << ctx.profile)), floorMm = ctx.toMm(proof.floorUnits, ctx.travelUm).toFixed(2);   // as it is now, not the trial
      const pct = (x) => (x * 100).toFixed(x < 0.01 && x > 0 ? 2 : 0) + "%";
      const said = proof.marked
        ? `You marked <b>${proof.marked}</b> misclick${proof.marked === 1 ? "" : "s"}; a ${mm} mm floor would have stopped <b>${proof.markedRefused}</b> of them (${pct(v.caught)}). Of your other ${v.others} presses it would have blocked <b>${v.blocked}</b> (${pct(v.cost)}).`
        : `No misclicks marked yet. ${proof.fires} presses judged so far.`;
      const verdict = fon ? `<b>The ${floorMm} mm floor is on in profile ${ctx.profile + 1}.</b> Lowest point mode won't fire a key early before it's ${floorMm} mm deep.`
        : v.state === "collecting" ? `After ${PROOF_MIN_MARKS} marks with your misclick key, it tells you whether a stricter rule is worth it (${PROOF_MIN_MARKS - proof.marked} to go).`
        : v.state === "earned" ? `<b>Proven on your hands:</b> a ${mm} mm floor would have stopped ${pct(v.caught)} of your misclicks and blocked only ${pct(v.cost)} of your real presses.`
        : `<b>Not worth it for you yet:</b> a stricter rule would stop too few of your misclicks, or block too many real presses. Keep the lowest point as it is.`;
      return `<div class="gd-row" id="proofbox"><div><b class="gd-name">Proof Recorder</b><p class="gd-line">${verdict}</p></div>
        ${fon ? `<button class="small" id="flooroff">Turn the floor off</button>` : v.state === "earned" ? `<button class="small" id="flooron">Turn on the ${mm} mm floor</button>` : "<span></span>"}
        ${fold("proof", `<p class="note">Always on, and changes nothing by itself. Every time a key fires, the keyboard also checks quietly whether a stricter rule (no early fire before ${mm} mm) would have stopped it. Press your misclick key whenever a key fires that you didn't mean: it marks any key that just fired, not only early fires. Nothing changes in game until you switch the floor on, so you only change something that's been proven on your own presses.</p>
        <p class="note" id="proofstats">Since you plugged it in: ${said}</p>
        <div class="row"><button class="small" id="proofreset">Start counting again</button></div>`)}</div>`;
    })();
    const open = openFolds(box);
    box.innerHTML = `<div class="auto"><h4>Misclick protection <span class="chip">profile ${ctx.profile + 1}</span></h4>
      <div class="gd-row" id="gd-neighbour"><div><b class="gd-name">Neighbour guard</b><p class="gd-line">A finger rolling off one key can't fire the key next to it.</p></div>
        <label class="switch"><span class="sr">Neighbour guard</span><input type="checkbox" id="nguard" ${on ? "checked" : ""}></label>
        ${fold("neighbour", `<p class="note">While a key is going down hard, the keys right next to it can't fire early. A finger rolling off E no longer fires R at 0.10 mm. A real press on the neighbour still fires: it only has to go a little deeper or faster. On out of the box.</p>`)}</div>
      ${echoHtml}
      <div class="gd-row" id="gd-misclick"><div><b class="gd-name">Misclick key</b>
        <p class="gd-line">Press it when a key fires by mistake: that key gets stricter. <span id="mcwhere">${where ? `It is on <b>${where.l ? (where.l === 1 ? "Fn + " : `layer ${where.l}, `) : ""}${ctx.keyName(where.k)}</b>.` : "Not on your keymap yet."}</span></p></div>
        <span class="gd-btns">${where ? "" : bksp >= 0 ? `<button class="small" id="mcput">Put it on Fn + Backspace</button> ` : ""}<button class="small" id="mckeymap">${where ? "Move it" : "Choose a key"}</button></span>
        ${fold("misclick", `<p class="note">Put <b>MISCLICK</b> on a spare key. When a key fires by mistake in a game, press it: the keyboard makes the key that just fired early a little stricter, at once (a key that fired at its normal point is only marked for the Proof Recorder). It sends nothing to the game.</p>`)}</div>
      ${proofHtml}</div>`;
    box.querySelectorAll("details[data-fold]").forEach((d) => { d.open = open.has(d.dataset.fold); });
    const setFloor = async (on) => {
      try {
        await ctx.kb.setDepthFloor(ctx.profile, on, proof.trialFloor === proof.defaultFloor ? 0 : proof.trialFloor);
        ctx.status(on ? `The depth floor is on in profile ${ctx.profile + 1}.` : `The depth floor is off in profile ${ctx.profile + 1}: keys fire at their lowest point again.`, "ok");
        render();
      } catch (err) { ctx.status(err.message, "bad"); }
    };
    $("flooron")?.addEventListener("click", () => setFloor(true));
    $("flooroff")?.addEventListener("click", () => setFloor(false));
    $("proofreset")?.addEventListener("click", async () => {
      try { await ctx.kb.resetProof(); ctx.status("The Proof Recorder starts counting again.", "ok"); render(); }
      catch (err) { ctx.status(err.message, "bad"); }
    });
    $("eguard")?.addEventListener("change", async (e) => {
      try {
        const r = await ctx.kb.setEchoGuard(ctx.profile, e.target.checked);
        ctx.status(r.bits & (1 << ctx.profile) ? `Echo Guard is on in profile ${ctx.profile + 1}.` : `Echo Guard is off in profile ${ctx.profile + 1}: a finger dragged along by its neighbour can fire a key again.`, "ok");
        render();
      } catch (err) { e.target.checked = !e.target.checked; ctx.status(err.message, "bad"); }
    });
    $("eforget")?.addEventListener("click", async () => {
      try { await ctx.kb.forgetEcho(); ctx.status("Echo Guard is back to its starting depth on every key.", "ok"); render(); }
      catch (err) { ctx.status(err.message, "bad"); }
    });
    $("nguard").addEventListener("change", async (e) => {
      try {
        bits = await ctx.kb.setNeighbourGuard(ctx.profile, e.target.checked);
        ctx.status(bits & (1 << ctx.profile) ? `Neighbour guard is on in profile ${ctx.profile + 1}.` : `Neighbour guard is off in profile ${ctx.profile + 1}: neighbours can fire early again.`, "ok");
        render();
      } catch (err) { e.target.checked = !e.target.checked; ctx.status(err.message, "bad"); }
    });
    $("mcput")?.addEventListener("click", async () => {
      try {
        await ctx.kb.setKey(ctx.profile, 1, bksp, SP_MISCLICK);
        ctx.status(`Fn + Backspace is now the misclick key (profile ${ctx.profile + 1}).`, "ok");
        render();
      } catch (err) { ctx.status(err.message, "bad"); }
    });
    $("mckeymap").addEventListener("click", () => {
      ctx.goPage("keymap");
      const s = $("kcsearch");
      if (s) { s.value = "misclick"; s.dispatchEvent(new Event("input")); }
    });
  }

  // Reading the keymap layers takes a moment: only while the page shows
  let stale = false;
  document.querySelector('[data-tab="lowest"]')?.addEventListener("click", () => { if (stale) { stale = false; render(); } });
  return {
    connect: render,
    refresh() { if (box && box.offsetParent) render(); else stale = true; },
  };
}
