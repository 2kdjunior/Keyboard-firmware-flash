// Stop-and-Shoot practice (Key Print > Practice, next to counter-strafe practice).
// Strafe with A and D, click the pad to shoot: the card works out about how
// fast you were still moving at the click (a model of flat-ground CS2
// movement) and says "too early", "good", "over-tapped" or "accurate, but you
// waited". Valorant gets the times only. The keys are the ones this window
// receives, so they are what a game would get after the keyboard's
// actuation, Rapid Trigger and SOCD. When the keyboard times switches itself
// (PAIRS, strafe.mjs), the card also shows its own timing of the switch
// before each shot. It reads only: it sends nothing and hooks nothing
// outside this window.
//
// Not new: free web trainers (jumpthrow.gg, xbitlabs) do the same. It is here
// so it sits next to the keyboard's own switch timing.
import { addStyle, esc } from "./ui208.mjs";
import { pcText } from "./keycode.mjs";
import { POLL_MS, strafeTracker, describeMs, median, holdKeyPrint, releaseKeyPrint } from "./strafe.mjs";

// CS2 movement on flat ground (sv_friction 5.2, sv_stopspeed 80,
// sv_accelerate 5.5); a shot is accurate at or under 34% of the weapon's
// top speed (the line Leetify uses for counter-strafing)
export const CS2 = { friction: 5.2, stopSpeed: 80, accelerate: 5.5, accurate: 0.34 };
export const GUNS = [
  { id: "ak", name: "CS2, AK-47", max: 215 },
  { id: "m4", name: "CS2, M4", max: 225 },
  { id: "val", name: "Valorant (times only)", max: 0 },
];
// "good" up to this long after becoming accurate; longer is "accurate, but
// you waited". Our own choice, not a number from the game.
export const WAIT_OK = 100;
const TRACE_MS = 1500; // speed kept for the curve
const LONG_MS = 3000; // after this long without a key change, speed has settled
// A key pressed this long after a stop starts a new strafe, not a counter-strafe
// (the keyboard's own switch timing uses the same quarter second)
export const COUNTER_MS = 250;

// One 1 ms step: friction, then acceleration toward the wished direction
// (wish: D minus A, so -1, 0 or +1). v in units a second, sign = direction.
export function step(v, wish, max, dt = 0.001) {
  const s = Math.abs(v);
  if (s > 0) {
    const ns = Math.max(0, s - Math.max(s, CS2.stopSpeed) * CS2.friction * dt);
    v = v < 0 ? -ns : ns;
  }
  if (wish) {
    const add = max - v * wish;
    if (add > 0) v += wish * Math.min(CS2.accelerate * max * dt, add);
  }
  return v;
}

// The movement model fed with key changes and clicks, all on one clock (ms).
// key(t, "A"|"D", down), shot(t) -> a result or null (not a rep), blur(t).
// A rep starts when you stop moving one way (let go, press the other key, or
// hold both) while faster than the accurate line; one shot is judged per rep,
// and a movement key pressed more than COUNTER_MS after the stop ends it.
export function shotModel(max) {
  const line = CS2.accurate * max;
  const held = { A: false, D: false };
  const wish = () => (held.D ? 1 : 0) - (held.A ? 1 : 0);
  let t = null, v = 0, rep = null, trace = [];
  const m = {
    max, line,
    get v() { return v; }, get t() { return t; }, get rep() { return rep; }, get trace() { return trace; },
    get held() { return { ...held }; },
    // Move the clock on to `to` in whole ms
    advance(to) {
      if (t == null) { t = to; return; }
      let n = Math.floor(to - t);
      if (n <= 0) return;
      const w = wish();
      for (let i = 0; i < Math.min(n, LONG_MS); i++) {
        v = step(v, w, max);
        t += 1;
        if (rep && rep.accurateAt == null && Math.abs(v) <= line) rep.accurateAt = t;
        trace.push(t, v);
      }
      // Long since the last change: settled (standing still or full speed)
      if (n > LONG_MS) { t += n - LONG_MS; v = w * max; trace = []; }
      if (trace.length > 2 * TRACE_MS) trace = trace.slice(trace.length - 2 * TRACE_MS);
    },
    key(at, k, down) {
      m.advance(at);
      if (!(k in held) || held[k] === !!down) return; // repeats change nothing
      const before = wish();
      held[k] = !!down;
      const after = wish();
      if (down && rep && t - rep.at > COUNTER_MS) rep = null;
      // Stopped moving one way while still fast: a rep starts
      if (before && after !== before && Math.abs(v) > line && Math.sign(v) === before) {
        rep = { dir: before, at: t, accurateAt: null, judged: false };
      }
    },
    // The window lost focus: no key is held any more, and no rep comes of it
    blur(at) {
      m.advance(at);
      held.A = held.D = false;
      rep = null;
    },
    shot(at) {
      m.advance(at);
      if (!rep || rep.judged) return null;
      rep.judged = true;
      const fast = Math.abs(v) > line;
      const verdict = !fast ? (t - rep.accurateAt <= WAIT_OK ? "good" : "waited")
        : Math.sign(v) === rep.dir ? "early" : "over";
      const from = rep.at - 200;
      const curve = [];
      for (let i = 0; i < trace.length; i += 2) if (trace[i] >= from) curve.push([trace[i] - rep.at, trace[i + 1] / max]);
      return {
        verdict, accurate: !fast, speed: Math.abs(v) / max, v, dir: rep.dir,
        stopAt: rep.at, at: t, stopToShot: Math.round(t - rep.at),
        accurateAfter: rep.accurateAt == null ? null : Math.round(rep.accurateAt - rep.at),
        wait: fast ? null : Math.round(t - rep.accurateAt), curve,
      };
    },
  };
  return m;
}

