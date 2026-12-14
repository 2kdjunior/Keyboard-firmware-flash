// Which keyboards can take the Soul firmware, and how far along each one is.
//
// Sources (December 2026):
// - MadLions product and bootloader IDs: the vendor's own web configurator
//   registry, as tabulated by acciaw/OpenMAD (src/mad68/devices.py).
// - V1 boards (Geehy APM32F405, vendor bootloader at 0x08000000, app at
//   0x08020000): thienanbeou/unmad-firmware (MAD60 HE Limited 0x105D, run on
//   hardware) and our own read of the MAD68 HE Limited 0x105C stock file.
// - V2 boards (Artery AT32F405, high-speed USB): Leiifa/Leiifa60-HE runs open
//   firmware on the MAD60 HE V2; libhmk (GPL-3) has the AT32F405 port.
// - Wooting: Mewski/openwoot runs open firmware on the Wooting 80HE only.
//
// status:
//   "ready"  the Soul firmware for this exact keyboard ships with this program
//   "family" same chip and updater as a ready board, but its wiring has not
//            been read yet: needs that keyboard's stock firmware file first
//   "later"  open firmware exists for this chip, the Soul features are not
//            ported to it yet
//   "no"     no safe way known

export const MADLIONS_VID = 0x373b;
export const SOUL_USB = { vendorId: 0x1209, productId: 0x0001, usagePage: 0xffab };

// Firmware files bundled with the program, by the keyboard's normal PID
export const FIRMWARE = {
  0x105c: { file: "firmware/Soul68HE-v2.05.bin", version: "2.05", name: "Soul 68 HE" },
};

// Soul V1: one prebuilt file per key count for the other MadLions V1 boards.
// The program fills in the board's wiring from its own stock firmware
// (app/boardread.mjs + app/boardpatch.mjs) before installing it.
export const FIRMWARE_V1 = {
  version: "2.05",
  keys: Array.from({ length: 20 }, (_, i) => 56 + i),
  file: (n) => `firmware/soul-v1/soul-v1-k${n}.bin`,
};

const ml = (pid, name, boot, status, chip, note = "") => ({ vid: MADLIONS_VID, pid, name: `MADLIONS ${name}`, boot, status, chip, note });
const V1 = "Geehy APM32F405 (MadLions V1)";
const V2 = "Artery AT32F405 (MadLions V2)";
const V1_NOTE = "Same chip and updater as the MAD68 HE Limited. Soul HE builds the Soul firmware for it from its own stock firmware file, and refuses if anything in that file does not add up. Not yet run on this keyboard.";
const V2_NOTE = "A newer chip with 8000 Hz USB. Open firmware already runs on the MAD60 HE V2 (Leiifa60 HE), so the Soul features can be ported, but they are not yet.";
const UNKNOWN_NOTE = "MadLions sells it on the same controller software, but which chip is inside has not been checked.";

