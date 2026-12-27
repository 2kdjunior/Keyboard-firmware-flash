// What the debug probe route knows about chips: ID numbers, where each family
// keeps its flash size, unique ID and protection, flash sector maps, and
// which chips Soul already runs on.
//
// Sources: ARM ADIv5 / ARMv7-M architecture manuals (DPIDR, CPUID, ROM table,
// JEP106 fields); ST RM0090 (STM32F405 DBGMCU_IDCODE, flash size 0x1FFF7A22,
// UID 0x1FFF7A10, FLASH_OPTCR RDP byte, sector map); Artery AT32F402/405
// device header in the AT32 firmware library (flash registers at 0x40023C00,
// USD register bits FAP 1 / FAP_HL 26, CRM_CTRL HICKEN 0 / HICKSTBL 1, USD at
// 0x1FFFF800); the Artery part table of OpenOCD src/flash/nor/artery.c
// (Copyright (C) 2023 Marc Schink, GPL-2.0-or-later, used here under GPL-3:
// only the ID numbers, names and sizes below are taken from it); the
// project's own firmware (fw/src/hardware/*/board.c).
// Marked [guess] where nothing was checked against a datasheet or a chip.

export const hex8 = (v) => "0x" + (v >>> 0).toString(16).toUpperCase().padStart(8, "0");
export const hex = (v, n = 3) => "0x" + (v >>> 0).toString(16).toUpperCase().padStart(n, "0");

// CPUID PARTNO (0xE000ED00 bits 15:4)
export const CORES = { 0xc20: "Cortex-M0", 0xc60: "Cortex-M0+", 0xc23: "Cortex-M3", 0xc24: "Cortex-M4", 0xc27: "Cortex-M7", 0xd20: "Cortex-M23", 0xd21: "Cortex-M33" };
export function decodeCpuid(v) {
  const part = (v >>> 4) & 0xfff;
  return { implementer: v >>> 24, variant: (v >>> 20) & 15, part, revision: v & 15, name: CORES[part] || `unknown core ${hex(part)}`, rp: `r${(v >>> 20) & 15}p${v & 15}` };
}

// DPIDR (DP register 0): designer, version, part
export function decodeDpidr(v) {
  return { designer: (v >>> 1) & 0x7ff, version: (v >>> 12) & 15, part: (v >>> 20) & 0xff, revision: v >>> 28, arm: ((v >>> 1) & 0x7ff) === 0x23b };
}

// JEP106 designer from a CoreSight PIDR: continuation count + identity code
export const JEP106 = { "0:20": "STMicroelectronics", "4:3b": "Arm", "7:51": "GigaDevice [guess]" };
export function jep106Name(cont, id) {
  return JEP106[`${cont}:${id.toString(16)}`] || `JEP106 bank ${cont + 1} code ${hex(id, 2)}`;
}

// The ST "F4" memory map that STM32F2/F4, Geehy APM32F4 and GigaDevice GD32F4
// all use, and the Artery F4-class map (same base addresses, Artery's own flash
// register offsets and ID locations)
export const MAP = {
  stf4: {
    name: "ST F4 map", flashBase: 0x08000000, flashRegs: 0x40023C00,
    sizeAddr: 0x1FFF7A22, uidAddr: 0x1FFF7A10, sysMem: [0x1FFF0000, 0x7800], optAddr: 0x1FFFC000,
    // FLASH_CR after reset: LOCK (bit 31) set, everything else clear
    ctrlLocked: (v) => v === 0x80000000,
  },
  artery: {
    name: "Artery F4-class map", flashBase: 0x08000000, flashRegs: 0x40023C00, crm: 0x40023800,
    sizeAddr: 0x1FFFF7E0, uidAddr: 0x1FFFF7E8, sysMem: [0x1FFF0000, 0x7800] /* [guess] for the F402/F405 ROM */, usdAddr: 0x1FFFF800,
    // FLASH_CTRL after reset: OPLK (bit 7) set, bit 31 clear
    ctrlLocked: (v) => (v & 0x80) !== 0 && (v & 0x80000000) === 0,
  },
  // GigaDevice GD32F303 (GD32F30x firmware library; the IDCODE is ST's
  // STM32F103 one on a Cortex-M4 [from reports of OpenOCD users])
  gd32f3: { name: "GD32F303 map", flashBase: 0x08000000, flashRegs: 0x40022000, sizeAddr: 0x1FFFF7E0, uidAddr: 0x1FFFF7E8, obAddr: 0x4002201c },
  // Nations N32G43x (N32G43x SDK: n32g43x.h, n32g43x_dbg.c)
  n32g43: { name: "Nations N32G43x map", flashBase: 0x08000000, flashRegs: 0x40022000, uidAddr: 0x1FFFF7F0, obAddr: 0x4002201c },
  // Nations N32H48x (fw/hardware/n32h48x/n32h48x.h)
  n32h48: { name: "Nations N32H48x map", flashBase: 0x08000000, flashRegs: 0x40022000, uidAddr: 0x1FFFC740, kb: 512 },
};

