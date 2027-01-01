// MAD68 HE Limited: a kept stock file is the way back. The ready card and
// install() refuse a Soul write until that copy is in this program and still
// reads as this keyboard's stock firmware, not Soul.
import { parseFirmware } from "./flasher.mjs";

export const MAD68_VID = 0x373b;
export const MAD68_PID = 0x105c;
export const MAD68_BOOT = 0x2027;

export function soulMad68Image(image) {
  const s = new TextDecoder("latin1").decode(image);
  return s.includes("Soul 68 HE") || s.includes("Soul V1 HE") || s.includes("SOULBRD1");
}

export function readMad68Stock(bytes) {
  const got = parseFirmware(bytes);
  if (got.normal[0] !== MAD68_VID || got.normal[1] !== MAD68_PID || got.boot[0] !== MAD68_VID || got.boot[1] !== MAD68_BOOT)
    throw new Error("That file is not the MAD68 HE Limited stock firmware. Nothing was changed.");
  if (soulMad68Image(got.image))
    throw new Error("That file is Soul, not the stock MadLions firmware. Nothing was changed.");
  return got;
}

export function keptMad68Stock(bytes) {
  if (!bytes) return null;
  try { readMad68Stock(bytes); return bytes; } catch { return null; }
}
