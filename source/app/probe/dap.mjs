// CMSIS-DAP commands (Arm CMSIS-DAP specification v2.x), the subset needed
// for SWD. Command numbers and reply layouts as in the specification; the
// structure follows DAPjs src/proxy (Arm Limited, MIT licence).
import { ProbeGone } from "./transport.mjs";

export const CMD = { INFO: 0x00, CONNECT: 0x02, DISCONNECT: 0x03, TRANSFER_CONFIGURE: 0x04, TRANSFER: 0x05, TRANSFER_BLOCK: 0x06, WRITE_ABORT: 0x08, RESET_TARGET: 0x0a, SWJ_PINS: 0x10, SWJ_CLOCK: 0x11, SWJ_SEQUENCE: 0x12, SWD_CONFIGURE: 0x13 };
export const INFO = { VENDOR: 0x01, PRODUCT: 0x02, SERIAL: 0x03, PROTOCOL: 0x04, FIRMWARE: 0x09, CAPABILITIES: 0xf0, PACKET_COUNT: 0xfe, PACKET_SIZE: 0xff };
export const ACK = { OK: 1, WAIT: 2, FAULT: 4, NONE: 7 };
// SWJ pins (DAP_SWJ_Pins bit numbers)
export const PIN = { SWCLK: 1 << 0, SWDIO: 1 << 1, NRESET: 1 << 7 };

export class DapError extends Error {
  constructor(message, ack = 0) { super(message); this.ack = ack; }
}

const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const put32 = (a, v) => a.push(v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255);

export class Dap {
  constructor(transport) { this.t = transport; this.packetSize = transport.packetSize || 64; }

  async cmd(bytes) {
    const out = Uint8Array.from(bytes);
    const r = await this.t.xfer(out);
    if (!r || r[0] !== out[0]) throw new ProbeGone("The probe answered something else. Unplug it and plug it back in.");
    return r;
  }
  async info(id) {
    const r = await this.cmd([CMD.INFO, id]);
    const n = r[1];
    if (id === INFO.PACKET_SIZE) return n === 2 ? r[2] | (r[3] << 8) : 0;
    if (id === INFO.PACKET_COUNT || id === INFO.CAPABILITIES) return n >= 1 ? r[2] : 0;
    return new TextDecoder().decode(r.subarray(2, 2 + n)).replace(/\0+$/, "");
  }
  async status(bytes, what) {
    const r = await this.cmd(bytes);
    if (r[1] !== 0) throw new DapError(`The probe refused ${what}.`);
    return r;
  }
  // Ask the probe who it is; set the packet size it supports
  async hello() {
    const id = { vendor: await this.info(INFO.VENDOR), product: await this.info(INFO.PRODUCT), serial: await this.info(INFO.SERIAL), protocol: await this.info(INFO.PROTOCOL), firmware: await this.info(INFO.FIRMWARE) };
    const caps = await this.info(INFO.CAPABILITIES);
    const size = await this.info(INFO.PACKET_SIZE);
    if (size >= 64 && size <= 1024) { this.packetSize = size; this.t.packetSize = size; }
    id.swd = !!(caps & 1);
    id.packetSize = this.packetSize;
    return id;
  }
  async connectSwd() {
    const r = await this.cmd([CMD.CONNECT, 1]);
    if (r[1] !== 1) throw new DapError("The probe cannot do SWD.");
  }
  async disconnect() { await this.cmd([CMD.DISCONNECT]); }
  async clock(hz) { const a = [CMD.SWJ_CLOCK]; put32(a, hz); await this.status(a, "the clock speed"); }
  async transferConfigure(idle = 0, waitRetry = 100, matchRetry = 0) {
    await this.status([CMD.TRANSFER_CONFIGURE, idle, waitRetry & 255, waitRetry >> 8, matchRetry & 255, matchRetry >> 8], "the transfer settings");
  }
  async swdConfigure(cfg = 0) { await this.status([CMD.SWD_CONFIGURE, cfg], "the SWD settings"); }
  // bits: number of bits (1..256), data: bytes LSB first
  async sequence(bits, data) { await this.status([CMD.SWJ_SEQUENCE, bits & 255, ...data], "a line sequence"); }
  // Set/read the SWJ pins: returns the pin levels the probe reads
  async pins(output, select, waitUs = 0) {
    const a = [CMD.SWJ_PINS, output, select]; put32(a, waitUs);
    const r = await this.cmd(a);
    return r[1];
  }
  async writeAbort(v) { const a = [CMD.WRITE_ABORT, 0]; put32(a, v); await this.status(a, "the abort write"); }

  // ops: [{ ap, read, reg (0,4,8,C), value }]; returns the values read
  async transfer(ops) {
    const out = [];
    // keep each command and its reply inside one packet
    let i = 0;
    while (i < ops.length) {
      const req = [CMD.TRANSFER, 0, 0];
      let reads = 0, n = 0;
      while (i < ops.length) {
        const o = ops[i];
        const need = o.read ? 1 : 5;
        if (req.length + need > this.packetSize || 3 + (reads + (o.read ? 1 : 0)) * 4 > this.packetSize) break;
        req.push((o.ap ? 1 : 0) | (o.read ? 2 : 0) | (o.reg & 0xc));
        if (!o.read) put32(req, o.value >>> 0); else reads++;
        i++; n++;
      }
      req[2] = n;
      const r = await this.cmd(req);
      const done = r[1], ack = r[2] & 7;
      if (done !== n || ack !== ACK.OK || (r[2] & 8)) throw new DapError(ackText(ack, r[2]), ack);
      for (let k = 0; k < reads; k++) out.push(le32(r, 3 + 4 * k));
    }
    return out;
  }
  // Repeated access to one register (an AP's DRW): read count words, or write words
  async transferBlock(ap, reg, { read = 0, write = null }) {
    const per = Math.floor((this.packetSize - 5) / 4);
    const out = [];
    const total = write ? write.length : read;
    for (let off = 0; off < total; off += per) {
      const n = Math.min(per, total - off);
      const req = [CMD.TRANSFER_BLOCK, 0, n & 255, n >> 8, (ap ? 1 : 0) | (write ? 0 : 2) | (reg & 0xc)];
      if (write) for (let k = 0; k < n; k++) put32(req, write[off + k]);
      const r = await this.cmd(req);
      const done = r[1] | (r[2] << 8), ack = r[3] & 7;
      if (done !== n || ack !== ACK.OK || (r[3] & 8)) throw new DapError(ackText(ack, r[3]), ack);
      if (!write) for (let k = 0; k < n; k++) out.push(le32(r, 4 + 4 * k));
    }
    return out;
  }
}

function ackText(ack, raw) {
  if (raw & 8) return "The SWD line gave a garbled answer (a loose wire?).";
  if (ack === ACK.WAIT) return "The chip kept saying wait.";
  if (ack === ACK.FAULT) return "The chip refused that access.";
  return "The chip did not answer on SWD.";
}
