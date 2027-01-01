// The parts of the "watch the maker's updater" way, loaded only when needed:
//   app/recordui.mjs        mountRecorder(el, { vid, pid, onTrace })
//   app/learn/learn.mjs     readTrace, learn, canCarry, prepare, enter, replay
//   app/learn/link.mjs      hidLink, usbLink: the wire for replay
//   app/anyfw.mjs           soulFor, findBootEntry
// A missing part gives a plain sentence, never a broken page.
import { sha256 } from "./store.mjs";
import { SOUL_USB } from "../devices.mjs";
import { usbDescriptorsIn } from "../dfu.mjs";
import { makersParts, onlyOne, sameTwice, two } from "../safewrite.mjs";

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

// Every channel a description uses
function channels(v, out = []) {
  if (!v || typeof v !== "object") return out;
  if (!Array.isArray(v) && v.ch?.k) out.push(v.ch);
  for (const x of Object.values(v)) channels(x, out);
  return out;
}

// look: how often to look for it; first: it should be there; restart / leave: it is restarting
const WAIT = { look: 150, first: 4000, restart: 8000, leave: 25000 };

export function createEngine({ mods = {}, hid = globalThis.navigator?.hid, usb = globalThis.navigator?.usb, wait = {} } = {}) {
  const ms = { ...WAIT, ...wait };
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
    try { if (m.imageBytes) bytes = m.imageBytes(bytes); } catch (e) { return { ok: false, why: e.message }; }
    if ((await sha256(bytes)) === learned.stock?.sha256) return { ok: true, same: true, bytes };
    // Another version for the same keyboard is fine as long as the description can carry it
    const c = m.canCarry(learned.template, bytes), t = learned.template;
    // The file names the keyboard it is for: another model's would not come back to life
    const mine = [t?.enter?.from, t?.device].filter(Boolean), says = usbDescriptorsIn(bytes);
    if (c.ok && mine.length && says.length && !says.some((u) => mine.some((x) => x.vid === u.vid && x.pid === u.pid)))
      return { ok: false, why: "That file is for another keyboard. Nothing was changed." };
    return c.ok ? { ok: true, same: false, bytes } : { ok: false, why: "That file does not fit what was learned about this keyboard. Nothing was changed." };
  }
  // The form that may leave this PC: this keyboard's own answer bytes taken out
  async function shareFor(template) {
    const m = await part("learn");
    return m.saveTemplate ? JSON.parse(m.saveTemplate(template, { share: true })) : template;
  }

  // Soul for this keyboard: { ok, why, bytes, notes, back }. back true: Soul
  // knows how to hand the keyboard to the maker's updater again. false: only by
  // wiping its own start (or not at all), so the owner has to agree first.
  async function soulFor({ chip, stock, template }) {
    const m = await part("anyfw"), l = await part("learn");
    const info = template.image?.info, base = stock.base >>> 0;
    const appOrigin = template.app ?? (info ? base + (info.at || 0) : startOf(stock.bytes, base));
    // Never longer than what was recorded: what lies behind it (the maker's settings,
    // the factory calibration) is not in the recording, so it could not be put back.
    // (Flash size: anyfw's flashSize, from the stock file)
    const has = l.room?.(template), room = has && { recorded: has.recorded, most: has.recorded, longer: false, sizeFor: (n) => n };
    const D = template.device, romUpdater = D?.pid === 0xdf11 && [0x0483, 0x2e3c].includes(D.vid);   // the chip's own recovery mode
    const ask = { chip, appOrigin, romUpdater, stock: { bytes: stock.bytes, base }, flashKB: template.flashKB, ramKB: template.ramKB, room };
    let s = await m.soulFor(ask);
    if (!s?.ok && s?.need === "selfErase") s = await m.soulFor({ ...ask, selfErase: true });
    if (!s?.ok) return { ok: false, why: s?.why || "Soul does not fit this keyboard." };
    let bytes = s.bytes, c = await l.canCarry(template, bytes);
    if (!c.ok && c.code === "head" && s.image && l.prepare) { bytes = l.prepare(template, stock.bytes, s.image); c = await l.canCarry(template, bytes); }
    if (!c.ok) return { ok: false, why: c.why || "The maker's updater would not take a firmware of this size." };
    return { ok: true, bytes, small: !!s.small, notes: s.notes, back: s.back === "maker" || s.back === "rom" };
  }

  //------------------------------------------------------------------+
  // Getting hold of the keyboard
  //------------------------------------------------------------------+
  const nap = (n) => new Promise((r) => setTimeout(r, n));
  const isId = (d, id) => d.vendorId === id.vid && d.productId === id.pid;
  const uses = (cols) => (cols || []).map((c) => `${c.usagePage}:${c.usage}`).sort().join();
  const onUsb = (what) => channels(what).some((c) => /^(ctl|bulk)/.test(c.k));
  let straight = true;   // see ready()
  const parts = async (id, viaUsb) => (await (viaUsb ? usb : hid)?.getDevices() || []).filter((d) => isId(d, id));

  // USB can't tell two of the same keyboard apart, and two models may share an ID
  const nameOf = (x) => String(x?.productName ?? x?.name ?? "").trim().toLowerCase();
  function oneKeyboard(list, normal) {
    // (one keyboard may call its typing parts something else)
    // more parts of one kind than it had when it was learned: one of two may be in its update mode and look a little different
    const had = (u, l) => l.filter((c) => `${c.usagePage}:${c.usage}` === u).length;
    const extra = (normal || []).some((c) => { const u = `${c.usagePage}:${c.usage}`; return makersParts(list).filter((d) => had(u, d.collections || [])).length > had(u, normal); });
    if (new Set(makersParts(list).map(nameOf).filter(Boolean)).size > 1 || (list.length > 1 && (extra || sameTwice(list, normal)))) throw two("plugged in that look the same to the PC");
  }
  // Another model with the same USB ID: what was learned may be wrong for it
  function sameModel(list, was) {
    const d = makersParts(list).find(nameOf);
    if (nameOf(was) && d && nameOf(d) !== nameOf(was)) throw new Error(`This keyboard is called "${d.productName.trim()}". What was learned is for "${String(was.name).trim()}", another one with the same USB number. Nothing was written.`);
  }

  // Its channels as one link. not: devices that were there before it restarted
  // was: what it called itself there when it was learned (makers share these USB numbers)
  async function open(k, id, viaUsb, wait, not = new Set(), was = null) {
    const until = Date.now() + wait;
    let refused = false;
    for (;;) {
      const list = (await parts(id, viaUsb)).filter((d) => !not.has(d)), on = [];
      if (viaUsb && list.length > 1) throw two("plugged in that look the same to the PC");   // here a keyboard is one entry, never two
      oneKeyboard(list, id.collections);
      if (was) sameModel(list, was);
      for (const d of list) try { if (viaUsb) await claim(d, id.eps || []); else if (!d.opened) await d.open(); on.push(d); } catch { refused = true; /* a part Windows keeps, or not ready yet */ }
      if (on.length) {
        const link = viaUsb ? k.usbLink(on[0]) : k.hidLink(on, { collections: id.collections });
        return { ...link, close: async () => { try { link.close?.(); } catch { /* gone */ } for (const d of on) await Promise.resolve(d.close?.()).catch(() => {}); } };
      }
      if (Date.now() >= until) return refused ? Promise.reject(new Error("Another program holds the keyboard. Close the maker's program and its website, then try again.")) : null;
      await nap(ms.look);
    }
  }
  async function claim(d, eps) {
    if (!d.opened) await d.open();
    if (!d.configuration) await d.selectConfiguration(1);
    const got = new Set();
    for (const i of d.configuration?.interfaces || []) try {
      if (!i.claimed) await d.claimInterface(i.interfaceNumber);
      for (const a of i.alternates || [i.alternate]) for (const e of a.endpoints || []) got.add(e.endpointNumber);
    } catch { /* Windows keeps the typing part */ }
    if (eps.some((e) => !got.has(e))) throw new Error("part not free");
  }

  // Soul hands the keyboard over to the maker's updater (its LEAVE command)
  async function leaveSoul() {
    const d = onlyOne((await hid.getDevices()).filter((x) => x.vendorId === SOUL_USB.vendorId && x.productId === SOUL_USB.productId && x.collections?.some((c) => c.usagePage === SOUL_USB.usagePage)), "running Soul");
    if (!d) return false;
    if (!d.opened) await d.open();
    const p = new Uint8Array(64); p[0] = 0xd7;
    await d.sendReport(0, p).catch(() => {});   // it restarts at once
    return true;
  }

  // The link to the keyboard in update mode, taking it there first when needed
  // half: a write to it broke off before, so it may be waiting there already.
  // now: gets .entered once the keyboard was asked to go there.
  async function ready(l, k, { template, vid, pid, from, log, half, now: at }) {
    const e = template.enter, to = { ...template.device, eps: channels(template.sections).filter((c) => c.ep != null).map((c) => c.ep) }, viaUsb = onUsb(template.sections);
    // Only ever the keyboard it was learned on
    if (![e?.from, to].some((x) => x && x.vid === vid && x.pid === pid)) throw new Error("What was learned is for another keyboard. Nothing was written.");
    const lost = () => new Error(from === "stock" && e ? "The keyboard went into its update mode, but it did not show up again. Unplug it, plug it back in and try again." : "The keyboard is not in its update mode. Unplug it, plug it back in and try again.");
    if (from === "stock" && e) {
      const now = await parts(e.from, onUsb(e.steps)), wait = await parts(to, viaUsb);
      // One in its normal mode and one that waits for a firmware: which one is meant?
      const isHid = (d) => (d.configuration?.interfaces || []).some((i) => (i.alternates || [i.alternate]).some((a) => a?.interfaceClass === 3));
      const idle = !e.sameId ? wait : viaUsb && !onUsb(e.steps) ? wait.filter((d) => !isHid(d)) : [];
      if (now.length && idle.length) throw two("plugged in, and one of them waits for a firmware");
      if (!e.sameId) sameModel(now, e.from);
      const has = (x) => now.some((d) => uses(d.collections) === uses(x.collections)), differ = uses(e.to.collections) !== uses(e.from.collections);
      if (e.sameId && differ && has(e.from) && has(e.to)) throw two("plugged in, and one of them waits for a firmware");
      let there = !now.length ? wait.length > 0 : e.sameId && !viaUsb && differ && has(e.to);
      // Nothing tells its two modes apart: after a broken off write it most likely waits, and the next try takes the other way
      if (half && e.sameId && now.length && !there && !(differ && has(e.from))) { there = straight; straight = !straight; }
      if (!there) {
        const old = new Set(await parts(to, viaUsb));
        const link = await open(k, e.from, onUsb(e.steps), ms.first);
        if (!link) throw new Error("The keyboard is not plugged in.");
        let r;
        try { at.entered = true; r = await l.enter(template, link, { log }); } finally { await link.close(); }
        const up = await open(k, to, viaUsb, Math.max(r?.waitMs || 0, ms.restart), old);
        if (!up) throw lost();
        return up;
      }
    }
    const up = await open(k, to, viaUsb, from === "soul" ? ms.leave : ms.first, at.old, e && !e.sameId ? e.to : null);
    if (!up) throw lost();
    return up;
  }

  // Writes bytes the way the maker's updater does. from: "stock" (the maker's
  // firmware runs), "soul" (Soul runs), "updater" (already waiting there).
  // other: learned on somebody else's keyboard, so its serial may differ.
  // An error has .written = true when something had already gone over, and
  // .entered = true when the keyboard was asked to go into its update mode.
  async function write({ template, bytes, vid, pid, from = "stock", half = false, other = false, onProgress = () => {}, log = () => {} }) {
    const l = await part("learn"), k = await part("link");
    const c = await l.canCarry(template, bytes);   // before the keyboard is asked for anything
    if (!c.ok) throw new Error(c.why);
    const now = { entered: false, old: undefined };
    let link;
    try {
      if (from === "soul") {
        const old = new Set(await parts(template.device, onUsb(template.sections)));   // another one that waits already is not this one
        if (await leaveSoul()) { now.entered = true; now.old = old; }
      }
      link = await ready(l, k, { template, vid, pid, from, log, half, now });
      return await l.replay(template, bytes, link, { onProgress: (f) => onProgress(f), log, otherUnit: other });
    } catch (e) { if (e.wrote) e.written = true; if (now.entered) e.entered = true; throw e; }
    finally { await link?.close().catch(() => {}); /* it restarted */ }
  }
  // A description from another owner, looked over before it is believed
  async function vet(template) { const l = await part("learn"); return l.vet ? l.vet(template) : { ok: true }; }
  return { part, checkStock, shareFor, vet, soulFor, write };
}
