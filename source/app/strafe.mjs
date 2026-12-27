// Counter-strafe practice (Key Print > Practice). The keyboard times every change
// of direction between the keys of a Key Print pair (A/D, W/S): the last one
// comes in the PAIRS reply (protocol.mjs pairs(): lastMs, lastTo). This card
// reads it about every 50 ms while it is on screen and shows each switch:
// how long neither key was down (a gap), or how long both were (both held).
// It only reads: it sends nothing to the game and changes no setting.
import { addStyle, esc } from "./ui208.mjs";
import { pcText } from "./keycode.mjs";

export const POLL_MS = 50;
export const BANDS = [10, 20, 40]; // target: within this many ms either way
export const DEFAULT_BAND = 20;
// More switches than this between two reads can't be real: the recording
// started again (or the page was away), so start counting from here
const MAX_STEP = 50;

// "gap 30 ms" / "both held 12 ms" / "clean switch"
export function describeMs(ms) {
  if (ms > 0) return `gap ${ms} ms`;
  if (ms < 0) return `both held ${-ms} ms`;
  return "clean switch";
}

export function median(xs) {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}
// The middle half of the values: where they usually land
export function middleHalf(xs) {
  const s = [...xs].sort((a, b) => a - b);
  if (!s.length) return [0, 0];
  return [s[Math.floor(0.25 * (s.length - 1))], s[Math.ceil(0.75 * (s.length - 1))]];
}
export const onTarget = (ms, band) => Math.abs(ms) <= band;

// Turns PAIRS reads into switches. feed(pairs) returns the new ones:
// { slot, from, to, ms }. A rise of more than 1 in a pair's count between
// two reads means switches came too close together to read one by one:
// those are counted in missed.
export function strafeTracker() {
  let prev = null;
  const t = {
    missed: 0,
    rebase() { prev = null; },
    feed(pairs) {
      const out = [];
      if (!pairs || !pairs.lastChange) { prev = null; return out; }
      const now = pairs.map((p) => p.changes);
      if (prev) {
        pairs.forEach((p, slot) => {
          const step = (p.changes - prev[slot]) & 0xffff;
          if (!step || step > MAX_STEP) return;
          if (p.lastTo !== p.a && p.lastTo !== p.b) return;
          t.missed += step - 1;
          out.push({ slot, from: p.lastTo === p.a ? p.b : p.a, to: p.lastTo, ms: p.lastMs });
        });
      }
      prev = now;
      return out;
    },
  };
  return t;
}

// The keyboard times switches only while Key Print records. Starts it when
// it isn't (asking first when that clears the last recording's numbers).
// Returns { started } (stop it again with releaseKeyPrint only if started),
// or null when the player said no. Shared with shotdrill.mjs.
export async function holdKeyPrint(ctx, why) {
  const info = await ctx.kb.soulInfo();
  if (info.recording) return { started: false };
  if (info.recordSeconds > 0 && !confirm(`${why} Starting it clears the numbers of your last recording. Go on?`)) return null;
  await ctx.kb.keyPrint(true);
  await ctx.kpInfo?.();
  return { started: true };
}
export async function releaseKeyPrint(ctx, started) {
  if (!started || !ctx.kb) return;
  try { await ctx.kb.keyPrint(false); await ctx.kpInfo?.(); } catch { /* unplugged */ }
}

// Per direction (A to D, D to A, ...) and for the whole session
export function summarize(reps, band) {
  const dirs = new Map();
  for (const r of reps) {
    const key = r.from + ">" + r.to;
    if (!dirs.has(key)) dirs.set(key, { from: r.from, to: r.to, slot: r.slot, ms: [] });
    dirs.get(key).ms.push(r.ms);
  }
  const all = reps.map((r) => r.ms);
  const share = (xs) => (xs.length ? xs.filter((x) => onTarget(x, band)).length / xs.length : 0);
  const rows = [...dirs.values()].sort((a, b) => a.slot - b.slot || a.from - b.from).map((d) => ({
    ...d, count: d.ms.length, last: d.ms[d.ms.length - 1], median: median(d.ms), spread: middleHalf(d.ms), share: share(d.ms),
  }));
  let trend = null;
  if (all.length >= 20) {
    const h = all.length >> 1;
    const first = share(all.slice(0, h)), second = share(all.slice(all.length - h));
    trend = { first, second, change: second - first };
  }
  return { rows, count: all.length, hits: all.filter((x) => onTarget(x, band)).length, median: median(all), trend };
}

