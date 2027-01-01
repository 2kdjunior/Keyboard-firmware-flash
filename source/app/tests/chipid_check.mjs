// Chip fingerprint (app/chipid.mjs): small fake images for each chip family
// and container, the real MadLions stock file, the bundled Soul builds, and
// (when present on this machine) other makers' files from the research.
// Also the send guard (nothing forbidden ever goes to a Razer keyboard).
// Run: node app/tests/chipid_check.mjs [stock-105c.bin] [atk fake stock]
import { fingerprint, chipLines, randomShare } from "../chipid.mjs";
import { checkFirmwareFile } from "../fwcheck.mjs";
import { forbiddenCommand } from "../devices.mjs";
import { installSendGuard, installUsbSendGuard } from "../sendguard.mjs";
import fs from "node:fs";

let fails = 0;
const ok = (c, m) => { console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) fails++; };
const le = (n) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
const put32 = (a, o, v) => a.set(le(v >>> 0), o);
const show = (r) => `${r.arch} / ${r.family} / ${r.vendor || "-"} @ ${r.base != null ? "0x" + r.base.toString(16) : "-"}`;

// An ARM image linked at base: vector table, handlers on "push {r4, lr}",
// then the given constants in a literal pool and the given strings
function arm(base, consts = [], { len = 0x2000, strings = [], sp = 0x20008000, at = 0 } = {}) {
  const a = new Uint8Array(len);
  for (let i = 0x200; i < len; i += 2) { a[i] = 0x00; a[i + 1] = 0xbf; }          // nop filler
  const h = (base + 0x201) >>> 0, reset = (base + 0x211) >>> 0;
  put32(a, at, sp); put32(a, at + 4, reset);
  for (let i = 2; i < 64; i++) if (i < 7 || i > 10) put32(a, at + i * 4, i === 13 ? 0 : h);
  a.set([0x10, 0xb5], at + 0x200); a.set([0x10, 0xb5], at + 0x210);              // push {r4, lr}
  consts.forEach((c, i) => put32(a, at + 0x400 + i * 4, c));
  let o = at + 0x800;
  for (const s of strings) { a.set(new TextEncoder().encode(s), o); o += s.length + 4; }
  return a;
}
// A RISC-V image: "j" at 0, WCH-style nop table, then LUI/ADDI pairs for the constants
function riscv(consts, { len = 0x2000, nops = true, hpmTag = false } = {}) {
  const a = new Uint8Array(len);
  put32(a, 0, 0x0000006f | (0x100 << 20));                                       // j +0x100 (imm bits roughly)
  if (nops) for (let i = 4; i < 0x100; i += 4) put32(a, i, 0x00000013);
  if (hpmTag) put32(a, 0x400, 0xfcf90001);
  let o = 0x1100;
  for (const c of consts) {
    const hi = ((c + 0x800) & 0xfffff000) >>> 0, lo = (c - hi) << 20 >> 20;
    put32(a, o, hi | (10 << 7) | 0x37);                                           // lui a0, hi
    put32(a, o + 4, ((lo & 0xfff) << 20) | (10 << 15) | (10 << 7) | 0x13);        // addi a0, a0, lo
    o += 8;
  }
  for (let i = 0; i < 12; i++) { a.set([0x82, 0x80], o); o += 2; }               // ret
  return a;
}

const F1 = [0x40021000, 0x40022000, 0x40010800, 0x40010c00, 0x40012400, 0x40005c00, 0x40010400];
const F4 = [0x40023800, 0x40023c00, 0x40020000, 0x40020800, 0x40012000, 0x40012300, 0x40040000, 0x40026400, 0x40013c00];

