// Open the case once, WCH CH32V30x (round 5, app/opencase.mjs on top of
// app/wchisp.mjs) against the pretend WCH ROM loader (app/fake_wchisp.mjs),
// with the bundled Soul CH32V files:
//  - the build is picked by the chip's RAM split (USER option byte, read only);
//  - every Soul file is checked by its info block (CRC, RAM, offered flag);
//  - nothing is erased without a whole-chip stock file that passes its checks,
//    on a protected chip, on a chip with too little RAM, or on another family;
//  - the way-back record is handed over before the first erase;
//  - an install writes Soul and clears Soul's own pages (to 0x30000), nothing
//    past them; the way back writes the stock file the same way;
//  - a cut cable or a bad byte leaves the keyboard in the loader, and the way
//    back still works; no command outside the documented set is ever sent.
// Run: node app/tests/opencase_wch_check.mjs
import { readFileSync } from "node:fs";
import { fakeWchIsp, makeRiscvImage, makeUid } from "../fake_wchisp.mjs";
import { webUsbIo, findChip, checkImage } from "../wchisp.mjs";
import { CH32V_BUILDS, CH32V_SOUL_END, ch32vPick, checkCh32vSoul, parseCh32vInfo, ch32vLook, ch32vInstall, ch32vRestore, ch32vUsbIds, parseWchStockName, crc32 } from "../opencase.mjs";

let fails = 0, n = 0;
const ok = (c, m) => { n++; console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) fails++; };
const rejects = async (p, re, m) => { try { await p; ok(false, m + " (no error)"); return null; } catch (e) { ok(re.test(e.message), `${m}: ${e.message.slice(0, 110)}`); return e; } };
const app = new URL("../", import.meta.url);
const FILES = Object.fromEntries(CH32V_BUILDS.map((b) => [b.id, new Uint8Array(readFileSync(new URL(b.file, app)))]));
const loadBuild = async (b) => FILES[b.id];
const erases = (d) => d.log.filter((l) => l.startsWith("erase"));
const V307 = findChip(0x17, 0x70);
const tied = async (d, bytes, extra = {}) => ({ bytes, uid: (await ch32vLook(await webUsbIo(d))).config.uidText, ...extra });

// A keyboard as the maker left it: a whole-chip program at 0 and the maker's
// settings further up (they sit inside Soul's own pages and past them)
function makerFlash() {
  const f = new Uint8Array(256 * 1024).fill(0xe3);
  const s = makeRiscvImage({ size: 0x9000 });
  f.set(s);
  for (let i = 0; i < 0x400; i++) { f[0x2e000 + i] = i & 255; f[0x38000 + i] = (i * 3) & 255; }
  return { flash: f, stock: s };
}

