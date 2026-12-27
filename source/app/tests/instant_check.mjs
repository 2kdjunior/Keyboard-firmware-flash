// Soul Instant 68 facts and rules without a browser: the bundled file, what a
// chip in the USB loader holds, what a load writes, and what it says about the
// key processors. usage: node instant_check.mjs
import fs from "node:fs";
import {
  FIRMWARE_INSTANT, INSTANT_BOARD, BOARD_ID, STUB, HEADER_AT, APP_END, CHIP_SIZE, FLASH, PAGE,
  readHeader, checkFile, whatIsOn, loadPlan, versionOn, readProcessors, readerVerdict, summary, isInstantName,
} from "../instant.mjs";
import { INSTANT_BUILDS } from "../instantbuild.mjs";
import { describeDump } from "../dfu.mjs";
import { buildOnKeyboard, buildVersion } from "../at32version.mjs";
import { AT32_BUILDS } from "../at32builds.mjs";
import { fakeKeyboard } from "../fake.mjs";
import { Keyboard } from "../protocol.mjs";
import { BOARD } from "../board.js";

let bad = 0;
const ok = (c, m) => { console.log(c ? "ok  " : "FAIL", m); if (!c) bad++; };
const throws = (f) => { try { f(); return ""; } catch (e) { return e.message; } };
const here = new URL("..", import.meta.url);
const file = new Uint8Array(fs.readFileSync(new URL(FIRMWARE_INSTANT.file, here)));
const blank = () => new Uint8Array(CHIP_SIZE).fill(0xff);
const on = (b, chip = blank()) => { chip.set(b); return chip; };

// The file
const h = checkFile(file);
ok(file.length === FIRMWARE_INSTANT.size && h.crc === FIRMWARE_INSTANT.crc && h.whole, `the bundled file is whole (${h.crc})`);
ok(INSTANT_BUILDS[h.crc] === FIRMWARE_INSTANT.version, "its check number stands for the bundled version");
ok(FIRMWARE_INSTANT.file.includes(`v${FIRMWARE_INSTANT.version}.bin`), "the file name carries the version");
for (const [at, what] of [[STUB + 8, "the program"], [HEADER_AT + 8, "the check number"], [file.length - 1, "the last byte"]]) {
  const b = file.slice(); b[at] ^= 1;
  ok(/damaged/.test(throws(() => checkFile(b))), `one wrong bit in ${what} is refused`);
}
ok(/damaged/.test(throws(() => checkFile(file.subarray(0, file.length - 4)))), "a cut-short file is refused");
const board1 = file.slice(); board1[HEADER_AT + 12] = 1;
ok(/not a Soul Instant 68 file/.test(throws(() => checkFile(board1))), "a file for another board is refused");
for (const f of fs.readdirSync(new URL("firmware/soul-at32/", here)).filter((x) => x.endsWith(".bin")))
  ok(/not a Soul Instant 68 file/.test(throws(() => checkFile(new Uint8Array(fs.readFileSync(new URL("firmware/soul-at32/" + f, here)))))), `${f} is refused`);

// What a chip holds
const settings = on(file); for (let i = 0x33800; i < CHIP_SIZE; i++) settings[i] = i & 0xff;
const half = blank(); half.set(file.subarray(0, 0x9000));
const stubHalf = blank(); stubHalf.set(file.subarray(0, 0x300));
const updHalf = settings.slice(); updHalf.fill(0xff, 0x9000, 0x20000);
const updFirst = settings.slice(); updFirst.fill(0xff, STUB, STUB + PAGE);
const at32 = on(new Uint8Array(fs.readFileSync(new URL("firmware/soul-at32/" + fs.readdirSync(new URL("firmware/soul-at32/", here)).find((x) => /^Soul-AT32-v.*\.bin$/.test(x)), here))));
const speck = blank(); speck[0x3fff0] = 0x12;
for (const [chip, want, what] of [
  [blank(), "new", "an empty chip"], [new Uint8Array(CHIP_SIZE), "locked", "a chip that answers with zeros"],
  [on(file), "ours", "this keyboard"], [settings, "ours", "this keyboard with settings"], [half, "ours", "a first load cut short"],
  [stubHalf, "part", "a first load cut short in its first 2 KB"], [updHalf, "ours", "an update cut short"], [updFirst, "ours", "an update cut right after its header was erased"],
  [at32, "other", "Soul AT32"], [speck, "other", "one written byte at the end of the chip"],
]) ok(whatIsOn(chip, file) === want, `${what}: ${want}`);

