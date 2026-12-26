// Lowest Point and Ghost Check (Soul HE 2.18, Test > Check keys). Reads only:
// it changes nothing on the keyboard, so it works on today's firmware and is
// the "before" picture for Clean Read (research/flagship-round3-2026-12-22,
// SYNTHESIS-FEATURES.md, Build 2).
//   1. Hands off for 10 s: each key's reading at rest and how much it
//      wobbles (ANALOG_INFO, command 5, read again and again; plus the
//      keyboard's own idle numbers, KEY_STATS 0xD6 op 0, read only: the
//      bottom capture is not restarted).
//   2. Hold A, then Q, Z and S all the way down, one at a time, and let go.
//      While a key is held every other key is watched. A key read right after
//      a pressed one on the same ADC can carry a little of its reading over
//      (ADC carry-over: the Attack Shark X68 HE's phantom D). On the MAD
//      Light 60 HE the key read after A is D, after Q is E, after Z is W,
//      after S is F; the check does not need to know that, it watches them all.
// The result: how low each key can safely go (about: the keyboard also keeps
// a noise band of its own the program cannot read), and whether any key shows
// a ghost of a neighbour, in plain words, with a report to save.
import { toMm } from "./protocol.mjs";
import { esc } from "./ui208.mjs";
import { countsToUnits, safeFloor } from "./calib.mjs";

export const HANDS_OFF_MS = 10000;
export const HOLD_MS = 2000;      // reading while the key is held
export const REST_MS = 1000;      // reading after it is let go
export const HOLD_UNITS = 200;    // travel 0-255 that counts as held down
export const UP_UNITS = 20;       // travel that counts as let go
export const GHOST_RATIO = 0.005; // 0.5% of the held key's change (the pass line)
// The keys held, by libhmk key code (board.js keycodes): A, Q, Z, S
export const HOLD_CODES = [2, 18, 27, 20];

const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };

// Per key over a run of readings (arrays of ADC values, one array per
// reading): mean, standard deviation, peak-to-peak, count
export function readingStats(rows, n) {
  const out = [];
  for (let k = 0; k < n; k++) {
    const v = rows.map((r) => r[k]);
    const m = mean(v);
    const sd = v.length > 1 ? Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / (v.length - 1)) : 0;
    out.push({ mean: m, sd, pp: v.length ? Math.max(...v) - Math.min(...v) : 0, n: v.length });
  }
  return out;
}

// One held key: before / during / after are readingStats; dir[k] is +1 when
// key k's reading rises as it is pressed, -1 when it falls. Every other
// key's shift toward "pressed" is compared with the held key's own change,
// less the shift all keys share (a supply dip moves every key a little).
export function ghostStep(held, before, during, after, dir) {
  const n = during.length;
  const base = (k) => (before[k].mean + after[k].mean) / 2;
  const shift = (k) => dir[k] * (during[k].mean - base(k));
  const change = shift(held);
  const others = [];
  for (let k = 0; k < n; k++) if (k !== held) others.push(shift(k));
  const common = median(others);
  const victims = [];
  for (let k = 0; k < n; k++) {
    if (k === held) continue;
    const excess = shift(k) - common;
    const sd = Math.max(before[k].sd, after[k].sd, 0.5);
    const se = sd * Math.sqrt(1 / Math.max(1, during[k].n) + 1 / Math.max(1, before[k].n + after[k].n));
    const ratio = change > 0 ? excess / change : 0;
    victims.push({ k, excess, ratio, ghost: change > 0 && ratio >= GHOST_RATIO && excess >= Math.max(1.5, 4 * se) });
  }
  victims.sort((a, b) => b.ratio - a.ratio);
  return { held, change, common, worst: victims[0] || null, ghosts: victims.filter((v) => v.ghost) };
}

