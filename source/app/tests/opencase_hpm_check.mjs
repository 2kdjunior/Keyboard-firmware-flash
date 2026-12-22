// Open the case once, HPMicro HPM5300 (round 5, app/opencase.mjs on top of
// app/hpmisp.mjs) against the pretend ROM recovery mode (app/fake_hpmisp.mjs),
// with the bundled Soul HPM file:
//  - the whole 1 MB is read twice and must match; a locked (unreadable /
//    all-zero), signed or encrypted chip is refused before anything is written;
//  - one blank test sector proves the ROM erases before it writes; a ROM that
//    does not is caught there, with only that sector touched;
//  - Soul goes on, read back in full; the way back puts the saved copy back,
//    from this session or from the saved file (checked against the chip);
//  - only the three hpm_isp commands are ever sent.
// Run: node app/tests/opencase_hpm_check.mjs
import { readFileSync } from "node:fs";
import { fakeHpmIsp, makeStockFlash } from "../fake_hpmisp.mjs";
import { Refused, FLASH_SIZE, buildInstallImage, installSoul } from "../hpmisp.mjs";
import { HPM_SOUL, hpmOpen, hpmBackup, hpmEraseCheck, hpmInstall, hpmCheckCopy, hpmRestore, hpmCheckSoul } from "../opencase.mjs";

let fails = 0, n = 0;
const ok = (c, m) => { n++; console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) fails++; };
const rejects = async (p, re, m) => { try { await p; ok(false, m + " (no error)"); return null; } catch (e) { ok(re.test(e.message), `${m}: ${e.message.slice(0, 120)}`); return e; } };
const SOUL = new Uint8Array(readFileSync(new URL("../" + HPM_SOUL.file, import.meta.url)));
const forbidden = (d) => d.log.filter((l) => l[0] === "forbidden" || l[0] === "out-of-order" || l[0] === "stray-ack");
const flashWrites = (d) => d.log.filter((l) => l[0] === "write" && l[1] === 0x10000);
const diffs = (a, b) => { const r = []; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) r.push(i); return r; };

ok(hpmCheckSoul(SOUL).ok, `the bundled ${HPM_SOUL.file} is a Soul HPM image (${SOUL.length} bytes)`);

// 1. refusals: nothing written
for (const [what, opts, re] of [
  ["signed stock (secure boot)", { flash: makeStockFlash({ signed: true }) }, /signed/],
  ["encrypted stock (EXIP)", { flash: makeStockFlash({ encrypted: true }) }, /encrypted/],
]) {
  const d = fakeHpmIsp(opts);
  const isp = await hpmOpen(d);
  const b = await hpmBackup(isp);
  ok(!b.ok && re.test(b.refuse.join(" ")), `${what}: the copy is refused as a way back (${b.refuse[0]?.slice(0, 70)})`);
  await rejects(hpmInstall(isp, SOUL, b), re, `${what}: install refused`);
  ok(flashWrites(d).length === 0, `  ... not one flash write`);
}
{
  const d = fakeHpmIsp({ flash: makeStockFlash(), readRefused: true });
  await rejects(hpmBackup(await hpmOpen(d)), /would not let the whole flash be read|no way back/, "a chip that refuses flash reads (locked): no copy, refused");
  ok(flashWrites(d).length === 0, "  ... not one flash write");
  const z = fakeHpmIsp({ flash: makeStockFlash(), zeros: true });
  await rejects(hpmBackup(await hpmOpen(z)), /Could not read the flash|no way back/, "a chip that reads all zeros (hidden): no copy, refused");
  ok(flashWrites(z).length === 0, "  ... not one flash write");
  const f = fakeHpmIsp({ flash: makeStockFlash(), flaky: true });
  await rejects(hpmBackup(await hpmOpen(f)), /differ/, "two reads that differ: refused");
  const o = fakeHpmIsp({ productId: 1 });
  await rejects(hpmOpen(o), /HPM5300 only/, "another HPMicro family (34B7:0001): refused before anything is sent");
  ok(o.log.length === 0, "  ... nothing sent");
}

// 2. a ROM that does not erase before writing: caught by the test sector
{
  const stock = makeStockFlash();
  const d = fakeHpmIsp({ flash: stock, eraseOnWrite: false });
  const isp = await hpmOpen(d);
  const b = await hpmBackup(isp);
  ok(b.ok, "plain stock: the copy is good");
  await rejects(hpmInstall(isp, SOUL, b), /does not erase before it writes/, "no erase before writing: install stops at the test sector");
  const dd = diffs(d.mem, stock);
  ok(dd.length > 0 && dd.every((i) => i >= 0xff000 && i < 0x100000), `  ... only the blank test sector at 0x800FF000 changed (${dd.length} bytes); the stock firmware is untouched`);
}

// 3. install and the way back in the same session
{
  const stock = makeStockFlash();
  const d = fakeHpmIsp({ flash: stock });
  const isp = await hpmOpen(d);
  await rejects(installSoul(isp, SOUL, null, {}), /open-the-case box/, "hpmisp itself refuses without the box's beta flag");
  const b = await hpmBackup(isp);
  const chk = await hpmEraseCheck(isp, b);
  ok(chk.at === 0xff000 && chk.patternSeen, "the erase check: pattern written and erased again in the highest blank sector");
  ok(d.mem.every((x, i) => x === stock[i]), "  ... and the chip is exactly the stock copy again");
  await hpmInstall(isp, SOUL, b);
  const want = buildInstallImage(SOUL, stock);
  ok(d.mem.every((x, i) => x === want[i]), "Soul HPM is on: the whole 1 MB is the install image (stock first 4 KB, Soul, blank)");
  ok(d.mem.subarray(0, 0x1000).every((x, i) => x === stock[i]), "  ... the stock flash set-up block is kept");
  await hpmRestore(isp, b);
  ok(d.mem.every((x, i) => x === stock[i]), "way back: the saved copy is on the chip, byte for byte");
  ok(forbidden(d).length === 0, "only the hpm_isp commands 3, 4 and 5 went out, in order");
}

// 4. the way back later, from the saved file
{
  const stock = makeStockFlash();
  const soulOn = buildInstallImage(SOUL, stock);
  const d = fakeHpmIsp({ flash: soulOn });
  const isp = await hpmOpen(d);
  await rejects(hpmCheckCopy(isp, stock.subarray(0, 512 * 1024)), /exactly 1 MB/, "a half file: refused");
  await rejects(hpmCheckCopy(isp, soulOn), /Soul, not a saved stock copy/, "the Soul image offered as the copy: refused");
  await rejects(hpmCheckCopy(isp, makeStockFlash({ group: 1 })), /another keyboard/, "a copy whose flash set-up block differs from the chip's: refused");
  await rejects(hpmCheckCopy(isp, makeStockFlash({ signed: true })), /not a stock copy Soul HE can put back/, "a signed image: refused");
  ok(flashWrites(d).length === 0, "  ... nothing written by any of these");
  const copy = await hpmCheckCopy(isp, stock);
  await hpmRestore(isp, copy);
  ok(d.mem.every((x, i) => x === stock[i]) && forbidden(d).length === 0, "the saved file goes back: the chip holds the stock copy again");
}

ok(FLASH_SIZE === 1 << 20, "whole flash is 1 MB");
console.log(`${n} checks`);
console.log(fails ? `${fails} FAILED` : "all ok");
process.exit(fails ? 1 : 0);
