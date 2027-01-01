// Per-game setups on the Actuation page (CS2, Valorant, Fortnite, Apex,
// Overwatch 2): a "For a game" menu at the end of the Quick setup row, and the
// picked one's panel under it. Typing is the Quick setup of that name: the same
// numbers, so it isn't in the menu a second time. The look is in ui/app.css.
// Each sets the whole profile's actuation, Rapid Trigger, Intent
// Trigger, Lowest point mode and neighbour guard in one click, with an Undo.
// Quick Stop is never turned on by a preset (it presses a key you did not
// press; game-rules.md). SOCD pairs, Multi-tap, Full press and macros are left
// as they are, with a warning when the game's rules forbid one the profile has.
import { AK } from "./protocol.mjs";
import { GAMES, RULES_NOTE, gameById } from "./games.mjs";
import { esc } from "./ui208.mjs";
import { stopped, goneWords } from "./undo.mjs";

// An Actuation change that is not saved yet stays on the sliders after a read-back
const unsaved = () => !!globalThis.document?.getElementById?.("savebar")?.classList?.contains("dirty");

export function createPresets(ctx) {
  const { $ } = ctx;
  const box = $("gamepresets");
  let used = "", open = ""; // open: the game whose panel shows

  // What this profile still has that the game's rules forbid, in words
  function forbidden(g) {
    const pair = (x) => `${ctx.keyName(x.a)}/${ctx.keyName(x.b)}`, out = [];
    if (g.avoid.includes("socd") && ctx.socdAll.length) out.push(`SOCD on ${ctx.socdAll.map(pair).join(", ")}`);
    if (g.avoid.includes("adds")) {
      if (ctx.multi.length) out.push(`Multi-tap on ${ctx.multi.map((m) => ctx.keyName(m.key)).join(", ")}`);
      const own = (type) => [...new Set(ctx.aks.filter((b) => b[2] === type && b[1] < ctx.N).map((b) => ctx.keyName(b[1])))];
      const full = own(AK.DKS), macros = own(AK.MACRO);
      if (full.length) out.push(`Full press on ${full.join(", ")}`);
      if (macros.length) out.push(`a macro on ${macros.join(", ")}`);
    }
    return out;
  }
  const warning = (g) => {
    const has = ctx.kb ? forbidden(g) : [];
    return has.length ? `Profile ${ctx.profile + 1} still has ${has.join(" and ")}. ${g.short}'s rules don't allow that: take it off, or play on a profile without it.` : "";
  };

  function panel(g, on) {
    const warn = warning(g);
    return `<div class="f8-gpanel" id="gppanel" data-game="${g.id}"><b>${esc(g.name)}</b>${used === g.id ? ` <span class="chip ok">Applied</span>` : ""}
      <p class="note">${esc(g.what)}</p>
      ${g.rules ? `<p class="note f8-rules">${esc(g.rules)} ${esc(RULES_NOTE)}</p>` : ""}
      ${warn ? `<p class="note" id="gpwarn" style="color:var(--warn)">${esc(warn)}</p>` : ""}
      <div class="row"><button class="primary" data-gp="${g.id}" ${on ? "" : "disabled"}>Use it</button><button class="ghost" data-gpclose>Close</button><span class="note" style="margin:0">Sets every key in profile ${ctx.profile + 1}${ctx.gameKeys && g.id !== "typing" ? " and turns Quick Stop off" : ""}. You can undo it.</span></div></div>`;
  }

  // The menu; the picked game's panel opens under the row
  function render() {
    if (!box) return;
    const on = !!ctx.kb, g = gameById(open), undo = ctx.undoAll.of("game");
    const focus = box.contains(document.activeElement);
    box.innerHTML = `<button type="button" id="gamebtn" class="${g ? "open" : ""}" popovertarget="gamemenu" aria-expanded="false" ${on ? "" : "disabled"}>${g ? esc(g.short) : "For a game"}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>
      <div class="menu" id="gamemenu" popover role="group" aria-label="Set it up for a game">${GAMES.filter((x) => x.exe.length).map((x) =>
        `<button type="button" data-gpick="${x.id}" aria-pressed="${x.id === open}">${esc(x.name)}</button>`).join("")}</div>
      ${g ? panel(g, on) : ""}
      <div class="f8-undo ${undo ? "" : "hidden"}" id="gpundorow"><button id="gpundo">Undo ${esc(undo?.name || "")}</button><span class="note">Puts back every key and switch it changed.</span></div>`;
    box.querySelectorAll("[data-gpick]").forEach((b) => b.addEventListener("click", () => { open = open === b.dataset.gpick ? "" : b.dataset.gpick; b.focus(); render(); }));
    box.querySelectorAll("[data-gp]").forEach((b) => b.addEventListener("click", () => ctx.save(() => apply(gameById(b.dataset.gp)))));
    box.querySelector("[data-gpclose]")?.addEventListener("click", () => { open = ""; render(); });
    $("gpundo")?.addEventListener("click", doUndo);
    if (focus) (box.querySelector("[data-gp], #gpundo") || $("gamebtn")).focus();
  }

  async function apply(g) {
    if (!ctx.kb || !g) return;
    if (unsaved()) return ctx.status("Save or discard the Actuation change first.", "bad");
    const s = g.setup, p = ctx.profile, kb = ctx.kb;
    try {
      const undo = await ctx.undoAll.begin("game", g.name);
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
      used = g.id; open = "";
      await ctx.loadProfile();
      ctx.undoAll.done();
      render();
      ctx.status(`${g.name} setup on profile ${p + 1}: ${done.join(", ")}.${warning(g) ? " " + warning(g) : ""}`, "ok");
    } catch (e) {
      ctx.undoAll.done();
      ctx.status(ctx.undoAll.of("game")?.name === g.name ? stopped(`${g.name} setup`, e) : `${g.name} setup was not put on: ${goneWords(e)}.`, "bad");
      if (ctx.kb) await ctx.loadProfile().catch(() => {});
    }
  }

  async function doUndo() {
    try {
      const u = await ctx.undoAll.undo("game", ctx.loadProfile);
      if (!u) return;
      used = "";
      render();
      ctx.status(`${u.name} setup undone. Profile ${u.profile + 1} is back to how it was.`, "ok");
    } catch (e) { ctx.status(`Undo stopped: ${goneWords(e)}. Press Undo again.`, "bad"); }
  }

  ctx.undoAll.onChange(() => { if (!ctx.undoAll.of("game")) used = ""; render(); });
  return {
    connect() { used = open = ""; render(); },
    refresh() { render(); },
    apply,
  };
}
