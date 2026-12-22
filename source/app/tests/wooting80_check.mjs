// Wooting 80HE (31E3:1400, update mode 140F) through Wooting's factory
// bootloader, in node, with a pretend 80HE (app/fake_wooting.mjs) and the real
// Soul 2.12 build in app/firmware/wooting. Checks:
//  - the model table: installable, its limits, the key combination;
//  - the image: from 0x08008000, all code below the 0x08080000 zero-wait
//    limit and far below the settings sector (0x080C0000), stack in the
//    192 KB of RAM, Soul's 80HE name in it, CRC-24 and block count as the
//    builder's json; the 60HE+ build refused;
//  - the install on bootloader 2.3 (256-byte reports) and 2.0 (64-byte
//    reports, echo byte 0xFF, as openwoot found on regular 80HEs): unlock,
//    start, blocks in order, LastBlock, CRC-24, only then Reboot(1); nothing
//    written below 0x08008000 or on the serial page;
//  - the ways back to update mode: Soul's own update-mode command (what
//    "Put it in Wooting's update mode" sends) for one start only, and
//    Pause + Right arrow at plug-in; then the stock image (what Wootility
//    writes) through the same bootloader;
//  - a damaged block: no Reboot(1), stays in update mode.
// Built and checked here only; untested on a keyboard.
// Run: node app/tests/wooting80_check.mjs
import fs from "node:fs";
import * as W from "../wooting.mjs";
import { fakeWooting80HE } from "../fake_wooting.mjs";
import { backToStockSteps } from "../wootingui.mjs";

