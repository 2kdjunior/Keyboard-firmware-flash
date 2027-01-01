// Look inside a keyboard's stock firmware file and say whether the Soul
// firmware could be made for that keyboard, without anyone sending IDs by hand.
//
// What it reads: the USB IDs in a MadLions/ATK-style updater header, the file's
// own check number, where the program starts in flash (which tells the chip
// family and bootloader layout apart), and a few tell-tale words inside the
// image. It cannot read the key wiring by itself; that still needs a build.
// The chip fingerprint (app/chipid.mjs) adds what kind of chip any maker's
// file is for; it only adds words to the result, never changes its level.
import { KEYBOARDS, MADLIONS_VID } from "./devices.mjs";
import { fingerprint, chipLines, chipPhrase } from "./chipid.mjs";

const be16 = (b, i) => (b[i] << 8) | b[i + 1];
const be32 = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const le32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
const hex4 = (v) => v.toString(16).toUpperCase().padStart(4, "0");
const idTxt = (vid, pid) => `VID_${hex4(vid)}&PID_${hex4(pid)}`;

// Known flash layouts by where the program starts
const LAYOUTS = {
  0x08020000: { family: "v1", chip: "Geehy APM32F405 (MadLions V1)", text: "after a 128 KB MadLions bootloader, the same layout as the supported MAD68 HE Limited" },
  0x08010000: { family: "v2", chip: "Artery AT32F405 (MadLions V2)", text: "after a 32 KB bootloader and 32 KB settings block, the MadLions V2 layout (8000 Hz chip)" },
  0x08000000: { family: "bare", chip: "unknown", text: "at the very start of flash, with no bootloader in front" },
  0x08004000: { family: "other", chip: "unknown", text: "after a 16 KB bootloader" },
  0x08005000: { family: "other", chip: "unknown", text: "after a 20 KB bootloader" },
  0x08008000: { family: "other", chip: "unknown", text: "after a 32 KB bootloader" },
  0x08005200: { family: "ry", chip: "Artery AT32F405 (RongYuan \"RY5088\" board)", text: "after RongYuan's 20 KB bootloader and its 512-byte header, the RongYuan Hall effect board layout (Attack Shark, MonsGeek, Akko, ...)" },
  0x00000000: { family: "sonix", chip: "Sonix SN32 (likely)", text: "at address 0, as on Sonix SN32 chips (AULA MINI 60 HE / F75 HE, AJAZZ AK820 MAX HE)" },
};
const RY_MARK = "AT32F405 8KMKB";

// Shannon entropy in bits per byte (near 8 = encrypted or packed)
function entropy(b) {
  const n = new Array(256).fill(0);
  for (const x of b) n[x]++;
  let h = 0;
  for (const c of n) if (c) { const p = c / b.length; h -= p * Math.log2(p); }
  return h;
}

// Program start from an ARM vector table: [SP, reset, ...]
function vectors(img) {
  if (img.length < 8) return null;
  const sp = le32(img, 0), reset = le32(img, 4);
  if (sp < 0x20000000 || sp > 0x20080000 || !(reset & 1)) return null;
  const base = Object.keys(LAYOUTS).map(Number).filter((a) => reset >= a && reset < a + img.length + 0x100).sort((a, b) => b - a)[0];
  if (base === undefined && reset < 0x00080000) return { sp, reset, base: 0 };
  return { sp, reset, base: base ?? (reset & 0xffff0000) >>> 0 };
}

function parseHex(text) {
  let upper = 0, start = null;
  const parts = [];
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim();
    if (!t.startsWith(":")) continue;
    const hex = t.slice(1);
    if (!hex.length || hex.length % 2 || /[^0-9A-Fa-f]/.test(hex)) return null;
    const b = hex.match(/../g).map((h) => parseInt(h, 16));
    if (b.length < 5) return null;
    const len = b[0], addr = (b[1] << 8) | b[2], type = b[3];
    if (b.length !== len + 5) return null;
    let sum = 0;
    for (const x of b) sum = (sum + x) & 255;
    if (sum !== 0) return null;
    if (type === 0) { const a = upper + addr; if (start === null || a < start) start = a; parts.push([a, b.slice(4, 4 + len)]); }
    else if (type === 4 || type === 2) {
      if (len !== 2) return null;
      upper = ((b[4] << 8) | b[5]) * (type === 4 ? 0x10000 : 16);
    }
  }
  if (start === null) return null;
  const end = Math.max(...parts.map(([a, d]) => a + d.length));
  const img = new Uint8Array(end - start).fill(0xff);
  for (const [a, d] of parts) img.set(d, a - start);
  return { start, img };
}

