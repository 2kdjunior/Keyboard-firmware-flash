// Chip fingerprint for any maker's firmware update file: which kind of chip
// the program inside was built for, without the keyboard. Read-only and only
// a hint: nothing in this program decides to write anything from it alone.
//
// What it does (docs/research/any-keyboard/universal-route.md, 1.2 and 1.3):
//  1. Unwraps the containers it knows: UF2, DfuSe, Intel HEX, ELF, the
//     MadLions/ATK updater header, RongYuan "AT32F405 8KMKB", the Bytech
//     layout, SteelSeries' Gen 1 container; anything else (an updater .exe,
//     a zip-less blob) is searched for an embedded ARM vector table.
//  2. Architecture: ARM Cortex-M (vector table), RP2040 (boot2 + CRC),
//     RISC-V (a jump at offset 0, WCH/HPM markers), 8051 (LJMP at 0), or
//     encrypted/packed (about 8 bits per byte and nothing readable).
//  3. Link address from the vector table, and so the maker's bootloader size.
//  4. Chip family by counting the peripheral addresses the code uses
//     (literal pools and MOVW/MOVT pairs on ARM, LUI/ADDI pairs on RISC-V)
//     against each family's memory map.
//  5. SDK and USB strings, and USB device descriptors built into the
//     program (their vendor ID often names the chip maker).
//
// Addresses marked [guess] come from the research notes, not from a datasheet.

const le32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
const le16 = (b, i) => b[i] | (b[i + 1] << 8);
const be32 = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
export const hex8 = (v) => "0x" + (v >>> 0).toString(16).toUpperCase().padStart(8, "0");
const hex4 = (v) => v.toString(16).toUpperCase().padStart(4, "0");

// --- Memory maps -------------------------------------------------------------
// [start, size, label]: a hit is any constant inside [start, start + size).
// Each family scores the number of distinct labels hit. Addresses two
// families share are left out of both (or kept only where the other family
// can't be the answer, e.g. RISC-V-only maps).
export const FAMILIES = {
  stf1: {
    arch: "arm", short: "STM32F1-style chip",
    text: "an STM32F1-style chip (ST STM32F1, GigaDevice GD32F1/F3, Geehy APM32F1/E1, WCH CH32F1, Artery AT32F403A/F413/F415 and other copies)",
    anchors: [[0x40021000, 0x400, "RCC"], [0x40022000, 0x400, "FLASH"], [0x40010800, 0x400, "GPIOA"], [0x40010c00, 0x400, "GPIOB"],
      [0x40011400, 0x400, "GPIOD"], [0x40012400, 0x400, "ADC1"], [0x40005c00, 0x400, "USB"], [0x40006000, 0x400, "USB RAM"], [0x40010400, 0x400, "EXTI"],
      [0x1ffff7e0, 0x20, "ID area"]],
  },
  stf4: {
    arch: "arm", short: "STM32F4-style chip",
    text: "an STM32F4-style chip",
    anchors: [[0x40023800, 0x400, "RCC"], [0x40023c00, 0x40, "FLASH"], [0x40020000, 0x400, "GPIOA"], [0x40020800, 0x400, "GPIOC"],
      [0x40020c00, 0x400, "GPIOD"], [0x40012000, 0x100, "ADC1"], [0x40012300, 0x100, "ADC common"], [0x40040000, 0x1000, "USB high speed"],
      [0x40026000, 0x400, "DMA1"], [0x40026400, 0x400, "DMA2"], [0x40013c00, 0x400, "EXTI"]],
  },
  stf0: {
    arch: "arm", short: "STM32F0/F3/L4/G4-style chip",
    text: "an STM32F0/F3/L4/G4-style chip (also many Cortex-M0 copies such as HK32F0)",
    anchors: [[0x48000000, 0x400, "GPIOA"], [0x48000400, 0x400, "GPIOB"], [0x48000800, 0x400, "GPIOC"], [0x48001400, 0x400, "GPIOF"]],
  },
  nuvoton: {
    arch: "arm", short: "Nuvoton NuMicro chip",
    text: "a Nuvoton NuMicro chip (M031 / M480 / M2351 style map)",
    anchors: [[0x40000100, 0x10, "register lock"], [0x40000200, 0x100, "CLK"], [0x400c0000, 0x1000, "USBD"], [0x40004000, 0x40, "PA"], [0x40004040, 0x40, "PB"]],
  },
  nuvotonOld: {
    arch: "arm", short: "Nuvoton NuMicro chip (older)",
    text: "an older Nuvoton NuMicro chip (NUC123 / NUC126 / NUC029 / M051 style map)",
    anchors: [[0x50000100, 0x10, "register lock"], [0x50000200, 0x100, "CLK"], [0x5000c000, 0x100, "FMC"], [0x50004000, 0x200, "GPIO"]],
  },
  sonix: {
    arch: "arm", short: "Sonix SN32 chip",
    text: "a Sonix SN32F2 / SN34F2 chip [addresses are a guess]",
    anchors: [[0x40060000, 0x100, "SYS0"], [0x40062000, 0x100, "flash"], [0x4005c000, 0x400, "USB"], [0x40044000, 0x100, "GPIO0"], [0x40046000, 0x100, "GPIO1"], [0x4001f000, 0x1000, "Hall block"]],
  },
  rp2040: {
    arch: "arm", short: "Raspberry Pi RP2040",
    text: "a Raspberry Pi RP2040",
    anchors: [[0x4000c000, 0x4000, "RESETS"], [0x40014000, 0x4000, "IO_BANK0"], [0x4001c000, 0x4000, "PADS_BANK0"], [0xd0000000, 0x200, "SIO"],
      [0x50110000, 0x1000, "USB"], [0x40024000, 0x4000, "XOSC"], [0x40008000, 0x4000, "CLOCKS"]],
  },
  nrf52: {
    arch: "arm", short: "Nordic nRF52 chip",
    text: "a Nordic nRF52 (Bluetooth / radio chip)",
    anchors: [[0x4001e000, 0x1000, "NVMC"], [0x40027000, 0x1000, "USBD"], [0x40002000, 0x1000, "UARTE0"], [0x40006000, 0x1000, "GPIOTE"],
      [0x40007000, 0x1000, "SAADC"], [0x4000b000, 0x1000, "RTC0"], [0x10001000, 0x400, "UICR"]],
  },
  lpc55: {
    arch: "arm", short: "NXP LPC55 chip",
    text: "an NXP LPC55xx chip",
    anchors: [[0x40094000, 0x1000, "USB1 high speed"], [0x50094000, 0x1000, "USB1 high speed"], [0x40038000, 0x1000, "USB PHY"], [0x50038000, 0x1000, "USB PHY"],
      [0x4009f000, 0x1000, "high-speed SPI"], [0x5009f000, 0x1000, "high-speed SPI"], [0x40086000, 0x1000, "FLEXCOMM0"], [0x50086000, 0x1000, "FLEXCOMM0"],
      [0x40013000, 0x1000, "ANACTRL"]],
  },
  ch32v: {
    arch: "riscv", short: "WCH CH32V chip",
    text: "a WCH CH32V20x/30x RISC-V chip",
    anchors: [[0x40023400, 0x400, "USB high speed"], [0xe000f000, 0x100, "SysTick (WCH)"], [0xe000e000, 0x1000, "PFIC"], [0x40021000, 0x400, "RCC"],
      [0x40022000, 0x400, "FLASH"], [0x40010800, 0x400, "GPIOA"], [0x50000000, 0x1000, "USB full speed"], [0x40023800, 0x400, "EXTEN"]],
  },
  gd32vf: {
    arch: "riscv", short: "GigaDevice GD32VF103",
    text: "a GigaDevice GD32VF103 RISC-V chip",
    anchors: [[0xd2000000, 0x1000, "ECLIC"], [0xd1000000, 0x1000, "machine timer"], [0x40021000, 0x400, "RCU"], [0x40022000, 0x400, "FMC"], [0x40010800, 0x400, "GPIOA"]],
  },
  hpm: {
    arch: "riscv", short: "HPMicro HPM chip",
    text: "an HPMicro HPM5300/6000 RISC-V chip [map is a guess]",
    anchors: [[0xf4000000, 0x10000, "SYSCTL"], [0xf4040000, 0x10000, "IOC"], [0xf00d0000, 0x10000, "GPIO"], [0xf300c000, 0x4000, "USB"], [0xf3040000, 0x10000, "XPI"],
      [0xf0000000, 0x10000, "peripheral bus"], [0xf2000000, 0x10000, "peripheral bus"]],
  },
  // Nations N32H48x (Cortex-M4F, 240 MHz, high-speed USB): STM32F1-style RCC and
  // flash controller, but GPIO and ADC blocks at addresses no ST/Artery chip
  // uses, and a DWC2 USB core at 0x40040000. Only the addresses no other
  // family here has are anchors. Source: open-magger60 (Apache-2.0)
  // port/n32h48x/*_regs.h, run on a Luminkey Magger60 HE.
  nationsH4: {
    arch: "arm", short: "Nations N32H4 chip",
    text: "a Nations N32H47x/48x chip (Cortex-M4F with high-speed USB; the Luminkey Magger60 HE / MCHOSE \"Cizhou\" platform)",
    anchors: [[0x4002c000, 0x400, "GPIOA"], [0x4002c400, 0x400, "GPIOB"], [0x4002c800, 0x400, "GPIOC"], [0x4002cc00, 0x400, "GPIOD"],
      [0x4002d000, 0x400, "GPIOE"], [0x4002d400, 0x400, "GPIOF"], [0x4002b000, 0x1000, "ADC1-4"]],
  },
};

