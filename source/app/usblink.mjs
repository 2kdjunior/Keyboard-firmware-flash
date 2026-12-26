// "Keyboard speed" card on the Settings page (it was "USB link" until r7;
// firmware 2.10, command 0xB3). Every number is the keyboard's own count:
// how often it reads its keys, what the PC asks for, how long a key change
// takes from its reading to the PC, and whether the PC picks up every report.
// What was not measured (no key pressed meanwhile, older firmware) is not
// shown as a number.
import { esc, addStyle } from "./ui208.mjs";
import { LANES_RATE, TRY_MS, lanesVerdict, readLanes, startLanesTest } from "./lanes.mjs";
import { readLive, setLive } from "./reading.mjs";
import { usbStats, usbVerdict, pollHz, mergeStats, speedFacts } from "./proto210.mjs";

addStyle("f10-usb", `
  #usbbox .usb-v { font-size:15px; margin:8px 0 4px; }
  #usbbox .usb-v.ok b { color:var(--ok, #5fd08a); } #usbbox .usb-v.bad b { color:var(--warn, #f1c466); }
  #usbgo { margin-left:auto; }
  #usbbox .facts { margin:8px 0 0; }
  #usbbox .mode.swrow { margin:12px 0 0; }
`);

const ms = (us) => (us / 1000).toFixed(2) + " ms";
const num = (n) => n.toLocaleString("en-GB");
// "0.125 ms (8000 Hz)"
const every = (hz) => `${1000 / hz} ms (${hz} Hz)`;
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
  let live = null;    // "Always reading" (reading.mjs): null where the keyboard can't
  let testing = false;
  let stats = null, supported = false, busy = false, measured = false, numsOpen = false;

  function render() {
    if (!box) return;
    if (!ctx.kb) { box.innerHTML = ""; return; }
    const head = `<h4><span>Keyboard speed</span>${supported ? `<button class="small" id="usbgo" ${busy ? "disabled" : ""}>${busy ? "Measuring…" : measured ? "Measure again" : "Measure"}</button>` : ""}</h4>`;
    if (!supported) { box.innerHTML = head + `<p class="note f8-old">This needs Soul firmware 2.10. Install it under Settings, Firmware; your settings stay.</p>`; return; }
    let body = "";
    if (stats) {
      const v = usbVerdict(stats), hz = pollHz(stats), f = speedFacts(stats, ctx.N);
      const tiles = stats.scansPerS
        ? fact(num(Math.round(f.readings / 100) * 100), `Key readings a second (${ctx.N} keys, each read ${num(stats.scansPerS)} times)`)
          + fact(`${f.roundMs.toFixed(2)} ms`, `To read all ${ctx.N} keys once`)
        : fact("…", "Still counting. Press Measure in a moment.");
      body = `<div class="facts" id="speedfacts">${tiles}${lanes?.inUse ? fact(`${num(LANES_RATE)} Hz`, "How often the PC asks the keyboard (8,000 for each half of the keys)") : fact(`${num(hz)} Hz`, "How often the PC asks the keyboard")}`
        + `${f.pressedHz === null ? "" : fact(num(Math.round(f.pressedHz / 100) * 100), "Times a second a key you press is read")}`
        + `${f.toPcMs === null ? "" : fact(`${f.toPcMs.toFixed(2)} ms`, "From a key's reading to the PC, on average")}</div>`;
      if (testing) body += `<p class="usb-v">Counting for 2 seconds…</p>`;
      else if (busy) body += `<p class="usb-v">Type for ${SECONDS} seconds…</p>`;
      else if (v) {
        body += `<p class="usb-v ${v.ok ? "ok" : "bad"}"><b>${esc(v.text)}</b></p>
        <details class="tuck" id="usbnums" ${numsOpen ? "open" : ""}><summary>The numbers (${ms(stats.hostWaitUs)} average wait)</summary><div class="facts">
          ${fact(ms(stats.scanToReportUs), "From a key's reading to its report")}
          ${stats.scanToReportMaxUs === null ? "" : fact(ms(stats.scanToReportMaxUs), "The slowest of those")}
          ${fact(ms(stats.hostWaitUs), `A report waits for the PC, on average (the PC asks every ${every(hz)})`)}
          ${fact(ms(stats.hostWaitMaxUs), "The longest wait")}
          ${fact(num(stats.missedPerS), "Times a second the PC didn't ask")}
        </div></details>`;
      } else if (stats.oldAt32) {
        // Older Soul AT32: the wait was timed a whole key scan late, so it
        // and the missed polls are left out (they looked bad on every port)
        body += `<p class="usb-v old">The PC asks every ${every(hz)}. Update Soul under Settings, Firmware to check the wait.</p>
        <details class="tuck" id="usbnums" ${numsOpen ? "open" : ""}><summary>Why there is no verdict</summary>
          <p class="note">This keyboard's Soul timed each report's wait one key scan late, so every port looked slow. The update times it when the PC takes the report.</p>
        </details>`;
      } else body += `<p class="usb-v note">${measured ? "No key was pressed. " : ""}Press Measure and type for ${SECONDS} seconds to time your key presses and check the USB port.</p>`;
    }
    const two = !busy && lanesVerdict(lanes);
    if (two) body += `<p class="usb-v ${two.ok ? "ok" : "bad"}" id="lanesres">${esc(two.text)}</p>`;
    if (live !== null) body += `<label class="mode swrow" id="liverow"><b>Always reading</b><small>A key you press is read again and again instead of once a round. The other keys are read less often meanwhile.</small><input type="checkbox" id="liveon" class="sw" ${live ? "checked" : ""} ${busy ? "disabled" : ""}></label>`;
    box.innerHTML = head + body;
    $("liveon")?.addEventListener("change", (e) => switchLive(e.target.checked));
    $("usbgo").addEventListener("click", measure);
    $("usbnums")?.addEventListener("toggle", (e) => { numsOpen = e.target.open; });
  }

  async function switchLive(on) {
    const kb = ctx.kb;
    if (!kb) return;
    try {
      const now = await setLive(kb, on);
      if (ctx.kb !== kb) return;
      live = now; measured = false;
      // (What was measured was with it the other way)
      if (stats) stats = { ...stats, liveUs: 0, changes: 0 };
      ctx.status(live ? "Always reading is on." : "Always reading is off.", "ok");
    } catch (e) { ctx.status(e.message, "bad"); }
    render();
  }

  async function measure() {
    const kb = ctx.kb;
    if (busy || !kb) return;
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
    render();
  }

  return {
    async connect() {
      stats = null; measured = false; lanes = null; live = null;
      try { stats = ctx.kb ? await usbStats(ctx.kb) : null; supported = !!stats; } catch { supported = false; }
      if (supported && ctx.kb) lanes = await readLanes(ctx.kb);
      if (stats && stats.liveUs !== null && ctx.kb) live = await readLive(ctx.kb);
      render();
    },
    refresh() {},
    get stats() { return stats; },
  };
}
