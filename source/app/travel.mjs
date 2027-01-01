// Travel graph on Test > Watch keys: how deep each picked key is over the
// last few seconds, with the lines where it fires, and marks for brushes
// (a shallow dip that did not fire), near misses (went most of the way and
// stopped) and light presses that fired. "Make this key stricter" (2.08)
// tells the keyboard that key's early press was a misclick.
//
// ctx: see the 2.08 block in index.html. feed(live) is called by the live
// view with every reading (kb.live()).
import { esc, addStyle, needs208 } from "./ui208.mjs";

const WINDOW_MS = 6000, MAX_KEYS = 4;
const STROKE_START = 4, STROKE_END = 2, BRUSH_MIN = 5;

addStyle("f8-travel", `
  /* two graphs side by side, one under the other in a narrow window */
  #tgplots { display:grid; grid-template-columns:repeat(auto-fit, minmax(min(100%, max(360px, 40%)), 1fr)); gap:10px 24px; margin-top:10px; }
  #travelbox .tg-key { min-width:0; }
  #travelbox .tg-head { display:flex; align-items:center; gap:10px; font-size:12px; color:var(--dim, #9aa3b2); }
  #travelbox .tg-hint { margin:0 160px 10px 0; min-height:28px; display:flex; align-items:center; }
  #travelbox .tg-counts { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  #travelbox .tg-head button { white-space:nowrap; flex:none; }
  #travelbox .tg-head b { color:var(--text, #e8eaf0); font-size:15px; }
  #travelbox canvas { width:100%; height:clamp(72px, 9.6vh, 170px); display:block; margin-top:6px; border-radius:6px; background:var(--side); }
  #travelbox .tg-legend { display:flex; gap:14px; flex-wrap:wrap; font-size:12px; color:var(--dim, #9aa3b2); }
  #travelbox .tg-legend i { display:inline-block; width:14px; height:3px; border-radius:2px; vertical-align:3px; margin-right:5px; }
  #travelbox .tg-legend s { display:inline-block; width:8px; height:8px; margin-right:5px; text-decoration:none; vertical-align:0; }
`);

