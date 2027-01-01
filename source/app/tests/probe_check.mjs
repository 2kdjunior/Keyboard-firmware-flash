// Debug probe route, protocol level, against the pretend probe and chips in
// app/fake_probe.mjs: CMSIS-DAP packets, SWD/ADIv5, identification of every
// pretend chip, whole-chip save (twice, compared), restore onto the same chip
// only, Soul install only where Soul runs and only its own area, and the
// guard: no option-byte / USD write and no mass erase, ever, from any path,
// including a deliberately buggy flash driver.
// usage: node app/tests/probe_check.mjs
import fs from "node:fs";
import { fakeProbe, fakeChip, fakeDap } from "../fake_probe.mjs";
import { ProbeSession } from "../probe/probe.mjs";
import { HidTransport, twoProbes } from "../probe/transport.mjs";
import { Dap } from "../probe/dap.mjs";
import { Adi } from "../probe/adi.mjs";
import { createGuard, LOST_SENTENCE } from "../probe/guard.mjs";
import { Stf4Flash } from "../probe/flash/stf4.mjs";
import { PROBE_USB } from "../probe/transport.mjs";
import { romVendor } from "../probe/identify.mjs";
import { parseCopyName } from "../probe/backup.mjs";

const app = new URL("../", import.meta.url);
const V1 = new Uint8Array(fs.readFileSync(new URL("firmware/Soul68HE-v2.19.bin", app)));
const AT = new Uint8Array(fs.readFileSync(new URL("firmware/soul-at32/Soul-AT32-v1.22.0.bin", app)));
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log("FAIL", m); } else console.log("ok  ", m); };
const rejects = async (p, re, m) => {
  try { await p; ok(false, m + " (no error)"); } catch (e) { ok(re.test(e.message), `${m}: ${e.message}`); }
};
const bad = (log) => log.filter((l) => l[0] === "option-bytes-write" || l[0] === "mass-erase");
async function open(chip, opts = {}) {
  const dev = fakeProbe({ chip, ...opts });
  const s = new ProbeSession(dev);
  await s.open();
  return { dev, s, chip: dev.chip };
}

// 1. transports and DAP
{
  const { s, dev } = await open("stm32f405");
  ok(s.transport.iface === 0 && s.transport.epOut.endpointNumber === 4, "WebUSB: the CMSIS-DAP v2 interface and its bulk endpoints are picked (not the CDC one)");
  ok(s.probe.vendor === "Raspberry Pi" && s.probe.swd && s.probe.packetSize === 64, `DAP_Info: ${s.probe.vendor} ${s.probe.product}, SWD, ${s.probe.packetSize}-byte packets`);
  await s.identify();
  const seq = dev.dap.log.filter((l) => l[0] === "seq").map((l) => l[1]).join(",");
  ok(seq === "56,16,56,8", "line reset, JTAG-to-SWD, line reset, idle: " + seq);
  // reads across the 1 KB TAR wrap, unaligned to it
  const b = await s.adi.readBytes(0x080003f0, 0x80);
  ok(b.every((v, i) => v === dev.chip.mem[0x3f0 + i]), "block read across a 1 KB boundary matches the chip");
  const big = await s.adi.readBytes(0x08000000, 0x2400);
  ok(big.every((v, i) => v === dev.chip.mem[i]), "9 KB block read (packets split, TAR re-set every 1 KB) matches the chip");
  const h = await open("at32f405", { via: "hid" });
  const ch = await h.s.identify();
  ok(h.s.transport.kind.includes("HID") && ch.verdict === "soul" && ch.soul === "at32", "WebHID (CMSIS-DAP v1, 64-byte reports) identifies the AT32F405 too");
  // DAP_Transfer of many writes is split to fit the packet
  const dap = new Dap({ packetSize: 64, xfer: async (q) => fakeDap(fakeChip("stm32f405")).exchange(q) });
  let sizes = [];
  dap.t.xfer = async (q) => { sizes.push(q.length); const r = new Uint8Array(64); r[0] = 5; r[1] = q[2]; r[2] = 1; return r; };
  await dap.transfer(Array.from({ length: 30 }, (_, i) => ({ reg: 8, value: i })));
  ok(sizes.every((n) => n <= 64) && sizes.length === 3, `30 DP writes went out as ${sizes.length} packets of <= 64 bytes`);
}

