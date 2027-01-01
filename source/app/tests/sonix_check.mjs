// app/sonix.mjs against the pretend Sonix keyboard (app/fake_sonix.mjs):
// image checks, taking the image out of an updater .exe, the frame guard, the
// stock-file-first rule, the Soul overlay (same bytes as tools/sonix_overlay.py),
// whole installs over WebHID and WebUSB, and every way an install can fail.
// Run: node app/tests/sonix_check.mjs
import { readFileSync, writeFileSync, mkdtempSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  checkImage, extractFromUpdater, stockFromFile, guarded, frame, magicFrame, eraseFrame, programFrame, userModeFrame, parseVersion,
  installImage, putStockBack, hidTransport, usbTransport, pickIspHid, applyOverlay, checkPatched, decodeOverlay,
  sha256hex, checksum16, encodeBL, decodeBL, IMAGE_SIZE, CHUNKS, ERASE_PAGES, SonixRefused, sonixModel, overlayFor,
  SONIX_MODELS, LOADER,
} from "../sonix.mjs";
import { FakeSonix, makeStandin } from "../fake_sonix.mjs";

const here = dirname(fileURLToPath(import.meta.url));
let fails = 0;
const ok = (c, m) => { console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) fails++; };
const refusesSync = (f, re) => { try { f(); return false; } catch (e) { return e instanceof SonixRefused && re.test(e.message); } };
const rejects = async (p, re) => { try { await p; return null; } catch (e) { return re.test(e.message) ? e : null; } };
const eq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

const overlay = decodeOverlay(JSON.parse(readFileSync(join(here, "../firmware/sonix/soul-sonix-overlay.json"), "utf8")));
const stock = makeStandin();
const standinRecipe = { ...overlay.recipes[0], id: "test-standin", sha256: await sha256hex(stock) };
const recipes = [standinRecipe];

// ---- images ----
{
  const c = checkImage(stock);
  ok(c.ok && c.ids.length === 1 && c.ids[0].pid === 0x80a2, "a stand-in image passes and names 0C45:80A2 in its USB descriptor");
  ok(!checkImage(stock.subarray(0, 0x7d000)).ok, "a short image is refused");
  const b = stock.slice(); b[0x7dffc] = 0; ok(/end mark/.test(checkImage(b).errors.join()), "an image without the 55 55 AA AA end mark is refused");
  const s = stock.slice(); s[3] = 0x30; ok(/stack/.test(checkImage(s).errors.join()), "an image with a stack outside 32 KB RAM is refused");
  const r = stock.slice(); r[4] = 0x04; ok(/start address/.test(checkImage(r).errors.join()), "an image with a non-Thumb start is refused");
  ok(checkImage(makeStandin({ descriptor: false })).ids.length === 0, "an image without a readable descriptor names no keyboard");
  ok(sonixModel(0x0c45, 0x80a2)?.recipe === "aula-mini60hepro-v1.53" && sonixModel(0x38a6, 0x2742)?.name === "AULA F75 HE", "model table");
}

// ---- updater .exe ----
function makePE(res) {
  const ids = Object.keys(res).map(Number).sort((a, b) => a - b), n = ids.length;
  const tdir = 24, lang = tdir + 16 + 8 * n, de = lang + 24 * n, ds = de + 16 * n;
  let size = ds; const offs = [];
  for (const i of ids) { offs.push(size); size += res[i].length + (-res[i].length & 3); }
  const rs = new Uint8Array(size), v = new DataView(rs.buffer), RVA = 0x1000;
  v.setUint16(14, 1, true); v.setUint32(16, 10, true); v.setUint32(20, 0x80000000 | tdir, true);
  v.setUint16(tdir + 14, n, true);
  ids.forEach((id, k) => {
    v.setUint32(tdir + 16 + 8 * k, id, true); v.setUint32(tdir + 20 + 8 * k, 0x80000000 | (lang + 24 * k), true);
    v.setUint16(lang + 24 * k + 14, 1, true); v.setUint32(lang + 24 * k + 16, 1033, true); v.setUint32(lang + 24 * k + 20, de + 16 * k, true);
    v.setUint32(de + 16 * k, RVA + offs[k], true); v.setUint32(de + 16 * k + 4, res[id].length, true);
    rs.set(res[id], offs[k]);
  });
  const h = new Uint8Array(0x200), hv = new DataView(h.buffer), pe = 0x80, opt = pe + 24, sec = opt + 224;
  h[0] = 0x4d; h[1] = 0x5a; hv.setUint32(0x3c, pe, true); hv.setUint32(pe, 0x4550, true);
  hv.setUint16(pe + 6, 1, true); hv.setUint16(pe + 20, 224, true); hv.setUint16(opt, 0x10b, true);
  hv.setUint32(opt + 96 + 16, RVA, true); hv.setUint32(opt + 96 + 20, size, true);
  h.set([0x2e, 0x72, 0x73, 0x72, 0x63], sec); hv.setUint32(sec + 8, size, true); hv.setUint32(sec + 12, RVA, true); hv.setUint32(sec + 16, size, true); hv.setUint32(sec + 20, 0x200, true);
  const out = new Uint8Array(0x200 + size); out.set(h); out.set(rs, 0x200); return out;
}
{
  const exe = makePE({ 4000: stock, 4001: Uint8Array.from([0x50, 0x4b, 3, 4]) });
  ok(eq(extractFromUpdater(exe), stock), "the image is taken out of an updater .exe (RCDATA 4000), never run");
  ok(stockFromFile(exe).ok && stockFromFile(stock).ok, "a stock file can be the .bin or the maker's .exe");
  ok(refusesSync(() => extractFromUpdater(makePE({ 4001: stock })), /RCDATA 4000/), "an .exe without RCDATA 4000 is refused");
  ok(refusesSync(() => extractFromUpdater(Uint8Array.from([1, 2, 3, 4])), /Windows program/), "a non-.exe is refused");
}