addStyle("strafe-card", `
  #strafebox h4 { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
  #strafebox p { margin:4px 0 8px; }
  #strafebox .sfnow { font-size:28px; font-weight:650; margin:10px 0 2px; font-variant-numeric:tabular-nums; }
  #strafebox .sfnow.hit { color:var(--ok, #5fd08a); }
  #strafebox .sfnow.miss { color:var(--warn, #f1c466); }
  #strafebox .sfwho { color:var(--dim, #a3aaba); font-size:13.5px; }
  #strafebox .sfscale { position:relative; height:26px; margin:12px 0 4px; border-radius:6px; background:var(--s3, #1b1f29); border:1px solid var(--line, #2a2f3a); overflow:hidden; }
  #strafebox .sfband { position:absolute; top:0; bottom:0; background:var(--ok-soft, #5fd08a1a); border-left:1px solid var(--ok-line, #5fd08a40); border-right:1px solid var(--ok-line, #5fd08a40); }
  #strafebox .sfzero { position:absolute; top:0; bottom:0; width:1px; background:var(--line-2, #3a4050); }
  #strafebox .sfdot { position:absolute; top:8px; width:8px; height:8px; margin-left:-4px; border-radius:50%; background:var(--warn, #f1c466); opacity:.45; }
  #strafebox .sfdot.hit { background:var(--ok, #5fd08a); }
  #strafebox .sfdot.last { opacity:1; top:5px; width:14px; height:14px; margin-left:-7px; box-shadow:0 0 0 2px var(--s2, #151922); }
  #strafebox .sfends { display:flex; justify-content:space-between; color:var(--faint, #7f889b); font-size:12px; }
  #strafebox table { width:100%; border-collapse:collapse; margin-top:10px; font-size:13.5px; }
  #strafebox th, #strafebox td { text-align:left; padding:5px 8px; border-bottom:1px solid var(--line, #2a2f3a); font-variant-numeric:tabular-nums; }
  #strafebox th { color:var(--dim, #a3aaba); font-weight:500; }
  #strafebox select { width:auto; }
`);