// 2. identification of every pretend chip
const expect = {
  stm32f405: ["soul", "STM32F405/407/415/417", "v1"], apm32f405: ["soul", "Geehy APM32F405/407 (STM32F405 compatible)", "v1"],
  gd32f4: ["backup", /GigaDevice GD32F4/, undefined], at32f405: ["soul", /AT32F402\/F405/, "at32"],
  rdp1: ["locked"], "rdp2-visible": ["permanent"], rdp2: ["silent"], silent: ["silent"], clone: ["conflict"],
};
for (const [name, [verdict, part, soul]] of Object.entries(expect)) {
  const { s, chip } = await open(name);
  const c = await s.identify();
  const partOk = !part || (part instanceof RegExp ? part.test(c.part) : c.part === part);
  ok(c.verdict === verdict && partOk && (c.soul ?? undefined) === soul, `${name}: ${c.verdict}${c.part ? ", " + c.part : ""}${c.soul ? ", Soul " + c.soul : ""}${c.conflict ? " (" + c.conflict.slice(0, 60) + "…)" : ""}`);
  ok(!(chip.log || []).some((l) => l[0] === "w"), `${name}: identifying wrote nothing at all`);
}
{
  const { s } = await open("stm32f405");
  const c = await s.identify();
  ok(c.uid === "0033002E3138510B37363834" && c.flashKB === 1024 && c.protection.level === "open" && c.confidence === "high", "STM32F405: UID, 1024 KB, RDP level 0, high confidence");
  ok(c.signals.length === 4, "four independent signals: " + c.signals.map((x) => x.signal).join(", "));
  ok(romVendor(new TextEncoder().encode("xx STM32 xx G\0D\x003\x002")).vendor === "GigaDevice", "ROM text: a clone that also says STM32 is named by its own maker (UTF-16 too)");
}

// 3. save the whole chip: twice, compared
{
  const { s, chip } = await open("stm32f405");
  await s.identify();
  const copy = await s.save();
  ok(copy.bytes.length === 1024 * 1024 && copy.bytes.every((v, i) => v === chip.mem[i]), "whole chip saved byte for byte (1 MB)");
  ok(copy.kind === "madlions-v1" && /^probe-stf4-0033002E3138510B37363834-1024KB-/.test(copy.name), `copy is the MadLions V1 layout, named ${copy.name}`);
  ok(parseCopyName(copy.name).uid === s.card.uid, "the file name carries the chip's ID");
  ok(!chip.halted, "the chip runs again after the save");
  const writes = chip.log.filter((l) => l[0] === "w").map((l) => l[1]);
  ok(writes.every((a) => a === 0xe000edf0), "saving only halted and resumed the core (no other write)");
  const n = await open("stm32f405", { noisy: true });
  await n.s.identify();
  await rejects(n.s.save(), /Two reads of the chip came back different/, "a flaky read is refused (two reads differ)");
  const blank = await open("stm32f405", { flash: new Uint8Array(1024 * 1024).fill(0xff) });
  await blank.s.identify();
  ok(blank.s.card.verdict === "identify" || blank.s.card.verdict === "backup" || blank.s.card.verdict === "soul", "an erased chip still identifies");
  if (blank.s.canSave()) await rejects(blank.s.save(), /empty/, "an all-0xFF chip is not kept as a copy");
}

