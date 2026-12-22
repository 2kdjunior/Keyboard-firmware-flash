// Open the case once, Nuvoton M480 (round 5): the debug probe route
// (app/probe/m480.mjs) against the pretend M480 behind a pretend CMSIS-DAP
// probe (app/fake_m480swd.mjs + app/fake_probe.mjs), and Nuvoton's LDROM
// loader route (app/nuvoton.mjs) as the box drives it, with the bundled Soul
// M480 file:
//  - identify reads only (CONFIG words through ISP READ, never written);
//  - a locked chip, execute-only (XOM) regions, a KPROM write lock, a data
//    area inside Soul's space, another chip: refused before any write;
//  - the whole APROM is read twice and must match (VECMAP-proof first 512 B);
//  - nothing is erased before a copy of THIS chip (by its unique ID) exists;
//  - Soul goes on (first 256 KB only), read back; the way back puts the whole
//    copy back, also from the saved file (matched by chip ID);
//  - the guard refuses CONFIG / LDROM writes, bank erase and unknown ISP
//    commands even when asked directly; the pretend chip saw none.
// Run: node app/tests/opencase_m480_check.mjs
import { readFileSync } from "node:fs";
import { fakeProbe } from "../fake_probe.mjs";
import { fakeM480Swd, makeWitmodImage, m480IspHid } from "../fake_m480swd.mjs";
import { M480ProbeSession, createM480Guard, parseM480CopyName, FMC, ISPCMD, SOUL_END } from "../probe/m480.mjs";
import { FakeM480 } from "../fake_nuvoton.mjs";
import { flashNuvoton, hidIo } from "../nuvoton.mjs";

let fails = 0, n = 0;
const ok = (c, m) => { n++; console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) fails++; };
const rejects = async (p, re, m) => { try { await p; ok(false, m + " (no error)"); return null; } catch (e) { ok(re.test(e.message), `${m}: ${e.message.slice(0, 120)}`); return e; } };
const SOUL = new Uint8Array(readFileSync(new URL("../firmware/m480/Soul-M480-v1.14.0.bin", import.meta.url)));
const writesTo = (chip, a) => chip.log.filter((l) => l[0] === "w" && l[1] === a);
const flashOps = (chip) => chip.log.filter((l) => l[0] === "erase" || l[0] === "program");
async function session(opts = {}) {
  const chip = fakeM480Swd(opts);
  const s = new M480ProbeSession(fakeProbe({ chip }));
  await s.open();
  return { chip, s };
}

// 1. identify: read only
{
  const { chip, s } = await session();
  const before = Uint8Array.from(chip.mem);
  const c = await s.identify();
  ok(c.verdict === "soul" && c.part === "M484SIDAE" && c.apromKB === 512 && /^[0-9A-F]{24}$/.test(c.uid), `M484 identified: ${c.part}, ${c.apromKB} KB, ID ${c.uid}, ${c.lockText}`);
  ok(flashOps(chip).length === 0 && chip.mem.every((x, i) => x === before[i]) && chip.bad.length === 0, "  ... nothing erased or written, nothing forbidden");
  const cmds = new Set(writesTo(chip, FMC.ISPCMD).map((l) => l[2]));
  ok([...cmds].every((x) => x === ISPCMD.READ || x === ISPCMD.READ_UID), `  ... only ISP READ / READ UID were sent (${[...cmds].map((x) => x.toString(16)).join(", ")})`);
  ok(writesTo(chip, FMC.ISPCTL).every((l) => (l[2] & 0x3c) === 0), "  ... ISPCTL never had an update bit (APROM, CONFIG, LDROM, SPROM) set");
}

