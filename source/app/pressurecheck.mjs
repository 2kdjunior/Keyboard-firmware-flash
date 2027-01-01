// Pressure check (Soul HE 4.0, Test > Check keys): how much does the floor
// under a key give? Rapid Trigger + (docs/RAPID-TRIGGER-PLUS.md) lets a held
// key go when the finger eases off, before the key rises. Its pressure part
// can only see that when the reading of a bottomed key moves with the push,
// which depends on the keyboard: the switch's pad, the foam, the plate.
//
// For each key (A and D, or up to four keys picked on Actuation):
//   1. press it down and hold it as lightly as will keep it at the bottom, 3 s
//   2. hold it the way you hold it in a game, 3 s
//   3. press it hard, 3 s
//   4. let go
// From the readings: the seat (the light hold's level), the squash of the
// normal and the hard hold (counts past the seat), and how much the reading
// wanders while held. The pressure part needs a squash of 6 times the
// wander (the wander taken as 0.5 to 2 counts), as the firmware asks
// (RTP_SQUASH_MIN in core/soul_rtp.h).
//
// It is an estimate: ANALOG_INFO (command 5) gives the smoothed reading a few
// hundred times a second, the firmware works on its own 1 ms levels and
// learns each key from real let-gos. Reads only, and only command 5, so it
// also works on Soul firmware from before 4.0: a keyboard can be checked
// before it is updated.
//
// 4.1: a floor that gives less than that is no longer the end of the pressure
// part. Firmware that says so (ctx.rtPlusStiff: bit 7 of the options byte in
// the 0xBF answer, which rtplus.mjs has read) reads such a key by the last
// moment before it rises, for a smaller gain, and the "firm" and "stiff"
// verdicts say that. On every other firmware (4.0, a 4.1 file built without
// it, anything older) they say what they said in 4.0.
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU General Public License as published by the Free Software
// Foundation, either version 3 of the License, or (at your option) any later
// version. See <https://www.gnu.org/licenses/>.
import { esc, addStyle } from "./ui208.mjs";
import { goneWords } from "./undo.mjs";

export const HOLD_MS = 3000;      // each hold is read for this long
export const SETTLE_MS = 700;     // from asking for a hold to reading it
export const BOTTOM_UNITS = 235;  // travel 0-255 that counts as at the bottom (the firmware's own line: 0.3 mm from it)
export const LIFT_UNITS = 225;    // under this during a hold: the key came up
export const UP_UNITS = 20;       // travel that counts as let go
export const NEED_TIMES = 6;      // squash needed, in wanders
export const NOISE_MIN = 0.5, NOISE_MAX = 2;   // the wander counted, counts
export const MIN_SPAN = 100;      // a press moves the reading at least this far
export const LATE_MS = 8000;      // waited this long for a key: say what is missing
export const MAX_KEYS = 4;
export const KEY_CODES = [2, 5];  // A and D (board.js keycodes)
export const PHASES = ["light", "normal", "hard"];

const median = (a) => { const s = [...a].sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0; };
// How much a run of readings wanders: the mean step from one reading to the next
export const wander = (a) => (a.length > 1 ? a.slice(1).reduce((s, x, i) => s + Math.abs(x - a[i]), 0) / (a.length - 1) : 0);

// One key. up, light, normal, hard: its readings (ADC counts) with the key
// let go and in each of the three holds. Counts are "past the seat": toward
// pressed, whichever way this keyboard's readings run.
export function analysePressure({ up, light, normal, hard }) {
  const rest = median(up), seat = median(light), dir = Math.sign(seat - rest) || 1;
  const noise = median(PHASES.map((p) => wander({ light, normal, hard }[p])));
  const need = NEED_TIMES * Math.max(NOISE_MIN, Math.min(NOISE_MAX, noise));
  const squash = dir * (median(normal) - seat), firm = dir * (median(hard) - seat);
  // the "light" hold pushed harder than the normal one: not a seat
  const verdict = squash < -Math.max(2, need / 2) ? "again" : squash >= 2 * need ? "well" : squash >= need ? "works" : firm >= need ? "firm" : "stiff";
  return { rest, seat, span: Math.abs(seat - rest), dir, noise, need, squash, firm, verdict };
}