// ---- guard ----
{
  const sent = [];
  const g = guarded({ kind: "t", async set(f) { sent.push(f); }, async get() { return new Uint8Array(64); } });
  for (const c of [0x03, 0x06, 0x08]) ok(await rejects(g.set(frame(c, [[4, 0xffff, 2]])), /Not sent: command/), `command 0x0${c} (code security / checksum) is never sent`);
  ok(await rejects(g.set(frame(0x04, [[4, 0, 2], [8, 1008, 2]])), /does not know/), "an erase of 1008 pages (SonixFlasherC's number) is refused: only 0..503");
  ok(await rejects(g.set(frame(0x05, [[4, 0x200, 4], [8, CHUNKS, 4]])), /does not know/), "a program at another offset is refused");
  ok(await rejects(g.set(stock.subarray(0, 64)), /does not know/), "a raw firmware chunk outside a program step is refused");
  ok(await rejects(g.set(new Uint8Array(65)), /64/), "a 65-byte report is refused");
  await g.set(magicFrame()); await g.set(eraseFrame()); await g.set(programFrame());
  g.startChunks(); await g.set(stock.subarray(0, 64));
  ok(sent.length === 4 && g.chunksLeft === CHUNKS - 1, "known frames pass; chunks pass only after an ACKed program step");
}

