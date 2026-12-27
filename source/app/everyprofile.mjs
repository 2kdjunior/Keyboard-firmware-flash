// "On every profile" on the Keys page (3.1): a key changed there (also
// cleared, put back, swapped or changed by pressing) changes on every profile
// where it did the same as on the one shown. A profile where it is something
// else keeps its own and is named. Off (the default): the shown profile only.
// Tap-hold, macros and SOCD stay as each profile has them. GET_KEYMAP and
// SET_KEYMAP only.
import { addStyle } from "./ui208.mjs";
import { AK } from "./protocol.mjs";
import { goneWords } from "./undo.mjs";

export const STORE = "soul-keys-every-profile";

// maps[p]: profile p's codes on one layer; from: the profile shown; list:
// [[key, code]] to write; together: all or nothing per profile (a swap).
// -> { writes: [[profile, key, was, code]], changed: profiles that get it,
//      already: profiles where it was so before, skipped: profiles with their
//      own key there }
export function planProfiles(maps, from, list, together = false) {
  const writes = [], changed = [], already = [], skipped = [];
  maps.forEach((m, p) => {
    // a profile that has the new code already is not one with its own key
    if (list.every(([k, v]) => m[k] === v)) { already.push(p); return; }
    const old = ([k]) => p === from || m[k] === maps[from][k];
    // a swap looks at the keys together: a profile with one of the two codes
    // on both keys has its own there
    const take = together ? (list.every(old) ? list : []) : list.filter((x) => old(x) || m[x[0]] === x[1]);
    if (take.length < list.length) skipped.push(p);
    const mine = take.filter(([k, v]) => m[k] !== v);
    if (mine.length) changed.push(p);
    for (const [k, v] of mine) writes.push([p, k, m[k], v]);
  });
  return { writes, changed, already, skipped };
}

const profiles = (list) => {
  const n = list.map((p) => p + 1);
  return n.length === 1 ? `profile ${n[0]} has its own key there` : `profiles ${n.slice(0, -1).join(", ")} and ${n.at(-1)} have their own keys there`;
};
export const planWords = ({ changed, already = [], skipped }, total) => (changed.length === total ? `Changed on all ${total} profiles.`
  : already.length === total ? `It was so on all ${total} profiles already.`
  : [`Changed on ${changed.length} profile${changed.length === 1 ? "" : "s"}`, already.length && `${already.length} had it already`, skipped.length && profiles(skipped)].filter(Boolean).join("; ") + ".");

addStyle("f31-everyprofile", `
  #kmline { display:flex; align-items:center; gap:8px 16px; flex-wrap:wrap; margin:-4px 0 12px; }
  #kmline #remapbar { flex:1; min-width:320px; margin:0; }
  #kmevery { display:flex; align-items:center; gap:8px; font-size:13.5px; }
`);

// ctx: the page's block and reread() (reads every layer of the shown profile
// again and paints), plain(k) (a key by what it was sold as)
export function createEveryProfile(ctx) {
  const { $ } = ctx;
  const store = (() => { try { return window.localStorage; } catch { return null; } })();
  let on = false, busy = false;
  try { on = store?.getItem(STORE) === "1"; } catch { /* private mode */ }

  const line = document.createElement("div"), box = document.createElement("div");
  line.id = "kmline"; box.id = "kmevery";
  $("remapbar").before(line);
  box.innerHTML = `<button class="small hidden" id="kmeveryundo">Undo</button>
    <label class="switch"><input type="checkbox" id="kmeveryon"><span>On every profile</span></label>
    <button class="q" type="button" popovertarget="h-every" aria-label="What On every profile does">?</button>
    <div class="pop" id="h-every" popover><p>A key you change here also changes on every profile where it does the same as on this one. A profile where it does something else keeps its own.</p><p>Tap-hold, macros and SOCD stay as each profile has them.</p></div>`;
  line.append($("remapbar"), box);
  $("kmeveryon").checked = on;
  $("kmeveryon").addEventListener("change", () => {
    on = $("kmeveryon").checked;
    try { store?.setItem(STORE, on ? "1" : "0"); } catch { /* private mode */ }
  });

  function render() {
    box.classList.toggle("hidden", !ctx.kb || ctx.numProfiles < 2);
    $("kmeveryundo").classList.toggle("hidden", !ctx.undoAll.of("keys"));
    $("kmeveryundo").disabled = busy;
  }
  ctx.undoAll.onChange(render);
  $("kmeveryundo").addEventListener("click", async () => {
    busy = true; render();
    try {
      const u = await ctx.undoAll.undo("keys", ctx.reread);
      if (u) ctx.status(`Undone: ${u.name} is as it was on every profile.`, "ok");
    } catch (e) { ctx.status(`Undo stopped: ${goneWords(e)}. Press Undo again.`, "bad"); }
    busy = false; render();
  });

  // Which of the changed keys have a second job (stays per profile)
  async function extras(layer, writes) {
    const keys = new Set();
    for (const p of new Set(writes.map((w) => w[0]))) {
      const aks = await ctx.kb.advancedKeys(p).catch(() => []);
      for (const [wp, k] of writes) {
        if (wp === p && aks.some((b) => b[2] !== AK.NONE && b[0] === layer && (b[1] === k || (b[2] === AK.NULL_BIND && b[3] === k)))) keys.add(k);
      }
    }
    return [...keys].map((k) => ctx.plain(k));
  }

  return {
    render,
    get on() { return on && ctx.numProfiles > 1; },
    // Writes [[key, code]] on this layer; answers the words to add to "done"
    async write(layer, list, together = false) {
      const kb = ctx.kb, from = ctx.profile, P = ctx.numProfiles;
      if (!(on && P > 1)) {
        for (const [k, v] of list) await kb.setKey(from, layer, k, v);
        return "";
      }
      if (!list.length) return "";
      const maps = [];
      for (let p = 0; p < P; p++) maps.push(await kb.keymap(p, layer));
      const plan = planProfiles(maps, from, list, together);
      if (plan.writes.length) {
        const name = list.length === 1 ? `the change on ${ctx.plain(list[0][0])}` : `the change on ${list.length} keys`;
        ctx.undoAll.note("keys", name, async () => { for (const [p, k, was] of plan.writes) await ctx.kb.setKey(p, layer, k, was); });
        try {
          for (const [p, k, , v] of plan.writes) await kb.setKey(p, layer, k, v);
        } finally { ctx.undoAll.done(); }
      }
      const second = await extras(layer, plan.writes);
      return ` ${planWords(plan, P)}${second.length ? ` The tap-hold, macro or SOCD on ${second.slice(0, 3).join(", ")} stays as it is.` : ""}`;
    },
  };
}
