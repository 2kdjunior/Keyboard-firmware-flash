// The recovery-mode (DfuSe) code against the pretend AT32F405 ROM.
// Run: node app/tests/dfu_check.mjs
import { Dfu, parseLayout, describeDump } from "../dfu.mjs";
import { fakeDfuDevice } from "../fake_dfu.mjs";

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
console.log(fails ? `${fails} FAILED` : "all ok");
process.exit(fails ? 1 : 0);
