// The parts of the "watch the maker's updater" way, loaded only when needed:
//   app/recordui.mjs        mountRecorder(el, { vid, pid, onTrace })
//   app/learn/learn.mjs     readTrace, learn, canCarry, replay
//   app/learn/link.mjs      opens the keyboard for replay
//   app/anyfw.mjs           soulFor, findBootEntry
// A missing part gives a plain sentence, never a broken page.
import { sha256 } from "./store.mjs";
import { SOUL_USB } from "../devices.mjs";

export class Missing extends Error {}
const LOAD = {
  record: () => import("../recordui.mjs"),
  learn: () => import("../learn/learn.mjs"),
  link: () => import("../learn/link.mjs"),
  anyfw: () => import("../anyfw.mjs"),
};
const WHAT = { record: "The recorder", learn: "The part that learns from a recording", link: "The part that writes to the keyboard", anyfw: "The part that makes Soul fit your chip" };

// Where the program itself starts in a stock image: some makers put a header in front
export function startOf(b, base) {
  const w = (o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
  for (const o of [0, 0x100, 0x200, 0x400, 0x800, 0x1000]) {
    if (o + 8 > b.length) break;
    const sp = w(o), pc = w(o + 4);
    if (((sp & 0x2ffc0000) >>> 0) === 0x20000000 && pc & 1 && pc >= base + o && pc < base + b.length) return base + o;
  }
  return base;
}

export function createEngine({ mods = {}, hid = globalThis.navigator?.hid, usb = globalThis.navigator?.usb } = {}) {
  const got = {};
  async function part(id) {
    if (got[id]) return got[id];
    try { return (got[id] = await (mods[id] || LOAD[id])()); }
    catch (e) { console.debug("[addkb]", id, e); throw new Missing(`${WHAT[id]} is not in this version of Soul HE. Nothing was changed.`); }
  }

  // The maker's firmware the recording held, or the owner's file checked
  // against what was learned
  async function checkStock(learned, bytes) {
    const m = await part("learn");
    if ((await sha256(bytes)) === learned.stock?.sha256) return { ok: true, same: true };
    // Another version for the same keyboard is fine as long as the description can carry it
    const c = m.canCarry(learned.template, bytes);
    return c.ok ? { ok: true, same: false } : { ok: false, why: "That file does not fit what was learned about this keyboard. Nothing was changed." };
  }

  // Soul for this keyboard: { ok, why, bytes, notes, back }. back true: Soul
  // knows how to hand the keyboard to the maker's updater again. false: only by
  // wiping its own start (or not at all), so the owner has to agree first.
  async function soulFor({ chip, stock, template }) {
    const m = await part("anyfw"), l = await part("learn");
    const base = stock.base >>> 0, appOrigin = template.app ?? startOf(stock.bytes, base);
    const ask = { chip, appOrigin, stock: { bytes: stock.bytes, base }, flashKB: template.flashKB, ramKB: template.ramKB };
    let s = await m.soulFor(ask);
    if (!s?.ok && s?.need === "selfErase") s = await m.soulFor({ ...ask, selfErase: true });
    if (!s?.ok) return { ok: false, why: s?.why || "Soul does not fit this keyboard." };
    const c = await l.canCarry(template, s.bytes);
    if (!c.ok) return { ok: false, why: c.why || "The maker's updater would not take a firmware of this size." };
    return { ok: true, bytes: s.bytes, back: s.back === "maker" || s.back === "rom" };
  }

  // Soul hands the keyboard over to the maker's updater (its LEAVE command)
  async function leaveSoul() {
    const d = (await hid.getDevices()).find((x) => x.vendorId === SOUL_USB.vendorId && x.productId === SOUL_USB.productId && x.collections?.some((c) => c.usagePage === SOUL_USB.usagePage));
    if (!d) return;
    if (!d.opened) await d.open();
    const p = new Uint8Array(64); p[0] = 0xd7;
    await d.sendReport(0, p).catch(() => {});   // it restarts at once
  }

  // Writes bytes the way the maker's updater does. from: "stock" (the maker's
  // firmware runs), "soul" (Soul runs), "updater" (already waiting there)
  async function write({ template, bytes, vid, pid, from = "stock", onProgress = () => {}, log = () => {} }) {
    const l = await part("learn"), k = await part("link");
    if (from === "soul") { await leaveSoul(); from = "updater"; }
    const link = await k.openLink({ template, vid, pid, from, hid, usb });
    try { return await l.replay(template, bytes, link, { onProgress, log, from }); }
    finally { try { await link.close?.(); } catch { /* it restarted */ } }
  }
  return { part, checkStock, soulFor, write };
}