export function createStrafe(ctx) {
  const { $ } = ctx;
  const box = $("strafebox");
  const tracker = strafeTracker();
  let supported = false, running = false, startedKp = false, timer = 0, reps = [], band = DEFAULT_BAND, ticks = 0, away = false;

  const name = (k) => esc(ctx.keyName(k));
  const pct = (x) => Math.round(x * 100) + "%";
  // Where a value sits on the strip: -100 ms (both held) .. +100 ms (gap)
  const RANGE = 100;
  const x = (ms) => ((Math.max(-RANGE, Math.min(RANGE, ms)) + RANGE) / (2 * RANGE)) * 100;

  function tip(s) {
    if (s.count < 8) return "";
    if (s.median > band) return `Most of your switches leave a gap of about ${s.median} ms with neither key down. Press the new key a little sooner, just as you let go of the old one.`;
    if (s.median < -band) return `Most of your switches hold both keys for about ${-s.median} ms. Let go of the old key a little sooner.`;
    return "Your typical switch is on target. Keep it steady.";
  }

  function draw() {
    if (!box) return;
    box.classList.toggle("hidden", !supported);
    if (!supported) { box.innerHTML = ""; return; }
    const s = summarize(reps, band);
    const last = reps[reps.length - 1];
    const recent = reps.slice(-20);
    const trend = !s.trend ? "" : Math.abs(s.trend.change) < 0.1
      ? `About the same all session: ${pct(s.trend.first)} on target in the first half, ${pct(s.trend.second)} in the second.`
      : s.trend.change > 0
        ? `Getting better: ${pct(s.trend.first)} on target in the first half, ${pct(s.trend.second)} in the second.`
        : `Slipping a little: ${pct(s.trend.first)} on target in the first half, ${pct(s.trend.second)} in the second. A short break can help.`;
    // Before the first start: the title, one line and the button
    const started = running || reps.length > 0;
    const open = box.querySelector("details")?.open;
    box.innerHTML = `<h4>Counter-strafe practice${started ? ` <span class="chip ${running ? "ok" : ""}" id="sfchip">${running ? "watching" : "stopped"}</span>` : ""}</h4>
      <p class="note">Switch between ${pcText("A and D")} like in a game and see how clean each switch is.</p>
      <div class="row"><button class="small ${running ? "" : "primary"}" id="sfgo">${running ? "Stop practice" : "Start practice"}</button>
        ${started ? `<button class="small" id="sfclear" ${reps.length ? "" : "disabled"}>Start counting again</button>
        <label style="width:auto;display:inline-flex;gap:8px;align-items:center;font-size:13.5px">Target: within <select id="sfband">${BANDS.map((b) => `<option value="${b}" ${b === band ? "selected" : ""}>${b} ms</option>`).join("")}</select></label>` : ""}</div>
      ${last ? `<div class="sfnow ${onTarget(last.ms, band) ? "hit" : "miss"}" id="sflast">${describeMs(last.ms)}</div>
      <div class="sfwho">${name(last.from)} to ${name(last.to)}: ${onTarget(last.ms, band) ? "on target" : last.ms > 0 ? "press the new key sooner" : "let go of the old key sooner"}</div>`
        : running ? `<p class="note" id="sflast">Waiting for your first switch…</p>` : ""}
      ${started ? `<div class="sfscale" aria-hidden="true"><div class="sfband" style="left:${x(-band)}%;width:${x(band) - x(-band)}%"></div><div class="sfzero" style="left:50%"></div>
        ${recent.map((r, i) => `<i class="sfdot ${onTarget(r.ms, band) ? "hit" : ""} ${i === recent.length - 1 ? "last" : ""}" style="left:${x(r.ms)}%"></i>`).join("")}</div>
      <div class="sfends"><span>both held 100 ms</span><span>target: within ${band} ms either way</span><span>gap 100 ms</span></div>` : ""}
      ${s.count ? `<p class="note" id="sfsum"><b>${s.count}</b> switch${s.count === 1 ? "" : "es"}, <b>${s.hits}</b> on target (${pct(s.hits / s.count)}). Typical: ${describeMs(s.median)}.${tracker.missed ? ` ${tracker.missed} came too close together to show one by one.` : ""}</p>
      ${trend ? `<p class="note" id="sftrend">${trend}</p>` : ""}${tip(s) ? `<p class="note" id="sftip">${tip(s)}</p>` : ""}
      <table id="sftable"><thead><tr><th>Switch</th><th>Times</th><th>Last one</th><th>Typical</th><th>Usually between</th><th>On target</th></tr></thead><tbody>
      ${s.rows.map((r) => `<tr><td>${name(r.from)} to ${name(r.to)}</td><td>${r.count}</td><td>${describeMs(r.last)}</td><td>${describeMs(r.median)}</td><td>${r.spread[0] === r.spread[1] ? describeMs(r.spread[0]) : `${describeMs(r.spread[0])} and ${describeMs(r.spread[1])}`}</td><td>${pct(r.share)}</td></tr>`).join("")}
      </tbody></table>` : ""}
      <details class="tuck"><summary>What this measures</summary>
        <p class="note">It only watches: it presses nothing and changes no setting. Hold ${pcText("A")}, then switch to D, then back to ${pcText("A")}; ${pcText("W and S")} work the same way. Every switch shows how long <b>neither</b> key was down (a gap), or how long <b>both</b> were down. The aim is a quick, clean switch: within ${band} ms either way. A switch counts when the other key goes down within a quarter of a second.</p>
        <p class="note">The keyboard itself times each switch, to the millisecond, while Key Print records. It times your fingers, not how fast you stop in the game: the game only looks at your keys about 64 times a second. If SOCD is on for these keys, the game never sees both keys held, because the keyboard lets one go for you. The ${band} ms target is a sensible aim, not a number taken from the game.</p></details>`;
    if (open) box.querySelector("details").open = true;
    $("sfgo").addEventListener("click", () => (running ? stop(true) : start()));
    $("sfclear")?.addEventListener("click", () => { reps = []; tracker.missed = 0; draw(); });
    $("sfband")?.addEventListener("change", (e) => { band = +e.target.value; draw(); });
  }

  async function start() {
    if (!ctx.kb) return;
    try {
      const kp = await holdKeyPrint(ctx, "Practice needs Key Print to record.");
      if (!kp) return;
      startedKp = kp.started;
      running = true; ticks = 0; away = false;
      tracker.rebase();
      ctx.status(pcText(startedKp ? "Practice is on: Key Print is recording. Switch between A and D." : "Practice is on. Switch between A and D."), "ok");
      draw();
      poll();
    } catch (err) { ctx.status(err.message, "bad"); }
  }

  async function stop(byHand) {
    clearTimeout(timer);
    const was = running;
    running = false;
    if (was) await releaseKeyPrint(ctx, startedKp);
    startedKp = false;
    if (byHand && was) ctx.status("Practice stopped.", "ok");
    draw();
  }

  async function poll() {
    if (!running) return;
    if (!ctx.kb) { stop(false); return; }
    // Only while the card is on screen; after a break, count from there on
    if (!box.offsetParent) { away = true; timer = setTimeout(poll, 250); return; }
    if (away) { away = false; tracker.rebase(); }
    try {
      // Every second or so: still recording? (Stop on the Key Print bar)
      if (++ticks % 20 === 0) {
        const info = await ctx.kb.soulInfo();
        if (!info.recording) {
          startedKp = false;
          await stop(false);
          ctx.status("Key Print stopped recording, so practice stopped too.");
          return;
        }
      }
      const fresh = tracker.feed(await ctx.kb.pairs());
      if (!running) return;
      if (fresh.length) { reps.push(...fresh); if (reps.length > 2000) reps = reps.slice(-2000); draw(); }
    } catch (err) { await stop(false); ctx.status(err.message, "bad"); return; }
    timer = setTimeout(poll, POLL_MS);
  }

  async function connect() {
    clearTimeout(timer);
    running = false; startedKp = false; reps = []; tracker.missed = 0; tracker.rebase();
    supported = false;
    if (ctx.kb) { try { supported = !!(await ctx.kb.pairs()).lastChange; } catch { supported = false; } }
    draw();
  }
  return { connect, refresh() {}, stop, get running() { return running; }, get reps() { return reps; } };
}
