// "A key presses by itself?" (Soul HE 3.1, Test > Check keys).
//   1. Hands off for 5 s: any key that reads pressed or with travel is named,
//      and each key's own wobble is noted.
//   2. Slide the keyboard slowly over the desk, hands off the keys, 15 s: a
//      key whose reading moves far more than its own wobble is changed by the
//      desk (metal, or a magnet under or in it).
// It judges the sensor readings themselves (ANALOG_INFO, command 5), not the
// travel: rest tracking (fw/src/matrix.c, matrix_track_rest) moves a still
// key's rest after a slow change (down with no limit, up to 10 counts), so
// the travel hides it. KEY_STATS (0xD6 op 0) is read once, for which way a
// reading moves when pressed and how far a full press is. On builds with
// MATRIX_COMMON_MODE the firmware has already taken off a shift that most
// keys share, so only keys that differ from the rest show here.
// Reads only; the one write is the usual Recalibrate, when asked for.
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU General Public License as published by the Free Software
// Foundation, either version 3 of the License, or (at your option) any later
// version. See <https://www.gnu.org/licenses/>.
import { esc } from "./ui208.mjs";
import { countsToUnits } from "./calib.mjs";
import { goneWords } from "./undo.mjs";

export const REST_MS = 5000;
export const SLIDE_MS = 15000;

// GUESSES, not measured on a real desk or a real faulty key. All limits are
// here; that is why every verdict says "looks like".
export const LIMITS = {
  travel: 10,      // travel 0-255 with hands off that names a key (rest tracking's own limit)
  stuckShare: 0.8, // down in this share of the readings: stuck, not a touch
  noisy: 40,       // counts a resting reading may swing before the key is noisy
  moveMin: 15,     // desk: a change under this many counts is never counted
  moveTimes: 3,    // desk: ... nor under this many times the key's own wobble
  touch: 80,       // travel 0-255 while sliding that looks like a finger,
  touchKeys: 2,    // if no more than this many keys moved (a desk moves a group)
};

const at = (sorted, i) => sorted[Math.max(0, Math.min(sorted.length - 1, i))];
const median = (s) => at(s, s.length >> 1);
const sortedNum = (a) => [...a].sort((x, y) => x - y);

// rest, slide: lists of readings, each [{adc, distance, pressed}] per key.
// fw: keyStats() or null. Returns { kind: "fine" | "desk" | "wrong" |
// "touched", keys: per key, wrong, desk, touched: key numbers }
export function analyseDesk(rest, slide, fw, n, limits = LIMITS) {
  const keys = [];
  for (let k = 0; k < n; k++) {
    const f = fw?.[k];
    const known = f && Math.abs(f.rest - f.bottom) >= 100;
    // (the firmware's readings rise as a key goes down)
    const dir = known ? Math.sign(f.bottom - f.rest) : 1, span = known ? Math.abs(f.rest - f.bottom) : 800;
    const s = sortedNum(rest.map((r) => dir * r[k].adc));
    // (one odd reading at either end is left out)
    const lo = at(s, 1), mid = median(s), hi = at(s, s.length - 2), pp = Math.max(0, hi - lo), base = dir * mid;
    const down = rest.filter((r) => r[k].pressed || r[k].distance >= limits.travel).length / Math.max(1, rest.length);
    const stuck = down >= limits.stuckShare;
    const moved = !stuck && (down > 0 || pp >= limits.noisy);
    // Noise swings both ways; a finger leaves the reading mostly at one end
    const touch = moved && pp > 0 && Math.min(hi - mid, mid - lo) < pp / 4;
    const d = sortedNum(slide.map((r) => Math.abs(r[k].adc - base)));
    const toward = sortedNum(slide.map((r) => dir * (r[k].adc - base)));
    const shift = d.length ? at(d, d.length - 2) : 0;
    const limit = Math.max(limits.moveMin, limits.moveTimes * pp);
    keys.push({
      k, pp, shift, limit, stuck, noisy: moved && !touch, touch,
      moved: shift >= limit,
      deep: toward.length > 0 && countsToUnits(Math.max(0, at(toward, toward.length - 2)), span) >= limits.touch,
      pressedSliding: slide.filter((r) => r[k].pressed).length > 1,
    });
  }
  const pick = (f) => keys.filter(f).map((x) => x.k);
  const wrong = pick((x) => x.stuck || x.noisy);
  const changed = keys.filter((x) => !x.stuck && !x.noisy && (x.moved || x.pressedSliding));
  const finger = changed.length <= limits.touchKeys ? changed.filter((x) => x.deep || x.pressedSliding).map((x) => x.k) : [];
  const touched = [...new Set([...pick((x) => x.touch), ...finger])];
  const desk = changed.map((x) => x.k).filter((k) => !touched.includes(k));
  const kind = touched.length ? "touched" : wrong.length ? "wrong" : desk.length ? "desk" : "fine";
  return { kind, keys, wrong, desk, touched };
}

