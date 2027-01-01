// How the program talks to a debug probe: CMSIS-DAP v2 over WebUSB (vendor
// interface with two bulk endpoints) or CMSIS-DAP v1 over WebHID (64-byte
// reports). Modelled on DAPjs (Arm Limited, MIT licence,
// https://github.com/ARMmbed/dapjs, src/transport/webusb.ts and hid.ts):
// same interface choice (class 0xFF with endpoints, "CMSIS-DAP" in its name
// first), same one-command-one-reply exchange. Rewritten here; no DAPjs code
// is copied verbatim.

// Probes the program offers in the USB picker and the Windows program allows.
// Keep in step with PROBES in desktop/main.js (app/tests/probe_check.mjs checks).
export const PROBE_USB = [
  { vendorId: 0x2e8a, productId: 0x000c, name: "Raspberry Pi Debug Probe, or a Pico running debugprobe" },
  { vendorId: 0x1a86, productId: 0x8012, name: "WCH-LinkE in ARM (CMSIS-DAP) mode" },
  { vendorId: 0x0d28, productId: 0x0204, name: "DAPLink / mbed CMSIS-DAP" },
];
// CMSIS-DAP v1 probes are HID devices with "CMSIS-DAP" in their product name
export const isProbeHid = (d) => /CMSIS-DAP/i.test(d.productName || "") || PROBE_USB.some((p) => p.vendorId === d.vendorId && p.productId === d.productId);
export const isProbeUsb = (d) => PROBE_USB.some((p) => p.vendorId === d.vendorId && p.productId === d.productId) || /CMSIS-DAP/i.test(d.productName || "");

// One physical probe can be listed by both WebUSB and WebHID. Count it once
// only when both listings carry the same serial number. WebHID does not give
// a serial number, so one USB listing and one HID listing cannot be shown to
// be the same probe and are treated as two.
export function twoProbes(usb, hid) {
  if (usb.length > 1 || hid.length > 1) return true;
  if (!usb.length || !hid.length) return false;
  const u = usb[0], h = hid[0];
  return !(u.serialNumber && h.serialNumber && u.vendorId === h.vendorId && u.productId === h.productId && u.serialNumber === h.serialNumber);
}

export class ProbeGone extends Error {}

// CMSIS-DAP v2: WebUSB bulk
export class UsbTransport {
  constructor(device) { this.dev = device; this.packetSize = 64; this.kind = "CMSIS-DAP v2 (USB)"; }
  async open() {
    const d = this.dev;
    if (!d.opened) await d.open();
    if (!d.configuration) await d.selectConfiguration(1);
    const vendor = (a) => a.interfaceClass === 0xff && a.endpoints.some((e) => e.direction === "in" && e.type === "bulk") && a.endpoints.some((e) => e.direction === "out" && e.type === "bulk");
    let pick = null;
    for (const itf of d.configuration.interfaces)
      for (const a of itf.alternates)
        if (vendor(a) && (!pick || (/CMSIS-DAP/i.test(a.interfaceName || "") && !/CMSIS-DAP/i.test(pick.a.interfaceName || "")))) pick = { itf, a };
    if (!pick) throw new Error("This USB device has no CMSIS-DAP v2 interface. Is it a debug probe?");
    this.iface = pick.itf.interfaceNumber;
    await d.claimInterface(this.iface);
    if (pick.a.alternateSetting) await d.selectAlternateInterface(this.iface, pick.a.alternateSetting);
    // The first bulk IN/OUT pair is the DAP one (a third endpoint is SWO)
    this.epOut = pick.a.endpoints.find((e) => e.direction === "out" && e.type === "bulk");
    this.epIn = pick.a.endpoints.find((e) => e.direction === "in" && e.type === "bulk");
    this.packetSize = this.epIn.packetSize || 64;
  }
  async xfer(cmd) {
    let r = await this.dev.transferOut(this.epOut.endpointNumber, cmd);
    if (r.status !== "ok") throw new ProbeGone("The probe did not take a command.");
    r = await this.dev.transferIn(this.epIn.endpointNumber, this.packetSize);
    if (r.status !== "ok" || !r.data) throw new ProbeGone("The probe did not answer.");
    return new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength);
  }
  async close() { try { await this.dev.releaseInterface(this.iface); await this.dev.close(); } catch { /* unplugged */ } }
}

// CMSIS-DAP v1: WebHID, one output report per command, one input report back
export class HidTransport {
  constructor(device, { timeoutMs = 3000 } = {}) { this.dev = device; this.packetSize = 64; this.kind = "CMSIS-DAP v1 (HID)"; this.waiting = null; this.stale = false; this.timeoutMs = timeoutMs; }
  async open() {
    const d = this.dev;
    if (!d.opened) await d.open();
    this.onReport = (e) => {
      // A reply that arrives after its command timed out, and before the next command is sent
      if (this.stale) { this.stale = false; return; }
      const w = this.waiting; this.waiting = null;
      w?.(new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength));
    };
    d.addEventListener("inputreport", this.onReport);
  }
  async xfer(cmd) {
    // Give a late reply from the timed-out command a moment to arrive and be dropped.
    // If none comes, the previous command never answered: this command keeps its own reply.
    if (this.stale) {
      const until = Date.now() + Math.min(50, this.timeoutMs);
      while (this.stale && Date.now() < until) await new Promise((r) => setTimeout(r, 5));
      this.stale = false;
    }
    const out = new Uint8Array(this.packetSize);
    out.set(cmd.subarray(0, this.packetSize));
    const reply = new Promise((res, rej) => {
      this.waiting = res;
      setTimeout(() => { if (this.waiting === res) { this.waiting = null; this.stale = true; rej(new ProbeGone("The probe did not answer.")); } }, this.timeoutMs);
    });
    await this.dev.sendReport(0, out);
    return reply;
  }
  async close() { try { this.dev.removeEventListener("inputreport", this.onReport); await this.dev.close(); } catch { /* unplugged */ } }
}