// 2. refusals
for (const [what, opts, verdict, re] of [
  ["a locked chip (CONFIG0 LOCK = 0)", { locked: true }, "locked", /locked/],
  ["execute-only (XOM) regions", { xom: 1 }, "locked", /execute-only/],
  ["the maker's KPROM write lock", { kplock: true }, "backup", /write lock/],
  ["a data area at 0x30000 (inside Soul's space)", { dataFlashBase: 0x30000 }, "backup", /data area/],
  ["a 256 KB M480LD with its data area at 0x3F000", { apromKB: 256, pdid: 0x01340010, image: makeWitmodImage({ kb: 256 }), dataFlashBase: 0x3f000 }, "backup", /data area/],
  ["another chip (part number not an M48x)", { pdid: 0x00012345 }, "other", /not a Nuvoton M480/],
]) {
  const { chip, s } = await session(opts);
  const c = await s.identify();
  ok(c.verdict === verdict && re.test(c.verdictText), `${what}: ${c.verdict} (${c.verdictText.slice(0, 80)})`);
  if (c.verdict === "backup") {
    await s.save();
    await rejects(s.install(SOUL), re, `  ${what}: install refused even with a saved copy`);
  } else await rejects(s.save(), re, `  ${what}: no save`);
  ok(flashOps(chip).length === 0 && chip.bad.length === 0, `  ... not one erase or write, nothing forbidden`);
}

// 3. no copy, no write; the copy must match itself
{
  const { chip, s } = await session();
  await s.identify();
  await rejects(s.install(SOUL), /Save the whole chip first/, "install before a save: refused");
  const g = s.guard;
  await rejects((async () => { g.begin(0, 0x1000, "test"); })(), /whole copy/, "the guard opens no write range before a copy exists");
  ok(flashOps(chip).length === 0, "  ... nothing erased");
  const noisy = await session({ noisy: true });
  await noisy.s.identify();
  await rejects(noisy.s.save(), /different/, "two reads that differ (a loose wire): nothing saved");
  const vm = await session({ vecmap: true });
  await vm.s.identify();
  const copy = await vm.s.save();
  ok(copy.bytes.subarray(0, 0x200).every((x, i) => x === vm.chip.mem[i]), "VECMAP shows the LDROM at 0: the first 512 bytes still come from the APROM (ISP READ)");
}

// 4. the guard on its own: what no code path may do
{
  const g = createM480Guard();
  g.setChip({ uid: "AA", apromKB: 512, bs: 0 });
  const refuses = (a, v, m) => { try { g.check(a, [v]); ok(false, m); } catch (e) { ok(e.guard, `${m}: ${e.message.slice(0, 80)}`); } };
  refuses(FMC.ISPCTL, 0x11, "guard: ISPCTL with CFGUEN (CONFIG update)");
  refuses(FMC.ISPCTL, 0x21, "guard: ISPCTL with LDUEN (LDROM update)");
  refuses(FMC.ISPCTL, 0x03, "guard: a changed boot select bit");
  refuses(FMC.ISPCTL, 0x09, "guard: APROM update outside an operation");
  refuses(FMC.ISPCMD, 0x23, "guard: ISP bank erase");
  refuses(FMC.ISPCMD, 0x26, "guard: ISP chip erase");
  refuses(FMC.ISPCMD, 0x2e, "guard: vector remap");
  refuses(0x00000000, 0x12345678, "guard: a plain bus write to flash");
  refuses(0x40000100, 0x55, "guard: a wrong value to REGLCTL");
  g.addCopy("AA");
  g.begin(0, SOUL_END, "test");
  g.check(FMC.ISPCMD, [ISPCMD.PAGE_ERASE]);
  g.check(FMC.ISPADDR, [0x300000]);
  refuses(FMC.ISPTRG, 1, "guard: erase at CONFIG (0x300000), even inside an operation");
  g.check(FMC.ISPADDR, [0x100000]);
  refuses(FMC.ISPTRG, 1, "guard: erase at the LDROM");
  g.check(FMC.ISPADDR, [0x40000]);
  refuses(FMC.ISPTRG, 1, "guard: erase past the operation's range");
  g.check(FMC.ISPADDR, [0x1000]);
  g.check(FMC.ISPTRG, [1]);
  ok(true, "guard: a page erase inside the operation, after a copy, goes");
}

