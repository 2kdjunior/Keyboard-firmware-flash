// Per-game setups on Home (CS2, Valorant, Fortnite, Apex, Overwatch 2,
// Typing): each sets the whole profile's actuation, Rapid Trigger, Intent
// Trigger, Lowest point mode, neighbour guard and Tournament mode in one
// click, with an Undo. Quick Stop is never turned on by a preset (it presses
// a key you did not press; game-rules.md). Also the "keep SOCD on" switch
// next to Tournament mode (2.08, for Valorant).
import { GAMES, RULES_NOTE, TM_FLAGS, gameById } from "./games.mjs";
import { esc, addStyle } from "./ui208.mjs";

addStyle("f8-presets", `
  #gamepresets { margin-top:16px; }
  #gamepresets .presets small.f8-rules { flex:none; font-size:12px; border-top:1px solid var(--line, #2a2f3a); padding-top:6px; }
  #gamepresets .f8-socd { display:flex; gap:6px; align-items:center; font-size:13px; color:var(--text, #e8eaf0); }
  #tmextra { margin-top:8px; }
  #tmextra label { display:flex; gap:8px; align-items:center; font-weight:600; cursor:pointer; }
`);

export function createPresets(ctx) {
  const { $ } = ctx;
  const box = $("gamepresets"), tmx = $("tmextra");
  let undo = null, used = "", keepSocd = false;

  function render() {
    if (!box) return;
    const on = !!ctx.kb;
    box.innerHTML = `<h2>For your game</h2>
      <p class="note">Sets the whole profile (profile ${ctx.profile + 1}) for one game: how keys fire, Rapid Trigger and Tournament mode. Quick Stop stays off: most games treat it as automation. Each can be undone.</p>
      <div class="presets">${GAMES.map((g) => `<div class="preset ${used === g.id ? "used" : ""}" data-game="${g.id}"><b>${esc(g.name)}</b><small>${esc(g.what)}</small>
        ${g.rules ? `<small class="f8-rules">${esc(g.rules)}</small>` : ""}
        ${g.socdOptIn ? `<label class="f8-socd"><input type="checkbox" id="gpkeepsocd" ${keepSocd && ctx.v208 ? "checked" : ""} ${on && ctx.v208 ? "" : "disabled"}> Keep SOCD on (VCT allows it)${on && !ctx.v208 ? " (needs firmware 2.08)" : ""}</label>` : ""}
        <button data-gp="${g.id}" ${on ? "" : "disabled"}>Use it</button></div>`).join("")}</div>
      <p class="note" style="margin:8px 0 0">${esc(RULES_NOTE)} These setups only change when and how each key fires.</p>
      <div class="f8-undo ${undo ? "" : "hidden"}" id="gpundorow"><button id="gpundo">Undo ${esc(undo?.name || "")}</button><span class="note">Puts back every key and switch it changed.</span></div>`;
    box.querySelectorAll("[data-gp]").forEach((b) => b.addEventListener("click", () => apply(gameById(b.dataset.gp))));
    $("gpundo")?.addEventListener("click", doUndo);
    $("gpkeepsocd")?.addEventListener("change", (e) => { keepSocd = e.target.checked; });
    renderTm();
  }

  // Keep SOCD on while Tournament mode is on (2.08)
  function renderTm() {
    if (!tmx) return;
    if (!ctx.kb || !ctx.v207) { tmx.innerHTML = ""; return; }
    const keep = !!(ctx.tournamentFlags & TM_FLAGS.KEEP_SOCD);
    tmx.innerHTML = `<label><input type="checkbox" id="tmkeepsocd" ${keep ? "checked" : ""} ${ctx.v208 ? "" : "disabled"}> Keep SOCD on in Tournament mode</label>
      <p class="note" style="margin:2px 0 0">${ctx.v208 ? "Only for Valorant: Riot's VCT rules allow SOCD unless officials say otherwise. For every other game leave this off." : "Keeping SOCD on needs Soul firmware 2.08."}</p>`;
    $("tmkeepsocd").addEventListener("change", async (e) => {
      try {
        const flags = await ctx.kb.setTournamentFlags((ctx.tournament ? TM_FLAGS.ON : 0) | (e.target.checked ? TM_FLAGS.KEEP_SOCD : 0));
        ctx.setTournamentState(flags);
        ctx.status(flags & TM_FLAGS.KEEP_SOCD ? "SOCD stays on while Tournament mode is on (Valorant). Everything else Tournament mode pauses stays paused." : "Tournament mode pauses SOCD again.", "ok");
      } catch (err) { e.target.checked = !e.target.checked; ctx.status(err.message, "bad"); }
    });
  }

  async function apply(g) {
    if (!ctx.kb || !g) return;
    const s = g.setup, p = ctx.profile, kb = ctx.kb;
    try {
      undo = {
        name: g.name, profile: p, act: ctx.act.map((a) => ({ ...a })), soul: ctx.soul.map((x) => ({ ...x })), lowest: ctx.lowestOn(),
        tm: ctx.v207 ? ctx.tournamentFlags : null, guard: ctx.v208 ? await kb.neighbourGuard() : null,
        qs: ctx.gameKeys ? await kb.quickStop(p) : null,
      };
      const point = ctx.toUnits(s.firm, ctx.travelUm), rt = s.rt ? Math.max(1, ctx.toUnits(s.rt, ctx.travelUm)) : 0;
      await kb.setActuations(p, 0, ctx.act.map(() => ({ point, rtDown: rt, rtUp: rt, continuous: false })));
      await kb.setSoulKeys(p, 0, ctx.soul.map((x) => ({ ...x, intent: s.intent && !x.ultra, ultra: s.intent ? x.ultra : false })));
      const done = [`${s.rt ? `Rapid Trigger ${s.rt.toFixed(2)} mm` : "Rapid Trigger off"}`, `slow presses fire at ${s.firm.toFixed(2)} mm`];
      if (ctx.gameKeys) {
        await kb.setLowest(p, s.lowest);
        done.push(`Lowest point mode ${s.lowest ? "on" : "off"}`);
        if (g.id !== "typing" && undo.qs?.mask) { await kb.setQuickStop(p, 0, undo.qs.ms || 40); done.push("Quick Stop off"); }
      }
      if (ctx.v208 && s.guard !== null) { await kb.setNeighbourGuard(p, s.guard); done.push(`neighbour guard ${s.guard ? "on" : "off"}`); }
      if (ctx.v207) {
        const keep = g.socdOptIn && ctx.v208 && keepSocd;
        const want = s.tm | (keep ? TM_FLAGS.KEEP_SOCD : 0);
        const flags = ctx.v208 ? await kb.setTournamentFlags(want) : ((await kb.setTournament(!!(want & TM_FLAGS.ON))) ? TM_FLAGS.ON : 0);
        ctx.setTournamentState(flags);
        done.push(flags & TM_FLAGS.ON ? `Tournament mode on${flags & TM_FLAGS.KEEP_SOCD ? " (SOCD kept)" : ""}` : "Tournament mode off");
      }
      used = g.id;
      await ctx.loadProfile();
      render();
      ctx.status(`${g.name} setup on profile ${p + 1}: ${done.join(", ")}.${ctx.v207 ? "" : " Tournament mode needs firmware 2.07."}`, "ok");
    } catch (e) { ctx.status(`${g.name} setup stopped: ${e.message}`, "bad"); }
  }

  async function doUndo() {
    const u = undo, kb = ctx.kb;
    if (!u || !kb) return;
    try {
      await kb.setActuations(u.profile, 0, u.act);
      await kb.setSoulKeys(u.profile, 0, u.soul);
      if (ctx.gameKeys) await kb.setLowest(u.profile, u.lowest);
      if (u.qs) await kb.setQuickStop(u.profile, u.qs.mask, u.qs.ms || 40);
      if (u.guard !== null) await kb.setNeighbourGuard(u.profile, !!(u.guard & (1 << u.profile)));
      if (u.tm !== null) ctx.setTournamentState(ctx.v208 ? await kb.setTournamentFlags(u.tm) : ((await kb.setTournament(!!(u.tm & 1))) ? 1 : 0));
      undo = null; used = "";
      await ctx.loadProfile();
      render();
      ctx.status(`${u.name} setup undone. Profile ${u.profile + 1} is back to how it was.`, "ok");
    } catch (e) { ctx.status("Undo failed: " + e.message, "bad"); }
  }

  return {
    connect() { undo = null; used = ""; render(); },
    refresh() { render(); },
    renderTm, apply,
  };
}