// The whole result. still: readingStats at rest (hands off); fw: KEY_STATS
// (or null on firmware without it); steps: ghostStep results; travelUm
export function analyseCheck(still, fw, steps, travelUm) {
  const n = still.length;
  const changes = steps.map((s) => s.change).filter((c) => c > 0);
  const spanGuess = median(changes) || 800;
  const keys = [];
  for (let k = 0; k < n; k++) {
    const f = fw?.[k];
    const span = f && Math.abs(f.rest - f.bottom) >= 100 ? Math.abs(f.rest - f.bottom) : spanGuess;
    const st = { pp: Math.max(still[k].pp, f?.pp || 0), sd: Math.max(still[k].sd, f?.sd || 0), deepest: f?.deepest || 0 };
    const floor = safeFloor(st, span);
    // The worst ghost on this key, and the floor with it counted as noise
    let ghost = null;
    for (const s of steps) for (const g of s.ghosts) if (g.k === k && (!ghost || g.excess > ghost.excess)) ghost = { ...g, from: s.held };
    // (a ghost is an offset on top of the noise, so it adds to the larger noise figure)
    const withGhost = ghost ? safeFloor({ ...st, pp: Math.max(st.pp, 10.6 * st.sd) + ghost.excess }, span) : floor;
    keys.push({
      k, span, pp: st.pp, sd: st.sd, units: floor.units, mm: toMm(floor.units, travelUm),
      ghost: ghost && { from: ghost.from, ratio: ghost.ratio, excess: ghost.excess, mm: toMm(countsToUnits(ghost.excess, span), travelUm),
        units: withGhost.units, safeMm: toMm(withGhost.units, travelUm) },
    });
  }
  const worstRatio = Math.max(0, ...steps.map((s) => s.worst?.ratio || 0));
  return { keys, steps, worstRatio, ghosts: keys.filter((r) => r.ghost) };
}