// --- Architectures and families -------------------------------------------------
{
  const r = fingerprint(arm(0x08000000, F1));
  ok(r.arch === "arm" && r.family === "stf1" && r.base === 0x08000000 && r.bootloaderKB === 0, `STM32F1 map, no bootloader: ${show(r)}`);
  const g = fingerprint(arm(0x08000000, F1, { strings: ["rcu_periph_clock_enable", "GD32F30x"] }));
  ok(g.family === "stf1" && g.vendor === "GigaDevice" && /GigaDevice/.test(g.familyText), `STM32F1 map + GD32 names: ${show(g)}`);
}
{
  const r = fingerprint(arm(0x08020000, F4));
  ok(r.family === "stf4" && r.base === 0x08020000 && r.bootloaderKB === 128 && /AT32F405/.test(r.familyText) && /second signal/.test(r.familyText),
    `STM32F4 map with nothing else: "STM32F4-like or AT32F405, needs a second signal" (${show(r)})`);
  const at = fingerprint(arm(0x08010000, [...F4, 0x1ffff7e0, 0x1ffff7e8]));
  ok(at.family === "stf4" && at.vendor === "Artery" && /AT32F405/.test(at.familyText) && at.bootloaderKB === 64, `AT32F405: F4 map + chip ID at 0x1FFFF7E0 -> Artery (${show(at)})`);
  const usd = fingerprint(arm(0x08005200, [...F4, 0x40023c1c]));
  ok(usd.vendor === "Artery" && usd.base === 0x08005200, `AT32: Artery user-data register, RongYuan base (${show(usd)})`);
  const apm = fingerprint(arm(0x08020000, [...F4, 0x1fff7a10], { strings: ["APM32F4xx", "rcm_"] }));
  ok(apm.family === "stf4" && apm.vendor === "Geehy" && !/AT32F405/.test(apm.familyText), `APM32F4: F4 map + ST-style ID + Geehy names (${show(apm)})`);
  const st = fingerprint(arm(0x08000000, [...F4, 0x1fff7a10, 0x08192a3b]));
  ok(st.vendor === null && /not an Artery/.test(st.familyText) && st.secondSignals.length === 2, `STM32F4: ST-style ID and option keys -> not an Artery (${show(st)})`);
}
{
  const r = fingerprint(arm(0x00000000, [0x40000100, 0x40000200, 0x400c0000, 0x40004000, 0x40004040]));
  ok(r.family === "nuvoton" && r.base === 0 && r.vendor === "Nuvoton", `Nuvoton NuMicro (M480 map): ${show(r)}`);
  const o = fingerprint(arm(0x00000000, [0x50000100, 0x50000200, 0x5000c000, 0x50004000]));
  ok(o.family === "nuvotonOld", `Nuvoton NUC123 (old map): ${show(o)}`);
}
{
  const r = fingerprint(arm(0x00000000, [0x40060000, 0x40062000, 0x4005c000, 0x40044000, 0x4001f000], { strings: ["SN32F2"] }));
  ok(r.family === "sonix" && r.vendor === "Sonix", `Sonix SN32: ${show(r)}`);
}
{
  const r = fingerprint(arm(0x00026000, [0x4001e000, 0x40027000, 0x40002000, 0x40006000, 0x40007000, 0x4000b000, 0x10001208]));
  ok(r.family === "nrf52" && r.base === 0x26000, `Nordic nRF52 behind a SoftDevice (0x26000): ${show(r)}`);
}
{
  const r = fingerprint(arm(0x00010000, [0x40094000, 0x50038000, 0x4009f000, 0x40086000], { sp: 0x20030000 }));
  ok(r.family === "lpc55" && r.base === 0x10000 && r.bootloaderKB === 64, `NXP LPC55 (DrunkDeer A75 Ultra layout): ${show(r)}`);
}
{
  // RP2040: 252 bytes of boot2, its CRC-32/MPEG-2, then a vector table at 0x100 in XIP flash
  const img = arm(0x10000100, [0x4000c000, 0x40014000, 0x4001c000, 0xd0000000, 0x50110000], { at: 0x100, len: 0x3000, sp: 0x20042000 });
  for (let i = 0; i < 252; i++) img[i] = (i * 13) & 0xff;
  let c = 0xffffffff;
  for (const x of img.subarray(0, 252)) { c ^= x << 24; for (let k = 0; k < 8; k++) c = c & 0x80000000 ? ((c << 1) ^ 0x04c11db7) >>> 0 : (c << 1) >>> 0; }
  put32(img, 252, c);
  const r = fingerprint(img);
  ok(r.rp2040 && r.family === "rp2040" && r.base === 0x10000000 && /RP2040/.test(r.archText), `RP2040 (boot2 + CRC): ${show(r)}`);
}
{
  const r = fingerprint(riscv([0x40023400, 0xe000f000, 0xe000e100, 0x40021000, 0x40022000, 0x40010800]));
  ok(r.arch === "riscv" && r.family === "ch32v" && r.vendor === "WCH" && /WCH-style/.test(r.archText), `WCH CH32V (RISC-V, LUI/ADDI constants): ${show(r)}`);
  const h = fingerprint(riscv([0xf4000000, 0xf4040000, 0xf00d0000, 0xf300c000, 0xf3040000], { nops: false, hpmTag: true }));
  ok(h.arch === "riscv" && h.family === "hpm" && /HPMicro/.test(h.archText), `HPMicro HPM (RISC-V, boot header tag): ${show(h)}`);
  const v = fingerprint(riscv([0xd2000000, 0xd1000000, 0x40021000, 0x40022000, 0x40010800], { nops: false }));
  ok(v.arch === "riscv" && v.family === "gd32vf", `GD32VF103 (RISC-V, ECLIC): ${show(v)}`);
}
{
  const a = new Uint8Array(0x2000);
  a.set([0x02, 0x01, 0x00]); a.set([0x02, 0x10, 0x00], 0x03); a.set([0x02, 0x11, 0x00], 0x0b); a.set([0x32], 0x13); a.set([0x02, 0x12, 0x00], 0x1b);
  const r = fingerprint(a);
  ok(r.arch === "8051" && /8051/.test(r.archText), `8051 (LJMP at 0, interrupt jumps): ${show(r)}`);
}
{
  let x = 0x12345678;
  const a = new Uint8Array(0x10000).map(() => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return x & 0xff; });
  const r = fingerprint(a, { name: "usb_hid_app_v1.0.0_F8E5DC18.enc" });
  ok(r.arch === "encrypted" && r.family === null && randomShare(a) > 0.9, `encrypted .enc (random bytes): ${show(r)}`);
  // A plain header in front of encrypted data is still encrypted
  const m = new Uint8Array(0x450 + a.length); m.fill(0x44, 0, 0x450); m.set(a, 0x450);
  const r2 = fingerprint(m, { name: "MADE68.mg" });
  ok(r2.arch === "encrypted" && /MelGeek/.test(r2.wrapper), `MelGeek-style .mg (plain header + encrypted body): ${show(r2)}`);
}

