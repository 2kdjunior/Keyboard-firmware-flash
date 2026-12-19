// Next to Lowest point mode (Key Print page), 2.08: the neighbour guard
// switch (per profile) and the misclick key, in plain words.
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
    box.innerHTML = `<div><h4><label class="switch"><input type="checkbox" id="nguard" ${on ? "checked" : ""}> Neighbour guard</label> <span class="chip ${on ? "ok" : ""}">${on ? "on" : "off"} in profile ${ctx.profile + 1}</span></h4>
        <p class="note">While a key is going down hard, the keys right next to it can't fire early. A finger rolling off E no longer fires R at 0.10 mm. A real press on the neighbour still fires: it only has to go a little deeper or faster. On out of the box.</p></div>
      <div><h4>Misclick key</h4>
        <p class="note">Put <b>MISCLICK</b> on a spare key. When a key fires by mistake in a game, press it: the keyboard makes the key that just fired early a little stricter, at once. It sends nothing to the game. In Tournament mode it does nothing (2.10), so nothing changes in a match.</p>
        <p class="note" id="mcwhere">${where ? `It is on <b>${ctx.keyName(where.k)}</b>${where.l ? ` (${where.l === 1 ? "Fn" : "layer " + where.l} layer)` : ""} in profile ${ctx.profile + 1}.` : "Not on your keymap yet."}</p>
        <div class="row">${where ? "" : bksp >= 0 ? `<button class="small" id="mcput">Put it on Fn + Backspace</button>` : ""}<button class="small" id="mckeymap">Choose a key in Keymap</button></div></div>`;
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