// Vendor hints: SDK names and USB strings left in the program
const SDK = [
  ["Artery", /\bAT32F\d|at32f4|crm_periph|Artery/], ["Geehy", /APM32|apm32|rcm_|Geehy/], ["GigaDevice", /GD32|gd32|rcu_periph|GigaDevice/],
  ["ST", /STM32|stm32|STMicroelectronics|HAL_[A-Z]/], ["WCH", /CH32V|CH32F|ch32v|QingKe|WCH/], ["Nuvoton", /NuMicro|Nuvoton|NUC1\d\d|M48\dS/],
  ["HPMicro", /HPMicro|hpm_sdk|hpm_/], ["Nordic", /Nordic|nrf_|nRF52|SoftDevice/], ["Raspberry Pi", /RP2040|pico-sdk|Raspberry Pi/],
  ["NXP", /MCUXpresso|LPC55|fsl_|NXP/], ["Sonix", /SN32F|SN34F|Sonix/], ["YiChip", /YiChip|yc3121|YC3121/i], ["Sinowealth", /Sinowealth|SH68F/],
  ["Nations", /\bN32[GHL]4\d|n32[ghl]4\d|Nations Tech/],
];
const STACKS = [["TinyUSB", /tinyusb|tusb_/i], ["CherryUSB", /cherryusb|usbd_core/i], ["ChibiOS", /chibios/i], ["Zephyr", /zephyr/i], ["RT-Thread", /rt-thread|rtthread/i],
  ["FreeRTOS", /freertos/i], ["QMK", /\bqmk/i], ["Vial", /vial/i], ["libhmk", /libhmk/i], ["Soul", /SOULAT32|Soul68/], ["SEGGER RTT", /SEGGER RTT/]];
const UTF16 = ["Artery", "GigaDevice", "Geehy", "STMicroelectronics", "Nuvoton", "WCH", "Raspberry Pi", "Nordic", "NXP", "HPMicro", "Sonix"];
// USB vendor IDs that name a chip maker (universal-route.md 1.1)
export const CHIP_VIDS = {
  0x0483: "ST", 0x28e9: "GigaDevice", 0x2e3c: "Artery", 0x314b: "Geehy", 0x0416: "Nuvoton", 0x1a86: "WCH", 0x4348: "WCH", 0x0c45: "Sonix",
  0x258a: "Sinowealth", 0x04d9: "Holtek", 0x2e8a: "Raspberry Pi", 0x1915: "Nordic", 0x1fc9: "NXP", 0x34b7: "HPMicro",
};
const MAKER_VIDS = { 0x373b: "MadLions / ATK", 0x3151: "RongYuan", 0x31e3: "Wooting", 0x3434: "Keychron", 0x352d: "DrunkDeer", 0x19f5: "NuPhy",
  0x372e: "Bytech", 0x1532: "Razer", 0x1038: "SteelSeries", 0x1b1c: "Corsair", 0x046d: "Logitech", 0x05ac: "Apple (Mac mode)", 0x1209: "pid.codes (open hardware)" };

// UF2 family IDs (Microsoft uf2 families list)
const UF2_FAMILIES = {
  0xe48bff56: ["RP2040", "rp2040"], 0xe48bff59: ["RP2350 (ARM)", "rp2040"], 0xe48bff5a: ["RP2350 (RISC-V)", null], 0x5ee21072: ["STM32F1", "stf1"],
  0x57755a57: ["STM32F401", "stf4"], 0x6d0922fa: ["STM32F407", "stf4"], 0x8fb060fe: ["STM32F407VG", "stf4"], 0xada52840: ["nRF52840", "nrf52"],
  0x621e937a: ["nRF52833", "nrf52"], 0x1b57745f: ["nRF52", "nrf52"], 0x2abc77ec: ["NXP LPC55xx", "lpc55"], 0x31d228c6: ["GD32F350", "stf0"],
  0x699b62ec: ["WCH CH32V2xx/V3xx", "ch32v"], 0x68ed2b88: ["Microchip SAMD21", null], 0x55114460: ["Microchip SAMD51", null],
};

// Shannon entropy in bits per byte
export function entropy(b) {
  if (!b.length) return 0;
  const n = new Array(256).fill(0);
  for (const x of b) n[x]++;
  let h = 0;
  for (const c of n) if (c) { const p = c / b.length; h -= p * Math.log2(p); }
  return h;
}