export function createGhostCheck(ctx) {
  const { $ } = ctx;
  const box = $("ghostbox");
  let state = "idle", run = 0, result = null, step = null;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const name = (k) => esc(ctx.keyName(k));
  const mm = (v) => v.toFixed(2);
  const pct = (r) => (r * 100).toFixed(r < 0.1 ? 1 : 0) + "%";
  // On the pretend keyboard a pretend finger does the pressing
  const hand = () => (ctx.pretend ? ctx.kb?.tx?.hand || null : null);
  const heldKeys = () => {
    const km = ctx.keymap?.[0] || [];
    return HOLD_CODES.map((c) => km.indexOf(c)).filter((k) => k >= 0 && k < ctx.N);
  };

  // One line for the list of checks
  function verdict() {
    if (!result) return null;
    if (!result.steps.length) return { ok: false, text: "No key was held, so ghosts were not checked." };
    return result.ghosts.length ? { ok: false, text: `Yes: ${result.ghosts.map((g) => `holding ${name(g.ghost.from)} moves ${name(g.k)}`).join(", ")}.` } : { ok: true, text: "No. Every key keeps to itself." };
  }
  // On the big picture: the key to hold, or how low each key can go
  function picture() {
    if (ctx.page() !== "check") return;
    ctx.mark(state === "result" ? (k) => { const x = result.keys[k]; return x ? { cls: x.ghost ? "bad" : "ok", text: mm(x.ghost ? x.ghost.safeMm : x.mm),
      title: `${ctx.keyName(k)}: about ${mm(x.mm)} mm${x.ghost ? `; ${mm(x.ghost.safeMm)} mm with the ghost of ${ctx.keyName(x.ghost.from)}` : ""}` } : {}; }
      : step ? (k) => ({ cls: k === step.k ? "ask" : "" }) : null, "ghost");
  }

  function render() {
    if (!box) return;
    if (!ctx.kb) { box.innerHTML = ""; return; }
    box.classList.toggle("f8-open", state !== "idle");
    if (state === "idle") {
      const v = verdict();
      box.innerHTML = `<div class="lrow"><div><b>Does one key set off its neighbour? <button class="q" type="button" popovertarget="h-ghost" aria-label="How this check works" aria-expanded="false">?</button></b>
          <small>${v ? `<span class="${v.ok ? "ok" : "warn"}">${v.text}</span>` : "The ghost check. You hold four keys down, one at a time. About a minute."}</small></div>
        ${result ? `<button class="ghost slim" id="gcshow">Show the result</button>` : ""}<button id="gcgo">Check for ghosts</button></div>
        <div class="pop" id="h-ghost" popover><p>It reads only and changes nothing: 10 seconds hands off, then you hold four keys down one at a time.</p><p>Holding one key can make a key next to it look a little pressed (a "ghost"), and a ghost can fire a key on its own when keys are set very low.${ctx.pretend ? " On the pretend keyboard a pretend finger presses the keys for you." : ""}</p></div>`;
      $("gcgo").addEventListener("click", start);
      $("gcshow")?.addEventListener("click", () => { state = "result"; render(); });
      picture();
      return;
    }
    if (state === "result") { renderResult(); return; }
    // still / hold / let go: one prompt, a bar, Cancel
    const prompt = state === "still"
      ? `<p class="f8-step">Take your hands off the keyboard</p><p class="note" style="margin:0">Don't touch the keys or the desk. The check is listening to every key at rest.</p>`
      : `<p class="f8-step" id="gcask">${step.ask}</p><p class="note" style="margin:0" id="gcnote">${step.note || ""}</p>`;
    picture();
    box.innerHTML = prompt + `<div class="bar"><i id="gcbar"></i></div>
      <div class="row"><span id="gcleft" class="note" style="margin:0"></span><span class="spacer"></span>${state === "still" ? "" : `<button id="gcskip">Skip this key</button>`}<button id="gccancel">Cancel</button></div>`;
    $("gccancel").addEventListener("click", cancel);
    $("gcskip")?.addEventListener("click", () => { if (step) step.skip = true; });
  }
  const setAsk = (ask, note = "") => {
    if (!step) return;
    step.ask = ask; step.note = note;
    if ($("gcask")) { $("gcask").innerHTML = ask; $("gcnote").innerHTML = note; }
  };
  const bar = (f, left = "") => { if ($("gcbar")) $("gcbar").style.width = Math.round(Math.min(1, f) * 100) + "%"; if ($("gcleft")) $("gcleft").textContent = left; };

  // Readings for ms milliseconds (or until keep() says stop): ADC rows
  async function collect(my, ms, keep, onEach) {
    const rows = [], t0 = performance.now();
    while (performance.now() - t0 < ms) {
      if (my !== run) throw new Error("cancelled");
      const a = await ctx.kb.analogInfo();
      if (keep && !keep(a)) return null;
      rows.push(a.slice(0, ctx.N).map((x) => x.adc));
      onEach?.((performance.now() - t0) / ms);
    }
    return rows;
  }
  // Until ok(reading) or the player skips
  async function waitFor(my, ok) {
    for (;;) {
      if (my !== run) throw new Error("cancelled");
      if (step?.skip) return false;
      const a = await ctx.kb.analogInfo();
      if (ok(a)) return true;
      await sleep(20);
    }
  }

  async function holdOne(my, k) {
    const others = (a) => a.slice(0, ctx.N).some((x, j) => j !== k && x.distance >= HOLD_UNITS);
    for (let tries = 0; tries < 3; tries++) {
      setAsk(`Press and hold <b>${name(k)}</b> all the way down`, "Use one finger, press firmly to the bottom, and keep your other fingers off the keyboard.");
      bar(0, "");
      if (hand()) setTimeout(() => my === run && hand().hold(k), 600);
      if (!(await waitFor(my, (a) => a[k].distance >= HOLD_UNITS))) return null;
      setAsk(`Keep holding <b>${name(k)}</b> down…`, "Don't let go yet.");
      let why = "";
      const during = await collect(my, HOLD_MS, (a) => {
        if (a[k].distance < HOLD_UNITS - 40) { why = `${name(k)} came up too soon. Let's do it again: hold it down until it says let go.`; return false; }
        if (others(a)) { why = "Another key went down too. Only one key, please: let's do it again."; return false; }
        return true;
      }, (f) => bar(f, ""));
      if (!during) {
        if (hand()) hand().release();
        setAsk("Let go of every key", why);
        await waitFor(my, (a) => a.slice(0, ctx.N).every((x) => x.distance < UP_UNITS));
        await sleep(800);
        continue;
      }
      setAsk(`Now let go of <b>${name(k)}</b>`, "Take your finger right off the keyboard.");
      bar(0, "");
      if (hand()) setTimeout(() => my === run && hand().release(k), 400);
      if (!(await waitFor(my, (a) => a.slice(0, ctx.N).every((x) => x.distance < UP_UNITS)))) return null;
      await sleep(300);
      const after = await collect(my, REST_MS, null, (f) => bar(f, "Hands off for a moment…"));
      return { during, after };
    }
    return null;
  }

  async function start() {
    const my = ++run;
    const keys = heldKeys();
    if (!keys.length) { ctx.status("This keyboard has no A, Q, Z or S on its first layer, so the ghost check can't tell you which key to hold.", "bad"); return; }
    state = "still"; step = null; render();
    try {
      if (hand()) hand().release();
      const fw = ctx.v208 ? await ctx.kb.keyStats().catch(() => null) : null;
      const still = await collect(my, ctx.pretend ? 3000 : HANDS_OFF_MS, null, (f) => {
        const ms = ctx.pretend ? 3000 : HANDS_OFF_MS;
        bar(f, `${Math.max(0, Math.ceil(((1 - f) * ms) / 1000))} s`);
      });
      const stillStats = readingStats(still, ctx.N);
      // Which way each key's reading moves when pressed: from its own
      // calibration (rest and bottom), else from the held key's change
      const dirFw = (k) => { const f = fw?.[k]; return f && Math.abs(f.rest - f.bottom) >= 100 ? Math.sign(f.bottom - f.rest) : 0; };
      const steps = [];
      let before = stillStats;
      state = "hold";
      for (const k of keys) {
        step = { k, ask: "", note: "", skip: false };
        render();
        const got = await holdOne(my, k);
        if (!got) { if (hand()) hand().release(); continue; }
        const during = readingStats(got.during, ctx.N), after = readingStats(got.after, ctx.N);
        const own = Math.sign(during[k].mean - (before[k].mean + after[k].mean) / 2) || -1;
        const dir = [...Array(ctx.N)].map((_, j) => dirFw(j) || own);
        steps.push(ghostStep(k, before, during, after, dir));
        before = after;
      }
      if (my !== run) return;
      step = null;
      result = { ...analyseCheck(stillStats, fw ? fw.slice(0, ctx.N) : null, steps, ctx.travelUm), when: new Date(), skipped: keys.filter((k) => !steps.some((s) => s.held === k)) };
      state = "result"; render();
      ctx.status(result.ghosts.length ? `Ghost check: ${result.ghosts.length} key${result.ghosts.length === 1 ? "" : "s"} showed a ghost of a neighbour.` : steps.length ? "Ghost check: no ghosting found." : "Ghost check: no key was held, so nothing was checked for ghosts.", result.ghosts.length ? "bad" : "ok");
    } catch (e) {
      if (hand()) hand().release();
      if (my !== run) return;
      state = "idle"; step = null; render();
      ctx.status("The ghost check stopped: " + e.message, "bad");
    }
  }
  function cancel() { run++; if (hand()) hand().release(); state = "idle"; step = null; render(); ctx.status("Ghost check cancelled. Nothing was changed."); }

  function verdictHtml() {
    const r = result;
    if (!r.steps.length) return `<div><p class="f8-step warn"><b>No key was held</b>, so ghosts were not checked. The lowest points still stand.</p></div>`;
    if (!r.ghosts.length) return `<div><p class="f8-step ok">No ghosting.</p><p class="note" style="margin:0">Holding ${r.steps.map((s) => name(s.held)).join(", ")} did not move any other key (largest: ${pct(Math.max(0, r.worstRatio))} of a press, under the ${pct(GHOST_RATIO)} line).</p></div>`;
    const items = r.ghosts.map((g) => `<li><b>Holding ${name(g.ghost.from)} moves ${name(g.k)} by ${mm(g.ghost.mm)} mm</b> (${pct(g.ghost.ratio)} of ${name(g.ghost.from)}'s press). Keep ${name(g.k)} at ${mm(g.ghost.safeMm)} mm or deeper; without the ghost it could go to ${mm(g.mm)} mm.</li>`).join("");
    return `<div><p class="f8-step warn">Ghosting found.</p><ul class="f8-list">${items}</ul>
      <p class="note">Update the firmware: Soul with Clean Read reads each key for longer, which should remove this. Then run this check again and compare the numbers.</p></div>`;
  }

  function renderResult() {
    const r = result, ks = r.keys;
    const low = median(ks.map((x) => x.mm)), worst = ks.reduce((a, b) => (b.mm > a.mm ? b : a), ks[0]);
    box.innerHTML = `<div class="f8-head">${verdictHtml()}<button class="small ghost" id="gcclose">Close</button></div>
      <div class="f8-legend"><span>On each key: about how low it can safely fire, in mm</span><span><i class="mk-bad"></i>shows a ghost</span></div>
      <p class="note" style="margin:8px 0">Most keys can safely go to about <b>${mm(low)} mm</b>.${worst ? ` The noisiest, ${name(worst.k)}, needs <b>${mm(worst.mm)} mm</b>.` : ""}</p>
      <p class="note">"About": the keyboard keeps its own noise band from when it powered up, which the program can't read. Nothing on the keyboard was changed.${r.skipped.length ? ` Skipped: ${r.skipped.map(name).join(", ")}.` : ""}</p>
      <div class="row"><button class="primary" id="gcsave">Save the report</button><button id="gcagain">Check again</button></div>`;
    picture();
    $("gcclose").addEventListener("click", () => { state = "idle"; render(); });
    $("gcsave").addEventListener("click", save);
    $("gcagain").addEventListener("click", start);
  }

  function reportText() {
    const r = result, L = [];
    L.push("Soul HE: lowest point and ghost check", `When: ${r.when.toLocaleString()}`, `Keyboard: ${ctx.kbName || "?"}${ctx.pretend ? " (pretend)" : ""}`, "Reads only: nothing on the keyboard was changed.", "");
    if (!r.steps.length) L.push("Ghosts: not checked (no key was held).");
    else if (!r.ghosts.length) L.push(`Ghosts: none. Largest shift ${pct(Math.max(0, r.worstRatio))} of a press (line: ${pct(GHOST_RATIO)}).`);
    else {
      L.push("Ghosts found:");
      for (const g of r.ghosts) L.push(`  Holding ${ctx.keyName(g.ghost.from)} moves ${ctx.keyName(g.k)} by ${mm(g.ghost.mm)} mm (${pct(g.ghost.ratio)}, ${g.ghost.excess.toFixed(1)} counts). Keep ${ctx.keyName(g.k)} at ${mm(g.ghost.safeMm)} mm or deeper.`);
      L.push("  Update the firmware (Clean Read), then run the check again.");
    }
    L.push("", "Each held key (change in ADC counts; the key that moved most with it):");
    for (const s of r.steps) {
      const w = s.worst;
      L.push(`  ${ctx.keyName(s.held)}: change ${s.change.toFixed(0)}, shared shift ${s.common.toFixed(1)}; most: ${w ? `${ctx.keyName(w.k)} ${w.excess.toFixed(1)} counts (${pct(w.ratio)})` : "-"}`);
    }
    if (r.skipped.length) L.push(`  Skipped: ${r.skipped.map((k) => ctx.keyName(k)).join(", ")}`);
    L.push("", "Each key: about how low it can safely fire (mm), noise peak-to-peak and standard deviation (counts), range rest-to-bottom (counts)");
    for (const x of r.keys) L.push(`  ${ctx.keyName(x.k).padEnd(10)} ${mm(x.mm)} mm  noise ${x.pp.toFixed(0)} / ${x.sd.toFixed(1)}  range ${x.span.toFixed(0)}${x.ghost ? `  ghost of ${ctx.keyName(x.ghost.from)}: keep at ${mm(x.ghost.safeMm)} mm` : ""}`);
    return L.join("\n") + "\n";
  }
  async function save() {
    const text = reportText();
    const file = `ghost-check-${r8()}-${new Date().toISOString().slice(0, 10)}.txt`;
    try {
      if (ctx.desktop?.saveInfo) {
        const where = await ctx.desktop.saveInfo(file, text);
        ctx.status(`Saved the ghost check report in ${where} and opened it.`, "ok");
      } else {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" })); a.download = file; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        ctx.status(`Saved the ghost check report as ${file}.`, "ok");
      }
    } catch (e) { ctx.status("Could not save the report: " + e.message, "bad"); }
  }
  const r8 = () => (ctx.pretend ? "pretend" : (ctx.kbName || "keyboard").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "keyboard");

  return {
    get verdict() { return verdict(); }, get report() { return result ? reportText() : ""; }, get busy() { return state === "hold"; },
    page(name) { if (name === "check") { if (state !== "idle") picture(); } else if (/still|hold/.test(state)) { run++; if (hand()) hand().release(); state = "idle"; step = null; render(); } },
    connect() { run++; result = null; state = "idle"; step = null; render(); },
    refresh() { if (state === "idle") render(); },
  };
}
