// Switch by game (Windows program only, opt-in, off by default): when a
// game's window is in front, the keyboard goes to the profile picked for it
// (0xB0, 2.08) and Tournament mode the way picked for it (0xD5). The
// program (desktop/watcher.js) reads only the name of the program in front.
import { GAMES, gameForExe, TM_FLAGS } from "./games.mjs";
import { esc, addStyle, needs208 } from "./ui208.mjs";

const STORE = "soulhe-watch-v1";
const TM_CHOICES = [["keep", "Leave as it is"], ["on", "On"], ["socd", "On, keep SOCD (Valorant)"], ["off", "Off"]];
const tmFlags = (tm) => (tm === "on" ? TM_FLAGS.ON : tm === "socd" ? TM_FLAGS.ON | TM_FLAGS.KEEP_SOCD : tm === "off" ? 0 : null);

export function defaultRules() {
  return GAMES.filter((g) => g.exe.length).map((g) => ({ exe: g.exe[0], profile: 0, tm: "on" }));
}
export function loadRules(storage) {
  try {
    const o = JSON.parse(storage.getItem(STORE) || "null");
    if (o && Array.isArray(o.rules)) return { on: !!o.on, rules: o.rules.filter((r) => typeof r.exe === "string"), other: o.other ?? -1 };
  } catch { /* fresh */ }
  return { on: false, rules: defaultRules(), other: -1 };
}
// What to do for the program in front: { profile, tm, why } or null
export function pick(cfg, exe) {
  const n = String(exe || "").toLowerCase();
  const r = cfg.rules.find((x) => x.exe.toLowerCase() === n);
  if (r) return { profile: r.profile, tm: r.tm, why: gameForExe(n)?.name || n };
  if (cfg.other >= 0) return { profile: cfg.other, tm: "keep", why: "anything else" };
  return null;
}

addStyle("f8-watch", `
  #watchbox table { margin:8px 0; }
  #watchbox td, #watchbox th { text-align:left; padding:5px 6px; }
  #watchbox td select { width:auto; }
  #watchbox .f8-now { font-variant-numeric:tabular-nums; }
  #watchbox input[type=text] { background:#0f1218; color:var(--text, #e8eaf0); border:1px solid var(--line, #2a2f3a); border-radius:6px; padding:6px 8px; font:inherit; width:220px; }
`);