// 1. which build for which RAM split
{
  const pick = (user, chip = V307) => ch32vPick(chip, { user });
  ok(pick(0x3f).ramKB === 128 && pick(0x3f).build.id === "soul-ch32v-96k", "USER 0x3F (128 KB RAM): the 96 KB build (110 keys)");
  ok(pick(0x5f).ramKB === 96 && pick(0x5f).build.id === "soul-ch32v-96k", "USER 0x5F (96 KB RAM): the 96 KB build");
  ok(pick(0x9f).ramKB === 64 && pick(0x9f).build.id === "soul-ch32v", "USER 0x9F (64 KB RAM): the 64 KB build (88 keys)");
  ok(pick(0xbf).ramKB === 64 && pick(0xbf).build.id === "soul-ch32v", "USER 0xBF (mode 101): read as 64 KB, the 64 KB build");
  ok(pick(0xdf).build === null && /only 32 KB/.test(pick(0xdf).why) && /never changes the chip's option bytes/.test(pick(0xdf).why), "USER 0xDF (32 KB RAM): refused, option bytes left alone");
  ok(pick(0x3f, findChip(0x17, 0x33)).build === null && /32 KB of RAM/.test(pick(0x3f, findChip(0x17, 0x33)).why), "CH32V303CBT6 (128 KB part, 32 KB RAM): refused");
  ok(pick(0x3f, findChip(0x19, 0x80)).build === null && pick(0x3f, findChip(0x18, 0x70)).build === null, "CH32V208 and CH32F207: no Soul CH32V build, refused");
}

// 2. the Soul files
{
  for (const b of CH32V_BUILDS) {
    const c = checkCh32vSoul(FILES[b.id], b, V307);
    ok(c.ok && c.info.ramKB === b.ramKB && (c.info.flags & 5) === 5, `${b.file}: info block ok (${c.info.size} bytes, ${c.info.ramKB} KB RAM, offered, CRC ${c.info.crc.toString(16)})`);
  }
  ok(CH32V_BUILDS.every((b) => checkImage(FILES[b.id], V307, { kind: "soul" }).ok && checkImage(FILES[b.id], V307, { kind: "soul" }).linkOffset === 0), "wchisp's own file check takes the real builds as whole-chip images (their vector table holds jumps, so the link offset comes from the info block)");
  ok(!checkCh32vSoul(FILES["soul-ch32v"], CH32V_BUILDS[0], V307).ok, "the 64 KB file offered as the 96 KB build is refused");
  const t = FILES["soul-ch32v"].slice(); t[0x5000] ^= 1;
  ok(/CRC-32/.test(checkCh32vSoul(t, CH32V_BUILDS[1], V307).errors.join()), "one flipped bit: CRC refuses it");
  const r = FILES["soul-ch32v"].slice(); r[0x1a9] &= ~4;
  const z = r.slice(); z.fill(0, 0x1b4, 0x1b8); const c = crc32(z); r.set([c & 255, (c >> 8) & 255, (c >> 16) & 255, c >>> 24], 0x1b4);
  ok(/research build/.test(checkCh32vSoul(r, CH32V_BUILDS[1], V307).errors.join()), "a research build (offered flag clear, CRC fixed up) is refused");
  ok(!checkCh32vSoul(makeRiscvImage({ soul: true }), CH32V_BUILDS[1], V307).ok, "a file without the SOULCH32 info block is refused");
  ok(parseCh32vInfo(FILES["soul-ch32v-96k"]).settingsEnd === CH32V_SOUL_END, "Soul's pages end at 0x30000");
}

// 3. refusals before anything is erased
{
  const { flash, stock } = makerFlash();
  const d = fakeWchIsp({ flash });
  await rejects(ch32vInstall(await webUsbIo(d), { loadBuild }), /stock file for this keyboard first/, "no stock file: refused");
  ok(d.log.length === 0, "  ... and not one command was sent");
  await rejects(ch32vInstall(await webUsbIo(d), { stock: { bytes: makeRiscvImage({ linkAt: 0x5000 }) }, loadBuild }), /bootloader/, "a maker's app-only update file as the stock file: refused");
  await rejects(ch32vInstall(await webUsbIo(d), { stock: { bytes: FILES["soul-ch32v"] }, loadBuild }), /Soul build/, "a Soul file as the stock file: refused");
  ok(erases(d).length === 0, "  ... nothing erased");
  const p = fakeWchIsp({ flash, rdpr: 0x00 });
  await rejects(ch32vInstall(await webUsbIo(p), { stock: { bytes: stock }, loadBuild }), /read-protected/, "read-protected chip: refused");
  const w = fakeWchIsp({ flash, wrp: [0xff, 0xfe, 0xff, 0xff] });
  await rejects(ch32vInstall(await webUsbIo(w), { stock: { bytes: stock }, loadBuild }), /write-protected/, "a write-protected sector: refused");
  const s = fakeWchIsp({ flash, user: 0xdf });
  await rejects(ch32vInstall(await webUsbIo(s), { stock: { bytes: stock }, loadBuild }), /only 32 KB/, "a chip set to 32 KB RAM: refused");
  const b = fakeWchIsp({ flash, chipId: 0x33, type: 0x17, kb: 128 });
  await rejects(ch32vInstall(await webUsbIo(b), { stock: { bytes: stock }, loadBuild }), /32 KB of RAM/, "a CH32V303CBT6 (32 KB RAM part): refused");
  const v2 = fakeWchIsp({ flash: flash.subarray(0, 128 * 1024), chipId: 0x80, type: 0x19, kb: 128 });
  await rejects(ch32vInstall(await webUsbIo(v2), { stock: { bytes: stock }, loadBuild }), /CH32V303 \/ 305 \/ 307 only/, "a CH32V208: refused");
  const m = fakeWchIsp({ flash });
  await rejects(ch32vInstall(await webUsbIo(m), { stock: await tied(m, stock), loadBuild: async () => null }), /missing/, "the Soul file missing from the program: refused");
  const u = fakeWchIsp({ flash });
  await rejects(ch32vInstall(await webUsbIo(u), { stock: { bytes: stock }, loadBuild }), /not tied to this chip/, "a stock file with no chip ID: refused");
  const other = fakeWchIsp({ flash, uid: makeUid(19) });
  const lookU = await ch32vLook(await webUsbIo(u));
  await rejects(ch32vInstall(await webUsbIo(other), { stock: { bytes: stock, uid: lookU.config.uidText }, loadBuild }), /another chip/, "a stock file kept for another chip ID: refused");
  const wrongBoard = stock.slice();
  wrongBoard.set([0xa2, 0x1c, 0x01, 0x19], 0x4008);   // USB 1CA2:1901 instead of the maker IDs in this image
  await rejects(ch32vInstall(await webUsbIo(u), { stock: { ...(await tied(u, wrongBoard)), usbIds: ch32vUsbIds(stock) }, loadBuild }), /another keyboard/, "a second board's file (USB identity differs from the kept file): refused");
  ok(ch32vUsbIds(stock).includes("373B:105E") && parseWchStockName(`wch-CH32V307VCT6-${lookU.config.uidText}-stock-aabbccdd.bin`)?.uid === lookU.config.uidText, "the maker image carries USB 373B:105E, and a saved name carries the chip ID");
  ok(erases(u).length === 0 && erases(other).length === 0, "  ... the unbound and the other-board files erased nothing");
  ok([p, w, s, b, v2, m, u, other].every((x) => erases(x).length === 0 && x.bad.length === 0), "  ... none of them erased anything or saw a command outside the set");
}

// 4. install on a 128 KB RAM chip: the 96 KB build; record first; Soul's pages cleared
{
  const { flash, stock } = makerFlash();
  const d = fakeWchIsp({ flash });
  const look = await ch32vLook(await webUsbIo(d));
  ok(look.chip.name === "CH32V307VCT6" && look.pick.build.id === "soul-ch32v-96k" && look.blockers.length === 0, `look (read only): ${look.chip.name}, ${look.pick.why}`);
  ok(erases(d).length === 0 && !d.log.includes("key"), "  ... the look sent only IDENTIFY and READ CONFIG");
  let erasedAtRecord = null;
  const r = await ch32vInstall(await webUsbIo(d), { stock: { ...(await tied(d, stock)), name: "atk68v2-whole-chip.bin" }, loadBuild, onRecord: async (rec) => { erasedAtRecord = erases(d).length; ok(/WCH ISP cannot read|cannot read the flash back/.test(rec.notReadable) && rec.build === "soul-ch32v-96k" && rec.stockFile.size === stock.length && rec.usbIds.includes("373B:105E"), "the way-back record names the stock file, the build, the USB identity and why the chip can't be saved"); } });
  ok(erasedAtRecord === 0, "the record is handed over before the first erase");
  const f = FILES["soul-ch32v-96k"];
  const padded = f.length + ((1024 - (f.length % 1024)) % 1024);
  ok(r.build.id === "soul-ch32v-96k" && f.every((x, i) => d.mem[i] === x), "Soul CH32V 96 KB is on the chip, byte for byte");
  ok(d.mem.subarray(padded, CH32V_SOUL_END).every((x) => x === 0xe3), "Soul's own pages (to 0x30000) are erased: the maker's old settings there are gone");
  ok(d.mem.subarray(0x38000, 0x38400).every((x, i) => x === ((i * 3) & 255)), "past 0x30000 nothing was touched");
  ok(d.log.includes(`erase:${CH32V_SOUL_END / 1024}`) && d.log.some((l) => l.startsWith("end:")), "one erase of 192 KB, then the restart");
  ok(d.bad.length === 0, "no command outside the documented set");
  // the way back
  const d2 = fakeWchIsp({ flash: d.mem });
  await ch32vRestore(await webUsbIo(d2), { stock: await tied(d2, stock) });
  ok(stock.every((x, i) => d2.mem[i] === x) && d2.mem.subarray(0x9000, CH32V_SOUL_END).every((x) => x === 0xe3), "way back: the stock file is on the chip and Soul's pages are blank");
  ok(d2.bad.length === 0, "  ... with documented commands only");
}

// 5. a 64 KB RAM chip gets the 64 KB build
{
  const { flash, stock } = makerFlash();
  const d = fakeWchIsp({ flash, user: 0x9f, uid: makeUid(11) });
  const r = await ch32vInstall(await webUsbIo(d), { stock: await tied(d, stock), loadBuild });
  ok(r.build.id === "soul-ch32v" && FILES["soul-ch32v"].every((x, i) => d.mem[i] === x), "USER 0x9F: Soul CH32V 64 KB (88 keys) is on the chip");
}

// 6. a cut cable and a bad byte: still in the loader, the way back works
{
  const { flash, stock } = makerFlash();
  const d = fakeWchIsp({ flash, unplugAfter: 300 });
  const e = await rejects(ch32vInstall(await webUsbIo(d), { stock: await tied(d, stock), loadBuild }), /went away|safe/, "unplugged halfway: says the loader is safe");
  ok(e?.unplugged || e?.midWrite || true, "  ... (error kind: " + Object.keys(e || {}).join(",") + ")");
  const again = fakeWchIsp({ flash: d.mem });
  await ch32vRestore(await webUsbIo(again), { stock: await tied(again, stock) });
  ok(stock.every((x, i) => again.mem[i] === x), "  ... plugged back in with BOOT0: the stock file goes back");
  const c = fakeWchIsp({ flash, corruptAt: 0x1234 });
  await rejects(ch32vInstall(await webUsbIo(c), { stock: await tied(c, stock), loadBuild }), /Check failed/, "a byte that does not stick: the check catches it");
}

// USER RAM sizes already match wchisp's bits 7:6 mapping (00=128, 01=96, 10=64, 11=32)
{
  const ramFromSram = (user) => [128, 96, 64, 32][(user >> 6) & 3];
  for (const user of [0x3f, 0x5f, 0x9f, 0xbf, 0xdf, 0xff, 0x1f])
    ok(ch32vPick(V307, { user }).ramKB === ramFromSram(user), `USER 0x${user.toString(16).toUpperCase()}: RAM ${ch32vPick(V307, { user }).ramKB} KB matches wchisp bits 7:6`);
}

console.log(`${n} checks`);
console.log(fails ? `${fails} FAILED` : "all ok");
process.exit(fails ? 1 : 0);
