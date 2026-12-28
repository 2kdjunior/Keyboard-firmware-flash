// Polling rate on the MAD68 HE Limited (Soul 2.10, Settings page) and the
// other MadLions V1 boards (3.0). They start at 1000 Hz, so a bar
// (#fastbar) offers 8000 Hz once: one press, or never again.
//
// The board's chip has a high-speed USB port (its stock MadLions firmware
// runs at 8000 Hz). Soul runs it at full speed, 1000 Hz, unless the saved
// USB speed says high speed: command 0xB7 USB_SPEED.
//   get: [1] 0 -> [1] setting (0 full, 1 high), [2] the link is high speed
//        now, [3] this board can do high speed, [4] the last high-speed try
//        failed (since power-up), [5] this start runs the high-speed port
//   set: [1] 1, [2] 0/1 -> the same, and [6] 1 = it restarts in a moment
// A high-speed start that no PC sets up within 3 s goes back to 1000 Hz by
// itself (fw/src/hardware/stm32f405xx/usb_hs.c). Boards without the command
// (Soul AT32 has its own rates: polling.mjs) refuse it: nothing shows.
// No browser APIs in the pure part, so the tests can run it in Node.
import { addStyle } from "./ui208.mjs";

export const CMD_USB_SPEED = 0xb7;
export const HELP = "8000 Hz: faster. If your PC or USB port can't keep up, the keyboard goes back to 1000 Hz by itself.";

export function parseUsbSpeed(r) {
  return { setting: r[1] ? 1 : 0, highNow: !!r[2], canHs: !!r[3], fellBack: !!r[4], hsPort: !!r[5], restart: !!r[6] };
}

// What the row shows: { show, rate (the saved choice), now (Hz in effect), note }
export function usbSpeedView(s) {
  if (!s || !s.canHs) return { show: false, rate: 1000, now: 1000, note: "" };
  const now = s.highNow ? 8000 : 1000;
  let note;
  if (!s.setting) note = "Running at 1000 Hz now.";
  else if (s.highNow) note = "Running at 8000 Hz now.";
  else if (s.fellBack) note = "8000 Hz didn't work on this USB port, so the keyboard went back to 1000 Hz. Plug it into a port on the back of the PC, then pick 8000 Hz again.";
  else if (s.hsPort) note = "Running at 1000 Hz now: the PC, or a USB hub or front-panel port in between, can't do more. Plug it straight into a port on the back of the PC for 8000 Hz.";
  else note = "8000 Hz is picked. Unplug the keyboard and plug it back in to use it.";
  return { show: true, rate: s.setting ? 8000 : 1000, now, note };
}

// Is 8000 Hz worth offering? Only where the keyboard can and nobody picked it
// yet: one that fell back has it picked (setting 1), and the row says why
export const offers8k = (s) => !!s && s.canHs && !s.setting && !s.highNow;
export const OFFER = "This keyboard can answer the PC 8000 times a second instead of 1000. A press then waits up to 0.13 ms for the PC, not up to 1 ms. It goes back by itself if your PC can't keep up.";

// The keyboards whose owner said no, or picked a rate by hand: not asked again
const KEPT = "soulhe-keep-rate";
const store = () => { try { return globalThis.localStorage || null; } catch { return null; } };
const keptIds = () => { try { return JSON.parse(store()?.getItem(KEPT) || "[]"); } catch { return []; } };
export const keepsRate = (id) => keptIds().includes(id);
export function keepRate(id) {
  const ids = keptIds();
  if (!ids.includes(id)) try { store()?.setItem(KEPT, JSON.stringify([...ids, id].slice(-50))); } catch { /* full: asked again */ }
}

export async function readUsbSpeed(kb) {
  return parseUsbSpeed(await kb.cmd(CMD_USB_SPEED, 0));
}

export async function setUsbSpeed(kb, rate) {
  return parseUsbSpeed(await kb.cmd(CMD_USB_SPEED, 1, rate === 8000 ? 1 : 0));
}

const label = (r) => `${r.toLocaleString("en-US")} Hz (every ${1000 / r} ms)`;

addStyle("f10-usbspeed", `#usbspeedrow small { display:block; } #pollrow.hidden + #usbspeedrow { border-top:0; padding-top:0; }`);

