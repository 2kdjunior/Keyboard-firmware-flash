// Nations N32H48x route (app/nations.mjs) against the pretend Magger60 in
// app/fake_nations.mjs (made-up bytes, no vendor data) and the bundled Soul
// N32H build (app/firmware/nations/), then the same as an MCHOSE Ace 68 Turbo
// 8K. Untested on a keyboard.
// Run: node app/tests/nations_check.mjs
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  L, BOARDS, boardFor, appIdFor, ENTER_UPDATE, stockRequest, guardStock, bootErase, bootChunk, bootFinish, guardBoot, BOOT,
  backupChip, checkDump, checkImage, checkSoul, soulImage, stockImageFromDump, planInstall, writeImage, tailLength,
  N32H_PINS, n32hPinName, MCHOSE_N32H, isBootloader, isMagger60, OFFERED, boardOfStock, boardOfBoot, pickBootHid, hidIo,
} from "../nations.mjs";
import { FakeMagger60, makeChip } from "../fake_nations.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
let fails = 0, n = 0;
const ok = (c, m) => { n++; console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) fails++; };
const throws = (f, re) => { try { f(); return false; } catch (e) { return re.test(e.message); } };
const rejects = async (p, re) => { try { await p; return false; } catch (e) { return re.test(e.message) ? e : false; } };
const eq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const put32 = (b, o, v) => { b[o] = v & 255; b[o + 1] = (v >>> 8) & 255; b[o + 2] = (v >>> 16) & 255; b[o + 3] = (v >>> 24) & 255; };
const M60 = BOARDS[0];

const SOUL_FILE = join(ROOT, "app/firmware/nations/Soul-N32H-v1.22.0.bin");
const BUILT = join(ROOT, "build/soul-n32h/soul-n32h.bin");
const soul = new Uint8Array(readFileSync(existsSync(BUILT) ? BUILT : SOUL_FILE));
const bundled = new Uint8Array(readFileSync(SOUL_FILE));

// 1. The stock-app guard
ok(stockRequest(0xe0, 0x8000, 56)[3] === ((56 + 0x00 + 0x80) & 255) && stockRequest(0x03, 0, 31)[0] === 0x55, "E0 / 03 read requests built with the right checksum");
ok([0x01, 0x02, 0x06, 0xe1, 0x81, 0x84, 0xa1].every((c) => throws(() => stockRequest(c, 0, 0), /not a read/)), "write / reset / boot commands can't be built for the stock app");
const raw = (f) => { const p = stockRequest(0xe0, 0x100, 8); f(p); return p; };
ok(throws(() => guardStock(raw((p) => { p[20] = 1; })), /no data/), "guard: a read request with payload is refused");
ok(throws(() => guardStock(raw((p) => { p[2] = 0x55; })), /Masked/), "guard: masked (XOR) packets are refused");
ok(throws(() => guardStock(raw((p) => { p[3] ^= 1; })), /Checksum/), "guard: wrong checksum is refused");
ok(throws(() => guardStock(raw((p) => { p[0] = 0x5f; })), /'U' read packets/), "guard: any other '_' packet is refused");
ok(throws(() => stockRequest(0xe0, 0x7fff0, 56), /beyond/) && throws(() => guardStock(raw((p) => { p[1] = 0xe1; p[3] = p[3]; })), /not a read/), "guard: reads past 512 KB and E1 are refused");
ok(guardStock(ENTER_UPDATE) === ENTER_UPDATE && ENTER_UPDATE.slice(0, 9).join() === [0x5f, 6, 0, 0x52, 1, 0, 0, 0, 0x51].join() && ENTER_UPDATE.slice(9).every((v) => !v), "the enter-update-mode packet is exactly 5F 06 00 52 01 00 00 00 51 + zeros");