export function createTravelGraph(ctx) {
  const { $ } = ctx;
  const box = $("travelbox");
  const hist = new Map(); // key -> [{t, d, p, i}]
  const strokes = new Map(); // key -> {on, peak, fired, tPeak}
  const marks = new Map(); // key -> [{t, kind, peak}]
  const counts = new Map(); // key -> {brush, near, early}
  let shown = "", pickedN = 0, zoom = "full", raf = 0, lastT = 0;

  const pickedKeys = () => [...ctx.sel].filter((k) => k < ctx.N);
  const keysShown = () => {
    const s = pickedKeys().sort((a, b) => a - b).slice(0, MAX_KEYS);
    return s.length ? s : ctx.BOARD.pairs.flat().filter((k) => k < ctx.N);
  };
  // The first four keys can stay the same while a fifth is added or taken off:
  // the "Showing 4 of N" line still has to follow the selection
  const stale = () => keysShown().join() !== shown || pickedKeys().length !== pickedN;
  const units = (mmv) => ctx.toUnits(mmv, ctx.travelUm);
  const mmOf = (u) => ctx.toMm(u, ctx.travelUm).toFixed(2);

  // Where key k fires: [{u, label, kind}]
  function lines(k) {
    const a = ctx.act[k], s = ctx.soul[k];
    if (!a || !s) return [];
    if (ctx.lowestOn()) {
      const firm = ctx.lpSlow(k);   // (what it learned: from Soul 2.10 not held to the key's own actuation point)
      return [{ u: ctx.lpPoint(k), label: "on purpose", kind: "fast" }, { u: firm, label: "slow press", kind: "firm" }];
    }
    if (s.ultra) return [{ u: ctx.ultraPoint, label: "fast press", kind: "fast" }, { u: a.point, label: "slow press", kind: "firm" }];
    if (s.intent) return [{ u: s.itPoint, label: "fast press", kind: "fast" }, { u: a.point, label: "slow press", kind: "firm" }];
    return [{ u: a.point, label: "fires", kind: "act" }];
  }
  // A stroke that did not fire counts as a near miss from this depth
  const nearFrom = (k) => Math.round(Math.max(...lines(k).map((l) => l.u), 1) * 0.7);

  function build() {
    const keys = keysShown();
    shown = keys.join();
    pickedN = pickedKeys().length;
    const new208 = ctx.v208;
    const extra = pickedN - keys.length;
    box.innerHTML = `<p class="note tg-hint">How deep each key goes, and where it fires. Click up to ${MAX_KEYS} keys on the picture to see those.${extra > 0 ? ` Showing ${keys.length} of ${keys.length + extra} picked keys.` : ""}</p>
      <div class="row" style="margin:0"><span class="seg" id="tgzoom" role="group" aria-label="How much of the key to show"><button data-tgz="full" aria-pressed="${zoom === "full"}">Whole key</button><button data-tgz="top" aria-pressed="${zoom === "top"}">Top 1 mm</button></span>
        <span class="tg-legend"><span><i style="background:var(--ok, #5fd08a)"></i>fast press / on purpose</span><span><i style="background:var(--warn, #f1c466)"></i>slow press / fires</span>
        <span><s style="background:#8b93a5;border-radius:50%"></s>brush</span><span><s style="background:var(--warn, #f1c466);clip-path:polygon(50% 0,100% 100%,0 100%)"></s>near miss</span>
        <span><s style="background:var(--intent, #b48cff);transform:rotate(45deg)"></s>light press that fired</span></span></div>
      <div id="tgplots">${keys.map((k) => `<div class="tg-key" data-tgk="${k}"><div class="tg-head"><b>${esc(ctx.keyName(k))}</b><span class="tg-counts" data-tgc="${k}"></span><span class="spacer"></span>
        ${new208 ? `<button class="small ghost" data-tgstrict="${k}" title="Tell the keyboard this key's early press was a mistake: it needs a firmer or faster press from now on">Make this key stricter</button>` : ""}</div>
        <canvas data-tgcv="${k}" aria-label="Travel of ${esc(ctx.keyName(k))} over time"></canvas></div>`).join("")}</div>
      ${new208 ? "" : needs208("Make this key stricter")}
      <details class="tuck" style="margin:12px 0 0"><summary>What the marks mean</summary><p class="note">The graph shows the last 6 seconds; the dashed lines are where the key fires. A <b>brush</b> is a shallow dip that did not fire: a finger resting on or grazing the key. A <b>near miss</b> went most of the way to the line and stopped: if you meant to press, the line could be a little shallower. A <b>light press that fired</b> fired without going deep: if you did not mean it, press <i>Make this key stricter</i> (or the MISCLICK key on your keymap) and that key needs a firmer press from then on. That works with Lowest point mode on.</p></details>`;
    box.querySelectorAll("[data-tgz]").forEach((b) => b.addEventListener("click", () => { zoom = b.dataset.tgz; build(); draw(); }));
    box.querySelectorAll("[data-tgstrict]").forEach((b) => b.addEventListener("click", () => stricter(+b.dataset.tgstrict, b)));
    paintCounts();
  }

  async function stricter(k, b) {
    if (!ctx.kb) return;
    try {
      const got = await ctx.kb.misclick(k);
      if (got === null) return ctx.status(`${ctx.keyName(k)}: nothing to change.`);
      await ctx.loadProfile();
      ctx.status(`${ctx.keyName(got)} is a little stricter now: an early press needs to be firmer or faster.${ctx.lowestOn() ? "" : " This counts once Lowest point mode is on (Key Print, Lowest point mode)."}`, "ok");
      b.textContent = "Made stricter";
      setTimeout(() => { b.textContent = "Make this key stricter"; }, 2500);
    } catch (e) { ctx.status(e.message, "bad"); }
  }

  function paintCounts() {
    for (const el of box.querySelectorAll("[data-tgc]")) {
      const c = counts.get(+el.dataset.tgc) || { brush: 0, near: 0, early: 0 };
      el.textContent = `${c.brush} brush${c.brush === 1 ? "" : "es"} · ${c.near} near miss${c.near === 1 ? "" : "es"} · ${c.early} light press${c.early === 1 ? "" : "es"}`;
    }
  }

  function mark(k, kind, t, peak) {
    if (!marks.has(k)) marks.set(k, []);
    marks.get(k).push({ t, kind, peak });
    const c = counts.get(k) || { brush: 0, near: 0, early: 0 };
    c[kind]++;
    counts.set(k, c);
  }

  // One reading of every key
  function feed(live) {
    const t = performance.now();
    lastT = t;
    if (stale()) build();
    live.forEach((s, k) => {
      if (!hist.has(k)) hist.set(k, []);
      const h = hist.get(k);
      h.push({ t, d: s.travel, p: s.pressed, i: s.byIntent });
      while (h.length && t - h[0].t > WINDOW_MS + 500) h.shift();
      const st = strokes.get(k) || { on: false, peak: 0, fired: false, tPeak: t };
      if (!st.on && s.travel >= STROKE_START) Object.assign(st, { on: true, peak: 0, fired: false });
      if (st.on) {
        if (s.travel > st.peak) { st.peak = s.travel; st.tPeak = t; }
        st.fired ||= s.pressed;
        if (s.travel <= STROKE_END) {
          st.on = false;
          const firm = ctx.act[k]?.point ?? 255;
          if (!st.fired && st.peak >= nearFrom(k)) mark(k, "near", st.tPeak, st.peak);
          else if (!st.fired && st.peak >= BRUSH_MIN) mark(k, "brush", st.tPeak, st.peak);
          else if (st.fired && st.peak < firm * 0.35) mark(k, "early", st.tPeak, st.peak);
        }
      }
      strokes.set(k, st);
      const m = marks.get(k);
      while (m && m.length && t - m[0].t > WINDOW_MS) m.shift();
    });
    paintCounts();
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); });
  }

  function draw() {
    const now = lastT || performance.now();
    const css = getComputedStyle(document.body);
    const col = (v, d) => css.getPropertyValue(v).trim() || d;
    const C = { ok: col("--ok", "#5fd08a"), warn: col("--warn", "#f1c466"), accent: col("--accent", "#7c9cff"), intent: col("--intent", "#b48cff"),
      dim: col("--dim", "#9aa3b2"), line: col("--line", "#2a2f3a") };
    for (const cv of box.querySelectorAll("canvas[data-tgcv]")) {
      const k = +cv.dataset.tgcv, dpr = window.devicePixelRatio || 1;
      const W = cv.clientWidth, H = cv.clientHeight;
      if (!W) continue;
      if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
      const g = cv.getContext("2d");
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, H);
      const maxU = zoom === "top" ? Math.max(units(1.0), 8) : 255;
      const padL = 62, padR = 8, padT = 6, padB = 6;
      const yOf = (u) => padT + (Math.min(u, maxU) / maxU) * (H - padT - padB);
      const xOf = (t) => padL + (1 - (now - t) / WINDOW_MS) * (W - padL - padR);
      // depth grid in mm
      g.font = "11px system-ui, sans-serif"; g.textBaseline = "middle"; g.fillStyle = C.dim; g.strokeStyle = C.line; g.lineWidth = 1;
      const fullMm = ctx.travelUm / 1000, stepMm = zoom === "top" ? 0.25 : 1;
      for (let v = 0; v <= (zoom === "top" ? 1 : fullMm) + 1e-6; v += stepMm) {
        const y = yOf(units(v));
        g.beginPath(); g.moveTo(padL, y); g.lineTo(W - padR, y); g.stroke();
        g.fillText(`${v.toFixed(zoom === "top" ? 2 : 0)} mm`, 4, y);
      }
      // where it fires
      let lastY = -99; // the last label's height: the next one goes under its line if they would touch
      for (const l of lines(k)) {
        const y = yOf(l.u), c = l.kind === "fast" ? C.ok : C.warn;
        if (l.u > maxU) { g.fillStyle = c; g.textAlign = "right"; g.fillText(`${l.label} ${mmOf(l.u)}, deeper ↓`, W - padR - 2, H - padB - 8); g.textAlign = "left"; continue; }
        g.strokeStyle = c; g.setLineDash([5, 4]); g.lineWidth = 1.5;
        g.beginPath(); g.moveTo(padL, y); g.lineTo(W - padR, y); g.stroke(); g.setLineDash([]);
        let ly = y < padT + 14 ? y + 9 : y - 8;
        if (Math.abs(ly - lastY) < 12) ly = Math.max(y + 9, lastY + 12);
        lastY = ly;
        g.fillStyle = c; g.textAlign = "right"; g.fillText(`${l.label} ${mmOf(l.u)}`, W - padR - 2, ly); g.textAlign = "left";
      }
      // the key's travel: blue moving, green pressed, purple fired by Intent
      const h = (hist.get(k) || []).filter((p) => now - p.t <= WINDOW_MS + 100);
      g.lineWidth = 2;
      for (let i = 1; i < h.length; i++) {
        const a = h[i - 1], b = h[i];
        g.strokeStyle = b.i ? C.intent : b.p ? C.ok : C.accent;
        g.beginPath(); g.moveTo(xOf(a.t), yOf(a.d)); g.lineTo(xOf(b.t), yOf(b.d)); g.stroke();
      }
      // marks
      for (const m of marks.get(k) || []) {
        const x = xOf(m.t), y = yOf(m.peak) + (m.peak >= maxU ? 0 : 7);
        g.fillStyle = m.kind === "brush" ? "#8b93a5" : m.kind === "near" ? C.warn : C.intent;
        g.beginPath();
        if (m.kind === "brush") g.arc(x, y, 4, 0, Math.PI * 2);
        else if (m.kind === "near") { g.moveTo(x, y - 5); g.lineTo(x + 5, y + 4); g.lineTo(x - 5, y + 4); }
        else { g.moveTo(x, y - 5); g.lineTo(x + 5, y); g.lineTo(x, y + 5); g.lineTo(x - 5, y); }
        g.fill();
      }
      if (!h.length) { g.fillStyle = C.dim; g.textAlign = "center"; g.fillText("Start live view, then press this key", (W + padL) / 2, H / 2); g.textAlign = "left"; }
    }
  }

  // The picture's key picks change which keys are graphed
  document.addEventListener("click", (e) => {
    if (e.target.closest?.("#kb .k, [data-sel]")) setTimeout(() => { if (stale()) { build(); draw(); } }, 0);
  });
  window.addEventListener("resize", () => draw());

  return {
    connect() { hist.clear(); marks.clear(); counts.clear(); strokes.clear(); build(); draw(); },
    refresh() { if (ctx.kb) { build(); draw(); } },
    feed,
    // for tests
    stats: () => Object.fromEntries(counts),
  };
}
