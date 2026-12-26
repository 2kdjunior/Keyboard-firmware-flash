// app/sonixauto.mjs: Soul finds its places in a stock file of the Sonix
// family by itself. A made-up build with addresses of its own must give
// exactly those, every broken copy must be refused, and Soul's code moved
// there must be the same bytes the compiler makes for that place.
// The public AULA V1.52 file (never in this repo) is checked when it is here:
//   SONIX_V152=/path/v152.bin node app/tests/sonix_auto_check.mjs
import { readFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { applyOverlay, installImage, putStockBack, hidTransport, decodeOverlay, encodeBL, sha256hex, IMAGE_SIZE, SonixRefused } from "../sonix.mjs";
import { findPlaces, relocate, autoRecipe, startValues, idsInFile } from "../sonixauto.mjs";
import { FakeSonix } from "../fake_sonix.mjs";

const root = new URL("../../", import.meta.url).pathname;
let n = 0, fails = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log("FAIL", m); } };
const overlay = decodeOverlay(JSON.parse(readFileSync(`${root}app/firmware/sonix/soul-sonix-overlay.json`, "utf8")));
const eq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// A made-up build: the shapes at places of its own, nothing of a maker's
function build(o = {}) {
  const at = { sp: 0x20006a08, main: 0x11200, target: 0x7100, route: 0x4c10, press: 0x4d90, release: 0x4dc0, emit: 0xf000, tick: 0x3a00, read: 0x39e0, isr: 0xe100,
    table: 0x13006, slots: 0x12f5e, key: 0x20000074, held: 0x20002f41, clock: 0x20000400, end: 0x15004, scatter: 0x14f00, vid: 0x0c45, pid: 0x8092, ...o };
  const b = new Uint8Array(IMAGE_SIZE);
  const w16 = (p, v) => { b[p] = v & 255; b[p + 1] = v >> 8; }, w32 = (p, v) => { w16(p, v & 0xffff); w16(p + 2, v >>> 16); };
  const hexs = (p, t) => t.split(/\s+/).forEach((h, i) => { b[p + i] = parseInt(h, 16); });
  let pool = at.route + 0x200;
  const ldr = (p, reg, v) => { w32(pool, v); w16(p, 0x4800 | (reg << 8) | ((pool - ((p + 4) & ~3)) >> 2)); pool += 4; };
  const ldrw = (p, reg, v) => { w32(pool, v); w16(p, 0xf8df); w16(p + 2, (reg << 12) | (pool - ((p + 4) & ~3))); pool += 4; };
  w32(0, at.sp); w32(4, 0x205); w32(15 * 4, at.isr | 1); b.set([0x55, 0x55, 0xaa, 0xaa], 0x7dffc);
  let x = 99; for (let p = 0x300; p < 0x2000; p++) { x = (x * 1103515245 + 12345) >>> 0; b[p] = (x >>> 24) & 0x3f; }   // no shape and no pool load in it
  b.set(encodeBL(at.main, at.target), at.main); b.set(encodeBL(at.main + 4, 0x2100), at.main + 4); hexs(at.main + 8, "fa e7");
  ldr(at.route, 2, at.table); ldr(at.route + 2, 4, at.key); hexs(at.route + 4, "12 f8 03 b0 84 f8 00 b0"); ldr(at.route + 12, 2, at.slots); hexs(at.route + 14, "12 f8 03 c0");
  hexs(at.press, "96 2a 10 d3"); ldrw(at.press + 4, 12, at.held); hexs(at.press + 8, "77 5c 1c f8 00 30 3b 42 09 d1 84 f8 00 b0"); ldr(at.press + 22, 1, at.key + 4); hexs(at.press + 24, "81 f8 00 90 3b 43 0c f8 00 30 01 25");
  hexs(at.release, "96 2a fc d8"); ldr(at.release + 4, 3, o.held2 ?? at.held); hexs(at.release + 6, "71 5c 1a 5c 0a 42 f7 d0 84 f8 00 b0"); ldr(at.release + 18, 5, at.key + 4); hexs(at.release + 20, "85 f8 00 80 8a 43 1a 54 01 25");
  pool = at.emit + 0x80;
  hexs(at.emit, "2d e9 f0 5f"); ldr(at.emit + 4, 7, o.base ?? at.key - 4); ldr(at.emit + 6, 6, 0x13500); hexs(at.emit + 8, "3a 46 38 79 12 7a a0 f1 e0 03 01 24 00 f0 07 01 07 f1 52 05 07 2b");
  pool = at.tick + 0x20;
  ldr(at.tick, 0, at.clock); hexs(at.tick + 2, "41 68 02 78 11 44 41 60 70 47");
  pool = at.read + 0x10;
  ldr(at.read, 0, o.clock2 ?? at.clock); hexs(at.read + 2, "40 68 70 47");
  hexs(at.isr, "10 b5"); b.set(encodeBL(at.isr + 2, o.isrTo ?? at.tick), at.isr + 2); hexs(at.isr + 6, "10 bd");
  const KEYS = [0x29, 0x1e, 0x1a, 0xe1, 0x2b, 0, 0x04, 0x16, 0x07, 0x2c, ...Array.from({ length: 26 }, (_, i) => 4 + i).filter((k) => ![0x1a, 4, 0x16, 7].includes(k)), 0xe5, 0x52, 0x51];
  KEYS.forEach((k, i) => { b[at.table + 3 * i] = k; });
  if (o.twice) b[at.table + 125] = 0x1a;
  // start-up table: packed values with the USB descriptor in them, then zeros up to the stack
  const vals = new Uint8Array(0x40); vals.set([0x12, 1, 0, 2, 0, 0, 0, 0x40, at.vid & 255, at.vid >> 8, at.pid & 255, at.pid >> 8, 0, 1, 1, 2, 0, 1], 0x10);
  w32(at.scatter, at.scatter + 0x20); w32(at.scatter + 4, 0x20000000); w32(at.scatter + 8, 0x40); w32(at.scatter + 12, 0x808);
  w32(at.scatter + 16, at.end); w32(at.scatter + 20, 0x20000040); w32(at.scatter + 24, (o.zeros ?? at.sp - 0x20000040)); w32(at.scatter + 28, 0x900);
  // 16 zeros; 18 values as they are, then 4 copied from 4 back; the rest zeros
  const packed = [0x01, 16, 0x08, 19, 2, ...vals.subarray(0x10, 0x22), 4];
  packed.forEach((v, i) => { b[at.scatter + 0x20 + i] = v; });
  let p = at.scatter + 0x20 + packed.length; b[p++] = 0x01; b[p++] = 0x40 - 0x10 - 18 - 4;
  // the values must end where the image ends
  const shift = at.end - ((p + 3) & ~3);
  if (shift > 0) { const t = b.slice(at.scatter + 0x20, p); b.fill(0, at.scatter + 0x20, p); const to = at.scatter + shift; b.copyWithin(to, at.scatter, at.scatter + 0x20); b.fill(0, at.scatter, at.scatter + 0x20); b.set(t, to + 0x20); w32(to, to + 0x20); }
  return { b, at };
}
const why = (f) => { try { f(); return null; } catch (e) { return e instanceof SonixRefused ? e.message : `threw ${e.stack}`; } };