// ctx: the page's ctx208 (kb, $, status, pretend); more: { sleepMs,
// hidDevices, device(), reconnect(), setBusy(on), changed() (another rate, or
// the offer was turned down) }
export function createUsbSpeed(ctx, more) {
  const { $ } = ctx;
  if (!$("usbspeedrow")) {
    $("pollrow").insertAdjacentHTML("afterend", `<div class="lrow hidden" id="usbspeedrow"><div><b>Polling rate</b>`
      + `<small id="usbspeedwhy">${HELP}</small><small id="usbspeednow"></small></div><div class="pollctl">`
      + `<select id="usbspeedrate" aria-label="Polling rate">${[1000, 8000].map((r) => `<option value="${r}">${label(r)}</option>`).join("")}</select>`
      + `<button id="usbspeedsave" disabled>Use this rate</button></div></div>`);
  }
  const row = $("usbspeedrow");
  let saved = null, gen = 0, now = null, nowKb = null, busy = false;

  // The bar, on every page of a keyboard until it is answered (on one page only,
  // the picture jumped when you changed page). Not on the first page: the
  // wizard has one thing to do there
  const bar = $("fastbar"), id = () => (ctx.pretend ? "pretend" : ctx.kbId || "any");
  const page = () => {
    if (!bar) return;
    // (one question at a time: not over the first steps or an update)
    const quiet = ["firstrun", "updbar", "backbar"].every((x) => !$(x) || $(x).classList.contains("hidden"));
    const on = !!ctx.kb && nowKb === ctx.kb && ctx.page() !== "home" && quiet && offers8k(now) && !keepsRate(id());
    bar.classList.toggle("hidden", !on);
    if (on) $("fasttext").textContent = OFFER;
    for (const b of bar.querySelectorAll("button")) b.disabled = busy;
  };
  $("fastgo")?.addEventListener("click", () => use8000());
  $("fastno")?.addEventListener("click", () => {
    keepRate(id());
    page();
    ctx.status("It stays at 1000 Hz. You can change that in Settings, Polling rate.", "ok");
    more.changed?.();
  });

  async function draw() {
    const my = ++gen;
    delete row.dataset.ready;
    const kb = ctx.kb;
    const s = kb ? await readUsbSpeed(kb).catch(() => null) : null;
    if (my !== gen) return;
    now = s; nowKb = kb; page();
    const v = usbSpeedView(s);
    row.classList.toggle("hidden", !v.show);
    saved = v.show ? v.rate : null;
    if (v.show) {
      $("usbspeedrate").value = String(v.rate);
      $("usbspeedrate").disabled = false;
      $("usbspeedsave").disabled = true;
      $("usbspeednow").textContent = v.note;
    }
    row.dataset.ready = "1";
  }

  const setBusy = (on) => { busy = on; more.setBusy(on); page(); };

  // The keyboard drops off USB about 0.25 s after its reply, then comes
  // back (reconnect waits for it: a failed 8000 Hz try takes 3 s more)
  async function waitBack() {
    const was = more.device();
    for (let t = 0; t < 2000 && was; t += 50) {
      if (!(await more.hidDevices()).includes(was)) break;
      await more.sleepMs(50);
    }
    await more.reconnect();
    return !!ctx.kb;
  }

  async function apply(rate = +$("usbspeedrate").value) {
    const kb = ctx.kb;
    if (!kb || busy || saved === null || rate === saved) return;
    setBusy(true);
    $("usbspeedsave").disabled = true; $("usbspeedrate").disabled = true;
    let s;
    try {
      s = await setUsbSpeed(kb, rate);
    } catch (e) {
      setBusy(false);
      ctx.status(`The polling rate was not changed: ${e.message}`, "bad");
      return draw();
    }
    now = null;   // (answered: the bar goes now, draw() asks the keyboard again)
    if (!s.restart || ctx.pretend) {
      setBusy(false);
      ctx.status(`Polling rate ${rate.toLocaleString("en-US")} Hz saved.`, "ok");
      await draw();
      return more.changed?.();
    }
    ctx.status(`Polling rate ${rate.toLocaleString("en-US")} Hz saved. The keyboard is restarting: keep your hands off the keys…`);
    const back = await waitBack().catch(() => false);
    setBusy(false);
    if (!back) {
      ctx.status("The keyboard hasn't come back yet. Unplug it and plug it back in.", "bad");
      return;
    }
    const is = await readUsbSpeed(ctx.kb).catch(() => null);
    const v = usbSpeedView(is);
    if (is && v.now === rate) ctx.status(`The keyboard is back at ${rate.toLocaleString("en-US")} Hz.`, "ok");
    else if (is) ctx.status(v.note, "bad");
    await draw();
    more.changed?.();
  }
  const use8000 = () => apply(8000).catch((e) => { setBusy(false); ctx.status(e.message, "bad"); });

  $("usbspeedrate").addEventListener("change", () => { $("usbspeedsave").disabled = saved === null || +$("usbspeedrate").value === saved; });
  $("usbspeedsave").addEventListener("click", () => {
    // (picked by hand: no more questions about it)
    if (ctx.kb) keepRate(id());
    apply().catch((e) => { setBusy(false); ctx.status(e.message, "bad"); });
  });
  return {
    connect: () => draw(),
    refresh() { page(); },
    page, apply, use8000,
    // The owner wants to stay at 1000 Hz
    get stays() { return keepsRate(id()); },
  };
}