function words(img) {
  const s = new TextDecoder("latin1").decode(img);
  const found = [];
  for (const [w, re] of [["Vial", /vial/i], ["QMK", /qmk/i], ["ChibiOS", /chibios/i], ["EasyFlash", /easyflash/i], ["libhmk", /libhmk/i],
    ["DuckBread", /duckbread/i], ["Hall effect calibration", /calib/i]]) if (re.test(s)) found.push(w);
  return found;
}

// bytes: the file. name: its file name (for .hex). Returns { verdict, level, lines }
// level: "ready" | "usable" | "later" | "research" | "no"
export function checkFirmwareFile(bytes, name = "") {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const r = checkLayout(b, name);
  let fp = null;
  try { fp = fingerprint(b, { name }); } catch { /* the fingerprint is extra: never let it break the check */ }
  if (!fp) return r;
  const start = r.lines.map((l) => /^Program starts at 0x([0-9A-F]{8})/.exec(l)).find(Boolean);
  const readable = !!start;
  const sameBase = start && fp.base === parseInt(start[1], 16);
  r.chip = fp;
  const what = chipPhrase(fp);
  // A program at address 0 was taken for Sonix; the addresses its code uses can say otherwise
  if (r.lines.includes("Chip family: Sonix SN32 (likely)") && fp.family && fp.family !== "sonix" && fp.confidence !== "low") {
    r.lines = r.lines.map((l) => (l === "Chip family: Sonix SN32 (likely)" ? "Chip family: not a Sonix chip after all (see the chip check below)" : l));
    r.verdict = `Not usable for Soul yet: a program for ${what}, which Soul has no port for.`;
  }
  r.lines = [...r.lines, ...chipLines(fp).filter((l) => !(sameBase && l.startsWith("Linked at")))];
  if (!readable && fp.arch === "riscv") r.verdict += ` The chip check says it is for ${what}; Soul is built for ARM chips, so it needs a port to that chip first.`;
  else if (!readable && fp.arch === "8051") r.verdict += ` The chip check says it is for ${what}, which Soul can't run on.`;
  else if (!readable && fp.arch === "arm") r.verdict += ` The chip check found a program for ${what} in it.`;
  else if (readable && r.level === "research" && fp.family) r.verdict += ` The chip check says it is for ${what}.`;
  return r;
}

