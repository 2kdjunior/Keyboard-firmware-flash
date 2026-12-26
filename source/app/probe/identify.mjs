// Who is this chip? The read-only identification sequence of the debug probe
// route (universal-route.md section 2.3). Nothing here writes to the chip or
// stops it: every access is a MEM-AP read, and a read that faults only means
// "not this family". The keyboard keeps typing.
//
// Two independent signals must agree on the chip family before any flash
// driver is chosen; when they disagree (a clone with copied IDs, or a wrong
// guess) the chip is identify-only.
import { NoAnswer } from "./adi.mjs";
import { MAP, ST_DEV, ARTERY_OTHER, ROM_NAMES, SOUL_TARGETS, decodeCpuid, decodeDpidr, jep106Name, isStIdcode, isArteryIdcode, stf4Sectors, arterySectors, decodeNations, GD32F3_DEV, anyChip, hex8, hex } from "./chips.mjs";

const ROMTEXT_MAX = 0x7800;
const FAMILY_NAME = { st: "ST-type", stf4: "ST F4-type", stf1: "ST F1-type", artery: "Artery", gd32f3: "GD32F303", n32g43: "Nations N32G43x", n32h48: "Nations N32H48x" };

// The chip's ROM bootloader names its maker in its USB strings
export function romVendor(bytes) {
  const t = new TextDecoder("latin1").decode(bytes);
  const flat = t.replace(/\0/g, "");
  const found = ROM_NAMES.filter((r) => r.words.some((w) => t.includes(w) || flat.includes(w)));
  // a non-ST name wins: clones' ROMs may also mention STM32
  return found.find((r) => r.vendor !== "STMicroelectronics") || found[0] || null;
}

async function readRom(adi, [addr, len], log) {
  const parts = [];
  for (let off = 0; off < Math.min(len, ROMTEXT_MAX); off += 0x400) {
    try { parts.push(await adi.readBytes(addr + off, 0x400)); } catch { log("ROM text: stops at " + hex8(addr + off)); break; }
  }
  const out = new Uint8Array(parts.length * 0x400);
  parts.forEach((p, i) => out.set(p, i * 0x400));
  return out;
}

async function romTable(adi, base) {
  if (!base || base === 0xffffffff || !(base & 1)) return null;
  const b = (base & 0xfffff000) >>> 0;
  const r = async (o) => (await adi.tryRead32(b + o)) ?? 0;
  const cidr = ((await r(0xff0)) & 255) | (((await r(0xff4)) & 255) << 8) | (((await r(0xff8)) & 255) << 16) | (((await r(0xffc)) & 255) << 24);
  const p0 = await r(0xfe0), p1 = await r(0xfe4), p2 = await r(0xfe8), p4 = await r(0xfd0);
  const cont = p4 & 15, id = ((p2 & 7) << 4) | ((p1 >>> 4) & 15);
  return { base: b, cidr: cidr >>> 0, cont, id, jedec: !!(p2 & 8), designer: jep106Name(cont, id), part: (p0 & 255) | ((p1 & 15) << 8), st: cont === 0 && id === 0x20, arm: cont === 4 && id === 0x3b };
}

const uidHex = (words) => words.map((w) => (w >>> 0).toString(16).toUpperCase().padStart(8, "0")).join("");

