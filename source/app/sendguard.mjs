// Refuse, at the lowest level, any HID report or USB transfer this program
// must never send (FORBIDDEN_COMMANDS in devices.mjs, e.g. anything to a
// Razer keyboard and Razer's bootloader read command 0x10/0x83). Wraps
// HIDDevice.sendReport / sendFeatureReport and USBDevice outbound transfers
// once, so no page or module can get around it by mistake.
import { forbiddenCommand } from "./devices.mjs";

const refuse = (rule) => Promise.reject(new Error(`Not sent: ${rule.why}`));
const bytesOf = (data) => (data == null ? new Uint8Array() : data);

export function installSendGuard(proto = globalThis.HIDDevice?.prototype) {
  if (!proto || proto.__soulGuard) return false;
  for (const m of ["sendReport", "sendFeatureReport"]) {
    const orig = proto[m];
    if (typeof orig !== "function") continue;
    proto[m] = function (reportId, data) {
      const rule = forbiddenCommand(this.vendorId, reportId, data);
      if (rule) return refuse(rule);
      return orig.call(this, reportId, data);
    };
  }
  Object.defineProperty(proto, "__soulGuard", { value: true });
  return true;
}

// WebUSB: Razer is refused on every outbound transfer, the same as HID.
export function installUsbSendGuard(proto = globalThis.USBDevice?.prototype) {
  if (!proto || proto.__soulUsbGuard) return false;
  const wrap = (m, dataAt) => {
    const orig = proto[m];
    if (typeof orig !== "function") return;
    proto[m] = function (...args) {
      const rule = forbiddenCommand(this.vendorId, 0, bytesOf(args[dataAt]));
      if (rule) return refuse(rule);
      return orig.apply(this, args);
    };
  };
  wrap("controlTransferOut", 1);
  wrap("transferOut", 1);
  wrap("isochronousTransferOut", 1);
  Object.defineProperty(proto, "__soulUsbGuard", { value: true });
  return true;
}
installSendGuard();
installUsbSendGuard();
