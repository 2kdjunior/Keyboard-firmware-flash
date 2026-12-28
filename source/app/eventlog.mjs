// "What fired and why" on Test > What fired (firmware 2.10): the keyboard
// notes why every press fired or didn't, even with no program open, and keeps
// the last 256 (command 0xB4). This view follows them in plain words, keeps a
// scorecard for the session (per key: presses, misclicks caught, held back,
// dropped...), shows the trace of an early press (0xB6), and lets you say
// "that was a misclick" (0xB1, the key goes one step stricter) or "that was
// meant" (kept in this program for now).
import { esc, addStyle } from "./ui208.mjs";
import { WHY, CHG, hasEvents, readEvents, readNewEvents, clearEvents, readTraces } from "./proto210.mjs";

const POLL_MS = 250, KEEP = 2000, SHOW = 40;

addStyle("f10-events", `
  #evbox .ev-bar { display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin:12px 0 0; } #evbox .ev-bar .note { margin:0; }
  #evbox .ev-list { margin:10px 0 0; max-height:max(210px, 100vh - 700px); overflow:auto; border-top:1px solid var(--line); }
  #evbox .ev-row { display:flex; gap:12px; align-items:flex-start; padding:8px 0; border-bottom:1px solid var(--line); font-size:13.5px; }
  #evbox .ev-row b.ev-k { min-width:44px; }
  #evbox .ev-row .ev-t { flex:1; min-width:0; } #evbox .ev-row .ev-t small { color:var(--dim); display:block; font-size:12.5px; }
  #evbox .ev-row i.dot { width:8px; height:8px; border-radius:50%; margin-top:7px; flex:none; background:var(--faint); }
  #evbox .ev-row i.ok { background:var(--ok); } #evbox .ev-row i.warn { background:var(--warn); } #evbox .ev-row i.bad { background:var(--bad); } #evbox .ev-row i.you { background:var(--accent); }
  #evbox .ev-row .ev-b { display:flex; gap:6px; flex:none; align-items:center; }
  #evbox .ev-row svg { display:block; margin-top:6px; background:var(--side); border-radius:6px; }
  #evbox .ev-score td, #evbox .ev-score th { text-align:right; font-family:inherit; font-weight:400; } #evbox .ev-score :is(td, th):first-child { text-align:left; } #evbox .ev-score th { color:var(--faint); }
`);

// Is anything wrong with how presses counted? rows: scorecard(). The answer,
// the key to look at, and what to do about it
export function eventVerdict(rows, name) {
  const total = rows.reduce((a, r) => a + r.presses + r.dropped, 0);
  if (!total) return null;
  const top = (f) => rows.reduce((a, b) => (f(b) > f(a) ? b : a), rows[0]);
  const share = (r, n) => n >= 2 && n / Math.max(1, r.presses + r.dropped) >= 0.04;
  const d = top((r) => r.dropped), m = top((r) => r.caught + r.marked), h = top((r) => r.held);
  const mis = m.caught + m.marked;
  if (share(d, d.dropped)) return { cls: "warn", key: d.key, text: `${name(d.key)} missed ${d.dropped} of ${d.presses + d.dropped} fast presses.`, next: `It has to go deeper than you press it. Let it fire a little higher.` };
  if (share(m, mis)) return { cls: "warn", key: m.key, text: `${name(m.key)} fired by mistake ${mis} of ${m.presses} times.`, next: `Lowest point mode makes it stricter by itself. If it keeps happening, let it fire a little deeper.` };
  if (share(h, h.held)) return { cls: "", key: h.key, text: `${name(h.key)} was held back ${h.held} times because a key next to it, or the desk, moved harder.`, next: `If you meant those presses, turn Neighbour guard off (Key Print, Lowest point mode).` };
  return { cls: "ok", key: null, text: `Nothing wrong in ${total} press${total === 1 ? "" : "es"}.`, next: "" };
}