// 5. save, install, way back
{
  const { chip, s } = await session();
  const stock = Uint8Array.from(chip.mem), ld = Uint8Array.from(chip.ldrom), cfg = chip.config.slice();
  await s.identify();
  const copy = await s.save();
  ok(copy.bytes.every((x, i) => x === stock[i]) && copy.ldrom.every((x, i) => x === ld[i]), `whole APROM (512 KB) read twice and kept, LDROM kept for the record (sha ${copy.sha.slice(0, 8)})`);
  ok(parseM480CopyName(copy.name)?.uid === copy.uid, `the copy's name carries the chip ID: ${copy.name}`);
  await s.install(SOUL);
  ok(SOUL.every((x, i) => chip.mem[i] === x) && chip.mem.subarray(SOUL.length, SOUL_END).every((x) => x === 0xff), "Soul M480 is on (first 256 KB: Soul, then blank for its own pages)");
  ok(chip.mem.subarray(SOUL_END).every((x, i) => x === stock[SOUL_END + i]), "  ... above 256 KB nothing changed");
  ok(chip.ldrom.every((x, i) => x === ld[i]) && chip.config.every((x, i) => x === cfg[i]), "  ... LDROM and CONFIG words untouched");
  ok(chip.bad.length === 0 && chip.log.some((l) => l[0] === "reset"), "  ... nothing forbidden; the chip restarted");
  // later: a new session, the copy from the saved file
  const s2 = new M480ProbeSession(fakeProbe({ chip }));
  await s2.open();
  await s2.identify();
  await rejects(s2.restore({ uid: "0123456789ABCDEF01234567", bytes: copy.bytes }), /another chip/, "a copy from another chip: refused");
  await rejects(s2.restore({ uid: copy.uid, bytes: copy.bytes.subarray(0, 256 * 1024) }), /KB/, "a copy of the wrong size: refused");
  await s2.restore({ uid: parseM480CopyName(copy.name).uid, bytes: copy.bytes });
  ok(chip.mem.every((x, i) => x === stock[i]) && chip.bad.length === 0, "way back (new session, saved file): the chip holds the stock copy again");
}

// 6. Nuvoton's LDROM loader (0416:3F00) as the box drives it: stock file first
{
  const stock = makeWitmodImage();
  const f = new FakeM480({ image: stock });
  const dev = m480IspHid(f);
  await dev.open();
  const none = await flashNuvoton(hidIo(dev), { stock: null, soul: SOUL });
  ok(!none.ok && /stock file/.test(none.errors[0]), "loader: no stock file, nothing erased: " + none.errors[0].slice(0, 70));
  const r = await flashNuvoton(hidIo(dev), { stock, soul: SOUL, which: "soul" });
  ok(r.ok && SOUL.every((x, i) => f.aprom[i] === x) && f.bad.length === 0, "loader: Soul M480 written and checked by the loader's sum");
  const f2 = new FakeM480({ image: f.aprom });
  const d2 = m480IspHid(f2); await d2.open();
  const back = await flashNuvoton(hidIo(d2), { stock, soul: SOUL, which: "stock" });
  ok(back.ok && stock.every((x, i) => f2.aprom[i] === x), "loader: the stock file goes back");
  const lk = new FakeM480({ image: stock, config0: 0xfffffffc });
  const d3 = m480IspHid(lk); await d3.open();
  const l = await flashNuvoton(hidIo(d3), { stock, soul: SOUL });
  ok(!l.ok && /locked/.test(l.errors.join()) && lk.aprom.every((x, i) => x === stock[i]), "loader: a locked chip is refused, nothing written");
}

console.log(`${n} checks`);
console.log(fails ? `${fails} FAILED` : "all ok");
process.exit(fails ? 1 : 0);