// Nations' IDCODE: device number in bits 15:8 and 23:20, flash in 32 KB
// steps in 19:16, RAM in 8 KB steps in 31:28 (n32g43x_dbg.c)
export function decodeNations(v) {
  const dev = ((v & 0xff00) >>> 4) | ((v >>> 20) & 15);
  return dev === 0x432 || dev === 0x435 ? { dev, part: `Nations N32G${dev.toString(16)}`, kb: ((v >>> 16) & 15) * 32, ramKB: ((v >>> 28) + 1) * 8 } : null;
}

// STMicroelectronics DBGMCU_IDCODE DEV_ID (bits 11:0)
export const ST_DEV = {
  0x413: { part: "STM32F405/407/415/417", kb: [512, 1024], map: "stf4" },
  0x419: { part: "STM32F42x/43x", kb: [1024, 2048], map: "stf4", dualBank: true },
  0x423: { part: "STM32F401xB/C", kb: [128, 256], map: "stf4" },
  0x433: { part: "STM32F401xD/E", kb: [384, 512], map: "stf4" },
  0x431: { part: "STM32F411", kb: [256, 512], map: "stf4" },
  0x421: { part: "STM32F446", kb: [256, 512], map: "stf4" },
  0x441: { part: "STM32F412", kb: [512, 1024], map: "stf4" },
  0x458: { part: "STM32F410", kb: [64, 128], map: "stf4" },
  0x463: { part: "STM32F413/423", kb: [1024, 1536], map: "stf4" },
  0x411: { part: "STM32F2xx", kb: [128, 1024], map: "stf4" },
  0x410: { part: "STM32F1 medium density (ST F1 map)", kb: [16, 128], map: "stf1" },
  0x414: { part: "STM32F1 high density (ST F1 map)", kb: [256, 512], map: "stf1" },
  0x430: { part: "STM32F1 XL density (ST F1 map)", kb: [768, 1024], map: "stf1" },
};

