// Checks app/xz.mjs against Python's lzma on random and real data.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { xzDecode, findXz } from "../xz.mjs";

let ok = 0;
function py(code, input) {
  return execFileSync("python3", ["-c", code], { input, maxBuffer: 1 << 26 });
}
const compress = "import lzma,sys;sys.stdout.buffer.write(lzma.compress(sys.stdin.buffer.read(),preset=int(sys.argv[1]) if len(sys.argv)>1 else 6))";
function check(data, label, preset = 6) {
  const xz = execFileSync("python3", ["-c", compress, String(preset)], { input: data, maxBuffer: 1 << 26 });
  const got = xzDecode(new Uint8Array(xz), 0, 1 << 24);
  if (Buffer.compare(Buffer.from(got), Buffer.from(data)) !== 0) throw new Error(`${label}: mismatch`);
  ok++;
}
let seed = 1;
const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) >>> 8) / 16777216;
for (let t = 0; t < 40; t++) {
  const n = Math.floor(rnd() * 70000);
  const kind = t % 4;
  const d = Buffer.alloc(n);
  for (let i = 0; i < n; i++) {
    if (kind === 0) d[i] = Math.floor(rnd() * 256);
    else if (kind === 1) d[i] = "abcab "[Math.floor(rnd() * 6)].charCodeAt(0);
    else if (kind === 2) d[i] = i > 50 && rnd() < 0.9 ? d[i - 1 - Math.floor(rnd() * 40)] : Math.floor(rnd() * 256);
    else d[i] = (i * 7) & 0xff;
  }
  check(d, `random ${t} (${n} bytes)`, [0, 1, 6, 9][t % 4]);
}
check(Buffer.alloc(0), "empty");
// The real Vial definition inside the 105C stock firmware
const stock = process.argv[2];
if (stock) {
  const img = new Uint8Array(readFileSync(stock));
  const at = findXz(img);
  const json = JSON.parse(new TextDecoder().decode(xzDecode(img, at)));
  const want = JSON.parse(py("import lzma,sys;b=open(sys.argv[1],'rb').read();i=b.find(bytes.fromhex('fd377a585a00'));d=lzma.LZMADecompressor();sys.stdout.buffer.write(d.decompress(b[i:]))".replace("sys.argv[1]", JSON.stringify(stock))));
  if (JSON.stringify(json) !== JSON.stringify(want)) throw new Error("vial mismatch");
  console.log("vial: matrix", JSON.stringify(json.matrix), "rows", json.layouts.keymap.length);
  ok++;
}
console.log(`xz_check: ${ok} ok`);
