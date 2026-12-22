// The HPMicro ROM ISP route (app/hpmisp.mjs) against a pretend HPM5300 ROM
// (app/fake_hpmisp.mjs): identify, refuse, back up, install, verify,
// restore. Also checks app/hpmpins.mjs against the C pin tables.
// Run: node app/tests/hpmisp_check.mjs
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { HpmIsp, Refused, IspError, HPM_ROUTE, FLASH_SIZE, checkStock, checkSoulImage, buildInstallImage, backupStock, installSoul, restoreStock, parseImage, entropy } from "../hpmisp.mjs";
import { fakeHpmIsp, makeStockFlash, makeSoulImage } from "../fake_hpmisp.mjs";
import { HPM_ADC_IDS, HPM_PLAIN_IDS, HPM_PLAIN_PADS, hpmPad, hpmPinName } from "../hpmpins.mjs";

let fails = 0;
const ok = (c, m) => { console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) fails++; };
const throwsKind = async (f, K, re = null) => { try { await f(); return false; } catch (e) { return e instanceof K && (!re || re.test(e.message)); } };
const forbidden = (dev) => dev.log.filter((l) => l[0] === "forbidden" || l[0] === "out-of-order" || l[0] === "stray-ack");
const writes = (dev) => dev.log.filter((l) => l[0] === "write" && l[1] === 0x10000);
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const stock = makeStockFlash();
const soul = makeSoulImage();

ok(HPM_ROUTE.beta === true && HPM_ROUTE.uiExposed === true && HPM_ROUTE.research === false, "route is marked beta and shown in the open-the-case box (round 5)");
{
  const html = readFileSync(join(root, "app", "index.html"), "utf8");
  ok(!/hpmisp/.test(html), "index.html does not load the HPMicro flasher");
}

// --- image checks
{
  const c = checkStock(stock);
  ok(c.ok && c.info.codeEntropy < 7, `plain unsigned stock passes (code entropy ${c.info.codeEntropy.toFixed(2)})`);
  ok(!checkStock(makeStockFlash({ signed: true })).ok && /signed/.test(checkStock(makeStockFlash({ signed: true })).refuse.join()), "signed stock (secure boot) is refused");
  const enc = checkStock(makeStockFlash({ encrypted: true }));
  ok(!enc.ok && /encrypted/.test(enc.refuse.join()) && enc.info.codeEntropy > 7.5, `encrypted (EXIP) stock is refused (entropy ${enc.info.codeEntropy.toFixed(2)})`);
  ok(!checkStock(makeStockFlash({ dc: true })).ok, "a header with a device set-up block is refused");
  ok(!checkStock(new Uint8Array(FLASH_SIZE).fill(0xff)).ok, "blank flash is refused");
  ok(!checkStock(new Uint8Array(FLASH_SIZE)).ok, "all-zero flash is refused");
  ok(!checkStock(stock.subarray(0, 512 * 1024)).ok, "half a flash is refused");
  ok(checkSoulImage(soul).ok, "the Soul-shaped image passes its check");
  const bad = soul.slice(); bad[0x1004] = 1;
  ok(!checkSoulImage(bad).ok, "a Soul image with header flags is refused");
  const img = buildInstallImage(soul, stock);
  const p = parseImage(img);
  ok(img.length === FLASH_SIZE && img.subarray(0, 0x1000).every((x, i) => x === stock[i]), "install image keeps the stock option block / first 4 KB");
  ok(p.header.swVersion === 3 && p.header.fuseVersion === 1 && p.header.flags === 0 && p.fw.entry === 0x80003000, "install image takes stock sw/fuse versions, stays unsigned");
  ok(img.subarray(0x3000, soul.length).every((x, i) => x === soul[0x3000 + i]) && img.subarray(soul.length).every((x) => x === 0xff), "Soul program unchanged, rest of flash 0xFF");
  ok(Math.abs(entropy(new Uint8Array(256).map((_, i) => i)) - 8) < 1e-9, "entropy of 0..255 is 8 bits");
}

// --- the real build, when there is one
{
  const bin = join(root, "build", "soul-hpm", "soul-hpm.bin");
  if (existsSync(bin)) {
    const b = new Uint8Array(readFileSync(bin));
    const c = checkSoulImage(b);
    ok(c.ok, `build/soul-hpm/soul-hpm.bin passes the image check (${b.length} bytes)${c.ok ? "" : ": " + c.bad.join(" ")}`);
    ok(buildInstallImage(b, stock).length === FLASH_SIZE, "real build turns into an install image");
  } else console.log("skip build/soul-hpm/soul-hpm.bin not built");
}

