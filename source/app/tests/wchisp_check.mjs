// WCH ROM loader (app/wchisp.mjs) against the pretend chip (app/fake_wchisp.mjs):
// packets and their guard, the key, image checks, the whole install with the
// stock file first, and every refusal. Host tests only; untested on hardware.
// Run: node app/tests/wchisp_check.mjs
import {
  packets, guardPacket, parseReply, parseConfig, xorKey, checkImage, plan, findChip, WCH_CHIPS, isWchIsp,
  WchIsp, installSoul, restoreStock, webUsbIo, CMD, CHUNK,
} from "../wchisp.mjs";
import { fakeWchIsp, makeUid, makeRiscvImage, makeArmImage } from "../fake_wchisp.mjs";

let fails = 0, n = 0;
const ok = (c, m) => { n++; console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) fails++; };
const refuses = (f, re) => { try { f(); return false; } catch (e) { return re.test(e.message); } };
const rejects = async (p, re) => { try { await p; return null; } catch (e) { return re.test(e.message) ? e : null; } };
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

const V307 = findChip(0x17, 0x70);
const stockImg = makeRiscvImage({ size: 0x9000, seed: 3 });
const soulImg = makeRiscvImage({ size: 0x6400, seed: 9, soul: true });
const stock = { name: "ATK68V2-stock-full.bin", bytes: stockImg };

// 1. Packets, as wchisp documents them
{
  const id = packets.identify(0, 0);
  ok(id[0] === 0xa1 && id[1] === 0x12 && id[2] === 0 && new TextDecoder().decode(id.subarray(5)) === "MCU ISP & WCH.CN", "IDENTIFY: a1 12 00 00 00 'MCU ISP & WCH.CN'");
  ok(same(packets.readConfig(), [0xa7, 2, 0, 0x1f, 0]), "READ CONFIG: a7 02 00 1f 00");
  ok(same(packets.erase(8), [0xa4, 4, 0, 8, 0, 0, 0]), "ERASE: a4 04 00 <sectors u32>");
  const p = packets.program(0x38, [1, 2, 3], 0x1c);
  ok(same(p, [0xa5, 8, 0, 0x38, 0, 0, 0, 0x1c, 1, 2, 3]), "PROGRAM: a5 <len> <addr u32> <pad> <data>");
  ok(same(packets.ispEnd(1), [0xa2, 1, 0, 1]), "ISP END: a2 01 00 01");
  ok(packets.ispKey().length === 3 + 0x1e && packets.ispKey().subarray(3).every((x) => !x), "ISP KEY: 30 zero bytes");
  const r = parseReply(0xa1, Uint8Array.from([0xa1, 0, 2, 0, 0x70, 0x17]));
  ok(r.ok && same(r.payload, [0x70, 0x17]), "reply parsed: status 0 = ok, payload after the length");
  ok(!parseReply(0xa5, Uint8Array.from([0xa5, 0xfe, 2, 0, 0xfe, 0])).ok, "reply status 0xFE = refused");
  ok(refuses(() => parseReply(0xa5, Uint8Array.from([0xa6, 0, 0, 0])), /answered command/), "a reply to another command is an error");
}

