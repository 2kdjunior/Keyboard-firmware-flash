// NuPhy Air75 HE (app/nuphy.mjs) against the pretend keyboard (app/fake_nuphy.mjs):
// image checks, the packet guard, and a whole install + way back in Node.
// Run: node app/tests/nuphy_check.mjs
import {
  checkImage, guardPacket, packet, plan, flashNuphy, hidIo, enterUpdateMode, nuphyKind, identityRecord,
  CMD, PID_AIR75HE, NUPHY_MODELS, SOUL_MAX,
} from "../nuphy.mjs";
import { fakeNuphy, makeStockImage, makeSoulImage, FakeHid } from "../fake_nuphy.mjs";

let fails = 0;
const ok = (c, m) => { console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) fails++; };
const refuses = (f, re) => { try { f(); return false; } catch (e) { return re.test(e.message); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Images
const soul = makeSoulImage();
const stock = makeStockImage();
ok(checkImage(soul).ok && checkImage(soul).soul, "a Soul image laid out like open-air75he's pack passes (header CRC checked)");
ok(checkImage(stock, { kind: "stock" }).ok, "a NuPhy-style stock file passes as stock");
ok(!checkImage(stock).ok, "the stock file is not taken as a Soul file (data past the identity block)");
ok(!checkImage(makeStockImage([0xf5, 0x19, 0xe0, 0xfe, 0x20, 0x01, 0xf5, 0x08]), { kind: "stock" }).ok, "an Air60 HE stock file (identity FEE0) is refused on the Air75 HE");
ok(/flag byte/.test(checkImage(makeSoulImage({ flag: 0x51 })).errors.join()), "flag byte with bit 0 set refused");
ok(/identity block/.test(checkImage(makeSoulImage({ identity: [0xf5, 0x19, 0x20, 0x61, 0x10, 0x02, 0xf5, 0x08] })).errors.join()), "a different identity block refused");
{ const b = soul.slice(); b[0x2000] ^= 1; ok(/damaged/.test(checkImage(b).errors.join()), "a damaged Soul file (CRC) refused"); }
{ const b = soul.slice(0, 0x1b000); ok(/flag byte/.test(checkImage(b).errors.join()), "a file that stops before the flag byte refused"); }
{ const b = new Uint8Array(0x3a804).fill(0); b.set(stock.subarray(0, 0x26fd8)); ok(/marker sector/.test(checkImage(b, { kind: "stock" }).errors.join()), "a file reaching the marker sector refused"); }
{ const b = new Uint8Array(SOUL_MAX + 0x800).fill(0xff); b.set(soul); ok(checkImage(b).ok && checkImage(b).size === SOUL_MAX, "trailing 0xFF after the flag sector is not sent"); b[SOUL_MAX + 4] = 1; ok(/settings area/.test(checkImage(b).errors.join()), "Soul data in the settings area refused"); }
ok(/Air75 HE/.test(checkImage(soul, { pid: 0xfee0 }).errors.join()), "no install on the Air60 HE (wiring not known)");

// Packet guard
const id = NUPHY_MODELS[PID_AIR75HE].identity;
ok(refuses(() => guardPacket(packet(CMD.PROGRAM, 0x3a7f0, new Uint8Array(32)), id), /marker sector/), "write into the marker sector refused");
ok(refuses(() => guardPacket(packet(CMD.PROGRAM, 0xfffff000, new Uint8Array(32)), id), /outside 0x08005000/), "write below 0x08005000 (offset wraps) refused");
ok(refuses(() => guardPacket(packet(CMD.PROGRAM, 0x1b000, Uint8Array.from([0xf5, 0x19, 0xe0, 0xfe, 0x20, 0x01, 0xf5, 0x08])), id), /identity block/), "change to the identity block refused");
ok(refuses(() => guardPacket(packet(CMD.PROGRAM, 0x1b800, Uint8Array.from([0x51, 0xff, 0xff, 0xff])), id), /update mode/), "flag byte with bit 0 refused");
{ const e = packet(CMD.ERASE); e[6] = 2; ok(refuses(() => guardPacket(e, id), /settings/), "ERASE that also wipes the settings refused"); }
{ const p = new Uint8Array(64); p[0] = 0x85; ok(refuses(() => guardPacket(p, id), /not known/), "an undocumented command refused"); }
ok(refuses(() => guardPacket(packet(CMD.PROGRAM, 0, new Uint8Array(33)), id), /1 to 32/), "a 33-byte write refused");
{
  const sent = [];
  const io = hidIo({ sendReport() { sent.push(1); return Promise.resolve(); }, addEventListener() {}, removeEventListener() {} });
  const odd = new Uint8Array(64); odd[0] = 0x85;
  let refused = false;
  await io.request(odd, 20).catch((e) => { refused = /not known/.test(e.message); });
  ok(refused && sent.length === 0, "hidIo refuses an unknown NuPhy packet before it is sent");
}
ok(plan(checkImage(soul).bytes, id).length === 3 + 2 * Math.ceil(SOUL_MAX / 32), "plan: ERASE, PROGRAM x n, VERIFY x n, END, SUCCESS");

// Whole install and way back over the pretend keyboard
const hid = [];
const plug = (d) => hid.push(d), unplug = (d) => { const i = hid.indexOf(d); if (i >= 0) hid.splice(i, 1); };
const kb = fakeNuphy({ plug, unplug, stockImage: stock, soulImage: soul, onApp: async (k) => new FakeHid(0x1209, 0x0001, "Soul", [[0xffab, 1]]) });
kb.plugNormal();
ok(hid.map(nuphyKind).join() === "normal,stock", "normal mode: interface 1 is the stock settings interface");
ok(nuphyKind(new FakeHid(0x19f5, 0xfb3e, "DrunkDeer A75 Ultra", [[0xff00, 1], [1, 0]])) === null, "DrunkDeer 19F5:FB3E is not taken for a NuPhy Air75 HE");
ok(identityRecord(hid).identityBlock === "F5 19 20 61 10 01 F5 08", "identity record names the identity block");
await enterUpdateMode(hid.find((d) => nuphyKind(d) === "stock"));
await sleep(400);
const up = hid.find((d) => nuphyKind(d) === "update");
ok(!!up && kb.log.includes("enter"), "the 9-byte report put it in update mode (19F5:6F10)");
await up.open();
await flashNuphy(hidIo(up), checkImage(soul));
await sleep(400);
ok(hid.some((d) => d.vendorId === 0x1209), "Soul started after SUCCESS: " + kb.log.join(","));
ok(kb.bad.length === 0 && kb.untouched(), "bootloader and marker sector untouched, nothing refused by the pretend bootloader");
ok(kb.mem[0x37000] === ((0x37000 * 5) & 255), "the keyboard's settings area (0x08037000) kept");
// back to stock: from update mode
hid.splice(0);
kb.plugUpdate();
const up2 = hid.find((d) => nuphyKind(d) === "update");
await up2.open();
await flashNuphy(hidIo(up2), checkImage(stock, { kind: "stock" }));
await sleep(400);
ok(hid.some((d) => nuphyKind(d) === "stock") && kb.log.includes("app:stock"), "the stock file went back the same way and the stock keyboard started");
ok(kb.bad.length === 0 && kb.untouched() && [...new Set(kb.sent)].every((c) => c >= 0x80 && c <= 0x84), "only ERASE/PROGRAM/VERIFY/END/SUCCESS were ever sent");
console.log(fails ? `${fails} FAILED` : "all ok");
process.exit(fails ? 1 : 0);