// --- identify
{
  ok(await throwsKind(() => new HpmIsp(fakeHpmIsp({ productId: 1 })).open(), Refused, /HPM6700/), "an HPM6700 in recovery mode is refused before anything is sent");
  const d = fakeHpmIsp({ productId: 5 });
  d.vendorId = 0x0416;
  ok(await throwsKind(() => new HpmIsp(d).open(), Refused), "a non-HPMicro device is refused");
}

// --- happy path: back up, install, verify, restore
{
  const dev = fakeHpmIsp({ flash: stock });
  const isp = await new HpmIsp(dev).open();
  ok(isp.family === "HPM5300", "family HPM5300 from the USB product id");
  const c = await isp.setupFlash();
  ok(/package/.test(c.name), `flash set up: ${c.name}`);
  const ilmCfg = dev.log.find((l) => l[0] === "write" && l[1] === 0);
  ok(ilmCfg && ilmCfg[2] === 0x200 && ilmCfg[3] === 12, "set-up block went to ILM 0x200, 12 bytes (as hpm_isp)");
  let prog = 0;
  const backup = await backupStock(isp, { onProgress: (f) => { prog = f; } });
  ok(backup.ok && backup.flash.every((x, i) => x === stock[i]) && prog === 1, "whole 1 MB read twice, identical, matches the chip");
  ok(/^[0-9a-f]{64}$/.test(backup.sha256), "backup has a SHA-256");
  ok(writes(dev).length === 0, "backing up wrote nothing to the flash");
  ok(await throwsKind(() => installSoul(isp, soul, backup), Refused, /open-the-case box/), "install refuses without the beta (box) or research flag");
  ok(writes(dev).length === 0, "...and wrote nothing");
  const r = await installSoul(isp, soul, backup, { research: true });
  ok(dev.mem.every((x, i) => x === r.image[i]), "chip flash now holds the install image");
  ok(dev.mem[0xf0000] === 0xff, "old stock data above the program was erased");
  const wr = writes(dev);
  ok(wr.length === 16 && wr.every((w) => w[3] === 65536 && (w[2] - 0x80000000) % 65536 === 0), "16 whole-sector-aligned 64 KB writes");
  await restoreStock(isp, backup);
  ok(dev.mem.every((x, i) => x === stock[i]), "stock copy restored byte for byte");
  ok(forbidden(dev).length === 0, "no unknown commands, memories, report ids or out-of-order packets");
  const cmds = new Set(dev.log.filter((l) => ["configure", "read", "write"].includes(l[0])).map((l) => l[1]));
  ok([...cmds].every((m) => m === 0 || m === 0x10000), "only ILM and XPI0 were addressed (never OTP 0x20000)");
  ok(!dev.log.some((l) => l[0] === "short-report"), "every report sent at full size (515 bytes)");
  await isp.close();
}

// --- outside flash: the second set-up is used
{
  const dev = fakeHpmIsp({ flash: makeStockFlash({ group: 1 }), group: 1 });
  const isp = await new HpmIsp(dev).open();
  const c = await isp.setupFlash();
  ok(/group 1/.test(c.name), "outside flash found with the pin group 1 set-up");
}

// --- refusals that must leave the chip untouched
const untouched = async (name, opts, re, flash = stock) => {
  const dev = fakeHpmIsp({ flash, ...opts });
  const isp = new HpmIsp(dev, { timeout: 200 });
  await isp.open();
  let err = null;
  try {
    const b = await backupStock(isp);
    await installSoul(isp, soul, b, { research: true });
  } catch (e) { err = e; }
  ok(err instanceof Refused && (!re || re.test(err.message)) && writes(dev).length === 0 && dev.mem.every((x, i) => x === flash[i]),
    `${name}: refused, nothing written${err ? " (" + err.message.slice(0, 70) + "...)" : ""}`);
};
await untouched("flash reads refused by the chip", { readRefused: true }, /way back/);
await untouched("flash reads as zeros", { zeros: true }, /way back|zeros/);
await untouched("two reads differ", { flaky: true }, /differ/);
await untouched("signed stock", {}, /signed/, makeStockFlash({ signed: true }));
await untouched("encrypted stock", {}, /encrypted/, makeStockFlash({ encrypted: true }));
await untouched("set-up refused (NAK on configure)", { nakCmd: 3 }, /Could not read/);
await untouched("chip never answers", { silent: true }, /Could not read/);
{
  // backup made on one chip, install attempted on another
  const devA = fakeHpmIsp({ flash: stock });
  const a = await new HpmIsp(devA).open();
  const b = await backupStock(a);
  const other = makeStockFlash({ swVersion: 9 });
  const devB = fakeHpmIsp({ flash: other });
  const ib = await new HpmIsp(devB).open();
  await ib.setupFlash();
  ok(await throwsKind(() => installSoul(ib, soul, b, { research: true }), Refused, /no longer matches/) && writes(devB).length === 0, "a backup from another chip is not accepted");
}