export function createWatcher(ctx) {
  const { $, desktop } = ctx;
  const box = $("watchbox");
  const store = (() => { try { return window.localStorage; } catch { return null; } })();
  let cfg = store ? loadRules(store) : { on: false, rules: defaultRules(), other: -1 };
  let front = null, lastKey = "", note = "", chain = Promise.resolve();
  const save = () => { try { store?.setItem(STORE, JSON.stringify(cfg)); } catch { /* private mode */ } };
  const nameOf = (exe) => gameForExe(exe)?.name || exe;
  const profOpts = (v, withNone) => (withNone ? `<option value="-1" ${v < 0 ? "selected" : ""}>Leave the keyboard as it is</option>` : "")
    + [...Array(ctx.BOARD.numProfiles).keys()].map((p) => `<option value="${p}" ${p === v ? "selected" : ""}>Profile ${p + 1}</option>`).join("");

  if (desktop?.onForeground) desktop.onForeground((name) => { front = name; follow(); });

  function render() {
    if (!box) return;
    const head = `<h4><label class="switch"><input type="checkbox" id="wgon" ${cfg.on && desktop?.watchGames && ctx.v208 && ctx.kb ? "checked" : ""} ${desktop?.watchGames && ctx.v208 && ctx.kb ? "" : "disabled"}> Switch by game</label>
      <span class="chip ${cfg.on && ctx.v208 ? "ok" : ""}">${cfg.on && desktop?.watchGames && ctx.v208 ? "on" : "off"}</span></h4>
      <p class="note" style="margin:4px 0 0">When a game is in front, the keyboard switches to the profile and Tournament mode you pick for it. It reads only the name of the program in front (for example cs2.exe): nothing else, and nothing leaves this PC. Off until you turn it on.</p>`;
    if (!desktop?.watchGames) { box.innerHTML = head + `<p class="note f8-old" style="margin-top:6px">Windows program only. Use the Soul HE program for Windows to switch by game.</p>`; return; }
    if (!ctx.kb) { box.innerHTML = head; return; }
    if (!ctx.v208) { box.innerHTML = head + needs208("Switch by game"); return; }
    const used = new Set(cfg.rules.map((r) => r.exe));
    box.innerHTML = head + `<table><thead><tr><th>When this is in front</th><th>Profile</th><th>Tournament mode</th><th></th></tr></thead><tbody>
      ${cfg.rules.map((r, i) => `<tr><td>${esc(nameOf(r.exe))}<br><small class="note">${esc(r.exe)}</small></td>
        <td><select data-wgp="${i}" aria-label="Profile for ${esc(nameOf(r.exe))}">${profOpts(r.profile, false)}</select></td>
        <td><select data-wgt="${i}" aria-label="Tournament mode for ${esc(nameOf(r.exe))}">${TM_CHOICES.map(([v, t]) => `<option value="${v}" ${v === r.tm ? "selected" : ""}>${t}</option>`).join("")}</select></td>
        <td><button class="small danger" data-wgdel="${i}">Remove</button></td></tr>`).join("")}
      <tr><td>Anything else</td><td colspan="3"><select id="wgother" aria-label="Profile for anything else">${profOpts(cfg.other, true)}</select></td></tr></tbody></table>
      <div class="row"><select id="wgadd" style="width:auto">${GAMES.filter((g) => g.exe.length && !used.has(g.exe[0])).map((g) => `<option value="${esc(g.exe[0])}">${esc(g.name)}</option>`).join("")}<option value="">Another program…</option></select>
        <input type="text" id="wgexe" class="hidden" placeholder="program.exe" aria-label="Program name"><button class="small" id="wgaddbtn">Add</button></div>
      <p class="note f8-now" id="wgnow" style="margin:0">${nowText()}</p>
      <p class="note" style="margin:4px 0 0">Tournament mode "On, keep SOCD" is only for Valorant (Riot's VCT rules allow SOCD unless officials say otherwise).</p>`;
    $("wgon").addEventListener("change", (e) => turn(e.target.checked));
    box.querySelectorAll("[data-wgp]").forEach((s) => s.addEventListener("change", () => { cfg.rules[+s.dataset.wgp].profile = +s.value; changed(); }));
    box.querySelectorAll("[data-wgt]").forEach((s) => s.addEventListener("change", () => { cfg.rules[+s.dataset.wgt].tm = s.value; changed(); }));
    box.querySelectorAll("[data-wgdel]").forEach((b) => b.addEventListener("click", () => { cfg.rules.splice(+b.dataset.wgdel, 1); changed(); render(); }));
    $("wgother").addEventListener("change", (e) => { cfg.other = +e.target.value; changed(); });
    $("wgadd").addEventListener("change", (e) => $("wgexe").classList.toggle("hidden", e.target.value !== ""));
    $("wgexe").classList.toggle("hidden", $("wgadd").value !== "");
    $("wgaddbtn").addEventListener("click", () => {
      let exe = $("wgadd").value || $("wgexe").value.trim().toLowerCase();
      if (!exe) return ctx.status("Type the program's name, for example game.exe.", "bad");
      if (!exe.endsWith(".exe")) exe += ".exe";
      if (!/^[\w .()+-]{1,100}\.exe$/.test(exe)) return ctx.status("That doesn't look like a program name (for example game.exe).", "bad");
      if (cfg.rules.some((r) => r.exe === exe)) return ctx.status(`${exe} is already on the list.`, "bad");
      cfg.rules.push({ exe, profile: ctx.profile, tm: "keep" });
      changed(); render();
    });
  }

  function nowText() {
    if (!cfg.on) return "Turn it on to follow the program in front.";
    if (front === null) return "Waiting for the first program name…";
    const t = pick(cfg, front);
    return `In front now: <b>${esc(front || "nothing")}</b>${t ? ` → profile ${t.profile + 1}${t.tm !== "keep" ? `, Tournament mode ${TM_CHOICES.find(([v]) => v === t.tm)[1].toLowerCase()}` : ""}` : " (not on the list: the keyboard stays as it is)"}${note ? ` · ${esc(note)}` : ""}`;
  }
  const paintNow = () => { if ($("wgnow")) $("wgnow").innerHTML = nowText(); };
  function changed() { save(); lastKey = ""; follow(); }

  async function turn(on) {
    try {
      const r = await desktop.watchGames(on);
      if (on && !r.ok) { cfg.on = false; save(); render(); return ctx.status(r.note || "The game watcher could not start.", "bad"); }
      cfg.on = on; lastKey = ""; front = on ? r.current ?? front : null; save(); render();
      ctx.status(on ? "Switch by game is on. The keyboard follows the game in front." : "Switch by game is off. The keyboard stays on the profile it is on.", "ok");
      follow();
    } catch (e) { ctx.status(e.message, "bad"); }
  }

  // Put the keyboard where the program in front wants it (one at a time)
  function follow() {
    chain = chain.then(async () => {
      if (!cfg.on || !ctx.kb || !ctx.v208 || front === null) return paintNow();
      const t = pick(cfg, front);
      const key = t ? `${t.profile}:${t.tm}` : "none";
      if (!t || key === lastKey) return paintNow();
      lastKey = key;
      try {
        const kb = ctx.kb;
        const now = await kb.profile();
        if (now !== t.profile) { await kb.setProfile(t.profile); await ctx.showProfile(t.profile); }
        const want = tmFlags(t.tm);
        if (want !== null && want !== ctx.tournamentFlags) ctx.setTournamentState(await kb.setTournamentFlags(want));
        note = "";
        ctx.status(`${t.why === "anything else" ? front || "Desktop" : t.why} is in front: profile ${t.profile + 1}${want === null ? "" : `, Tournament mode ${want & TM_FLAGS.ON ? "on" : "off"}${want & TM_FLAGS.KEEP_SOCD ? " (SOCD kept)" : ""}`}.`, "ok");
      } catch (e) { note = "could not switch: " + e.message; lastKey = ""; }
      paintNow();
    }).catch(() => {});
    return chain;
  }

  return {
    async connect() {
      lastKey = ""; render();
      if (cfg.on && desktop?.watchGames && ctx.v208) {
        const r = await desktop.watchGames(true).catch(() => ({ ok: false }));
        if (r.ok) { if (r.current != null) front = r.current; follow(); } else { cfg.on = false; render(); }
      }
    },
    refresh() { if (!box?.contains(document.activeElement)) render(); else paintNow(); },
    follow, // for tests
  };
}
