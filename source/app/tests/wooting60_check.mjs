// Wooting 60HE+ (31E3:1320, update mode 132F) through Wooting's factory
// bootloader 2.0, in node, with a pretend 60HE+ (app/fake_wooting.mjs) and the
// real Soul build in app/firmware/wooting. Checks:
//  - the model table: 60HE+ installable, its limits; 60HE (ARM), Two HE
//    (ARM), 60HE v2 and 80HE+ listed but not offered (nothing is sent);
//  - the image: 0x08007000, inside 912 blocks (code below 0x08040000), CRC-24
//    the same as the builder's json; 80HE images refused and the other way;
//  - the install: stock "enter update mode" (option bits 0), 64-byte replies
//    and four 64-byte output reports per block, unlock, start, blocks in
//    order, LastBlock answered 0x66 (skipped), CRC-24, only then Reboot(1);
//    nothing written outside the app blocks;
//  - a damaged block: no Reboot(1), stays in update mode;
//  - an update mode answering in 256-byte reports: refused before unlock;
//  - the way back: Fn + Backspace reaches update mode with Soul on it, and
//    the stock image (what Wootility would write) goes back the same way.
// Built and checked here only; untested on a keyboard.
// Run: node app/tests/wooting60_check.mjs
import fs from "node:fs";
import * as W from "../wooting.mjs";
import { fakeWooting60HEPlus } from "../fake_wooting.mjs";
import { backToStockSteps } from "../wootingui.mjs";

