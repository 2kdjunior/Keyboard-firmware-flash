// Polling rate for Soul AT32 boards on high-speed USB (Settings page).
//
// The rate lives in libhmk's saved options (GET_OPTIONS 9 / SET_OPTIONS 10):
// bit 2 high_polling_rate_enabled, bits 12..13 poll_slower (fw/include/
// usb_poll.h). On a high-speed link the HID endpoints ask for 8000 >>
// poll_slower reports a second (bInterval 1..4 in 125 us microframes); on a
// full-speed link 1000, whatever is saved. A new rate: the keyboard sends its
// reply, leaves the bus for 0.1 s and comes back with the new descriptors (no
// restart). INFO (0xD8) [40] link (1 full speed, 2 high speed), [41] rate in
// effect in thousands, [42..43] key reads a second (at32finder.mjs info()).
// 16,000 Hz (two halves, 0xBC: lanes.mjs) is on the list when the keyboard
// can do it.
// No browser APIs in the pure part, so the tests can run it in Node.
import { LANES_RATE, readLanes, setLanes } from "./lanes.mjs";

export const POLL_BITS = 0x3004;
export const RATES = [8000, 4000, 2000, 1000];

// Saved options -> the rate a high-speed link gets
export function rateFromOptions(raw) {
  if (!(raw & 4)) return 1000;
  return 8000 >> ((raw >> 12) & 3);
}

// Saved options with this rate (every other option kept)
export function optionsWithRate(raw, rate) {
  const i = RATES.indexOf(rate);
  if (i < 0) throw new Error(`No such polling rate: ${rate}`);
  return (raw & ~POLL_BITS & 0xffff) | 4 | (i << 12);
}

// What the Settings page can offer, from INFO:
// { show, rates, locked, why }
// info.hsCapable: the board has a high-speed port it can switch to (the
// MAD68 HE Limited, 0xB7: usbspeed.mjs), so 1000 Hz is never "the wiring".
// The wiring line is only true of Soul AT32 boards wired to the chip's
// full-speed port.
// lanes: readLanes' answer (null: this keyboard can't)
export function pollChoices(info, lanes = null) {
  if (!info || !info.usbSpeed) return { show: false, rates: [], locked: true, why: "" };
  if (info.usbSpeed === 2) return { show: true, rates: lanes ? [LANES_RATE, ...RATES] : RATES, locked: false, why: "" };
  return {
    show: true, rates: [1000], locked: true,
    why: info.usbPort === 2
      ? "The keyboard is connected at full speed right now (a USB 1.1 port or hub), which tops out at 1000 Hz. Plug it straight into a USB port on the PC to get up to 8000 Hz."
      : info.hsCapable
        ? "The keyboard runs at full speed (1000 Hz) right now. Pick 8000 Hz under Polling rate to use its faster port."
        : "This keyboard's USB connection runs at full speed, which tops out at 1000 Hz. That is a limit of how the board is wired, not a setting.",
  };
}

// The honest part: keys are read this often, whatever the polling rate. A
// press waits up to one pass of the keys, then up to one poll.
// compare: also say what the other end of the range would give (only where
// the board can change its rate)
export function readsLine(reads, rate, compare = true) {
  if (!reads) return "Soul is still counting how often it reads the keys. Open this page again in a moment.";
  const fmt = (x) => String(Math.round(x * 100) / 100);
  const pass = 1000 / reads, n = (r) => r.toLocaleString("en-US");
  const other = rate === 8000 ? 1000 : 8000;
  return `Soul reads every key about ${n(reads)} times a second (every ${fmt(pass)} ms). `
    + `A press reaches the PC within about ${fmt(pass + 1000 / rate)} ms at ${n(rate)} Hz`
    + (compare ? ` (${fmt(pass + 1000 / other)} ms at ${n(other)} Hz).` : ".")
    + (pass > 2000 / rate ? " Most of that is reading the keys, not the polling rate." : "");
}

// The rate the page shows: 16,000 Hz is 8000 Hz with the second half on
export const shownRate = (raw, lanes) => (lanes?.setting === 1 && rateFromOptions(raw) === 8000 ? LANES_RATE : rateFromOptions(raw));
export function lanesLine(lanes) {
  if (!lanes) return "";
  return lanes.setting === 2
    ? " Your PC didn't accept 16,000 Hz, so the keyboard went back to 8,000 Hz."
    : " 16,000 Hz splits the keys over two keyboards, so two keys pressed at once don't wait for each other.";
}

