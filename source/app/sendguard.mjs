// Refuse, at the lowest level, any HID report this program must never send
// (FORBIDDEN_COMMANDS in devices.mjs, e.g. anything to a Razer keyboard and
// Razer's bootloader read command 0x10/0x83). Wraps HIDDevice.sendReport and
// sendFeatureReport once, so no page or module can get around it by mistake.
import { forbiddenCommand } from "./devices.mjs";

export function installSendGuard(proto = globalThis.HIDDevice?.prototype) {
  if (!proto || proto.__soulGuard) return false;
  for (const m of ["sendReport", "sendFeatureReport"]) {
    const orig = proto[m];
    if (typeof orig !== "function") continue;
    proto[m] = function (reportId, data) {
      const rule = forbiddenCommand(this.vendorId, reportId, data);
      if (rule) return Promise.reject(new Error(`Not sent: ${rule.why}`));
      return orig.call(this, reportId, data);
    };
  }
  Object.defineProperty(proto, "__soulGuard", { value: true });
  return true;
}
installSendGuard();