// 2. The bootloader guard
const img = new Uint8Array(0x38000).fill(0x11);
ok(bootErase().slice(0, 7).join() === [0x81, 7, 0xf5, 0x19, 0x1f, 0xaf, 0].join(), "erase packet: 81 07 F5 19 1F AF 00");
ok(bootChunk(BOOT.WRITE, 0x40, img)[1] === 32 && bootChunk(BOOT.VERIFY, 0x40, img)[0] === 0x82 && bootFinish(BOOT.END).slice(0, 3).join() === "131,1,0", "write / verify / end packets");
const tamper = (f) => { const p = bootChunk(BOOT.WRITE, 0, img); f(p); return p; };
ok(throws(() => guardBoot(tamper((p) => { p[6] = 0x12; }), img), /differ/), "boot guard: chunk bytes must equal the image");
ok(throws(() => guardBoot(tamper((p) => { p[50] = 1; }), img), /zero padded/), "boot guard: padding must be zero");
ok(throws(() => guardBoot(tamper((p) => { p[0] = 0x85; }), img), /not part/) && throws(() => guardBoot(tamper((p) => { p[0] = 0x01; }), img), /not part/), "boot guard: unknown commands are refused");
ok(throws(() => { const p = bootErase(); p[4] = 0x20; guardBoot(p, null); }, /19F5:AF1F/), "boot guard: erase must carry 19F5:AF1F");

// 3. Keeping the stock: read twice, identical, checked
const chip0 = makeChip();
let kb = new FakeMagger60(makeChip());
let got = await backupChip(kb, {});
ok(eq(got.dump, chip0), "whole chip kept, byte for byte (512 KB)");
ok(got.info.version === "115" && /Dec 01 2025/.test(got.info.build), "firmware version / build read first");
const e0 = kb.sent.filter((s) => s.p[1] === 0xe0).length;
ok(e0 === 1 + 2 * Math.ceil(L.readEnd / 56) + Math.ceil((L.size - L.readEnd) / 56), `0x08000000-0x08041FFF read twice, the rest once (${e0} reads)`);
ok(kb.forbidden.length === 0 && kb.sent.every((s) => { try { guardStock(s.p); return s.p[0] === 0x55; } catch { return false; } }), "only 03 / E0 read requests went to the stock firmware");
ok(kb.mode === "stock" && eq(kb.flash, chip0), "keeping the stock changes nothing on the keyboard");
ok(got.tail === 0x128 && tailLength(chip0) === 0x128, "the stock RW tail (0x128 bytes) is found");

kb = new FakeMagger60(makeChip(), { flakyAt: 0x20000 });
ok(await rejects(backupChip(kb), /two reads of the chip differ/) && kb.mode === "stock" && !kb.sent.some((s) => s.p[0] === 0x5f), "two reads that differ: refused, nothing kept, update mode never asked for");
kb = new FakeMagger60(makeChip(), { readProtected: true });
ok(await rejects(backupChip(kb), /do not look like a program/) && kb.sent.length === 2, "read-protected / unexpected answers: stops after the two sanity reads");
let c = makeChip(); c[0x50000] = 0;
ok(await rejects(backupChip(new FakeMagger60(c)), /Soul keeps its own pages/), "data where Soul keeps its pages: refused");
c = makeChip({ tail: 0x400 });
ok(await rejects(backupChip(new FakeMagger60(c)), /more data after the settings/), "a bigger RW tail than known: refused");
c = makeChip(); put32(c, L.appId, appIdFor(0x3837, 0x300d));
ok(await rejects(backupChip(new FakeMagger60(c)), /keyboard ID/), "another keyboard's ID block: refused");
ok(await rejects(backupChip(new FakeMagger60(makeChip()), { board: boardFor(0x3837, 0x300d) }), /not proven/), "MCHOSE: no read back attempted");

// 4. Soul files
ok(checkSoul(bundled).length === bundled.length && checkSoul(soul).length === soul.length, `bundled Soul N32H passes its checks (${bundled.length} bytes)`);
const bad = bundled.slice(); bad[0x2000] ^= 1;
ok(throws(() => checkSoul(bad), /damaged/), "a damaged Soul file is refused");
const other = bundled.slice(); put32(other, 0x218 + 12, 1);
ok(throws(() => checkSoul(other), /not a Soul N32H file/), "a Soul file for another maker's updater is refused");
ok(throws(() => checkSoul(new Uint8Array(0x20004)), /too big/), "a Soul file bigger than the program area is refused");
const r0 = checkSoul(soul);
ok(r0.length % 4 === 0 && soul.length <= 0x20000, "Soul fits the 128 KB program area");