// Share of 4 KB blocks that look random (encrypted or compressed), from 0 to 1
export function randomShare(b) {
  let n = 0, hot = 0;
  for (let o = 0; o + 4096 <= b.length && n < 512; o += 4096) {
    const blk = b.subarray(o, o + 4096);
    if (blk.every((x) => x === blk[0])) continue;
    n++;
    if (entropy(blk) > 7.9) hot++;
  }
  return n ? hot / n : entropy(b) > 7.6 ? 1 : 0;
}

// --- Containers ---------------------------------------------------------------
function parseHex(text) {
  let upper = 0;
  const parts = [];
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim();
    if (!t.startsWith(":")) continue;
    const hex = t.slice(1);
    // A damaged record is not skipped: one bad length or checksum means the
    // file is not a usable Intel HEX, the same refusal as fwcheck.mjs
    if (!hex.length || hex.length % 2 || /[^0-9A-Fa-f]/.test(hex)) return null;
    const b = hex.match(/../g).map((h) => parseInt(h, 16));
    if (b.length < 5) return null;
    const len = b[0], addr = (b[1] << 8) | b[2], type = b[3];
    if (b.length !== len + 5) return null;
    let sum = 0;
    for (const x of b) sum = (sum + x) & 255;
    if (sum !== 0) return null;
    if (type === 0) parts.push([upper + addr, b.slice(4, 4 + len)]);
    else if (type === 4 || type === 2) {
      if (len !== 2) return null;
      upper = ((b[4] << 8) | b[5]) * (type === 4 ? 0x10000 : 16);
    }
  }
  return assemble(parts);
}
// Lay [address, bytes] pieces out as one image from the lowest address; a
// piece more than 1 MB past the end of the first run is left out (option
// bytes, a second bank, a RAM loader)
function assemble(parts) {
  if (!parts.length) return null;
  parts.sort((a, b) => a[0] - b[0]);
  const start = parts[0][0];
  let end = start;
  const keep = [];
  for (const [a, d] of parts) { if (a - end > 0x100000) break; keep.push([a, d]); end = Math.max(end, a + d.length); }
  const img = new Uint8Array(end - start).fill(0xff);
  for (const [a, d] of keep) img.set(d, a - start);
  return { start, img, dropped: parts.length - keep.length };
}
function parseUf2(b) {
  const parts = [];
  let family = null;
  for (let o = 0; o + 512 <= b.length; o += 512) {
    if (le32(b, o) !== 0x0a324655 || le32(b, o + 4) !== 0x9e5d5157 || le32(b, o + 508) !== 0x0ab16f30) continue;
    const flags = le32(b, o + 8), addr = le32(b, o + 12), size = Math.min(le32(b, o + 16), 476);
    if (flags & 0x2000) family = le32(b, o + 28);
    if (!(flags & 1)) parts.push([addr, b.subarray(o + 32, o + 32 + size)]);
  }
  const a = assemble(parts);
  return a && { ...a, family };
}
function parseDfuse(b) {
  if (b.length < 11 + 274 || new TextDecoder("latin1").decode(b.subarray(0, 5)) !== "DfuSe") return null;
  const parts = [];
  let o = 11;
  for (let t = 0; t < b[10] && o + 274 <= b.length; t++) {
    const n = le32(b, o + 270);
    o += 274;
    for (let e = 0; e < n && o + 8 <= b.length; e++) {
      const addr = le32(b, o), size = le32(b, o + 4);
      parts.push([addr, b.subarray(o + 8, o + 8 + size)]);
      o += 8 + size;
    }
  }
  return assemble(parts);
}
function parseElf(b) {
  if (b.length < 52 || b[0] !== 0x7f || b[1] !== 0x45 || b[2] !== 0x4c || b[3] !== 0x46 || b[4] !== 1 || b[5] !== 1) return null;
  const machine = le16(b, 18), phoff = le32(b, 28), phentsize = le16(b, 42), phnum = le16(b, 44);
  const parts = [];
  for (let i = 0; i < phnum; i++) {
    const p = phoff + i * phentsize;
    if (p + 32 > b.length || le32(b, p) !== 1) continue;        // PT_LOAD
    const off = le32(b, p + 4), paddr = le32(b, p + 12), filesz = le32(b, p + 16);
    if (filesz && off + filesz <= b.length) parts.push([paddr, b.subarray(off, off + filesz)]);
  }
  const a = assemble(parts);
  return a && { ...a, machine: machine === 0x28 ? "arm" : machine === 0xf3 ? "riscv" : null };
}

// SparkLink / XSYD ("PlayJoy") app file, as their web updater sends it: magic
// 0xBEAF5AA5, board ID, header length (0x1000), payload length, standard
// CRC-32 of the payload, zeros to 0x1000, then the program. The keyboard's
// bootloader checks only magic, board ID and CRC (no signature). Source:
// tuk3kCS/everglide-ae64-pro-webdriver docs/firmware-research/protocol.
function crc32(b) {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) { c ^= b[i]; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; }
  return (c ^ 0xffffffff) >>> 0;
}
export function sparkLinkHeader(b) {
  if (b.length < 0x1040 || le32(b, 0) !== 0xbeaf5aa5) return null;
  const hdr = le32(b, 8), len = le32(b, 12);
  if (hdr < 0x20 || hdr > 0x10000 || len < 64 || hdr + len > b.length) return null;
  return { boardId: le32(b, 4), hdr, len, crc: le32(b, 16), crcOk: crc32(b.subarray(hdr, hdr + len)) === le32(b, 16) };
}
// SparkLink platform from the vendor's file name (XS105_..., XS117_..., ...).
// What each is: other-brands.md and armids.md (round 3).
const XS_PLATFORMS = {
  XS105: "RISC-V, WCH CH32V30x class (AULA WIN 60/68 HE PRO/MAX)",
  XS117: "RISC-V, HPMicro HPM5300 class (Everglide AE64 Pro / SU75 Pro V1, WLMOUSE Ying75)",
  XS125: "ARM Cortex-M main chip on the \"Gemini\" (shuangzixin) several-chip board (Everglide SU75 Ultra, IPI Flash75 Pro)",
  XS135: "ARM Cortex-M with RT-Thread (AJAZZ AK680 MAX)",
};
function sparkLinkPlatform(name) {
  const m = /(?:^|[\\/_ -])(XS1\d\d)_/i.exec(name || "");
  if (!m) return null;
  const id = m[1].toUpperCase();
  return { id, text: XS_PLATFORMS[id] || "a SparkLink platform this check doesn't know yet" };
}

