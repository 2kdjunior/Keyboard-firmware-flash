// Soul Instant 68 screens (app/instant.mjs has the facts):
//  - "Load Soul Instant 68" on the recovery-mode card: the first load of a
//    new board, a load that stopped half way, or a load after BOOT;
//  - the update of a running one, straight on, settings kept;
//  - Processors: how the three key processors are doing (Home after a load
//    or when something is wrong, and always on the Settings page).
//
// ctx: { $, status(text, kind), desktop, flashShow(on, title, frac, text),
//        setBusy(on), sleepMs(ms), link() -> the Soul Instant 68 connected or
//        null, waitSoul(ms) -> its USB device or null, connect(device),
//        soulCount() -> Soul keyboards plugged in, savedCopy() -> the
//        whole-chip copy at32ui keeps ({ bytes }) or null, rescan() }
import { sameChip } from "./safewrite.mjs";
import { Dfu, ARTERY_DFU, describeDump } from "./dfu.mjs";
import {
  FIRMWARE_INSTANT, CHIP_SIZE, FLASH, PAGE, SIDES, checkFile, readHeader, whatIsOn, loadPlan, readProcessors, summary,
} from "./instant.mjs";

const LOADING_KEY = "soulhe-instant-loading";   // { update, wipe } while a load is not finished
const NAME = "Soul Instant 68";
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const n0 = (v) => v.toLocaleString("en-US");