// 5. Plans
ok(!planInstall({ board: M60, soul }).ok && /Keep the whole chip first/.test(planInstall({ board: M60, soul }).errors[0]), "Magger60: no install before the whole chip is kept");
let plan = planInstall({ board: M60, dump: got.dump, soul });
ok(plan.ok && plan.offered && plan.soul.length === 0x38000 && plan.stock.length === 0x38128, "Magger60 plan: Soul image 0x38000 bytes, stock image 0x38128 bytes");
ok(eq(plan.soul.subarray(0x20000), chip0.subarray(L.settings, L.settingsEnd)) && plan.soul.subarray(soul.length, 0x20000).every((v) => v === 0xff), "Soul image = Soul, padding, then the keyboard's own settings pages unchanged");
ok(checkImage(plan.soul).length === 0 && checkImage(plan.stock).length === 0, "both images pass open-magger60's image checks");
const mc = boardFor(0x3837, 0x300d);
let mp = planInstall({ board: mc, soul });
ok(!mp.ok && !mp.offered && /stock file is needed first/.test(mp.errors[0]), "MCHOSE Mix 87 III without the stock file: refused (nothing is erased without it)");
const makerFile = new Uint8Array(0x38128); makerFile.set(chip0.subarray(L.app, L.tail + 0x128)); put32(makerFile, L.appId - L.app, appIdFor(0x3837, 0x300d));
mp = planInstall({ board: mc, stock: makerFile, soul });
ok(!mp.ok && !mp.offered && mp.soul && mp.errors.length === 1 && /not confirmed/.test(mp.errors[0]), "MCHOSE with its stock file: images build, but not offered (update mode not confirmed: research)");
ok(!planInstall({ board: mc, stock: plan.stock, soul }).errors.length === false && /does not fit/.test(planInstall({ board: mc, stock: plan.stock, soul }).errors[0]), "a Magger60 file is refused for an MCHOSE board");
kb = new FakeMagger60(makeChip(), { mode: "boot" });
ok(await rejects(writeImage(kb, mp.soul, { board: mc }), /not confirmed/) && kb.sent.length === 0, "MCHOSE: the writer refuses before sending anything");
ok(MCHOSE_N32H.length === 6 && OFFERED.map((b) => b.id).join() === "magger60,turbo8k" && BOARDS.filter((b) => b.status === "beta").length === 2, "the Magger60 and the MCHOSE Ace 68 Turbo 8K are offered; six other MCHOSE N32H boards are research");

// 6. Install Soul, the way the app does it
kb = new FakeMagger60(makeChip());
got = await backupChip(kb);
plan = planInstall({ board: M60, dump: got.dump, soul });
await kb.request(ENTER_UPDATE);
ok(kb.mode === "boot" && (kb.flash[L.flag] & 1) === 1, "the enter packet: stock firmware sets its flag and restarts in update mode (19F5:AF1F)");
let prog = 0;
const w = await writeImage(kb, plan.soul, { progress: (f) => { prog = f; } });
ok(w.packets === 2 * 0x38000 / 32 + 3 && prog === 1, `Soul written: erase, ${0x38000 / 32} writes, ${0x38000 / 32} verifies, end, run`);
ok(kb.mode === "soul" && kb.usb.join() === [0x1209, 1].join(), "the bootloader starts Soul (USB 1209:0001)");
ok(eq(kb.flash.subarray(L.app, L.app + soul.length), soul) && eq(kb.flash.subarray(L.settings, L.settingsEnd), chip0.subarray(L.settings, L.settingsEnd)), "flash: Soul at 0x08008000, settings pages unchanged");
ok(eq(kb.flash.subarray(L.tail, L.tail + L.sector), chip0.subarray(L.tail, L.tail + L.sector)) && eq(kb.flash.subarray(0, L.status), chip0.subarray(0, L.status)), "the bootloader and the stock RW tail are never touched");
ok(kb.violations === 0 && kb.forbidden.length === 0, "no write over unerased flash, no packet outside the protocol");

// 7. The way back: Soul -> update mode -> the stock image from the kept copy
await kb.request(Uint8Array.from([0xd7, 1, ...new Array(62).fill(0)]));
ok(kb.mode === "boot" && kb.flash.subarray(L.soulOwn).every((v) => v === 0xff), "Soul's leave (mode 1): its own pages erased, update mode");
await writeImage(kb, plan.stock);
ok(kb.mode === "stock" && eq(kb.flash.subarray(L.app), chip0.subarray(L.app)) && eq(kb.flash.subarray(0, L.status), chip0.subarray(0, L.status)), "stock firmware back: 0x08008000-0x0807FFFF and the bootloader byte for byte as kept");
ok(kb.violations === 0, "way back: no write over unerased flash");