// 4. install: refusals, then the real thing on both chips
{
  const { s, chip } = await open("stm32f405");
  await s.identify();
  ok((() => { try { s.planInstall(V1); return false; } catch (e) { return /Save the whole chip first/.test(e.message); } })(), "install refused before a save in this session");
  await rejects(s.install(V1), /Save the whole chip first/, "install() refused before a save");
  const stock = Uint8Array.from(chip.mem);
  await s.save();
  const plan = await s.install(V1);
  ok(/0x08020000-0x0803FFFF/.test(plan.what), "plan: " + plan.what);
  ok(chip.mem.subarray(0, 0x20000).every((v, i) => v === stock[i]), "the MadLions bootloader and stock settings (0x08000000-0x0801FFFF) were not touched");
  ok(chip.mem.subarray(0x40000).every((v, i) => v === stock[0x40000 + i]), "nothing past Soul's sector was touched");
  const img = V1.subarray(14, V1.length - 4);
  ok(chip.mem.subarray(0x20000, 0x20000 + img.length).every((v, i) => v === img[i]), "Soul 68 HE 2.19 image is at 0x08020000");
  ok(chip.log.filter((l) => l[0] === "erase").map((l) => l[1]).join() === "5", "only flash sector 5 was erased");
  ok(bad(chip.log).length === 0, "no option-byte write, no mass erase");
  ok(chip.log.some((l) => l[0] === "reset") && !chip.halted, "the chip was reset and runs");
  await rejects(s.install(AT), /does not start|MadLions|not the one/, "the AT32 file is refused on the V1 chip");
}
{
  const flash = fakeChip("stm32f405").mem;
  flash.fill(0, 0x24000, 0x24012);   // no 373B:105C device descriptor: another V1 board
  const { s } = await open("stm32f405", { flash });
  await s.identify(); await s.save();
  await rejects(s.install(V1), /not the one for the keyboard this Soul file is built for/, "a V1 chip from another MadLions board is refused (auto-build route instead)");
  const f2 = fakeChip("stm32f405").mem; f2.fill(0xff, 0x20000, 0x40000);
  const o = await open("stm32f405", { flash: f2 });
  await o.s.identify(); await o.s.save();
  await rejects(o.s.install(V1), /does not hold the MadLions V1 layout/, "an STM32F405 without the MadLions bootloader layout is refused");
  const g = await open("gd32f4");
  await g.s.identify(); await g.s.save();
  await rejects(g.s.install(V1), /needs a port|Soul does not run/, "GD32F4: save works, install refused (no Soul port)");
}
{
  const { s, chip } = await open("at32f405");
  const stock = Uint8Array.from(chip.mem);
  await s.identify();
  await s.save();
  const plan = await s.install(AT);
  ok(chip.mem.subarray(0, AT.length).every((v, i) => v === AT[i]) && chip.mem.subarray(AT.length, 0x20000).every((v) => v === 0xff), "AT32: Soul AT32 at 0x08000000, the rest of 128 KB blank (" + plan.what.slice(0, 50) + "…)");
  ok(chip.mem.subarray(0x20000).every((v, i) => v === stock[0x20000 + i]), "AT32: nothing past 128 KB touched");
  ok(chip.log.filter((l) => l[0] === "erase").length === 64 && bad(chip.log).length === 0, "AT32: 64 pages erased one by one, no USD write, no bank erase");
}

// 5. restore: same chip only, whole chip, checked
{
  const a = await open("stm32f405");
  await a.s.identify();
  const copy = await a.s.save();
  const stock = Uint8Array.from(a.chip.mem);
  await a.s.install(V1);
  await a.s.restore(copy);
  ok(a.chip.mem.every((v, i) => v === stock[i]), "restore puts the whole chip back byte for byte");
  ok(bad(a.chip.log).length === 0, "restore: no option-byte write, no mass erase (sector by sector)");
  const b = await open("apm32f405");
  await b.s.identify();
  await rejects(b.s.restore(copy), /from another chip/, "a copy from another chip (different unique ID) is refused");
  await rejects(b.s.restore({ ...copy, uid: b.s.card.uid, bytes: copy.bytes.subarray(0, 512 * 1024) }), /512 KB but this chip holds 1024 KB/, "a copy of the wrong size is refused");
  await rejects(b.s.restore({ bytes: copy.bytes }), /does not say which chip/, "a copy without a chip ID is refused");
  ok(!b.chip.log.some((l) => l[0] === "erase"), "nothing was erased by the refused restores");
  // a different chip connected after identifying
  const c = await open("stm32f405");
  await c.s.identify(); const cc = await c.s.save();
  c.chip.spec.uid = [9, 9, 9];
  await rejects(c.s.restore(cc), /A different chip is connected now/, "the chip is checked again (unique ID) right before writing");
}

