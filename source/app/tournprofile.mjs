// "Tournament mode in this profile" (firmware 2.10), next to the Tournament
// mode switch on the Games page: the keyboard turns Tournament mode on by
// itself while a marked profile is active (a profile key or Switch by game
// going there), and back to your switch when you leave it. No program needed.
import { tournamentProfiles, setTournamentProfiles } from "./proto210.mjs";

export function createTournProfile(ctx) {
  const { $ } = ctx;
  let box = $("tmprof");
  if (!box && typeof document !== "undefined") {
    const after = $("tmextra");
    if (after) { box = document.createElement("div"); box.id = "tmprof"; after.after(box); }
  }
  let state = null; // { bits, on, flags } or null = not on this firmware

  function render() {
    if (!box) return;
    if (!ctx.kb || !state) { box.innerHTML = ""; return; }
    const p = ctx.profile, mine = !!(state.bits >> p & 1);
    const others = [...Array(ctx.BOARD.numProfiles).keys()].filter((i) => i !== p && state.bits >> i & 1).map((i) => i + 1);
    box.innerHTML = `<div class="lrow"><div><b>Tournament mode in this profile</b>
      <small>${mine ? `Profile ${p + 1} turns it on by itself whenever it is active.` : `Turn on to make profile ${p + 1} turn it on by itself whenever it is active.`}${
      others.length ? ` Also marked: profile ${others.join(", ")}.` : ""}${state.on && !(state.flags & 1) ? ` On now because of profile ${p + 1}.` : ""}</small></div>
      <label class="switch"><span class="sr">Tournament mode in profile ${p + 1}</span><input type="checkbox" id="tmprofon" ${mine ? "checked" : ""}></label></div>`;
    $("tmprofon").addEventListener("change", async (e) => {
      const bits = e.target.checked ? state.bits | (1 << p) : state.bits & ~(1 << p);
      try {
        state = await setTournamentProfiles(ctx.kb, bits);
        ctx.status(e.target.checked ? `Profile ${p + 1} now turns Tournament mode on whenever it is active.`
          : `Profile ${p + 1} no longer turns Tournament mode on by itself.`, "ok");
      } catch (err) { ctx.status(err.message, "bad"); }
      render();
    });
  }

  async function read() {
    try { state = ctx.kb ? await tournamentProfiles(ctx.kb) : null; } catch { state = null; }
  }

  return {
    async connect() { await read(); render(); },
    // a profile switch or the Tournament switch: read again (cheap)
    refresh() { read().then(render); },
    get state() { return state; }, // for tests
  };
}