// ---- overlay (same bytes as the Python builder) ----
const settings = { qstop: [["a", "d"], ["w", "s"]], qstopMs: 40, multi: [["f", 3, 20]], bypass: "esc" };
const { image: soulImg, report } = await applyOverlay(stock, overlay, settings, recipes);
{
  ok(report.changedBytes <= overlay.size + 4 && report.identicalBytes >= IMAGE_SIZE - overlay.size - 4, `only the hook and the overlay changed (${report.changedBytes} bytes; ${report.identicalBytes} identical)`);
  ok(eq(soulImg.subarray(0, 0x100), stock.subarray(0, 0x100)) && eq(soulImg.subarray(0x7dffc), [0x55, 0x55, 0xaa, 0xaa]), "vector table and end mark untouched");
  ok(decodeBL(0x13fec, soulImg.subarray(0x13fec, 0x13ff0)) === overlay.entry, "the main-loop call now goes to the overlay entry");
  ok(checkImage(soulImg).ok && report.checksum === checksum16(soulImg), "the patched image is a whole image; its checksum is what the chip will report");
  ok(await rejects(applyOverlay(stock, overlay, settings), /does not know the addresses/), "a stock version without a recipe is refused (the plain update still works)");
  ok(await rejects(applyOverlay(stock, overlay, { qstop: [["a", "z"]] }, recipes), /no 'z' key/), "a key the keyboard does not have is refused");
  ok(await rejects(applyOverlay(stock, overlay, { qstopMs: 300 }, recipes), /1 to 150/), "Quick Stop time is limited to 150 ms like Soul");
  const t = soulImg.slice(); t[0x9000] ^= 1;
  ok(refusesSync(() => checkPatched(stock, t, overlay, standinRecipe), /outside the hook/), "a change outside the hook and overlay is caught");
  const c2 = soulImg.slice(); c2[0x17200 + 200] ^= 1;
  ok(refusesSync(() => checkPatched(stock, c2, overlay, standinRecipe), /differs from the built overlay/), "a changed overlay byte is caught");
  const notEmpty = stock.slice(); notEmpty[0x17300] = 1;
  ok(await rejects(applyOverlay(notEmpty, overlay, {}, [{ ...standinRecipe, sha256: await sha256hex(notEmpty) }]), /not empty/), "a stock file whose cave is not empty is refused");
  for (const [f, t2] of [[0x13fec, 0x6090], [0x13fec, 0x17240], [0x100, 0x7d000], [0x7d000, 0x100]]) ok(decodeBL(f, encodeBL(f, t2)) === t2, `BL ${f.toString(16)} -> ${t2.toString(16)} encodes and decodes`);

  // the Python builder gives the same bytes
  try {
    const d = mkdtempSync(join(tmpdir(), "sonix-"));
    writeFileSync(join(d, "stock.bin"), stock);
    const py = `import sys,json,hashlib;sys.path.insert(0,${JSON.stringify(join(here, "../../tools"))});import sonix_overlay as so
s=open(${JSON.stringify(join(d, "stock.bin"))},'rb').read();ov=so.load_overlay();r=dict(so.RECIPES[0]);r['sha256']=hashlib.sha256(s).hexdigest()
img,_=so.patch(s,ov,{'qstop':[('a','d'),('w','s')],'qstop_ms':40,'multi':[('f',3,20)],'bypass':'esc'},recipes=[r]);print(hashlib.sha256(img).hexdigest())`;
    const h = execFileSync("python3", ["-I", "-c", py], { encoding: "utf8" }).trim();
    ok(h === report.sha256, "tools/sonix_overlay.py and app/sonix.mjs make the identical image");
  } catch (e) { ok(false, "python cross-check: " + e.message.split("\n")[0]); }
}


// ---- a second recipe: AULA MINI 60 HE MAX V1.52 (own cave, own addresses) ----
{
  const R = overlay.recipes.find((r) => r.id === "aula-mini60hemax-v1.52");
  ok(R && R.overlay && R.overlay.base === 0x19000 && R.hook.at === 0x153fc && R.hook.stockTarget === 0x6bcc, "the MAX V1.52 recipe is in the overlay file with its own build at 0x19000");
  ok(sonixModel(0x0c45, 0x80a1)?.recipe === "aula-mini60hemax-v1.52" && !sonixModel(0x0c45, 0x8032)?.recipe, "model table: MAX (80A1) has a recipe, MINI 60 HE (8032) not yet");
  const ovm = overlayFor(overlay, R);
  ok(ovm.entry === R.overlay.entry && ovm.bytes.length === R.overlay.size && ovm !== overlay, "the MAX recipe uses its own overlay build");
  const st = makeStandin({ pid: 0x80a1, recipe: R });
  const rec = { ...R, id: "test-standin-max", sha256: await sha256hex(st) };
  const { image, report: rp } = await applyOverlay(st, overlay, settings, [rec]);
  let outside = 0;
  for (let i = 0; i < IMAGE_SIZE; i++) if (image[i] !== st[i] && !(i >= 0x153fc && i < 0x15400) && !(i >= 0x19000 && i < 0x19000 + R.overlay.size)) outside++;
  ok(outside === 0 && rp.changedBytes > 0, `MAX stand-in: only the hook at 0x153FC and the cave at 0x19000 changed (${rp.changedBytes} bytes)`);
  ok(decodeBL(0x153fc, image.subarray(0x153fc, 0x15400)) === R.overlay.entry, "MAX stand-in: the main-loop call goes to the MAX overlay entry");
  ok(image.subarray(0x17200, 0x18200).every((x) => x === 0), "MAX stand-in: nothing written at the PRO cave");
  const c3 = image.slice(); c3[0x19000 + 300] ^= 1;
  ok(refusesSync(() => checkPatched(st, c3, overlay, rec), /differs from the built overlay/), "MAX stand-in: a changed overlay byte is caught");
  ok(await rejects(applyOverlay(st, overlay, settings, [{ ...rec, overlay: undefined }]), /another place in flash/), "a recipe whose build is missing falls back to the PRO build and is refused (wrong cave)");
  try {
    const d = mkdtempSync(join(tmpdir(), "sonix-"));
    writeFileSync(join(d, "stock.bin"), st);
    const py = `import sys,json,hashlib;sys.path.insert(0,${JSON.stringify(join(here, "../../tools"))});import sonix_overlay as so
s=open(${JSON.stringify(join(d, "stock.bin"))},'rb').read();ov=so.load_overlay();r=dict([x for x in ov['recipes'] if x['id']=='aula-mini60hemax-v1.52'][0]);r['sha256']=hashlib.sha256(s).hexdigest()
img,_=so.patch(s,ov,{'qstop':[('a','d'),('w','s')],'qstop_ms':40,'multi':[('f',3,20)],'bypass':'esc'},recipes=[r]);print(hashlib.sha256(img).hexdigest())`;
    const h = execFileSync("python3", ["-I", "-c", py], { encoding: "utf8" }).trim();
    ok(h === rp.sha256, "MAX: tools/sonix_overlay.py and app/sonix.mjs make the identical image");
  } catch (e) { ok(false, "python cross-check (MAX): " + e.message.split("\n")[0]); }
  // the real V1.52 image, only if the owner's copy is on this PC (never shipped)
  const real = process.env.SONIX_STOCK_MAX152;
  if (real && existsSync(real)) {
    const bytes = new Uint8Array(readFileSync(real));
    const r2 = await applyOverlay(bytes, overlay, settings);
    ok(r2.recipe.id === "aula-mini60hemax-v1.52" && r2.report.changedBytes <= R.overlay.size + 4, `real MAX V1.52 file: recipe found, ${r2.report.changedBytes} bytes changed`);
    const ids = checkImage(bytes).ids;
    ok(ids.length === 0, "real MAX V1.52 file keeps its USB descriptor packed (so the recipe, not the descriptor, names the keyboard)");
  } else console.log("skip real MAX V1.52 file (set SONIX_STOCK_MAX152)");
}