// 8. Interrupted, verify errors, recovery
kb = new FakeMagger60(makeChip(), { mode: "boot" });
kb.unplugAfter = 1000;
const e1 = await rejects(writeImage(kb, plan.soul), /stays in update mode/);
ok(e1 && e1.inUpdateMode, "unplugged half way: stops, says the keyboard stays in update mode");
kb.unplugAfter = null;
ok(kb.powerCycle() === "boot", "after an interrupted write the bootloader stays in update mode (its ID block was erased)");
await writeImage(kb, plan.soul);
ok(kb.mode === "soul", "writing again from update mode finishes the install");
kb = new FakeMagger60(makeChip(), { mode: "boot" });
kb.corruptVerify = true;
ok(await rejects(writeImage(kb, plan.soul), /stays in update mode/) && !kb.sent.some((s) => s.p[0] === 0x84) && kb.mode === "boot", "a verify error: stops, 'run' (0x84) never sent, still in update mode");
kb.corruptVerify = false;
await writeImage(kb, plan.stock);
ok(kb.mode === "stock" && eq(kb.flash.subarray(L.app), chip0.subarray(L.app)), "from there the stock firmware goes back on");
kb = new FakeMagger60(makeChip(), { mode: "boot" });
const badImg = plan.soul.slice(); put32(badImg, 0, 0x30000000);
ok(await rejects(writeImage(kb, badImg), /stack pointer.*Nothing was sent/) && kb.sent.length === 0, "an image that fails the checks is refused before the first packet");
const flagImg = plan.soul.slice(); flagImg[L.flag - L.app] |= 1;
ok(checkImage(flagImg).some((e) => /flag/.test(e)), "an image with the update-mode flag set is refused");

// 9. Safety net: the keys at plug-in and a dead Soul
kb = new FakeMagger60(makeChip(), { mode: "boot" });
await writeImage(kb, plan.soul);
ok(kb.powerCycle(true) === "boot", "Esc + left Ctrl at plug-in: update mode, whatever runs");
await kb.request(Uint8Array.from([0xd7, 0, ...new Array(62).fill(0)]));
ok(kb.mode === "boot" && kb.flash[L.soulOwn] !== 0xff, "Soul's leave (mode 0): update mode, Soul's pages kept");

// 10. Pins and IDs
const C = readFileSync(join(ROOT, "fw/src/hardware/n32h48x/soul_n32h_hw.c"), "utf8");
const block = C.slice(C.indexOf("N32H_PIN_MAP begin"), C.indexOf("N32H_PIN_MAP end"));
const pairs = [...block.matchAll(/\{SA_PIN\((\d+), (\d+)\), N32H_PIN\('([A-F])', (\d+)\)\}/g)].map((m) => [+m[1] * 16 + +m[2], `P${m[3]}${m[4]}`]);
ok(pairs.length === 49 && pairs.length === Object.keys(N32H_PINS).length && pairs.every(([id, name]) => n32hPinName(id) === name), `JS pin names match the C pin map (${pairs.length} pins)`);
ok(isBootloader({ vendorId: 0x19f5, productId: 0xaf1f }) && isMagger60({ vendorId: 0x19f5, productId: 0xfb49 }) && !isMagger60({ vendorId: 0x19f5, productId: 0x6120 }), "USB IDs: Magger60 FB49, update mode AF1F, NuPhy Air75 HE not taken");
{
  const sent = [];
  const hid = { vendorId: 0x19f5, productId: 0xaf1f, addEventListener() {}, removeEventListener() {}, sendReport(_id, p) { sent.push(p); return Promise.resolve(); } };
  const io = hidIo(hid, "boot");
  ok(await rejects(io.request(Uint8Array.from([0x99, ...new Array(63).fill(0)]), 50), /never sent/) && sent.length === 0, "boot hidIo refuses an unknown packet before it is sent");
  const chunk = new Uint8Array(64); chunk[0] = BOOT.WRITE; chunk[1] = 1;
  ok(await rejects(io.request(chunk, 50), /checked against the image/) && sent.length === 0, "boot hidIo refuses a write packet until the image is attached");
  io.image = new Uint8Array(64);
  await io.request(bootErase(M60), 20).catch(() => null);
  ok(sent.length === 1 && sent[0][0] === BOOT.ERASE, "boot hidIo sends a guarded erase once the board is known");
}
ok(eq(stockImageFromDump(chip0).subarray(0, 8), chip0.subarray(L.app, L.app + 8)) && checkDump(chip0).ok, "a made-up stock chip passes checkDump");

