// "Check my keys" (2.08): a guided check of every key's sensor.
//   1. Hands off for 5 s: the keyboard measures how much each key's reading
//      wobbles at rest (key stats, 0xD6).
//   2. Press every key all the way down once: each key turns green when it
//      reaches the bottom; keys that never do, or read very differently from
//      the rest, are flagged.
// The result is each key's noise in plain words and the lowest point that
// noise allows (research/swarm-2026-12-16/sensors.md, section 4). Nothing
// changes until "Use these points" is pressed, and that has an Undo.
import { toMm } from "./protocol.mjs";
import { esc, addStyle, needs208, miniBoard, fitMini } from "./ui208.mjs";
import { stopped, goneWords } from "./undo.mjs";

export const HANDS_OFF_MS = 5000;
export const BOTTOM = 235; // live travel (0-255) that counts as all the way down

// libhmk's distance curve (fw/include/distance.h, fitted to GEON switches):
// travel 0-255 from the share of the rest-to-bottom span, x in 0..1023
export const CURVE_A = 0.0083;
let curveA = CURVE_A;
// The switch picked in switchpick.mjs: k in eighths, 0 = the standard curve
export const useCurve = (k8) => { curveA = k8 ? k8 / 8 / 1023 : CURVE_A; };
export function countsToUnits(counts, span) {
  const x = Math.max(0, Math.min(1023, (counts * 1023) / Math.max(1, span)));
  return (255 * Math.log(1 + curveA * x)) / Math.log(1 + curveA * 1023);
}

// A key's safe lowest point in travel units: its long-run peak-to-peak
// noise (at least 10.6 standard deviations), plus a neighbour's magnet
// (0.5), the rest-tracking band (2) and a guard (1), all in ADC counts;
// never below what it was seen to wobble while idle, nor below 4 (the
// firmware's lowest actuation point)
export function safeFloor(st, span) {
  const counts = Math.max(st.pp, 10.6 * st.sd) + 0.5 + 2 + 1;
  const units = Math.max(4, Math.ceil(countsToUnits(counts, span)), (st.deepest || 0) + 2);
  return { counts, units: Math.min(120, units), noiseUnits: Math.ceil(countsToUnits(st.pp + 1, span)) };
}
export const grade = (mmv) => (mmv < 0.2 ? "quiet" : mmv < 0.35 ? "some" : "noisy");
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };

// idle: key stats after the hands-off step; after: key stats after the
// presses (rest / bottom); deepest[k]: the deepest live travel seen
export function analyse(idle, after, deepest, travelUm) {
  const spans = after.map((s) => Math.abs(s.rest - s.bottom));
  const med = median(spans.filter((s) => s > 0));
  return idle.map((s, k) => {
    const span = spans[k] || med || 800;
    const f = safeFloor(s, span), mmv = toMm(f.units, travelUm);
    return {
      k, span, pp: s.pp, sd: s.sd, ...f, mm: mmv, grade: grade(mmv),
      reached: (deepest[k] ?? 0) >= BOTTOM,
      odd: med > 0 && (span < 0.7 * med || span > 1.3 * med), ratio: med ? span / med : 1,
    };
  });
}

addStyle("f8-calib", `
  #calibbox .bar { max-width:520px; }
  #calibbox .f8-facts { display:grid; grid-template-columns:repeat(auto-fit, minmax(140px, 1fr)); gap:10px; margin:10px 0; }
  #calibbox .f8-facts div { border:1px solid var(--line, #2a2f3a); border-radius:8px; padding:8px 10px; }
  #calibbox .f8-facts b { display:block; font-size:18px; font-variant-numeric:tabular-nums; }
  #calibbox .f8-facts span { color:var(--dim, #9aa3b2); font-size:13px; }
  #calibbox .f8-facts .ok b { color:var(--ok, #5fd08a); } #calibbox .f8-facts .some b { color:var(--warn, #f1c466); } #calibbox .f8-facts .bad b { color:var(--bad, #ff7b7b); }
  #calibbox .f8-step { font-size:17px; font-weight:600; margin:4px 0; }
  #calibbox.offered { border-color:var(--accent, #7c9cff); box-shadow:0 0 0 3px #7c9cff22; }
  #calibbox label.f8-opt { display:flex; gap:8px; align-items:flex-start; margin:4px 0; color:var(--text, #e8eaf0); cursor:pointer; }
  #calibbox label.f8-opt small { display:block; color:var(--dim, #9aa3b2); }
`);