let fails = 0;
const ok = (c, m) => { console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) fails++; };
const t = (f) => { try { f(); return "passed"; } catch (e) { return e.message; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = new URL("../", import.meta.url);

const M = W.MODELS[0x1320];
const bin = new Uint8Array(fs.readFileSync(new URL(M.firmware.file, root)));
let json = null;
try { json = JSON.parse(fs.readFileSync(new URL("../build/wooting-60he-plus/wooting-60he-plus.json", root), "utf8")); } catch { /* not built here */ }

// Model table
ok(M.installable && M.offered !== false && W.blockingGaps(0x1320).length === 0, "60HE+: installable, no blocking gap");
ok(M.appBase === 0x08007000 && M.boot === 0x132f && M.maxBlocks === 912 && M.zeroWaitEnd === 0x08040000 && M.reportLen === 64,
  "60HE+: app at 0x08007000, update mode 132F, at most 912 blocks (code below 0x08040000), 64-byte reports");
ok(M.combo === "Fn + Backspace", "60HE+: recovery key combination Fn + Backspace");
for (const [pid, name] of [[0x1310, "60HE (ARM)"], [0x1230, "Two HE (ARM)"], [0x1340, "60HE v2"], [0x1410, "80HE+"]]) {
  const m = W.MODELS[pid];
  ok(m && m.offered === false && !m.installable && W.blockingGaps(pid).some((g) => g.id === "not-offered")
    && /installs on/.test(t(() => W.checkImage(bin, pid))), `${name}: listed, not offered, image refused`);
}
ok(/signed/.test(W.MODELS[0x1340].why) && /signed/.test(W.MODELS[0x1410].why), "60HE v2 / 80HE+: the reason is the reported signed bootloader");
ok(/guessed/.test(W.MODELS[0x1310].why) && /guessed/.test(W.MODELS[0x1230].why), "60HE (ARM) / Two HE (ARM): the reason is the guessed chip");

// Image
const img = W.checkImage(bin, 0x1320);
ok(img.count === Math.ceil(bin.length / 256) && img.count <= 912 && 0x08007000 + img.count * 256 <= 0x08040000,
  `Soul image: ${img.count} blocks from 0x08007000, ends at 0x${(0x08007000 + img.count * 256).toString(16)}`);
ok(img.sp > 0x20000000 && img.sp <= 0x20010000 && (img.reset & ~1) >= 0x08007000, `stack 0x${img.sp.toString(16)} in 64 KB RAM, reset 0x${img.reset.toString(16)} in the image`);
if (json) ok(json.crc24 === "0x" + img.crc.toString(16).padStart(6, "0") && json.blocks === img.count && json.start_address === "0x08007000",
  `CRC-24 0x${img.crc.toString(16)} and block count match the builder's json`);
else console.log("skip json comparison (build/wooting-60he-plus not built)");
const b80 = new Uint8Array(fs.readFileSync(new URL(W.MODELS[0x1400].firmware.file, root)));
ok(/build for the Wooting 80HE/.test(t(() => W.checkImage(b80, 0x1320))), "the 80HE build is refused on the 60HE+ (Soul's build for another model)");
ok(/stack is outside/.test(t(() => W.checkImage(b80.map((x, i) => (i >= 0x200 && x === 0x53 ? 0 : x)), 0x1320))), "an 80HE-style image with no name is still refused (its stack is outside 64 KB)");
ok(/build for the Wooting 60HE\+/.test(t(() => W.checkImage(bin, 0x1400))), "the 60HE+ build is refused on the 80HE (Soul's build for another model)");
ok(/build for the Wooting 80HE/.test(t(() => W.checkImage({ base: 0x08007000, bytes: Uint8Array.from([...bin.subarray(0, 0x200), ...new TextEncoder().encode("Soul 80HE")]) }, 0x1320))),
  "an image naming Soul 80HE is refused on the 60HE+ whatever its start");
{
  const big = new Uint8Array(913 * 256).fill(0); big.set(bin.subarray(0, 8));
  ok(/more than the 912 blocks/.test(t(() => W.checkImage(big, 0x1320))), "913 blocks refused");
}
ok(/outside/.test(t(() => W.blockAddress(0x1320, -1, 10))) && W.blockAddress(0x1320, 0, 1) === 0x08007000, "block 0 lands at 0x08007000, nothing below");

// Back to stock wording
{
  const s = backToStockSteps(M).join(" ");
  ok(/Wootility/.test(s) && /Fn \+ Backspace/.test(s), "back to stock: Wootility, Fn + Backspace");
}

// Install end to end on the pretend 60HE+
async function waitDev(fk, pid, ms = 3000) {
  const until = Date.now() + ms;
  for (;;) {
    const d = (await fk.hid.getDevices()).find((x) => x.productId === pid);
    if (d || Date.now() > until) return d || null;
    await sleep(20);
  }
}
async function toUpdate(fk) {
  const cfg = (await fk.hid.getDevices()).find((d) => d.productId === 0x1320 && d.collections.some((c) => c.usagePage === W.CONFIG_PAGE));
  await cfg.open();
  await cfg.sendFeatureReport(1, W.stockToUpdate());
  const up = await waitDev(fk, 0x132f);
  await up.open();
  return up;
}
const reports = (fk) => fk.log.filter((l) => l.startsWith("bl:bad-report-size"));

{
  globalThis.__wootWrites = [];
  const fk = fakeWooting60HEPlus({ soulImage: img.padded });
  await sleep(10);
  const up = await toUpdate(fk);
  ok(fk.log.includes("to-update:0") && !fk.log.includes("combo-off!"), "stock firmware asked for update mode with option bits 0 (key combination stays on)");
  const bl = new W.WootingBootloader(up, { sleep });
  const st = await bl.state();
  ok(st.reportLen === 64 && st.version === "2.0" && st.serial === null, `bootloader ${st.version}, ${st.reportLen}-byte reports, serial command unsupported (0x66) and skipped`);
  let lastText = "";
  await bl.install(0x1320, img, (f, txt) => { lastText = txt; });
  bl.close();
  const seq = fk.log.filter((l) => l.startsWith("bl:") && !/^bl:[019]$/.test(l));
  const want = ["bl:6:ffaaffbb", `bl:2:${img.count.toString(16)}`, "bl:8", "bl:4", "bl:5:1"];
  ok(JSON.stringify(seq) === JSON.stringify(want), `unlock, start(${img.count}), blocks, LastBlock (0x66, skipped), CRC-24, then Reboot(1): ${seq.join(" ")}`);
  ok(!reports(fk).length, "every block went as four 64-byte output reports");
  const w = globalThis.__wootWrites;
  ok(w.length === img.count && w.every((a, i) => a === 0x08007000 + i * 256), `${w.length} blocks written, in order, all from 0x08007000`);
  ok(Math.min(...w) >= 0x08007000 && Math.max(...w) + 256 <= 0x08040000, "nothing written below 0x08007000 or past 0x08040000");
  ok(fk.chip.subarray(0, 0x7000).every((x, i) => x === fk.original[i]) && fk.chip.subarray(0xfd000).every((x, i) => x === fk.original[0xfd000 + i]),
    "bootloader and Wooting's pages unchanged");
  await sleep(500);
  ok(fk.mode === "soul" && fk.log.includes("boot:soul"), "after Reboot(1) Soul starts");
  ok((await fk.hid.getDevices()).some((d) => d.vendorId === 0x1209 && d.productId === 0x0001), "Soul shows up as 1209:0001");

  // The way back: the key combination, then the stock image through the
  // same bootloader (what Wootility does)
  fk.holdCombo();
  const up2 = await waitDev(fk, 0x132f);
  ok(!!up2, "Fn + Backspace at plug-in: update mode 132F with Soul on the keyboard");
  await up2.open();
  const bl2 = new W.WootingBootloader(up2, { sleep });
  const st2 = await bl2.state();
  ok(st2.comboHeld, "the bootloader reports the key combination held");
  // Stock as the pretend chip had it (Wootility writes Wooting's own image;
  // here the original bytes of the same length stand in for it)
  const stockBytes = fk.original.slice(0x7000, 0x7000 + 0x20000);
  globalThis.__wootWrites = [];
  const blocks = [];
  for (let i = 0; i < stockBytes.length / 256; i++) blocks.push(stockBytes.subarray(i * 256, i * 256 + 256));
  // checkImage limits Soul to 912 blocks; Wootility's image is larger, so
  // the stock image goes in through the same commands directly
  await bl2.exchange(W.BL.unlock, W.UNLOCK_KEY);
  await bl2.exchange(W.BL.startUpload, blocks.length);
  for (let i = 0; i < blocks.length; i++) {
    for (let o = 0; o < 256; o += 64) await up2.sendReport(0, blocks[i].subarray(o, o + 64));
    await bl2.exchange(W.BL.writeBlock, i);
  }
  const crc = await bl2.crc();
  ok(crc === W.crc24(stockBytes), "stock image written back through the same bootloader, CRC-24 matches");
  await bl2.send(W.BL.reboot, W.MARK_COMPLETE);
  bl2.close();
  await sleep(500);
  ok(fk.mode === "stock", "stock firmware runs again (the route Wootility uses)");
}

// A damaged block: no Reboot(1)
{
  globalThis.__wootWrites = [];
  const fk = fakeWooting60HEPlus({ soulImage: img.padded, corruptBlock: 7 });
  await sleep(10);
  const up = await toUpdate(fk);
  const bl = new W.WootingBootloader(up, { sleep });
  const r = await bl.install(0x1320, img).then(() => "went", (e) => e.message);
  bl.close();
  ok(/does not match the file/.test(r), "a damaged block: CRC-24 mismatch reported");
  ok(!fk.log.includes("bl:5:1"), "no Reboot(1): the damaged firmware is not allowed to start");
  fk.replug();
  ok(!!(await waitDev(fk, 0x132f)), "replugged: still in update mode");
}

// An update mode with 256-byte reports is not a 60HE+ bootloader 2.0
{
  const fk = fakeWooting60HEPlus({ bootVersion: "2.3", startInUpdate: true });
  const up = await waitDev(fk, 0x132f);
  await up.open();
  const bl = new W.WootingBootloader(up, { sleep });
  const r = await bl.install(0x1320, img).then(() => "went", (e) => e.message);
  bl.close();
  ok(/256-byte reports/.test(r) && /Nothing was written/.test(r) && !fk.log.some((l) => /^bl:[2-8]/.test(l)), "256-byte reports: refused before unlock, nothing written");
}

// Nothing is sent to a model that is not offered
{
  const fakeDev = { sent: [], addEventListener() {}, removeEventListener() {}, async sendFeatureReport(id, d) { this.sent.push(d); }, async sendReport(id, d) { this.sent.push(d); } };
  const bl = new W.WootingBootloader(fakeDev, { sleep });
  for (const pid of [0x1340, 0x1410, 0x1310, 0x1230]) {
    const r = await bl.install(pid, img).then(() => "went", (e) => e.message);
    ok(/Not offered/.test(r) && /Nothing was written/.test(r), `install(${pid.toString(16)}) refused: not offered`);
  }
  ok(fakeDev.sent.length === 0, "nothing was sent to a not-offered model");
}

console.log(fails ? `${fails} FAILED` : "all ok");
process.exit(fails ? 1 : 0);
