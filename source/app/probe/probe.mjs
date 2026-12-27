// One debug probe connected to one keyboard chip: identify it (read-only),
// save the whole chip (read twice, compared), put a saved copy back (same
// chip only), install Soul (only on chips Soul runs on, only after a save in
// this session, only Soul's own area: never the maker's bootloader, never the
// option bytes). The guard (guard.mjs) checks every write underneath.
import { UsbTransport, HidTransport } from "./transport.mjs";
import { Dap } from "./dap.mjs";
import { Adi } from "./adi.mjs";
import { CortexM } from "./cortexm.mjs";
import { createGuard } from "./guard.mjs";
import { identify, reportText } from "./identify.mjs";
import { Stf4Flash } from "./flash/stf4.mjs";
import { ArteryFlash } from "./flash/artery.mjs";
import { F1Flash } from "./flash/f1.mjs";
import { N32hFlash } from "./flash/n32h.mjs";
import { MAP } from "./chips.mjs";
import { same, sha256, copyName, describeCopy, checkRead, vectorsAt, hasUsbId, findPrograms } from "./backup.mjs";
import { parseFirmware } from "../flasher.mjs";
import { soulFor } from "../anyfw.mjs";

export { reportText };

export class ProbeSession {
  constructor(device) {
    this.device = device;
    this.transport = typeof device.sendReport === "function" ? new HidTransport(device) : new UsbTransport(device);
    this.guard = createGuard();
    this.card = null;
    this.copy = null;      // the whole-chip copy read in THIS session: { bytes, sha, name, uid, kind, text }
  }
  async open() {
    await this.transport.open();
    this.dap = new Dap(this.transport);
    this.probe = { ...(await this.dap.hello()), kind: this.transport.kind };
    this.adi = new Adi(this.dap, { guard: this.guard });
    this.core = new CortexM(this.adi);
    return this.probe;
  }
  async close() {
    try { await this.dap?.disconnect(); } catch { /* gone */ }
    await this.transport.close();
  }

  async identify(log) {
    this.guard.setChip(null);
    this.copy = null;
    this.card = await identify(this.adi, { probe: this.probe, log });
    this.guard.setChip(this.card);
    return this.card;
  }

  // the chip connected now is still the identified one
  async recheck() {
    const c = this.card;
    if (!c?.uid) throw new Error("Identify the chip first.");
    const m = MAP[c.family];
    const u = [];
    for (let i = 0; i < 3; i++) u.push(((await this.adi.read32(m.uidAddr + 4 * i)) >>> 0).toString(16).toUpperCase().padStart(8, "0"));
    if (u.join("") !== c.uid) throw new Error("A different chip is connected now. Press Identify again. Nothing was written.");
  }
  driver() {
    const c = this.card;
    if (c.family === "stf4") return new Stf4Flash(this.adi, c.sectors);
    if (c.family === "artery") return new ArteryFlash(this.adi, c.sectors);
    if (c.family === "gd32f3" || c.family === "n32g43") return new F1Flash(this.adi, c.sectors);
    if (c.family === "n32h48") return new N32hFlash(this.adi, c.sectors, this.core);
    throw new Error("This program has no flash driver for this chip.");
  }
  canSave() { const v = this.card?.verdict; return v === "soul" || v === "backup"; }

  // Save the whole chip: stopped (so it cannot change its own flash meanwhile),
  // read twice, compared. The keyboard is restarted afterwards.
  async save(progress = () => {}) {
    if (!this.canSave()) throw new Error(this.card?.verdictText || "Identify the chip first.");
    await this.recheck();
    const len = this.card.flashKB * 1024;
    await this.core.halt();
    let a, b;
    try {
      a = await this.adi.readBytes(0x08000000, len, (f) => progress(f / 2, 1));
      b = await this.adi.readBytes(0x08000000, len, (f) => progress(0.5 + f / 2, 2));
    } finally { await this.core.resume().catch(() => {}); }
    checkRead(a, b);
    const what = describeCopy(this.card, a);
    this.copy = { bytes: a, sha: await sha256(a), name: copyName(this.card), uid: this.card.uid, family: this.card.family, kb: this.card.flashKB, ...what };
    this.guard.addCopy(this.card.uid);
    return this.copy;
  }