export const KEYBOARDS = [
  // ready
  ml(0x105c, "MAD68 HE Limited", 0x2027, "ready", V1, "Soul 68 HE firmware included. Checked on a model of the chip; not yet run on a real keyboard."),
  // V1, 65% / 68
  ml(0x1057, "MAD68 HE", 0x2023, "family", V1, V1_NOTE),
  ml(0x1058, "MAD68 HE RGB", 0x2024, "family", V1, V1_NOTE),
  ml(0x1059, "MAD68 HE Ultra", 0x2025, "family", V1, V1_NOTE),
  ml(0x105a, "MAD68 HE Limited", 0x2026, "family", V1, V1_NOTE),
  // V1, 60%
  ml(0x105d, "MAD60 HE Limited", 0x2028, "family", V1, V1_NOTE + " Open firmware (unmad-firmware) already runs on this exact board."),
  ml(0x1053, "MAD60 HE", 0x201f, "family", V1, V1_NOTE),
  ml(0x1054, "MAD60 HE RGB", 0x2020, "family", V1, V1_NOTE),
  ml(0x1202, "MAD60 HE RGB (ISO)", 0x2195, "family", V1, V1_NOTE),
  ml(0x1055, "MAD60 HE Ultra", 0x2021, "family", V1, V1_NOTE),
  ml(0x1056, "MAD60 HE Limited", 0x2022, "family", V1, V1_NOTE),
  // V2
  ml(0x1120, "MAD60 HE V2", 0x210b, "later", V2, V2_NOTE),
  ml(0x1121, "MAD60 HE V2 RGB", 0x210c, "later", V2, V2_NOTE),
  ml(0x1122, "MAD60 HE V2 Ultra", 0x210d, "later", V2, V2_NOTE),
  ml(0x11c2, "MAD60 HE RGB V2", 0x2179, "later", V2, V2_NOTE),
  ml(0x1123, "MAD68 HE V2", 0x210e, "later", V2, V2_NOTE),
  ml(0x1124, "MAD68 HE V2 RGB", 0x210f, "later", V2, V2_NOTE),
  ml(0x1125, "MAD68 HE V2 Ultra", 0x2110, "later", V2, V2_NOTE),
  // MadLions, chip not checked
  ...[[0x10a7, "MAD68 R", 0x204e], [0x10d6, "MAD68 Pro", 0x2075], [0x10d7, "MAD68 Pro", 0x2076], [0x10ae, "MAD68 Pro", 0x2054],
    [0x10bd, "MAD68 Pro", 0x2064], [0x1108, "MAD68 Pro", 0x2091], [0x10b8, "MAD68 Light", 0x2061], [0x10b9, "MAD68 Light", 0x2062],
    [0x1144, "MAD Light 68 HE", 0x212d], [0x1139, "MAG68", 0x2124], [0x1136, "Z68", 0x2121], [0x1137, "Z68", 0x2122], [0x1138, "Z68", 0x2123],
    [0x10a9, "FIRE68", 0x2050], [0x10aa, "FIRE68 Pro", 0x2051], [0x10ab, "FIRE68 Ultra", 0x2052], [0x1077, "FIRE68 Ultra Limited", 0x2031],
    [0x10a3, "NANO68", 0x204a], [0x10c5, "NANO68", 0x206a], [0x10a4, "NANO68 Pro", 0x204b], [0x10a5, "NANO68 Pro", 0x204c],
    [0x10ad, "MAD60 Pro", 0x2053], [0x1103, "MAD60 Pro", 0x208e], [0x1104, "MAD60 Pro", 0x208f], [0x1105, "MAD60 Pro", 0x2090],
    [0x110a, "MAD60 Pro", 0x2101], [0x10bc, "MAD60 Pro", 0x2063], [0x10ba, "MAD60 Light", 0x205e], [0x10bb, "MAD60 Light", 0x2060],
    [0x110b, "MAD63 HE", 0x2102], [0x10f6, "MAD Light 60 HE", 0x2085], [0x112a, "Z60", 0x2115], [0x112b, "Z60", 0x2116],
    [0x112c, "Z60", 0x2117], [0x107d, "MAD Smart", 0x2035], [0x107e, "MAD Smart", 0x2036]]
    .map(([pid, name, boot]) => ml(pid, name, boot, "no", "not checked", UNKNOWN_NOTE)),
];

// Other makers' boards people ask about (matched by vendor ID only)
export const OTHER_VENDORS = {
  0x31e3: { name: "Wooting", status: "no", note: "Wooting keyboards load only Wooting's own firmware through Wootility. Open firmware runs on the Wooting 80HE (openwoot), not on the 60HE v2 or others; the Soul features are not ported to it." },
};

export const STATUS_TEXT = {
  ready: "Supported: the Soul firmware can go on this keyboard",
  family: "Supported by auto-build: Soul is set up for it from its own stock firmware",
  later: "Not yet: a newer chip, possible later",
  no: "Not supported",
};

// What a HID device (vendorId, productId) is, as far as this program knows
export function identify(vendorId, productId) {
  if (vendorId === SOUL_USB.vendorId && productId === SOUL_USB.productId)
    return { kind: "soul", status: "ready", name: "Keyboard with the Soul (or another libhmk) firmware" };
  const byNormal = KEYBOARDS.find((k) => k.vid === vendorId && k.pid === productId);
  if (byNormal) return { kind: "stock", ...byNormal };
  const byBoot = KEYBOARDS.find((k) => k.vid === vendorId && k.boot === productId);
  if (byBoot) return { kind: "updater", ...byBoot };
  if (OTHER_VENDORS[vendorId]) return { kind: "other", ...OTHER_VENDORS[vendorId] };
  if (vendorId === MADLIONS_VID)
    return { kind: "unknown", vid: vendorId, pid: productId, status: "no", name: "MadLions keyboard (not on this program's list)",
      note: "Press Save keyboard info and send the file: it has what is needed to look into this keyboard." };
  return null;
}