// 11. The MCHOSE Ace 68 Turbo 8K: the same steps under its own IDs
const T8 = boardFor(0x3837, 0x3028);
const chip8 = makeChip({ board: T8, tail: 0x158, seed: 8 });
const turbo = (opts = {}) => new FakeMagger60(chip8.slice(), { board: T8, ...opts });
ok(boardOfStock({ vendorId: 0x3837, productId: 0x3028 }) === T8 && boardOfBoot({ vendorId: 0x3837, productId: 0x3029 }) === T8 && !boardOfStock({ vendorId: 0x3837, productId: 0x3026 }) && !boardOfBoot({ vendorId: 0x3837, productId: 0x3027 }), "Turbo 8K: 3837:3028 and its update mode 3837:3029; the 16K version (3026 / 3027) is not taken");
ok(bootErase(T8).slice(0, 7).join() === [0x81, 7, 0x37, 0x38, 0x29, 0x30, 0].join() && throws(() => guardBoot(bootErase(M60), null, T8), /3837:3029/) && throws(() => guardBoot(bootErase(T8), null), /19F5:AF1F/), "Turbo 8K: erase packet 81 07 37 38 29 30 00 as M HUB sends it; one board's erase packet is refused for the other");
kb = turbo();
ok(await rejects(backupChip(kb), /keyboard ID/) && kb.mode === "stock", "Turbo 8K read as a Magger60: refused");
got = await backupChip(kb, { board: T8 });
ok(eq(got.dump, chip8) && got.tail === 0x158 && kb.forbidden.length === 0, "Turbo 8K: whole chip kept, byte for byte, by reads only");
ok(!planInstall({ board: M60, dump: got.dump, soul }).ok && !planInstall({ board: T8, dump: chip0, soul }).ok, "one keyboard's copy is refused for the other");
plan = planInstall({ board: T8, dump: got.dump, soul });
await kb.request(ENTER_UPDATE);
ok(plan.ok && kb.mode === "boot" && kb.usb.join() === [0x3837, 0x3029].join(), "Turbo 8K: plan ready, the enter packet leads to 3837:3029");
const n0 = kb.sent.length;
ok(await rejects(writeImage(kb, plan.soul), /ID block is wrong/) && kb.sent.length === n0, "Turbo 8K image with the Magger60's writer: refused before the first packet");
await writeImage(kb, plan.soul, { board: T8 });
ok(kb.mode === "soul" && eq(kb.flash.subarray(L.settings, L.tail + L.sector), chip8.subarray(L.settings, L.tail + L.sector)) && eq(kb.flash.subarray(0, L.status), chip8.subarray(0, L.status)), "Turbo 8K: Soul on, settings, data and bootloader untouched");
await kb.request(Uint8Array.from([0xd7, 1, ...new Array(62).fill(0)]));
await writeImage(kb, plan.stock, { board: T8 });
ok(kb.mode === "stock" && eq(kb.flash.subarray(L.app), chip8.subarray(L.app)) && kb.violations === 0 && kb.forbidden.length === 0, "Turbo 8K: the stock firmware back, byte for byte");
const two = [{ vendorId: 0x19f5, productId: 0xaf1f }, { vendorId: 0x3837, productId: 0x3029 }];
ok(pickBootHid(two, T8) === two[1] && pickBootHid(two, M60) === two[0] && throws(() => pickBootHid(two), /Unplug the other/), "with one of each in update mode, each box takes its own");
c = chip8.slice(); c[0x50000] = 0;
const look = await rejects(backupChip(new FakeMagger60(c, { board: T8 }), { board: T8 }), /Soul keeps its own pages/);
ok(look && eq(look.dump, c), "a chip laid out otherwise: refused, and what was read is handed on to look at");

console.log(`\n${n - fails}/${n} checks passed`);
process.exit(fails ? 1 : 0);
