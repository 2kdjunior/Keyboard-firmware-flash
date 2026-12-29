// "Keyboard speed" card on the Settings page (it was "USB link" until r7;
// firmware 2.10, command 0xB3). Every number is the keyboard's own count:
// how often it reads its keys, what the PC asks for, how long a key change
// takes from its reading to the PC, and whether the PC picks up every report.
// What was not measured (no key pressed meanwhile, older firmware) is not
// shown as a number.
import { esc, addStyle } from "./ui208.mjs";
import { LANES_RATE, TRY_MS, lanesVerdict, readLanes, startLanesTest } from "./lanes.mjs";
import { readLive, setLive, liveWords } from "./reading.mjs";
import { CMD210, usbStats, usbVerdict, pollHz, mergeStats, speedFacts } from "./proto210.mjs";
import { readSpeedExtras, speedVerdict, scanWords, settleWords, forgetSettle, speedReport } from "./speedinfo.mjs";

addStyle("f10-usb", `
  #usbbox .usb-v { font-size:15px; margin:8px 0 4px; }
  #usbbox .usb-v.ok b { color:var(--ok, #5fd08a); } #usbbox .usb-v.bad b { color:var(--warn, #f1c466); }
  #usbgo { margin-left:auto; }
  #usbbox .usb-big { margin:6px 0 0; font-size:15px; color:var(--dim); } #usbbox .usb-big b { font-size:34px; line-height:1.15; font-weight:650; letter-spacing:-.02em; color:var(--text); font-variant-numeric:tabular-nums; }
  #usbbox #speedfacts .note { margin:0; } #usbbox #usbnums .note { margin:8px 0 0; } #usbbox textarea { width:100%; margin-top:10px; background:var(--s2); color:var(--text); border:1px solid var(--line-2); border-radius:8px; padding:10px; font:12px var(--mono, monospace); }
  #usbbox .facts { margin:8px 0 0; }
  #usbbox .mode.swrow { margin:12px 0 0; }
`);

const ms = (us) => (us / 1000).toFixed(2) + " ms";
const num = (n) => n.toLocaleString("en-GB");
const fact = (b, t) => `<div class="fact"><b>${b}</b><span>${t}</span></div>`;
// The keyboard counts in whole seconds: Measure reads this many of them
const SECONDS = 4, SECOND_MS = 1050;
const sleep = (t) => new Promise((r) => setTimeout(r, t));

