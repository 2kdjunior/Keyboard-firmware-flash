// "Check my keys" (2.08): a guided check of every key's sensor.
//   1. Hands off for 5 s: the keyboard measures how much each key's reading
//      wobbles at rest (key stats, 0xD6).
//   2. Press every key all the way down once: each key turns green when it
//      reaches the bottom; keys that never do, or read very differently from
//      the rest, are flagged.
// The result is each key's noise in plain words and the lowest point that
// noise allows (research/swarm-2026-12-16/sensors.md, section 4). No setting
// changes until "Use these points" is pressed, and that has an Undo. What the
// keyboard may learn by itself meanwhile: learnsBottom below.
import { toMm } from "./protocol.mjs";
import { esc, addStyle, needs208 } from "./ui208.mjs";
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
// firmware's lowest actuation point). It can come out deeper than any sane
// actuation point (over MOST): then the key has no safe point (analyse).
export const MOST = 120;
export function safeFloor(st, span) {
  const counts = Math.max(st.pp, 10.6 * st.sd) + 0.5 + 2 + 1;
  const units = Math.max(4, Math.ceil(countsToUnits(counts, span)), (st.deepest || 0) + 2);
  return { counts, units: Math.min(255, units), noiseUnits: Math.ceil(countsToUnits(st.pp + 1, span)) };
}
export const grade = (mmv) => (mmv < 0.2 ? "quiet" : mmv < 0.35 ? "some" : "noisy");
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };

// idle: key stats after the hands-off step; after: key stats after the
// presses (rest / bottom); deepest[k]: the deepest live travel seen.
// none: why a key gets no point at all: "moved" (it moved too far with nobody
// touching it) or "unread" (the keyboard has no rest-to-bottom range for it:
// another key's range would only be a guess)
export function analyse(idle, after, deepest, travelUm) {
  const spans = after.map((s) => Math.abs(s.rest - s.bottom));
  const med = median(spans.filter((s) => s > 0));
  return idle.map((s, k) => {
    const span = spans[k];
    const f = safeFloor(s, span || med || 800), mmv = toMm(f.units, travelUm);
    const none = !span ? "unread" : f.units > MOST ? "moved" : "";
    return {
      k, span, pp: s.pp, sd: s.sd, ...f, mm: mmv, none, grade: none ? "none" : grade(mmv),
      reached: (deepest[k] ?? 0) >= BOTTOM,
      odd: med > 0 && span > 0 && (span < 0.7 * med || span > 1.3 * med), ratio: med ? span / med : 1,
    };
  });
}

// Does this keyboard's firmware learn the bottoms while it is checked, and go
// on for up to 3 minutes whatever the page does (MATRIX_BOTTOM_CAPTURE_MS,
// 2.10 and newer)? Before 2.17 nothing stops it but the time. info: soulInfo(); vendor:
// which maker's updater a Soul AT32 sits behind; mad68: Soul 68 HE's own build
const CAPTURE_VENDORS = [1, 2, 0x41, 0x69];   // fw/include/soul_vendor.h
export const learnsBottom = (info, { vendor = 0, mad68 = false } = {}) => !!info.v210
  && (info.boardId === 5 || (info.at32 || info.boardId ? CAPTURE_VENDORS.includes(info.boardId || vendor) : !info.boardBlock && mad68));
export const asItWas = (learns) => (learns
  ? "Your settings are as they were, but for up to 3 minutes the keyboard still learns how deep each key goes, so press keys all the way down."
  : "Nothing was changed.");

addStyle("f8-calib", `
  #calibbox label.f8-opt { display:flex; gap:8px; align-items:flex-start; margin:4px 0; color:var(--text); cursor:pointer; }
  #calibbox label.f8-opt small { display:block; color:var(--dim); }
  #calibbox .grp { margin-top:12px; padding-top:12px; border-top:1px solid var(--line); }
`);