// Artery parts OpenOCD knows (all are NOT the AT32F402/F405 Soul runs on):
// PID:name:flash KB:page KB, by series. From OpenOCD artery.c (GPL-2.0+).
const ARTERY_PARTS_TEXT = {
  F403A_F407: "70050240:F403AVCT7:256:2 70050241:F403ARCT7:256:2 70050242:F403ACCT7:256:2 70050243:F403ACCU7:256:2 70050249:F407VCT7:256:2 7005024a:F407RCT7:256:2 700502cd:F403AVET7:512:2 700502ce:F403ARET7:512:2 700502cf:F403ACET7:512:2 700502d0:F403ACEU7:512:2 700502d1:F407VET7:512:2 700502d2:F407RET7:512:2 70050254:F407AVCT7:256:2",
  F413: "70030240:F413RCT7:256:2 700301c1:F413RBT7:128:1 70030242:F413CCT7:256:2 700301c3:F413CBT7:128:1 70030244:F413KCU7-4:256:2 700301c5:F413KBU7-4:128:1 70030106:F413C8T7:64:1 70030247:F413CCU7:256:2 700301ca:F413CBU7:128:1",
  F415: "70030240:F415RCT7:256:2 70030241:F415CCT7:256:2 70030242:F415KCU7-4:256:2 70030243:F415RCT7-7:256:2 700301c4:F415RBT7:128:1 700301c5:F415CBT7:128:1 700301c6:F415KBU7-4:128:1 700301c7:F415RBT7-7:128:1 70030108:F415R8T7:64:1 70030109:F415C8T7:64:1 7003010a:F415K8U7-4:64:1 7003024c:F415CCU7:256:2 700301cd:F415CBU7:128:1",
  F421: "50020100:F421C8T7:64:1 50020101:F421K8T7:64:1 50020102:F421K8U7:64:1 50020103:F421K8U7-4:64:1 50020104:F421F8U7:64:1 50020105:F421F8P7:64:1 50020086:F421C6T7:32:1 50020087:F421K6T7:32:1 50020088:F421K6U7:32:1 50020089:F421K6U7-4:32:1 5002008a:F421F6U7:32:1 5002008b:F421F6P7:32:1 5001000c:F421C4T7:16:1 5001000d:F421K4T7:16:1 5001000e:F421K4U7:16:1 5001000f:F421K4U7-4:16:1 50010010:F421F4U7:16:1 50010011:F421F4P7:16:1 50020112:F421G8U7:64:1 50020093:F421G6U7:32:1 50010014:F421G4U7:16:1",
  F423: "700a3240:F423VCT7:256:2 700a21c1:F423VBT7:128:1 70032102:F423V8T7:64:1 700a3243:F423RCT7:256:2 700a21c4:F423RBT7:128:1 70032105:F423R8T7:64:1 700a3246:F423RCT7-7:256:2 700a21c7:F423RBT7-7:128:1 70032108:F423R8T7-7:64:1 700a3249:F423CCT7:256:2 700a21ca:F423CBT7:128:1 7003210b:F423C8T7:64:1 700a324c:F423CCU7:256:2 700a21cd:F423CBU7:128:1 7003210e:F423C8U7:64:1 700a3250:F423TCU7:256:2 700a21d1:F423TBU7:128:1 70032112:F423T8U7:64:1 700a3253:F423KCU7-4:256:2 700a21d4:F423KBU7-4:128:1 70032115:F423K8U7-4:64:1",
  F425: "50092100:F425R8T7:64:1 50092081:F425R6T7:32:1 50092103:F425R8T7-7:64:1 50092084:F425R6T7-7:32:1 50092106:F425C8T7:64:1 50092087:F425C6T7:32:1 50092109:F425C8U7:64:1 5009208a:F425C6U7:32:1 5009210c:F425K8T7:64:1 5009208d:F425K6T7:32:1 5009210f:F425K8U7-4:64:1 50092090:F425K6U7-4:32:1 50092112:F425F8P7:64:1 50092093:F425F6P7:32:1",
  F435_F437: "70084598:F435ZDT7:448:4 70083242:F435ZCT7:256:2 70084599:F435VDT7:448:4 70083245:F435VCT7:256:2 7008459a:F435RDT7:448:4 70083248:F435RCT7:256:2 7008459b:F435CDT7:448:4 7008324b:F435CCT7:256:2 7008459c:F435CDU7:448:4 7008324e:F435CCU7:256:2 7008459d:F437ZDT7:448:4 70083251:F437ZCT7:256:2 7008459e:F437VDT7:448:4 70083254:F437VCT7:256:2 7008459f:F437RDT7:448:4 70083257:F437RCT7:256:2",
  WB415: "70030250:WB415CCU7-7:256:2",
};
export const ARTERY_OTHER = new Map();
for (const [series, text] of Object.entries(ARTERY_PARTS_TEXT))
  for (const e of text.split(" ")) {
    const [pid, name, kb, page] = e.split(":");
    if (!ARTERY_OTHER.has(parseInt(pid, 16))) ARTERY_OTHER.set(parseInt(pid, 16), { part: "AT32" + name, series, kb: +kb, pageKB: +page });
  }