// One event in plain words: { cls, text, sub }
export function describe(e, name, mm) {
  const step = e.step === null ? "" : ` (Lowest point step ${e.step})`;
  const early = e.fast ? "early " : "";
  let cls = "ok", text;
  switch (e.why) {
    case WHY.CLEAN: text = `${name} fired ${early}at ${mm(e.fire)}${e.fire && e.ttfMs < 25 ? `, ${e.ttfMs.toFixed(1)} ms after it started moving` : ""}. A clean press.`; break;
    case WHY.MEANT: text = `${name} fired ${early}at ${mm(e.fire)}, only ${mm(e.peak)} deep, but you held it: counted as meant.`; break;
    case WHY.MISCLICK: cls = "warn"; text = `${name} fired ${early}at ${mm(e.fire)}, only ${mm(e.peak)} deep, and let go at once: caught as a misclick.`; break;
    case WHY.DROPPED: cls = "bad"; text = `${name} went ${mm(e.peak)} down fast but never fired: a dropped press.`; break;
    case WHY.BRUSH: cls = ""; text = `${name} was brushed ${mm(e.peak)} deep and did not fire.`; break;
    case WHY.REST: cls = ""; text = `A finger rested on ${name} (${mm(e.peak)}) and it did not fire.`; break;
    case WHY.HELD_BACK: cls = ""; text = `${name} was held back by the desk-knock guard (${mm(e.peak)} deep) and did not fire.`; break;
    case WHY.SHADOWED: cls = ""; text = `${name} was held back: a neighbouring key was going down much harder (${mm(e.peak)} deep).`; break;
    case WHY.MARK: cls = "you"; text = `You marked ${name}'s last early press as a misclick${e.step !== null ? `: one step stricter (now step ${e.step})` : ""}.`; break;
    default: cls = ""; text = `${name}: something this program does not know yet (${e.why}).`;
  }
  const notes = [];
  if (e.changed & CHG.STRICTER) notes.push(`${name} is one step stricter now`);
  if (e.changed & CHG.LOOSER) notes.push(`${name} is looser now, so a press like that fires next time`);
  if (e.changed & CHG.FIRM_DEEPER) notes.push("its slow-press point went a little deeper");
  if (e.changed & CHG.FIRM_SHALLOWER) notes.push("its slow-press point came up a little");
  if (e.changed & CHG.REST_UP) notes.push("it learned your resting finger: its top dead zone grew");
  if (e.rebound) notes.push("it started right after the last press ended (a bounce or a quick re-tap)");
  if (e.marked) notes.push("you marked it a misclick");
  if (e.fire && e.why !== WHY.MARK && e.holdMs) notes.push(`held ${e.holdMs >= 1020 ? "1 s or more" : e.holdMs + " ms"}`);
  const sub = [notes.join("; "), step.trim()].filter(Boolean).join(" · ");
  return { cls, text, sub };
}

const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

// The session scorecard: per key
export function scorecard(events, yours = new Map()) {
  const per = new Map();
  const get = (k) => {
    if (!per.has(k)) per.set(k, { key: k, presses: 0, early: 0, caught: 0, marked: 0, meant: 0, held: 0, dropped: 0, brushes: 0, depth: [], ttf: [] });
    return per.get(k);
  };
  for (const e of events) {
    const s = get(e.key);
    if (e.why === WHY.MARK) { s.marked++; continue; }
    if (e.fire) { s.presses++; s.depth.push(e.fire); if (e.fast) { s.early++; if (e.ttfMs < 25) s.ttf.push(e.ttfMs); } }
    if (e.why === WHY.MISCLICK) s.caught++;
    if (e.why === WHY.MEANT) s.meant++;
    if (e.why === WHY.HELD_BACK || e.why === WHY.SHADOWED) s.held++;
    if (e.why === WHY.DROPPED) s.dropped++;
    if (e.why === WHY.BRUSH) s.brushes++;
  }
  for (const [k, n] of yours) get(k).meant += n;
  return [...per.values()].map((s) => ({ ...s, depth: median(s.depth), ttf: median(s.ttf) }))
    .sort((a, b) => b.presses + b.caught + b.dropped - (a.presses + a.caught + a.dropped));
}

