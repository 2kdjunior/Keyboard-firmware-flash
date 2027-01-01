// Intel HEX reading in app/fwcheck.mjs. usage: node fwcheck_check.mjs
import { checkFirmwareFile } from "../fwcheck.mjs";

const ok = (c, m) => { if (!c) { console.log("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };
const enc = (s) => new TextEncoder().encode(s);

function rec(len, addr, type, data) {
  const body = [len, (addr >> 8) & 255, addr & 255, type, ...data];
  const sum = (256 - (body.reduce((s, x) => s + x, 0) & 255)) & 255;
  return ":" + [...body, sum].map((x) => x.toString(16).toUpperCase().padStart(2, "0")).join("");
}

const img = new Uint8Array(32);
const dv = new DataView(img.buffer);
dv.setUint32(0, 0x20010000, true);
dv.setUint32(4, 0x08000101, true);
const good = [rec(2, 0, 4, [0x08, 0x00]), rec(16, 0, 0, [...img.subarray(0, 16)]), rec(16, 16, 0, [...img.subarray(16)]), ":00000001FF"].join("\n");

{
  let threw = false, r = null;
  try { r = checkFirmwareFile(enc(":\n" + good), "short.hex"); } catch { threw = true; }
  ok(!threw, "a short Intel HEX line does not throw");
  ok(r && !(r.lines || []).some((l) => l.startsWith("File type: Intel HEX")), "a short Intel HEX line is not read as a good HEX file: " + (r?.lines || []).join(" | "));
}
{
  let threw = false;
  try { checkFirmwareFile(enc(":0\n"), "odd.hex"); } catch { threw = true; }
  ok(!threw, "an odd Intel HEX line does not throw");
}
{
  const lines = good.split("\n");
  lines[1] = lines[1].slice(0, -2) + "00";
  const r = checkFirmwareFile(enc(lines.join("\n")), "sum.hex");
  ok(!r.lines.some((l) => l.startsWith("File type: Intel HEX")), "a wrong Intel HEX checksum is not accepted as a good HEX file: " + r.lines.join(" | "));
}
{
  const r = checkFirmwareFile(enc(good), "ok.hex");
  ok(r.lines.some((l) => l.startsWith("File type: Intel HEX")), "a correct Intel HEX file is still read: " + r.lines[0]);
}
{
  let threw = false, r = null;
  try { r = checkFirmwareFile(enc([":00000004FC", good].join("\n")), "short-ela.hex"); } catch { threw = true; }
  ok(!threw, "a short extended-address Intel HEX record does not throw");
  ok(r && !(r.lines || []).some((l) => l.startsWith("File type: Intel HEX")), "a short extended-address record is not read as a good HEX file: " + (r?.lines || []).join(" | "));
}
