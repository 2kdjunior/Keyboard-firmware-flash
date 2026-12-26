// Prepares the auto-build emulator check: reads stock files, fills in the
// prebuilt Soul V1 files and writes raw images + what the firmware should do.
// usage: node autobuild_prep.mjs OUTDIR BUILD_DIR STOCK_105C FAKE_1057
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from "node:fs";
import { readStockBoard } from "../boardread.mjs";
import { blockFromRead, patchFirmware, parseBlock, BLOCK_SIZE } from "../boardpatch.mjs";
import { BOARD } from "../board.js";

const VERSION = JSON.parse(readFileSync(new URL("../../fw/keyboards/soul-v1/keyboard.json", import.meta.url)))._soul.container.version;

const [outDir, build, stock105c, fake] = process.argv.slice(2);
const cases = {};
function make(name, stockFile, n) {
  const dir = `${outDir}/${name}`;
  mkdirSync(dir, { recursive: true });
  const read = readStockBoard(new Uint8Array(readFileSync(stockFile)));
  if (!read.ok) throw new Error(name + ": " + read.problems.join(" "));
  const { block } = blockFromRead(read, BOARD, name);
  const file = patchFirmware(new Uint8Array(readFileSync(`${build}/soul-v1-k${n}/soul-v1-k${n}-v${VERSION}.bin`)), block);
  copyFileSync(`${build}/soul-v1-k${n}/firmware.elf`, `${dir}/firmware.elf`);
  writeFileSync(`${dir}/raw.bin`, file.subarray(14, file.length - 4));
  const blk = parseBlock(block);
  const matrix = [];
  for (let c = 0; c < 15; c++) for (let r = 0; r < 5; r++) {
    const s = r * read.numCols + c;
    const k = read.slots.indexOf(s);
    if (k >= 0) matrix.push([c, r, k]);
  }
  cases[name] = { dir, numKeys: read.numKeys, cols: read.cols.map((l) => [l.port, l.pin]), rows: read.rows.map((l) => [l.port, l.pin, l.channel]),
    matrix, esc: read.keys.esc, block: Array.from(block), keyLed: blk.keyLed, keymap0: blk.keymap[0] };
  return { block, file, read };
}
make("auto-105c", stock105c, 68);
const { block } = make("auto-1057", fake, 66);
// an unfilled Soul V1 file, a damaged block, and a 68-key block in the 66-key build
const blank = (name, n, mutate) => {
  const dir = `${outDir}/${name}`;
  mkdirSync(dir, { recursive: true });
  copyFileSync(`${build}/soul-v1-k${n}/firmware.elf`, `${dir}/firmware.elf`);
  const raw = new Uint8Array(readFileSync(`${build}/soul-v1-k${n}/firmware.bin`));
  if (mutate) mutate(raw);
  writeFileSync(`${dir}/raw.bin`, raw);
  cases[name] = { dir, numKeys: n };
};
const at = (raw) => { const m = Buffer.from("SOULBRD1"); return Buffer.from(raw).indexOf(m); };
blank("blank", 66);
blank("damaged", 66, (raw) => { raw.set(block, at(raw)); raw[at(raw) + 600] ^= 1; });
const r105 = readStockBoard(new Uint8Array(readFileSync(stock105c)));
blank("wrong-count", 66, (raw) => { raw.set(blockFromRead(r105, BOARD, "x").block, at(raw)); });
writeFileSync(`${outDir}/cases.json`, JSON.stringify({ blockSize: BLOCK_SIZE, cases }, null, 1));
console.log("prepared", Object.keys(cases).join(", "));
