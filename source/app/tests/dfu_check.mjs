// The recovery-mode (DfuSe) code against the pretend AT32F405 ROM and the
// pretend STM32F401 ROM, plus chip identification from layout strings.
// Run: node app/tests/dfu_check.mjs
import { Dfu, parseLayout, describeDump, identifyChip, layoutShape, usbDescriptorsIn, ROM_DFU, romDfuOf } from "../dfu.mjs";
import { fakeDfuDevice, fakeStm32DfuDevice, F401_LAYOUT } from "../fake_dfu.mjs";

let fails = 0;
const ok = (c, m) => { console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) fails++; };

const L = parseLayout("@Internal Flash  /0x08000000/128*002Kg");
ok(L && L.size === 256 * 1024 && L.pages.length === 128 && L.pages[5].addr === 0x08002800 && L.pages[0].writable, "layout string: 128 pages of 2 KB from 0x08000000");
ok(parseLayout("@Internal Flash /0x08000000/04*016Kg,01*064Kg,07*128Kg").size === 1024 * 1024, "mixed page sizes (STM32F4 style) parse");
ok(parseLayout("garbage") === null, "a bad layout string is refused");

// A stock RongYuan-style flash
const stock = new Uint8Array(256 * 1024).fill(0xff);
for (let i = 0; i < 0x30000; i++) stock[i] = (i * 31 + (i >> 9)) & 0xff;
new DataView(stock.buffer).setUint32(0, 0x20008000, true); new DataView(stock.buffer).setUint32(4, 0x08000101, true);
stock.set(new TextEncoder().encode("AT32F405 8KMKB"), 0x5000);

{
  const dev = fakeDfuDevice({ flash: stock });
  const d = new Dfu(dev);
  await d.open();
  ok(d.xfer === 1024, `transfer size capped at 1024 (device says 2048): ${d.xfer}`);
  let p = 0;
  const a = await d.read(0x08000000, d.layout.size, (f) => { p = f; });
  const b = await d.read(0x08000000, d.layout.size);
  ok(a.length === 262144 && a.every((x, i) => x === stock[i]) && b.every((x, i) => x === a[i]) && p === 1, "whole flash read twice, both exact");
  ok(describeDump(a).kind === "rongyuan", "the dump is recognised as a RongYuan board");
  const part = await d.read(0x08005000, 16);
  ok(new TextDecoder().decode(part.subarray(0, 14)) === "AT32F405 8KMKB", "read at an offset");

  // write a new image to the start, check it, then put the stock back
  const img = new Uint8Array(40 * 1024);
  for (let i = 0; i < img.length; i++) img[i] = (i * 7) & 0xff;
  await d.write(0x08000000, img);
  const erases = dev.log.filter((l) => l[0] === "erase").map((l) => l[1]);
  ok(erases.length === 20 && erases[0] === 0x08000000 && erases[19] === 0x08009800, "only the 20 pages it covers were erased");
  const back = await d.read(0x08000000, img.length);
  ok(back.every((x, i) => x === img[i]), "the written image reads back exactly");
  ok(dev.mem[0x0a000] === stock[0x0a000] && dev.mem[0x32000] === stock[0x32000], "flash past the image (settings, calibration) untouched");
  await d.write(0x08000000, a);
  ok(dev.mem.every((x, i) => x === stock[i]), "the whole stock dump written back = the keyboard as it was");
  let threw = false;
  try { await d.write(0x08000100, new Uint8Array(2048)); } catch { threw = true; }
  ok(threw, "a write that does not start on a page boundary is refused");
  threw = false;
  try { await d.write(0x0803f800, new Uint8Array(4096)); } catch { threw = true; }
  ok(threw, "a write past the end of flash is refused");
  ok(!dev.log.some((l) => l[0] === "option-bytes-write" || l[0] === "write-unerased"), "never touched the option bytes, never wrote unerased flash");
  let left = false;
  dev.controlTransferIn.bind(dev);
  const dev2 = fakeDfuDevice({ flash: stock, onLeave: () => { left = true; } });
  const d2 = new Dfu(dev2); await d2.open(); await d2.leave();
  ok(left && dev2.log.some((l) => l[0] === "leave" && l[1] === 0x08000000), "leave starts the program at 0x08000000");
}
{
  const dev = fakeDfuDevice({ flash: stock, locked: true });
  const d = new Dfu(dev);
  await d.open();
  let err = null;
  try { await d.read(0x08000000, 4096); } catch (e) { err = e; }
  ok(err && err.locked, "a locked chip: the read fails and says it is locked");
  ok(describeDump(new Uint8Array(1024)).kind === "empty", "a dump of only zeros counts as locked/empty");
}