const label = (r) => (r === LANES_RATE ? "16,000 Hz (2 x 8,000 Hz)" : `${r.toLocaleString("en-US")} Hz (every ${1000 / r} ms)`);

// Soul AT32's INFO, the bytes this page needs (the same as at32finder.mjs
// info(); 0 everywhere on firmware without the rate bytes)
export async function readPollInfo(kb) {
  const r = await kb.cmd(0xd8);
  return { usbPort: r[3], usbSpeed: r[40] || 0, pollHz: (r[41] || 0) * 1000, keyReads: r[42] | (r[43] << 8) };
}

// ctx: { $, status, getKb, setBusy, reconnect, hidGone }
export function createPolling(ctx) {
  const { $ } = ctx;
  let saved = null, lanes = null;
  const rateNow = () => shownRate(saved, lanes);
  const row = () => $("pollrow");

  // One read at a time: the last one draws (data-ready once it has)
  let gen = 0;
  async function refresh() {
    const my = ++gen;
    delete row().dataset.ready;
    await draw(my);
    if (my === gen) row().dataset.ready = "1";
  }
  async function draw(my) {
    const kb = ctx.getKb();
    const info = kb ? await readPollInfo(kb).catch(() => null) : null;
    const two = info?.usbSpeed === 2 ? await readLanes(kb) : null;
    const c = pollChoices(info, two);
    if (my !== gen) return;
    row().classList.toggle("hidden", !c.show || !kb);
    if (!c.show || !kb) return;
    let opts = null;
    if (!c.locked) {
      try { opts = await kb.options(); } catch { opts = null; }
    }
    if (my !== gen) return;
    saved = opts; lanes = two;
    const now = c.locked ? 1000 : shownRate(saved ?? 4, lanes);
    $("pollrate").innerHTML = c.rates.map((r) => `<option value="${r}"${r === now ? " selected" : ""}>${label(r)}</option>`).join("");
    $("pollrate").disabled = c.locked || saved === null;
    $("pollsave").disabled = true;
    $("pollsave").classList.toggle("hidden", c.locked);
    $("pollwhy").textContent = c.locked ? c.why
      : "How often the PC asks the keyboard for key presses. The keyboard drops off USB for a moment when you change it." + lanesLine(lanes);
    // (one key's own wait: 16,000 Hz is 8000 Hz for it)
    $("pollreads").textContent = readsLine(info.keyReads, Math.min(now, 8000), !c.locked);
  }

  async function apply() {
    const kb = ctx.getKb(), rate = +$("pollrate").value;
    if (!kb || saved === null) return;
    if (rate === rateNow()) return;
    ctx.setBusy(true);
    $("pollsave").disabled = true; $("pollrate").disabled = true;
    try {
      if (lanes) await setLanes(kb, rate === LANES_RATE, rate);
      // (read again: the Windows key lock may have changed since the page was drawn)
      else await kb.setOptions(optionsWithRate(await kb.options(), rate));
      ctx.status(`Polling rate ${rate.toLocaleString("en-US")} Hz saved. The keyboard is reconnecting…`);
      // It leaves USB about 30 ms after its reply and is back 0.1 s later
      await ctx.hidGone(1500);
    } catch (e) {
      ctx.setBusy(false);
      ctx.status(`The polling rate was not changed: ${e.message}`, "bad");
      return refresh();
    }
    ctx.setBusy(false);
    // reconnect() (connectSoul) returns without throwing when the keyboard does
    // not show up, so a missing keyboard is not a thrown error
    let why = "";
    try {
      await ctx.reconnect();
      const back = ctx.getKb();
      if (!back) why = "it did not show up";
      else await readPollInfo(back);
    } catch (e) { why = e.message; }
    if (why) {
      ctx.status(`The polling rate was saved, but the keyboard did not come back: ${why}`, "bad");
      await refresh().catch(() => {});
      return;
    }
    if (rate === LANES_RATE && (await readLanes(ctx.getKb()))?.setting === 2)
      return ctx.status("Your PC didn't accept 16,000 Hz. The keyboard is back at 8,000 Hz.", "bad");
    ctx.status(`The keyboard is back at ${rate.toLocaleString("en-US")} Hz.`, "ok");
  }

  $("pollrate").addEventListener("change", () => { $("pollsave").disabled = saved === null || +$("pollrate").value === rateNow(); });
  $("pollsave").addEventListener("click", () => apply().catch((e) => ctx.status(e.message, "bad")));
  return { refresh, apply };
}
