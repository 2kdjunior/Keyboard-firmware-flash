// Soul Instant 68: the self-built keyboard with one USB processor (an Artery
// AT32F405, "the talker" in the firmware) and three processors that only read
// keys (STM32G431, "the readers"). instant/PLAN.md, docs/INSTANT-68.md.
//
// The PC loads one file into one processor. The USB processor carries the
// other three's program and writes it into them by itself at the next start,
// so there is nothing to pick and nothing to mix up.
//
// Flash of the USB processor (256 KB, 2 KB pages):
//   0x08000000  start-up check, 2 KB, the same bytes in every version. It
//               sends a keyboard whose program is cut short back to the
//               chip's own USB loader, so an update never needs the BOOT
//               button. Never rewritten when it is already right.
//   0x08000800  program: vector table, "SOUL" header at +0x1E0 (length, check
//               number, board 5), then the rest, up to 0x08033000
//   0x08033800  which way each key's sensor moves (learnt)
//   0x08034000  settings, to the end of the chip
// A load writes the program and nothing after it, so settings stay.
//
// No browser APIs here, so the tests can run it in Node.
import { FIRMWARE_INSTANT, INSTANT_BUILDS, INSTANT_BOARD } from "./instantbuild.mjs";
import { soulCrc } from "./casefree.mjs";
import { compareVersions, readFlash } from "./at32version.mjs";

export { FIRMWARE_INSTANT, INSTANT_BOARD };
export const BOARD_ID = 5;                 // INFO (0xC0) byte 25, and the header's last word
export const USB_NAME = "Soul Instant 68";
export const FLASH = 0x08000000, CHIP_SIZE = 256 * 1024, PAGE = 2048;
export const STUB = 0x800, HEADER_AT = STUB + 0x1e0, APP_END = 0x33000;
const CMD_STATUS = 0xba;

const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const le16 = (b, o) => b[o] | (b[o + 1] << 8);
const hex8 = (v) => (v >>> 0).toString(16).padStart(8, "0");
const pages = (n) => Math.ceil(n / PAGE) * PAGE;

export const isInstantName = (productName) => String(productName || "") === USB_NAME;

// The program in these bytes (a file, or the start of a chip): its header, or
// null when there is none for this board. `whole` = the check number is right.
export function readHeader(b) {
  if (b.length < HEADER_AT + 16 || le32(b, HEADER_AT) !== 0x4c554f53 || le32(b, HEADER_AT + 12) !== BOARD_ID) return null;
  const length = le32(b, HEADER_AT + 4), crc = le32(b, HEADER_AT + 8);
  let whole = false;
  if (length % 4 === 0 && length >= 0x1000 && STUB + length <= Math.min(b.length, APP_END)) {
    const words = new Uint32Array(length / 4);
    for (let i = 0; i < words.length; i++) words[i] = le32(b, STUB + i * 4);
    const k = (HEADER_AT - STUB) / 4;
    whole = soulCrc(words, k + 1, k + 2) === crc;
  }
  return { length, crc: hex8(crc), whole };
}

// The file this program carries, or an error in plain words
export function checkFile(b) {
  const h = readHeader(b);
  if (!h) throw new Error("This is not a Soul Instant 68 file. Nothing was written.");
  if (!h.whole || STUB + h.length !== b.length || h.crc !== FIRMWARE_INSTANT.crc) throw new Error("The Soul Instant 68 file in this program is damaged. Get Soul HE again. Nothing was written.");
  return h;
}

// What the chip in the USB loader holds, before anything is written.
//   "new"    nothing at all
//   "part"   a load of this keyboard that stopped half way, nothing else
//   "ours"   a Soul Instant 68 (whole, or its update stopped half way)
//   "locked" every byte zero: the chip hides its memory
//   "other"  anything else: another keyboard's firmware
// `file` is the build to load.
export function whatIsOn(chip, file) {
  if (chip.every((v) => v === 0xff)) return "new";
  if (chip.every((v) => v === 0)) return "locked";
  if (readHeader(chip)) return "ours";
  let stub = true;
  for (let i = 0; i < STUB && stub; i++) stub = chip[i] === file[i];
  if (stub) return "ours";
  // the first 2 KB themselves cut short: every written byte is this file's
  let part = true;
  for (let i = 0; i < chip.length && part; i++) part = chip[i] === 0xff || (i < file.length && chip[i] === file[i]);
  return part ? "part" : "other";
}

// The flash writes of a load, in order: [address, bytes]. The start-up check
// goes first (and only when it is missing), so from then on a load that stops
// comes back to the USB loader by itself. `wipe`: also blank everything after
// the program (a chip that held something else).
export function loadPlan(chip, file, { wipe = false } = {}) {
  const image = new Uint8Array(wipe ? CHIP_SIZE : pages(file.length)).fill(0xff);
  image.set(file);
  const out = [];
  if (image.subarray(0, STUB).some((v, i) => v !== chip[i])) out.push([FLASH, image.subarray(0, STUB)]);
  out.push([FLASH + STUB, image.subarray(STUB)]);
  return out;
}

//--------------------------------------------------------------------
// The running keyboard
//--------------------------------------------------------------------

// Which build it runs: { from (version or null), state } against the bundled
// one. The header is read over USB (READ_MEMORY), never guessed.
export async function versionOn(kb) {
  let crc = null;
  try { const h = await readFlash(kb, FLASH + HEADER_AT, 16); if (le32(h, 0) === 0x4c554f53 && le32(h, 12) === BOARD_ID) crc = hex8(le32(h, 8)); } catch { /* it won't say */ }
  const to = FIRMWARE_INSTANT.version;
  if (crc === FIRMWARE_INSTANT.crc) return { from: to, state: "same" };
  const from = (crc && INSTANT_BUILDS[crc]) || null;
  if (!from) return { from: null, state: "unknown" };
  const d = compareVersions(from, to);
  return { from, state: d < 0 ? "older" : "newer" };
}