// Chip identification: every ROM recovery mode, known and unknown layouts
{
  const rom = (v, p) => romDfuOf({ vendorId: v, productId: p });
  const st = rom(0x0483, 0xdf11), gd = rom(0x28e9, 0x0189), ap = rom(0x314b, 0x0106), at = rom(0x2e3c, 0xdf11);
  ok(ROM_DFU.length === 4 && st && gd && ap && at && !rom(0x0483, 0x5740), "four ROM recovery modes known (Artery, ST, GigaDevice, Geehy); a non-DFU ST ID is not one");
  const id = (r, t) => identifyChip(r, parseLayout(t));
  ok(layoutShape(parseLayout(F401_LAYOUT)) === "4x16K,1x64K,1x128K", "F401 layout shape: 4x16K,1x64K,1x128K");
  const f401 = id(st, F401_LAYOUT);
  ok(f401 && f401.id === "stm32f401xc" && f401.exact && f401.kb === 256 && /F401xC/.test(f401.name), `ST 256 KB sectors = STM32F401xC: ${f401 && f401.name}`);
  ok(id(st, "@Internal Flash /0x08000000/04*016Kg,01*064Kg,03*128Kg").id === "stm32f4-512k", "ST 512 KB sectors = STM32F4 512 KB (F401xE / F411xE / F446xE), not the F401xC");
  ok(id(st, "@Internal Flash /0x08000000/04*016Kg,01*064Kg,07*128Kg").kb === 1024, "ST 1 MB sectors (F405/F407)");
  ok(id(st, "@Internal Flash /0x08000000/04*016Kg,01*064Kg,07*128Kg,04*016Kg,01*064Kg,07*128Kg").kb === 2048, "ST 2 MB two-bank sectors (F42x/F43x)");
  ok(id(st, "@Internal Flash  /0x08000000/064*0002Kg").id === "stm32" && !id(st, "@Internal Flash  /0x08000000/064*0002Kg").exact, "ST uniform 2 KB pages: an STM32, not one this program writes");
  ok(id(st, "@Internal Flash /0x08000000/03*016Kg,01*064Kg") === null, "an odd ST sector list is refused");
  ok(id(st, "@Internal Flash /0x08004000/04*016Kg,01*064Kg,01*128Kg") === null, "flash not at 0x08000000 is refused");
  ok(id(st, "@Option Bytes  /0x08000000/04*016Kg,01*064Kg,01*128Kg") === null, "an alternate that is not Internal Flash is refused");
  ok(/GD32F4/.test(id(gd, "@Internal Flash /0x08000000/04*016Kg,01*064Kg,07*128Kg").name), "GigaDevice 28E9:0189 with F4 sectors = GD32F4 class");
  ok(/GD32/.test(id(gd, "@Internal Flash  /0x08000000/128*002Kg").name), "GigaDevice uniform pages = GD32");
  ok(/APM32F4/.test(id(ap, "@Internal Flash /0x08000000/04*016Kg,01*064Kg,07*128Kg").name), "Geehy 314B:0106 with F4 sectors = APM32F4 class");
  ok(/APM32/.test(id(ap, "@Internal Flash  /0x08000000/256*001Kg").name), "Geehy uniform 1 KB pages = APM32");
  ok(id(at, "@Internal Flash  /0x08000000/128*002Kg").id === "at32f405-256", "Artery 128 x 2 KB = AT32F405 256 KB");
  ok(id(at, F401_LAYOUT) === null, "Artery with ST sectors is refused");
  ok(id(gd, "@Internal Flash /0x08000000/16*128Kg") === null && id(st, "@Internal Flash /0x08000000/16*128Kg").kb === 2048, "128 KB pages: ST only (H7-like), refused for GD32");
}