  // A copy from disk or from the program's memory: only for this exact chip
  checkCopy(copy) {
    const c = this.card;
    if (!copy?.uid) throw new Error("That copy does not say which chip it came from. Only copies this program saved through a probe can go back.");
    if (copy.uid !== c.uid) throw new Error(`That copy is from another chip (ID ${copy.uid}, this one is ${c.uid}). Nothing was written.`);
    if (copy.bytes.length !== c.flashKB * 1024) throw new Error(`That copy is ${copy.bytes.length / 1024} KB but this chip holds ${c.flashKB} KB. Nothing was written.`);
  }

  async write(addr, image, what, progress) {
    const drv = this.driver();
    const span = drv.span(addr, image.length);
    this.guard.begin(addr, addr + image.length, what);
    try {
      await this.core.resetHalt();
      await drv.unlock();
      await drv.erase(span, (f) => progress(f * 0.3, "Erasing"));
      await drv.program(addr, image, (f) => progress(0.3 + f * 0.5, "Writing"));
      await drv.lock();
    } finally { this.guard.end(); await drv.lock(); }
    const back = await this.adi.readBytes(addr, image.length, (f) => progress(0.8 + f * 0.2, "Checking"));
    if (!same(back, image)) throw new Error("The chip does not hold what was written. Put the saved copy back.");
    await this.core.reset();
  }

  // Put a whole-chip copy back: everything, erased and written and checked
  async restore(copy, progress = () => {}) {
    if (!this.canSave()) throw new Error(this.card?.verdictText || "Identify the chip first.");
    this.checkCopy(copy);
    if (this.card.flashKB > (this.card.writableKB || 1024)) throw new Error(this.card.family === "gd32f3" ? "This program writes only the first 512 KB of this chip, so it cannot put a whole copy back." : "This program writes only the first 1 MB of this chip, so it cannot put a whole copy back.");
    await this.recheck();
    this.guard.addCopy(copy.uid);   // a copy of this very chip exists: it is the one going back
    await this.write(0x08000000, copy.bytes, "putting the saved copy back", progress);
  }

