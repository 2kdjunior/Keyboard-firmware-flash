// Stock copies the flash path counts as the way back.
//
// Family boards: autoInstall treats a Documents save as kept when the program
// cannot hold the file. The later install and updater resume must use that
// same copy, as long as it still reads as this board's stock firmware.
//
// MAD68 HE Limited: the Windows download uses 373B:105C / updater 373B:2027.
// A Soul card has no MadLions vid, so the keep actions still ask for those IDs.
import { parseFirmware } from "./flasher.mjs";
import { MAD68_VID, MAD68_PID, MAD68_BOOT, soulMad68Image } from "./mad68stock.mjs";

export function familyStockFileOk(bytes, pid) {
  if (!bytes || !pid) return false;
  try {
    const got = parseFirmware(bytes);
    return got.normal[1] === pid && !soulMad68Image(got.image);
  } catch { return false; }
}

// inProgram: soulhe-stock-file. session: this page still holds a copy that
// was kept when the program had no room. disk: the Documents file read back.
export function familyCopyKept({ inProgram = null, session = null, disk = null, pid } = {}) {
  return familyStockFileOk(inProgram, pid) || familyStockFileOk(session, pid) || familyStockFileOk(disk, pid);
}

// Soul cards identify as 1209:0001 and have no vid. The download still goes
// to MadLions with this keyboard's stock IDs.
export function mad68KeepDownload(k) {
  if (!k) return null;
  if (k.kind === "soul")
    return { vid: MAD68_VID, pid: MAD68_PID, boot: MAD68_BOOT, name: "MADLIONS MAD68 HE Limited" };
  if (k.vid === MAD68_VID && (k.pid === MAD68_PID || k.boot === MAD68_BOOT))
    return { vid: k.vid, pid: k.pid ?? MAD68_PID, boot: k.boot ?? MAD68_BOOT, name: k.name || "MADLIONS MAD68 HE Limited" };
  return null;
}