export function createCalib(ctx) {
  const { $ } = ctx;
  const box = $("calibbox"), offerBox = $("caliboffer");
  let state = "idle", run = 0, result = null, offered = "", idle = null;
  const deepest = [];

  const bottomRow = () => new Set((ctx.BOARD.layout.at(-1) || []).map((k) => k.key));
  const names = (ks) => ks.map((k) => esc(ctx.keyName(k))).join(", ");
  const mmText = (u) => ctx.toMm(u, ctx.travelUm).toFixed(2);

  // The keys on the big picture: green, amber, red (ctx.mark)
  const cellPress = (k) => ({ cls: (deepest[k] ?? 0) >= BOTTOM ? "done" : (deepest[k] ?? 0) >= 60 ? "part" : "" });
  const cellResult = (k) => { const r = result.keys[k]; return r?.none ? { cls: "bad", text: "?", title: `${ctx.keyName(k)}: no safe point (${r.none === "moved" ? "it moved with nobody touching it" : "not measured"})` }
    : r ? { cls: r.grade === "quiet" ? "ok" : r.grade === "some" ? "some" : "bad", text: r.mm.toFixed(2) + (r.reached ? "" : " ?"),
    title: `${ctx.keyName(k)}: ${r.grade === "quiet" ? "quiet" : r.grade === "some" ? "a little noisy" : "noisy"}, safe from ${r.mm.toFixed(2)} mm${r.reached ? "" : " (not pressed all the way)"}` } : {}; };
  const picture = () => { if (box?.offsetParent) ctx.mark(state === "press" ? cellPress : state === "result" ? cellResult : null, "calib"); };

  function render() {
    if (!box) return;
    box.toggleAttribute("data-busy", state === "still" || state === "press");   // Try it waits meanwhile
    box.classList.toggle("offered", !!offered && state === "idle");
    box.classList.toggle("f8-open", !!ctx.kb && state !== "idle");
    if (!ctx.kb) { box.innerHTML = ""; return; }
    if (state === "idle") {
      const c = result && summary(), v = verdict();
      box.innerHTML = `<div class="lrow"><div><b>Is any key noisy or weak? <button class="q" type="button" popovertarget="h-calib" aria-label="How this check works" aria-expanded="false">?</button></b>
          <small>${offered === "recal" ? "<b>Recalibrated.</b> The keys forgot where their bottom is, so run this and press each one all the way down once."
          : v ? `<span class="${v.ok ? "ok" : "warn"}">${v.text}</span>` : "Finds each key's noise and the lowest point it can safely fire at. 20 seconds."}</small></div>
        ${result && ctx.v208 ? `<button class="ghost slim" id="calshow">Show the result</button>` : ""}${ctx.v208 ? `<button class="${offered ? "primary" : ""}" id="calgo">Check my keys</button>` : ""}</div>
        <div class="pop" id="h-calib" popover><p>5 seconds hands off, then you press every key all the way down once.</p><p>You get each key's noise in plain words and the lowest point it can safely fire at. No setting changes until you say so.</p></div>
        ${ctx.v208 ? "" : needs208("Check my keys")}`;
      $("calgo")?.addEventListener("click", start);
      $("calshow")?.addEventListener("click", () => { state = "result"; render(); });
      picture();
      return;
    }
    if (state === "still") {
      box.innerHTML = `<p class="f8-step" role="status">1. Take your hands off the keyboard</p><p class="note" style="margin:0">Don't touch it or the desk for a moment. The keyboard is measuring how much each key wobbles on its own.</p>
        <div class="bar"><i id="calbar"></i></div><div class="row"><span id="calleft" class="note" style="margin:0"></span><span class="spacer"></span><button id="calcancel">Cancel</button></div>`;
      $("calcancel").addEventListener("click", () => cancel());
      picture();
      return;
    }
    if (state === "press") {
      box.innerHTML = `<p class="f8-step" role="status">2. Press every key all the way down, one at a time</p>
        <p class="note" style="margin:0">Each key turns green on the picture when it reaches the bottom. <b id="calcount"></b> <span id="calleftkeys"></span></p>
        <div class="row" style="margin-top:14px"><button class="primary" id="caldone">I've pressed them all</button><button id="calcancel">Cancel</button></div>`;
      $("caldone").addEventListener("click", finish);
      $("calcancel").addEventListener("click", () => cancel());
      paintPress();
      return;
    }
    if (state === "result") renderResult();
  }

  function paintPress() {
    if (!$("calcount")) return;
    const left = deepest.map((d, k) => (d >= BOTTOM ? -1 : k)).filter((k) => k >= 0);
    $("calcount").textContent = `${ctx.N - left.length} of ${ctx.N} keys`;
    $("calleftkeys").textContent = left.length && left.length <= 8 ? `Left: ${left.map((k) => ctx.keyName(k)).join(", ")}` : "";
    picture();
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
    } catch (e) { if (my !== run) return; state = "idle"; render(); await over(`stopped: ${goneWords(e)}`, "bad"); }
  }
  // Ended before its result: what the keyboard learnt meanwhile goes too (2.17)
  async function cancel(how = "cancelled") { run++; state = "idle"; render(); await over(how); }
  async function over(how, bad = "") {
    const kb = ctx.kb, my = run, learns = kb && ctx.learnsBottom && !(await kb.stopBottomCapture());
    if (my === run) ctx.status(`Check my keys ${how}. ${asItWas(learns)}`, bad);
  }
  globalThis.addEventListener?.("pagehide", () => { if (ctx.kb && ctx.learnsBottom && /still|press/.test(state)) ctx.kb.stopBottomCapture(); });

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
      ctx.status(`Checked ${ctx.N} keys: ${c.quiet} quiet, ${c.some} a little noisy, ${c.noisy} noisy${c.none.length ? `, ${c.none.length} without a safe point` : ""}.`, "ok");
    } catch (e) { if (my !== run) return; state = "idle"; render(); await over(`stopped: ${goneWords(e)}`, "bad"); }
  }

  function summary() {
    const ks = result.keys;
    return { quiet: ks.filter((r) => r.grade === "quiet").length, none: ks.filter((r) => r.none), some: ks.filter((r) => r.grade === "some").length,
      noisy: ks.filter((r) => r.grade === "noisy").length, missed: ks.filter((r) => !r.reached && r.none !== "unread"), odd: ks.filter((r) => r.odd) };
  }

  // One line: is it all right, and which keys are not
  function verdict() {
    if (!result) return null;
    const c = summary(), bad = new Set([...result.keys.filter((r) => r.grade === "noisy"), ...c.none, ...c.missed, ...c.odd].map((r) => r.k)), fine = result.keys.length - bad.size;
    if (!bad.size) return { ok: true, text: `Every key is quiet and goes all the way down.` };
    const parts = [c.none.length && `${c.none.length} without a safe point`, c.noisy && `${c.noisy} noisy`, c.missed.length && `${c.missed.length} not pressed all the way`, c.odd.length && `${c.odd.length} read differently`].filter(Boolean);
    return { ok: false, text: `${fine} keys are fine. ${parts.join(", ")}.` };
  }

  function renderResult() {
    const c = summary(), ks = result.keys, br = bottomRow();
    const noisy = ks.filter((r) => r.grade === "noisy"), some = ks.filter((r) => r.grade === "some");
    const tips = [], moved = c.none.filter((r) => r.none === "moved"), unread = c.none.filter((r) => r.none === "unread");
    if (moved.length) tips.push(`<li><b>No safe point: ${names(moved.map((r) => r.k))}</b>. ${moved.length > 1 ? "They" : "It"} moved while nobody should have touched the keyboard, so ${moved.length > 1 ? "they are" : "it is"} left as set now. Check again with your hands off.</li>`);
    if (unread.length) tips.push(`<li><b>Not measured: ${names(unread.map((r) => r.k))}</b>. The keyboard doesn't know how far ${unread.length > 1 ? "they go, so they are" : "it goes, so it is"} left as set now. Check the switch, then check again and press ${unread.length > 1 ? "them" : "it"} to the floor.</li>`);
    if (noisy.length) tips.push(`<li><b>Noisy: ${names(noisy.map((r) => r.k))}</b>. Their sensors wobble, so they start stricter (safe from ${mmText(Math.max(...noisy.map((r) => r.units)))} mm or more).${noisy.some((r) => br.has(r.k)) ? " On the bottom row this usually comes from a moving lighting effect: a still effect (on the Lights page) often makes them quiet." : ""}</li>`);
    if (some.length) tips.push(`<li><b>A little noisy: ${names(some.map((r) => r.k))}</b>. Fine for gaming, just not at the very top.</li>`);
    if (c.missed.length) tips.push(`<li><b>Not pressed all the way: ${names(c.missed.map((r) => r.k))}</b>. Their bottom may be off: run the check again and push ${c.missed.length > 1 ? "them" : "it"} to the floor. Until then ${c.missed.length > 1 ? "they are" : "it is"} never set lower.</li>`);
    if (c.odd.length) tips.push(`<li><b>Reads differently from the others: ${names(c.odd.map((r) => r.k))}</b> (${c.odd.map((r) => Math.round(r.ratio * 100) + "%").join(", ")} of the usual range). Check the switch sits all the way in, then Recalibrate and check again.</li>`);
    if (!tips.length) tips.push(`<li>Every key is quiet and went all the way down. Nice.</li>`);
    const cur = (k) => ctx.act[k]?.point ?? 0;
    const tooLow = ks.filter((r) => !r.none && cur(r.k) < r.units).length;
    const v = verdict();
    box.innerHTML = `<div class="f8-head"><p class="f8-step ${v.ok ? "ok" : "warn"}">${v.text}</p><button class="small ghost" id="calclose">Close</button></div>
      <div class="f8-legend"><span>On each key: its safe lowest point, in mm</span><span><i class="mk-ok"></i>quiet</span><span><i class="mk-some"></i>a little noisy</span><span><i class="mk-bad"></i>noisy</span></div>
      <ul class="f8-list">${tips.join("")}</ul>
      <div class="grp" style="margin-top:12px">
        <b>Use these points in profile ${ctx.profile + 1}?</b>
        <label class="f8-opt"><input type="radio" name="calmode" value="raise" checked><span>Only fix keys set lower than that (${tooLow} key${tooLow === 1 ? "" : "s"})<small>Keeps every other key as it is. Noisy keys also get a stricter Intent Trigger.</small></span></label>
        <label class="f8-opt"><input type="radio" name="calmode" value="all"><span>Every key at its safe lowest point<small>The lowest each key can go without firing on its own. A finger resting on a key can fire it.</small></span></label>
        <div class="row" style="margin-top:8px"><button class="primary" id="caluse">Use these points</button><button id="calagain">Check again</button></div>
        <div class="f8-undo ${ctx.undoAll.of("calib") ? "" : "hidden"}" id="calundorow"><button id="calundo">Undo</button><span class="note">Puts back every key as it was before.</span></div>
      </div>
      <details style="margin-top:10px"><summary>Every key's numbers</summary><table style="margin-top:8px"><thead><tr><th>Key</th><th>Noise</th><th>Wobble (counts)</th><th>Range (counts)</th><th>Safe lowest point</th><th>Fires now at</th></tr></thead><tbody>
        ${ks.map((r) => `<tr><td>${esc(ctx.keyName(r.k))}</td><td>${r.grade === "quiet" ? "quiet" : r.grade === "some" ? "a little" : r.none ? "no safe point" : "noisy"}</td><td>${r.pp} (sd ${r.sd.toFixed(1)})</td><td>${r.span}${r.odd ? " (odd)" : ""}</td><td>${r.none ? "none" : `${r.mm.toFixed(2)} mm`}</td><td>${mmText(cur(r.k))} mm</td></tr>`).join("")}</tbody></table>
        <p class="note">Noise is how far the reading moves with nobody touching the key. The safe point leaves room for that, a neighbour's magnet and slow drift (about 3 counts more). Speed-gated presses (Intent Trigger, Ultra Click, Lowest point mode) can still fire above it on a fast press.</p></details>`;
    picture();
    $("calclose").addEventListener("click", () => { state = "idle"; render(); });
    $("caluse").addEventListener("click", () => ctx.save(() => use(document.querySelector("input[name=calmode]:checked").value)));
    $("calagain").addEventListener("click", start);
    $("calundo")?.addEventListener("click", doUndo);
  }

  async function use(mode) {
    if (!result || !ctx.kb) return;
    // A read-back keeps an unsaved Actuation change on the sliders, so these points would not show
    if (globalThis.document?.getElementById?.("savebar")?.classList?.contains("dirty"))
      return ctx.status("Save or discard the Actuation change first.", "bad");
    const p = ctx.profile, before = ctx.act;
    const ks = result.keys;
    const acts = ctx.act.map((a, k) => {
      const r = ks[k];
      if (!r || r.none) return a;
      // a key that never went all the way down is not set lower: its range isn't sure
      return { ...a, point: mode === "all" && r.reached ? r.units : Math.max(a.point, r.units) };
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
    // On the result, in words, for the report; busy: hands off, or keys being pressed
    get verdict() { return verdict(); }, get result() { return result; }, get busy() { return state === "still" || state === "press"; },
    page(name) { if (name === "check") picture(); else if (/still|press/.test(state)) cancel("stopped: you left the page"); },
    connect() { run++; state = "idle"; result = null; render(); },
    refresh() { if (state === "idle" || state === "result") render(); },
    offer, start,
  };
}