// A trace as a small picture: travel over time, the fire marked
export function traceSvg(t, w = 240, h = 56) {
  const n = t.samples.length, max = Math.max(40, ...t.samples);
  const x = (i) => ((i / Math.max(1, n - 1)) * (w - 8) + 4).toFixed(1);
  const y = (v) => (h - 4 - (v / max) * (h - 8)).toFixed(1);
  const pts = t.samples.map((v, i) => `${x(i)},${y(v)}`).join(" ");
  const fi = t.pre - 1;
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="Travel around the press">
    <line x1="${x(fi)}" x2="${x(fi)}" y1="2" y2="${h - 2}" stroke="#9a7cf0" stroke-dasharray="3 3"/>
    <polyline points="${pts}" fill="none" stroke="#5fb0f0" stroke-width="1.6"/>
    <circle cx="${x(fi)}" cy="${y(t.samples[fi] ?? 0)}" r="3" fill="#9a7cf0"/></svg>`;
}

export function createEventLog(ctx) {
  const { $ } = ctx;
  let box = $("evbox");
  if (!box && typeof document !== "undefined") {
    const after = $("travelbox");
    if (after) { box = document.createElement("div"); box.id = "evbox"; box.className = "auto f8-box"; after.after(box); }
  }
  let supported = false, on = false, started = false, timer = 0, cursor = null, lost = false;
  let events = [];                 // this session, oldest first, each with .id
  let nextId = 1;
  const yours = new Map();         // key -> "that was meant" clicks
  const said = new Map();          // event id -> "misclick" / "meant"
  let traces = new Map();          // trace number -> trace
  const openTrace = new Set();

  const mm = (u) => `${ctx.toMm(u, ctx.travelUm).toFixed(2)} mm`;
  const name = (k) => (ctx.keyName ? ctx.keyName(k) : `#${k + 1}`);

  // Which presses the list shows: every one, or only what went wrong; and one key
  let only = false, one = null;
  const wrong = (e) => e.marked || [WHY.MISCLICK, WHY.DROPPED, WHY.HELD_BACK, WHY.SHADOWED].includes(e.why);

  function render() {
    if (!box) return;
    if (!ctx.kb) { box.innerHTML = ""; return; }
    const open = box.querySelector("details")?.open, top = $("evlist")?.scrollTop || 0;
    const how = `<button class="q" type="button" popovertarget="h-ev" aria-label="How this works" aria-expanded="false">?</button>
      <div class="pop" id="h-ev" popover><p>The keyboard notes why every press fired or didn't, even with no program open, and keeps the last 256.</p><p><b>That was a misclick</b> makes that key one step stricter. <b>That was meant</b> is kept in this program and changes nothing on the keyboard.</p></div>`;
    if (!supported) { box.innerHTML = `<h4>Why did that press count, or not? ${how}</h4><p class="note f8-old" style="margin:4px 0 0">This needs Soul firmware 2.10 or newer. Update it under Settings, Firmware; your settings stay.</p>`; return; }
    if (one !== null && one >= ctx.N) one = null;
    const evs = started ? events : [], all = scorecard(evs, yours), v = eventVerdict(all, (k) => esc(name(k)));
    const shown = evs.filter((e) => (one === null || e.key === one) && (!only || wrong(e)));
    const rows = shown.slice(-SHOW).reverse().map((e) => {
      const d = describe(e, esc(name(e.key)), mm);
      const fired = e.fire && e.why !== WHY.MARK;
      const you = said.get(e.id);
      // "misclick" for a press that fired; "meant" where the keyboard took
      // it for a misclick or did not let it fire
      const doubted = [WHY.MISCLICK, WHY.DROPPED, WHY.BRUSH, WHY.HELD_BACK, WHY.SHADOWED].includes(e.why) || e.marked;
      const btns = you ? `<small class="note">You said: ${you}</small>`
        : `${fired && !e.marked && e.why !== WHY.MISCLICK ? `<button class="small ghost" data-evmis="${e.id}">That was a misclick</button>` : ""}${doubted ? `<button class="small ghost" data-evmeant="${e.id}">That was meant</button>` : ""}`;
      const tr = e.hasTrace ? `<button class="small ghost" data-evtrace="${e.id}" aria-expanded="${openTrace.has(e.id)}">Trace</button>` : "";
      const pic = e.hasTrace && openTrace.has(e.id) ? (traces.get(e.trace) ? traceSvg(traces.get(e.trace)) : `<small>The keyboard no longer has this trace.</small>`) : "";
      return `<div class="ev-row"><i class="dot ${d.cls}"></i><b class="ev-k">${esc(name(e.key))}</b><div class="ev-t">${d.text}${d.sub ? `<small>${esc(d.sub)}</small>` : ""}${pic}</div><div class="ev-b">${tr}${btns}</div></div>`;
    }).join("");
    const sc = all.slice(0, 12);
    const score = sc.length ? `<details class="tuck"><summary>Numbers for each key</summary><div class="tablewrap"><table class="ev-score"><thead><tr><th>Key</th><th>Presses</th><th>Early</th><th>Fires at</th><th>Start to fire</th><th>Misclicks caught</th><th>Marked by you</th><th>Meant</th><th>Held back</th><th>Dropped</th><th>Brushes</th></tr></thead><tbody>
      ${sc.map((s) => `<tr><td>${esc(name(s.key))}</td><td>${s.presses}</td><td>${s.early}</td><td>${s.depth === null ? "–" : mm(s.depth)}</td><td>${s.ttf === null ? "–" : s.ttf.toFixed(1) + " ms"}</td><td>${s.caught}</td><td>${s.marked}</td><td>${s.meant}</td><td>${s.held}</td><td>${s.dropped}</td><td>${s.brushes}</td></tr>`).join("")}</tbody></table></div></details>` : "";
    box.innerHTML = `<div class="f8-head"><div><p class="f8-step ${v?.cls || ""}" id="evverdict">${v ? v.text : "Why did that press count, or not?"} ${how}</p>
        <p class="note" style="margin:0">${v ? v.next || "If one felt wrong, click its key on the picture and read why." : on ? "Press some keys. Each one shows up here with the reason." : "Every press shows up here with the reason."}</p></div>
        ${v && v.key !== null ? `<button class="small" id="evfix">Change ${esc(name(v.key))}</button>` : ""}</div>
      <div class="ev-bar"><span class="seg" role="group" aria-label="Which presses to show"><button type="button" data-evonly="0" aria-pressed="${!only}">Every press</button><button type="button" data-evonly="1" aria-pressed="${only}">Only what went wrong</button></span>
        ${one !== null ? `<button class="small toggle" aria-pressed="true" id="evone">Only ${esc(name(one))} &times;</button>` : `<span class="note">Click a key on the picture to see only that one.</span>`}
        <span class="spacer"></span><span class="note" id="evcount">${evs.length ? `${evs.length} so far` : ""}</span><button class="small ghost" id="evclear">Start over</button><button class="small" id="evgo">${on ? "Pause" : "Follow what fires"}</button></div>
      ${started && lost ? `<p class="note f8-old" style="margin:6px 0 0">Some presses came and went before the program read them (the keyboard keeps the last 256).</p>` : ""}
      ${rows ? `<div class="ev-list" id="evlist" tabindex="0" role="log" aria-live="off" aria-label="Presses, newest first">${rows}</div>` : evs.length ? `<p class="note" style="margin:16px 0">${only ? "Nothing went wrong" : "No press yet"}${one !== null ? ` on ${esc(name(one))}` : ""}.</p>` : ""}${score}`;
    if (ctx.page?.() === "fired") ctx.mark(one === null ? null : (k) => ({ cls: k === one ? "ask" : "" }), "fired");
    if ($("evlist")) $("evlist").scrollTop = top;
    box.querySelectorAll("[data-evonly]").forEach((b) => b.addEventListener("click", () => { only = b.dataset.evonly === "1"; render(); box.querySelector(`[data-evonly="${+only}"]`).focus(); }));
    $("evone")?.addEventListener("click", () => { one = null; render(); });
    $("evfix")?.addEventListener("click", () => ctx.openKey(v.key));
    if (open && box.querySelector("details")) box.querySelector("details").open = true;
    $("evgo").addEventListener("click", () => (on ? stop() : start()));
    $("evclear").addEventListener("click", async () => {
      events = []; yours.clear(); said.clear(); openTrace.clear(); lost = false;
      try { await clearEvents(ctx.kb); cursor = (await readEvents(ctx.kb, 0xffff)).head; } catch (e) { ctx.status(e.message, "bad"); }
      render();
    });
    box.querySelectorAll("[data-evmis]").forEach((b) => b.addEventListener("click", () => misclick(+b.dataset.evmis)));
    box.querySelectorAll("[data-evmeant]").forEach((b) => b.addEventListener("click", () => meant(+b.dataset.evmeant)));
    box.querySelectorAll("[data-evtrace]").forEach((b) => b.addEventListener("click", () => toggleTrace(+b.dataset.evtrace)));
  }

  const byId = (id) => events.find((e) => e.id === id);
  async function misclick(id) {
    const e = byId(id);
    if (!e || !ctx.kb) return;
    try {
      const r = await ctx.kb.cmd(0xb1, e.key);
      said.set(id, "misclick");
      ctx.status(r[1] === 255 ? `${name(e.key)}: nothing to mark.` : `${name(e.key)} is a little stricter now: a press like that won't fire next time.`, "ok");
      await poll();
    } catch (err) { ctx.status(err.message, "bad"); }
    render();
  }
  function meant(id) {
    const e = byId(id);
    if (!e) return;
    said.set(id, "meant");
    yours.set(e.key, (yours.get(e.key) || 0) + 1);
    ctx.status(`Noted: that ${name(e.key)} press was meant. (Kept in this program for now; the keyboard is not changed.)`, "ok");
    render();
  }
  async function toggleTrace(id) {
    const e = byId(id);
    if (!e) return;
    if (openTrace.has(id)) openTrace.delete(id);
    else {
      openTrace.add(id);
      try { traces = new Map((await readTraces(ctx.kb)).map((t) => [t.id, t])); } catch (err) { ctx.status(err.message, "bad"); }
    }
    render();
  }

  async function poll() {
    if (!ctx.kb || !supported) return;
    // The first read takes what the keyboard kept from before (a cursor
    // older than its log: from the oldest kept, "lost" means nothing then)
    const first = cursor === null;
    if (first) cursor = ((await readEvents(ctx.kb, 0xffff)).head + 1) & 0xffff;
    const r = await readNewEvents(ctx.kb, cursor);
    cursor = r.next;
    if (!first) lost ||= r.lost;
    if (!r.events.length) return false;
    for (const e of r.events) {
      if (e.why === WHY.MARK) for (let i = events.length - 1; i >= 0; i--)
        if (events[i].key === e.key && events[i].fire && events[i].why !== WHY.MARK) { events[i].marked = true; break; }
      events.push({ ...e, id: nextId++ });
    }
    if (events.length > KEEP) events = events.slice(-KEEP);
    return true;
  }
  // Not under the pointer or the keyboard focus: a button must not move away
  const hold = () => box.querySelector(".ev-b:hover, .ev-b :focus, .tablewrap:hover, [popover]:popover-open");
  function start() {
    on = started = true; render();
    const tick = async () => {
      if (!on) return;
      try {
        // nothing typed in a box below the list is lost to a redraw
        if ((await poll()) && !hold()) render();
      } catch { /* unplugged: the connect logic says so */ }
      timer = setTimeout(tick, POLL_MS);
    };
    tick();
  }
  function stop() { on = false; clearTimeout(timer); render(); }

  return {
    async connect() {
      stop();
      one = null; only = false;
      started = false; events = []; cursor = null; lost = false; yours.clear(); said.clear(); openTrace.clear();
      supported = !!ctx.kb && (await hasEvents(ctx.kb));
      if (supported) await poll().catch(() => {});
      if (ctx.page?.() === "fired" && supported) start(); else render();
    },
    refresh() { if (!on) render(); },
    // Opening the page follows by itself; leaving it stops (the keyboard keeps noting)
    page(name) { if (name === "fired" && ctx.kb && supported) { if (!on) start(); } else if (on) stop(); },
    pickKey(k) { one = one === k ? null : k; render(); },
    get score() { return scorecard(events, yours); }, get verdict() { return eventVerdict(scorecard(events, yours), name); }, describe: (e) => describe(e, name(e.key), mm).text,
    // for tests
    get events() { return events; },
  };
}