export function createCalib(ctx) {
  const { $ } = ctx;
  const box = $("calibbox"), offerBox = $("caliboffer");
  let state = "idle", run = 0, result = null, offered = "", idle = null;
  const deepest = [];

  const bottomRow = () => new Set((ctx.BOARD.layout.at(-1) || []).map((k) => k.key));
  const names = (ks) => ks.map((k) => esc(ctx.keyName(k))).join(", ");
  const mmText = (u) => ctx.toMm(u, ctx.travelUm).toFixed(2);

  function render() {
    if (!box) return;
    box.toggleAttribute("data-busy", state === "still" || state === "press");   // Try it waits meanwhile
    box.classList.toggle("offered", !!offered && state === "idle");
    if (!ctx.kb) { box.innerHTML = ""; return; }
    const head = `<h4>Check my keys</h4>`;
    if (!ctx.v208) { box.innerHTML = head + `<p class="note" style="margin:0">Finds how much each key's sensor wobbles and the lowest point each key can safely fire at.</p>` + needs208("Check my keys"); return; }
    if (state === "idle") {
      box.innerHTML = head + `<p class="note" style="margin:0 0 8px">${offered === "recal" ? "<b>Recalibrated.</b> The keys forgot where their bottom is, so press each one all the way down once now."
        : "Find each key's noise and the lowest point it can safely fire at, in about 20 seconds."}</p>
        <div class="row"><button class="primary" id="calgo">Check my keys</button>${result ? `<button id="calshow">Show the last result</button>` : ""}</div>
        <details class="tuck"><summary>How it works</summary><p class="note">5 seconds hands off, then you press every key all the way down once. You get each key's noise in plain words and the lowest point it can safely fire at. Nothing changes until you say so.</p></details>`;
      $("calgo").addEventListener("click", start);
      $("calshow")?.addEventListener("click", () => { state = "result"; render(); });
      return;
    }
    if (state === "still") {
      box.innerHTML = head + `<p class="f8-step">1. Take your hands off the keyboard</p><p class="note" style="margin:0">Don't touch it or the desk for a moment. The keyboard is measuring how much each key wobbles on its own.</p>
        <div class="bar"><i id="calbar"></i></div><div class="row"><span id="calleft" class="note" style="margin:0"></span><span class="spacer"></span><button id="calcancel">Cancel</button></div>`;
      $("calcancel").addEventListener("click", cancel);
      return;
    }
    if (state === "press") {
      const n = deepest.filter((d) => d >= BOTTOM).length;
      box.innerHTML = head + `<p class="f8-step">2. Press every key all the way down, one at a time</p>
        <p class="note" style="margin:0">Each key turns green when it reaches the bottom. Hold each one down for a moment. <b id="calcount">${n} of ${ctx.N} keys</b></p>
        <div id="calmini">${miniBoard(ctx.BOARD.layout, cellPress)}</div>
        <div class="row"><button class="primary" id="caldone">I've pressed them all</button><button id="calcancel">Cancel</button></div>`;
      fitMini($("calmini"));
      $("caldone").addEventListener("click", finish);
      $("calcancel").addEventListener("click", cancel);
      return;
    }
    if (state === "result") renderResult();
  }

  function cellPress(k) {
    const d = deepest[k] ?? 0;
    return { cls: d >= BOTTOM ? "done" : d >= 60 ? "part" : "", html: `<b>${esc(ctx.keyName(k))}</b>` };
  }
  function paintPress() {
    const m = $("calmini");
    if (!m) return;
    for (const el of m.querySelectorAll("[data-mk]")) {
      const c = cellPress(+el.dataset.mk);
      el.className = "mk " + c.cls;
    }
    const n = deepest.filter((d) => d >= BOTTOM).length;
    if ($("calcount")) $("calcount").textContent = `${n} of ${ctx.N} keys`;
  }

  async function start() {
    const my = ++run;
    offered = ""; offerBox && (offerBox.innerHTML = "");
    deepest.length = 0;
    for (let k = 0; k < ctx.N; k++) deepest.push(0);
    state = "still"; render();
    try {
      await ctx.kb.resetKeyStats();
      const t0 = performance.now();
      while (performance.now() - t0 < HANDS_OFF_MS) {
        if (my !== run) return;
        const f = (performance.now() - t0) / HANDS_OFF_MS;
        if ($("calbar")) $("calbar").style.width = Math.round(f * 100) + "%";
        if ($("calleft")) $("calleft").textContent = `${Math.ceil((HANDS_OFF_MS - (performance.now() - t0)) / 1000)} s`;
        await new Promise((r) => setTimeout(r, 100));
      }
      idle = await ctx.kb.keyStats();
      if (my !== run) return;
      state = "press"; render();
      while (my === run && state === "press") {
        const l = await ctx.kb.live();
        l.forEach((s, k) => { if (k < ctx.N && s.travel > deepest[k]) deepest[k] = s.travel; });
        paintPress();
        if (deepest.every((d) => d >= BOTTOM)) { await finish(); return; }
        await new Promise((r) => setTimeout(r, 30));
      }
    } catch (e) { state = "idle"; render(); ctx.status(`Check my keys stopped: ${goneWords(e)}. Nothing was changed.`, "bad"); }
  }
  function cancel() { run++; state = "idle"; render(); ctx.status("Check my keys cancelled. Nothing was changed."); }

  async function finish() {
    if (state !== "press") return;
    const my = run;
    state = "reading";
    try {
      const after = await ctx.kb.keyStats();
      if (my !== run) return;
      result = { keys: analyse(idle.slice(0, ctx.N), after.slice(0, ctx.N), deepest, ctx.travelUm), profile: ctx.profile, when: new Date() };
      state = "result"; render();
      const c = summary();
      ctx.status(`Checked ${ctx.N} keys: ${c.quiet} quiet, ${c.some} a little noisy, ${c.noisy} noisy.`, "ok");
    } catch (e) { state = "idle"; render(); ctx.status(`Check my keys stopped: ${goneWords(e)}. Nothing was changed.`, "bad"); }
  }

  function summary() {
    const ks = result.keys;
    return { quiet: ks.filter((r) => r.grade === "quiet").length, some: ks.filter((r) => r.grade === "some").length,
      noisy: ks.filter((r) => r.grade === "noisy").length, missed: ks.filter((r) => !r.reached), odd: ks.filter((r) => r.odd) };
  }

  function renderResult() {
    const c = summary(), ks = result.keys, br = bottomRow();
    const noisy = ks.filter((r) => r.grade === "noisy"), some = ks.filter((r) => r.grade === "some");
    const tips = [];
    if (noisy.length) tips.push(`<li><b>Noisy: ${names(noisy.map((r) => r.k))}</b>. Their sensors wobble, so they start stricter (safe from ${mmText(Math.min(...noisy.map((r) => r.units)))} mm or more).${noisy.some((r) => br.has(r.k)) ? " On the bottom row this usually comes from a moving lighting effect: a still effect (on the Lights page) often makes them quiet." : ""}</li>`);
    if (some.length) tips.push(`<li><b>A little noisy: ${names(some.map((r) => r.k))}</b>. Fine for gaming, just not at the very top.</li>`);
    if (c.missed.length) tips.push(`<li><b>Not pressed all the way: ${names(c.missed.map((r) => r.k))}</b>. Their bottom may be off: run the check again and push ${c.missed.length > 1 ? "them" : "it"} to the floor.</li>`);
    if (c.odd.length) tips.push(`<li><b>Reads differently from the others: ${names(c.odd.map((r) => r.k))}</b> (${c.odd.map((r) => Math.round(r.ratio * 100) + "%").join(", ")} of the usual range). Check the switch sits all the way in, then Recalibrate and check again.</li>`);
    if (!tips.length) tips.push(`<li>Every key is quiet and went all the way down. Nice.</li>`);
    const cur = (k) => ctx.act[k]?.point ?? 0;
    const tooLow = ks.filter((r) => cur(r.k) < r.units).length;
    box.innerHTML = `<h4>Check my keys: result <span class="chip">profile ${result.profile + 1}</span></h4>
      <div class="f8-facts"><div class="ok"><b>${c.quiet}</b><span>quiet keys</span></div><div class="some"><b>${c.some}</b><span>a little noisy</span></div>
        <div class="bad"><b>${c.noisy}</b><span>noisy</span></div><div class="${c.missed.length ? "some" : "ok"}"><b>${c.missed.length}</b><span>not pressed all the way</span></div>
        <div class="${c.odd.length ? "some" : "ok"}"><b>${c.odd.length}</b><span>read differently</span></div></div>
      <div class="f8-legend"><span><i style="background:#2f5a41"></i>quiet: safe below 0.20 mm</span><span><i style="background:#6a5a2c"></i>a little noisy</span><span><i style="background:#7a3434"></i>noisy</span><span>Number on a key: its safe lowest point in mm</span></div>
      <div id="calmini">${miniBoard(ctx.BOARD.layout, (k) => { const r = ks[k]; return r ? { cls: r.grade === "quiet" ? "ok" : r.grade === "some" ? "some" : "bad",
        html: `<b>${esc(ctx.keyName(k))}</b><span>${r.mm.toFixed(2)}${r.reached ? "" : " ?"}</span>`,
        title: `${ctx.keyName(k)}: ${r.grade === "quiet" ? "quiet" : r.grade === "some" ? "a little noisy" : "noisy"}, safe from ${r.mm.toFixed(2)} mm${r.reached ? "" : " (not pressed all the way)"}` } : {}; })}</div>
      <ul class="f8-list">${tips.join("")}</ul>
      <div class="grp" style="margin-top:12px">
        <b>Use these points on profile ${ctx.profile + 1}?</b>
        <label class="f8-opt"><input type="radio" name="calmode" value="raise" checked><span>Only fix keys set lower than that (${tooLow} key${tooLow === 1 ? "" : "s"})<small>Keeps every other key as it is. Noisy keys also get a stricter Intent Trigger.</small></span></label>
        <label class="f8-opt"><input type="radio" name="calmode" value="all"><span>Every key at its safe lowest point<small>The lowest each key can go without firing on its own. A finger resting on a key can fire it.</small></span></label>
        <div class="row" style="margin-top:8px"><button class="primary" id="caluse">Use these points</button><button id="calagain">Check again</button></div>
        <div class="f8-undo ${ctx.undoAll.of("calib") ? "" : "hidden"}" id="calundorow"><button id="calundo">Undo</button><span class="note">Puts back every key as it was before.</span></div>
      </div>
      <details style="margin-top:10px"><summary>Every key's numbers</summary><table style="margin-top:8px"><thead><tr><th>Key</th><th>Noise</th><th>Wobble (counts)</th><th>Range (counts)</th><th>Safe lowest point</th><th>Fires now at</th></tr></thead><tbody>
        ${ks.map((r) => `<tr><td>${esc(ctx.keyName(r.k))}</td><td>${r.grade === "quiet" ? "quiet" : r.grade === "some" ? "a little" : "noisy"}</td><td>${r.pp} (sd ${r.sd.toFixed(1)})</td><td>${r.span}${r.odd ? " (odd)" : ""}</td><td>${r.mm.toFixed(2)} mm</td><td>${mmText(cur(r.k))} mm</td></tr>`).join("")}</tbody></table>
        <p class="note">Noise is how far the reading moves with nobody touching the key. The safe point leaves room for that, a neighbour's magnet and slow drift (about 3 counts more). Speed-gated presses (Intent Trigger, Ultra Click, Lowest point mode) can still fire above it on a fast press.</p></details>`;
    fitMini($("calmini"));
    $("caluse").addEventListener("click", () => use(document.querySelector("input[name=calmode]:checked").value));
    $("calagain").addEventListener("click", start);
    $("calundo")?.addEventListener("click", doUndo);
  }

  async function use(mode) {
    if (!result || !ctx.kb) return;
    const p = ctx.profile, before = ctx.act;
    const ks = result.keys;
    const acts = ctx.act.map((a, k) => {
      const r = ks[k];
      if (!r) return a;
      return { ...a, point: mode === "all" ? r.units : Math.max(a.point, r.units) };
    });
    const souls = ctx.soul.map((x, k) => {
      const r = ks[k];
      if (!r || r.grade !== "noisy") return x;
      const itPoint = Math.max(x.itPoint, r.units);
      let topDz = Math.max(x.topDz, Math.min(r.noiseUnits, itPoint - 2, 60));
      if (topDz + x.bottomDz > 200) topDz = x.topDz;
      return { ...x, itPoint, itSpeed: Math.max(x.itSpeed, 8), topDz };
    });
    try {
      await ctx.undoAll.begin("calib", "Check my keys");
      await ctx.kb.setActuations(p, 0, acts);
      await ctx.kb.setSoulKeys(p, 0, souls);
      await ctx.loadProfile();
      ctx.undoAll.done();
      const changed = acts.filter((a, k) => a.point !== before[k].point).length;
      renderResult();
      box.dispatchEvent(new CustomEvent("calibused"));
      ctx.status(`${changed ? `Safe lowest points set on ${changed} key${changed === 1 ? "" : "s"}` : "No key was set too low"} in profile ${p + 1}${ks.some((r) => r.grade === "noisy") ? "; noisy keys start stricter" : ""}. Press Undo to go back.`, "ok");
    } catch (e) {
      ctx.undoAll.done();
      ctx.status(ctx.undoAll.of("calib") ? stopped("Setting the points", e) : `Nothing was changed: ${goneWords(e)}.`, "bad");
      if (state === "result" && ctx.kb) renderResult();
    }
  }

  async function doUndo() {
    try {
      const u = await ctx.undoAll.undo("calib", ctx.loadProfile);
      if (!u) return;
      renderResult();
      ctx.status(`Undone: profile ${u.profile + 1} is back to how it was.`, "ok");
    } catch (e) { ctx.status(`Undo stopped: ${goneWords(e)}. Press Undo again.`, "bad"); }
  }

  // After an install or Recalibrate: suggest running it
  function offer(reason) {
    if (!ctx.kb || !ctx.v208) return;
    offered = reason;
    if (reason === "install" && offerBox) {
      offerBox.innerHTML = `<div class="auto f8-box"><h4>Check my keys</h4><p class="note" style="margin:0 0 8px">Soul is on. Take 20 seconds to find the lowest point each key can safely fire at.</p>
        <div class="row"><button class="primary" id="caloffergo">Check my keys</button><button id="calofferlater">Later</button></div></div>`;
      $("caloffergo").addEventListener("click", () => { ctx.goPage("check"); start(); });
      $("calofferlater").addEventListener("click", () => { offerBox.innerHTML = ""; offered = ""; render(); });
    }
    render();
  }

  return {
    connect() { run++; state = "idle"; result = null; render(); },
    refresh() { if (state === "idle" || state === "result") render(); },
    offer, start,
  };
}