// --- ARM vector tables --------------------------------------------------------
const inRam = (sp) => (sp >= 0x20000000 && sp <= 0x20100000) || (sp >= 0x10000000 && sp <= 0x10010000) || (sp >= 0x24000000 && sp <= 0x24080000) || (sp >= 0x30000000 && sp <= 0x30040000);
// How much offset o of b looks like a Cortex-M vector table (0 = not at all)
function vectorScore(b, o) {
  if (o + 64 > b.length) return 0;
  const sp = le32(b, o), reset = le32(b, o + 4);
  if (!inRam(sp) || (sp & 3) || !(reset & 1) || reset < 0x100) return 0;
  const near = (h) => Math.abs(h - reset) < 0x100000;
  let good = 0;
  for (let i = 2; i < 16; i++) {
    const h = le32(b, o + i * 4);
    if (i >= 7 && i <= 10) { if (h === 0) good++; continue; }   // reserved words
    if (h === 0 || ((h & 1) && near(h))) good++;
  }
  // NMI and HardFault must be real handlers
  const nmi = le32(b, o + 8), hf = le32(b, o + 12);
  if (!(nmi & 1) || !(hf & 1) || !near(nmi) || !near(hf)) return 0;
  // SVCall, DebugMon, PendSV, SysTick: startup files fill these in
  if ([11, 12, 14, 15].filter((i) => le32(b, o + i * 4) !== 0).length < 3) return 0;
  return good;          // 14 at best
}
function vectorInfo(img, base) {
  const sp = le32(img, 0), reset = le32(img, 4);
  const handlers = [];
  for (let i = 1; i < 256 && i * 4 + 4 <= img.length; i++) {
    const h = le32(img, i * 4);
    if (i >= 7 && i <= 10) continue;
    if (h === 0) continue;
    if (!(h & 1) || Math.abs(h - reset) >= 0x100000) { if (i >= 16) break; continue; }
    handlers.push(h & ~1);
  }
  let count = 16;
  while (count < 256 && count * 4 + 4 <= img.length) { const h = le32(img, count * 4); if (!(h === 0 || ((h & 1) && Math.abs(h - reset) < 0x100000))) break; count++; }
  return { sp, reset, handlers, vectors: count, base: base ?? guessBase(img, reset, handlers) };
}
const KNOWN_BASES = [0x08000000, 0x08003000, 0x08004000, 0x08005000, 0x08005200, 0x08006000, 0x08008000, 0x08009000, 0x0800a000, 0x0800c000,
  0x08010000, 0x08020000, 0x08040000, 0x00000000, 0x00001000, 0x00002000, 0x00004000, 0x00005000, 0x00008000, 0x00010000, 0x00020000,
  0x10000000, 0x10000100, 0x20000000, 0x80003000];
// Where the image sits in flash: every handler must land inside it, and at
// each handler's place there should be the start of a function (a push, a
// load, or the "b ." loop of a default handler). The candidate where most
// handlers look right wins; known layouts win ties.
function handlerLooksRight(img, off) {
  if (off < 0 || off + 4 > img.length || (off & 1)) return false;
  const hw = le16(img, off);
  return hw === 0xe7fe || (hw & 0xfe00) === 0xb400 || hw === 0xe92d || (hw & 0xf800) === 0x4800 || hw === 0xf8df || hw === 0xb672 || hw === 0xb662
    || (hw & 0xff00) === 0xbf00 || (hw & 0xff80) === 0xb080 || (hw & 0xf800) === 0x2000 || (hw & 0xffc0) === 0x4600 || hw === 0x4770 || (hw & 0xf800) === 0xf000;
}
function guessBase(img, reset, handlers) {
  const all = [...new Set([reset & ~1, ...handlers])];
  const lo = Math.min(...all), hi = Math.max(...all);
  const fits = (a) => a >= 0 && a <= lo && hi < a + img.length;
  const cands = new Set(KNOWN_BASES.filter(fits));
  for (let a = (lo & ~0xff) >>> 0, n = 0; a > hi - img.length && a >= 0 && n < 4096; a -= 0x100, n++) if (fits(a)) cands.add(a >>> 0);
  let best = null, bestScore = -1;
  for (const a of cands) {
    const sc = all.filter((h) => handlerLooksRight(img, h - a)).length * 2 + (KNOWN_BASES.includes(a) ? 1 : 0);
    if (sc > bestScore || (sc === bestScore && a > best)) { best = a; bestScore = sc; }
  }
  return best ?? ((lo & ~0x3ff) >>> 0);
}
function flashStart(addr) {
  if (addr >= 0x08000000 && addr < 0x08200000) return 0x08000000;
  if (addr < 0x00200000) return 0;
  if (addr >= 0x10000000 && addr < 0x11000000) return 0x10000000;
  if (addr >= 0x80000000 && addr < 0x81000000) return 0x80000000;
  return null;
}

// RP2040: 256-byte boot2 with a CRC-32 (MPEG-2, poly 0x04C11DB7, no reflect) of its first 252 bytes
function crc32mpeg(b) {
  let c = 0xffffffff;
  for (const x of b) { c ^= x << 24; for (let k = 0; k < 8; k++) c = c & 0x80000000 ? ((c << 1) ^ 0x04c11db7) >>> 0 : (c << 1) >>> 0; }
  return c >>> 0;
}
const isRp2040Boot2 = (img) => img.length >= 0x140 && crc32mpeg(img.subarray(0, 252)) === le32(img, 252) && vectorScore(img, 0x100) >= 10;

// --- Constants the code uses -------------------------------------------------
function armConstants(img, out) {
  for (let i = 0; i + 4 <= img.length; i += 4) out.push(le32(img, i));                // literal pools
  const movw = new Map();                                                                // Rd -> [value, offset]
  for (let i = 0; i + 4 <= img.length; i += 2) {
    const h1 = le16(img, i), h2 = le16(img, i + 2);
    const isW = (h1 & 0xfbf0) === 0xf240, isT = (h1 & 0xfbf0) === 0xf2c0;
    if ((!isW && !isT) || (h2 & 0x8000)) continue;
    const imm = ((h1 & 0xf) << 12) | (((h1 >> 10) & 1) << 11) | (((h2 >> 12) & 7) << 8) | (h2 & 0xff), rd = (h2 >> 8) & 0xf;
    if (isW) movw.set(rd, [imm, i]);
    else { const w = movw.get(rd); out.push(((imm << 16) | (w && i - w[1] <= 16 ? w[0] : 0)) >>> 0); }
  }
}
function riscvConstants(img, out) {
  for (let i = 0; i + 8 <= img.length; i += 2) {
    const a = le32(img, i);
    if ((a & 0x7f) !== 0x37) continue;                                                   // LUI
    const rd = (a >> 7) & 31, hi = (a & 0xfffff000) >>> 0;
    out.push(hi);
    const b = le32(img, i + 4);
    if ((b & 0x707f) === 0x13 && ((b >> 15) & 31) === rd) out.push((hi + (b >> 20)) >>> 0); // ADDI rd, rd, imm
    if ((b & 0x7f) === 0x03 || (b & 0x7f) === 0x23) {                                     // load / store off rd
      const rs1 = (b >> 15) & 31;
      if (rs1 === rd) out.push((hi + ((b & 0x7f) === 0x03 ? b >> 20 : ((b >> 25) << 5) | ((b >> 7) & 31))) >>> 0);
    }
  }
}
function familyScores(consts, arch) {
  const scores = {};
  for (const [key, f] of Object.entries(FAMILIES)) {
    if (arch && f.arch !== arch) continue;
    const hit = new Set();
    for (const c of consts) for (const [s, n, label] of f.anchors) if (c >= s && c < s + n) hit.add(label);
    scores[key] = { score: hit.size, of: new Set(f.anchors.map((a) => a[2])).size, hits: [...hit] };
  }
  return scores;
}

