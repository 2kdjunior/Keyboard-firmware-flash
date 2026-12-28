// Switch by game (Windows program only, opt-in, off by default): when a
// game's window is in front, the keyboard goes to the profile picked for it
// (0xB0, 2.08). The program (desktop/watcher.js) reads only the name of the program in front.
// The rules are each keyboard's own (app/kbid.mjs): they only ever switch the
// keyboard they were made on. Rules saved before keyboards had ids belong to
// none until a keyboard takes them (each keyboard is asked once).
// 2.25: each game can also lock the Windows key while it is in front
// (rule.win, winlock.mjs), and in the Windows program it keeps working in the
// tray with the window closed (desktop/tray.js).
import { GAMES, MORE_GAMES, gameForExe } from "./games.mjs";
import { esc, addStyle, needs208 } from "./ui208.mjs";
import { kbKey } from "./kbid.mjs";

const SELF = "soul he.exe";
const RETRIES = 3, RETRY_MS = 3000;
const STORE = "soulhe-watch-v1";            // before keyboards had ids: nobody's yet
const DECLINED = "soulhe-watch-v1-not";     // keyboards that said those rules are not theirs
export const watchKey = (id) => kbKey(id, "watch");

export function defaultRules() {
  return GAMES.filter((g) => g.exe.length).map((g) => ({ exe: g.exe[0], profile: 0, win: true }));
}
export function loadRules(storage, key = STORE) {
  try {
    const o = JSON.parse(storage.getItem(key) || "null");
    // rules saved before 2.25 have no win: they leave the Windows key alone;
    // before 2.26 they had a Tournament mode choice (tm), which is dropped
    if (o && Array.isArray(o.rules)) return { on: !!o.on, rules: o.rules.filter((r) => typeof r.exe === "string").map(({ tm, ...r }) => ({ ...r, win: r.win === true })), other: o.other ?? -1 };
  } catch { /* fresh */ }
  return { on: false, rules: defaultRules(), other: -1 };
}
// What to do for the program in front: { profile, win, why } or null
// (win: lock the Windows key; anything not on the list unlocks a lock that
// Switch by game set, winlock.mjs)
export function pick(cfg, exe) {
  const n = String(exe || "").toLowerCase();
  // our own window: you came to change something, so the keyboard stays on
  // the game's profile (a Windows key lock still goes)
  if (n === SELF) return null;
  // the game's other program names count too (Apex runs as r5apex_dx12.exe)
  const g = gameForExe(n);
  const r = cfg.rules.find((x) => x.exe.toLowerCase() === n) || (g && cfg.rules.find((x) => gameForExe(x.exe) === g));
  if (r) return { profile: r.profile, win: r.win === true, why: gameForExe(n)?.name || n };
  if (cfg.other >= 0) return { profile: cfg.other, win: false, why: "anything else" };
  return null;
}

// Every program name the rules stand for (the program switches to these at once)
export const gameNames = (cfg) => [...new Set(cfg.rules.flatMap((r) => [r.exe.toLowerCase(), ...(gameForExe(r.exe)?.exe || [])]))];

addStyle("f8-watch", `
  #watchbox h4 .switch { margin-left:auto; }
  #watchbox table { margin:8px 0; }
  #watchbox td, #watchbox th { text-align:left; padding:5px 6px; }
  #watchbox td { font:inherit; font-size:13.5px; }
  #watchbox td select { width:auto; }
  #watchbox .f8-now { font-variant-numeric:tabular-nums; }
  #watchbox .f8-legacy { margin:8px 0; padding:10px 12px; border:1px solid var(--line, #2a2f3a); border-radius:8px; }
  #watchbox .f8-boot { display:flex; align-items:center; gap:8px; margin:8px 0 0; font-weight:600; cursor:pointer; }
  #watchbox input[type=text] { background:#0f1218; color:var(--text, #e8eaf0); border:1px solid var(--line, #2a2f3a); border-radius:6px; padding:6px 8px; font:inherit; width:220px; }
`);