// card: everything learned, plus the verdict. probe: what DAP_Info said.
export async function identify(adi, { probe = null, log = () => {} } = {}) {
  const card = { at: new Date().toISOString(), probe, signals: [], notes: [] };
  try {
    card.dpidr = await adi.connect();
  } catch (e) {
    if (!(e instanceof NoAnswer)) throw e;
    card.verdict = "silent";
    card.verdictText = "The chip did not answer. Check the wires (GND, SWDIO, SWCLK; SWDIO and SWCLK swapped is the most common mistake) and that the keyboard is plugged in. If they are right: the stock firmware may use the SWD pins for something else (connect NRST and try Connect under reset), the chip may be permanently locked (read protection level 2 / FAP high: nothing can be done), or it is not an ARM chip (RISC-V boards need a WCH-LinkE and a Soul port).";
    return card;
  }
  card.dp = decodeDpidr(card.dpidr);
  log(`DPIDR ${hex8(card.dpidr)}`);
  card.aps = await adi.scanAps();
  const mem = card.aps.find((a) => a.mem) || card.aps[0];
  if (!mem) { card.verdict = "unknown"; card.verdictText = "The chip answered but shows no memory access port. Locked parts (for example a protected nRF52) look like this."; return card; }
  adi.ap = mem.ap;
  card.ap = { index: mem.ap, idr: mem.idr, base: mem.base };

  const cpuid = await adi.tryRead32(0xe000ed00);
  card.cpuid = cpuid;
  card.core = cpuid != null ? decodeCpuid(cpuid) : null;
  card.rom = await romTable(adi, mem.base);
  card.idcode = await adi.tryRead32(0xe0042000);

  // family votes
  const vote = (signal, family, says) => card.signals.push({ signal, family, says });
  const id = card.idcode;
  const m4 = card.core?.part === 0xc24;
  const nations = id != null && m4 ? decodeNations(id) : null;
  if (nations) vote("DBG IDCODE", "n32g43", `${hex8(id)}: Nations format (${nations.part}, ${nations.kb} KB)`);
  else if (id != null && m4 && isStIdcode(id) && GD32F3_DEV[id & 0xfff]) {
    card.devId = id & 0xfff;
    vote("IDCODE and core", "gd32f3", `${hex8(id)}: ST's STM32F103 number, but on a ${card.core.name}: ${GD32F3_DEV[card.devId]}`);
  } else if (id != null && isStIdcode(id)) {
    card.devId = id & 0xfff; card.rev = id >>> 16;
    const d = ST_DEV[card.devId];
    vote("DBGMCU IDCODE", d ? d.map : "st", `${hex8(id)}: ST format, DEV_ID ${hex(card.devId)}${d ? ` (${d.part})` : ""}`);
  } else if (id != null && isArteryIdcode(id)) {
    const o = ARTERY_OTHER.get(id);
    vote("DEBUG IDCODE", "artery", `${hex8(id)}: Artery format${o ? ` (${o.part})` : ""}`);
  } else card.notes.push(id == null ? "No ID register at 0xE0042000." : `0xE0042000 reads ${hex8(id)}: no known format.`);

  const ctrl = await adi.tryRead32(MAP.stf4.flashRegs + 0x10);
  if (ctrl != null && MAP.stf4.ctrlLocked(ctrl)) vote("flash controller", "stf4", `0x40023C10 = ${hex8(ctrl)} (ST-type FLASH_CR, locked)`);
  else if (ctrl != null && MAP.artery.ctrlLocked(ctrl)) vote("flash controller", "artery", `0x40023C10 = ${hex8(ctrl)} (Artery-type FLASH_CTRL, locked)`);
  else if (ctrl != null) card.notes.push(`0x40023C10 = ${hex8(ctrl)} (flash controller unlocked or not this map: no vote)`);

  // The flash controller at 0x40022000 (F1-type or N32H48x), locked as after a reset
  const f1 = await adi.tryRead32(0x40022010), nh = await adi.tryRead32(0x40022004);
  if (m4 && f1 === 0x80 && ctrl == null) {
    const fam = nations ? "n32g43" : card.devId && GD32F3_DEV[card.devId] ? "gd32f3" : null;
    if (fam) vote("flash controller", fam, `0x40022010 = ${hex8(f1)} (F1-type, locked)`);
    else card.notes.push(`0x40022010 = ${hex8(f1)}: an F1-type flash controller of a chip this program does not know.`);
  } else if (m4 && nh === 1 && ctrl == null && !nations) {
    const uid = await adi.tryRead32(MAP.n32h48.uidAddr), last = await adi.tryRead32(0x0807fffc), past = await adi.tryRead32(0x08080000);
    vote("flash controller", "n32h48", `0x40022004 = ${hex8(nh)} (Nations N32H48x type, locked)`);
    if (uid != null && uid !== 0 && uid !== 0xffffffff && past == null) {
      if (last != null) vote("memory map", "n32h48", "unique ID at 0x1FFFC740 and exactly 512 KB of flash");
      else if ((await adi.tryRead32(0x08000000)) == null) vote("memory map", "n32h48", "unique ID at 0x1FFFC740; the flash cannot be read");   // locked: refused below
    }
  }

  if (card.rom?.st) vote("ROM table", "st", `designer ${card.rom.designer}, part ${hex(card.rom.part)}`);
  else if (card.rom) card.notes.push(`ROM table: designer ${card.rom.designer}, part ${hex(card.rom.part)} (no vote)`);

  const known = card.signals.some((s) => ["gd32f3", "n32g43", "n32h48"].includes(s.family));
  const sys = known ? new Uint8Array(0) : await readRom(adi, MAP.stf4.sysMem, log);
  const rv = romVendor(sys);
  card.romVendor = rv ? rv.vendor : null;
  if (rv) vote("ROM bootloader text", rv.map, `names ${rv.vendor}`);
  else card.notes.push(sys.length ? "The ROM bootloader names no maker this program knows." : "No ROM bootloader text could be read.");

  // agreement: "st" is any ST-style map
  const fams = card.signals.map((s) => s.family);
  const concrete = [...new Set(fams.filter((f) => f !== "st"))];
  const stLike = (f) => f === "st" || f === "gd32f3" || f === "stf4" || f === "stf1";
  const clash = concrete.length > 1 || (fams.includes("st") && concrete.includes("artery"));
  if (clash) {
    card.conflict = `The ID signals disagree: ${card.signals.map((s) => `${s.signal} says ${FAMILY_NAME[s.family] || s.family}`).join(", ")}. This may be a clone with copied ID numbers. This program only reads it.`;
  }
  card.family = clash ? null : concrete[0] || (fams.length ? "st" : null);
  const agreeing = clash ? 0 : card.signals.filter((s) => s.family === card.family || (stLike(s.family) && stLike(card.family || ""))).length;

  // vendor and part
  const m = card.family && MAP[card.family];
  if (m) {
    if (m.sizeAddr) {
      const kb = await adi.tryRead32(m.sizeAddr & ~3);
      card.flashKB = kb == null ? null : ((m.sizeAddr & 2) ? kb >>> 16 : kb) & 0xffff;
    } else card.flashKB = m.kb || nations?.kb || null;
    const u = [];
    for (let i = 0; i < 3; i++) u.push(await adi.tryRead32(m.uidAddr + 4 * i));
    card.uid = u.every((x) => x != null) ? uidHex(u) : null;
  }
  if (card.family === "stf4") {
    const d = ST_DEV[card.devId];
    card.vendor = card.romVendor || (card.rom?.st ? "STMicroelectronics" : "STMicroelectronics or compatible");
    const base = d ? d.part : "ST F4-map part";
    card.part = card.vendor === "Geehy" ? (card.devId === 0x413 ? "Geehy APM32F405/407 (STM32F405 compatible)" : `Geehy APM32F4 (${base} compatible)`)
      : card.vendor === "GigaDevice" ? `GigaDevice GD32F4 (reports ${base})` : base;
    if (d && card.flashKB != null && (card.flashKB < d.kb[0] / 4 || card.flashKB > d.kb[1])) card.conflict ||= `The flash size register says ${card.flashKB} KB, but DEV_ID ${hex(card.devId)} (${d.part}) has ${d.kb[0]}-${d.kb[1]} KB. This program only reads it.`;
  } else if (card.family === "artery") {
    const o = ARTERY_OTHER.get(id);
    card.vendor = "Artery";
    card.part = o ? o.part : (card.flashKB === 128 || card.flashKB === 256) ? "Artery AT32F402/F405 (by elimination: an Artery F4-class chip with this flash size that is not in OpenOCD's list of other Artery parts)" : "Artery AT32 (part not known)";
    if (o) { card.otherArtery = true; if (card.flashKB != null && o.kb !== card.flashKB) card.conflict ||= `The flash size register says ${card.flashKB} KB, the part ID says ${o.part} with ${o.kb} KB.`; }
  } else if (card.family === "gd32f3") {
    card.vendor = "GigaDevice"; card.part = `GigaDevice ${GD32F3_DEV[card.devId] || "GD32F303"}`;
  } else if (card.family === "n32g43") {
    card.vendor = "Nations"; card.part = nations?.part || "Nations N32G43x";
  } else if (card.family === "n32h48") {
    card.vendor = "Nations"; card.part = "Nations N32H48x";
  } else if (card.family) {
    card.vendor = card.romVendor || (card.rom?.st ? "STMicroelectronics" : "unknown");
    card.part = ST_DEV[card.devId]?.part || "unknown";
  }
  if (card.flashKB != null && (card.flashKB < 16 || card.flashKB > 4096)) { card.notes.push(`Flash size register reads ${card.flashKB}: not believable.`); card.flashKB = null; }

  // protection (read-only)
  card.protection = { level: "unknown", text: "Not known for this chip family." };
  if (card.family === "stf4") {
    const optcr = await adi.tryRead32(0x40023c14);
    if (optcr != null) {
      const rdp = (optcr >>> 8) & 0xff;
      card.protection = rdp === 0xaa ? { level: "open", rdp, text: "Read protection off (RDP level 0)." }
        : rdp === 0xcc ? { level: "permanent", rdp, text: "Read protection level 2: permanently locked. Nothing can ever be read or written." }
        : { level: "locked", rdp, text: `Read protection level 1 (RDP byte ${hex(rdp, 2)}): the flash cannot be read. Opening it erases the whole chip.` };
    }
  } else if (card.family === "artery") {
    const usd = await adi.tryRead32(MAP.artery.flashRegs + 0x1c);
    const slib = await adi.tryRead32(MAP.artery.flashRegs + 0x24);
    if (usd != null) {
      const fap = !!(usd & 2), high = !!(usd & (1 << 26));
      card.protection = fap && high ? { level: "permanent", usd, text: "Flash access protection HIGH: permanently locked." }
        : fap ? { level: "locked", usd, text: "Flash access protection (FAP) on: the flash cannot be read. Opening it erases the whole chip." }
        : { level: "open", usd, text: "Flash access protection off." };
      if (slib != null && (slib & 8) && card.protection.level === "open") card.protection = { level: "locked", usd, text: "Part of the flash is a sealed library (sLib): it can run but not be read, so a full copy is impossible." };
    }
  }
  else if (m?.obAddr) {
    // Option byte register: bit 1 read protection, Nations also bit 31 for good
    const ob = await adi.tryRead32(m.obAddr);
    if (ob != null) card.protection = card.family === "n32g43" && ob >>> 31 ? { level: "permanent", ob, text: "Read protection level 2: permanently locked." }
      : ob & 2 ? { level: "locked", ob, text: "Read protection on: the flash cannot be read. Opening it erases the whole chip." }
      : { level: "open", ob, text: "Read protection off." };
  } else if (card.family === "n32h48") card.protection = { level: "open", text: "No lock seen: the flash can be read." };
  const first = card.family && card.protection.level !== "permanent" ? await adi.tryRead32(0x08000000) : null;
  card.readable = first != null && first !== 0 && card.protection.level !== "locked";
  if (card.protection.level === "open" && !card.readable) card.protection = { ...card.protection, level: "locked", text: card.protection.text + " But reading the flash fails, so it is treated as locked." };
  card.permanent = card.protection.level === "permanent";
  card.sectors = card.family === "stf4" && card.flashKB ? stf4Sectors(card.flashKB) : card.family === "artery" && card.flashKB && !card.otherArtery ? arterySectors(card.flashKB) : card.family === "gd32f3" && card.flashKB ? arterySectors(Math.min(card.flashKB, 512)) : card.family === "n32g43" && card.flashKB ? arterySectors(card.flashKB) : card.family === "n32h48" ? arterySectors(512, 8) : [];
  card.writableKB = Math.min(card.flashKB || 0, card.family === "gd32f3" ? 512 : 1024);
  card.confidence = card.conflict ? "conflict" : agreeing >= 2 ? "high" : agreeing === 1 ? "low" : "none";

  // what can be done
  const t = SOUL_TARGETS;
  if (card.permanent) { card.verdict = "permanent"; card.verdictText = "This chip can never be changed or read: its maker locked it for good. Nothing more is possible, and nothing was changed."; }
  else if (card.conflict) { card.verdict = "conflict"; card.verdictText = card.conflict; }
  else if (card.confidence !== "high" || !card.sectors.length || !card.uid) { card.verdict = "identify"; card.verdictText = "Identified as far as this program can. It does not have a safe flash driver for it, or not enough signals agree, so it only reads. Save the report so this chip can be added later."; }
  else if (card.protection.level === "locked") { card.verdict = "locked"; card.verdictText = "The chip's memory is locked: the stock firmware cannot be saved. Opening it would erase it for good, so this version stops here."; }
  else {
    card.soul = card.family === t.v1.family && card.devId === t.v1.devId && card.flashKB === t.v1.kb && t.v1.vendors.includes(card.vendor) ? "v1"
      : card.family === t.at32.family && !card.otherArtery && card.flashKB >= t.at32.kbMin ? "at32" : null;
    card.any = anyChip(card);   // app/anyfw.mjs has an image for any keyboard with this chip
    card.verdict = card.soul ? "soul" : "backup";
    card.verdictText = card.soul ? `Soul can go on this chip (${t[card.soul].name}) once the whole chip is saved.`
      : card.any ? "The whole chip can be saved and put back. Soul for any keyboard fits this chip, but it was not tried on a real one yet."
      : "The whole chip can be saved and put back, but Soul does not run on this chip yet (it needs a port). The saved copy and the report help add it.";
    if (card.family === "gd32f3" && card.flashKB > 512) card.notes.push("Only the first 512 KB can be written back (the second half has its own registers).");
    if (card.family === "stf4" && card.flashKB > 1024) card.notes.push("Only the first 1 MB can be written back (the sector numbers above 1 MB differ between makers).");
  }
  return card;
}