export const VERDICTS = {
  well: "The pressure part should work well on this key",
  works: "The pressure part should work on this key",
  firm: "The pressure part should work on this key only with a firm hold",
  stiff: "This key's floor is too stiff: only the off-the-floor part will help",
  again: "The light hold pushed harder than the normal one, so this says nothing. Check this key again",
};
// The same on a keyboard whose pressure part works on a stiff floor too (4.1)
export const VERDICTS_STIFF_TOO = {
  ...VERDICTS,
  firm: "The pressure part should work on this key with a firm hold. With your normal hold it can still read the last moment before the key rises, but the gain will be small",
  stiff: "This key's floor is stiff. The pressure part can still read the last moment before the key rises, but the gain will be small",
};
// In a few words, for the line in the list of checks
const SHORT = { well: "gives plenty", works: "gives enough", firm: "only with a firm hold", stiff: "too stiff", again: "check again" };
const SHORT_STIFF_TOO = { ...SHORT, firm: "enough with a firm hold", stiff: "stiff (a small gain)" };
const n1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
// One key's verdict as a sentence, and its numbers. stiffToo: the keyboard's
// pressure part works on a stiff floor too
export const pressureWords = (r, name, stiffToo = false) => `${name}: ${(stiffToo ? VERDICTS_STIFF_TOO : VERDICTS)[r.verdict]}.`;
export const pressureShort = (r, name, stiffToo = false) => `${name}: ${(stiffToo ? SHORT_STIFF_TOO : SHORT)[r.verdict]}`;
export const pressureNumbers = (r) => `Normal hold ${n1(r.squash)}, hard hold ${n1(r.firm)} counts past the light hold. The reading wanders ${n1(r.noise)}, so it needs ${n1(r.need)}.`;

addStyle("f40-pressure", `
  #pressbox table { border-collapse:collapse; font-size:13px; margin:6px 0 10px; }
  #pressbox th, #pressbox td { padding:3px 18px 3px 0; text-align:right; font-variant-numeric:tabular-nums; color:var(--dim, #9aa3b2); font-weight:400; }
  #pressbox th:first-child, #pressbox td:first-child { text-align:left; color:var(--text, #e8eaf0); font-weight:600; }
  #pressbox thead th { font-size:12px; }
`);