export function createUsbLink(ctx) {
  const { $ } = ctx;
  let box = $("usbbox");
  if (!box && typeof document !== "undefined") {
    const after = $("calibbox");
    if (after) { box = document.createElement("div"); box.id = "usbbox"; box.className = "auto f8-box"; after.after(box); }
  }
  let lanes = null;   // 0xBC (lanes.mjs): null where the keyboard can't do 16,000 Hz
  let live = null;    // "Always reading" (reading.mjs readLive): null where the keyboard can't
  let learns = false;  // Soul 2.18: each key learns how surely it is pressed (docs/ALWAYS-READING.md)
  let extras = {};     // the learnt settle and the USB speed setting (speedinfo.mjs)
  let testing = false;
  let stats = null, supported = false, busy = false, measured = false, numsOpen = false;
  let report = "";     // the report's text, where it could not go on the clipboard: a redraw keeps it
  let turn = 0;        // one up when something changed: what was read before that is not drawn any more

  const more = () => ({ ...extras, live, stay: !!ctx.usbSpeed?.stays });

  function render() {
    if (!box) return;
    // as it is now: its toggle event comes later than a redraw in the same moment
    numsOpen = $("usbnums")?.open ?? numsOpen;
    if (!ctx.kb) { box.innerHTML = ""; return; }
    const head = `<h4><span>Keyboard speed</span>${supported ? `<button class="small" id="usbgo" ${busy ? "disabled" : ""}>${busy ? "Measuring…" : measured ? "Measure again" : "Measure"}</button>` : ""}</h4>`;
    if (!supported) { box.innerHTML = head + `<p class="note f8-old">This needs Soul firmware 2.10 or newer. Update it under Settings, Firmware; your settings stay.</p>`; return; }
    let body = "";
    if (stats) {
      const hz = pollHz(stats), f = speedFacts(stats, ctx.N), v = speedVerdict(stats, more());
      // One number, one line under it, one verdict. The rest is folded.
      const known = [`Every key is read once every ${f.roundMs === null ? "" : f.roundMs.toFixed(2)} ms`,
        ...(f.pressedHz === null ? [] : [`a key you press every ${(1000 / f.pressedHz).toFixed(2)} ms`])].join(", ");
      body = `<div id="speedfacts"><p class="usb-big"><b>${stats.scansPerS ? num(stats.scansPerS) : "…"}</b> scans a second</p>
        <p class="note">${stats.scansPerS ? known + "." : "Counting."}</p></div>
        <p class="usb-v ${v.ok === null ? "" : v.ok ? "ok" : "bad"}" id="speedverdict"><b>${esc(v.text)}</b> ${esc(v.todo)}</p>${v.use8k ? `<div class="row"><button class="small" id="usb8k" ${busy ? "disabled" : ""}>Use 8000 Hz</button></div>` : ""}`;
      if (testing) body += `<p class="usb-v" id="usbtype">Counting for 2 seconds…</p>`;
      else if (busy) body += `<p class="usb-v" id="usbtype">Type for ${SECONDS} seconds…</p>`;
      const two = !busy && lanesVerdict(lanes);
      if (two) body += `<p class="usb-v ${two.ok ? "ok" : "bad"}" id="lanesres">${esc(two.text)}</p>`;
      if (live !== null) body += `<label class="mode swrow" id="liverow"><b>Always reading</b><small>A key you press is read again and again instead of once a round. The other keys are read less often meanwhile.${learns ? " With early presses on, each key also learns how surely you press it, and stops waiting." : ""}</small><input type="checkbox" id="liveon" class="sw" ${live.on ? "checked" : ""} ${busy ? "disabled" : ""}></label>`;
      const link = usbVerdict(stats), how = scanWords(stats, extras.settle), wait = settleWords(extras.settle), own = liveWords(live);
      const facts = [
        stats.scansPerS && fact(num(Math.round(f.readings / 100) * 100), `Key readings a second (${ctx.N} keys, each read ${num(stats.scansPerS)} times)`),
        f.pressedHz !== null && fact(num(Math.round(f.pressedHz / 100) * 100), "Times a second a key you press is read"),
        lanes?.inUse ? fact(`${num(LANES_RATE)} Hz`, "How often the PC asks the keyboard (8,000 for each half of the keys)") : fact(`${num(hz)} Hz`, `How often the PC asks the keyboard (every ${1000 / hz} ms)`),
        f.toPcMs !== null && fact(`${f.toPcMs.toFixed(2)} ms`, "From a key's reading to the PC, on average"),
        link && fact(ms(stats.scanToReportUs), "From a key's reading to its report"),
        link && stats.scanToReportMaxUs !== null && fact(ms(stats.scanToReportMaxUs), "The slowest of those"),
        link && fact(ms(stats.hostWaitUs), "A report waits for the PC, on average"),
        link && fact(ms(stats.hostWaitMaxUs), "The longest wait"),
        link && fact(num(stats.missedPerS), "Times a second the PC didn't ask"),
      ].filter(Boolean).join("");
      const said = stats.oldAt32 ? "This keyboard's Soul can't time the wait for the PC. Update Soul under Settings, Firmware to check it."
        : link ? link.text : `${measured ? "No key was pressed. " : ""}Press Measure and type for ${SECONDS} seconds to time your key presses and check the USB port.`;
      body += `<details class="tuck" id="usbnums" ${numsOpen ? "open" : ""}><summary>All the numbers</summary>
        <p class="note" id="usbsaid">${esc(said)}</p><div class="facts">${facts}</div>
        ${how ? `<p class="note" id="scanhow">How it reads the keys: ${esc(how)}.</p>` : ""}
        ${wait ? `<p class="note" id="settlesaid">${esc(wait)}</p>` : ""}
        ${own ? `<p class="note" id="livesaid">${esc(own)}</p>` : ""}
        <div class="row"><button class="small" id="speedcopy">Copy speed report</button>${extras.settle?.runs && !extras.settle.ownerUs && extras.settle.state >= 2 ? `<button class="small" id="settleforget" ${busy ? "disabled" : ""}>Learn the wait again</button>` : ""}</div>
        <textarea id="speedtext" class="${report ? "" : "hidden"}" rows="8" readonly aria-label="Speed report">${esc(report)}</textarea></details>`;
    }
    box.innerHTML = head + body;
    $("liveon")?.addEventListener("change", (e) => switchLive(e.target.checked));
    $("usbgo").addEventListener("click", measure);
      $("usb8k")?.addEventListener("click", (e) => { e.target.disabled = true; ctx.usbSpeed.use8000(); });
    $("speedcopy")?.addEventListener("click", copyReport);
    $("settleforget")?.addEventListener("click", async () => {
      const kb = ctx.kb;
      try {
        const t = await forgetSettle(kb);
        if (ctx.kb !== kb) return;
        turn++;
        extras = { ...extras, settle: t };
        ctx.status("It learns the wait again. Leave the keys alone for a few minutes.", "ok");
      } catch (e) { ctx.status(e.message, "bad"); }
      render();
    });
  }

  // Everything as text for whoever helps: on the clipboard, or in a box to
  // copy from where that is not allowed
  async function copyReport() {
    const kb = ctx.kb;
    if (!kb) return;
    let raw = [];
    try { raw = [["STATS", await kb.cmd(CMD210.STATS)]]; } catch { /* the numbers on the page still go in */ }
    const about = { name: ctx.pretend ? "Pretend keyboard" : ctx.kbName || "Soul keyboard", keys: ctx.N, soul: ($("devfw")?.textContent || "").replace(/^Soul firmware /, "") || "?" };
    const text = speedReport(about, stats, more(), raw);
    try { await navigator.clipboard.writeText(text); ctx.status("The speed report is copied. Paste it where you ask for help.", "ok"); }
    catch {
      if (ctx.kb !== kb) return;
      report = text;
      const t = $("speedtext");
      if (!t) return;
      t.value = text; t.classList.remove("hidden"); t.select();
      ctx.status("Copy the text in the box and paste it where you ask for help.");
    }
  }

  async function switchLive(on) {
    const kb = ctx.kb;
    if (!kb) return;
    try {
      await setLive(kb, on);
      const now = await readLive(kb, stats);
      if (ctx.kb !== kb) return;
      turn++; live = now; measured = false;
      // (What was measured was with it the other way)
      if (stats) stats = { ...stats, liveUs: 0, changes: 0 };
      ctx.status(on ? "Always reading is on." : "Always reading is off.", "ok");
    } catch (e) { ctx.status(e.message, "bad"); }
    render();
  }

  // Shown again: how it is now (the first second after plugging in counts
  // nothing yet, and the learning goes on). What was measured stays.
  async function reread() {
    const kb = ctx.kb;
    if (!kb || !supported || busy) return;
    const my = turn;
    try {
      const s = await usbStats(kb), x = await readSpeedExtras(kb), l = s.liveUs === null ? null : await readLive(kb, s);
      if (ctx.kb !== kb || busy || my !== turn) return;
      // (what was measured at another polling rate says nothing now)
      if (!measured || s.highSpeed !== stats.highSpeed || pollHz(s) !== pollHz(stats)) { stats = s; measured = false; }
      extras = x; live = l;
      render();
    } catch { /* unplugged */ }
  }
  if (typeof document !== "undefined") document.querySelector('.tabs [data-tab="board"]')?.addEventListener("click", reread);

  async function measure() {
    const kb = ctx.kb;
    if (busy || !kb) return;
    turn++; report = "";
    busy = true; testing = !!lanes; render();
    const seconds = [];
    try {
      if (lanes) {
        // What the PC takes, first: it has to be over before the typing is timed
        await startLanesTest(kb);
        await sleep(TRY_MS);
        const l = await readLanes(kb);
        if (ctx.kb === kb) lanes = l;
        testing = false; render();
        await sleep(SECOND_MS);   // (the last second of STATS with the test in it)
      }
      for (let i = 0; i < SECONDS && ctx.kb === kb; i++) { await sleep(SECOND_MS); seconds.push(await usbStats(kb)); }
    } catch (e) { ctx.status(e.message, "bad"); }
    busy = testing = false;
    if (ctx.kb !== kb) return render();   // another keyboard: connect() has drawn it
    if (seconds.length) { stats = mergeStats(seconds); measured = true; }
    try {
      const x = await readSpeedExtras(kb), l = !stats || stats.liveUs === null ? null : await readLive(kb, stats);
      if (ctx.kb === kb) { extras = x; live = l; }
    } catch { /* unplugged: connect() draws again */ }
    render();
  }

  return {
    async connect() {
      const kb = ctx.kb;
      turn++; report = "";
      stats = null; measured = false; lanes = null; live = null; learns = false; extras = {};
      const got = { stats: null, lanes: null, live: null, learns: false, extras: {} };
      if (kb) {
        try { got.stats = await usbStats(kb); } catch { /* older firmware */ }
        if (got.stats) {
          got.lanes = await readLanes(kb);
          got.extras = await readSpeedExtras(kb);
          if (got.stats.liveUs !== null) got.live = await readLive(kb, got.stats);
          try { got.learns = +((await kb.soulInfo()).soul || "").split(".")[1] >= 18; } catch { /* unplugged */ }
        }
      }
      if (ctx.kb !== kb) return;   // another keyboard meanwhile: its own connect() draws it
      ({ stats, lanes, live, learns, extras } = got);
      supported = !!stats;
      render();
    },
    refresh() {}, reread,
    get stats() { return stats; },
    // For "Save a report" (testreport.mjs): the verdict in one line, or ""
    get words() { if (!supported || !stats) return ""; const v = speedVerdict(stats, more()); return `${v.text} ${v.todo}`.trim(); },
  };
}