// 2. Guard: the commands that touch protection are never sent
{
  const raw = (cmd, d) => Uint8Array.from([cmd, d.length, 0, ...d]);
  ok(refuses(() => guardPacket(raw(0xa8, [0x07, 0, 0xa5, 0x5a, 0xff, 0, 0xff, 0, 0xff, 0, 0xff, 0xff, 0xff, 0xff])), /WRITE CONFIG/), "WRITE CONFIG (a8) refused");
  ok(refuses(() => guardPacket(raw(0xc3, [1])), /OTP/), "WRITE OTP (c3) refused");
  ok(refuses(() => guardPacket(raw(0xa9, [0, 0, 0, 0, 1])), /DATA ERASE/), "DATA ERASE (a9) refused");
  ok(refuses(() => guardPacket(raw(0xc5, [0, 0x10, 0x0e, 0])), /SET BAUD/), "SET BAUD (c5) refused");
  ok(refuses(() => guardPacket(raw(0xb0, [])), /does not know/), "an unknown command refused");
  ok(refuses(() => guardPacket(packets.erase(4)), /8 to/), "ERASE below 8 sectors refused");
  ok(refuses(() => guardPacket(packets.erase(300), 256 * 1024), /8 to 256/), "ERASE past the flash refused");
  ok(refuses(() => guardPacket(packets.program(256 * 1024 - 8, new Uint8Array(16)), 256 * 1024), /outside/), "PROGRAM past the flash refused");
  ok(refuses(() => guardPacket(packets.program(0, new Uint8Array(57))), /not a WCH ISP request/), "a 57-byte PROGRAM refused");
  { const k = packets.ispKey(); k[5] = 1; ok(refuses(() => guardPacket(k), /all-zero/), "ISP KEY with a non-zero seed refused"); }
  ok(refuses(() => guardPacket(packets.readConfig(0x20)), /mask/), "READ CONFIG with an unknown mask refused");
  ok(refuses(() => guardPacket(packets.ispEnd(2)), /ISP END/), "ISP END reason 2 refused");
}

// 3. Config, key, chips
{
  const uid = makeUid(7);
  const pay = Uint8Array.from([0x1f, 0, 0xa5, 0x5a, 0x3f, 0xc0, 0xff, 0, 0xff, 0, 0xff, 0xff, 0xff, 0xff, 0, 2, 7, 0, ...uid]);
  const c = parseConfig(pay);
  ok(!c.readProtected && !c.writeProtected && c.uidOk && c.btver === "02.70" && c.ramKB === 128, `config parsed (RDPR A5, WRP FF, UID check ok, loader ${c.btver}, ${c.sramCode})`);
  ok(parseConfig(Uint8Array.from([...pay.subarray(0, 2), 0x00, 0xff, ...pay.subarray(4)])).readProtected, "RDPR 0x00 = read-protected");
  ok(parseConfig(Uint8Array.from([...pay.subarray(0, 10), 0xfe, ...pay.subarray(11)])).writeProtected, "a WRP bit cleared = write-protected");
  { const u = pay.slice(); u[25] ^= 1; ok(!parseConfig(u).uidOk, "a UID with a wrong check word is caught"); }
  const s = uid.reduce((a, x) => (a + x) & 255, 0);
  const k = xorKey(uid, 0x70);
  ok(k.slice(0, 7).every((x) => x === s) && k[7] === ((s + 0x70) & 255), "XOR key = 8 x sum(UID), last byte + chip id");
  ok(findChip(0x17, 0x70)?.name === "CH32V307VCT6" && findChip(0x19, 0x34)?.kb === 128 && findChip(0x18, 0x70)?.arch === "arm", "chip list: CH32V307, CH32V203RB, CH32F207");
  ok(!findChip(0x17, 0x99) && !findChip(0x21, 0x00) && !findChip(0x13, 0x70), "unknown chips and other WCH series (CH32V00x, CH57x) are not in the list");
  ok(WCH_CHIPS.every((x) => [0x17, 0x18, 0x19, 0x20].includes(x.type)), "only CH32V30x / V20x / F20x / F20x-D6 are listed");
  ok(isWchIsp({ vendorId: 0x4348, productId: 0x55e0 }) && isWchIsp({ vendorId: 0x1a86, productId: 0x55e0 }) && !isWchIsp({ vendorId: 0x1a86, productId: 0x8012 }), "USB IDs 4348:55E0 and 1A86:55E0 only (not the WCH-LinkE)");
}