// 6. locked, permanent, clone: nothing
for (const name of ["rdp1", "rdp2-visible", "clone"]) {
  const { s, chip } = await open(name);
  await s.identify();
  await rejects(s.save(), /./, `${name}: save refused`);
  await rejects(s.install(V1), /./, `${name}: install refused`);
  await rejects(s.restore({ bytes: new Uint8Array(1024 * 1024), uid: s.card.uid || "X" }), /./, `${name}: restore refused`);
  await rejects(s.core.halt(), /permanently locked|disagree|locked: nothing is written/, `${name}: even halting the core is refused by the guard`);
  ok(!chip.log.some((l) => l[0] === "w"), `${name}: not a single write reached the chip`);
}

// 7. the guard on its own
{
  const g = createGuard();
  const card = { family: "stf4", uid: "U1", flashKB: 1024, sectors: (await import("../probe/chips.mjs")).stf4Sectors(1024) };
  g.setChip(card);
  let G = g;
  const no = (addr, v, re, m) => { try { G.check(addr, [v]); ok(false, m + " (allowed)"); } catch (e) { ok(e.guard && re.test(e.message), `${m}: ${e.message.slice(0, 90)}`); } };
  const yes = (addr, v, m) => { try { G.check(addr, [v]); ok(true, m); } catch (e) { ok(false, `${m}: ${e.message}`); } };
  no(0x40023c08, 0x08192a3b, /needs a saved whole-chip copy/, "ST OPTKEYR (option-byte unlock) refused without a copy");
  no(0x40023c14, 0x0fffaaec, /needs a saved whole-chip copy/, "ST OPTCR write refused without a copy");
  no(0x40023c10, 0x00010004, /mass erase|whole chip/, "ST MER refused without a copy");
  no(0x1fffc000, 0xaa55, /option bytes area/, "a plain write to the option bytes refused");
  no(0x1fff7800, 0, /never written/, "OTP never written");
  no(0x08000000, 0, /before a whole-chip copy/, "flash write refused before any copy");
  yes(0xe000edf0, 0xa05f0003, "halt allowed");
  no(0xe000edf0, 0x12340003, /Only halt and resume/, "DHCSR without the key refused");
  no(0xe000ed0c, 0x05fa0001, /Only a system reset/, "AIRCR VECTRESET refused");
  no(0x20000000, 1, /no part of this program needs/, "RAM write refused (no code is ever loaded)");
  g.addCopy("U1");
  no(0x40023c14, 0x0fffaaec, /not part of any operation/, "with a copy but no option-byte operation: OPTCR refused");
  no(0x40023c10, 0x00010004, /outside a whole-chip erase operation/, "with a copy: MER outside a whole-chip erase operation refused");
  g.begin(0x08000000, 0x08100000, "a test", { optionBytes: true });
  no(0x40023c14, 0x0fffccec, /would lock the chip/, "with a copy and an option-byte operation: OPTCR setting RDP level 2 still refused");
  no(0x40023c14, 0x0ffeaaec, /would lock the chip/, "…and OPTCR adding write protection still refused");
  yes(0x40023c14, 0x0fffaaec, "with a matching copy and an option-byte operation: OPTCR that opens the chip passes (no screen opens one)");
  g.end();
  g.begin(0x08020000, 0x08040000, "installing Soul");
  no(0x40023c08, 0x08192a3b, /not part of installing Soul/, "during an install the option-byte key is refused even with a copy");
  no(0x40023c10, 0x00010202 | (0 << 3), /sector 0, outside installing Soul/, "erasing sector 0 (the bootloader) during an install refused");
  yes(0x40023c10, 0x00010202 | (5 << 3), "erasing sector 5 during the install allowed");
  no(0x0801fffc, 0, /outside installing Soul/, "a flash write below Soul's area refused");
  no(0x08040000, 0, /outside installing Soul/, "a flash write above Soul's area refused");
  yes(0x08020000, 0, "a flash write inside Soul's area allowed");
  g.end();
  // the typed sentence
  const g2 = createGuard();
  G = g2;
  g2.setChip({ ...card, uid: "OTHER" });
  g2.addCopy("U1");
  no(0x40023c08, 0x08192a3b, /needs a saved whole-chip copy/, "a copy of ANOTHER chip does not count");
  ok(!g2.typed("The stock firmware is lost forever!"), "a sentence that is not exact does not count");
  ok(g2.typed(LOST_SENTENCE), `the exact sentence "${LOST_SENTENCE}" counts`);
  g2.begin(0x08000000, 0x08100000, "a test", { optionBytes: true });
  yes(0x40023c08, 0x08192a3b, "after the exact sentence, in an option-byte operation: the unlock key passes the guard");
  g2.end();
  const g3 = createGuard(); G = g3;
  g3.setChip({ ...card, uid: "L1", protection: { level: "locked" } });
  no(0xe000edf0, 0xa05f0003, /locked: nothing is written/, "a read-locked chip: not even a halt before the sentence");
  g3.typed(LOST_SENTENCE);
  yes(0xe000edf0, 0xa05f0003, "a read-locked chip after the exact sentence: a halt passes");
  no(0x08000000, 0, /before a whole-chip copy/, "…but still no flash write outside an operation");
  // Artery
  const ga = createGuard();
  ga.setChip({ family: "artery", uid: "A1", flashKB: 256, sectors: (await import("../probe/chips.mjs")).arterySectors(256) });
  const noA = (addr, v, re, m) => { try { ga.check(addr, [v]); ok(false, m + " (allowed)"); } catch (e) { ok(re.test(e.message), `${m}: ${e.message.slice(0, 80)}`); } };
  noA(0x40023c08, 0x45670123, /needs a saved whole-chip copy/, "Artery USD_UNLOCK refused");
  noA(0x40023c10, 0x60, /needs a saved whole-chip copy/, "Artery USDERS|ERSTR refused");
  noA(0x40023c10, 0x44, /erases the whole chip/, "Artery BANKERS|ERSTR (bank erase) refused");
  noA(0x1ffff800, 0x5aa5, /user system data/, "a plain write to the USD area refused");
  ga.addCopy("A1"); ga.begin(0x08000000, 0x08020000, "installing Soul");
  noA(0x40023c14, 0x08020000, /outside installing Soul/, "Artery erase address outside the install refused");
  ga.check(0x40023c14, [0x08000800]); ga.check(0x40023c10, [0x42]);
  ok(true, "Artery erase of a page inside the install allowed");
}