// --- Strings and USB descriptors ---------------------------------------------
function findStrings(img) {
  const t = new TextDecoder("latin1").decode(img);
  const vendors = SDK.filter(([, re]) => re.test(t)).map(([n]) => n);
  const stacks = STACKS.filter(([, re]) => re.test(t)).map(([n]) => n);
  const usbText = UTF16.filter((w) => t.includes([...w].join("\0") + "\0"));
  return { vendors, stacks, usbText };
}
function usbDescriptors(img) {
  const out = [];
  for (let i = 0; i + 18 <= img.length; i++) {
    if (img[i] !== 0x12 || img[i + 1] !== 0x01) continue;
    const bcd = le16(img, i + 2), mps = img[i + 7], nconf = img[i + 17], cls = img[i + 4];
    if (![0x0100, 0x0110, 0x0200, 0x0201, 0x0210].includes(bcd) || ![8, 16, 32, 64].includes(mps) || nconf < 1 || nconf > 3) continue;
    if (![0x00, 0x02, 0x03, 0x09, 0xef, 0xff].includes(cls)) continue;
    const vid = le16(img, i + 8), pid = le16(img, i + 10);
    if (vid === 0 || vid === 0xffff) continue;
    if (!out.some((d) => d.vid === vid && d.pid === pid)) out.push({ vid, pid, owner: CHIP_VIDS[vid] || MAKER_VIDS[vid] || null, chipMaker: !!CHIP_VIDS[vid] });
  }
  return out;
}

// Cortex-M class from the instruction mix: Thumb-1 only (M0/M0+) or Thumb-2, FPU
function cortexClass(img, from) {
  let wide = 0, bl = 0, fpu = 0, n = 0;
  const end = Math.min(img.length - 4, from + 0x20000);
  for (let i = from; i < end; i += 2) {
    const h = le16(img, i);
    n++;
    if ((h >> 11) < 0x1d) continue;
    const h2 = le16(img, i + 2);
    if ((h & 0xf800) === 0xf000 && (h2 & 0xd000) === 0xd000) bl++;
    else { wide++; if ((h & 0xee00) === 0xec00 && ((h2 >> 8) & 0xe) === 0xa) fpu++; }
    i += 2;
  }
  if (n < 200) return null;
  if (wide < (wide + bl) * 0.25 && wide < n * 0.02) return { thumb2: false, fpu: false, text: "Cortex-M0 / M0+ class (simple instruction set only)" };
  return { thumb2: true, fpu: fpu > 20, text: fpu > 20 ? "Cortex-M4F / M7 / M33 class (uses the floating-point unit)" : "Cortex-M3 / M4 class or bigger" };
}

// Code without a start table: count instructions every compiler leaves
// everywhere. ARM Thumb: "bx lr" (4770) and push/pop with lr/pc (B5xx/BDxx)
// far more often than their rare neighbours (B6xx/B7xx). RISC-V with
// compressed code: "ret" (8082) and the 32-bit "ret" (00008067).
function codeKind(img) {
  let bx = 0, push = 0, rare = 0, ret = 0, ret32 = 0;
  for (let i = 0; i + 4 <= img.length; i += 2) {
    const h = le16(img, i);
    if (h === 0x4770) bx++;
    else if (h === 0x8082) ret++;
    const top = h >> 8;
    if (top === 0xb5 || top === 0xbd) push++;
    else if (top === 0xb6 || top === 0xb7) rare++;
    if (!(i & 3) && le32(img, i) === 0x00008067) ret32++;
  }
  const kb = img.length / 1024;
  if (bx >= 8 && bx > kb / 4 && push > 6 * Math.max(1, rare)) return "arm";
  if (ret + ret32 >= 8 && ret + ret32 > kb / 4) return "riscv";
  return null;
}