// 4. Image checks
{
  ok(checkImage(soulImg, V307).ok, "a Soul RISC-V whole-chip image passes");
  ok(checkImage(stockImg, V307, { kind: "stock" }).ok, "a maker's whole-chip image passes as stock");
  ok(/not a Soul build/.test(checkImage(stockImg, V307).errors.join()), "the maker's file is not taken as Soul");
  ok(/not the maker's stock/.test(checkImage(soulImg, V307, { kind: "stock" }).errors.join()), "a Soul file is not taken as stock");
  ok(/behind the maker's own bootloader/.test(checkImage(makeRiscvImage({ linkAt: 0x5000 }), V307, { kind: "stock" }).errors.join()), "an app-only update file (linked at 0x5000) is refused as the way back");
  ok(/RISC-V/.test(checkImage(makeArmImage({ soul: true }), V307).errors.join()), "an Arm image is refused on a RISC-V chip");
  ok(checkImage(makeArmImage({ soul: true }), findChip(0x18, 0x70)).ok, "an Arm Soul image passes on a CH32F207");
  ok(/only 64 KB/.test(checkImage(makeRiscvImage({ size: 0x12000, soul: true }), findChip(0x19, 0x31)).errors.join()), "a file bigger than the chip refused");
  ok(/repeated byte/.test(checkImage(new Uint8Array(4096).fill(0xff), V307, { kind: "stock" }).errors.join()), "an empty (all 0xFF) file refused");
  const c = checkImage(soulImg, V307);
  ok(c.bytes.length === 0x6400 && c.size === 0x6400, "1 KB multiple: no padding");
  const odd = checkImage(soulImg.subarray(0, 0x6123), V307);
  ok(odd.bytes.length === 0x6400 && odd.bytes.subarray(0x6123).every((x) => x === 0), "padded to 1 KB with zeros (as wchisp)");
  const p = plan(c.bytes, xorKey(makeUid(), 0x70), V307);
  ok(p.sectors === 26 && p.prog.length === Math.ceil(0x6400 / CHUNK) + 1 && p.ver.length === Math.ceil(0x6400 / CHUNK), `plan: erase ${p.sectors} sectors, ${p.prog.length} PROGRAM (last empty), ${p.ver.length} VERIFY`);
  ok(plan(new Uint8Array(1024), new Uint8Array(8), V307).sectors === 8, "at least 8 sectors erased");
}

// 5. Whole install on the pretend chip
{
  const dev = fakeWchIsp({ flash: stockImg });
  let rec = null, order = [];
  const io = await webUsbIo(dev);
  const res = await installSoul(io, { soul: soulImg, stock, onRecord: async (r) => { rec = r; order.push(`record:${dev.log.length}`); } });
  ok(res.chip.name === "CH32V307VCT6", "install: chip identified as CH32V307VCT6");
  ok(same(dev.mem.subarray(0, soulImg.length), soulImg), "install: the chip holds the Soul image byte for byte");
  ok(dev.log.includes("erase:26") && dev.log.includes("end:1") && !dev.log.some((l) => /verify-bad/.test(l)), "install: erase 26 KB, write, check, restart");
  ok(rec && rec.stockFile.sha256.length === 64 && rec.stockFile.size === stockImg.length && /CH32V307/.test(rec.chip) && rec.uid, "install: the way-back record names the chip, its UID and the stock file's SHA-256");
  ok(order[0] === "record:2", "install: the record is saved after identify + read config and before the key / erase");
  ok(dev.bad.length === 0, `install: nothing the loader should never be asked (${dev.bad.join(",")})`);
  // and back
  const dev2 = fakeWchIsp({ flash: dev.mem });
  await restoreStock(await webUsbIo(dev2), { stock });
  ok(same(dev2.mem.subarray(0, stockImg.length), stockImg) && dev2.bad.length === 0, "way back: the stock file goes back on byte for byte");
  // CH32F20x (Arm)
  const dev3 = fakeWchIsp({ chipId: 0x70, type: 0x18, flash: makeArmImage() });
  await installSoul(await webUsbIo(dev3), { soul: makeArmImage({ soul: true, size: 0x5000 }), stock: { name: "f207.bin", bytes: makeArmImage() } });
  ok(same(dev3.mem.subarray(0, 0x5000), makeArmImage({ soul: true, size: 0x5000 })), "CH32F207 (Arm): Soul installed");
  // 1A86:55E0
  const dev4 = fakeWchIsp({ vendorId: 0x1a86, chipId: 0x34, type: 0x19, kb: 128, flash: stockImg });
  await installSoul(await webUsbIo(dev4), { soul: soulImg, stock });
  ok(same(dev4.mem.subarray(0, soulImg.length), soulImg), "CH32V203RB on 1A86:55E0: Soul installed");
}

// 6. Refusals, before anything is erased
{
  const untouched = (dev) => !dev.log.some((l) => /^erase|^key/.test(l)) && same(dev.mem.subarray(0, stockImg.length), stockImg);
  let dev = fakeWchIsp({ flash: stockImg });
  ok(await rejects(installSoul(await webUsbIo(dev), { soul: soulImg }), /stock firmware file .* first/) && dev.log.length === 0 && untouched(dev), "no stock file: refused before even asking the chip anything");
  dev = fakeWchIsp({ flash: stockImg });
  ok(await rejects(installSoul(await webUsbIo(dev), { soul: soulImg, stock: { name: "x.bin", bytes: soulImg } }), /can't be the way back/) && untouched(dev), "a Soul file given as the stock file: refused, nothing erased");
  dev = fakeWchIsp({ flash: stockImg });
  ok(await rejects(installSoul(await webUsbIo(dev), { soul: soulImg, stock: { name: "app.bin", bytes: makeRiscvImage({ linkAt: 0x5000 }) } }), /bootloader/) && untouched(dev), "an app-only update file as stock: refused, nothing erased");
  dev = fakeWchIsp({ flash: stockImg, rdpr: 0x00 });
  const e1 = await rejects(installSoul(await webUsbIo(dev), { soul: soulImg, stock }), /read-protected/);
  ok(e1 && e1.blocked && untouched(dev) && dev.bad.length === 0, "read-protected chip (RDPR 00): refused, protection left alone, nothing erased");
  dev = fakeWchIsp({ flash: stockImg, wrp: [0xff, 0xfe, 0xff, 0xff] });
  ok(await rejects(installSoul(await webUsbIo(dev), { soul: soulImg, stock }), /write-protected/) && untouched(dev), "write-protected sectors: refused, nothing erased");
  dev = fakeWchIsp({ flash: stockImg, chipId: 0x99 });
  const e2 = await rejects(installSoul(await webUsbIo(dev), { soul: soulImg, stock }), /not one this program knows/);
  ok(e2 && e2.unknownChip && untouched(dev), "unknown chip id 0x99: refused, nothing erased");
  dev = fakeWchIsp({ flash: stockImg, type: 0x21, chipId: 0x00, kb: 16 });
  ok(await rejects(installSoul(await webUsbIo(dev), { soul: soulImg, stock }), /not one this program knows/) && dev.log.length === 1, "CH32V00x (type 0x21): refused after IDENTIFY only");
  dev = fakeWchIsp({ flash: stockImg, uid: Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8]) });
  ok(await rejects(installSoul(await webUsbIo(dev), { soul: soulImg, stock }), /did not read back cleanly/) && untouched(dev), "a UID with a bad check word: refused");
  dev = fakeWchIsp({ flash: stockImg });
  ok(await rejects(installSoul(await webUsbIo(dev), { soul: stockImg, stock }), /not a Soul build/) && untouched(dev), "a non-Soul file as the Soul file: refused, nothing erased");
  ok(await rejects(webUsbIo({ vendorId: 0x2e3c, productId: 0xdf11 }), /not WCH's chip loader/), "webUsbIo refuses other USB devices");
}

// 7. Failures while writing
{
  let dev = fakeWchIsp({ flash: stockImg, corruptAt: 0x1234 });
  const e = await rejects(installSoul(await webUsbIo(dev), { soul: soulImg, stock }), /Check failed at 0x00001228/);
  ok(e && e.verifyFailed && !dev.log.includes("end:1"), "a byte that comes out wrong: VERIFY catches it at its chunk, no restart into a bad program");
  dev = fakeWchIsp({ flash: stockImg, unplugAfter: 100 });
  const u = await rejects(installSoul(await webUsbIo(dev), { soul: soulImg, stock }), /went away/);
  ok(u && u.unplugged && /BOOT0/.test(u.message), "unplugged mid-write: a plain error that says how to get back (BOOT0, write again)");
  // after the unplug the chip still comes back in the ROM loader: the stock file goes back on
  const dev2 = fakeWchIsp({ flash: dev.mem });
  await restoreStock(await webUsbIo(dev2), { stock });
  ok(same(dev2.mem.subarray(0, stockImg.length), stockImg), "after an unplug, the stock file goes back on from the ROM loader");
  // a loader that never answers
  const silent = fakeWchIsp({ flash: stockImg });
  silent.transferIn = () => new Promise(() => {});
  ok(await rejects(installSoul(await webUsbIo(silent), { soul: soulImg, stock }), /went away \(no answer\)/), "a loader that stops answering: timeout error");
}

// 8. A direct WchIsp session never sends a forbidden command
{
  const dev = fakeWchIsp({ flash: stockImg });
  const isp = new WchIsp(await webUsbIo(dev));
  await isp.identify();
  ok(isp.blockers().length === 0 && isp.config.ramKB === 128 && /128 KB RAM/.test(isp.config.sramCode), `session: no blockers; USER 0x3F is ${isp.config.sramCode}`);
  ok(parseConfig(Uint8Array.from([0, 0, 0xa5, 0x5a, 0x9f, 0x60, 0, 0, 0xff, 0xff, 0xff, 0xff, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...makeUid()])).ramKB === 64, "USER 0x9F (bits 7:5 = 100) is 64 KB RAM, same as the firmware table");
  const before = dev.log.length;
  ok(await rejects(isp.req(Uint8Array.from([0xa8, 2, 0, 0x07, 0])), /never sends/) && dev.log.length === before && dev.bad.length === 0, "session: WRITE CONFIG refused before it reaches the device");
  ok(CMD.READ_CONFIG === 0xa7 && !Object.values(CMD).includes(0xa8), "no builder exists for WRITE CONFIG");
}

// 9. A USB recording of a WCH write is read back in the clear (app/usbcap.mjs)
{
  const { CapWriter } = await import("./make_usbcap.mjs");
  const { readCapture, rebuild, pickDevice, knownDevice } = await import("../usbcap.mjs");
  const w = new CapWriter();
  const dev = fakeWchIsp({ flash: stockImg });
  const io = await webUsbIo(dev);
  const rec = { transfer: async (p, ms) => {
    const irp = w.nextIrp();
    w.raw({ info: 0, bus: 1, dev: 5, ep: 0x02, xfer: 3, data: p, irp }); w.raw({ info: 1, bus: 1, dev: 5, ep: 0x02, xfer: 3, irp });
    const r = await io.transfer(p, ms);
    const irp2 = w.nextIrp();
    w.raw({ info: 0, bus: 1, dev: 5, ep: 0x82, xfer: 3, irp: irp2 }); w.raw({ info: 1, bus: 1, dev: 5, ep: 0x82, xfer: 3, data: r, irp: irp2 });
    return r;
  }, close: io.close };
  w.enumerate(1, 5, 0x4348, 0x55e0);
  await restoreStock(rec, { stock });
  const cap = readCapture(w.bytes());
  const d = pickDevice(cap);
  ok(knownDevice(0x4348, 0x55e0).proto === "wchisp" && knownDevice(0x1c4f, 0xee88).proto === "guess", "usbcap knows the WCH loader and the SparkLink bootloader");
  ok(d && d.vid === 0x4348 && d.pid === 0x55e0, "usbcap picks the WCH loader in the recording");
  const r = rebuild(cap, 0x4348, 0x55e0);
  ok(r.length === 1 && r[0].protocol === "wchisp" && r[0].complete && same(r[0].bytes.subarray(0, stockImg.length), stockImg), `usbcap rebuilds the image in the clear (${r[0]?.bytes.length} bytes, problems: ${JSON.stringify(r[0]?.problems)})`);
}

console.log(fails ? `${fails} of ${n} FAILED` : `all ${n} WCH ISP checks passed`);
process.exitCode = fails ? 1 : 0;
