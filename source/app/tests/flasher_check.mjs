// The program's flasher against tools/fwtool68.py (same packets byte for
// byte) and against a pretend updater that keeps what it is sent.
// usage: node flasher_check.mjs soul.bin stock.bin
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { parseFirmware, flashPackets, writeImage, frame, BASE } from "../flasher.mjs";

const ok = (c, m) => { if (!c) { console.log("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };
const [soulPath, stockPath] = process.argv.slice(2);
const soul = parseFirmware(readFileSync(soulPath));
const stock = parseFirmware(readFileSync(stockPath));
ok(soul.normal[0] === 0x373b && soul.normal[1] === 0x105c && soul.boot[1] === 0x2027, `Soul file is for 373B:105C / 2027, v${soul.version}`);
ok(stock.normal[1] === 0x105c && stock.boot[1] === 0x2027, `stock file is for 373B:105C / 2027, v${stock.version}`);

// same packets as fwtool68.py
const tool = new URL("../../tools/fwtool68.py", import.meta.url).pathname;
for (const [name, path, f] of [["Soul", soulPath, soul], ["stock", stockPath, stock]]) {
  const py = `import sys,hashlib;sys.path.insert(0,${JSON.stringify(tool.replace(/fwtool68.py$/, ""))});import fwtool68 as t
b=open(${JSON.stringify(path)},'rb').read();s,d=t.flash_packets(t.parse(b)['image']);h=hashlib.sha256(b''.join(s+d)).hexdigest();print(len(s),len(d),h)`;
  const [ns, nd, h] = execFileSync("python3", ["-c", py]).toString().trim().split(" ");
  const { setup, data } = flashPackets(f.image);
  const all = Buffer.concat([...setup, ...data].map((p) => Buffer.from(p)));
  const { createHash } = await import("node:crypto");
  ok(+ns === setup.length && +nd === data.length && createHash("sha256").update(all).digest("hex") === h,
    `${name}: ${data.length} data packets, byte for byte the same as fwtool68.py`);
}

// bad files refused
const bad = (mut, why) => { const b = Uint8Array.from(readFileSync(soulPath)); mut(b); let r = false; try { parseFirmware(b); } catch { r = true; } ok(r, why); };
bad((b) => { b[100] ^= 1; }, "a changed byte is refused (check number)");
bad((b) => { b[13] += 1; }, "a wrong length is refused");
ok((() => { try { parseFirmware(new Uint8Array(10)); } catch { return true; } })(), "a tiny file is refused");

// pretend updater: keeps the flash, checks every packet like the real one
function pretendUpdater(failAt = -1) {
  const flash = new Uint8Array(0x60000).fill(0xff);
  let erased = false, n = 0, started = false;
  const fn = async (p) => {
    if (p[0] !== 0xaa) return null;
    let acc = 0; for (let i = 0; i < 63; i++) acc |= p[i];
    if (acc !== p[63]) return null;
    if (p[1] === 0x02) erased = true;
    if (p[1] === 0x03) {
      if (n++ === failAt) return null;
      const addr = ((p[2] << 24) | (p[3] << 16) | (p[4] << 8) | p[5]) >>> 0;
      if (!erased || addr < BASE) return null;
      flash.set(p.subarray(9, 9 + p[7]), addr - BASE);
    }
    if (p[1] === 0x96) started = true;
    const r = new Uint8Array(64); r[0] = 0xaa; r[1] = p[1]; r[63] = p[63];
    return r;
  };
  return { fn, flash, get started() { return started; } };
}
const u = pretendUpdater();
const steps = [];
await writeImage(u.fn, soul.image, (f, t) => steps.push([f, t]), async () => {});
ok(Buffer.from(u.flash.subarray(0, soul.image.length)).equals(Buffer.from(soul.image)) && u.started, "pretend updater holds exactly the image and was told to start it");
ok(steps.at(-1)[0] === 1 && steps.some(([, t]) => t === "Writing"), "progress reported up to 100%");
const f = pretendUpdater(50);
let msg = "";
try { await writeImage(f.fn, soul.image, () => {}, async () => {}); } catch (e) { msg = e.message; }
ok(/stopped at 51/.test(msg) && !f.started, "a failed write stops, says where, and never starts a half-written firmware");
const dead = async () => null;
msg = "";
try { await writeImage(dead, soul.image, () => {}, async () => {}); } catch (e) { msg = e.message; }
ok(/Nothing was written/.test(msg), "no updater answer: stops before erasing");
ok(frame([0xaa, 0x96])[63] === (0xaa | 0x96), "check byte = OR of the packet");