// ---- installs ----
const opts = (extra = {}) => ({ stock, vid: 0x0c45, pid: 0x80a2, ...extra });
const cmds = (f) => f.log.map((x) => x.cmd);
{
  const f = new FakeSonix({ stock });
  ok(await rejects(installImage(hidTransport(f.asHid()), soulImg, { vid: 0x0c45, pid: 0x80a2 }), /stock file .* must be saved/), "no stock file on the PC: refused");
  ok(f.log.length === 0, "...and nothing was sent");
  ok(await rejects(installImage(hidTransport(f.asHid()), soulImg, opts({ stock: makeStandin({ pid: 0x80b5 }) })), /not this keyboard/), "a stock file for another keyboard (BOOM68) is refused");
  const nodesc = makeStandin({ descriptor: false });
  ok(await rejects(installImage(hidTransport(f.asHid()), soulImg, opts({ stock: nodesc })), /does not say which keyboard/), "a stock file that does not name its keyboard needs the user's confirmation");
  ok(f.log.length === 0, "...still nothing sent");
}
{
  const f = new FakeSonix({ stock });
  const hid = f.asHid();
  ok(pickIspHid([{ vendorId: 0x0c45, productId: 0x80a2, collections: [{ usagePage: 1, featureReports: [] }] }, { vendorId: 0x0c45, productId: 0x80a2, collections: [{ usagePage: 0xff68, featureReports: [] }] }, hid], 0x0c45, 0x80a2) === hid, "the update interface is picked among the keyboard's HID devices");
  let prog = 0;
  const r = await installImage(hidTransport(hid), soulImg, opts({ onProgress: (p) => { prog = p; } }));
  ok(eq(f.running, soulImg) && f.mode === "app" && f.boots.join() === "app", "Soul overlay installed over WebHID; the keyboard restarts as a keyboard");
  ok(r.checksum === checksum16(soulImg) && prog === 1, "the chip's checksum matched the file");
  ok(f.loaderIntact && f.erases.length === 1 && f.erases[0][0] === 0 && f.erases[0][1] === ERASE_PAGES, "erase was pages 0..503 only; the chip's loader is byte-identical");
  ok(f.unknown.length === 0 && cmds(f).join() === "magic,1,2,4,5,7", "frames: magic, 01, 02, 04, 05 (+8064 chunks), 07 and nothing else");
  await putStockBack(hidTransport(hid), stock, opts());
  ok(eq(f.running, stock) && f.mode === "app" && f.loaderIntact, "way back: stock is put back through the same channel");
}
{
  const f = new FakeSonix({ stock });
  const usb = f.asUsb();
  const t = usbTransport(usb, 3); await t.open();
  await installImage(t, soulImg, opts());
  ok(usb.claimed.join() === "3" && eq(f.running, soulImg) && f.unknown.length === 0, "the same install over WebUSB (control transfers to interface 3)");
}
{
  const f = new FakeSonix({ stock, chip: 0x04 });
  const e = await rejects(installImage(hidTransport(f.asHid()), soulImg, opts()), /not a Sonix SN34F280/);
  ok(e && e.nothingChanged && f.erases.length === 0 && f.mode === "app" && eq(f.running, stock), "another Sonix chip: refused before erasing, back to a normal keyboard (07 sent)");
}
{
  const f = new FakeSonix({ stock, cs: 0x5a5a });
  const e = await rejects(installImage(hidTransport(f.asHid()), soulImg, opts()), /code security/);
  ok(e && e.nothingChanged && f.erases.length === 0 && eq(f.running, stock), "a locked chip: refused, nothing changed, the lock is never touched");
}
{
  const f = new FakeSonix({ stock, cs: 0x0000 });
  const e = await rejects(installImage(hidTransport(f.asHid()), soulImg, opts()), /code security/);
  ok(e && e.nothingChanged && f.erases.length === 0 && eq(f.running, stock), "code security 0x0000 is not treated as unlocked: refused, nothing changed");
  ok(parseVersion(Uint8Array.from([0, 0, 0, 0, 0, 0, 0, 0, 0x20, 0x08, 0, 0, 0xff, 0xff])).unlocked, "0xFFFF is the unlocked code-security word");
}
{
  const f = new FakeSonix({ stock, flipByte: 0x20000 });
  const e = await rejects(installImage(hidTransport(f.asHid()), soulImg, opts()), /checksum/);
  ok(e && e.needsStock && f.mode === "isp" && !cmds(f).includes(7), "a bad write is caught by the checksum; the half-good firmware is NOT started");
  f.flipByte = -1;
  await putStockBack(hidTransport(f.asHid()), stock, opts());
  ok(eq(f.running, stock) && f.mode === "app", "...and stock goes back on in the same session");
}
{
  const f = new FakeSonix({ stock, eraseBlank: 0x1234 });
  const e = await rejects(installImage(hidTransport(f.asHid()), soulImg, opts()), /Erase did not finish/);
  ok(e && e.needsStock && !cmds(f).includes(5), "an unclean erase stops before writing");
}
{
  const f = new FakeSonix({ stock, dropAfterChunks: 3000 });
  const e = await rejects(installImage(hidTransport(f.asHid()), soulImg, opts()), /unplugged/);
  ok(e && e.needsStock, "cable pulled during the write: the install says stock must go back");
  f.replug();
  ok(f.mode === "loader" && f.pid === 0x7210, "plugged back in, the chip's own loader shows up as 0C45:7210");
  f.dropAfterChunks = -1;
  const usb = f.asUsb(); const t = usbTransport(usb, 0); await t.open();
  await putStockBack(t, stock, opts());
  ok(eq(f.running, stock) && f.mode === "app" && f.loaderIntact, "stock goes back from the loader (interface 0); keyboard works again");
}