export function createInstantUI(ctx) {
  const { $, status, desktop } = ctx;
  let running = false;
  let last = null, before = null, fresh = false;   // the processors as last read; fresh: right after a load
  let loading = null;
  try { loading = JSON.parse(localStorage.getItem(LOADING_KEY) || "null"); } catch { /* unreadable */ }
  function setLoading(v) {
    loading = v;
    try { if (v) localStorage.setItem(LOADING_KEY, JSON.stringify(v)); else localStorage.removeItem(LOADING_KEY); } catch { /* full */ }
  }

  const isDfu = (d) => d.vendorId === ARTERY_DFU.vendorId && d.productId === ARTERY_DFU.productId;
  async function loaders() {
    if (!("usb" in navigator)) return [];
    try { return (await navigator.usb.getDevices()).filter(isDfu); } catch { return []; }
  }
  async function bundled() {
    const f = FIRMWARE_INSTANT.file;
    const b = desktop ? await desktop.readBundled(f) : new Uint8Array(await (await fetch(f)).arrayBuffer());
    checkFile(b);
    return b;
  }

  //--------------------------------------------------------------------
  // Loading
  //--------------------------------------------------------------------
  // The part of the recovery-mode card that is about this keyboard. The other
  // half of the card (save, Soul AT32) is hidden while a load is unfinished.
  function section(dev) {
    const div = document.createElement("div");
    div.className = "instantload";
    div.innerHTML = loading
      ? `<b>Loading ${NAME} is not finished</b><small>Press the button to finish it.${loading.update ? " Its settings are still on it." : ""}</small>`
      : `<b>Did you build this keyboard yourself, as a ${NAME}?</b><small>One press loads all four processors. A new, empty chip is fine. Never use it on a keyboard you bought.</small>`;
    const row = document.createElement("div");
    row.className = "row";
    const button = (text, fn, primary) => {
      const b = document.createElement("button");
      b.textContent = text; if (primary) b.className = "primary";
      b.addEventListener("click", fn);
      row.appendChild(b);
    };
    button(loading ? `Finish loading ${NAME}` : `Load ${NAME}`, () => guarded(() => load(dev)), !!loading);
    if (loading) button("This is another keyboard", () => { setLoading(null); ctx.rescan(); }, false);
    div.appendChild(row);
    return div;
  }

  // One load at a time; an error is said, and the card is drawn again
  async function guarded(fn) {
    if (running) return;
    running = true;
    try { await fn(); } catch (e) { ctx.flashShow(false); status(e.message, "bad"); } finally {
      running = false; ctx.setBusy(false); ctx.flashShow(false);
      await ctx.rescan();
    }
  }

  async function open(dev) {
    const dfu = new Dfu(dev);
    try { await dfu.open(); } catch (e) {
      throw new Error(`Could not open the keyboard's USB loader (${e.message}).${desktop?.installRecoveryDriver ? " Press Install the recovery driver (Windows needs it once), then unplug the keyboard, hold BOOT and plug it back in." : ""}`);
    }
    if (dfu.chip?.id !== "at32f405-256") {
      await dev.close().catch(() => {});
      throw new Error(`This chip is not the one on a ${NAME} (${dfu.chip?.name || "unknown"}). Nothing was written.`);
    }
    return dfu;
  }

  async function load(dev) {
    if (!loading && !confirm(`Load ${NAME} ${FIRMWARE_INSTANT.version}?\n\nOnly for the ${NAME} you built yourself. An empty chip can't say which board it is on, so make sure no other keyboard is waiting in recovery mode.\n\nIt takes about a minute. Keep the keyboard plugged in.`)) return;
    if ((await loaders()).length > 1) throw new Error("Two keyboards are in recovery mode. Unplug the other one first. Nothing was written.");
    ctx.setBusy(true);
    const title = `Loading ${NAME} ${FIRMWARE_INSTANT.version}`;
    ctx.flashShow(true, title, 0, "Looking at the chip");
    const file = await bundled();
    const dfu = await open(dev);
    await write(dfu, file, title, false);
    await comeBack(title);
  }

  // Look at the chip, write what is needed, read it back, start it.
  // update: only a chip that already is a Soul Instant 68 is written.
  async function write(dfu, file, title, update) {
    const read = async (len, from, to, text) => {
      try { return await dfu.read(FLASH, len, (f) => ctx.flashShow(true, title, from + f * (to - from), text)); } catch (e) {
        throw e.locked ? new Error("This chip is locked, so it is not a new one. Nothing was written.") : e;
      }
    };
    let chip = await read(4096, 0, 0.02, "Looking at the chip"), kind = whatIsOn(chip, file), wipe = false;
    const begun = !!readHeader(chip);   // everything a load erases is erased before this is written
    if (kind !== "ours" || (!update && !begun)) {
      if (update) throw new Error(`The keyboard in recovery mode is not a ${NAME}. Nothing was written.`);
      chip = await read(CHIP_SIZE, 0.02, 0.15, "Checking that the chip is empty");
      kind = whatIsOn(chip, file);
    }
    // All that is on the chip is in the saved copy of another firmware (or is this file already)
    const inCopy = () => { const saved = ctx.savedCopy(); return !!saved && !readHeader(saved.bytes) && sameChip(chip, saved.bytes, file, 1); };
    // The start-up check and no program: a load that stopped. What is after the
    // program: another firmware's rest (that wipe is still owed), or a Soul
    // Instant 68's settings. The note of a wipe can be about another board
    if (kind === "ours" && !begun && !update && chip.subarray(Math.ceil(file.length / PAGE) * PAGE).some((v) => v !== 0xff))
      wipe = inCopy() || (!!loading?.wipe && confirm(`Did this keyboard hold another firmware before ${NAME}?\n\nOK: everything on it is erased and ${NAME} goes on.\nCancel: ${NAME} goes on and the settings on it stay.`));
    if (kind === "locked") throw new Error("This chip hides its memory, so it is not a new one. Nothing was written.");
    if (kind === "other") {
      const text = describeDump(chip).text;
      if (!inCopy())
        throw new Error(`This chip already holds another firmware (${text.replace(/\.$/, "")}), so it is not a new ${NAME}. Nothing was written. If it really is yours, press Save the whole chip first, then load again.`);
      if (!confirm(`This chip holds another firmware:\n${text}\n\nThe copy you saved can put it back. Replace everything on the chip with ${NAME}?`)) throw new Error("Nothing was written.");
      wipe = true;
    }
    setLoading({ update: kind === "ours" && !wipe, wipe });
    const plan = loadPlan(chip, file, { wipe }), total = plan.reduce((a, [, b]) => a + b.length, 0);
    let done = 0;
    // The cable, or the chip, gave up on the way: what to do next
    const orStopped = async (p) => {
      try { return await p; } catch (e) {
        throw new Error(`Loading stopped half way (${e.message.replace(/\.$/, "")}). Unplug the keyboard, wait five seconds and plug it back in, then press Finish loading ${NAME}. If it doesn't show up here, hold BOOT while you plug it in.`);
      }
    };
    for (const [addr, bytes] of plan) await orStopped((async () => {
      await dfu.write(addr, bytes, (f) => ctx.flashShow(true, title, 0.15 + 0.55 * (done + f * bytes.length) / total, `Writing ${Math.round(100 * (done + f * bytes.length) / total)}%`));
      done += bytes.length;
    })());
    const [at, tail] = plan[plan.length - 1], len = at - FLASH + tail.length;
    const back = await orStopped(dfu.read(FLASH, len, (f) => ctx.flashShow(true, title, 0.7 + 0.2 * f, `Checking ${Math.round(f * 100)}%`)));
    if (!back.every((v, i) => v === (i < file.length ? file[i] : 0xff))) throw new Error(`The chip does not hold what was written. Leave the keyboard plugged in and press Finish loading ${NAME}.`);
    ctx.flashShow(true, title, 0.9, "Starting the keyboard");
    await dfu.leave();
    setLoading(null);
  }

  // After the start the USB processor loads the key processors before it shows
  // up on USB: about 2 seconds when all is well, longer when one won't answer
  async function comeBack(title) {
    ctx.flashShow(true, title, 0.93, "The keyboard is loading its three key processors");
    const dev = await ctx.waitSoul(30000);
    if (!dev) {
      status(`${NAME} ${FIRMWARE_INSTANT.version} is written and checked, but the keyboard has not come back yet. Unplug it, wait five seconds and plug it back in without touching BOOT.${desktop ? "" : " Then press Connect the keyboard."}`, "bad");
      return;
    }
    fresh = true;
    ctx.flashShow(false);   // before it connects: that sets which buttons work
    await ctx.connect(dev);
    await refresh(true);
    if (last) { const s = summary(last, before); status(`${NAME} ${FIRMWARE_INSTANT.version} is loaded. ${s.text}`, s.level === "bad" ? "bad" : "ok"); }
  }

  // A newer program on a running keyboard: it goes to the chip's USB loader by
  // itself (no BOOT button, case closed)
  async function update(kb) {
    if (running) return;
    running = true;
    try {
      if ((await loaders()).length) throw new Error("Another keyboard is plugged in and in recovery mode. Unplug it first, so the update goes to the right keyboard. Nothing was changed.");
      const title = `Updating ${NAME} to ${FIRMWARE_INSTANT.version}`, file = await bundled();
      ctx.setBusy(true);
      ctx.flashShow(true, title, 0, "Restarting the keyboard for the update");
      try { await kb.cmd(2); } catch { /* restarting */ }   // libhmk COMMAND_BOOTLOADER; settings are saved first
      let dev = null;
      for (let t = 0; t < 15000 && !dev; t += 250) {
        await ctx.sleepMs(250);
        const all = await loaders();
        if (all.length > 1) throw new Error("Two keyboards are in recovery mode now. Nothing was written. Unplug both, then plug this one back in: it starts again as before.");
        [dev] = all;
      }
      if (!dev) throw new Error("The keyboard did not show up for the update, so nothing was written. Unplug it and plug it back in: it starts again as before.");
      await write(await open(dev), file, title, true);
      await comeBack(title);
    } finally { running = false; ctx.setBusy(false); ctx.flashShow(false); }
  }

  async function toLoader(kb) {
    if (!confirm("Restart the keyboard in recovery mode?\n\nIt stops typing until something is loaded, or until you unplug it and plug it back in.")) return;
    try { await kb.cmd(2); } catch { /* restarting */ }
    await ctx.sleepMs(2000);
    await ctx.rescan();
  }

  //--------------------------------------------------------------------
  // Processors
  //--------------------------------------------------------------------
  function html(st) {
    const s = summary(st, before), chip = { ok: "Works", warn: "Look", bad: "Not working" };
    const line = (name, level, text, fix) => `<div class="lrow procrow"><div><b>${name}</b><small>${esc(text)}${fix ? ` ${esc(fix)}` : ""}</small></div><span class="chip ${level}">${chip[level]}</span></div>`;
    return `<p class="note procsum" style="margin:0 0 6px">${esc(s.text)}</p>
      ${line("USB and deciding", "ok", "Working: it is the one this program talks to.", "")}
      ${st.readers.map((r, i) => line(SIDES[i], s.readers[i].level, s.readers[i].text, s.readers[i].fix)).join("")}
      <div class="row" style="margin-top:12px"><button data-proc="again">Check again</button></div>
      <details class="tuck"><summary>Numbers since the keyboard was plugged in</summary>
        <table class="proctable"><tr><th></th><th>Program</th><th>Good readings</th><th>Damaged</th><th>Missed</th><th>Went quiet</th></tr>
        ${st.readers.map((r, i) => `<tr><td>${SIDES[i]}</td><td>${r.build || "not told yet"}</td><td>${n0(r.good)}</td><td>${n0(r.bad)}</td><td>${n0(r.missed)}</td><td>${n0(r.silences)}</td></tr>`).join("")}</table>
        <p class="note">The USB processor carries key program ${st.carried}. ${st.readers.some((r) => r.load === 3) ? "At this start it loaded it into: " + st.readers.filter((r) => r.load === 3).map((r) => SIDES[r.n - 1].toLowerCase()).join(", ") + "." : "Nothing had to be loaded at this start."}${st.readers.some((r) => r.load === 4) ? " Codes for the build notes: " + st.readers.filter((r) => r.load === 4).map((r) => `reader ${r.n}: error ${r.error}, 0x${r.detail.toString(16)}`).join("; ") + "." : ""}</p>
      </details>`;
  }

  function draw() {
    const box = $("procbox"), group = $("procgroup"), home = $("prochome");
    const on = !!(last && ctx.link());
    group.classList.toggle("hidden", !on);
    const level = on ? summary(last, before).level : "ok";
    home.classList.toggle("hidden", !on || !(fresh || level !== "ok"));
    if (!on) { box.innerHTML = ""; home.innerHTML = ""; return; }
    box.innerHTML = html(last);
    home.innerHTML = `<h4>Processors</h4>${html(last)}`;
    home.classList.toggle("on", level === "ok");
    for (const b of document.querySelectorAll('[data-proc="again"]')) b.addEventListener("click", () => refresh(true).catch((e) => status(e.message, "bad")));
  }

  // Two looks a moment apart: what goes wrong now, not what once did
  async function refresh(twice = false) {
    const kb = ctx.link();
    if (!kb) { last = before = null; fresh = false; draw(); return; }
    try {
      const a = await readProcessors(kb);
      if (twice) { await ctx.sleepMs(500); before = a; last = await readProcessors(kb); } else { before = null; last = a; }
    } catch (e) {
      last = before = null; draw();
      if (ctx.link() === kb) status(e.message, "bad");
      return;
    }
    if (ctx.link() !== kb) { last = before = null; }   // unplugged or swapped meanwhile
    draw();
  }
  // A keyboard connected (or went): called by the page after it has read it
  async function connected() { if (!ctx.link()) fresh = false; await refresh(!!ctx.link()); }

  return { section, update, toLoader, refresh, connected, get unfinished() { return !!loading; }, get state() { return last; } };
}