export function createWatcher(ctx) {
  const { $, desktop } = ctx;
  const box = $("watchbox");
  const store = (() => { try { return window.localStorage; } catch { return null; } })();
  const blank = () => ({ on: false, rules: defaultRules(), other: -1 });
  // owner: the keyboard these rules are for (ctx.kbId when they were loaded)
  let cfg = blank(), owner = null, running = false;
  let front = null, lastKey = "", note = "", chain = Promise.resolve(), privOpen = false;
  let listOpen = null; // the games fold: open while it is on, until you open or close it yourself
  let tries = 0, again = null;   // a switch that failed is tried a few times more
  let boot = null;     // Start with Windows (in the tray), as the program says (null: not asked yet)
  const save = () => { if (owner) try { store?.setItem(watchKey(owner), JSON.stringify(cfg)); } catch { /* private mode */ } };
  // The rules from before keyboards had ids, while they are nobody's and
  // this keyboard has none of its own and hasn't said they aren't its
  function legacy() {
    if (!store || !owner || ctx.pretend || store.getItem(watchKey(owner)) || !store.getItem(STORE)) return null;
    let not = [];
    try { not = JSON.parse(store.getItem(DECLINED) || "[]"); } catch { /* none */ }
    return not.includes(owner) ? null : loadRules(store, STORE);
  }
  function legacyBox(old) {
    const list = old.rules.slice(0, 4).map((r) => `${nameOf(r.exe)} → profile ${r.profile + 1}`).join(", ") + (old.rules.length > 4 ? `, and ${old.rules.length - 4} more` : "");
    return `<div class="f8-legacy" id="wglegacy"><p class="note" style="margin:0 0 8px">Switch by game rules saved on this PC before the program told keyboards apart${old.on ? " (they were on)" : ""}: ${esc(list || "no games")}. They switch no keyboard until you say whose they are.</p>
      <div class="row"><button class="small" id="wguse">Use them for ${esc(ctx.kbName || "this keyboard")}</button><button class="small ghost" id="wgnot">Not this keyboard's</button></div></div>`;
  }
  const nameOf = (exe) => gameForExe(exe)?.name || exe;
  const profOpts = (v, withNone) => (withNone ? `<option value="-1" ${v < 0 ? "selected" : ""}>Leave the keyboard as it is</option>` : "")
    + [...Array(ctx.BOARD.numProfiles).keys()].map((p) => `<option value="${p}" ${p === v ? "selected" : ""}>Profile ${p + 1}</option>`).join("");

  // (2.10: the program never sends "" (nothing in front); ignored anyway, a
  // blip must not switch the profile)
  if (desktop?.onForeground) desktop.onForeground((name) => { if (!name) return; front = name; tries = 0; follow(); });
  // 2.25: the tray menu's Switch by game (the window may be hidden)
  if (desktop?.onTrayWatch) desktop.onTrayWatch((on) => {
    if (on && !(desktop.watchGames && ctx.v208 && ctx.kb && owner)) {
      ctx.status("Connect the keyboard first: Switch by game follows the keyboard it was set up on.", "bad");
      desktop.showWindow?.();
      return;
    }
    if (on !== (cfg.on && running)) turn(on);
  });

  function render() {
    if (!box) return;
    const can = !!(desktop?.watchGames && ctx.v208 && ctx.kb);
    const head = `<h4><span>Switch by game</span><label class="switch"><span class="sr">Switch by game</span><input type="checkbox" id="wgon" ${cfg.on && can ? "checked" : ""} ${can ? "" : "disabled"}></label></h4>
      <p class="note" style="margin:4px 0 0">${desktop?.watchGames ? `Goes to the profile you pick when a game is in front.${desktop.onTrayWatch && cfg.on ? " Keeps working in the tray when you close the window." : " Off until you turn it on."}`
        : `<span class="f8-old">Windows program only.</span> There the keyboard can go to the profile you pick when a game is in front.`}</p>
      <details class="tuck" id="wgpriv" ${privOpen ? "open" : ""}><summary>What it reads</summary><p class="note">It reads only the name of the program in front (for example cs2.exe): nothing else, and nothing leaves this PC.</p></details>`;
    draw(head);
    $("wgpriv")?.addEventListener("toggle", (e) => { privOpen = e.target.open; });
  }
  function draw(head) {
    if (!desktop?.watchGames) { box.innerHTML = head; return; }
    if (!ctx.kb) { box.innerHTML = head; return; }
    if (!ctx.v208) { box.innerHTML = head + needs208("Switch by game"); return; }
    const used = new Set(cfg.rules.map((r) => gameForExe(r.exe)?.id));
    const old = legacy();
    box.innerHTML = head + (old ? legacyBox(old) : "") + `<p class="note f8-now" id="wgnow" style="margin:8px 0 0">${nowText()}</p>
      ${desktop.startWithWindows && (cfg.on || boot) ? `<label class="f8-boot"><input type="checkbox" id="wgboot" ${boot ? "checked" : ""}> Start with Windows (in the tray)</label>
      <details class="tuck" id="wgtray"><summary>Closing the window</summary><p class="note">While Switch by game is on, closing the window leaves Soul HE in the tray (the small icons by the clock), so the keyboard keeps following your games.
        Right-click its icon to open it, turn Switch by game off or quit. Start with Windows opens it there when you sign in, with no window. If you move or update Soul HE, open the new file once: Windows starts that one from then on.</p></details>` : ""}
      <details class="tuck" id="wglist" ${listOpen ?? cfg.on ? "open" : ""}><summary>Pick a profile for each game</summary><div><table><thead><tr><th>When this is in front</th><th>Profile</th><th>Windows key</th><th></th></tr></thead><tbody>
      ${cfg.rules.map((r, i) => `<tr><td>${esc(nameOf(r.exe))}<br><small class="note">${esc(r.exe)}</small></td>
        <td><select data-wgp="${i}" aria-label="Profile for ${esc(nameOf(r.exe))}">${profOpts(r.profile, false)}</select></td>
        <td><label style="display:inline-flex;align-items:center;gap:6px"><input type="checkbox" data-wgw="${i}" ${r.win ? "checked" : ""} aria-label="Lock the Windows key in ${esc(nameOf(r.exe))}">Lock</label></td>
        <td><button class="small ghost" data-wgdel="${i}">Remove</button></td></tr>`).join("")}
      <tr><td>Anything else</td><td colspan="3"><select id="wgother" aria-label="Profile for anything else">${profOpts(cfg.other, true)}</select></td></tr></tbody></table>
      <div class="row"><select id="wgadd" style="width:auto">${[...GAMES, ...MORE_GAMES].filter((g) => g.exe.length && !used.has(g.id)).map((g) => `<option value="${esc(g.exe[0])}">${esc(g.name)}</option>`).join("")}<option value="">Another program…</option></select>
        <input type="text" id="wgexe" class="hidden" placeholder="program.exe" aria-label="Program name"><button class="small" id="wgaddbtn">Add</button></div>
      <p class="note" style="margin:4px 0 0">"Lock" turns the Windows key lock on while that game is in front and off when you leave it.</p>
      <p class="note" style="margin:4px 0 0">CS2 kicks players for SOCD and Quick Stop: give it a profile without them.</p></div></details>`;
    $("wglist").querySelector("summary").addEventListener("click", () => { listOpen = !$("wglist").open; });
    $("wgon").addEventListener("change", (e) => turn(e.target.checked));
    $("wguse")?.addEventListener("click", () => {
      const was = legacy();
      if (!was) return render();
      cfg = { ...was, on: false }; save();
      try { store.removeItem(STORE); store.removeItem(DECLINED); } catch { /* fine */ }
      render();
      if (was.on) turn(true); else ctx.status(`The old Switch by game rules are ${ctx.kbName || "this keyboard"}'s now.`, "ok");
    });
    $("wgnot")?.addEventListener("click", () => {
      let not = [];
      try { not = JSON.parse(store.getItem(DECLINED) || "[]"); } catch { /* none */ }
      try { store.setItem(DECLINED, JSON.stringify([...new Set([...not, owner])])); } catch { /* full */ }
      render();
      ctx.status(`The old rules stay off ${ctx.kbName || "this keyboard"}.`, "ok");
    });
    box.querySelectorAll("[data-wgp]").forEach((s) => s.addEventListener("change", () => { cfg.rules[+s.dataset.wgp].profile = +s.value; changed(); }));
    box.querySelectorAll("[data-wgw]").forEach((c) => c.addEventListener("change", () => { cfg.rules[+c.dataset.wgw].win = c.checked; changed(); }));
    const bootBox = $("wgboot");
    if (bootBox) {
      bootBox.addEventListener("change", async () => {
        try {
          const r = await desktop.startWithWindows(bootBox.checked);
          boot = !!r.on; bootBox.checked = boot;
          if (!r.ok) return ctx.status(r.note || "Start with Windows could not be set.", "bad");
          ctx.status(boot ? "Soul HE will start in the tray when you sign in to Windows." : "Soul HE won't start with Windows.", "ok");
        } catch (e) { ctx.status(e.message, "bad"); }
      });
      if (boot === null) desktop.startWithWindows(null).then((r) => { boot = !!r?.on; if ($("wgboot")) $("wgboot").checked = boot; }).catch(() => {});
    }
    box.querySelectorAll("[data-wgdel]").forEach((b) => b.addEventListener("click", () => { cfg.rules.splice(+b.dataset.wgdel, 1); changed(); render(); }));
    $("wgother").addEventListener("change", (e) => { cfg.other = +e.target.value; changed(); });
    $("wgadd").addEventListener("change", (e) => $("wgexe").classList.toggle("hidden", e.target.value !== ""));
    $("wgexe").classList.toggle("hidden", $("wgadd").value !== "");
    $("wgaddbtn").addEventListener("click", () => {
      let exe = $("wgadd").value || $("wgexe").value.trim().toLowerCase();
      if (!exe) return ctx.status("Type the program's name, for example game.exe.", "bad");
      if (!exe.endsWith(".exe")) exe += ".exe";
      if (!/^[^\\/:*?"<>|]{1,100}\.exe$/.test(exe)) return ctx.status("That doesn't look like a program name (for example game.exe).", "bad");
      const twin = gameForExe(exe);
      if (cfg.rules.some((r) => r.exe === exe || (twin && gameForExe(r.exe) === twin))) return ctx.status(`${nameOf(exe)} is already on the list.`, "bad");
      cfg.rules.push({ exe, profile: ctx.profile, win: true });
      changed(); render();
    });
  }

  function nowText() {
    if (!cfg.on) return "";
    if (front === null) return "Waiting for the first program name…";
    const t = pick(cfg, front);
    return `In front now: <b>${esc(front || "nothing")}</b>${t ? ` → profile ${t.profile + 1}${t.win ? ", Windows key locked" : ""}` : " (not on the list: the keyboard stays as it is)"}${note ? ` · ${esc(note)}` : ""}`;
  }
  const paintNow = () => { if ($("wgnow")) $("wgnow").innerHTML = nowText(); };
  function changed() {
    save(); lastKey = ""; tries = 0;
    if (cfg.on && running) desktop.watchGames(true, gameNames(cfg)).catch(() => {}); // the list it is quick for
    follow();
  }

  async function turn(on) {
    try {
      const r = await desktop.watchGames(on, gameNames(cfg));
      if (on && !r.ok) { cfg.on = false; running = false; save(); render(); return ctx.status(r.note || "The game watcher could not start.", "bad"); }
      cfg.on = on; running = on; lastKey = ""; tries = 0; front = on ? r.current ?? front : null; save(); render();
      // off: a Windows key lock that Switch by game set goes too
      const unlocked = !on && ctx.winLock?.byGame && ctx.kb ? await ctx.winLock.auto(false).catch(() => null) : null;
      ctx.status(on ? "Switch by game is on. The keyboard follows the game in front." : `Switch by game is off. The keyboard stays on the profile it is on${unlocked === "off" ? "; the Windows key works again" : ""}.`, "ok");
      follow();
    } catch (e) { ctx.status(e.message, "bad"); }
  }

  // It did not work: once more in a moment, RETRIES times, then say so
  function failed(why) {
    note = why; lastKey = "";
    clearTimeout(again);
    if (++tries <= RETRIES) again = setTimeout(follow, RETRY_MS);
    else ctx.status(`Switch by game: ${why}. It tries again when another program comes to the front.`, "bad");
  }
  // Put the keyboard where the program in front wants it (one at a time)
  function follow() {
    chain = chain.then(async () => {
      // only ever the keyboard these rules belong to
      if (!cfg.on || !ctx.kb || !ctx.v208 || front === null || !owner || owner !== ctx.kbId) return paintNow();
      const t = pick(cfg, front);
      const seen = front, id = owner;
      const key = t ? `${t.profile}:${t.win}` : "none";
      if (key === lastKey) return paintNow();
      lastKey = key;
      // not on the list: the keyboard stays as it is, except a Windows key
      // lock that Switch by game set for a game, which goes
      if (!t) {
        try {
          if ((await ctx.winLock?.auto(false)) === "off") ctx.status(`${front} is in front: the Windows key works again.`, "ok");
        } catch (e) { note = "could not unlock the Windows key: " + e.message; lastKey = ""; }
        return paintNow();
      }
      try {
        const kb = ctx.kb;
        let kept = false;   // the page stayed where a change is not saved yet
        const now = await kb.profile();
        // (tries: the one before may have switched after we stopped looking)
        if (now !== t.profile || tries) {
          // 2.10 keeps the switch until every key is up (at most 2 s), so a
          // held W is not dropped on alt-tab: wait for it
          let got = now === t.profile ? now : await kb.setProfile(t.profile);
          for (let i = 0; got !== t.profile && i < 26; i++) { await new Promise((r) => setTimeout(r, 100)); got = await kb.profile(); }
          // the page and the Windows key only follow a switch that happened
          if (got !== t.profile) {
            if (!t.win) await ctx.winLock?.auto(false);   // a lock from the last game still goes
            throw new Error(`the keyboard stayed on profile ${got + 1}`);
          }
          if (ctx.kb === kb && id === ctx.kbId) kept = (await ctx.showProfile(t.profile)) === false;
        }
        // another program or keyboard meanwhile: the next look sees to that one
        if (!cfg.on || front !== seen || ctx.kb !== kb || id !== ctx.kbId) { lastKey = ""; return paintNow(); }
        const lock = ctx.winLock ? await ctx.winLock.auto(t.win, t.why) : null;
        note = ""; tries = 0;
        ctx.status(`${t.why === "anything else" ? front || "Desktop" : t.why} is in front: profile ${t.profile + 1}${lock === "on" ? ", Windows key locked" : lock === "off" ? ", Windows key works again" : ""}.${kept ? ` This page stays on profile ${ctx.profile + 1}: a change there is not saved yet.` : ""}`, "ok");
      } catch (e) { failed("could not switch: " + e.message); }
      paintNow();
    }).catch(() => {});
    return chain;
  }

  return {
    // A keyboard connected (start() has run): its own rules
    async connect() {
      if (ctx.kbId !== owner) {
        owner = ctx.kbId || null;
        cfg = owner && store ? loadRules(store, watchKey(owner)) : blank();
        note = "";
      }
      lastKey = ""; tries = 0; clearTimeout(again); render();
      // on without Switch by game: its tick must still be there to turn it off
      if (boot === null && !cfg.on) desktop?.startWithWindows?.(null).then((r) => { boot = !!r?.on; if (boot) render(); }).catch(() => {});
      if (cfg.on && desktop?.watchGames && ctx.v208) {
        const r = await desktop.watchGames(true, gameNames(cfg)).catch(() => ({ ok: false }));
        if (r.ok) { running = true; if (r.current != null) front = r.current; follow(); } else { cfg.on = false; running = false; render(); }
      } else if (running && desktop?.watchGames) {
        // the last keyboard's rules were on, this one's are off
        running = false; front = null;
        await desktop.watchGames(false).catch(() => {});
        paintNow();
      }
    },
    refresh() { if (!box?.contains(document.activeElement)) render(); else paintNow(); },
    woke() { lastKey = ""; tries = 0; follow(); },   // the PC slept: put the keyboard where the game in front wants it again
    follow, // for tests
    get on() { return cfg.on && running; },
  };
}