// The pretend STM32F401 (Keychron / Lemokey HE): whole chip, sectors, alternates
{
  const stock = new Uint8Array(256 * 1024).fill(0xff);
  for (let i = 0; i < 0x1c000; i++) stock[i] = (i * 13 + (i >> 7)) & 0xff;
  new DataView(stock.buffer).setUint32(0, 0x20010000, true); new DataView(stock.buffer).setUint32(4, 0x08000199, true);
  stock.set([0x12, 0x01, 0x00, 0x02, 0, 0, 0, 0x40, 0x34, 0x34, 0x10, 0x0b, 0x01, 0x01, 1, 2, 3, 1], 0x9000);
  for (let i = 0x20000; i < 0x20100; i++) stock[i] = i & 0xff;     // Keychron's settings in sector 5
  const dev = fakeStm32DfuDevice({ flash: stock });
  const d = new Dfu(dev);
  await d.open();
  ok(d.chip.id === "stm32f401xc" && d.layout.size === 256 * 1024 && d.layout.pages.length === 6, `opened as ${d.chip.name}, 6 sectors`);
  ok(dev.log.filter((l) => l[0] === "alt").every((l) => l[1] === 0), "only the Internal Flash alternate was ever selected");
  ok(d.xfer === 1024, "transfer size capped at 1024 (ST says 2048)");
  const a = await d.read(0x08000000, d.layout.size);
  ok(a.every((x, i) => x === stock[i]), "whole 256 KB read exactly");
  const dd = describeDump(a);
  ok(dd.kind === "keychron" && dd.pid === 0x0b10 && dd.vid === 0x3434, `dump recognised from its USB descriptor: ${dd.text}`);
  ok(usbDescriptorsIn(a).length === 1, "exactly one USB device descriptor found in the dump");
  const img = new Uint8Array(128 * 1024); for (let i = 0; i < img.length; i++) img[i] = (i * 5) & 0xff;
  await d.write(0x08000000, img);
  const er = dev.log.filter((l) => l[0] === "erase");
  ok(er.length === 5 && er[4][1] === 0x08010000 && er[4][2] === 65536, "128 KB = sectors 0-4 erased (4 x 16 KB + 64 KB), sector 5 kept");
  ok(dev.mem.subarray(0x20000).every((x, i) => x === stock[0x20000 + i]), "sector 5 (settings) untouched");
  let threw = null;
  try { await d.write(0x08000000, new Uint8Array(0x30000)); } catch (e) { threw = e; }
  ok(threw && /boundary/.test(threw.message), "a write ending inside the 128 KB sector is refused (it would wipe the rest of it)");
  threw = null;
  try { await d.write(0x08000000, new Uint8Array(0x5000)); } catch (e) { threw = e; }
  ok(threw, "a write ending inside a 16 KB sector is refused");
  await d.write(0x08000000, a);
  ok(dev.mem.every((x, i) => x === stock[i]), "the whole dump written back: 6 sectors, byte for byte");
  ok(!dev.log.some((l) => l[0] === "option-bytes-write" || l[0] === "write-unerased"), "never the option bytes, never unerased flash");
}
{
  // Option bytes listed first: the flash alternate is still found by name
  const dev = fakeDfuDevice({ vendorId: 0x0483, productId: 0xdf11, size: 256 * 1024, alts: ["@Option Bytes  /0x1FFFC000/01*016 e", F401_LAYOUT] });
  const d = new Dfu(dev); await d.open();
  ok(d.alt === 1 && dev.log.filter((l) => l[0] === "alt").every((l) => l[1] === 1), "the Internal Flash alternate is picked by its name (alt 1 here), never the option bytes");
  // No flash alternate at all
  const dev2 = fakeDfuDevice({ vendorId: 0x0483, productId: 0xdf11, alts: ["@Option Bytes  /0x1FFFC000/01*016 e"] });
  let e2 = null; try { await new Dfu(dev2).open(); } catch (e) { e2 = e; }
  ok(e2 && /internal flash/.test(e2.message) && !dev2.log.some((l) => l[0] === "alt"), "no Internal Flash alternate: refused, nothing selected");
  // Unknown layout from ST: refused before anything is read
  const dev3 = fakeStm32DfuDevice({ layout: "@Internal Flash /0x08000000/02*016Kg,01*064Kg" });
  let e3 = null; try { await new Dfu(dev3).open(); } catch (e) { e3 = e; }
  ok(e3 && /does not know/.test(e3.message) && !dev3.log.some((l) => l[0] === "read" || l[0] === "alt"), "an unknown ST layout is refused before anything is read");
  // Unknown USB ID
  const dev4 = fakeDfuDevice({ vendorId: 0x1234, productId: 0xdf11 });
  let e4 = null; try { await new Dfu(dev4).open(); } catch (e) { e4 = e; }
  ok(e4 && /not a chip recovery mode/.test(e4.message), "an unknown USB ID is refused");
  // GD32 / Geehy open with their own IDs (recognised; this program has no write flow for them yet)
  const g = new Dfu(fakeDfuDevice({ vendorId: 0x28e9, productId: 0x0189, size: 128 * 1024 })); await g.open();
  ok(/GD32/.test(g.chip.name), `GigaDevice ROM opens: ${g.chip.name}`);
  const ap = new Dfu(fakeStm32DfuDevice({ vendorId: 0x314b, productId: 0x0106, layout: "@Internal Flash /0x08000000/04*016Kg,01*064Kg,07*128Kg" })); await ap.open();
  ok(/APM32F4/.test(ap.chip.name), `Geehy ROM opens: ${ap.chip.name}`);
}
console.log(fails ? `${fails} FAILED` : "all ok");
process.exit(fails ? 1 : 0);