// The verdict in plain words. name(k): a key's name (not escaped)
export function deskWords(r, name) {
  const list = (ks) => (ks.length > 8 ? `${ks.slice(0, 8).map(name).join(", ")} and ${ks.length - 8} more` : ks.map(name).join(", "));
  const these = (ks) => (ks.length > 1 ? "these keys" : "this key");
  if (r.kind === "touched") return [`Looks like a person touched ${these(r.touched)}: ${list(r.touched)}. Try again.`];
  const out = [];
  if (r.wrong.length) out.push(`Looks like ${these(r.wrong)} read${r.wrong.length > 1 ? "" : "s"} wrong even here: ${list(r.wrong)}. Recalibrate, then swap the switch.`);
  if (r.desk.length) out.push(`Looks like your desk moves ${these(r.desk)}: ${list(r.desk)}. Use a thicker mat or another spot.`);
  return out.length ? out : ["Looks fine. No key moved, lying still or sliding."];
}

export function createDeskCheck(ctx, { recalibrated } = {}) {
  const { $ } = ctx;
  const box = $("deskbox"), button = $("deskgo");
  let state = "idle", run = 0, result = null, done = false;
  const name = (k) => ctx.keyName(k);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function picture() {
    if (ctx.page() !== "check" || state === "idle") return;
    ctx.mark(state === "result" ? (k) => {
      const x = result.keys[k];
      if (!x) return {};
      const cls = result.touched.includes(k) ? "part" : result.wrong.includes(k) ? "bad" : result.desk.includes(k) ? "some" : "ok";
      return { cls, title: `${name(k)}: ${cls === "part" ? "touched" : cls === "bad" ? "reads wrong" : cls === "some" ? "moved by the desk" : "fine"}` };
    } : null, "desk");
  }
  function show(next) {
    state = next;
    box.classList.toggle("f8-box", state !== "idle");
    box.classList.toggle("f8-open", state !== "idle");
    if (state === "idle") { box.innerHTML = ""; ctx.mark(null, "desk"); return; }
    if (state === "result") renderResult();
    else {
      box.innerHTML = (state === "rest"
        ? `<p class="f8-step" role="status">1. Take your hands off the keyboard</p><p class="note" style="margin:0">Don't touch it or the desk. The check looks for a key that reads pressed on its own.</p>`
        : `<p class="f8-step" role="status">2. Slide the keyboard slowly over your desk, hands off the keys</p><p class="note" style="margin:0">Hold it by the case and move it across the places it might sit.</p>`)
        + `<div class="bar"><i id="deskbar"></i></div><div class="row"><span id="deskleft" class="note" style="margin:0"></span><span class="spacer"></span><button id="deskcancel">Cancel</button></div>`;
      $("deskcancel").addEventListener("click", cancel);
    }
    picture();
  }

  async function reading() {
    const a = await ctx.kb.analogInfo();
    // (the pretend keyboard's live view presses keys by itself, for show)
    const live = ctx.pretend ? null : await ctx.kb.live();
    return a.slice(0, ctx.N).map((x, k) => ({ adc: x.adc, distance: x.distance, pressed: !!live?.[k]?.pressed }));
  }
  async function collect(my, ms) {
    const rows = [], t0 = performance.now();
    while (performance.now() - t0 < ms || rows.length < 5) {
      rows.push(await reading());
      if (my !== run) return null;
      const f = Math.min(1, (performance.now() - t0) / ms);
      if ($("deskbar")) $("deskbar").style.width = Math.round(f * 100) + "%";
      if ($("deskleft")) $("deskleft").textContent = `${Math.ceil(((1 - f) * ms) / 1000)} s`;
      await sleep(30);
    }
    return rows;
  }

  async function start() {
    if (!ctx.kb) return;
    const my = ++run;
    done = false;
    try {
      show("rest");
      const fw = ctx.v208 ? await ctx.kb.keyStats().catch(() => null) : null;
      const rest = await collect(my, ctx.pretend ? 2000 : REST_MS);
      if (!rest) return;
      show("slide");
      const slide = await collect(my, ctx.pretend ? 4000 : SLIDE_MS);
      if (!slide) return;
      result = { ...analyseDesk(rest, slide, fw, ctx.N), when: new Date() };
      show("result");
      ctx.status(deskWords(result, name).join(" "), result.kind === "fine" ? "ok" : "bad");
    } catch (e) {
      if (my !== run) return;
      show("idle");
      ctx.status(`The key check stopped: ${goneWords(e)}. Nothing was changed.`, "bad");
    }
  }
  function cancel() { run++; show("idle"); ctx.status("Key check cancelled. Nothing was changed."); }

  // Only with hands off: no other key may be down or moving
  async function recalibrate() {
    const my = ++run;
    try {
      const rows = [];
      for (let i = 0; i < 10; i++) { rows.push(await reading()); await sleep(50); }
      if (my !== run) return;
      const busy = analyseDesk(rows, [], null, ctx.N).keys.filter((x) => !result.wrong.includes(x.k) && (x.stuck || x.noisy || x.touch));
      if (busy.length) { ctx.status(`Not recalibrated: ${busy.slice(0, 4).map((x) => name(x.k)).join(", ")} moved. Take your hands off and try again.`, "bad"); return; }
      await ctx.kb.cmd(4);
      if (my !== run) return;
      done = true; renderResult();
      recalibrated?.();
      ctx.status("Recalibrated. Now check again.", "ok");
    } catch (e) { ctx.status(`Not recalibrated: ${goneWords(e)}.`, "bad"); }
  }

  function renderResult() {
    const lines = deskWords(result, name).map((t) => `<p class="f8-step ${result.kind === "fine" ? "ok" : "warn"}">${esc(t)}</p>`).join("");
    const wrong = result.kind === "wrong";
    const legend = result.kind === "fine" ? "" : `<div class="f8-legend">${result.touched.length ? "<span>Yellow: touched</span>" : `${result.wrong.length ? `<span><i class="mk-bad"></i>reads wrong</span>` : ""}${result.desk.length ? `<span><i class="mk-some"></i>moved by the desk</span>` : ""}`}</div>`;
    box.innerHTML = `<div class="f8-head"><div>${lines}</div><button class="small ghost" id="deskclose">Close</button></div>${legend}
      ${result.kind === "touched" ? `<p class="note">If nobody touched it and this comes back, recalibrate, then swap that switch.</p>` : ""}
      ${wrong ? `<p class="note">${done ? "Recalibrated. Run Check my keys afterwards so each key learns its bottom again." : "Recalibrate only with your hands off the keyboard. It also forgets where each key's bottom is."}</p>` : ""}
      <div class="row">${wrong && !done ? `<button class="primary" id="deskrecal">Hands are off: recalibrate</button>` : ""}<button id="deskagain">Check again</button></div>
      <details class="tuck"><summary>How it decides</summary><p class="note">It compares the raw sensor readings, lying still and sliding. The limits are guesses that have not been measured on a real desk, so it says "looks like". Some keyboards already cancel a change that all keys share, and that does not show here.</p></details>`;
    $("deskclose").addEventListener("click", () => show("idle"));
    $("deskagain").addEventListener("click", start);
    $("deskrecal")?.addEventListener("click", recalibrate);
  }

  button?.addEventListener("click", start);

  return {
    // for the saved report (testreport.mjs)
    get report() {
      if (!result) return null;
      const moved = [...result.wrong, ...result.desk, ...result.touched].map((k) => result.keys[k])
        .map((x) => `${name(x.k)}: wobble ${x.pp}, moved ${x.shift} while sliding (limit ${x.limit}) counts${x.stuck ? ", read pressed with hands off" : ""}`);
      return [...deskWords(result, name), ...moved];
    },
    get busy() { return state === "rest" || state === "slide"; },
    // leaving the page stops a run; the result stays
    page(p) { if (p === "check") picture(); else if (state !== "idle") { run++; show("idle"); } },
    connect() { run++; result = null; show("idle"); if (button) button.disabled = !ctx.kb; },
    refresh() { if (button) button.disabled = !ctx.kb; if (!ctx.kb && state !== "idle") { run++; show("idle"); } },
  };
}