// From full speed one way: ms until accurate if you press the other key at
// once (counter) or only let go
export function msToAccurate(max, counter) {
  const m = shotModel(max);
  m.key(0, "A", true); m.advance(LONG_MS + 1000);
  const t0 = m.t;
  m.key(t0, "A", false);
  if (counter) m.key(t0, "D", true);
  for (let i = 0; i < 1000 && m.rep.accurateAt == null; i++) m.advance(m.t + 1);
  return m.rep.accurateAt - t0;
}

export const WORDS = { early: "too early", good: "good", over: "over-tapped", waited: "accurate, but you waited" };

export function sessionOf(shots) {
  const cs = shots.filter((s) => s.verdict);
  const acc = cs.filter((s) => s.accurate);
  const count = (v) => cs.filter((s) => s.verdict === v).length;
  return {
    shots: shots.length, judged: cs.length, accurate: acc.length,
    share: cs.length ? acc.length / cs.length : 0,
    wait: acc.length ? median(acc.map((s) => s.wait)) : null,
    stopToShot: shots.length ? median(shots.map((s) => s.stopToShot)) : null,
    early: count("early"), over: count("over"), waited: count("waited"),
  };
}

addStyle("shot-card", `
  #shotbox h4 { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
  #shotbox p { margin:4px 0 8px; }
  #shotbox select { width:auto; }
  #shotbox .shpad { display:flex; align-items:center; justify-content:center; height:150px; margin:12px 0; border-radius:10px; border:1px dashed var(--line-2, #3a4050);
    background:var(--s3, #1b1f29); color:var(--dim, #a3aaba); font-size:15px; user-select:none; cursor:crosshair; touch-action:none; }
  #shotbox .shpad.on { border-style:solid; border-color:var(--ok-line, #5fd08a40); color:var(--text, #e6e9ef); }
  #shotbox .shpad.off { opacity:.55; cursor:default; }
  #shotbox .shnow { font-size:28px; font-weight:650; margin:10px 0 2px; }
  #shotbox .shnow.hit { color:var(--ok, #5fd08a); }
  #shotbox .shnow.miss { color:var(--warn, #f1c466); }
  #shotbox .shwho { color:var(--dim, #a3aaba); font-size:13.5px; font-variant-numeric:tabular-nums; }
  #shotbox svg { width:100%; height:auto; max-height:150px; display:block; margin:10px 0 2px; }
`);

