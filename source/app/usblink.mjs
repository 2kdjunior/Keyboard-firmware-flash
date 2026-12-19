// "USB link" card on the Keyboard page (firmware 2.10, command 0xB3): does
// the PC pick up every key report on time? The keyboard itself measures how
// long each report waits for the PC, and polls the PC missed.
import { esc, addStyle } from "./ui208.mjs";
import { usbStats, usbVerdict } from "./proto210.mjs";

addStyle("f10-usb", `
  #usbbox .usb-v { font-size:15px; margin:8px 0 4px; }
  #usbbox .usb-v.ok b { color:var(--ok, #5fd08a); } #usbbox .usb-v.bad b { color:var(--warn, #f1c466); }
  #usbbox .facts { margin:8px 0 0; }
`);

const ms = (us) => (us / 1000).toFixed(2) + " ms";
const num = (n) => n.toLocaleString("en-GB");

export function createUsbLink(ctx) {
  const { $ } = ctx;
  let box = $("usbbox");
  if (!box && typeof document !== "undefined") {
    const after = $("calibbox");
    if (after) { box = document.createElement("div"); box.id = "usbbox"; box.className = "auto f8-box"; after.after(box); }
  }
  let stats = null, supported = false, busy = false;

  function render() {
    if (!box) return;
    if (!ctx.kb) { box.innerHTML = ""; return; }
    const head = `<h4>USB link</h4><p class="note" style="margin:4px 0 0">The keyboard times how long each key report waits for the PC to pick it up, and counts the times the PC didn't ask.</p>`;
    if (!supported) { box.innerHTML = head + `<p class="note f8-old">This needs Soul firmware 2.10. Install it from the Home page; your settings stay.</p>`; return; }
    let body = "";
    if (stats) {
      const v = usbVerdict(stats);
      const every = stats.highSpeed ? "0.125 ms (8000 Hz)" : "1 ms (1000 Hz)";
      body = `<p class="usb-v ${v.ok ? "ok" : "bad"}"><b>${esc(v.text)}</b></p>
        <div class="facts">
          <div class="fact"><b>${ms(stats.hostWaitUs)}</b><span>A report waits for the PC, on average (the PC asks every ${every})</span></div>
          <div class="fact"><b>${ms(stats.hostWaitMaxUs)}</b><span>The longest wait</span></div>
          <div class="fact"><b>${num(stats.missedPerS)}</b><span>Times a second the PC didn't ask</span></div>
          <div class="fact"><b>${ms(stats.scanToReportUs)}</b><span>From a key's reading to its report</span></div>
          <div class="fact"><b>${num(stats.scansPerS)}</b><span>Key readings a second</span></div>
        </div>`;
    }
    box.innerHTML = head + body + `<div class="row" style="margin-top:8px"><button class="small" id="usbgo" ${busy ? "disabled" : ""}>${stats ? "Check again" : "Check the USB link"}</button></div>`;
    $("usbgo").addEventListener("click", check);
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