// --- Main ------------------------------------------------------------------------
// bytes: the whole file; name: its file name. Returns a plain object, see the end.
export function fingerprint(bytes, { name = "" } = {}) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const notes = [];
  let img = b, base = null, wrapper = "plain file", uf2Family = null, elfArch = null, container = null;

  // 1. Containers
  const head = new TextDecoder("latin1").decode(b.subarray(0, Math.min(b.length, 0x6000)));
  if (b.length >= 512 && le32(b, 0) === 0x0a324655 && le32(b, 4) === 0x9e5d5157) {
    const u = parseUf2(b);
    if (u) { img = u.img; base = u.start; wrapper = "UF2 file (copied to a drive the keyboard shows)"; uf2Family = u.family; }
  } else if (head.startsWith("DfuSe")) {
    const d = parseDfuse(b);
    if (d) { img = d.img; base = d.start; wrapper = "DfuSe file (ST-style USB update)"; }
  } else if (/^\s*:[0-9A-Fa-f]{10}/.test(head) || /\.hex$/i.test(name)) {
    const h = parseHex(new TextDecoder().decode(b));
    if (h) { img = h.img; base = h.start; wrapper = "Intel HEX"; if (h.dropped) notes.push(`${h.dropped} far-away part(s) of the HEX file left out`); }
  } else if (b[0] === 0x7f && head.startsWith("\x7fELF")) {
    const e = parseElf(b);
    if (e) { img = e.img; base = e.start; wrapper = "ELF (a build output)"; elfArch = e.machine; }
  } else if (sparkLinkHeader(b)) {
    const s = sparkLinkHeader(b);
    img = b.subarray(s.hdr, s.hdr + s.len);
    container = { kind: "sparklink", boardId: s.boardId, payload: s.len, crcOk: s.crcOk };
    wrapper = `SparkLink (XSYD) app file: board ${hex8(s.boardId)}, ${s.crcOk ? "check number matches" : "CHECK NUMBER DOES NOT MATCH (damaged or changed file)"}`;
  } else if (b.length > 0x100 && le32(b, 4) === 0xa5a55a5a) {
    container = { kind: "sparklink-old" };
    wrapper = "SparkLink (XSYD) app file, older header";
  } else if (b.length > 18 && 14 + be32(b, 10) + 4 === b.length) {
    img = b.subarray(14, b.length - 4);
    wrapper = `MadLions/ATK updater file (USB ${hex4((b[0] << 8) | b[1])}:${hex4((b[2] << 8) | b[3])})`;
  } else if (head.indexOf("AT32F405 8KMKB") >= 0) {
    const at = head.indexOf("AT32F405 8KMKB");
    img = b.subarray(at + 0x200); base = 0x08005200; wrapper = "RongYuan firmware image (\"AT32F405 8KMKB\" header)";
  } else if (b[0] === 0xa5 && b[1] === 0xa5 && b[2] === 0x01 && b[3] === 0x00) {
    wrapper = "SteelSeries firmware container (Gen 1 Apex Pro style)";
  } else if (b[0] === 0x4d && b[1] === 0x5a) {
    wrapper = "Windows program (an updater .exe)";
  } else if (/\.mg$/i.test(name)) {
    wrapper = "MelGeek .mg file";
  } else if (/\.enc$/i.test(name)) {
    wrapper = "encrypted update file (.enc)";
  }
  // Bytech: file starts at 0x08008000 with the program's vector table at +0x8000
  if (wrapper === "plain file" && b.length > 0x8040 && !vectorScore(b, 0) && vectorScore(b, 0x8000) >= 10 && (le32(b, 0x8004) >>> 16) === 0x0801) {
    img = b.subarray(0x8000); base = 0x08010000; wrapper = "Bytech-style image (AULA HERO HE and similar: file at 0x08008000, program at 0x08010000)";
  }

  const h = entropy(img.subarray(0, Math.min(img.length, 65536)));
  const hot = randomShare(img);
  const r = { wrapper, notes, entropy: h, randomShare: hot, size: b.length, arch: "unknown", archText: "", base: null, sp: null, reset: null, bootloaderKB: null,
    family: null, familyText: null, vendor: null, confidence: "none", scores: {}, strings: { vendors: [], stacks: [], usbText: [] }, usb: [],
    uf2Family: uf2Family == null ? null : { id: uf2Family, name: UF2_FAMILIES[uf2Family]?.[0] || null }, cortex: null, offset: 0, container, platform: null, markers: [] };
  const xs = sparkLinkPlatform(name);
  if (xs) { r.platform = xs; notes.push(`file name names the SparkLink platform ${xs.id}: ${xs.text}`); }
  if (img.length < 64) { r.archText = "too small to tell"; return r; }

  // 2. Architecture
  let armAt = -1;
  if (isRp2040Boot2(img)) { r.arch = "arm"; r.rp2040 = true; armAt = 0x100; base = base ?? 0x10000000; }
  else if (vectorScore(img, 0) >= 10) armAt = 0;
  const w0 = le32(img, 0);
  const rvJump = h < 7.5 && (((w0 & 0x7f) === 0x6f && ((w0 >> 7) & 31) === 0) || (w0 & 0x7f) === 0x17);
  let nops = 0; for (let i = 4; i < Math.min(img.length, 0x200); i += 4) if (le32(img, i) === 0x00000013) nops++;
  // HPM XPI NOR config tag 0xFCF9000x at 0x400 (0x...02 seen on the SparkLink XS117 bootloader) or boot header tag 0xBF at 0x1000
  const hpmHeader = img.length > 0x1010 && (((le32(img, 0x400) & 0xfffffff0) >>> 0) === 0xfcf90000 || (img[0x1000] === 0xbf && h < 7.5));
  if (armAt < 0 && elfArch !== "riscv" && wrapper !== "Intel HEX" && !rvJump) {
    // Search the file for an embedded vector table (updater .exe, containers)
    let best = 0, at = -1;
    const lim = Math.min(img.length - 64, 16 * 1024 * 1024);
    for (let o = 4; o < lim; o += 4) {
      if (!inRam(le32(img, o))) continue;
      const s = vectorScore(img, o);
      if (s > best) { best = s; at = o; if (s === 14) break; }
    }
    if (best >= 12) { armAt = at; notes.push(`program found inside the file at offset 0x${at.toString(16).toUpperCase()}`); }
  }
  if (armAt >= 0 && elfArch !== "riscv") {
    r.arch = "arm";
    r.offset = armAt;
    const prog = img.subarray(r.rp2040 ? 0 : armAt);
    const v = vectorInfo(img.subarray(armAt), r.rp2040 ? 0x10000100 : (armAt === 0 ? base : null));
    r.sp = v.sp; r.reset = v.reset; r.vectors = v.vectors;
    r.base = r.rp2040 ? 0x10000000 : v.base;
    r.cortex = cortexClass(img, armAt + v.vectors * 4);
    r.archText = r.rp2040 ? "ARM Cortex-M0+ (RP2040 boot block found)" : `ARM Cortex-M${r.cortex ? ", " + r.cortex.text : ""}`;
    if (r.base >= 0x20000000 && r.base < 0x30000000) notes.push("the program runs from RAM (the maker's bootloader copies it there)");
    const fs = flashStart(r.base);
    if (fs !== null && !r.rp2040) r.bootloaderKB = (r.base - fs) / 1024;
    img = prog;
  } else if (elfArch !== "riscv" && yichipStubTables(img, 0x20000).length) {      // YiChip: start table in ROM, stubs at flash 0x0100021C
    const o = yichipStubTables(img, 0x20000)[0];
    // RongYuan update files: file offset 0 is flash 0x01000200 (stubs at file 0x1C).
    // RT-Thread whole-flash images: file offset 0 is flash 0x01000000 (stubs at 0x21C).
    const rongyuan = o < 0x200;
    r.arch = "arm"; r.yichip = { stubs: o, imageStart: rongyuan ? 0 : o >= 0x21c ? o - 0x21c : null, fileBase: rongyuan ? 0x01000200 : 0x01000000 };
    r.base = r.yichip.fileBase; r.cortex = cortexClass(img, o);
    r.archText = "ARM Cortex-M0 (YiChip layout: the chip's ROM holds the start table, the program's entry stubs sit at flash 0x01000200)";
    if (rongyuan) notes.push("file offset 0 is flash 0x01000200 (RongYuan YiChip update file)");
    else if (r.yichip.imageStart) notes.push(`flash 0x01000000 starts at offset 0x${r.yichip.imageStart.toString(16).toUpperCase()} of the file`);
    else notes.push("file offset 0 is flash 0x01000000 (whole-flash YiChip image)");
  } else if (rvJump || elfArch === "riscv" || hpmHeader || nops >= 8) {
    r.arch = "riscv";
    r.archText = `RISC-V${hpmHeader ? " (HPMicro-style boot header)" : nops >= 8 ? " (WCH-style start: a jump, then a table of no-op words)" : ""}`;
    r.base = base;
  } else if (img[0] === 0x02 && le16(img, 1) !== 0 && ((img[1] << 8) | img[2]) < img.length && [3, 0x0b, 0x13, 0x1b, 0x23].filter((o) => [0x02, 0x32, 0xff].includes(img[o])).length >= 3) {
    r.arch = "8051";
    r.archText = "8051 (an 8-bit chip, such as Sinowealth keyboard chips)";
  } else if (h > 7.8 || hot >= 0.6) {
    r.arch = "encrypted";
    r.archText = `encrypted or packed (${Math.round(hot * 100)}% of it looks random, no readable program)`;
  } else {
    const kind = h < 7.6 ? codeKind(img) : null;
    if (kind === "arm") { r.arch = "arm"; r.archText = "ARM Cortex-M code, but no start table found (only part of a program, or a header in front of it)"; }
    else if (kind === "riscv") { r.arch = "riscv"; r.archText = "RISC-V code, but no start found (only part of a program, or a header in front of it)"; }
    else r.archText = "not a program layout this check knows";
  }

  // 3. Family from constants
  // (only for code: on anything else the "addresses" would be noise)
  if (r.arch === "arm" || r.arch === "riscv") {
    const consts = [];
    if (r.arch === "arm") armConstants(img, consts);
    else riscvConstants(img, consts);
    const arch = r.arch;
    r.scores = familyScores(consts, arch);
    if (arch === "riscv") { // HPM: distinct 64 KB pages in its peripheral space
      const pages = new Set(consts.filter((c) => c >= 0xf0000000 && c < 0xf5000000).map((c) => c >>> 16));
      if (r.scores.hpm) r.scores.hpm.score = Math.max(r.scores.hpm.score, Math.min(pages.size, 6));
    }
    const ranked = Object.entries(r.scores).sort((a, b) => b[1].score - a[1].score);
    const [top, second] = ranked;
    if (top && top[1].score >= 2) {
      r.family = top[0];
      r.confidence = top[1].score >= 4 && (!second || top[1].score >= 2 * second[1].score) ? "high" : top[1].score >= 3 ? "medium" : "low";
    }
    if (r.rp2040) { r.family = "rp2040"; r.confidence = "high"; }
    r.consts = consts;
  }
  const uf = uf2Family != null && UF2_FAMILIES[uf2Family];
  if (uf && uf[1] && !r.family) { r.family = uf[1]; r.confidence = "medium"; }

  // 4. Strings and USB descriptors
  r.strings = r.arch === "unknown" && img.length > 0x200000 ? { vendors: [], stacks: [], usbText: [] } : findStrings(img);
  r.usb = usbDescriptors(img);
  makerMarkers(r, img);
  refine(r);
  delete r.consts;
  return r;
}