// What a load writes
const span = (plan) => plan.map(([a, b]) => [a - FLASH, a - FLASH + b.length]);
const apply = (chip, plan) => { const c = chip.slice(); for (const [a, b] of plan) c.set(b, a - FLASH); return c; };
let s = span(loadPlan(blank(), file));
ok(s.length === 2 && s[0][0] === 0 && s[0][1] === STUB && s[1][0] === STUB, "an empty chip: the start-up check first, then the program");
ok(s.flat().every((v) => v % PAGE === 0) && s[1][1] <= APP_END, "whole pages, and never past the program area");
s = span(loadPlan(settings, file));
ok(s.length === 1 && s[0][0] === STUB && s[0][1] <= APP_END, "an update leaves the start-up check and everything after the program alone");
const after = apply(settings, loadPlan(settings, file));
ok(after.subarray(0x33800).every((v, i) => v === settings[0x33800 + i]), "learnt key direction and settings stay, byte for byte");
const wiped = apply(at32, loadPlan(at32, file, { wipe: true }));
ok(wiped.subarray(0, file.length).every((v, i) => v === file[i]) && wiped.subarray(file.length).every((v) => v === 0xff), "a chip that held something else ends up with this and nothing more");

// Who is who
ok(describeDump(on(file)).kind === "instant", "a saved chip of this keyboard is called by its name");
ok(describeDump(at32).kind !== "instant" && !readHeader(at32), "Soul AT32 is not taken for this keyboard");
ok(isInstantName("Soul Instant 68") && !isInstantName("Soul AT32 HE") && !isInstantName("Soul 68 HE") && !isInstantName(undefined), "told by its USB name before it is opened");
const rd = (chip) => async (q) => {
  const r = new Uint8Array(64);
  if (q[0] !== 0xe4) return null;
  const a = ((q[1] | (q[2] << 8) | (q[3] << 16) | (q[4] << 24)) >>> 0) - FLASH;
  r[0] = 0xe4; r.set(chip.subarray(a, a + q[5]), 1); return r;
};
const kbOf = (extra) => new Keyboard(fakeKeyboard({ instant: { extra } }), 68);
ok((await kbOf(rd(on(file))).soulInfo()).boardId === BOARD_ID, "INFO says board 5");
let v = await versionOn(kbOf(rd(on(file))));
ok(v.state === "same" && v.from === FIRMWARE_INSTANT.version, "the bundled build is known as the same one: no update offered");
const older = on(file); older[HEADER_AT + 8] ^= 0x55;
v = await versionOn(kbOf(rd(older)));
ok(v.state === "unknown" && v.from === null, "a build it doesn't know: said, not guessed");
v = await versionOn(kbOf(async () => null));
ok(v.state === "unknown", "a keyboard that won't be read: said, not guessed");
ok(!Object.keys(AT32_BUILDS).some((k) => k.endsWith(":" + FIRMWARE_INSTANT.crc)) && !buildVersion(await buildOnKeyboard(kbOf(rd(on(file))), 0)), "Soul AT32's version check doesn't know this program");

// The picture and default keys: the 68-key layout the program draws
ok(INSTANT_BOARD.numKeys === 68 && INSTANT_BOARD.layout.flat().filter((k) => k.key !== undefined).length === 68 && JSON.stringify(INSTANT_BOARD.layout.flat().map((k) => [k.key, k.w || 1])) === JSON.stringify(BOARD.layout.flat().map((k) => [k.key, k.w || 1])), "68 keys in the picture");
ok(INSTANT_BOARD.name === "Soul Instant 68" && INSTANT_BOARD.instant && !INSTANT_BOARD.stockPid, "its own name, and no maker's firmware behind it");