export function createShotDrill(ctx) {
  const { $ } = ctx;
  const box = $("shotbox");
  const tracker = strafeTracker();
  let running = false, gun = GUNS[0], model = shotModel(gun.max), shots = [], began = false, note = "";
  let kbOk = false, kbOn = false, startedKp = false, timer = 0, ticks = 0, lastKb = null;
  const pct = (x) => Math.round(x * 100) + "%";
  const val = () => gun.max === 0;
  const keyOf = (dir) => (dir < 0 ? "A" : "D");
  // the key a keyboard's key is to the game, whatever the PC calls it (keycodes 2 and 5)
  const does = (k) => ({ 2: "A", 5: "D" })[(ctx.keymap?.[0] || ctx.BOARD.defaultKeymap[0])[k]] || "";

  // Keys and clicks: the clock is read first, so all three share it
  function onKey(e) {
    const now = performance.now();
    if (e.repeat || (e.code !== "KeyA" && e.code !== "KeyD")) return;
    model.key(now, e.code === "KeyA" ? "A" : "D", e.type === "keydown");
  }
  function onBlur() { model.blur(performance.now()); }
  function onShoot(e) {
    const now = performance.now();
    if (e.button !== 0 || !running) return;
    e.preventDefault();
    const r = model.shot(now);
    if (!r) {
      note = model.rep?.judged ? "Not counted: one shot counts for each stop. Strafe and stop again, then shoot."
        : model.held.A || model.held.D ? "Not counted: you were still moving the same way. Stop first (let go, or tap the other key), then shoot."
          : pcText("Not counted: strafe first. Hold A or D, stop, then shoot.");
      draw();
      return;
    }
    note = "";
    if (lastKb && lastKb.got >= r.stopAt - 30 && lastKb.to === keyOf(-r.dir)) r.kb = lastKb;
    shots.push(r);
    if (shots.length > 1000) shots = shots.slice(-1000);
    draw();
  }

  // The keyboard's own timing of the switch (PAIRS, while Key Print records)
  function heard(fresh) {
    const now = performance.now();
    for (const s of fresh) {
      const from = does(s.from), to = does(s.to);
      if (!((from === "A" && to === "D") || (from === "D" && to === "A"))) continue;
      lastKb = { from, to, ms: s.ms, got: now };
      // The reply can come in just after the shot
      const last = shots[shots.length - 1];
      if (last && !last.kb && now - last.at < 600 && last.stopAt <= now && to === keyOf(-last.dir)) { last.kb = lastKb; draw(); }
    }
  }

  // An SOCD pair on A and D: CS2 bans it
  function socdLine() {
    const pair = (ctx.socdAll || []).find((x) => [does(x.a), does(x.b)].sort().join() === "A,D");
    return pair ? `<p class="note warn" id="shsocd">SOCD is set on ${pcText("A and D")}. CS2 bans it (it kicks for it). Take it off on Game keys, SOCD, or play CS2 on a profile without it.</p>` : "";
  }

  function curve(r) {
    const W = 800, H = 110, end = Math.max(r.stopToShot + 60, 300), x = (ms) => ((ms + 200) / (end + 200)) * W, y = (f) => H / 2 - f * (H / 2 - 6);
    const pts = r.curve.filter((_, i) => i % 3 === 0 || i === r.curve.length - 1).map(([ms, f]) => `${x(ms).toFixed(1)},${y(f).toFixed(1)}`).join(" ");
    const sx = x(r.stopToShot), sy = y(r.v / gun.max);
    return `<svg viewBox="0 0 ${W} ${H}" id="shcurve" role="img" aria-label="Your speed around the shot">
      <rect x="0" y="${y(CS2.accurate)}" width="${W}" height="${y(-CS2.accurate) - y(CS2.accurate)}" fill="#5fd08a1a"/>
      <line x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}" stroke="#3a4050"/>
      <line x1="${x(0)}" x2="${x(0)}" y1="0" y2="${H}" stroke="#7f889b" stroke-dasharray="3 3"/>
      <text x="${x(0) + 4}" y="11" fill="#9aa3b2" font-size="11">stop</text>
      <text x="4" y="${y(CS2.accurate) + 12}" fill="#5fd08a" font-size="10">accurate</text>
      <polyline points="${pts}" fill="none" stroke="#56c8f5" stroke-width="2"/>
      <line x1="${sx}" x2="${sx}" y1="0" y2="${H}" stroke="${r.accurate ? "#5fd08a" : "#f1c466"}"/>
      <circle cx="${sx}" cy="${sy}" r="5" fill="${r.accurate ? "#5fd08a" : "#f1c466"}"/>
      <text x="${Math.min(sx + 6, W - 30)}" y="${H - 4}" fill="#9aa3b2" font-size="11">shot</text></svg>`;
  }

  function tip(s) {
    if (s.judged < 8 || val()) return "";
    const top = Math.max(s.early, s.over, s.waited);
    if (top < s.judged / 3) return s.share >= 0.7 ? "Most of your shots are accurate. Keep it steady." : "";
    if (top === s.early) return "Most misses come too early: you are still sliding. Give the stop a moment longer before you click.";
    if (top === s.over) return "Most misses are over-taps: you hold the other key too long and start moving the other way. Tap it, then let go.";
    return "You are accurate but slow: you wait after you have stopped. Click as soon as you stop.";
  }

  function draw() {
    if (!box) return;
    box.classList.toggle("hidden", !ctx.kb);
    if (!ctx.kb) { box.innerHTML = ""; return; }
    const last = shots[shots.length - 1];
    const s = sessionOf(shots);
    const fast = msToAccurate(gun.max || 215, true), slow = msToAccurate(gun.max || 215, false);
    const lastHtml = !last ? running ? `<p class="note" id="shlast">Hold ${pcText("A or D")}, stop, then click the pad.</p>` : ""
      : val() ? `<div class="shnow" id="shlast">${last.stopToShot} ms</div><div class="shwho" id="shwho">from letting go of ${pcText(keyOf(last.dir))} (or pressing ${pcText(keyOf(-last.dir))}) to your click</div>`
        : `<div class="shnow ${last.accurate ? "hit" : "miss"}" id="shlast">${WORDS[last.verdict]}</div>
          <div class="shwho" id="shwho">About ${pct(last.speed)} of full speed at the click${last.accurate ? `; accurate is ${pct(CS2.accurate)} or less. You waited ${last.wait} ms after becoming accurate.`
            : last.verdict === "early" ? `, still sliding ${last.dir < 0 ? "left" : "right"}. Accurate is ${pct(CS2.accurate)} or less.` : `, now moving ${last.dir < 0 ? "right" : "left"}: you held ${pcText(keyOf(-last.dir))} too long.`}
          Shot ${last.stopToShot} ms after the stop.</div>`;
    const kbHtml = last?.kb ? `<div class="shwho" id="shkb">The keyboard timed that switch: ${pcText(last.kb.from)} to ${pcText(last.kb.to)}, ${describeMs(last.kb.ms)}.</div>` : "";
    // Before the first start: the title, one line and the button
    const started = running || began;
    const open = box.querySelector("details")?.open;
    box.innerHTML = `<h4>Stop-and-Shoot practice${started ? ` <span class="chip ${running ? "ok" : ""}" id="shchip">${running ? "on" : "stopped"}</span>` : ""}</h4>
      <p class="note">${val() ? "Strafe, stop and click the pad: it shows how long after your stop you clicked." : "Strafe, stop and click the pad: it says if you were still moving too fast to hit."}</p>
      ${socdLine()}
      <div class="row"><button class="small ${running ? "" : "primary"}" id="sdgo">${running ? "Stop" : "Start"}</button>
        ${started ? `<button class="small" id="shclear" ${shots.length ? "" : "disabled"}>Start counting again</button>
        <label style="width:auto;display:inline-flex;gap:8px;align-items:center;font-size:13.5px">Game: <select id="shgun">${GUNS.map((g) => `<option value="${g.id}" ${g === gun ? "selected" : ""}>${g.name}${g.max ? ` (top speed ${g.max})` : ""}</option>`).join("")}</select></label>` : ""}</div>
      ${running ? `<div class="shpad on" id="shpad">Shoot here (left click)</div>` : ""}
      ${note ? `<p class="note" id="shnote">${note}</p>` : ""}
      ${lastHtml}${kbHtml}
      ${last && !val() ? curve(last) : ""}
      ${s.shots ? `<p class="note" id="shsum">${val() ? `<b>${s.shots}</b> shot${s.shots === 1 ? "" : "s"}. Typical time from stop to shot: ${s.stopToShot} ms.`
        : `<b>${s.shots}</b> shot${s.shots === 1 ? "" : "s"}, <b>${pct(s.share)}</b> accurate.${s.wait != null ? ` Typical wait after becoming accurate: ${s.wait} ms.` : ""}`}</p>` : ""}
      ${tip(s) ? `<p class="note" id="shtip">${tip(s)}</p>` : ""}
      ${running && !kbOn && kbOk ? `<p class="note">The keyboard's own switch timing is off: Key Print is not recording.</p>` : ""}
      <details class="tuck"><summary>What this measures</summary>
        <p class="note" id="shmodel">${val() ? "Practice only: it presses nothing. Times only: Valorant's movement numbers are not reliable enough here for a speed verdict. For how accurate a shot was, use Valorant's own shooting error graph in the Range."
          : "Practice only: it presses nothing. A model of flat-ground CS2 movement, good to about 10 ms. It says about how fast you were still moving when you clicked: <b>too early</b> (still sliding), <b>good</b>, <b>over-tapped</b> (moving the other way), or <b>accurate, but you waited</b>."}</p>
        <p class="note">This window gets ${pcText("A, D")} and your click on one clock, the same keys a game would get after the keyboard's actuation, Rapid Trigger and SOCD. From them it works out your speed in flat-ground CS2, a millisecond at a time. The speed is a model, so take it as "about". From full speed, pressing the other key at once makes you accurate in about ${fast} ms; only letting go takes about ${slow} ms. "Good" means you clicked within ${WAIT_OK} ms of becoming accurate: that is our aim, not a number from the game. ${kbOk ? "While Key Print records, the keyboard also times each A/D switch itself (gap or both held), shown under the shot." : ""}</p>
        <p class="note">Free web trainers do the same thing; it is here so it sits next to the keyboard's own switch timing. It reads only: it sends nothing to a game, changes no setting and listens to nothing outside this window.</p></details>`;
    if (open) box.querySelector("details").open = true;
    $("sdgo").addEventListener("click", () => (running ? stop(true) : start()));
    $("shclear")?.addEventListener("click", () => { shots = []; note = ""; began = running; draw(); });
    $("shgun")?.addEventListener("change", (e) => {
      gun = GUNS.find((g) => g.id === e.target.value) || GUNS[0];
      model = shotModel(gun.max || 215); shots = []; note = ""; draw();
    });
    $("shpad")?.addEventListener("pointerdown", onShoot);
  }

  function listen(on) {
    const f = on ? "addEventListener" : "removeEventListener";
    window[f]("keydown", onKey); window[f]("keyup", onKey); window[f]("blur", onBlur);
  }

  async function start() {
    if (!ctx.kb || running) return;
    kbOn = false; startedKp = false;
    if (kbOk) {
      try {
        const kp = await holdKeyPrint(ctx, "The keyboard's own switch timing needs Key Print to record.");
        if (kp) { kbOn = true; startedKp = kp.started; }
      } catch (err) { ctx.status(err.message, "bad"); }
    }
    model = shotModel(gun.max || 215); note = ""; lastKb = null; ticks = 0;
    running = began = true;
    listen(true);
    tracker.rebase();
    ctx.status(pcText("Stop-and-Shoot practice is on. Strafe with A and D, stop, and click the pad."), "ok");
    draw();
    if (kbOn) poll();
  }

  async function stop(byHand) {
    clearTimeout(timer);
    const was = running;
    running = false; kbOn = false;
    listen(false);
    if (was) await releaseKeyPrint(ctx, startedKp);
    startedKp = false;
    if (byHand && was) ctx.status("Stop-and-Shoot practice stopped.", "ok");
    if (was) draw();
  }

  async function poll() {
    if (!running || !kbOn) return;
    if (!ctx.kb) { stop(false); return; }
    try {
      if (++ticks % 20 === 0 && !(await ctx.kb.soulInfo()).recording) {
        startedKp = false; kbOn = false; draw(); return; // stopped on the Key Print bar
      }
      const fresh = tracker.feed(await ctx.kb.pairs());
      if (!running) return;
      heard(fresh);
    } catch { kbOn = false; draw(); return; }
    timer = setTimeout(poll, POLL_MS);
  }

  async function connect() {
    await stop(false);
    shots = []; note = ""; lastKb = null; began = false;
    kbOk = false;
    if (ctx.kb) { try { kbOk = !!(await ctx.kb.pairs()).lastChange; } catch { kbOk = false; } }
    draw();
  }
  return {
    connect, stop, refresh() { if (!running) draw(); },
    get running() { return running; }, get shots() { return shots; },
  };
}
