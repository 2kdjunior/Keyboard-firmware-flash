// UF2 maker / reader (app/uf2.mjs) and its Python twin (tools/uf2pack.py):
// round trips, chipid reading our files, the stock-file guard, byte-for-byte
// agreement between JavaScript and Python, and a real Soul build packed.
// Run: node app/tests/uf2_check.mjs
import { packUf2, readUf2, unpackUf2, checkAgainstStock, linkedFor, UF2_SOUL_FAMILIES } from "../uf2.mjs";
import { fingerprint } from "../chipid.mjs";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..", "..");
let fails = 0;
const ok = (c, m) => { console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) fails++; };
const put32 = (a, o, v) => { a[o] = v & 255; a[o + 1] = (v >>> 8) & 255; a[o + 2] = (v >>> 16) & 255; a[o + 3] = (v >>> 24) & 255; };

// A Cortex-M program linked at base: start table, handlers, some code
function prog(base, len = 5000) {
  const a = new Uint8Array(len);
  for (let i = 0x200; i < len; i += 2) { a[i] = 0x00; a[i + 1] = 0xbf; }
  put32(a, 0, 0x20008000); put32(a, 4, base + 0x211);
  for (let i = 2; i < 64; i++) if (i < 7 || i > 10) put32(a, i * 4, i === 13 ? 0 : base + 0x201);
  a.set([0x10, 0xb5], 0x200); a.set([0x10, 0xb5], 0x210);
  for (const [i, c] of [0x40023800, 0x40023c00, 0x40020000, 0x40020800, 0x40012000, 0x40026400].entries()) put32(a, 0x400 + i * 4, c);
  return a;
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "uf2check-"));
const py = (...args) => { try { return { out: execFileSync("python3", ["-I", path.join(root, "tools", "uf2pack.py"), ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }), code: 0 }; } catch (e) { return { out: (e.stdout || "") + (e.stderr || ""), code: e.status }; } };

// 1. Round trip
const base = 0x08008000, fam = UF2_SOUL_FAMILIES.stm32f4.id;
const p = prog(base);
const u = packUf2(p, { base, familyId: fam });
ok(u.length === Math.ceil(p.length / 256) * 512, `size: ${u.length / 512} blocks of 512 for ${p.length} bytes`);
const r = readUf2(u);
ok(r.ok && r.familyId === fam && r.start === base && r.end === base + Math.ceil(p.length / 256) * 256, `read back: family 0x${r.familyId.toString(16)}, 0x${r.start.toString(16)}..0x${r.end.toString(16)}, ${r.problems.length} problems`);
const back = unpackUf2(u);
ok(back.base === base && back.data.subarray(0, p.length).every((x, i) => x === p[i]) && back.data.subarray(p.length).every((x) => x === 0), "unpack gives the same program (the tail of the last block is zeros)");
ok(linkedFor(p, base) && !linkedFor(p, 0x08040000), "linked-for check: right base yes, far-away base no");

// 2. chipid reads it as a UF2 holding an STM32F4-style program at the right place
const f = fingerprint(u, { name: "soul.uf2" });
ok(/UF2/.test(f.wrapper) && f.uf2Family?.id === fam && f.base === base && f.family === "stf4", `chipid: ${f.wrapper}, family ${f.family}, base 0x${(f.base ?? 0).toString(16)}`);

// 3. Bad files are caught
const bad = u.slice(); bad[512 + 1] ^= 0xff;
ok(readUf2(bad).problems.some((x) => /bad magic/.test(x)) && readUf2(bad).problems.some((x) => /blocks present/.test(x)), "broken magic -> block dropped and reported");
const mixed = u.slice(); put32(mixed, 512 + 28, 0x12345678);
ok(readUf2(mixed).problems.some((x) => /more than one family/.test(x)), "mixed family IDs reported");
const cut = u.subarray(0, u.length - 512);
ok(readUf2(cut).problems.some((x) => /blocks present/.test(x)), "missing last block reported");
let threw = 0;
for (const opt of [{ base: 1, familyId: fam }, { base }, { base, familyId: fam, payload: 3 }]) { try { packUf2(p, opt); } catch { threw++; } }
ok(threw === 3, "pack refuses odd base, missing family, odd payload");

// 4. The stock-file guard: a made-up maker file at 0x08008000..0x08048000, own family ID
const stockFam = 0x5a17f0e5;
const stock = packUf2(new Uint8Array(0x40000).fill(0x5a), { base: 0x08008000, familyId: stockFam });
const mine = packUf2(p, { base: 0x08008000, familyId: stockFam });
ok(checkAgainstStock(mine, stock).ok, "same family, inside the stock range -> ok");
ok(!checkAgainstStock(packUf2(p, { base: 0x08008000, familyId: fam }), stock).ok, "other family -> refused");
ok(!checkAgainstStock(packUf2(prog(0x08000000), { base: 0x08000000, familyId: stockFam }), stock).ok, "starts below the stock file (loader area) -> refused");
ok(!checkAgainstStock(packUf2(new Uint8Array(0x40100).fill(1), { base: 0x08008000, familyId: stockFam }), stock).ok, "runs past the end of the stock range -> refused");

// 5. Python makes the same bytes, and its --like guard agrees
const binPath = path.join(tmp, "soul.bin"), stockPath = path.join(tmp, "stock.uf2"), outPy = path.join(tmp, "py.uf2");
fs.writeFileSync(binPath, p); fs.writeFileSync(stockPath, stock);
let res = py("pack", binPath, outPy, "--base", "0x08008000", "--family", "STM32F4");
ok(res.code === 0 && Buffer.compare(fs.readFileSync(outPy), Buffer.from(u)) === 0, "Python pack == JavaScript pack, byte for byte");
res = py("pack", binPath, outPy, "--like", stockPath);
ok(res.code === 0 && Buffer.compare(fs.readFileSync(outPy), Buffer.from(mine)) === 0, "Python --like takes the stock family and base, same bytes as JavaScript");
res = py("pack", binPath, outPy, "--like", stockPath, "--family", "STM32F4");
ok(res.code === 2, "Python --like with a different --family -> refused");
fs.writeFileSync(binPath, prog(0x08000000));
res = py("pack", binPath, outPy, "--like", stockPath, "--base", "0x08000000");
ok(res.code === 2, "Python --like below the stock range -> refused");
res = py("pack", binPath, outPy, "--base", "0x08040000", "--family", "STM32F4");
ok(res.code === 2 && /not linked/.test(res.out), "Python refuses a program not linked for the base");
res = py("info", stockPath);
ok(res.code === 0 && /family 0x5A17F0E5/.test(res.out), `Python info: ${res.out.trim()}`);

// 6. A real Soul build (Keychron K2 HE, STM32F401, linked at 0x08000000)
const real = path.join(root, "app", "firmware", "keychron", "Soul-Keychron-K2-HE-ANSI-v2.09.bin");
if (fs.existsSync(real)) {
  const b = new Uint8Array(fs.readFileSync(real));
  const uu = packUf2(b, { base: 0x08000000, familyId: fam });
  const fr = fingerprint(uu, { name: "k2.uf2" });
  ok(linkedFor(b, 0x08000000) && fr.base === 0x08000000 && fr.family === "stf4" && readUf2(uu).ok, `real Soul K2 HE build packs and reads back (${uu.length / 512} blocks, chipid: ${fr.family})`);
} else console.log("skip real Soul build (not present)");

fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails ? `${fails} FAILED` : "all ok");
process.exit(fails ? 1 : 0);