// ST: REV_ID in bits 31:16 (0x1000, 0x1001, 0x1007, 0x2000 ...), DEV_ID in 11:0
// (an STM32F405 reads 0x10076413). Artery: 0x7xxxxxxx / 0x5xxxxxxx.
export const isStIdcode = (v) => (v >>> 28) >= 1 && (v >>> 28) <= 3 && (v & 0xfff) !== 0;
// GD32F303 answers with ST's high density / XL density IDs, but has a Cortex-M4
export const GD32F3_DEV = { 0x414: "GD32F303 (up to 512 KB)", 0x430: "GD32F303 (over 512 KB)" };
export const isArteryIdcode = (v) => (v >>> 28) === 7 || (v >>> 28) === 5;

// ROM bootloader text: the chip's own ROM names its maker [guess that clones
// keep their name there; true for ST and the AT32 DFU product string]
export const ROM_NAMES = [
  { vendor: "STMicroelectronics", map: "stf4", words: ["STMicroelectronics", "STM32"] },
  { vendor: "Geehy", map: "stf4", words: ["Geehy", "APM32"] },
  { vendor: "GigaDevice", map: "stf4", words: ["GigaDevice", "GD32"] },
  { vendor: "Artery", map: "artery", words: ["Artery", "AT32"] },
];

// Flash sector maps. ST F4 single bank: 4 x 16 KB, 1 x 64 KB, then 128 KB.
// STM32F405/APM32F405 and GD32F4 share it up to 1 MB [GD32F4 per its user
// manual, not checked on a chip]; above 1 MB the bank-2 sector numbers differ
// between ST and GigaDevice, so this program does not write there.
export function stf4Sectors(kb) {
  const out = [];
  let addr = 0x08000000, n = 0;
  const end = 0x08000000 + Math.min(kb, 1024) * 1024;
  while (addr < end) {
    const size = n < 4 ? 0x4000 : n === 4 ? 0x10000 : 0x20000;
    out.push({ n, addr, size });
    addr += size; n++;
  }
  return out;
}
// Artery AT32F402/F405: 2 KB pages (FLASH_SECTOR_SIZE 0x800 in the AT32 library)
export function arterySectors(kb, pageKB = 2) {
  const size = pageKB * 1024, out = [];
  for (let i = 0; i < (kb * 1024) / size; i++) out.push({ n: i, addr: 0x08000000 + i * size, size });
  return out;
}

// Families the "any keyboard" images run on (app/anyfw.mjs), by flash map and
// ST device ID. null: no image
export function anyChip(card) {
  if (card.family === "gd32f3") return "gd32f303";
  if (card.family === "n32g43") return "n32g43x";
  if (card.family === "artery") return card.otherArtery ? null : "at32f405";
  if (card.family === "stf4") return card.devId === 0x413 ? "stm32f405" : [0x423, 0x433, 0x431].includes(card.devId) ? "stm32f401" : null;
  return null;
}
// Chips Soul already runs on, and where Soul goes on each
export const SOUL_TARGETS = {
  // MadLions V1: Geehy APM32F405 (ST STM32F405 compatible), maker's
  // bootloader in sectors 0-4 (0x08000000-0x0801FFFF), program at 0x08020000
  "v1": { family: "stf4", devId: 0x413, kb: 1024, vendors: ["STMicroelectronics", "Geehy"], appBase: 0x08020000, name: "Soul 68 HE (MadLions V1 layout)" },
  // Artery AT32F405: Soul AT32 from the start of flash, 128 KB (as the
  // recovery-mode route writes it)
  "at32": { family: "artery", kbMin: 128, appBase: 0x08000000, name: "Soul AT32" },
};