// The key processors, in words
const R = (o = {}) => ({ n: 2, alive: true, crossed: false, build: 1, good: 100000, bad: 0, missed: 0, relined: 0, silences: 0, load: 2, error: 0, tries: 0, detail: 0, ...o });
const V = (o, before) => readerVerdict(R(o), 1, before && R(before));
ok(V().level === "ok" && V().text === "Working.", "all well");
ok(V({ alive: false, load: 2 }).level === "bad" && /silent/.test(V({ alive: false }).text), "silent: not working");
for (let e = 1; e <= 13; e++) { const x = V({ alive: false, load: 4, error: e }); if (x.level !== "bad" || !x.fix || /\{n\}|undefined/.test(x.text + x.fix)) ok(false, `load error ${e}: ${x.text} ${x.fix}`); }
ok(/R2-CLK/.test(V({ alive: false, load: 4, error: 1 }).fix), "each load error has words, with the right pad's name");
ok(/undefined/.test(V({ alive: false, load: 4, error: 99 }).text) === false, "an error it doesn't know still reads well");
ok(V({ crossed: true }).level === "bad" && /wrong place/.test(V({ crossed: true }).text), "another processor's number: keys in the wrong place");
ok(V({ build: 7 }).level === "warn" && /should be 1/.test(V({ build: 7 }).text), "an older program is said");
ok(V({ build: 0 }).level === "ok", "a build not told yet is no fault");
ok(V({ good: 101000, bad: 500 }, { good: 100000, bad: 500 }).level === "ok", "old damage doesn't count now");
ok(/9\.1%/.test(V({ good: 101000, bad: 100 }, { good: 100000 }).text), "losses now are counted");
ok(V({}, {}).level === "warn", "no new readings between two looks is said");
const st = (list) => ({ carried: 1, readers: list });
ok(summary(st([R(), R(), R()])).text === "All four processors work.", "summary: all work");
ok(/^1 of the 3 key processors does not/.test(summary(st([R(), R({ alive: false }), R()])).text), "summary: one doesn't");
ok(/no key works/.test(summary(st([R({ alive: false }), R({ alive: false }), R({ alive: false })])).text), "summary: none does");

// 0xBA is read as docs/PROTOCOL.md lays it out
const proc = async (q) => {
  if (q[0] !== 0xba) return null;
  const r = new Uint8Array(64), dv = new DataView(r.buffer); r[0] = 0xba;
  if (!q[1]) { r[1] = 1; r[2] = 3; r[3] = 5; dv.setUint16(4, 9, true); r[6] = 2; dv.setUint16(8, 21, true); return r; }
  r[1] = q[1]; r[2] = q[1] === 2 ? 0 : 1; dv.setUint16(3, 9, true); dv.setUint32(5, 1000 * q[1], true); dv.setUint32(9, 3, true); dv.setUint32(13, 4, true); dv.setUint32(17, 5, true); dv.setUint16(21, 6, true);
  r[23] = 4; r[24] = 11; r[25] = 3; dv.setUint32(26, 0xdeadbeef, true); return r;
};
const got = await readProcessors(kbOf(proc)), g = got.readers[1];
ok(got.carried === 9 && got.asked === 2 && got.scanUs === 21 && got.readers.length === 3, "summary fields");
ok(!g.alive && g.build === 9 && g.good === 2000 && g.bad === 3 && g.missed === 4 && g.relined === 5 && g.silences === 6 && g.load === 4 && g.error === 11 && g.tries === 3 && g.detail === 0xdeadbeef, "one processor's fields");
let msg = ""; try { await readProcessors(kbOf(async () => null)); } catch (e) { msg = e.message; }
ok(/does not report/.test(msg), "firmware without 0xBA: said");

console.log(bad ? `${bad} FAILED` : "all good");
process.exit(bad ? 1 : 0);