let fails = 0;
const ok = (c, m) => { console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) fails++; };
const t = (f) => { try { f(); return "passed"; } catch (e) { return e.message; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = new URL("../", import.meta.url);

const M = W.MODELS[0x1400];
const bin = new Uint8Array(fs.readFileSync(new URL(M.firmware.file, root)));
let json = null;
try { json = JSON.parse(fs.readFileSync(new URL("../build/wooting-80he/wooting-80he.json", root), "utf8")); } catch { /* not built here */ }

// Model table
ok(M.installable && M.offered !== false && W.blockingGaps(0x1400).length === 0, "80HE: installable, no blocking gap");
ok(M.appBase === 0x08008000 && M.boot === 0x140f && M.maxBlocks === 3936 && M.serialPage === 0x080fe000 && M.zeroWaitEnd === 0x08080000,
  "80HE: app at 0x08008000, update mode 140F, at most 3936 blocks (below the serial page), zero-wait limit 0x08080000");
ok(M.combo === "Pause (the top-right key) + Right arrow" && M.soulName === "Soul 80HE", "80HE: Pause + Right arrow, Soul's USB name 'Soul 80HE'");
ok(M.firmware.version === "2.12" && /Soul-Wooting-80HE-v2\.12\.bin$/.test(M.firmware.file), "bundled Soul 2.12 for the 80HE");

// Image
const img = W.checkImage(bin, 0x1400);
const end = 0x08008000 + img.count * 256;
ok(img.count === Math.ceil(bin.length / 256) && end <= 0x08080000 && end <= 0x080c0000,
  `Soul image: ${img.count} blocks from 0x08008000, ends at 0x${end.toString(16)} (below the zero-wait limit and the settings sector 0x080C0000)`);
ok(img.sp > 0x20000000 && img.sp <= 0x20030000 && (img.reset & ~1) >= 0x08008000 && (img.reset & ~1) < end,
  `stack 0x${img.sp.toString(16)} in 192 KB RAM, reset 0x${img.reset.toString(16)} in the image`);
ok(new TextDecoder("latin1").decode(bin).includes("Soul 80HE"), "the image carries Soul's 80HE USB name");
if (json) ok(json.crc24 === "0x" + img.crc.toString(16).padStart(6, "0") && json.blocks === img.count && json.start_address === "0x08008000",
  `CRC-24 0x${img.crc.toString(16)} and block count match the builder's json`);
else console.log("skip json comparison (build/wooting-80he not built)");
const b60 = new Uint8Array(fs.readFileSync(new URL(W.MODELS[0x1320].firmware.file, root)));
ok(/build for the Wooting 60HE\+|below 0x08008000/.test(t(() => W.checkImage(b60, 0x1400))), "the 60HE+ build is refused on the 80HE");
ok(/outside/.test(t(() => W.blockAddress(0x1400, -1, 10))) && W.blockAddress(0x1400, 0, 1) === 0x08008000, "block 0 lands at 0x08008000, nothing below");

{
  const s = backToStockSteps(M).join(" ");
  ok(/Wootility/.test(s) && /Pause \(the top-right key\) \+ Right arrow/.test(s), "back to stock: Wootility, Pause + Right arrow");
}

async function waitDev(fk, pid, ms = 3000) {
  const until = Date.now() + ms;
  for (;;) {
    const d = (await fk.hid.getDevices()).find((x) => x.productId === pid);
    if (d || Date.now() > until) return d || null;
    await sleep(20);
  }
}
async function toUpdate(fk) {
  const cfg = (await fk.hid.getDevices()).find((d) => d.productId === 0x1400 && d.collections.some((c) => c.usagePage === W.CONFIG_PAGE));
  await cfg.open();
  await cfg.sendFeatureReport(1, W.stockToUpdate());
  const up = await waitDev(fk, 0x140f);
  await up.open();
  return up;
}

for (const bootVersion of ["2.3", "2.0"]) {
  globalThis.__wootWrites = [];
  const fk = fakeWooting80HE({ bootVersion, soulImage: img.padded });
  await sleep(10);
  const up = await toUpdate(fk);
  ok(fk.log.includes("to-update:0") && !fk.log.includes("combo-off!"), `${bootVersion}: stock asked for update mode with option bits 0 (key combination stays on)`);
  const bl = new W.WootingBootloader(up, { sleep });
  const st = await bl.state();
  const len = bootVersion === "2.0" ? 64 : 256;
  ok(st.version === bootVersion && st.reportLen === len, `${bootVersion}: bootloader ${st.version}, ${st.reportLen}-byte reports`);
  await bl.install(0x1400, img, () => {});
  bl.close();
  const seq = fk.log.filter((l) => l.startsWith("bl:") && !/^bl:[019]$/.test(l));
  const want = ["bl:6:ffaaffbb", `bl:2:${img.count.toString(16)}`, "bl:8", "bl:4", "bl:5:1"];
  ok(JSON.stringify(seq) === JSON.stringify(want), `${bootVersion}: unlock, start(${img.count}), blocks, LastBlock, CRC-24, then Reboot(1): ${seq.join(" ")}`);
  ok(!fk.log.some((l) => /bad-report-size|overflow|refused|below/.test(l)), `${bootVersion}: every block as ${256 / len} ${len}-byte report(s), none refused`);
  const w = globalThis.__wootWrites;
  ok(w.length === img.count && w.every((a, i) => a === 0x08008000 + i * 256), `${bootVersion}: ${w.length} blocks written in order from 0x08008000`);
  ok(fk.chip.subarray(0, 0x8000).every((x, i) => x === fk.original[i]) && fk.chip.subarray(0xfe000).every((x, i) => x === fk.original[0xfe000 + i]),
    `${bootVersion}: bootloader and serial page unchanged`);
  await sleep(500);
  ok(fk.mode === "soul" && (await fk.hid.getDevices()).some((d) => d.vendorId === 0x1209 && d.productId === 0x0001 && d.productName === "Soul 80HE"),
    `${bootVersion}: Soul starts as 1209:0001 "Soul 80HE"`);

  if (bootVersion !== "2.3") continue;
  // Way back 1: Soul's own update-mode command, as the Wooting card sends it
  const soul = (await fk.hid.getDevices()).find((d) => d.vendorId === 0x1209 && d.collections.some((c) => c.usagePage === 0xffab));
  await soul.open();
  const p = new Uint8Array(64); p[0] = 2;
  await soul.sendReport(0, p);
  const up2 = await waitDev(fk, 0x140f);
  ok(!!up2, "Soul's update-mode command (64-byte report, byte 0 = 2): update mode 140F");
  await up2.open();
  const bl2 = new W.WootingBootloader(up2, { sleep });
  const st2 = await bl2.state();
  ok(st2.fromFirmware && !st2.comboHeld && !st2.noFirmware, "the bootloader reports: asked by the firmware, Soul still complete");
  bl2.close();
  fk.replug();
  ok(!!(await waitDev(fk, 0x0001)) && fk.mode === "soul", "one start only: a replug starts Soul again");

  // Way back 2: the key combination, then the stock image through the same
  // bootloader (what Wootility does)
  fk.holdCombo();
  const up3 = await waitDev(fk, 0x140f);
  ok(!!up3, "Pause + Right arrow at plug-in: update mode 140F with Soul on the keyboard");
  await up3.open();
  const bl3 = new W.WootingBootloader(up3, { sleep });
  ok((await bl3.state()).comboHeld, "the bootloader reports the key combination held");
  const stockBytes = fk.original.slice(0x8000, 0x8000 + 0x20000);
  const blocks = [];
  for (let i = 0; i < stockBytes.length / 256; i++) blocks.push(stockBytes.subarray(i * 256, i * 256 + 256));
  await bl3.exchange(W.BL.unlock, W.UNLOCK_KEY);
  await bl3.exchange(W.BL.startUpload, blocks.length);
  for (let i = 0; i < blocks.length; i++) {
    await up3.sendReport(0, blocks[i]);
    await bl3.exchange(W.BL.writeBlock, i);
  }
  await bl3.exchange(W.BL.lastBlock, 0);
  ok((await bl3.crc()) === W.crc24(stockBytes), "stock image written back through the same bootloader, CRC-24 matches");
  await bl3.send(W.BL.reboot, W.MARK_COMPLETE);
  bl3.close();
  await sleep(500);
  ok(fk.mode === "stock", "stock firmware runs again (the route Wootility uses)");
}

// A damaged block: no Reboot(1)
{
  globalThis.__wootWrites = [];
  const fk = fakeWooting80HE({ bootVersion: "2.0", soulImage: img.padded, corruptBlock: 11 });
  await sleep(10);
  const up = await toUpdate(fk);
  const bl = new W.WootingBootloader(up, { sleep });
  const r = await bl.install(0x1400, img).then(() => "went", (e) => e.message);
  bl.close();
  ok(/does not match the file/.test(r), "a damaged block: CRC-24 mismatch reported");
  ok(!fk.log.includes("bl:5:1"), "no Reboot(1): the damaged firmware is not allowed to start");
  fk.replug();
  ok(!!(await waitDev(fk, 0x140f)), "replugged: still in update mode");
}

console.log(fails ? `${fails} FAILED` : "all ok");
process.exit(fails ? 1 : 0);
