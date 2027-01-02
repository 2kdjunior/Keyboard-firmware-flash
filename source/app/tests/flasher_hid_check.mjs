// MadLions HID exchange and file checks that do not need a stock firmware file.
// usage: node flasher_hid_check.mjs [soul.bin]
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { parseFirmware, writeImage, hidExchange, updaterReply, frame, BASE } from "../flasher.mjs";
import { FIRMWARE, FIRMWARE_V1 } from "../devices.mjs";
import { checked } from "../soulparts.mjs";
import { KEYCHRON_VARIANTS } from "../keychron_models.mjs";
import { MODELS as WOOTING } from "../wooting.mjs";
import { HPM_SOUL } from "../opencase.mjs";

const ok = (c, m) => { if (!c) { console.log("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };
const soulPath = process.argv[2] || new URL("../firmware/Soul68HE-v2.19.bin", import.meta.url);
const soul = parseFirmware(readFileSync(soulPath));
ok(soul.boot[0] === 0x373b && soul.boot[1] === 0x2027, "bundled Soul file names update mode 373B:2027");
const sha = (b) => createHash("sha256").update(b).digest("hex");
ok(sha(readFileSync(soulPath)) === FIRMWARE[0x105c].sha256, "bundled Soul 68 HE file matches its SHA-256");
for (const n of FIRMWARE_V1.keys) {
  const bytes = readFileSync(new URL("../" + FIRMWARE_V1.file(n), import.meta.url));
  ok(sha(bytes) === FIRMWARE_V1.sha256[n], `bundled Soul V1 ${n}-key file matches its SHA-256`);
}
{
  const damaged = Uint8Array.from(readFileSync(soulPath));
  damaged[20] ^= 1;
  let threw = false;
  try { await checked(damaged, FIRMWARE[0x105c].sha256, FIRMWARE[0x105c].file); } catch { threw = true; }
  ok(threw, "a damaged bundled Soul file is refused before it is written");
}
for (const v of KEYCHRON_VARIANTS) {
  const bytes = readFileSync(new URL("../" + v.file, import.meta.url));
  ok(!!v.sha256 && sha(bytes) === v.sha256, `bundled ${v.name} file matches its SHA-256`);
}
for (const m of Object.values(WOOTING)) {
  if (!m.firmware) continue;
  const bytes = readFileSync(new URL("../" + m.firmware.file, import.meta.url));
  ok(sha(bytes) === m.firmware.sha256, `bundled ${m.name} file matches its SHA-256`);
}
{
  const bytes = readFileSync(new URL("../" + HPM_SOUL.file, import.meta.url));
  ok(sha(bytes) === HPM_SOUL.sha256, "bundled Soul HPM file matches its SHA-256");
  const m480 = readFileSync(new URL("../firmware/m480/Soul-M480-v1.22.0.bin", import.meta.url));
  ok(sha(m480) === "7ce370f81a939693787983af1f88b7764f125e3e066e74ed9f1cf073b59cffb2", "bundled Soul M480 file matches its SHA-256");
  const sl = readFileSync(new URL("../firmware/hpm/Soul-HPM-SparkLink-v1.22.0.bin", import.meta.url));
  ok(sha(sl) === "0683d836bbf932f15b8681c25207e2a7ba60a6f4c3ba161e2075990be44750af", "bundled Soul HPM SparkLink file matches its SHA-256");
}

function pack(image, { normal = [0x373b, 0x105c], boot = [0x373b, 0x2027] } = {}) {
  const b = new Uint8Array(14 + image.length + 4);
  const dv = new DataView(b.buffer);
  dv.setUint16(0, normal[0]); dv.setUint16(2, normal[1]); dv.setUint16(4, boot[0]); dv.setUint16(6, boot[1]);
  b[8] = 2; b[9] = 0x19; dv.setUint32(10, image.length);
  b.set(image, 14);
  let s = 0; for (const x of image) s = (s + x) >>> 0;
  dv.setUint32(14 + image.length, (0x55555555 - s) >>> 0);
  return b;
}
function image({ sp = 0x2001ffe0, reset = BASE + 0x101, len = 1024 } = {}) {
  const img = new Uint8Array(len);
  const dv = new DataView(img.buffer);
  dv.setUint32(0, sp, true); dv.setUint32(4, reset, true);
  return img;
}
const refused = (bytes, why) => {
  let threw = false;
  try { parseFirmware(bytes); } catch { threw = true; }
  ok(threw, why);
};
ok(parseFirmware(pack(image())).normal[1] === 0x105c, "a well-formed image is accepted");
refused(pack(image({ reset: BASE + 0x100 })), "an even reset vector is refused");
refused(pack(image({ sp: 0x20050000 })), "a stack above RAM is refused");
ok((() => { try { return parseFirmware(pack(image({ sp: 0x20030000 }))).image.length === 1024; } catch { return false; } })(), "a stack inside the fwtool68 RAM range is accepted");
refused(pack(image({ len: 256 })), "an image under 512 bytes is refused");

function pretendDevice({ stray = false } = {}) {
  const listeners = [];
  let erased = false;
  return {
    addEventListener(_t, f) { listeners.push(f); },
    removeEventListener(_t, f) { const i = listeners.indexOf(f); if (i >= 0) listeners.splice(i, 1); },
    listenerCount: () => listeners.length,
    async sendReport(_id, pkt) {
      const p = pkt instanceof Uint8Array ? pkt : new Uint8Array(pkt);
      const reply = (bytes) => {
        const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        for (const f of [...listeners]) f({ data });
      };
      if (stray) reply(Uint8Array.from([0x01, 0x02, 0x03]));
      if (p[0] !== 0xaa) return;
      if (p[1] === 0x02) erased = true;
      if (p[1] === 0x03 && !erased) return;
      const r = new Uint8Array(64); r[0] = 0xaa; r[1] = p[1]; r[63] = p[63];
      queueMicrotask(() => reply(r));
    },
  };
}

{
  const dev = pretendDevice({ stray: true });
  const xfer = hidExchange(dev, 64, 200, { accept: updaterReply });
  let err = null;
  await writeImage(xfer, soul.image, () => {}, async () => {}).catch((e) => { err = e; });
  ok(!err, "a stray non-0xAA report is skipped when updaterReply is set: " + (err?.message || "written"));
  xfer.close();
  ok(dev.listenerCount() === 0, "close removes the inputreport listener");
}
{
  const dev = pretendDevice({ stray: true });
  const xfer = hidExchange(dev, 64, 200);
  let err = null;
  await writeImage(xfer, soul.image, () => {}, async () => {}).catch((e) => { err = e; });
  ok(!!err && /Writing stopped|did not answer/.test(err.message), "without a filter a stray report stops the write: " + (err?.message || "wrote"));
  xfer.close();
}
{
  const listeners = [];
  const dev = {
    addEventListener(_t, f) { listeners.push(f); },
    removeEventListener(_t, f) { const i = listeners.indexOf(f); if (i >= 0) listeners.splice(i, 1); },
    async sendReport() {},
  };
  const xfer = hidExchange(dev, 64, 30, { accept: updaterReply });
  const first = xfer(frame([0xaa, 0x01]));
  await new Promise((r) => setTimeout(r, 50));
  ok(await first === null, "a missing answer times out");
  const late = new Uint8Array(64); late[0] = 0xaa;
  for (const f of listeners) f({ data: new DataView(late.buffer) });
  const second = xfer(frame([0xaa, 0x02]));
  await new Promise((r) => setTimeout(r, 10));
  const good = new Uint8Array(64); good[0] = 0xaa; good[1] = 0x02;
  for (const f of listeners) f({ data: new DataView(good.buffer) });
  const got = await second;
  ok(got && got[1] === 0x02, "a late report after a timeout is not taken as the next answer");
  xfer.close();
}
{
  const listeners = [];
  const dev = {
    addEventListener(_t, f) { listeners.push(f); },
    removeEventListener(_t, f) { const i = listeners.indexOf(f); if (i >= 0) listeners.splice(i, 1); },
    async sendReport() { throw new Error("the keyboard went away"); },
  };
  const xfer = hidExchange(dev, 64, 200, { accept: updaterReply });
  let err = null;
  try { await xfer(frame([0xaa, 0x01])); } catch (e) { err = e; }
  ok(err && /went away/.test(err.message), "a send that fails is reported: " + (err?.message || "no error"));
  const late = new Uint8Array(64); late[0] = 0xaa;
  for (const f of listeners) f({ data: new DataView(late.buffer) });
  xfer.close();
  ok(listeners.length === 0, "a failed send still lets the exchange close");
}