// --- Containers ------------------------------------------------------------------
const f4img = arm(0x08010000, [...F4, 0x1ffff7e0]);
{
  // UF2: 256-byte payloads, family ID flag 0x2000
  const blocks = [];
  for (let o = 0, n = 0; o < f4img.length; o += 256, n++) {
    const b = new Uint8Array(512);
    put32(b, 0, 0x0a324655); put32(b, 4, 0x9e5d5157); put32(b, 8, 0x2000); put32(b, 12, 0x08010000 + o); put32(b, 16, 256);
    put32(b, 20, n); put32(b, 24, f4img.length / 256); put32(b, 28, 0x57755a57); b.set(f4img.subarray(o, o + 256), 32); put32(b, 508, 0x0ab16f30);
    blocks.push(b);
  }
  const u = new Uint8Array(blocks.length * 512); blocks.forEach((b, i) => u.set(b, i * 512));
  const r = fingerprint(u, { name: "PULSAR.uf2" });
  ok(/UF2/.test(r.wrapper) && r.base === 0x08010000 && r.uf2Family?.name === "STM32F401" && r.vendor === "Artery", `UF2 unwrapped (family STM32F401, image AT32-like): ${show(r)}`);
}
{
  // DfuSe: prefix, one target, one element at 0x08010000, suffix
  const el = new Uint8Array(8 + f4img.length); put32(el, 0, 0x08010000); put32(el, 4, f4img.length); el.set(f4img, 8);
  const tg = new Uint8Array(274); tg.set(new TextEncoder().encode("Target")); put32(tg, 266, el.length); put32(tg, 270, 1);
  const pre = new Uint8Array(11); pre.set(new TextEncoder().encode("DfuSe")); pre[5] = 1; pre[10] = 1;
  const d = new Uint8Array(11 + 274 + el.length + 16); d.set(pre); d.set(tg, 11); d.set(el, 285);
  const r = fingerprint(d, { name: "fw.dfu" });
  ok(/DfuSe/.test(r.wrapper) && r.base === 0x08010000 && r.family === "stf4", `DfuSe unwrapped: ${show(r)}`);
}
{
  const lines = [":020000040801F1"];
  for (let o = 0; o < f4img.length; o += 16) {
    const rec = [16, (o >> 8) & 255, o & 255, 0, ...f4img.subarray(o, o + 16)];
    const sum = (256 - (rec.reduce((s, x) => s + x, 0) & 255)) & 255;
    lines.push(":" + [...rec, sum].map((x) => x.toString(16).toUpperCase().padStart(2, "0")).join(""));
  }
  lines.push(":00000001FF");
  const r = fingerprint(new TextEncoder().encode(lines.join("\r\n")), { name: "fw.hex" });
  ok(r.wrapper === "Intel HEX" && r.base === 0x08010000 && r.vendor === "Artery", `Intel HEX unwrapped: ${show(r)}`);
}
{
  // ELF32 with one PT_LOAD at 0x08000000
  const img = arm(0x08000000, F1);
  const e = new Uint8Array(52 + 32 + img.length);
  e.set([0x7f, 0x45, 0x4c, 0x46, 1, 1, 1]); e.set([2, 0, 0x28, 0], 16); put32(e, 28, 52); e.set([52, 0, 32, 0, 1, 0], 40);
  put32(e, 52, 1); put32(e, 56, 84); put32(e, 60, 0x08000000); put32(e, 64, 0x08000000); put32(e, 68, img.length); put32(e, 72, img.length);
  e.set(img, 84);
  const r = fingerprint(e, { name: "soul.elf" });
  ok(/ELF/.test(r.wrapper) && r.base === 0x08000000 && r.family === "stf1", `ELF unwrapped: ${show(r)}`);
}
{
  // MadLions/ATK updater header: IDs, version, length (big-endian), image, check number
  const img = arm(0x08020000, [...F4, 0x1fff7a10]);
  let sum = 0; for (const x of img) sum = (sum + x) >>> 0;
  const f = new Uint8Array(14 + img.length + 4); const dv = new DataView(f.buffer);
  dv.setUint16(0, 0x373b); dv.setUint16(2, 0x10a7); dv.setUint16(4, 0x373b); dv.setUint16(6, 0x204e); f[8] = 1; f[9] = 3; dv.setUint32(10, img.length);
  f.set(img, 14); dv.setUint32(14 + img.length, (0x55555555 - sum) >>> 0);
  const r = fingerprint(f, { name: "mad68r.bin" });
  ok(/MadLions/.test(r.wrapper) && /373B:10A7/.test(r.wrapper) && r.base === 0x08020000 && r.family === "stf4" && /not an Artery/.test(r.familyText), `MadLions updater file unwrapped: ${show(r)}`);
}
{
  const f = new Uint8Array(0x5200 + 0x2000).fill(0xff);
  f.set(new TextEncoder().encode("AT32F405 8KMKB"), 0x5000);
  f.set(arm(0x08005200, [...F4, 0x1ffff7e0]), 0x5200);
  const r = fingerprint(f, { name: "x65he.bin" });
  ok(/RongYuan/.test(r.wrapper) && r.base === 0x08005200 && r.vendor === "Artery", `RongYuan image unwrapped: ${show(r)}`);
}
{
  const f = new Uint8Array(0x8000 + 0x2000).fill(0xff);
  f.set(arm(0x08010000, [...F4, 0x1fff7a10], { strings: ["Geehy"] }), 0x8000);
  const r = fingerprint(f, { name: "firmware.bin" });
  ok(/Bytech/.test(r.wrapper) && r.base === 0x08010000 && r.vendor === "Geehy", `Bytech image (file at 0x08008000): ${show(r)}`);
}
{
  // An updater .exe with the image somewhere inside it, and a USB device descriptor with Artery's ID
  const img = arm(0x08005000, [...F4, 0x1ffff7e0]);
  img.set([0x12, 0x01, 0x00, 0x02, 0x00, 0x00, 0x00, 0x40, 0x3c, 0x2e, 0x11, 0xdf, 0x00, 0x02, 0x01, 0x02, 0x03, 0x01], 0x1000);
  const exe = new Uint8Array(0x40000);
  exe.set([0x4d, 0x5a]);
  for (let i = 2; i < exe.length; i++) exe[i] = (i * 31 + (i >> 7)) & 0x3f;
  exe.set(img, 0x391e8);
  const r = fingerprint(exe, { name: "Titan68Turbo_Updater.exe" });
  ok(/Windows program/.test(r.wrapper) && r.offset === 0x391e8 && r.base === 0x08005000 && r.vendor === "Artery" && r.notes.some((n) => /offset 0x391E8/.test(n)),
    `image found inside an updater .exe: ${show(r)}`);
  ok(r.usb.some((d) => d.vid === 0x2e3c && d.pid === 0xdf11 && d.owner === "Artery"), "USB device descriptor inside the program: 2E3C:DF11 (Artery's USB ID)");
  ok(chipLines(r).some((l) => /2E3C:DF11 \(Artery, a chip maker's USB ID\)/.test(l)), "the chip-check lines name it in plain words");
}
{
  // UTF-16 USB strings and SDK names
  const img = arm(0x08000000, F4, { strings: ["G\0i\0g\0a\0D\0e\0v\0i\0c\0e\0", "tusb_init"] });
  const r = fingerprint(img);
  ok(r.strings.usbText.includes("GigaDevice") && r.strings.stacks.includes("TinyUSB") && r.vendor === "GigaDevice", `UTF-16 "GigaDevice" and TinyUSB found: ${show(r)}`);
}

// --- Round 3 markers (armids): SparkLink app file, W669 header, Nations N32H4 ------------
{
  // SparkLink (XSYD) app file around a RISC-V HPM program: magic, board ID, header length, payload length, CRC-32
  const crc = (b) => { let c = 0xffffffff; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return (c ^ 0xffffffff) >>> 0; };
  const pay = riscv([0xf4000000, 0xf4040000, 0xf00d0000, 0xf300c000, 0xf3040000], { nops: false, len: 0x3000 });
  const f = new Uint8Array(0x1000 + pay.length);
  put32(f, 0, 0xbeaf5aa5); put32(f, 4, 0x0030000a); put32(f, 8, 0x1000); put32(f, 12, pay.length); put32(f, 16, crc(pay)); f.set(pay, 0x1000);
  const r = fingerprint(f, { name: "XS117_C048P010_AE64Pro_App_v0.1.0.0_20260930a.bin" });
  ok(/SparkLink/.test(r.wrapper) && r.container?.boardId === 0x0030000a && r.container.crcOk && r.arch === "riscv" && r.family === "hpm" && r.platform?.id === "XS117",
    `SparkLink app file unwrapped, CRC checked, XS117 named HPMicro: ${show(r)}`);
  const bad = f.slice(); bad[0x1800] ^= 0xff;
  const rb = fingerprint(bad, { name: "x.bin" });
  ok(rb.container && !rb.container.crcOk && /DOES NOT MATCH/.test(rb.wrapper), "SparkLink file with one byte changed: the check number no longer matches");
  const old = new Uint8Array(0x2000); old.set([0x01, 0x0d, 0x03, 0x01, 0x5a, 0x5a, 0xa5, 0xa5]);
  ok(/older header/.test(fingerprint(old, { name: "XS117_YING75_App_v1.0.2_20250423b.bin" }).wrapper), "older SparkLink header (WLMOUSE Ying75 style) is named");
  ok(fingerprint(arm(0x08000000, F1), { name: "XS125_C048P007_SU75Ultra_App_v0.0.6.0.bin" }).platform?.id === "XS125", "XS125 named from the file name");
}
{
  // W669: app at 0x08004000, header at 0x08010000 -> info block with "W669,..." and magic 0x5AA5FFFF at +0x50
  const img = arm(0x08004000, [...F4, 0x1ffff7e0], { len: 0x10000 });
  put32(img, 0xc000, 0x5aa57733); put32(img, 0xc004, 0x0801fe00 - 0x10000);
  const info = 0x0801fe00 - 0x10000 - 0x08004000;
  img.set(new TextEncoder().encode("W669,01,KB,SI,SI2828HEARGB,V3.14.30"), info); put32(img, info + 0x50, 0x5aa5ffff);
  const r = fingerprint(img, { name: "win68he.bin" });
  ok(r.vendor === "Artery" && r.base === 0x08004000 && r.bootloaderKB === 16 && r.markers.some((m) => m.kind === "w669" && /SI2828HEARGB/.test(m.id)) && r.notes.some((n) => /W669/.test(n)),
    `W669 app (AULA WIN 68 HE standard): AT32 behind a 16 KB bootloader, W669 header found: ${show(r)}`);
  const plain = fingerprint(arm(0x08004000, [...F4, 0x1ffff7e0], { len: 0x10000 }));
  ok(!plain.markers.length, "no W669 marker without the header");
}
{
  // Nations N32H48x (Magger60 HE / MCHOSE ARM layout): app at 0x08008000, GPIO at 0x4002C000.., ADC 0x4002B000,
  // DWC2 USB at 0x40040000, STM32F1-style RCC/FLASH; USB descriptor 19F5:FB49 and the app-ID block at 0x08028000
  const N = [0x40021000, 0x40022004, 0x4002c000, 0x4002c400, 0x4002c800, 0x4002d400, 0x4002b000, 0x4002b400, 0x40040000, 0x40020000, 0x40010800];
  const img = arm(0x08008000, N, { len: 0x20010, sp: 0x20028000 });
  img.set([0x12, 0x01, 0x00, 0x02, 0x00, 0x00, 0x00, 0x40, 0xf5, 0x19, 0x49, 0xfb, 0x00, 0x01, 0x01, 0x02, 0x03, 0x01], 0x1000);
  put32(img, 0x20000, 0xfb4919f5);
  const r = fingerprint(img, { name: "Magger60HE.bin" });
  ok(r.family === "nationsH4" && r.vendor === "Nations" && r.base === 0x08008000 && r.bootloaderKB === 32 && r.markers.some((m) => m.kind === "cizhou"),
    `Nations N32H4 ("Cizhou" app-ID block, 32 KB bootloader): ${show(r)}; ${r.familyText}`);
  // the same app-ID word without a matching USB descriptor is not taken as a marker
  const lone = arm(0x08008000, F1, { len: 0x20010 }); put32(lone, 0x20000, 0xfb4919f5);
  const rl = fingerprint(lone);
  ok(rl.family === "stf1" && !rl.markers.length, `STM32F1 map stays STM32F1, no app-ID marker without its USB ID: ${show(rl)}`);
}

// --- Hooked into the firmware-file check -------------------------------------------
{
  const r = checkFirmwareFile(riscv([0x40023400, 0xe000f000, 0x40021000, 0x40022000]), "Halo65HE.bin");
  ok(r.level === "research" && /RISC-V/.test(r.verdict) && /port/.test(r.verdict) && r.lines.some((l) => /^Chip check/.test(l)), `file check names a RISC-V file: ${r.verdict}`);
  const s = checkFirmwareFile(arm(0x00010000, [0x40094000, 0x50038000, 0x4009f000, 0x40086000], { sp: 0x20030000 }), "A75Ultra.bin");
  ok(s.level === "no" && /NXP LPC55/.test(s.verdict) && !/Sonix chip \(/.test(s.verdict), `a program at address 0 that is not Sonix: ${s.verdict}`);
  const plain = checkFirmwareFile(arm(0x08000000, [...F4, 0x1fff7a10]), "x.bin");
  ok(plain.chip && plain.lines.filter((l) => /^Program starts at|^Linked at/.test(l)).length === 1, "no repeated start address when both checks agree");
}

// --- Real files ------------------------------------------------------------------------
const real = (path, test, what) => {
  if (!fs.existsSync(path)) { console.log(`skip ${what} (${path} not here)`); return; }
  const r = fingerprint(new Uint8Array(fs.readFileSync(path)), { name: path });
  ok(test(r), `${what}: ${show(r)}; ${r.familyText || r.archText}`);
};
const stock = process.argv[2] || "/home/claude/stock/stock-105c.bin";
real(stock, (r) => r.arch === "arm" && r.base === 0x08020000 && r.bootloaderKB === 128 && r.family === "stf4" && r.vendor !== "Artery" && /not an Artery/.test(r.familyText) && r.usb.some((d) => d.vid === 0x373b && d.pid === 0x105c),
  "MadLions MAD68 HE Limited stock (APM32F405): STM32F4-like with ST-style ID, at 0x08020000");
real(process.argv[3] || "/tmp/atk68v2pro-fake-stock.bin", (r) => r.family === "stf4" && r.base === 0x08020000 && /373B:1048/.test(r.wrapper), "ATK68 V2 Pro (fake stock, same controller)");
const fwdir = new URL("../firmware/", import.meta.url).pathname;
real(fwdir + "Soul68HE-v2.19.bin", (r) => r.family === "stf4" && r.base === 0x08020000 && r.vendor !== "Artery" && r.usb.some((d) => d.vid === 0x1209), "bundled Soul 68 HE (APM32F405 build)");
real(fwdir + "soul-at32/Soul-AT32-v1.22.0.bin", (r) => r.vendor === "Artery" && r.base === 0x08000000, "bundled Soul AT32 (AT32F405, whole flash)");
real(fwdir + "soul-at32/Soul-AT32-ML2-v1.22.0.bin", (r) => r.vendor === "Artery" && r.base === 0x08010000, "bundled Soul AT32 for MadLions V2 (behind a 64 KB bootloader)");
real(fwdir + "soul-at32/Soul-AT32-RY-v1.22.0.bin", (r) => r.vendor === "Artery" && r.base === 0x08005200 && /RongYuan/.test(r.wrapper), "bundled Soul AT32 for RongYuan (\"8KMKB\" header)");
// Research downloads (only on the research machine; never shipped)
const R = "/tmp/research";
real(`${R}/nd/dl-a60/x/Air60HE_APP_V120_20260127_CSDF80BC9D.bin`, (r) => r.vendor === "Artery" && r.base === 0x08005000, "NuPhy Air60 HE stock: AT32 behind NuPhy's 20 KB bootloader");
real(`${R}/nd/dl-h65/x/Halo65HE_V119_20250814_CSDBEEAD31.bin`, (r) => r.arch === "riscv" && r.family === "ch32v", "NuPhy Halo65 HE stock: RISC-V, WCH CH32V");
real(`${R}/oth/dd-x/DrunkdeerUpdaterV2.3.4/A75_ultra/A75Ultra.bin`, (r) => r.family === "lpc55" && r.base === 0x10000 && r.usb.some((d) => d.pid === 0x2387), "DrunkDeer A75 Ultra: NXP LPC55 at 0x10000");
real("/tmp/mg68/DRIVER_MADE68PRO_FW_1.8.4_HW_1.0.1_20260610101328.mg", (r) => r.arch === "riscv" && r.family === "hpm", "MelGeek MADE68 Pro .mg: the readable second half is RISC-V code with HPMicro-range addresses (not an ARM Nuvoton)");
real(`${R}/oth/dd-x/DrunkdeerUpdaterV2.3.4/G75_ANSI/usb_hid_app_v1.0.0_F8E5DC18.enc`, (r) => r.arch === "encrypted", "DrunkDeer G75 .enc: encrypted");
// Round 3 (armids) public downloads, research machine only
real("/tmp/armids-dl/4/repo/firmware/XS117_C048P010_AE64Pro_App_v0.1.0.0_20260930a.bin", (r) => r.container?.crcOk && r.container.boardId === 0x0030000a && r.arch === "riscv" && r.family === "hpm" && r.usb.some((d) => d.vid === 0x1ca6 && d.pid === 0x300a),
  "Everglide AE64 Pro stock (SparkLink XS117): HPMicro RISC-V inside a SparkLink app file");
real("/tmp/armids-dl/8/repo/webui/public/win68he-0.9.0.bin", (r) => r.vendor === "Artery" && r.base === 0x08004000 && r.markers.some((m) => m.kind === "w669"),
  "Mirage 68 open firmware for the AULA WIN 68 HE (W669): AT32 at 0x08004000 with the W669 header");

// --- Send guard ---------------------------------------------------------------------------
{
  ok(forbiddenCommand(0x1532, 0x00, new Uint8Array([0x00, 0xff, 0x00, 0x00, 0x00, 0x02, 0x10, 0x83]))?.bytes, "Razer bootloader read 0x10/0x83 is named as forbidden");
  ok(forbiddenCommand(0x1532, 0x00, new Uint8Array(90))?.all, "any report to a Razer keyboard is refused");
  ok(forbiddenCommand(0x373b, 0x00, new Uint8Array([0x10, 0x83])) === null && forbiddenCommand(0x3151, 0x05, new Uint8Array(64)) === null, "MadLions and RongYuan reports are not affected");
  const sent = [];
  class FakeHID { constructor(v) { this.vendorId = v; } sendReport(id, d) { sent.push([this.vendorId, id]); return Promise.resolve(); } sendFeatureReport(id, d) { sent.push([this.vendorId, id, "f"]); return Promise.resolve(); } }
  ok(installSendGuard(FakeHID.prototype) && !installSendGuard(FakeHID.prototype), "send guard installs once");
  let refused = 0;
  await new FakeHID(0x1532).sendFeatureReport(0, new Uint8Array([0, 0, 0, 0, 0, 2, 0x10, 0x83])).catch((e) => { if (/Not sent/.test(e.message)) refused++; });
  await new FakeHID(0x1532).sendReport(0, new Uint8Array(8)).catch(() => refused++);
  await new FakeHID(0x373b).sendReport(0, new Uint8Array([0x10, 0x83]));
  ok(refused === 2 && sent.length === 1 && sent[0][0] === 0x373b, "the guard stops both Razer reports and lets the MadLions one through");
  const usbSent = [];
  class FakeUSB {
    constructor(v) { this.vendorId = v; }
    controlTransferOut(setup, data) { usbSent.push([this.vendorId, "ctrl", data]); return Promise.resolve({ status: "ok" }); }
    transferOut(ep, data) { usbSent.push([this.vendorId, "bulk", data]); return Promise.resolve({ status: "ok" }); }
  }
  ok(installUsbSendGuard(FakeUSB.prototype) && !installUsbSendGuard(FakeUSB.prototype), "USB send guard installs once");
  let usbRefused = 0;
  await new FakeUSB(0x1532).controlTransferOut({ requestType: "class", recipient: "interface", request: 9, value: 0, index: 3 }, new Uint8Array(8)).catch(() => usbRefused++);
  await new FakeUSB(0x1532).transferOut(1, new Uint8Array(8)).catch(() => usbRefused++);
  await new FakeUSB(0x373b).transferOut(1, new Uint8Array(8));
  ok(usbRefused === 2 && usbSent.length === 1 && usbSent[0][0] === 0x373b, "the USB guard stops Razer transfers and lets a MadLions transfer through");
}
{
  const bad = new TextEncoder().encode(":100000000102030405060708090A0B0C0D0E0F1000\n:00000001FF\n");
  const good = (() => {
    const rec = [16, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
    const sum = (256 - (rec.reduce((s, x) => s + x, 0) & 255)) & 255;
    return new TextEncoder().encode(":" + [...rec, sum].map((x) => x.toString(16).toUpperCase().padStart(2, "0")).join("") + "\n:00000001FF\n");
  })();
  ok(fingerprint(good).wrapper === "Intel HEX", "a HEX file with a matching checksum still unwraps");
  ok(fingerprint(bad).wrapper !== "Intel HEX" || fingerprint(bad).arch === "unknown" || !fingerprint(bad).base, "a HEX record with a wrong checksum is not taken as the program");
}

console.log(fails ? `${fails} FAILED` : "all ok");
process.exit(fails ? 1 : 0);
