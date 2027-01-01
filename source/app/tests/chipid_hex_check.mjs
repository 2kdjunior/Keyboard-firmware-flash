// Identification refuses a damaged Intel HEX the same way fwcheck.mjs does.
// usage: node chipid_hex_check.mjs
import { fingerprint } from "../chipid.mjs";
import { checkFirmwareFile } from "../fwcheck.mjs";

const ok = (c, m) => { if (!c) { console.log("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };
const enc = (s) => new TextEncoder().encode(s);

function rec(len, addr, type, data) {
  const body = [len, (addr >> 8) & 255, addr & 255, type, ...data];
  const sum = (256 - (body.reduce((s, x) => s + x, 0) & 255)) & 255;
  return ":" + [...body, sum].map((x) => x.toString(16).toUpperCase().padStart(2, "0")).join("");
}

function armHex() {
  const img = new Uint8Array(0x400);
  const dv = new DataView(img.buffer);
  dv.setUint32(0, 0x20008000, true);
  dv.setUint32(4, 0x08000211, true);
  for (let i = 2; i < 64; i++) if (i < 7 || i > 10) dv.setUint32(i * 4, 0x08000201, true);
  img.set([0x10, 0xb5], 0x200);
  img.set([0x10, 0xb5], 0x210);
  const lines = [rec(2, 0, 4, [0x08, 0x00])];
  for (let o = 0; o < img.length; o += 16) lines.push(rec(16, o, 0, [...img.subarray(o, o + 16)]));
  lines.push(":00000001FF");
  return lines;
}

function refused(bytes, name, what) {
  const r = fingerprint(bytes, { name });
  ok(r.wrapper !== "Intel HEX", `${what}: identification does not unwrap it as Intel HEX (${r.wrapper}, ${r.arch})`);
  const fw = checkFirmwareFile(bytes, name);
  ok(!(fw.lines || []).some((l) => l.startsWith("File type: Intel HEX")), `${what}: fwcheck still refuses it: ${(fw.lines || []).join(" | ")}`);
}

{
  const lines = armHex();
  const good = fingerprint(enc(lines.join("\n")), { name: "fw.hex" });
  ok(good.wrapper === "Intel HEX" && good.arch === "arm" && good.base === 0x08000000,
    `a correct Intel HEX file is still identified: ${good.wrapper} ${good.arch} @ ${good.base}`);
}
{
  const lines = armHex();
  lines[2] = lines[2].slice(0, -2) + "00";
  refused(enc(lines.join("\n")), "sum.hex", "a wrong Intel HEX checksum");
}
{
  const lines = armHex();
  lines[2] = lines[2].slice(0, 20);
  refused(enc(lines.join("\n")), "short.hex", "a short Intel HEX line");
}
{
  refused(enc(":\n" + armHex().join("\n")), "odd.hex", "an odd Intel HEX line");
}
{
  refused(enc([":00000004FC", ...armHex()].join("\n")), "short-ela.hex", "a short extended-address Intel HEX record");
}
{
  const lines = armHex();
  lines[1] = ":10" + lines[1].slice(3, -2) + "GG";
  refused(enc(lines.join("\n")), "nonhex.hex", "an Intel HEX line with a non-hex byte");
}
{
  let threw = false;
  try { fingerprint(enc(":\n" + armHex().join("\n")), { name: "odd.hex" }); } catch { threw = true; }
  ok(!threw, "a damaged Intel HEX file does not throw during identification");
}