// A plain text report for the user to keep or send
export function reportText(card) {
  const L = [`Soul HE debug probe report, ${card.at}`];
  if (card.probe) L.push(`Probe: ${card.probe.vendor} ${card.probe.product} (firmware ${card.probe.firmware}, ${card.probe.kind || ""})`);
  if (card.dpidr != null) L.push(`DPIDR ${hex8(card.dpidr)}${card.dp?.arm ? " (Arm SW-DP)" : ""}`);
  if (card.ap) L.push(`AP ${card.ap.index}: IDR ${hex8(card.ap.idr)}, BASE ${hex8(card.ap.base)}`);
  if (card.core) L.push(`Core: ${card.core.name} ${card.core.rp} (CPUID ${hex8(card.cpuid)})`);
  if (card.rom) L.push(`ROM table: ${card.rom.designer}, part ${hex(card.rom.part)}`);
  if (card.idcode != null) L.push(`IDCODE 0xE0042000: ${hex8(card.idcode)}`);
  if (card.part) L.push(`Chip: ${card.part} (vendor ${card.vendor})`);
  if (card.flashKB) L.push(`Flash: ${card.flashKB} KB`);
  if (card.uid) L.push(`Unique ID: ${card.uid}`);
  if (card.protection) L.push(`Protection: ${card.protection.text}`);
  for (const s of card.signals) L.push(`Signal: ${s.signal}: ${s.says}`);
  for (const n of card.notes) L.push(`Note: ${n}`);
  L.push(`Confidence: ${card.confidence || "none"}`, `Verdict: ${card.verdictText}`);
  return L.join("\n");
}
