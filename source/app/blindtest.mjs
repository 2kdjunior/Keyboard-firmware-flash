// Blind test (Key Print > Practice): which of two profiles is better FOR YOU,
// found out without telling you which one is on.
//
// A magnetic keyboard changes its feel in software, so the program can switch
// between two of your own profiles behind your back. You do the same short
// drill round after round (fingers resting, two keys back and forth as fast as
// you can, one key held). Rounds come in pairs, one per profile, in an order
// drawn by chance. At the end it says which profile was quicker, which one
// slipped more and which one you liked better, or that it found no difference
// and how small a difference could still be hiding.
//
// It only SELECTS profiles (0xB0, what the profile key does). It writes no
// setting, sends nothing to a game, listens only while its own window is up,
// keeps no list of keys and puts your profile back afterwards, also after an
// unplug or a closed program.
//
// The arithmetic (docs/BLIND-TEST.md):
//   - The order inside each pair is a coin toss, so if two profiles are the
//     same to you, each pair's difference is as likely to be + as -. That is
//     all the sign-flip test needs: no bell curve, and getting better or tired
//     along the way favours neither profile.
//   - Three questions (speed, slips, feel) and at most two looks (one set, or
//     two) share a 5% chance of a false "clear": ALPHA = 0.05 / 6 each.
import { addStyle, esc, needs208 } from "./ui208.mjs";
import { CMD } from "./protocol.mjs";
import { isWriting } from "./safewrite.mjs";

export const PAIRS = 16;            // pairs of rounds in a set
export const MAX_SETS = 2;
export const ALPHA = 0.05 / (3 * MAX_SETS);
export const REST_MS = 1500;        // fingers resting: any press is a slip
export const PRESSES = 16;          // back and forth, 15 switches timed
export const HOLD_MS = 1200;        // one key held: letting go is a slip
export const HOLD_GRACE_MS = 500;   // time to read "hold" first
export const QUIET_MS = 7000;       // nothing arrives this long: not a round
export const MAX_SLIPS = 6;         // one wild round can't decide a test

// ---------- the order ----------
const coin = () => crypto.getRandomValues(new Uint8Array(1))[0] & 1;
// [{ pair, which }]: each pair has profile 0 and 1 once, in a tossed order
export function makeOrder(pairs, toss = coin) {
  const out = [];
  for (let p = 0; p < pairs; p++) { const first = toss() ? 1 : 0; out.push({ pair: p, which: first }, { pair: p, which: 1 - first }); }
  return out;
}

// ---------- one round ----------
// Fed with key events (any clock in ms); keys = the two key codes.
// phase: rest -> switch -> hold -> up -> done, or void (with why)
export function createRound(keys, t0) {
  const down = new Set();
  let phase = "rest", since = t0, last = t0, want = null, first = 0, seen = 0, prev = null, holdKey = null, holdFrom = null, ms = null;
  const slips = { rest: 0, twice: 0, other: 0, drop: 0 };
  const go = (p, t) => { phase = p; since = last = t; };
  const r = {
    get phase() { return phase; }, get since() { return since; }, get seen() { return seen; }, get want() { return want; },
    get holdKey() { return holdKey; }, get holdFrom() { return holdFrom; }, why: "",
    advance(t) {
      if (phase === "rest" && t - since >= REST_MS) go("switch", since + REST_MS);
      if (phase === "switch" && t - last >= QUIET_MS) { r.why = "quiet"; phase = "void"; }
      if (phase === "hold") {
        if (holdFrom === null && t - since >= HOLD_GRACE_MS && down.has(holdKey)) holdFrom = Math.max(since + HOLD_GRACE_MS, last);
        if (holdFrom !== null && t - holdFrom >= HOLD_MS) go("up", holdFrom + HOLD_MS);
        else if (holdFrom === null && t - since >= QUIET_MS) { r.why = "quiet"; phase = "void"; }
      }
      if (phase === "up" && !down.size) phase = "done";
      return phase;
    },
    key(t, code, isDown) {
      r.advance(t);
      if (isDown === down.has(code)) return;      // key repeat, or an up from before the round
      if (isDown) down.add(code); else down.delete(code);
      if (phase === "rest") { if (isDown) slips.rest++; }
      else if (phase === "switch" && isDown) {
        const i = keys.indexOf(code);
        if (i < 0) slips.other++;
        else if (code === prev) slips.twice++;
        else {
          if (!seen) first = t;
          prev = code; last = t; want = keys[1 - i];
          if (++seen === PRESSES) { ms = (t - first) / (PRESSES - 1); holdKey = code; go("hold", t); }
        }
      } else if (phase === "hold") {
        if (code === holdKey) { last = t; if (!isDown && holdFrom !== null) slips.drop++; }
        // The other key is still on its way up at first: only later presses are slips
        else if (isDown && holdFrom !== null) slips.other++;
      }
      r.advance(t);
    },
    // { ms per switch, slips, kinds }
    result() { return { ms, slips: Math.min(MAX_SLIPS, slips.rest + slips.twice + slips.other + slips.drop), kinds: { ...slips } }; },
  };
  return r;
}