// --- failures during writing are caught by reading back
{
  const dev = fakeHpmIsp({ flash: stock, eraseOnWrite: false });
  const isp = await new HpmIsp(dev).open();
  const b = await backupStock(isp);
  ok(await throwsKind(() => installSoul(isp, soul, b, { research: true }), IspError, /does not match/), "if the ROM does not erase before writing, the read-back catches it");
}
{
  const dev = fakeHpmIsp({ flash: stock, writeFails: true });
  const isp = await new HpmIsp(dev).open();
  const b = await backupStock(isp);
  ok(await throwsKind(() => installSoul(isp, soul, b, { research: true }), IspError, /status/), "a write error status stops the install");
}

// --- low-level guards
{
  const dev = fakeHpmIsp({ flash: stock });
  const isp = await new HpmIsp(dev).open();
  await isp.setupFlash();
  ok(await throwsKind(() => isp.readMemory(0x20000, 0, 16), IspError, /not one this program/), "OTP read is refused before sending");
  ok(await throwsKind(() => isp.writeMemory(0x10000, 0x100, new Uint8Array(4096)), IspError, /whole 4 KB/), "unaligned flash write refused before sending");
  ok(await throwsKind(() => isp.writeMemory(0x0, 0x0, new Uint8Array(12)), IspError, /ILM/), "ILM write anywhere but the set-up block refused");
  ok(await throwsKind(() => isp.readMemory(0x10000, FLASH_SIZE - 16, 32), IspError, /outside/), "read past the flash refused");
  ok(await throwsKind(() => isp.sendPacket(0x01, 1, 0, new Uint8Array(4)), IspError, /not one this program sends/), "query/other commands are never sent");
  ok(forbidden(dev).length === 0, "the guards stopped all of those before the chip saw them");
}

// --- pin names match the C tables
{
  const c = readFileSync(join(root, "fw", "src", "hardware", "hpm5300", "soul_hpm_hw.c"), "utf8");
  const ids = (name) => [...c.match(new RegExp(`${name}\\[[^\\]]*\\] = \\{([^}]*)\\}`))[1].matchAll(/SA_PIN\((\d+),\s*(\d+)\)/g)].map((m) => +m[1] * 16 + +m[2]);
  const pads = [...c.match(/hpm_plain_pad\[\] = \{([^}]*)\}/)[1].matchAll(/HPM_PA\((\d+)\)/g)].map((m) => `PA${m[1].padStart(2, "0")}`);
  ok(JSON.stringify(ids("hpm_at32_adc_id")) === JSON.stringify(HPM_ADC_IDS), "ADC id table matches soul_hpm_hw.c");
  ok(JSON.stringify(ids("hpm_at32_plain_id")) === JSON.stringify(HPM_PLAIN_IDS), "plain id table matches soul_hpm_hw.c");
  ok(JSON.stringify(pads) === JSON.stringify(HPM_PLAIN_PADS), "plain pad table matches soul_hpm_hw.c");
  ok(/c < 8 \? HPM_PB\(8 \+ c\) : HPM_PB\(c - 8\)/.test(c), "ADC channel -> pad rule matches soul_hpm_hw.c");
  ok(hpmPad(0) === "PB08" && hpmPad(7) === "PB15" && hpmPad(16) === "PB00" && hpmPad(32 + 5) === "PB07", "ADC pads: PA0->PB08, PA7->PB15, PB0->PB00, PC5->PB07");
  ok(hpmPinName(8) === "PA00" && hpmPinName(0) === "PB08 (ADC0 ch0)" && hpmPinName(13) === "-", "pin labels; PA13 (AT32 debug) has no pad");
  const all = [...HPM_PLAIN_PADS, ...HPM_ADC_IDS.map(hpmPad)];
  ok(new Set(all).size === all.length && !all.some((p) => /^PA0[2-8]$|^PA2[4-9]$|^PA3[01]$/.test(p)), "no pad used twice; BOOT, debug and USB/flash pads never used");
}

console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