// Layouts a keyboard maker's bootloader checks for, found in the program:
// - Witmod "W669" (AULA WIN 60/68 HE standard, Redragon K673/K686/K552-M):
//   app at 0x08004000 behind a 16 KB HID bootloader (2E3C:2F00), a header at
//   0x08010000 (magic 0x5AA57733, then the address of an info block that
//   starts with "W669,..." and has magic 0x5AA5FFFF at +0x50). Source:
//   levifrsn63/win68he-re docs/NOTES.md (custom firmware run on the board).
// - "Cizhou" app-ID block (Nations N32H4 boards: Luminkey Magger60 HE,
//   MCHOSE ARM boards): at 0x08028000 the USB product and vendor ID as one
//   word (PID << 16 | VID); the bootloader stays in update mode without it.
//   Source: oliverwang1107/open-magger60 BOOTLOADER_ANALYSIS.md.
function makerMarkers(r, img) {
  r.markers = r.markers || [];
  if (r.arch !== "arm" || r.base == null) return;
  const at = (addr) => addr - r.base;
  const w = at(0x08010000);
  if (w >= 0 && w + 8 <= img.length && le32(img, w) === 0x5aa57733) {
    const info = at(le32(img, w + 4));
    if (info >= 0 && info + 0x54 <= img.length && le32(img, info + 0x50) === 0x5aa5ffff) {
      const id = new TextDecoder("latin1").decode(img.subarray(info, info + 0x50)).split("\0")[0].replace(/[^\x20-\x7e]/g, "");
      r.markers.push({ kind: "w669", id, text: `Witmod W669 app header (bootloader 2E3C:2F00 will start it): "${id}"` });
    }
  }
  const c = at(0x08028000);
  if (c >= 0 && c + 4 <= img.length) {
    const v = le32(img, c);
    const hit = r.usb.find((d) => ((d.pid << 16) | d.vid) >>> 0 === v);
    if (hit) r.markers.push({ kind: "cizhou", id: v, text: `"Cizhou" app-ID block at 0x08028000 for USB ${hex4(hit.vid)}:${hex4(hit.pid)} (Nations N32H4 platform's bootloader)` });
  }
  for (const m of r.markers) r.notes.push(m.text);
}

// Which maker inside a shared memory map, from second signals
function refine(r) {
  const c = new Set(r.consts || []);
  const has = (lo, hi) => [...c].some((x) => x >= lo && x < hi);
  const vids = r.usb.filter((d) => d.chipMaker).map((d) => CHIP_VIDS[d.vid]);
  const said = new Set([...r.strings.vendors, ...r.strings.usbText, ...vids]);
  const f = FAMILIES[r.family];
  r.familyText = f ? f.text : null;
  r.vendor = null;
  r.secondSignals = [];
  if (r.family === "stf4") {
    const at32Id = has(0x1ffff7e0, 0x1ffff7f4), at32Usd = c.has(0x40023c1c), stId = has(0x1fff7a10, 0x1fff7a30) || c.has(0x1fff7a00), stOpt = c.has(0x08192a3b) || c.has(0x4c5d6e7f);
    if (at32Id) r.secondSignals.push("reads the chip ID where Artery keeps it (0x1FFFF7E0)");
    if (at32Usd) r.secondSignals.push("uses Artery's user-data flash register");
    if (stId) r.secondSignals.push("reads the chip ID where ST keeps it (0x1FFF7A10)");
    if (stOpt) r.secondSignals.push("uses ST's option-byte keys");
    if (said.has("Artery") || ((at32Id || at32Usd) && !stId)) { r.vendor = "Artery"; r.familyText = "an Artery AT32 F4-class chip (AT32F405 / F402 most likely)"; }
    else if (said.has("Geehy")) { r.vendor = "Geehy"; r.familyText = "an STM32F4-style chip: Geehy APM32F4 (Geehy names found)"; }
    else if (said.has("GigaDevice")) { r.vendor = "GigaDevice"; r.familyText = "an STM32F4-style chip: GigaDevice GD32F4 (GigaDevice names found)"; }
    else if (stId || stOpt || said.has("ST")) r.familyText = "an STM32F4-style chip with ST-style ID addresses: ST STM32F4, Geehy APM32F4 or GigaDevice GD32F4 (not an Artery AT32)";
    else r.familyText = "an STM32F4-like chip, or an Artery AT32F405 (same addresses, different flash registers): needs a second signal";
  } else if (r.family === "stf1") {
    for (const v of ["Artery", "Geehy", "GigaDevice", "WCH", "ST"]) if (said.has(v)) { r.vendor = v; break; }
    if (r.vendor) r.familyText = `${f.text}; ${r.vendor} names found`;
  } else if (f) {
    r.vendor = { nationsH4: "Nations", nuvoton: "Nuvoton", nuvotonOld: "Nuvoton", sonix: "Sonix", rp2040: "Raspberry Pi", nrf52: "Nordic", lpc55: "NXP", ch32v: "WCH", gd32vf: "GigaDevice", hpm: "HPMicro" }[r.family] || null;
  } else if (said.size) {
    r.vendor = [...said][0];
  }
}