export function createPressureCheck(ctx) {
  const { $ } = ctx;
  const box = $("pressbox");
  let state = "idle", run = 0, result = null, step = null;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const name = (k) => ctx.keyName(k);
  const holdMs = () => (ctx.pretend ? 1200 : HOLD_MS), settleMs = () => (ctx.pretend ? 300 : SETTLE_MS), lateMs = () => (ctx.pretend ? 1500 : LATE_MS);
  // On the pretend keyboard a pretend finger does the holding (fake.mjs hand).
  // Tests: window.pretendFinger = { never: [keys it never presses], slip: "normal" (lets go once in that hold) }
  const hand = () => (ctx.pretend ? ctx.kb?.tx?.hand || null : null);
  const finger = () => globalThis.pretendFinger || {};
  const FORCE = { light: 0, normal: 1, hard: 2.2 };
  // This keyboard's pressure part works on a stiff floor too (4.1)
  const stiffToo = () => !!ctx.rtPlusStiff;

  // The keys to check: up to four picked on Actuation, else A and D
  function keysToCheck() {
    const picked = [...(ctx.sel || [])].filter((k) => k < ctx.N);
    if (picked.length) return { keys: picked.slice(0, MAX_KEYS), picked: true, more: picked.length > MAX_KEYS };
    const km = ctx.keymap?.[0] || [];
    return { keys: KEY_CODES.map((c) => km.indexOf(c)).filter((k) => k >= 0 && k < ctx.N), picked: false, more: false };
  }
  const and = (l) => (l.length > 1 ? `${l.slice(0, -1).join(", ")} and ${l.at(-1)}` : l[0] || "");

  // One line for the list of checks
  function verdict() {
    if (!result) return null;
    const ks = result.keys;
    if (!ks.length) return { ok: false, text: "No key was held, so nothing was measured." };
    const good = ks.filter((x) => x.verdict === "well" || x.verdict === "works"), all = good.length === ks.length;
    return { ok: all, text: all ? `Enough for the pressure part on ${and(ks.map((x) => name(x.k)))}.` : ks.map((x) => pressureShort(x, name(x.k), stiffToo())).join(", ") + "." };
  }
  // (a stiff floor is red where the pressure part cannot work on it, yellow where it can for a small gain)
  const CLS = { well: "ok", works: "ok", firm: "some", stiff: "bad", again: "part" };
  const cls = (x) => (x.verdict === "stiff" && stiffToo() ? "some" : CLS[x.verdict]);
  function picture() {
    if (ctx.page() !== "check") return;
    ctx.mark(state === "result" ? (k) => { const x = result.keys.find((r) => r.k === k); return x ? { cls: cls(x), text: String(Math.round(x.squash)), title: `${pressureWords(x, name(k), stiffToo())} ${pressureNumbers(x)}` } : {}; }
      : step ? (k) => ({ cls: k === step.k ? "ask" : "" }) : null, "pressure");
  }

  function render() {
    if (!box) return;
    if (!ctx.kb) { box.innerHTML = ""; box.classList.remove("f8-open"); return; }
    box.classList.toggle("f8-open", state !== "idle");
    if (state === "idle") {
      const v = verdict(), want = keysToCheck();
      box.innerHTML = `<div class="lrow"><div><b>How much does the floor under a key give? <button class="q" type="button" popovertarget="h-floor" aria-label="How the pressure check works" aria-expanded="false">?</button></b>
          <small>${v ? `<span class="${v.ok ? "ok" : "warn"}">${esc(v.text)}</span>` : `The pressure check, for Rapid Trigger +. You hold ${esc(and(want.keys.map(name)) || "a key")} down three ways. About two minutes.`}</small></div>
        ${result ? `<button class="ghost slim" id="pcshow">Show the result</button>` : ""}<button id="pcgo">Pressure check</button></div>
        <div class="pop" id="h-floor" popover><p>Rapid Trigger + lets a held key go when your finger eases off. ${stiffToo() ? "It sees that best" : "It can only see that"} when the floor under the key gives a little. This shows how much.</p><p>It reads only and changes nothing, so it also works before the keyboard has Rapid Trigger +. To check other keys than A and D, pick up to ${MAX_KEYS} on Actuation first.${ctx.pretend ? " On the pretend keyboard a pretend finger holds the keys for you." : ""}</p></div>`;
      $("pcgo").addEventListener("click", start);
      $("pcshow")?.addEventListener("click", () => { state = "result"; render(); });
      picture();
      return;
    }
    if (state === "result") { renderResult(); return; }
    picture();
    box.innerHTML = `<p class="f8-step" id="pcask" role="status">${step.ask}</p><p class="note" style="margin:0" id="pcnote">${step.note}</p><div class="bar"><i id="pcbar"></i></div>
      <div class="row"><span id="pcleft" class="note" style="margin:0">${esc(step.left)}</span><span class="spacer"></span><button id="pcskip">Skip this key</button><button id="pccancel">Cancel</button></div>`;
    $("pccancel").addEventListener("click", cancel);
    $("pcskip").addEventListener("click", () => { if (step) step.skip = true; });
  }
  const setAsk = (ask, note = "") => {
    if (!step) return;
    step.ask = ask; step.note = note;
    if ($("pcask")) { $("pcask").innerHTML = ask; $("pcnote").innerHTML = note; }
  };
  const bar = (f) => { if ($("pcbar")) $("pcbar").style.width = Math.round(Math.min(1, f) * 100) + "%"; };

  const read = async (k) => (await ctx.kb.analogInfo(k, 1))[0];
  // Until ok(reading). false: skipped. late: what to say when it takes long
  // (a key that is not held, or one that stays down)
  async function waitFor(my, k, ok, late) {
    const t0 = performance.now();
    for (let told = false; ;) {
      if (my !== run) throw new Error("cancelled");
      if (step?.skip) return false;
      if (ok(await read(k))) return true;
      if (!told && performance.now() - t0 > lateMs()) { told = true; setAsk(step.ask, late); }
      await sleep(20);
    }
  }
  // The key's readings for ms. null: it came up (or was skipped)
  async function collect(my, k, ms, held = true) {
    const rows = [], t0 = performance.now();
    while (performance.now() - t0 < ms) {
      if (my !== run) throw new Error("cancelled");
      if (step?.skip) return null;
      const x = await read(k);
      if (held && x.distance < LIFT_UNITS) return null;
      rows.push(x.adc);
      if (held) bar((performance.now() - t0) / ms);
      await sleep(6);
    }
    return rows;
  }

  const ASK = {
    light: (k) => [`Press <b>${esc(name(k))}</b> all the way down, then hold it as lightly as you can`, "Just enough to keep it at the bottom. One finger, and don't let it rise."],
    normal: (k) => [`Now hold <b>${esc(name(k))}</b> the way you hold it in a game`, "Don't let go in between."],
    hard: (k) => [`Now press <b>${esc(name(k))}</b> hard`, "Firmly, as hard as you ever would in a game."],
  };
  const stillDown = (k) => `<b>${esc(name(k))}</b> still reads as pressed. Take your finger off it, or skip this key.`;
  async function oneKey(my, k) {
    const press = (phase) => { const h = hand(); if (!h || finger().never?.includes(k)) return; h.hold(k, { force: FORCE[phase] });
      if (finger().slip === phase) { finger().slip = null; setTimeout(() => my === run && h.release(k), settleMs() + 200); } };
    for (let tries = 0; tries < 3; tries++) {
      setAsk(`Take your finger off <b>${esc(name(k))}</b>`, ""); bar(0);
      if (!(await waitFor(my, k, (x) => x.distance < UP_UNITS, stillDown(k)))) return null;
      const up = await collect(my, k, 300, false);
      if (!up) return null;
      const got = { up };
      let came = false;
      for (const phase of PHASES) {
        setAsk(...ASK[phase](k)); bar(0);
        if (phase === "light") {
          if (hand()) setTimeout(() => my === run && press(phase), 500);
          if (!(await waitFor(my, k, (x) => x.distance >= BOTTOM_UNITS, `<b>${esc(name(k))}</b> is not at the bottom yet. Press it all the way down, or skip this key.`))) return null;
        } else press(phase);
        await sleep(settleMs());
        got[phase] = await collect(my, k, holdMs());
        if (!got[phase]) { if (step?.skip) return null; came = true; break; }
      }
      hand()?.release(k);
      if (!came) {
        setAsk(`Let go of <b>${esc(name(k))}</b>`, ""); bar(0);
        await waitFor(my, k, (x) => x.distance < UP_UNITS, stillDown(k));   // (skipped here: the three holds are in)
        return got;
      }
      setAsk(`<b>${esc(name(k))}</b> came up. Let's do that key again`, "Keep it at the bottom until it says let go.");
      await sleep(ctx.pretend ? 600 : 1800);
    }
    return null;
  }

  async function start() {
    if (!ctx.kb) return;
    const my = ++run, want = keysToCheck();
    if (!want.keys.length) { ctx.status("This keyboard has no A or D on its first layer. Pick the keys to check on Actuation first.", "bad"); return; }
    try {
      hand()?.release();
      const keys = [], skipped = [];
      state = "hold";
      for (const [i, k] of want.keys.entries()) {
        step = { k, ask: "", note: "", skip: false, left: `Key ${i + 1} of ${want.keys.length}` };
        render();
        const got = await oneKey(my, k);
        hand()?.release(k);
        if (my !== run) return;
        const r = got && analysePressure(got);
        if (!r || r.span < MIN_SPAN) { skipped.push(k); continue; }
        keys.push({ k, ...r });
      }
      step = null;
      result = { keys, skipped, more: want.more, when: new Date() };
      state = "result"; render();
      const v = verdict();
      ctx.status(`Pressure check: ${v.text}`, v.ok ? "ok" : "");
    } catch (e) {
      hand()?.release();
      if (my !== run) return;
      state = "idle"; step = null; render();
      ctx.status(`The pressure check stopped: ${goneWords(e)}. Nothing was changed.`, "bad");
    }
  }
  function cancel() { run++; hand()?.release(); state = "idle"; step = null; render(); ctx.status("Pressure check cancelled. Nothing was changed."); }

  function renderResult() {
    const r = result;
    const lines = r.keys.length ? r.keys.map((x) => `<p class="f8-step ${x.verdict === "well" || x.verdict === "works" ? "ok" : "warn"}">${esc(pressureWords(x, name(x.k), stiffToo()))}</p>`).join("")
      : `<p class="f8-step warn">No key was held, so nothing was measured.</p>`;
    const table = r.keys.length ? `<table><thead><tr><th>Counts past the light hold</th><th>Normal hold</th><th>Hard hold</th><th>Reading wanders</th><th>Needs</th></tr></thead><tbody>${
      r.keys.map((x) => `<tr><td>${esc(name(x.k))}</td><td>${n1(x.squash)}</td><td>${n1(x.firm)}</td><td>${n1(x.noise)}</td><td>${n1(x.need)}</td></tr>`).join("")}</tbody></table>` : "";
    box.innerHTML = `<div class="f8-head"><div>${lines}</div><button class="small ghost" id="pcclose">Close</button></div>${table}
      <p class="note">An estimate from a smoothed reading. Nothing on the keyboard was changed.${r.skipped.length ? ` Skipped: ${esc(and(r.skipped.map(name)))}.` : ""}${r.more ? ` Only the first ${MAX_KEYS} picked keys were checked.` : ""}</p>
      <div class="row"><button id="pcagain">Check again</button></div>
      <details class="tuck"><summary>How it decides</summary><p class="note">The light hold is where the key rests on its floor. The pressure part of Rapid Trigger + ${stiffToo() ? "has enough to go by when your normal hold pushes" : "needs your normal hold to push"} the reading at least 6 times further than it wanders by itself (the wander counted as 0.5 to 2 counts). Twice that: it should work well.${stiffToo() ? " Less than that is a stiff floor: there the pressure part can only read the last moment before the key rises, and the gain is small." : ""} The keyboard reads each key faster than this check can, and learns each key from your own let-gos, so the real answer is the status line next to the Rapid Trigger + switch.</p></details>`;
    picture();
    $("pcclose").addEventListener("click", () => { state = "idle"; render(); });
    $("pcagain").addEventListener("click", start);
  }

  return {
    get verdict() { return verdict(); }, get result() { return result; },
    // for the saved report (testreport.mjs)
    get report() {
      if (!result) return null;
      const L = result.keys.flatMap((x) => [pressureWords(x, name(x.k), stiffToo()), `   ${pressureNumbers(x)}`]);
      if (result.skipped.length) L.push(`Skipped: ${and(result.skipped.map(name))}.`);
      return L.length ? [...L, "An estimate from a smoothed reading."] : ["No key was held, so nothing was measured."];
    },
    get busy() { return state === "hold"; },
    // leaving the page stops a run; the result stays
    page(p) { if (p === "check") { if (state === "idle") render(); else picture(); } else if (state === "hold") { run++; hand()?.release(); state = "idle"; step = null; render(); } },
    connect() { run++; result = null; state = "idle"; step = null; render(); },
    refresh() { if (!ctx.kb && state !== "idle") { run++; state = "idle"; step = null; } if (state === "idle") render(); },
  };
}