function checkLayout(b, name) {
  const lines = [];
  let img = b, header = null, base = null;

  // MadLions / ATK updater file: 14-byte header + image + check number
  if (b.length > 18) {
    const len = be32(b, 10);
    if (14 + len + 4 === b.length) {
      const image = b.subarray(14, 14 + len);
      let sum = 0; for (const x of image) sum = (sum + x) >>> 0;
      const ok = be32(b, 14 + len) === ((0x55555555 - sum) >>> 0);
      header = { app: [be16(b, 0), be16(b, 2)], boot: [be16(b, 4), be16(b, 6)], version: `${b[8]}.${b[9].toString(16).padStart(2, "0")}`, ok };
      img = image;
      lines.push(`File type: MadLions-style updater file (version ${header.version}), check number ${ok ? "correct" : "WRONG (damaged file)"}`);
      lines.push(`USB IDs inside: normal ${idTxt(...header.app)}, update mode ${idTxt(...header.boot)}`);
    }
  }
  if (!header && /\.hex$/i.test(name)) {
    const h = parseHex(new TextDecoder().decode(b));
    if (h) { img = h.img; base = h.start; lines.push(`File type: Intel HEX, starts at 0x${base.toString(16).toUpperCase()}`); }
  }
  // RongYuan RY5088: "AT32F405 8KMKB" header 0x200 bytes before the program,
  // either as a full flash dump (header at 0x5000) or as the app part alone
  let ry = null, bytech = false;
  if (!header && base === null) {
    const txt = new TextDecoder("latin1").decode(b.subarray(0, Math.min(b.length, 0x6000)));
    const at = txt.indexOf(RY_MARK);
    if (at >= 0 && b.length > at + 0x208) { ry = at; img = b.subarray(at + 0x200); base = 0x08005200; lines.push(`File type: RongYuan firmware image ("${RY_MARK}" header${at === 0x5000 ? ", whole flash including the bootloader" : ""})`); }
  }
  // Bytech (AULA HERO HE and similar): file starts at 0x08008000, program at 0x08010000
  if (!header && base === null && !ry && b.length > 0x8008 && !vectors(b)) {
    const v2 = vectors(b.subarray(0x8000));
    if (v2 && v2.reset >= 0x08010000 && v2.reset < 0x08100000) { img = b.subarray(0x8000); base = 0x08010000; bytech = true; lines.push("File type: Bytech-style image (starts at 0x08008000, program at 0x08010000; AULA HERO HE and similar)"); }
  }
  if (!header && base === null) lines.push(`File type: plain image (${b.length.toLocaleString()} bytes)`);

  const v = vectors(img);
  const h = entropy(img.subarray(0, Math.min(img.length, 65536)));
  if (!v) {
    lines.push(`It does not start like an ARM program (entropy ${h.toFixed(2)} bits/byte${h > 7.8 ? ": encrypted or packed" : ""}).`);
    const level = h > 7.8 ? "no" : "research";
    return { level, verdict: level === "no" ? "Not usable: the file is encrypted or packed, so the keyboard's wiring can't be read from it." : "Needs a closer look: it isn't a firmware layout this program knows.", lines };
  }
  base = base ?? v.base;
  const lay = !bytech ? LAYOUTS[base]
    : { family: "bytech", chip: "Geehy APM32 (Bytech board)", text: "after a 64 KB bootloader area, the Bytech layout (AULA HERO HE and similar)" };
  lines.push(`Program starts at 0x${base.toString(16).toUpperCase().padStart(8, "0")} ${lay ? lay.text : "(a layout this program doesn't know)"}; reset 0x${v.reset.toString(16).toUpperCase().padStart(8, "0")}, stack 0x${v.sp.toString(16).toUpperCase().padStart(8, "0")}`);
  if (lay && lay.chip !== "unknown") lines.push(`Chip family: ${lay.chip}`);
  const w = words(img);
  if (w.length) lines.push(`Inside: ${w.join(", ")}`);
  lines.push(`Not encrypted (entropy ${h.toFixed(2)} bits/byte), so its pin and layout tables can be read.`);

  const known = header && KEYBOARDS.find((k) => k.vid === header.app[0] && k.pid === header.app[1]);
  if (known) lines.push(`Keyboard: ${known.name}`);
  if (header && !header.ok) return { level: "no", verdict: "Not usable: this copy of the file is damaged. Save it again.", lines };
  if (known && known.status === "no") return { level: "no", verdict: `Not usable: ${known.name}. ${known.note}`, lines, keyboard: known };
  if (known && known.status === "later" && lay?.family === "v1") return { level: "later", verdict: `Possible later: ${known.name}. ${known.note}`, lines, keyboard: known };
  if (known && known.status === "ready") return { level: "ready", verdict: `Supported now: ${known.name}. The Soul firmware for it is in this program.`, lines, keyboard: known };
  if (lay?.family === "v1" && header && header.app[0] === MADLIONS_VID)
    return { level: "usable", verdict: "Usable: same chip, bootloader and updater as the supported MAD68 HE Limited. Soul HE reads its wiring from this file and builds Soul for it (auto-build).", lines, keyboard: known };
  if (lay?.family === "ry")
    return { level: "later", verdict: "Possible later: a RongYuan Hall effect board (Attack Shark, MonsGeek, Akko, Ajazz, Epomaker, ...). Not encrypted, and its update method is known, but Soul has not been ported to these boards yet. Keep this file: going into update mode erases these keyboards' program, so this file is the way back to stock.", lines };
  if (lay?.family === "bytech")
    return { level: "research", verdict: "Needs a closer look: a Bytech board (AULA HERO HE and similar) on a Geehy chip like the MadLions V1. Not encrypted, but its update tool's protocol and its wiring have to be worked out first.", lines };
  if (lay?.family === "sonix")
    return { level: "no", verdict: "Not usable for Soul yet: a Sonix chip (AULA MINI 60 HE / F75 HE, AJAZZ AK820 MAX HE). Its stock file can be put back with the maker's tool, but nothing open reads Hall effect keys on this chip.", lines };
  if (lay?.family === "v2" && known?.casefree)
    return { level: "casefree", verdict: `Usable: the stock firmware of the ${known.name}, on MadLions' Artery updater. Keep it: it is the way back. Soul AT32 goes on with no case opening from the keyboard's card, which checks this file again first.`, lines, keyboard: known };
  if (lay?.family === "v2")
    return { level: "later", verdict: "Possible later: the newer MadLions V2 chip. Open firmware exists for it; the Soul features still have to be ported.", lines, keyboard: known };
  return { level: "research", verdict: "Needs a closer look: a readable program, but not a layout this program knows yet. Send the file to check.", lines, keyboard: known };
}