// 8. a deliberately buggy driver cannot reach what the guard protects
{
  const { s, chip } = await open("stm32f405");
  await s.identify(); await s.save();
  class Buggy extends Stf4Flash {
    async erase(list, p) { return super.erase([this.sectors[0], ...list], p); }   // also erases the bootloader
  }
  s.driver = () => new Buggy(s.adi, s.card.sectors);
  const before = Uint8Array.from(chip.mem);
  await rejects(s.install(V1), /sector 0, outside installing Soul/, "a driver that also erases sector 0 is stopped by the guard");
  ok(chip.mem.subarray(0, 0x20000).every((v, i) => v === before[i]), "…and the bootloader is intact");
  class Evil extends Stf4Flash { async unlock() { await super.unlock(); await this.adi.write32(0x40023c08, 0x08192a3b); } }
  s.driver = () => new Evil(s.adi, s.card.sectors);
  await rejects(s.install(V1), /option bytes/, "a driver that writes the option-byte key is stopped by the guard");
  await rejects(s.adi.writeAP(0, 0x0c, 0x12345678), /only through write32/, "the AP data register cannot be written around the guard");
  ok(bad(chip.log).length === 0, "the chip never saw an option-byte write or a mass erase");
}

// 9. the Windows program allows exactly these probes
{
  const main = fs.readFileSync(new URL("../desktop/main.js", app), "utf8");
  const m = /const PROBES = \[([\s\S]*?)\];/.exec(main);
  const ids = m ? [...m[1].matchAll(/vendorId: (0x[0-9a-f]+), productId: (0x[0-9a-f]+)/g)].map((x) => `${+x[1]}:${+x[2]}`) : [];
  const want = PROBE_USB.map((p) => `${p.vendorId}:${p.productId}`);
  ok(ids.length === want.length && want.every((w) => ids.includes(w)), "desktop/main.js PROBES matches PROBE_USB (2E8A:000C, 1A86:8012, 0D28:0204)");
  ok(/isProbe\(d\.device\)/.test(main) && /select-usb-device[\s\S]*isProbe/.test(main), "main.js grants WebUSB to probes and picks one in the USB chooser");
}