// Plain-English lines for the firmware-file check
export function chipLines(r) {
  const L = [];
  const where = r.base != null ? hex8(r.base) : null;
  L.push(`Chip check (a guess from the file alone, not a reading of the chip): ${r.archText || r.arch}${r.wrapper !== "plain file" ? `; file type: ${r.wrapper}` : ""}`);
  for (const n of r.notes) L.push(`Note: ${n}`);
  if (r.uf2Family) L.push(`UF2 family: 0x${r.uf2Family.id.toString(16).toUpperCase()}${r.uf2Family.name ? ` (${r.uf2Family.name})` : " (not one this check knows)"}`);
  if (r.arch === "arm" && where) L.push(`Linked at ${where}${r.bootloaderKB ? `: the maker's bootloader takes the first ${r.bootloaderKB} KB` : r.bootloaderKB === 0 ? ": at the very start of flash (no bootloader in front)" : ""}`);
  if (r.family) {
    const s = r.scores[r.family];
    L.push(`Likely chip: ${r.familyText} (${r.confidence} confidence: uses ${s ? `${s.score} of its ${s.of} known addresses` : "its address map"}${r.secondSignals?.length ? "; " + r.secondSignals.join(", ") : ""})`);
  } else if (r.arch === "arm" || r.arch === "riscv") L.push("Likely chip: not clear from the addresses its code uses");
  const clues = [...r.strings.vendors.map((v) => `${v} names`), ...r.strings.usbText.map((v) => `"${v}" in USB text`), ...r.strings.stacks];
  if (clues.length) L.push(`Clues inside: ${[...new Set(clues)].join(", ")}`);
  if (r.usb.length) L.push(`USB IDs built into the program: ${r.usb.slice(0, 4).map((d) => `${hex4(d.vid)}:${hex4(d.pid)}${d.owner ? ` (${d.owner}${d.chipMaker ? ", a chip maker's USB ID" : ""})` : ""}`).join(", ")}`);
  return L;
}

// One short phrase for verdicts
export function chipPhrase(r) {
  if (r.arch === "encrypted") return "an encrypted or packed file";
  if (r.arch === "8051") return "an 8-bit 8051 chip";
  if (r.arch === "riscv") return r.family ? `a RISC-V chip (${FAMILIES[r.family].short})` : "a RISC-V chip";
  if (r.arch === "arm") return !r.family ? "an ARM Cortex-M chip" : r.vendor === "Artery" && r.family === "stf4" ? "an Artery AT32 F4-class chip" : `a${/^(?:[AEIOU]|NXP|STM|HPM)/.test(FAMILIES[r.family].short) ? "n" : ""} ${FAMILIES[r.family].short}`;
  return null;
}

// --- Added 2026-12-19 (oddchips round) -----------------------------------------
// Kept as one appended block so it merges cleanly with other edits above.
// Sources: RT-Thread bsp/yichip/yc3121-pos (Apache-2.0: yc3121.h, link.lds,
// flash_start_gcc.s); tapir/epomaker-th80-v2-patches re/FINDINGS.md (RongYuan
// "RY6602" = WCH CH584M) and the peripheral pages its public CK75SE image uses;
// openwch/ch585 README; microsoft/uf2 utils/uf2families.json.
Object.assign(FAMILIES, {
  // YiChip YC3121 / YC3123 (the Cortex-M0 side): flash at 0x01000000 (QSPI,
  // through a cache), RAM at 0x20000, peripherals at 0xC8000 / 0xF0000-0xF8FFF.
  // Only addresses no common bit mask hits are used.
  yichip: {
    arch: "arm", short: "YiChip YC3121 / YC3123 chip",
    text: "a YiChip YC3121 / YC3123 (Cortex-M0 at 0x01000000; RongYuan \"yc3121\" / \"yc3123\" / \"yc500\" keyboards, Glorious GMMK 3 HE)",
    anchors: [[0xf6000, 0x400, "USB"], [0xf8500, 0x40, "SYSCTRL"], [0xf8540, 0x20, "SECURE"], [0xf8560, 0x20, "CLKGEN"], [0xf8580, 0x80, "MPU"],
      [0xf8700, 0x100, "GPIO"], [0xf8800, 0x100, "DMA / QSPI"], [0xf0c00, 0x400, "timers"], [0xc8000, 0x1000, "Bluetooth core"], [0xc4fe0, 0x20, "Bluetooth mailbox"]],
  },
  // WCH CH57x / CH58x (QingKe RISC-V): RongYuan marks CH584M as "RY6602"
  ch58x: {
    arch: "riscv", short: "WCH CH58x chip",
    text: "a WCH CH58x RISC-V chip (CH582 / CH583 / CH584 / CH585; RongYuan prints \"RY6602\" on its CH584M)",
    anchors: [[0x40001000, 0x400, "SYS / GPIO / ADC"], [0x40001800, 0x100, "flash control"], [0x40002000, 0x1000, "timers"], [0x40003000, 0x1000, "UART"],
      [0x40004000, 0x800, "SPI0"], [0x40008000, 0x400, "USB"], [0x4000c000, 0x1000, "radio"], [0xe000e000, 0x1000, "PFIC"], [0xe000f000, 0x100, "SysTick (WCH)"]],
  },
});
SDK.push(["WCH", /\bCH5[789]\d[A-Z]?\b|CH58\dM|_BLE_LIB_V\d/], ["YiChip", /\byc3123|YC3123|\byc500_/]);
Object.assign(UF2_FAMILIES, {
  0x2dc309c5: ["STM32F411xE", "stf4"], 0x06d1097b: ["STM32F411xC", "stf4"], 0xa0c97b8e: ["Artery AT32F415", "stf1"],
  0x7b8c32a7: ["WCH CH32V407 / V467", "ch32v"], 0x820d9a5f: ["nRF52820", "nrf52"], 0x9af03e33: ["GD32VF103", "gd32vf"],
});
// The RongYuan / YiChip flash image has no Cortex-M vector table (the chip's ROM
// holds it): at flash offset 0x200 sit "ldr r0,=handler; bx r0" stubs, then 32
// "movs r0,#4*n; b isr" stubs. Returns the file offsets of such stub tables.
export function yichipStubTables(b, limit = 0x80000) {
  const at = [];
  const end = Math.min(b.length - 4 * 16, limit);
  for (let o = 0; o < end; o += 2) {
    if (b[o] !== 0x00 || b[o + 1] !== 0x20) continue;
    let n = 0;
    while (n < 32 && o + 4 * n + 4 <= b.length && le16(b, o + 4 * n) === (0x2000 | (4 * n)) && (le16(b, o + 4 * n + 2) & 0xf800) === 0xe000) n++;
    if (n >= 16) { at.push(o); o += 4 * n; }
  }
  return at;
}