// The three key processors' state (docs/PROTOCOL.md 0xBA)
export async function readProcessors(kb) {
  let s = null;
  try { s = await kb.cmd(CMD_STATUS, 0); } catch (e) { if (!/refused/.test(e.message)) throw e; }
  if (!s || s[0] !== CMD_STATUS || s[1] !== 1) throw new Error("This keyboard's firmware does not report its processors.");
  const n = Math.min(s[2], 3), readers = [];
  for (let i = 1; i <= n; i++) {
    const r = await kb.cmd(CMD_STATUS, i);
    if (!r || r[0] !== CMD_STATUS || r[1] !== i) throw new Error("The keyboard stopped answering about its processors.");
    readers.push({
      n: i, alive: !!(r[2] & 1), crossed: !!(r[2] & 2), build: le16(r, 3), good: le32(r, 5), bad: le32(r, 9), missed: le32(r, 13),
      relined: le32(r, 17), silences: le16(r, 21), load: r[23], error: r[24], tries: r[25], detail: le32(r, 26),
    });
  }
  return { carried: le16(s, 4), asked: s[6], secondUsb: !!(s[7] & 1), otherSocket: !!(s[7] & 2), scanUs: le16(s, 8), readers };
}

export const SIDES = ["Left keys", "Middle keys", "Right keys"];
// instant/loader/instant_loader.h INSTANT_LOADER_ERR_*: what it means and what
// to look at on the board
const LOAD_ERRORS = {
  1: ["did not answer when the USB processor tried to load it", "Check its power, its soldering, and the pads R-DIO and R{n}-CLK."],
  2: ["answers, but the wires to it are unreliable", "Look for a bad joint or a solder bridge at R-DIO and R{n}-CLK."],
  3: ["would not get ready to be loaded", "Check its power and its soldering."],
  4: ["did not stop when it was told to", "Check the shared reset wire (pad R-RST)."],
  5: ["is not the chip this keyboard needs", "The factory fitted another part. It should be an STM32G431."],
  6: ["has too little memory for its program", "The factory fitted another part. It should be an STM32G431RBT6."],
  7: ["is locked for good, so it can't be loaded", "This is a used chip. It has to be replaced."],
  8: ["would not let its memory be written", "Unplug the keyboard and plug it back in: it tries again."],
  9: ["reported an error while it was written", "Unplug the keyboard and plug it back in: it tries again. If it stays, that chip is faulty."],
  10: ["took too long to be written", "Unplug the keyboard and plug it back in: it tries again. If it stays, that chip is faulty."],
  11: ["did not hold what was written to it", "Unplug the keyboard and plug it back in: it tries again. If it stays, that chip is faulty."],
  12: ["has a wrong start setting that would not change", "Unplug the keyboard and plug it back in: it tries again."],
  13: ["got no program, because the USB processor carries none", "Load Soul Instant 68 again."],
};

// One key processor in plain words. `before`: the same processor's numbers a
// moment ago, so old trouble is told apart from trouble now.
// -> { level: "ok" | "warn" | "bad", text, fix }
export function readerVerdict(r, carried, before = null) {
  const [what, fix] = LOAD_ERRORS[r.error] || [];
  if (!r.alive) {
    if (r.load === 1) return { level: "warn", text: "Being loaded now.", fix: "" };
    if (r.load === 4 && what) return { level: "bad", text: `Not working: it ${what}. Its keys don't work.`, fix: fix.replace("{n}", r.n) };
    return { level: "bad", text: "Not working: it is silent. Its keys don't work.", fix: `Unplug the keyboard and plug it back in. If it stays, check that processor's soldering and its power.` };
  }
  if (r.crossed) return { level: "bad", text: "It answers with another processor's number, so its keys are in the wrong place.", fix: "Check the soldering of its two number legs (40 and 41) and of its data wires." };
  if (r.build && r.build !== carried) {
    return { level: "warn", text: `Working, but on an older program (${r.build}, should be ${carried}).`, fix: r.load === 4 && what ? `Loading it failed: it ${what}. ${fix.replace("{n}", r.n)}` : "Unplug the keyboard and plug it back in: it is loaded at the next start." };
  }
  const good = r.good - (before?.good || 0), lost = r.bad + r.missed - (before ? before.bad + before.missed : 0);
  if (before && good <= 0) return { level: "warn", text: "No new readings since a moment ago.", fix: "Press Check again." };
  if (good > 0 && lost * 1000 > good + lost) {
    const pct = (100 * lost) / (good + lost);
    return { level: "warn", text: `Working, but ${pct < 10 ? pct.toFixed(1) : Math.round(pct)}% of its readings get lost on the way.`, fix: "Keys still work. Check the soldering of its three data wires." };
  }
  if (r.silences > 0) return { level: "ok", text: `Working. It went quiet ${r.silences} time${r.silences === 1 ? "" : "s"} since the keyboard was plugged in and came back by itself.`, fix: "" };
  return { level: "ok", text: "Working.", fix: "" };
}

export function summary(st, before = null) {
  const v = st.readers.map((r, i) => readerVerdict(r, st.carried, before?.readers[i]));
  const bad = v.filter((x) => x.level === "bad").length, warn = v.filter((x) => x.level === "warn").length;
  const text = bad === st.readers.length ? "None of the three key processors works, so no key works."
    : bad ? `${bad} of the 3 key processors ${bad === 1 ? "does" : "do"} not work. The keys of the others do.`
    : warn ? "All three key processors run, but one thing needs a look."
    : "All four processors work.";
  return { level: bad ? "bad" : warn ? "warn" : "ok", text, readers: v };
}
