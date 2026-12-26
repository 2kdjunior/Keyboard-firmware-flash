// The debug probe route on the chips added in 3.0 (app/probe/**, docs/ANY-CHIP.md)
// against pretend chips: STM32F401, GD32F303, Nations N32G435 and N32H488.
// Identify only reads; the whole chip is saved twice and compared; nothing is
// erased before that; Soul for any keyboard goes behind the maker's
// bootloader; the saved copy goes back; locked chips are refused untouched.
//   node app/tests/probe_more_check.mjs
import { fakeProbe, fakeChip } from "../fake_probe.mjs";
import { ProbeSession } from "../probe/probe.mjs";
import { parseCopyName, same } from "../probe/backup.mjs";
import { decodeNations } from "../probe/chips.mjs";
import { STUB, STUB_AT, DATA_AT } from "../probe/flash/n32h.mjs";

let n = 0, bad = 0;
const ok = (x, what) => { n++; if (!x) bad++; console.log(x ? "ok" : "FAIL", what); };
const rejects = async (p, re, what) => { try { await p; ok(false, what + " (no error)"); } catch (e) { ok(re.test(e.message), `${what}: ${e.message.slice(0, 90)}`); } };
const open = async (chip, more) => { const c = fakeChip(chip, more), s = new ProbeSession(fakeProbe({ chip: c })); await s.open(); return { c, s, card: await s.identify() }; };
const harm = (c) => c.log.filter((l) => ["mass-erase", "option-bytes-write", "stray-flash-write", "write-unerased", "half-write", "bad-key", "unknown-code", "flash-write-locked"].includes(l[0]));
const writes = (c) => c.log.filter((l) => l[0] === "w");

for (const [chip, family, kb, any, app, from] of [
  ["stm32f401", "stf4", 512, "stm32f401", 0x08004000, 0x08004000], ["gd32f303", "gd32f3", 256, "gd32f303", 0x08004000, 0x08004000],
  ["n32g435", "n32g43", 128, "n32g43x", 0x08004000, 0x08004000], ["n32h488", "n32h48", 512, null, 0x08008000, 0x08008000]]) {
  const { c, s, card } = await open(chip), before = c.mem.slice();
  ok(card.verdict === "backup" && card.family === family && card.flashKB === kb && card.any === any && card.uid?.length === 24, `${chip}: ${card.part}, ${card.flashKB} KB, ${card.confidence}`);
  ok(writes(c).length === 0, "  only read while looking");
  await rejects(s.restore({ uid: card.uid.replace(/.$/, "X"), bytes: before }), /another chip/, "  a copy of another chip");
  if (any) await rejects(s.installAny(), /Save the whole chip first/, "  no install before a save");
  let refused = 0;
  s.guard.addCopy("nobody");
  for (const [a, v] of [[0x08000000, 0], [0x40022004, 4], [0x40022010, 4], [0x40023c10, 4], [0x4002201c, 0], [0x1ffff800, 0], [0x20000000, 0], [0xe000edf4, 0x1000f]]) try { await s.adi.write32(a, v); } catch (e) { refused += e.guard === true; }
  if (refused !== 8) console.log("   refused", refused);
  ok(refused === 8 && !writes(c).length, "  flash, mass erase, option bytes, RAM, registers: the guard refuses them all");
  const copy = await s.save();
  ok(same(copy.bytes, before) && parseCopyName(copy.name)?.family === family && copy.kind === "program" && /0x08000000 and at 0x0800[48]000/.test(copy.text), `  saved whole: ${copy.text}`);
  if (any) {
    const plan = await s.installAny();
    const at = plan.soul.app - 0x08000000;
    ok(plan.start === from && plan.soul.app === app && plan.bootloader && plan.notes.some((x) => /put the saved copy back/.test(x)), `  Soul goes to 0x${app.toString(16)}, ${plan.image.length / 1024} KB`);
    ok(same(c.mem.subarray(at, at + plan.soul.image.length), plan.soul.image) && same(c.mem.subarray(0, at), before.subarray(0, at)), "  it is there, and the bootloader is as it was");
    ok(same(c.mem.subarray(plan.end - 0x08000000), before.subarray(plan.end - 0x08000000)), "  nothing behind it was touched");
  } else {
    await rejects(s.installAny(), /no Soul for this chip/, "  no image for any address on this one");
    await s.write(0x0800a000, new Uint8Array(0x4000).map((_, i) => i * 7), "test", () => {});
    ok(c.mem[0xa001] === 7 && same(c.mem.subarray(0, 0xa000), before.subarray(0, 0xa000)) && c.log.some((l) => l[0] === "routine"), "  sectors written 8 bytes at a time by the routine in RAM");
    s.guard.begin(0x0800a000, 0x0800e000, "test");
    refused = 0;
    for (const w of [() => s.adi.writeBytes(STUB_AT, new Uint8Array(4 * STUB.length)), () => s.adi.write32(0x0800a000, 1), () => s.core.writeReg(0, 0x08000000), () => s.core.writeReg(15, DATA_AT), () => s.core.writeReg(2, 8)]) try { await w(); } catch (e) { refused += e.guard === true; }
    ok(refused === 5, "  other code, other addresses, no address: refused");
    s.guard.end();
  }
  await s.restore({ ...copy });
  ok(same(c.mem, before), "  the saved copy goes back, all of it");
  ok(!harm(c).length, "  no mass erase, no option bytes, no stray write");
  // Locked
  const l = await open(chip + "-locked"), was = l.c.mem.slice();
  ok((l.card.verdict === "locked") && /locked/.test(l.card.verdictText), `  locked one: ${l.card.verdictText.slice(0, 70)}`);
  await rejects(l.s.save(), /locked/, "  not saved");
  await rejects(l.s.restore({ uid: l.card.uid, bytes: was }), /locked/, "  not written");
  ok(same(l.c.mem, was) && !writes(l.c).length, "  untouched");
}
{
  const flash = fakeChip("gd32f303").mem.slice().fill(0xff, 0x4000);
  const { c, s } = await open("gd32f303", { flash });
  await s.save();
  await rejects(s.installAny(), /may be the maker's own updater/, "only one program, at the start: never written over");
  await rejects(s.installAny({ appOrigin: 0x08002000 }), /no program at that address/, "a start address with no program: refused");
  ok(same(c.mem, flash), "  nothing was written");
}
{
  const { s } = await open("gd32f303", { noisy: true });
  await rejects(s.save(), /came back different/, "a loose wire: two reads differ, nothing saved");
  const d = decodeNations(0x30544300);
  ok(d.part === "Nations N32G435" && d.kb === 128 && d.ramKB === 32 && !decodeNations(0x13030414) && !decodeNations(0x10076413), "Nations' ID word is told from ST's and GigaDevice's");
}
console.log(`${n - bad} of ${n} checks passed`);
process.exit(bad ? 1 : 0);
