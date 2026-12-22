// Next to Lowest point mode (Key Print page), 2.08: the neighbour guard
// switch (per profile) and the misclick key, in plain words. 2.11: Echo Guard
// (per profile) with what it has caught since the keyboard was plugged in.
import { addStyle, needs208 } from "./ui208.mjs";

export const SP_MISCLICK = 0xf9;
const KC_BACKSPACE = 40;

addStyle("f8-guard", `
  #guardbox { border-top:1px solid var(--line, #2a2f3a); margin-top:12px; padding-top:12px; display:grid; gap:12px; grid-template-columns:repeat(auto-fit, minmax(280px, 1fr)); }
  #guardbox > div { min-width:0; }
  #guardbox h4 { margin:0 0 4px; font-size:15px; }
  #guardbox p { margin:4px 0 8px; }
  #guardbox kbd { border:1px solid var(--line, #2a2f3a); border-bottom-width:2px; border-radius:4px; padding:0 5px; font:inherit; font-size:12px; color:var(--text, #e8eaf0); }
`);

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
      box.innerHTML = `<div><h4>Neighbour guard and the misclick key</h4><p class="note">A key can't fire early while the key next to it is going down hard, and one key on your keymap marks a misclick.</p>${needs208("This")}</div>`;
      return;
    }
    try { bits = await ctx.kb.neighbourGuard(); } catch { bits = 0; }
    const on = !!(bits & (1 << ctx.profile));
    const where = await findMisclick().catch(() => null);
    const bksp = (ctx.keymap[0] || []).indexOf(KC_BACKSPACE);
    let echo = null;
    if (ctx.echoGuard) { try { echo = await ctx.kb.echoGuard(); } catch { echo = null; } }
    const eon = !!echo && !!(echo.bits & (1 << ctx.profile));
    const echoHtml = !echo ? "" : `<div id="echobox"><h4><label class="switch"><input type="checkbox" id="eguard" ${eon ? "checked" : ""}> Echo Guard</label> <span class="chip ${eon ? "ok" : ""}">${eon ? "on" : "off"} in profile ${ctx.profile + 1}</span></h4>
        <p class="note">Your fingers are linked: when one finger hits a key hard, the fingers next to it dip a little too. Echo Guard spots that dip and doesn't let it press the key. Hit W and the finger resting on A or D no longer fires it. A real press still goes through: a fast one at once, a slow one once it's ${ctx.toMm(echo.depth, ctx.travelUm).toFixed(1)} mm deep. It also works between W, A, S and D, but never between A and D or W and S, so counter-strafing is never touched. On out of the box.</p>
        <p class="note" id="echostats">Since you plugged it in: <b>${echo.caught}</b> finger dips stopped${echo.passed ? `, ${echo.passed} of them pressed on through` : ""}.${echo.changed ? ` Your misclick and missed-it keys have adjusted ${echo.changed} key${echo.changed === 1 ? "" : "s"}.` : ""}</p>
        ${echo.changed ? `<div class="row"><button class="small" id="eforget">Undo what the misclick keys taught it</button></div>` : ""}
        ${echo.positions ? "" : `<p class="note">This build doesn't know where its keys sit, so Echo Guard can't act on it.</p>`}</div>`;
    let proof = null;
    if (ctx.proof) { try { proof = await ctx.kb.proof(); } catch { proof = null; } }
    const proofHtml = !proof ? "" : (() => {
      const v = proofVerdict(proof);
      const mm = ctx.toMm(proof.trialFloor || proof.defaultFloor, ctx.travelUm).toFixed(2);
      const fon = !!(proof.floorBits & (1 << ctx.profile));
      const pct = (x) => (x * 100).toFixed(x < 0.01 && x > 0 ? 2 : 0) + "%";
      const said = proof.marked
        ? `You marked <b>${proof.marked}</b> misclick${proof.marked === 1 ? "" : "s"}; a ${mm} mm floor would have stopped <b>${proof.markedRefused}</b> of them (${pct(v.caught)}). Of your other ${v.others} presses it would have blocked <b>${v.blocked}</b> (${pct(v.cost)}).`
        : `No misclicks marked yet. ${proof.fires} presses judged so far.`;
      const verdict = fon ? `<p class="note"><b>The ${mm} mm floor is on in profile ${ctx.profile + 1}.</b> Lowest point mode won't fire a key early before it's ${mm} mm deep.</p>`
        : v.state === "collecting" ? `<p class="note">Keep playing and press your misclick key whenever a key fires that you didn't mean. After ${PROOF_MIN_MARKS} marks Soul HE tells you whether the floor is worth it for your hands (${PROOF_MIN_MARKS - proof.marked} to go).</p>`
        : v.state === "earned" ? `<p class="note"><b>Proven on your hands:</b> the floor would have stopped ${pct(v.caught)} of your misclicks and blocked only ${pct(v.cost)} of your real presses.</p>`
        : `<p class="note"><b>Not worth it for you yet:</b> it would stop too few of your misclicks, or block too many real presses. Keep the lowest point as it is.</p>`;
      return `<div id="proofbox"><h4>Proof Recorder <span class="chip ok">always on, changes nothing</span></h4>
        <p class="note">Every time a key fires, the keyboard also checks quietly whether a stricter rule (no early fire before ${mm} mm) would have stopped it. Your misclick key now marks any key that just fired, not only early fires. Nothing changes in game until you switch it on, so you only change something that's been proven on your own presses.</p>
        <p class="note" id="proofstats">Since you plugged it in: ${said}</p>${verdict}
        <div class="row">${fon ? `<button class="small" id="flooroff">Turn the floor off in profile ${ctx.profile + 1}</button>` : v.state === "earned" ? `<button class="small" id="flooron">Turn on the ${mm} mm floor in profile ${ctx.profile + 1}</button>` : ""}<button class="small" id="proofreset">Start counting again</button></div></div>`;
    })();
    box.innerHTML = `<div><h4><label class="switch"><input type="checkbox" id="nguard" ${on ? "checked" : ""}> Neighbour guard</label> <span class="chip ${on ? "ok" : ""}">${on ? "on" : "off"} in profile ${ctx.profile + 1}</span></h4>
        <p class="note">While a key is going down hard, the keys right next to it can't fire early. A finger rolling off E no longer fires R at 0.10 mm. A real press on the neighbour still fires: it only has to go a little deeper or faster. On out of the box.</p></div>
      <div><h4>Misclick key</h4>
        <p class="note">Put <b>MISCLICK</b> on a spare key. When a key fires by mistake in a game, press it: the keyboard makes the key that just fired early a little stricter, at once (a key that fired at its normal point is only marked for the Proof Recorder). It sends nothing to the game. In Tournament mode it does nothing (2.10), so nothing changes in a match.</p>
        <p class="note" id="mcwhere">${where ? `It is on <b>${ctx.keyName(where.k)}</b>${where.l ? ` (${where.l === 1 ? "Fn" : "layer " + where.l} layer)` : ""} in profile ${ctx.profile + 1}.` : "Not on your keymap yet."}</p>
        <div class="row">${where ? "" : bksp >= 0 ? `<button class="small" id="mcput">Put it on Fn + Backspace</button>` : ""}<button class="small" id="mckeymap">Choose a key in Keymap</button></div></div>${echoHtml}${proofHtml}`;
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
  document.querySelector('[data-tab="print"]')?.addEventListener("click", () => { if (stale) { stale = false; render(); } });
  return {
    connect: render,
    refresh() { if (box && box.offsetParent) render(); else stale = true; },
  };
}