const { b, at } = build();
{
  const f = findPlaces(b);
  ok(f.hook.at === at.main && f.hook.stockTarget === at.target, "main loop found");
  ok(f.defaultMap.at === at.table && f.stock.eventKey === at.key && f.stock.eventDown === at.key + 4 && f.stock.held === at.held, "key table, key event and held bits found");
  ok(f.stock.emit === at.emit && f.stock.timer === at.clock + 4, "report builder and clock found");
  ok(f.ram.state[0] === 0x20006a10 && f.end === at.end && f.cave[0] === 0x15800, `free memory above the stack, free flash after the image (${f.cave[0].toString(16)})`);
  ok(startValues(b)?.length === 0x40 && idsInFile(b)[0]?.pid === 0x8092, "the packed USB descriptor is read: 0C45:8092");
}
// Every way it can be unclear: refused, and never a wrong answer
for (const [name, img, re] of [
  ["held bits differ between press and release", build({ held2: at.held + 1 }).b, /do not agree/],
  ["report builder on other memory", build({ base: at.key }).b, /report builder uses other memory/],
  ["clock reader on another counter", build({ clock2: at.clock + 8 }).b, /nothing reads the clock/],
  ["SysTick calls something else", build({ isrTo: 0x2100 }).b, /not the one the chip calls/],
  ["W twice in the key table", build({ twice: true }).b, /does not look like a keyboard/],
  ["zeros that stop short of the stack", build({ zeros: 0x100 }).b, /start-up table/],
  ["stack too high for Soul's memory", build({ sp: 0x20007f00 }).b, /no free memory/],
  ["held bits past the stack", build({ held: at.sp - 4 }).b, /outside the keyboard's memory/],
  ["a second main loop", (() => { const c = b.slice(); c.set(encodeBL(0x11300, 0x7200), 0x11300); c.set(encodeBL(0x11304, 0x2100), 0x11304); c.set([0xfa, 0xe7], 0x11308); return c; })(), /more than one place looks like the main loop/],
  ["a second report builder", (() => { const c = b.slice(); c.copyWithin(0xf400, at.emit, at.emit + 0x90); return c; })(), /more than one place looks like the report builder/],
  ["something in the free flash", (() => { const c = b.slice(); c[0x15f00] = 1; return c; })(), /no empty place/],
  ["the maker's code uses the free flash", (() => { const c = b.slice(); c.set([0x00, 0x48, 0, 0, 0x10, 0x58, 1, 0], 0x10000); return c; })(), /uses the empty place/],
  ["the maker's code uses the free memory", (() => { const c = b.slice(); c.set([0x00, 0x48, 0, 0, 0x20, 0x6a, 0, 0x20], 0x10000); return c; })(), /uses the free memory/],
  ["no end mark", (() => { const c = b.slice(); c[0x7dffc] = 0; return c; })(), /end mark/],
]) { const w = why(() => findPlaces(img)); ok(w && re.test(w) && /Nothing is changed/.test(w), `${name}: refused (${w})`); }
for (const [name, from] of [["main loop", at.main], ["key code", at.route], ["press code", at.press], ["release code", at.release], ["report builder", at.emit], ["clock", at.tick]]) {
  const c = b.slice(); c[from + 9] ^= 0x04;
  ok(why(() => findPlaces(c)) !== null, `${name}: one changed bit, refused`);
}

// The recipe, Soul's code in it, a whole install and the way back
const dev = { vid: 0x0c45, pid: 0x8092, name: "Epomaker HE80" };
const r = await autoRecipe(b, overlay, dev);
{
  const no = await autoRecipe(b, overlay, { ...dev, pid: 0x80b5 }).catch((e) => e.message);
  ok(/names another keyboard/.test(no), "the file of another keyboard: refused");
  const { b: blank } = build({ vid: 0x1234 });
  ok(/does not name its keyboard/.test(await autoRecipe(blank, overlay, dev).catch((e) => e.message)), "a file that names no Sonix keyboard: refused");
  for (const k of overlay.recipes) { const c = relocate(overlay, k); ok(eq(c.bytes, k.overlay.bytes) && c.entry === k.overlay.entry, `moved to ${k.id}: the shipped build, byte for byte`); }
  const bad = { ...overlay, recipes: overlay.recipes.map((x, i) => (i ? { ...x, overlay: { ...x.overlay, bytes: x.overlay.bytes.map((v, j) => (j === 201 ? v ^ 1 : v)) } } : x)) };
  ok(/two builds differ/.test(why(() => relocate(bad, r))), "two builds that do not agree: refused");
  const { image, report } = await applyOverlay(b, overlay, { qstop: [["a", "d"], ["w", "s"]], multi: [["f", 3, 20]], bypass: "esc" }, [r]);
  ok(report.recipe === r.id && report.changedBytes <= r.overlay.size + 4, `${report.changedBytes} bytes differ from the stock file`);
  const kb = new FakeSonix({ stock: b, pid: 0x8092 });
  const hid = () => hidTransport({ sendFeatureReport: async (_, f) => kb.set(f), receiveFeatureReport: async () => { const g = kb.get(); return new DataView(Uint8Array.from(g).buffer); } });
  const ids = { vid: dev.vid, pid: dev.pid, stock: b, confirmUnknownModel: true };
  await installImage(hid(), image, ids);
  ok(eq(kb.running, image) && kb.loaderIntact, "installed on the pretend keyboard; its loader untouched");
  await putStockBack(hid(), b, ids);
  ok(eq(kb.running, b), "the stock file went back, byte for byte");
}

// Moving = compiling: the same source built for the new place gives the same bytes
if (spawnSync("arm-none-eabi-gcc", ["--version"]).status === 0) {
  const plain = (x) => ({ id: x.id, cave: x.cave, hook: x.hook, ram: x.ram, stock: x.stock });
  const py = `import sys,json,base64
sys.path.insert(0,${JSON.stringify(`${root}tools`)})
import sonix_overlay as so
print(json.dumps([{k:(base64.b64encode(v).decode() if k=='bytes' else v) for k,v in so.build_one(r).items()} for r in json.loads(sys.stdin.read())]))`;
  const run = spawnSync("python3", ["-c", py], { input: JSON.stringify([...overlay.recipes.map(plain), plain(r)]), encoding: "utf8" });
  const got = run.status === 0 ? JSON.parse(run.stdout).map((x) => ({ ...x, bytes: Uint8Array.from(atob(x.bytes), (c) => c.charCodeAt(0)) })) : null;
  ok(got, `compiled for three places ${run.stderr.slice(-300)}`);
  if (got) {
    const here = { ...overlay, recipes: overlay.recipes.map((x, i) => ({ ...x, overlay: got[i] })) };
    const c = relocate(here, r);
    ok(eq(c.bytes, got[2].bytes) && c.entry === got[2].entry, "code moved to a new place = code compiled for it, byte for byte");
  }
} else console.log("(no ARM compiler here: the compile check was skipped)");

const real = process.env.SONIX_V152 || "/home/claude/dl-catalog/sx/v152.bin";
if (existsSync(real)) {
  const img = new Uint8Array(readFileSync(real)), k = overlay.recipes.find((x) => x.id === "aula-mini60hemax-v1.52");
  ok(await sha256hex(img) === k.sha256, "the public V1.52 file");
  const f = findPlaces(img);
  ok(JSON.stringify(f.hook) === JSON.stringify(k.hook) && JSON.stringify(f.stock) === JSON.stringify(k.stock) && f.defaultMap.at === k.defaultMap.at && f.ram.state[0] === k.ram.state[0] && f.sp === k.sp, "real V1.52: the hand-written recipe, number for number");
  ok(idsInFile(img).length === 1 && idsInFile(img)[0].pid === 0x80a1, "real V1.52: its packed descriptor says 0C45:80A1");
  const a = await autoRecipe(img, overlay, { vid: 0x0c45, pid: 0x80a1 });
  ok((await applyOverlay(img, overlay, { qstop: [["a", "d"]] }, [a])).report.recipe === a.id, "real V1.52: the automatic recipe passes every check of the hand-written ones");
} else console.log("(the public V1.52 file is not here: checked on made-up builds only)");
console.log(`${n} checks, ${fails} failed`);
process.exit(fails ? 1 : 0);
