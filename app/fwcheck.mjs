// Look inside a keyboard's stock firmware file and say whether the Soul
// firmware could be made for that keyboard, without anyone sending IDs by hand.
//
// What it reads: the USB IDs in a MadLions/ATK-style updater header, the file's
// own check number, where the program starts in flash (which tells the chip
// family and bootloader layout apart), and a few tell-tale words inside the
// image. It cannot read the key wiring by itself; that still needs a build.
import { KEYBOARDS, MADLIONS_VID } from "./devices.mjs";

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
};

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
  return { sp, reset, base: base ?? (reset & 0xffff0000) >>> 0 };
}

function parseHex(text) {
  let upper = 0, start = null;
  const parts = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith(":")) continue;
    const b = line.slice(1).match(/../g).map((h) => parseInt(h, 16));
    const len = b[0], addr = (b[1] << 8) | b[2], type = b[3];
    if (type === 0) { const a = upper + addr; if (start === null || a < start) start = a; parts.push([a, b.slice(4, 4 + len)]); }
    else if (type === 4) upper = ((b[4] << 8) | b[5]) * 0x10000;
    else if (type === 2) upper = ((b[4] << 8) | b[5]) * 16;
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
  if (!header && base === null) lines.push(`File type: plain image (${b.length.toLocaleString()} bytes)`);

  const v = vectors(img);
  const h = entropy(img.subarray(0, Math.min(img.length, 65536)));
  if (!v) {
    lines.push(`It does not start like a program (entropy ${h.toFixed(2)} bits/byte${h > 7.8 ? ": encrypted or packed" : ""}).`);
    const level = h > 7.8 ? "no" : "research";
    return { level, verdict: level === "no" ? "Not usable: the file is encrypted or packed, so the keyboard's wiring can't be read from it." : "Needs a closer look: it isn't a firmware layout this program knows.", lines };
  }
  base = base ?? v.base;
  const lay = LAYOUTS[base];
  lines.push(`Program starts at 0x${base.toString(16).toUpperCase().padStart(8, "0")} ${lay ? lay.text : "(a layout this program doesn't know)"}; reset 0x${v.reset.toString(16).toUpperCase().padStart(8, "0")}, stack 0x${v.sp.toString(16).toUpperCase().padStart(8, "0")}`);
  if (lay && lay.chip !== "unknown") lines.push(`Chip family: ${lay.chip}`);
  const w = words(img);
  if (w.length) lines.push(`Inside: ${w.join(", ")}`);
  lines.push(`Not encrypted (entropy ${h.toFixed(2)} bits/byte), so its pin and layout tables can be read.`);

  const known = header && KEYBOARDS.find((k) => k.vid === header.app[0] && k.pid === header.app[1]);
  if (known) lines.push(`Keyboard: ${known.name}`);
  if (header && !header.ok) return { level: "no", verdict: "Not usable: this copy of the file is damaged. Save it again.", lines };
  if (known && known.status === "ready") return { level: "ready", verdict: `Supported now: ${known.name}. The Soul firmware for it is in this program.`, lines, keyboard: known };
  if (lay?.family === "v1" && header && header.app[0] === MADLIONS_VID)
    return { level: "usable", verdict: "Usable: same chip, bootloader and updater as the supported MAD68 HE Limited. Its wiring can be read from this file, so a Soul build can be made. Send this file (or the info file).", lines, keyboard: known };
  if (lay?.family === "v2")
    return { level: "later", verdict: "Possible later: the newer MadLions V2 chip. Open firmware exists for it; the Soul features still have to be ported.", lines, keyboard: known };
  return { level: "research", verdict: "Needs a closer look: a readable program, but not a layout this program knows yet. Send the file to check.", lines, keyboard: known };
}