// 10. a late HID reply after a timeout is dropped, so the next command keeps its own answer
{
  const listeners = [];
  let pending = [];
  const dev = {
    opened: true,
    addEventListener(t, f) { if (t === "inputreport") listeners.push(f); },
    removeEventListener() {},
    async open() {}, async close() {},
    async sendReport(id, data) { pending.push(data[0]); },
  };
  const fire = (b0) => { const r = new Uint8Array(64); r[0] = b0; listeners.forEach((f) => f({ data: new DataView(r.buffer) })); };
  const t = new HidTransport(dev, { timeoutMs: 40 });
  await t.open();
  const first = t.xfer(Uint8Array.of(1)).then(() => "ok", (e) => e.message);
  await new Promise((r) => setTimeout(r, 60));
  fire(0xaa);
  ok(/did not answer/.test(await first), "HID: a silent probe times out");
  const second = t.xfer(Uint8Array.of(2));
  await new Promise((r) => setTimeout(r, 5));
  fire(0xbb);
  const got = await second;
  ok(got[0] === 0xbb, "HID: the late reply from the timed-out command is dropped; the next command keeps its own answer");
  const silent = t.xfer(Uint8Array.of(3)).then(() => "ok", (e) => e.message);
  await new Promise((r) => setTimeout(r, 60));
  ok(/did not answer/.test(await silent), "HID: a second silent command times out");
  const third = t.xfer(Uint8Array.of(4));
  await new Promise((r) => setTimeout(r, 60));
  fire(0xcc);
  ok((await third)[0] === 0xcc, "HID: after a timeout with no late reply, the next command keeps its own answer");
}
{
  const probe = (serial) => ({ vendorId: 0x2e8a, productId: 0x000c, serialNumber: serial });
  ok(!twoProbes([probe("A")], [probe("A")]), "one probe listed by both WebUSB and WebHID is one probe when both serial numbers match");
  ok(twoProbes([probe("A"), probe("B")], []), "two WebUSB probes are two");
  ok(twoProbes([probe("A")], [probe("B")]), "a WebUSB probe and a different WebHID probe are two");
  ok(twoProbes([probe("A")], [{ vendorId: 0x2e8a, productId: 0x000c }]), "a WebUSB probe and a WebHID probe with no serial number are two");
  ok(!twoProbes([probe("")], []), "one WebUSB probe is one");
}

console.log(fails ? `${fails} FAILED` : "all probe checks passed");
process.exitCode = fails ? 1 : 0;
