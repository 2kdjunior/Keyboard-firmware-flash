// Windows key lock (2.25, Games page): the Windows keys send nothing, so a
// slip can't open the Start menu mid-game. It is libhmk's saved option
// gui_lock (bit 4, protocol.mjs OPT.GUI_LOCK): for the whole keyboard, every
// profile, and the keyboard's own Fn + Win flips the same bit. Switch by game
// (watcher.mjs) can lock it for the games ticked there and unlock it again
// when one of those games leaves the front; it never unlocks a lock you set
// yourself. Which lock Switch by game set is kept on this PC per keyboard, so
// a restart in the middle of a game still unlocks it afterwards.
import { esc, addStyle } from "./ui208.mjs";
import { kbKey } from "./kbid.mjs";

export const autoKey = (id) => kbKey(id, "winlock-auto");

addStyle("f8-winlock", `
  #winlockbox h4 .switch { margin-left:auto; }
  #winlockbox.on { border-color:var(--accent, #6aa8ff); }
`);

export function createWinLock(ctx) {
  const { $ } = ctx;
  const box = $("winlockbox");
  const store = (() => { try { return window.localStorage; } catch { return null; } })();
  let locked = null;        // null: not read yet
  let byGame = null;        // the game Switch by game locked it for, or null
  let moreOpen = false, busy = false;
  // one change at a time: the switch, a read and Switch by game never cross
  // (a click while a game switch is under way must not be undone by it)
  let q = Promise.resolve();
  const one = (f) => { const p = q.then(f, f); q = p.catch(() => {}); return p; };
  const key = () => (ctx.kbId ? autoKey(ctx.kbId) : null);
  const loadAuto = () => { try { return key() && store?.getItem(key()) || null; } catch { return null; } };
  const saveAuto = (v) => { try { if (key()) v ? store?.setItem(key(), v) : store?.removeItem(key()); } catch { /* private mode */ } };

  function render() {
    if (!box) return;
    const can = !!ctx.kb && locked !== null;
    box.classList.toggle("on", !!locked);
    box.innerHTML = `<h4><span>Windows key lock</span> <span class="chip ok ${locked ? "" : "hidden"}" id="wlchip">on</span><label class="switch"><span class="sr">Windows key lock</span><input type="checkbox" id="wlon" ${locked ? "checked" : ""} ${can && !busy ? "" : "disabled"}></label></h4>
      <p class="note" style="margin:4px 0 0">The Windows key does nothing while this is on, so it can't throw you out of a game.</p>
      <p class="note ${locked && byGame ? "" : "hidden"}" id="wlwhy" style="margin:4px 0 0">Switch by game locked it for ${esc(byGame || "")}. It unlocks when you leave the game.</p>
      <details class="tuck" id="wlmore" ${moreOpen ? "open" : ""}><summary>More about it</summary><p class="note">It is one switch for the whole keyboard, not for one profile. Fn + Win on the keyboard turns it on and off too.
        Switch by game (below) can lock it for the games you tick and unlock it when you leave them; it never unlocks a lock you turned on here.
        Fine for ranked and tournaments: it only stops a key, it sends nothing.</p></details>`;
    $("wlmore").addEventListener("toggle", (e) => { moreOpen = e.target.open; });
    $("wlon").addEventListener("change", (e) => set(e.target.checked));
  }

  // The switch: your own choice (Switch by game won't undo it)
  const set = (on) => one(async () => {
    if (!ctx.kb) return;
    busy = true;
    try {
      locked = await ctx.kb.setWinLock(on);
      byGame = null; saveAuto(null);
      ctx.status(locked ? "Windows key locked. It does nothing until you turn this off (or press Fn + Win)." : "Windows key unlocked.", "ok");
    } catch (e) { ctx.status("Could not change the Windows key lock: " + e.message, "bad"); }
    busy = false;
    render();
  });

  // Read it again (Fn + Win may have flipped it); quietly
  const read = () => one(async () => {
    if (!ctx.kb) { locked = null; return render(); }
    try { locked = await ctx.kb.winLock(); } catch { locked = null; }
    if (!locked && byGame) { byGame = null; saveAuto(null); }
    if (box && !box.contains(document.activeElement)) render();
  });

  // Switch by game: want = lock for this game or not. Answers "on" or "off"
  // when it changed the keyboard, null when it left it as it was.
  const auto = (want, why) => one(async () => {
    if (!ctx.kb) return null;
    const now = await ctx.kb.winLock();
    let did = null;
    if (want && !now) {
      // noted first: a lock whose answer got lost must still go after the game
      byGame = String(why || "a game"); saveAuto(byGame);
      locked = await ctx.kb.setWinLock(true);
      if (locked) did = "on"; else { byGame = null; saveAuto(null); }
    } else if (!want && now && byGame) {
      locked = await ctx.kb.setWinLock(false);
      if (!locked) { byGame = null; saveAuto(null); did = "off"; }
    } else {
      locked = now;
      if (!now && byGame) { byGame = null; saveAuto(null); }
      // one locked game to the next: still Switch by game's lock, for this one
      if (want && now && byGame) { byGame = String(why || byGame); saveAuto(byGame); }
    }
    render();
    return did;
  });

  return {
    async connect() { byGame = loadAuto(); await read(); },
    refresh() { read().catch(() => {}); },
    auto, set,
    get locked() { return locked; },
    get byGame() { return byGame; },
  };
}