// ---- the desktop program lets WebUSB reach exactly these devices ----
{
  const main = readFileSync(join(here, "../../desktop/main.js"), "utf8");
  const m = /const SONIX_USB = \[([\s\S]*?)\];/.exec(main);
  const listed = m ? [...m[1].matchAll(/vendorId: (0x[0-9a-f]+), productId: (0x[0-9a-f]+)/gi)].map((x) => `${parseInt(x[1], 16)}:${parseInt(x[2], 16)}`) : [];
  const want = [`${LOADER.vendorId}:${LOADER.productId}`, ...SONIX_MODELS.flatMap((x) => x.pids.map((p) => `${x.vid}:${p}`))];
  ok(listed.length === want.length && want.every((k) => listed.includes(k)), `desktop/main.js: WebUSB allowed for the Sonix loader 0C45:7210 and every Sonix model ID (${listed.length})`);
  ok(/\|\| SONIX_USB\.some\(/.test(main), "desktop/main.js: the Sonix IDs are part of the WebUSB permission check");
  const drv = readFileSync(join(here, "../../desktop/drivers/drivers.txt"), "utf8");
  ok(!/0c45|38a6|30fa/i.test(drv), "the Windows driver installer list has no Sonix keyboard (a WinUSB driver there would take the keyboard away)");
}

console.log(fails ? `\n${fails} FAILED` : "\nall sonix checks passed");
process.exit(fails ? 1 : 0);