  // What installing Soul would do, or why not
  planInstall(fw) {
    const c = this.card;
    if (c?.verdict !== "soul") throw new Error(c?.verdictText || "Identify the chip first.");
    if (!this.copy || this.copy.uid !== c.uid) throw new Error("Save the whole chip first (in this session). Soul only goes on after that.");
    const img = this.copy.bytes;
    if (c.soul === "v1") {
      const f = parseFirmware(fw);
      if (this.copy.kind !== "madlions-v1") throw new Error("This chip does not hold the MadLions V1 layout (bootloader, then the program at 0x08020000). Soul 68 HE is only installed behind that bootloader. Nothing was written.");
      if (!hasUsbId(img, f.normal[0], f.normal[1], 0x20000)) throw new Error(`The firmware on this chip is not the one for the keyboard this Soul file is built for (USB ${f.normal[0].toString(16)}:${f.normal[1].toString(16).padStart(4, "0")}). Other MadLions V1 boards get Soul built from their own stock file over USB (Install Soul on the Home page). Nothing was written.`);
      const start = 0x08020000;
      const sec = c.sectors.filter((s) => s.addr >= start && s.addr < start + f.image.length);
      const end = sec.at(-1).addr + sec.at(-1).size;
      const image = new Uint8Array(end - start).fill(0xff);
      image.set(f.image);
      return { start, image, end, what: `Soul ${f.version} into 0x08020000-0x${(end - 1).toString(16).toUpperCase().padStart(8, "0")} (flash sector${sec.length > 1 ? "s" : ""} ${sec.map((s) => s.n).join(", ")}); the MadLions bootloader (0x08000000-0x0801FFFF) and the option bytes are not touched` };
    }
    if (c.soul === "at32") {
      const size = 128 * 1024;
      if (!vectorsAt(fw, 0)) throw new Error("The Soul AT32 file does not start like a program. Nothing was written.");
      const image = new Uint8Array(size).fill(0xff);
      image.set(fw.subarray(0, size));
      return { start: 0x08000000, image, end: 0x08000000 + size, what: "Soul AT32 into 0x08000000-0x0801FFFF (the first 128 KB, as the recovery-mode route does; the chip's own ROM recovery mode stays); the option bytes (USD) are not touched" };
    }
    throw new Error("Soul does not run on this chip yet.");
  }
  // Soul for any keyboard (app/anyfw.mjs) behind the maker's own bootloader,
  // where the stock program starts, or from the start of flash when there is
  // no bootloader. The parts of the first page in front of the program stay as
  // they were. Never the bootloader, never the option bytes.
  async planAny({ appOrigin = null, selfErase = false } = {}) {
    const c = this.card;
    if (!this.canSave() || !c.any) throw new Error(c?.any === null ? "There is no Soul for this chip yet." : c?.verdictText || "Identify the chip first.");
    if (!this.copy || this.copy.uid !== c.uid) throw new Error("Save the whole chip first (in this session). Soul only goes on after that.");
    const img = this.copy.bytes, found = findPrograms(img);
    if (!found.length) throw new Error("No program was found in the saved copy, so Soul does not know where to start. Nothing was written.");
    const off = appOrigin !== null ? appOrigin - 0x08000000 : found[1] ?? found[0];
    if (!found.includes(off)) throw new Error("The saved copy has no program at that address. Nothing was written.");
    // One program at the very start: it may be the maker's bootloader with a
    // program behind it that was not recognised. Never written over from here.
    if (off === 0) throw new Error("Only one program was found, at the very start of the chip. It may be the maker's own updater, and Soul never writes over that. Nothing was written.");
    let end = img.length;
    while (end > off && img[end - 1] === 0xff) end--;
    const r = await soulFor({ chip: c.any, appOrigin: 0x08000000 + off, flashKB: Math.min(c.flashKB, c.writableKB), stock: { bytes: img.slice(off, Math.min(img.length, (end + 3) & ~3)), base: 0x08000000 + off }, route: "probe", selfErase });
    // (need "selfErase": only with the owner's word, see r.notes)
    if (!r.ok) throw Object.assign(new Error(`${r.why} Nothing was written.`), { need: r.need || "", notes: r.notes });
    const list = c.sectors.filter((s) => s.addr < r.base + r.bytes.length && s.addr + s.size > r.base);
    const start = list[0].addr, stop = list.at(-1).addr + list.at(-1).size;
    const image = new Uint8Array(stop - start).fill(0xff);
    image.set(img.subarray(start - 0x08000000, r.base - 0x08000000));
    image.set(r.bytes, r.base - start);
    // Soul's own pages start empty
    return { start, image, end: stop, soul: r, bootloader: true, what: `Soul for any keyboard at 0x${r.app.toString(16).toUpperCase().padStart(8, "0")}; the maker's bootloader in front of it and the option bytes are not touched`,
      notes: [...r.notes, "Some bootloaders check the program they start. If the keyboard stays dark after this, connect the probe again and put the saved copy back."] };
  }
  async installAny(opts = {}, progress = () => {}) {
    const plan = await this.planAny(opts);
    await this.recheck();
    await this.write(plan.start, plan.image, "installing Soul", progress);
    return plan;
  }
  async install(fw, progress = () => {}) {
    const plan = this.planInstall(fw);
    await this.recheck();
    await this.write(plan.start, plan.image, "installing Soul", progress);
    return plan;
  }
}
