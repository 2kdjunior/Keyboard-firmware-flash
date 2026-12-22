// "USB link" card on the Settings page (firmware 2.10, command 0xB3): does
// the PC pick up every key report on time? The keyboard itself measures how
// long each report waits for the PC, and polls the PC missed.
import { esc, addStyle } from "./ui208.mjs";
import { usbStats, usbVerdict, pollHz } from "./proto210.mjs";

addStyle("f10-usb", `
  #usbbox .usb-v { font-size:15px; margin:8px 0 4px; }
  #usbbox .usb-v.ok b { color:var(--ok, #5fd08a); } #usbbox .usb-v.bad b { color:var(--warn, #f1c466); }
  #usbgo { margin-left:auto; }
  #usbbox .facts { margin:8px 0 0; }
`);

const ms = (us) => (us / 1000).toFixed(2) + " ms";
const num = (n) => n.toLocaleString("en-GB");
// "0.125 ms (8000 Hz)"
const every = (hz) => `${1000 / hz} ms (${hz} Hz)`;

export function createUsbLink(ctx) {
  const { $ } = ctx;
  let box = $("usbbox");
  if (!box && typeof document !== "undefined") {
    const after = $("calibbox");
    if (after) { box = document.createElement("div"); box.id = "usbbox"; box.className = "auto f8-box"; after.after(box); }
  }
  let stats = null, supported = false, busy = false, numsOpen = false;

  function render() {
    if (!box) return;
    if (!ctx.kb) { box.innerHTML = ""; return; }
    const head = `<h4><span>USB link</span>${supported ? `<button class="small" id="usbgo" ${busy ? "disabled" : ""}>${stats ? "Check again" : "Check the USB link"}</button>` : ""}</h4>`;
    if (!supported) { box.innerHTML = head + `<p class="note f8-old">This needs Soul firmware 2.10. Install it from the Home page; your settings stay.</p>`; return; }
    let body = "";
    if (stats) {
      const v = usbVerdict(stats), hz = pollHz(stats);
      const common = `<div class="fact"><b>${ms(stats.scanToReportUs)}</b><span>From a key's reading to its report</span></div>
          <div class="fact"><b>${num(stats.scansPerS)}</b><span>Key readings a second</span></div>`;
      body = v
        ? `<p class="usb-v ${v.ok ? "ok" : "bad"}"><b>${esc(v.text)}</b></p>
        <details class="tuck" id="usbnums" ${numsOpen ? "open" : ""}><summary>The numbers (${ms(stats.hostWaitUs)} average wait)</summary><div class="facts">
          <div class="fact"><b>${ms(stats.hostWaitUs)}</b><span>A report waits for the PC, on average (the PC asks every ${every(hz)})</span></div>
          <div class="fact"><b>${ms(stats.hostWaitMaxUs)}</b><span>The longest wait</span></div>
          <div class="fact"><b>${num(stats.missedPerS)}</b><span>Times a second the PC didn't ask</span></div>
          ${common}
        </div></details>`
        // Older Soul AT32: the wait was timed a whole key scan late, so it
        // and the missed polls are left out (they looked bad on every port)
        : `<p class="usb-v old">The PC asks every ${every(hz)}. Update Soul on the Home page to check the wait.</p>
        <details class="tuck" id="usbnums" ${numsOpen ? "open" : ""}><summary>Why there is no verdict</summary><div class="facts">
          <p class="note">This keyboard's Soul timed each report's wait one key scan late, so every port looked slow. The update times it when the PC takes the report.</p>
          ${common}
        </div></details>`;
    }
    box.innerHTML = head + body;
    $("usbgo").addEventListener("click", check);
    $("usbnums")?.addEventListener("toggle", (e) => { numsOpen = e.target.open; });
  }

  async function check() {
    busy = true; render();
    try { stats = await usbStats(ctx.kb); } catch (e) { ctx.status(e.message, "bad"); }
    busy = false; render();
  }

  return {
    async connect() {
      stats = null;
      try { stats = ctx.kb ? await usbStats(ctx.kb) : null; supported = !!stats; } catch { supported = false; }
      render();
    },
    refresh() {},
    get stats() { return stats; },
  };
}