// ---------- the arithmetic ----------
function rng(seed) {   // mulberry32: same answer every time the result is drawn
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// Every way the signs could have fallen (up to 14 pairs), else 20,000 of them,
// the same ones each time. b: the sum of each row's signs
const signSets = new Map();
function signSet(n) {
  let g = signSets.get(n);
  if (g) return g;
  const exact = n <= 14, m = exact ? 1 << n : 20000, s = new Int8Array(m * n), b = new Float64Array(m), rand = rng(n * 7919 + 1);
  for (let j = 0, k = 0; j < m; j++) for (let i = 0; i < n; i++, k++) b[j] += s[k] = (exact ? j >> i & 1 : rand() < 0.5) ? 1 : -1;
  signSets.set(n, g = { exact, m, s, b });
  return g;
}
// a: the sum of sign * x for each row, so a shifted p needs no new pass
function flips(xs) {
  const n = xs.length, { exact, m, s, b } = signSet(n), a = new Float64Array(m);
  for (let j = 0, k = 0; j < m; j++) { let sa = 0; for (let i = 0; i < n; i++, k++) sa += s[k] * xs[i]; a[j] = sa; }
  const sum = xs.reduce((x, y) => x + y, 0);
  // two-sided p for "the true difference is d"
  return (d) => {
    const obs = Math.abs(sum - n * d) - 1e-9;
    let hit = 0;
    for (let j = 0; j < m; j++) if (Math.abs(a[j] - d * b[j]) >= obs) hit++;
    return exact ? hit / m : (hit + 1) / (m + 1);
  };
}
// { mean, p, lo, hi }: lo..hi holds every difference the rounds don't rule out
export function compare(xs, alpha = ALPHA) {
  const n = xs.length, mean = n ? xs.reduce((x, y) => x + y, 0) / n : 0;
  if (!n) return { mean: 0, p: 1, lo: -Infinity, hi: Infinity };
  const pAt = flips(xs), spread = Math.max(...xs) - Math.min(...xs);
  const edge = (dir) => {
    let near = 0, far = Math.max(spread, 1e-6) * 2 + 1e-6;
    if (pAt(mean + dir * far) > alpha) return dir * Infinity;   // too few pairs to rule anything out
    for (let i = 0; i < 22; i++) { const mid = (near + far) / 2; if (pAt(mean + dir * mid) > alpha) near = mid; else far = mid; }
    return mean + dir * far;
  };
  return { mean, p: pAt(0), lo: edge(-1), hi: edge(1) };
}
// Picks: a out of a + b by luck alone (two-sided)
export function coinP(a, b) {
  const n = a + b, k = Math.max(a, b);
  if (!n) return 1;
  let p = 0, c = 1;
  for (let i = 0; i <= n; i++) { if (i >= k) p += c; c = c * (n - i) / (i + 1); }
  return Math.min(1, 2 * p / 2 ** n);
}

// rounds: [{ pair, which, ms, slips }], both of a pair; feels: per pair the
// profile that felt better (0, 1) or null. winner: 0, 1, or null
export function judge(rounds, feels) {
  const by = new Map();
  for (const r of rounds) { const p = by.get(r.pair) || []; p[r.which] = r; by.set(r.pair, p); }
  const pairs = [...by.values()].filter((p) => p[0] && p[1]);
  const avg = (f, w) => pairs.reduce((s, p) => s + f(p[w]), 0) / (pairs.length || 1);
  const lower = (f) => {   // less is better
    const c = compare(pairs.map((p) => f(p[0]) - f(p[1])));
    return { ...c, avg: [avg(f, 0), avg(f, 1)], clear: c.p <= ALPHA ? (c.mean < 0 ? 0 : 1) : null };
  };
  const speed = lower((r) => r.ms), slips = lower((r) => r.slips);
  slips.total = [0, 1].map((w) => pairs.reduce((s, p) => s + p[w].slips, 0));
  const picks = [0, 1].map((w) => feels.filter((f) => f === w).length), fp = coinP(...picks);
  const feel = { picks, same: feels.filter((f) => f === null).length, p: fp, clear: fp <= ALPHA ? (picks[0] > picks[1] ? 0 : 1) : null };
  const won = [speed, slips, feel].map((x) => x.clear).filter((x) => x !== null);
  // Clear on one thing but leaning the other way on another is no win
  const lean = (x) => (x.clear === null && x.p < 0.05 ? (x.mean < 0 ? 0 : 1) : null);
  speed.lean = lean(speed); slips.lean = lean(slips);
  const kind = !won.length ? "same" : [...won, speed.lean, slips.lean].every((w) => w === null || w === won[0]) ? "winner" : "trade";
  return { pairs: pairs.length, speed, slips, feel, kind, winner: kind === "winner" ? won[0] : null,
    close: kind === "same" && Math.min(speed.p, slips.p, feel.p) < 0.2 };
}

// ---------- a made-up player (the example, and the tests) ----------
// who: { ms: [a, b], slips: [a, b] (mean per round), like: [a, b] (how often
// picked), sd (round to round, ms), learn (ms gained over the test) }
export function madeUp(who, pairs = PAIRS, seed = 1, order = null) {
  const rand = rng(seed), bell = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
  const list = order || makeOrder(pairs, () => rand() < 0.5), rounds = [], feels = [];
  const drops = (mean) => { let k = 0, p = Math.exp(-mean), s = p; const u = rand(); while (u > s && k < MAX_SLIPS) { k++; p *= mean / k; s += p; } return k; };
  list.forEach((o, i) => rounds.push({ ...o, ms: who.ms[o.which] - (who.learn || 0) * (1 - Math.exp(-3 * i / list.length)) + (who.sd ?? 10) * bell(), slips: drops(who.slips[o.which]) }));
  for (let p = 0; p < pairs; p++) { const u = rand(), like = who.like || [1 / 3, 1 / 3]; feels.push(u < like[0] ? 0 : u < like[0] + like[1] ? 1 : null); }
  return { rounds, feels };
}

// ---------- words ----------
const about = (ms) => (ms < 9.5 ? Math.max(0.1, ms).toFixed(1) : Math.round(ms)) + " ms";
export function resultWords(j, names, knew = "no") {
  const [a, b] = names, better = (w) => names[w], n = j.pairs;
  const worst = Math.max(Math.abs(j.speed.lo), Math.abs(j.speed.hi)), worstSlip = Math.max(Math.abs(j.slips.lo), Math.abs(j.slips.hi));
  const head = j.kind === "winner" ? (j.speed.clear === null && j.slips.clear === null ? `You prefer ${better(j.winner).toLowerCase()}` : `${better(j.winner)} is better for you`) : j.kind === "trade" ? "It is a trade" : "No clear difference";
  const got = [];
  if (j.speed.clear !== null) got.push(`${better(j.speed.clear)} was quicker`);
  if (j.slips.clear !== null) got.push(`${better(j.slips.clear)} slipped less`);
  if (j.feel.clear !== null) got.push(`you liked ${better(j.feel.clear)} better`);
  // Not all one way: what else is clear, or only leaning
  const split = new Set([j.speed.clear, j.slips.clear, j.feel.clear].filter((x) => x !== null)).size > 1;
  const but = [[j.speed.lean, "quicker"], [j.slips.lean, "the one with fewer slips"]].filter(([w]) => w !== null).map(([w, t]) => `${better(w)} may be ${t}`);
  const said = got.length ? `${[got.slice(0, -1).join(", "), got.at(-1)].filter(Boolean).join(" and ")}${j.kind !== "trade" ? "" : split ? ". Pick what matters more to you" : `, but ${but.join(" and ")}`}.`
    : j.close ? "One of them may be a little better, but this could still be luck. Another set would tell."
      : "This drill showed no difference between them. Keep the one you like.";
  return {
    head, said: said[0].toUpperCase() + said.slice(1),
    rows: [
      { id: "speed", name: "Speed", vals: j.speed.avg.map((x) => `${Math.round(x)} ms`), unit: "per switch",
        text: j.speed.clear !== null ? `${better(j.speed.clear)} was about ${about(Math.abs(j.speed.mean))} quicker per switch.`
          : Number.isFinite(worst) ? `No clear difference. If there is one, it is most likely under ${Math.ceil(worst)} ms per switch.` : "Too few rounds to say." },
      { id: "slips", name: "Slips", vals: j.slips.total.map(String), unit: `in ${n} rounds`,
        text: j.slips.clear !== null ? `${better(j.slips.clear)} slipped less: stray presses while resting, missed or doubled presses, holds that dropped.`
          : j.slips.total[0] + j.slips.total[1] === 0 ? "None with either." : Number.isFinite(worstSlip) ? `No clear difference. If there is one, it is most likely under ${worstSlip.toFixed(1)} a round.` : "Too few rounds to say." },
      { id: "feel", name: "Your pick", vals: j.feel.picks.map(String), unit: `of ${n} pairs`,
        text: j.feel.clear !== null ? `You kept picking ${better(j.feel.clear)}${knew === "no" ? " without knowing which it was" : ""}.`
          : j.feel.picks[0] + j.feel.picks[1] === 0 ? "They felt the same to you every time." : `Not more often than luck would give.` },
    ],
    a, b,
  };
}

// ---------- the page ----------
export const KEEP = "soul-blind:";   // the profile to go back to, per keyboard
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

addStyle("blind-test", `
  #blindbox h4 { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
  #blindbox p { margin:4px 0 8px; }
  #blindbox select { width:auto; }
  #blindbox .btpick { display:flex; gap:8px 14px; align-items:center; flex-wrap:wrap; margin:10px 0; }
  #blindbox .btpick label { width:auto; display:inline-flex; gap:8px; align-items:center; font-size:13.5px; }
  #blindbox .bthead { outline:none; font-size:22px; font-weight:650; margin:14px 0 2px; }
  #blindbox table { width:100%; border-collapse:collapse; margin:10px 0 4px; font-size:13.5px; }
  #blindbox th, #blindbox td { font-family:inherit; text-align:left; vertical-align:top; padding:9px 14px 9px 0; border-top:1px solid var(--line, #292b30); }
  #blindbox thead th { border-top:0; color:var(--dim, #aeb1ba); font-weight:500; }
  #blindbox tbody th { font-weight:600; white-space:nowrap; }
  #blindbox td.n { white-space:nowrap; font-variant-numeric:tabular-nums; font-size:15px; }
  #blindbox td.n.won { color:var(--ok, #5fd08a); font-weight:650; }
  #blindbox td small { display:block; color:var(--faint, #8b8f9a); font-size:12px; font-weight:400; }
  dialog#blinddlg { width:100vw; height:100vh; max-width:none; max-height:none; margin:0; padding:0; border:0; background:var(--bg, #111214); color:var(--text, #efeff1); }
  #blinddlg .bt { height:100%; box-sizing:border-box; padding:24px 28px; display:grid; grid-template-rows:auto 1fr auto; grid-template-areas:"top" "mid" "end"; }
  #blinddlg .bttop { grid-area:top; } #blinddlg .btmid { grid-area:mid; } #blinddlg .btend { grid-area:end; }
  #blinddlg .btask:focus { outline:none; }
  #blinddlg .bttop, #blinddlg .btend { display:flex; justify-content:space-between; align-items:center; gap:16px; color:var(--dim, #aeb1ba); font-size:13.5px; }
  #blinddlg .btmid { display:flex; flex-direction:column; align-items:center; justify-content:center; text-align:center; gap:10px; }
  #blinddlg .btsay { font-size:34px; font-weight:650; line-height:1.2; }
  #blinddlg .btsub { color:var(--dim, #aeb1ba); font-size:15px; min-height:44px; max-width:560px; }
  #blinddlg .btkeys { display:flex; gap:16px; margin:14px 0 6px; }
  #blinddlg .btkeys b { width:96px; height:96px; border-radius:14px; display:flex; align-items:center; justify-content:center; font-size:28px; font-weight:600;
    background:var(--key, #272a30); border:2px solid var(--line-2, #3b3e46); }
  #blinddlg .btkeys b.want { border-color:var(--accent, #7c9cff); background:var(--accent-soft, #7c9cff24); }
  #blinddlg .btbar { width:320px; max-width:70vw; height:6px; border-radius:3px; background:var(--s3, #2c2e34); overflow:hidden; }
  #blinddlg .btbar i { display:block; height:100%; width:100%; transform-origin:0 50%; transform:scaleX(0); background:var(--accent, #7c9cff); }
  #blinddlg .btask { display:flex; gap:10px; flex-wrap:wrap; justify-content:center; margin-top:14px; }
`);

export function createBlindTest(ctx) {
  const { $ } = ctx, box = $("blindbox");
  let dlg = null, run = null, ready = false, last = null, pick = [0, 1], note = "", asked = null, starting = false;
  const store = () => { try { return globalThis.localStorage || null; } catch { return null; } };
  const nameOf = (p) => `Profile ${p + 1}`;
  const keyName = (code) => ({ ArrowLeft: "\u2190", ArrowRight: "\u2192", ArrowUp: "\u2191", ArrowDown: "\u2193", Space: "Space" })[code] || code.replace(/^(Key|Digit)/, "");

  // Make a profile the active one and wait until it is (the keyboard waits for
  // every key to be up). The last byte asks for no light on the number row:
  // firmware that doesn't know it takes no notice.
  async function select(kb, p) {
    await kb.cmd(CMD.SET_PROFILE, p, 1).catch((e) => { throw /refused/.test(e.message) ? new Error(`${nameOf(p).toLowerCase()} is not in use on this keyboard. Pick another one`) : e; });
    for (let i = 0; i < 30; i++) { if (await kb.profile() === p) return; await wait(100); }
    throw new Error(`the keyboard did not change to ${nameOf(p).toLowerCase()}. Let go of every key, then try again`);
  }

  // What a profile does on the keys, to see if two are the same
  async function read(kb, p) {
    const parts = [await kb.actuations(p), await kb.soulKeys(p), await kb.keymap(p, 0), [...(await kb.advancedKeys(p).catch(() => []))]];
    for (const f of ["quickStop", "multiTap"]) parts.push(await kb[f](p).catch(() => null));
    for (const bits of [ctx.lp?.bits, await kb.neighbourGuard().catch(() => 0)]) parts.push(bits >> p & 1);
    parts.push(await kb.learn().then((l) => l.trim[p] ?? 0, () => 0));
    return JSON.stringify(parts);
  }

  // The program closed or reloaded in the middle: your own profile back on. What
  // is kept (KEEP) sees to it at the next start when this came too late
  globalThis.addEventListener?.("pagehide", () => { if (run) run.kb.cmd(CMD.SET_PROFILE, run.home, 1).catch(() => {}); });

  // ---------- the window ----------
  function build() {
    dlg = document.createElement("dialog");
    dlg.id = "blinddlg"; dlg.setAttribute("aria-label", "Blind test");
    document.body.appendChild(dlg);
    dlg.innerHTML = `<div class="sr" id="btlive" role="status"></div><div class="bt"></div>`;
    dlg.addEventListener("cancel", (e) => { e.preventDefault(); stop("Blind test stopped."); });
  }
  function screen(say, sub, { keys = null, bar = false, ask = null } = {}) {
    const r = run;
    dlg.querySelector(".bt").innerHTML = `<div class="btmid"><div class="btsay" id="btsay">${esc(say)}</div><div class="btsub" id="btsub">${esc(sub)}</div>
        ${keys ? `<div class="btkeys" aria-hidden="true">${keys.map((k) => `<b data-code="${esc(k)}">${esc(keyName(k))}</b>`).join("")}</div>` : ""}
        ${bar ? `<div class="btbar"><i id="btbar"></i></div>` : ""}
        ${ask ? `<div class="btask" tabindex="-1" role="group" aria-label="${esc(say)}">${ask.map(([id, text, main]) => `<button class="big ${main ? "primary" : ""}" data-ask="${id}">${esc(text)}</button>`).join("")}</div>` : ""}</div>
      <div class="bttop"><span id="btwhere">${esc(r.where)}</span><button class="small" id="btstop">Stop (Esc)</button></div>
      <div class="btend"><span>${r.lit ? "Keep the 1 to 4 keys covered: they light up when the profile changes." : ""}</span></div>`;
    aloud();
    dlg.querySelector("#btstop").addEventListener("click", () => stop("Blind test stopped."));
    // Tab goes to the answers first. None of them has the focus yet, so a
    // finger still drumming on Space or Enter answers nothing
    if (ask) return new Promise((res) => {
      dlg.querySelector(".btask").focus(); asked = res; dlg.querySelectorAll("[data-ask]").forEach((b) => b.addEventListener("click", () => { asked = null; res(b.dataset.ask); })); });
  }
  const say = (id, text) => { const e = dlg.querySelector(id); if (e.textContent !== text) { e.textContent = text; aloud(); } };
  // For a screen reader: one line that stays on the page and only changes its words
  const aloud = () => { dlg.querySelector("#btlive").textContent = [dlg.querySelector("#btsay"), dlg.querySelector("#btsub")].map((e) => e.textContent).filter(Boolean).join(". "); };

  // Every key goes to the test while its window is up. On a question the
  // buttons work as usual (Tab, Enter, Space).
  function onKey(e) {
    if (!run) return;
    const t = performance.now(), isDown = e.type === "keydown";
    if (e.code === "Escape") { e.preventDefault(); e.stopPropagation(); if (isDown) stop("Blind test stopped."); return; }
    if (isDown && !e.repeat) run.down.add(e.code); else if (!isDown) run.down.delete(e.code);
    if (asked) return;
    e.preventDefault(); e.stopPropagation();
    if (!e.repeat) run.hear?.(t, e.code, isDown);
  }
  // Another window in front: this round doesn't count
  function onBlur() { if (run) { run.down.clear(); run.lost = true; } }
  function listen(on) {
    const f = on ? "addEventListener" : "removeEventListener";
    window[f]("keydown", onKey, true); window[f]("keyup", onKey, true); window[f]("blur", onBlur);
  }

  const live = (r) => { if (run !== r) throw new Error("stopped"); };
  const frame = () => new Promise((res) => { const id = setTimeout(res, 100); requestAnimationFrame(() => { clearTimeout(id); res(); }); });

  // The two keys: whatever this keyboard sends for them, so any layout works
  async function learnKeys(r) {
    screen("Press your key for left", "The one you use to go left. A on most keyboards.");
    r.keys = [];
    await new Promise((res) => {
      r.hear = (t, code, d) => {
        if (!d || r.keys.includes(code) || /^(Shift|Control|Alt|Meta|Tab|Caps|F\d)/.test(code) || !code) return;
        r.keys.push(code);
        if (r.keys.length === 1) { say("#btsay", "Now your key for right"); say("#btsub", `${keyName(code)} is left. D on most keyboards.`); } else res();
      };
      r.quit = res;
    });
    r.hear = null; live(r);
  }

  // One round on profile p. Gives its result, or null when it doesn't count
  async function round(r, p) {
    for (;;) {
      r.lost = false;
      screen("Get ready", "Rest your fingers on both keys. Don't press.", { keys: r.keys, bar: true });
      const t0 = performance.now();
      while (r.down.size) {
        await frame(); live(r);
        if (performance.now() - t0 > 4000) say("#btsub", `Let go of every key. ${[...r.down].map(keyName).join(", ")} still reads as pressed.`);
      }
      if (!r.lost) await select(r.kb, p);
      live(r);
      // The same wait whether the profile changed or not
      while (!r.lost && (performance.now() - t0 < 1300 || r.down.size)) { await frame(); live(r); }
      const rd = createRound(r.keys, performance.now());
      r.hear = (t, code, d) => rd.key(t, code, d);
      let shown = "";
      while (rd.phase !== "done" && rd.phase !== "void" && !r.lost) {
        const now = performance.now(), ph = rd.advance(now);
        if (ph !== shown) {
          shown = ph;
          if (ph === "rest") { say("#btsay", "Rest"); say("#btsub", "Fingers on both keys, without pressing."); }
          if (ph === "switch") { say("#btsay", "Go!"); say("#btsub", `${keyName(r.keys[0])}, ${keyName(r.keys[1])}, ${keyName(r.keys[0])}, ${keyName(r.keys[1])}: back and forth, as fast as you can.`); }
          if (ph === "hold") { say("#btsay", `Hold ${keyName(rd.holdKey)}`); say("#btsub", "Keep it down until the bar is full."); }
          if (ph === "up") { say("#btsay", "Let go"); say("#btsub", ""); }
        }
        const part = ph === "rest" ? (now - rd.since) / REST_MS : ph === "switch" ? rd.seen / PRESSES : ph === "hold" ? (rd.holdFrom === null ? 0 : (now - rd.holdFrom) / HOLD_MS) : 1;
        dlg.querySelector("#btbar").style.transform = `scaleX(${Math.min(1, part).toFixed(3)})`;
        dlg.querySelectorAll("[data-code]").forEach((k) => k.classList.toggle("want", ph === "switch" ? (rd.want ?? r.keys[0]) === k.dataset.code : ph === "hold" && rd.holdKey === k.dataset.code));
        await frame(); live(r);
      }
      r.hear = null;
      if (rd.phase === "done" && !r.lost) {
        if (await r.kb.profile() !== p) throw new Error("the keyboard changed profile by itself (Switch by game, or a profile key), so this test can't be used. Turn that off, then start again");
        live(r);
        r.quiets = 0;
        return rd.result();
      }
      // A pause can be long, and a game may be in front: your own profile meanwhile
      await select(r.kb, r.home); live(r);
      const quiet = rd.phase === "void";
      if (quiet && ++r.quiets >= 3) throw new Error(`${keyName(r.keys[0])} and ${keyName(r.keys[1])} don't both arrive. One of the two profiles may send something else for them. Give both the same two keys, then start again`);
      await screen("Paused", quiet ? "Nothing came for a while. This round starts again and does not count." : "Another window came in front. This round starts again and does not count.", { ask: [["go", "Go on", true]] });
      live(r);
    }
  }

  async function set(r, first) {
    if (first) {
      await learnKeys(r);
      await screen("How it goes", `Rest on ${keyName(r.keys[0])} and ${keyName(r.keys[1])}, switch between them as fast as you can, hold the last one. Two rounds to warm up, then ${PAIRS} pairs. About 5 minutes.${r.lit ? " Cover the 1 to 4 keys first, with a strip of paper or tape: this keyboard lights them up when the profile changes." : ""}`, { ask: [["go", "Start", true]] });
      live(r);
      const warm = makeOrder(1);
      for (const [i, o] of warm.entries()) { r.where = `Warm-up ${i + 1} of 2`; await round(r, r.profiles[o.which]); }
    }
    const base = r.feels.length, order = makeOrder(PAIRS), total = PAIRS * 2;
    for (let i = 0; i < order.length; i += 2) {
      const two = [];
      for (const j of [0, 1]) {
        const o = order[i + j];
        r.where = `Pair ${i / 2 + 1} of ${PAIRS}, ${j ? "second" : "first"} round`;
        two.push({ pair: base + o.pair, which: o.which, ...(await round(r, r.profiles[o.which])) });
      }
      r.where = `Pair ${i / 2 + 1} of ${PAIRS}`;
      const said = await screen("Which one felt better?", "A guess is fine.", { ask: [["0", "The first"], ["1", "The second"], ["no", "No difference"]] });
      live(r);
      r.rounds.push(...two);
      r.feels.push(said === "no" ? null : two[+said].which);
    }
    r.sets++;
    r.where = `${total} rounds done`;
    r.knew = await screen("Could you tell which profile was on?", "Say it before you see the result.", { ask: [["no", "No"], ["some", "Sometimes"], ["yes", "Yes"]] });
    live(r);
  }

  // Back to the profile it was on. True when the keyboard says so
  async function home(r) {
    try { await select(r.kb, r.home); store()?.removeItem(KEEP + r.id); return true; } catch { return false; }
  }

  async function start(more) {
    if (run || starting || !ctx.kb) return;
    starting = true;
    // In turn with saves and profile changes on the page: those wait
    try { await (ctx.save ? ctx.save(() => begin(more)) : begin(more)); } finally { starting = false; }
  }
  async function begin(more) {
    const kb = ctx.kb, go = $("btgo"); note = "";
    if (isWriting()) { note = "A keyboard is getting its firmware. Start when that is done."; return draw(); }
    if (dirty()) { note = UNSAVED; return draw(); }
    if (ctx.byGame) { note = "Switch by game is on and would change the profile in the middle. Turn it off first (Game keys, Switch by game)."; return draw(); }
    const again = more && last && !last.example && last.kb === kb && last.sets < MAX_SETS ? last : null;
    const profiles = again ? again.profiles : [...pick];
    if (go) go.disabled = true;
    const r = { kb, id: ctx.kbId || "", profiles, home: 0, rounds: again ? [...again.rounds] : [], feels: again ? [...again.feels] : [], keys: again?.keys || [], sets: again?.sets || 0,
      down: new Set(), hear: null, quit: null, quiets: 0, lost: false, where: "", print: null, lit: false };
    try {
      r.home = await kb.profile();
      const [a, b] = [await read(kb, profiles[0]), await read(kb, profiles[1])];
      if (a === b) throw new Error(`${nameOf(profiles[0])} and ${nameOf(profiles[1]).toLowerCase()} have the same settings. Change one of them first`);
      if (again && again.print !== a + b) throw new Error("the settings changed since the first set. Start a new test");
      r.print = a + b;
      // (from 2.17 the number stays dark: the 1 behind the profile in 0xB0)
      r.lit = !(await kb.soulInfo()).v217 && await kb.rgb().then((l) => l.count > 0, () => false);
      // Gone to another page, unplugged or edited while that was read
      if (ctx.page() !== "practice" || ctx.kb !== kb) return draw();
      if (dirty()) { note = UNSAVED; return draw(); }
      store()?.setItem(KEEP + r.id, JSON.stringify({ home: r.home, test: profiles }));
    } catch (e) { note = say1(e); return draw(); }
    if (!dlg) build();
    run = r; r.where = "Blind test";
    dlg.querySelector(".bt").innerHTML = ""; dlg.showModal(); listen(true);
    // Unplugged on a question, where nothing is asked of the keyboard
    const watch = setInterval(() => { if (run === r && ctx.kb !== kb) stop("The keyboard was unplugged, so the blind test stopped."); }, 500);
    let end = null;
    try { await set(r, !again); end = { ...r, judged: judge(r.rounds, r.feels) }; } catch (e) {
      // Stopped, or the round was still waiting on the keyboard when it was
      if (run === r) { note = say1(e); await finish(r); }
    }
    clearInterval(watch);
    if (end && run === r) { await finish(r); last = end; }
    draw();
    (end && last === end ? $("bthead") : $("btgo"))?.focus();
    if (last === end && end) $("bthead")?.scrollIntoView({ block: "nearest" });
  }
  const dirty = () => !!document.querySelector("#savebar.dirty"), UNSAVED = "You have changes that are not saved. Save or discard them first.";
  const say1 = (e) => { const t = String(e?.message || e); return t[0].toUpperCase() + t.slice(1) + "."; };

  async function finish(r) {
    if (run === r) run = null;
    listen(false); r.hear = null; asked = null;
    if (dlg?.open) dlg.close();
    if (r.kb !== ctx.kb) return;
    const back = await home(r);
    if (ctx.byGame) ctx.followGame?.();   // turned on meanwhile (the tray): now it is its turn
    if (!back) note = `${note ? note + " " : ""}The keyboard may still be on another profile. Pick ${nameOf(r.home).toLowerCase()} at the top.`;
  }
  async function stop(why) {
    const r = run;
    if (!r) return;
    run = null;                         // every wait in start() ends on this
    r.quit?.();
    if (why) note = `${why} No setting was changed.`;
    const free = asked; asked = null; free?.("no");
    await finish(r);
    draw(); $("btgo")?.focus();
  }

  // ---------- the card ----------
  function table(j, w, names) {
    const cell = (row, i) => `<td class="n ${j[row.id].clear === i ? "won" : ""}">${row.vals[i]}<small>${row.unit}</small></td>`;
    return `<table id="bttable"><thead><tr><th></th><th>${names[0]}</th><th>${names[1]}</th><th></th></tr></thead><tbody>
      ${w.rows.map((row) => `<tr data-row="${row.id}"><th scope="row">${row.name}</th>${cell(row, 0)}${cell(row, 1)}<td>${row.text}</td></tr>`).join("")}</tbody></table>`;
  }
  function resultHtml() {
    const j = last.judged, names = last.profiles.map(nameOf), w = resultWords(j, names, last.knew), mine = !last.example;
    const can = mine && ctx.kb === last.kb;
    return `<div class="bthead" id="bthead" tabindex="-1">${w.head}</div><p id="btsaid">${w.said}</p>
      ${last.example ? `<p class="note warn" id="btexample">An example with a made-up player, not your result.</p>` : ""}
      ${table(j, w, names)}
      ${mine && last.knew !== "no" ? `<p class="note" id="btknew">You could ${last.knew === "yes" ? "" : "sometimes "}tell which profile was on, so your pick was not ${last.knew === "yes" ? "blind" : "fully blind"}. Speed and slips were still counted the same way for both.</p>` : ""}
      ${can ? `<div class="row">${j.kind === "same" ? "" : (j.kind === "winner" ? [j.winner] : [0, 1]).map((i) => `<button class="small ${j.kind === "winner" ? "primary" : ""}" data-use="${last.profiles[i]}">Use ${names[i].toLowerCase()}</button>`).join("")}
        ${last.sets < MAX_SETS ? `<button class="small ${j.close ? "primary" : ""}" id="btmore">One more set (about 5 minutes)</button>` : ""}</div>` : ""}
      <details class="tuck"><summary>How sure is this?</summary>
        <p class="note">Each pair had both profiles, in an order drawn by chance. "Clear" means luck alone would give a "clear" anywhere on this page in fewer than 1 test in 20.${mine && last.sets < MAX_SETS ? " One more set finds smaller differences." : ""}
        The numbers are for this drill, these two keys and you today. A game asks for more than this.</p></details>`;
  }
  function draw() {
    if (!box) return;
    const at = box.contains(document.activeElement) ? document.activeElement.id : "";
    paint();
    if (at) $(at)?.focus();   // drawing it again doesn't lose your place
  }
  function paint() {
    box.classList.toggle("hidden", !ctx.kb);
    if (!ctx.kb) { box.innerHTML = ""; return; }
    if (!ctx.v208) { box.innerHTML = `<h4>Blind test</h4>${needs208("Finding out which of two profiles is better for you")}`; return; }
    if (!ready) { box.innerHTML = ""; return; }
    const n = ctx.numProfiles;
    if (n < 2) { box.innerHTML = `<h4>Blind test</h4><p class="note" id="btone">This compares two profiles, and this keyboard has one in use.</p>`; return; }
    pick = pick.map((p) => Math.min(p, n - 1));
    if (pick[0] === pick[1]) pick[1] = (pick[0] + 1) % n;
    const opt = (cur, off) => Array.from({ length: n }, (_, p) => `<option value="${p}" ${p === cur ? "selected" : ""} ${p === off ? "disabled" : ""}>${nameOf(p)}</option>`).join("");
    box.innerHTML = `<h4>Blind test</h4>
      <p class="note">Which of two profiles is really better for you? The keyboard switches between them without telling you while you do a short drill. Then it shows the answer.</p>
      <div class="btpick"><label>Compare <select id="bta" aria-label="First profile">${opt(pick[0], pick[1])}</select></label><label>with <select id="btb" aria-label="Second profile">${opt(pick[1], pick[0])}</select></label>
        <button class="small primary" id="btgo">${last && !last.example ? "New test" : "Start"}</button><button class="small link" id="btshow">${last?.example ? "Hide the example" : "See an example"}</button></div>
      ${note ? `<p class="note warn" id="btnote" role="status">${esc(note)}</p>` : ""}
      ${last ? resultHtml() : ""}
      <details class="tuck"><summary>What it does to my keyboard</summary><p class="note" id="btwhat">It only selects profiles, as the profile key does, and goes back to the one you were on. No setting changes. It hears keys only while the test window is open and keeps a time and a count of slips per round, not what you pressed.
        Both profiles need the same two keys for left and right.</p></details>`;
    $("bta").addEventListener("change", (e) => { pick[0] = +e.target.value; note = ""; draw(); });
    $("btb").addEventListener("change", (e) => { pick[1] = +e.target.value; note = ""; draw(); });
    $("btgo").addEventListener("click", () => start(false));
    $("btmore")?.addEventListener("click", () => start(true));
    $("btshow").addEventListener("click", () => {
      last = last?.example ? null : { example: true, profiles: [...pick], judged: judge(...Object.values(madeUp(EXAMPLE, PAIRS, 4))) };
      note = ""; draw();
    });
    box.querySelectorAll("[data-use]").forEach((b) => b.addEventListener("click", async () => {
      const p = +b.dataset.use;
      if (dirty()) { note = UNSAVED; return draw(); }
      try { await select(ctx.kb, p); await ctx.showProfile(p); ctx.status(`${nameOf(p)} is on.`, "ok"); } catch (e) { note = say1(e); draw(); }
    }));
  }

  return {
    async connect() {
      if (run) await stop("");
      ready = false;
      if (last && last.kb !== ctx.kb) last = null;
      note = "";
      const kb = ctx.kb;
      if (kb && ctx.v208) {
        ready = true;
        const p = ctx.profile;
        if (pick[0] !== p) pick = [p, p ? 0 : 1];
        // Unplugged or closed in the middle of a test: back to the profile before it
        const key = KEEP + (ctx.kbId || "");
        let left = null;
        try { left = JSON.parse(store()?.getItem(key) || "null"); } catch { store()?.removeItem(key); }
        if (left) {
          const now = await kb.profile().catch(() => null);
          if (now === left.home || (now !== null && !left.test?.includes(now))) store()?.removeItem(key);
          else if (now !== null) {
            try {
              await select(kb, left.home); store()?.removeItem(key);
              if (ctx.byGame) ctx.followGame?.();
              await ctx.showProfile(left.home);
              ctx.status(`Back on ${nameOf(left.home).toLowerCase()}: a blind test was cut off.`, "ok");
            } catch { note = `A blind test was cut off. Pick ${nameOf(left.home).toLowerCase()} at the top to go back.`; }
          }
        }
      }
      draw();
    },
    refresh() { if (!run) draw(); },
    stop: () => stop("Blind test stopped."),
    page(name) { if (name !== "practice" && run) stop("Blind test stopped."); },
    get running() { return !!run; }, get last() { return last; },
  };
}
// One profile quicker, the other with fewer slips: what a low actuation point does
export const EXAMPLE = { ms: [128, 146], slips: [1.5, 0.1], like: [0.4, 0.3], sd: 9, learn: 12 };
