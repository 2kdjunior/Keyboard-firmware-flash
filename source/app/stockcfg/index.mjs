// Settings without flashing: the drivers, and one way in for the page.
//   const s = await openStock(hidDevice)   -> { driver, io, info } or throws
//   const cur = await s.driver.readSettings(s.io, s.info)
//   const got = await s.driver.writeSettings(s.io, s.info, cur, want)
//   await s.driver.undo(s.io, s.info, snapshot(cur))
// Every driver reads first, writes only the settings commands its source
// documents (read-modify-write), checks by reading back, and refuses any
// other report through its own guard (app/stockcfg/common.mjs guarded()).
import { driver as rongyuan, REGISTRY_SIZE } from "./rongyuan.mjs";
import { driver as aula } from "./aula.mjs";
import { driver as drunkdeer } from "./drunkdeer.mjs";
import { driver as madlions } from "./madlions.mjs";
import { Refused } from "./common.mjs";

export const DRIVERS = [aula, rongyuan, drunkdeer, madlions];
export { REGISTRY_SIZE };

export function driverFor(device) {
  return DRIVERS.find((d) => d.match(device)) || null;
}

export async function openStock(device, opts = {}) {
  const driver = driverFor(device);
  if (!driver) throw new Refused("This program doesn't know how to talk to this keyboard's stock firmware.");
  if (!device.opened) await device.open();
  const io = driver.makeIo(device, opts);
  const info = await driver.detect(io);
  return { driver, io, info };
}

export * from "./common.mjs";
