// GEEHY_USB_V2 learned from one recording (app/bytech_iap.mjs), against a
// pretend update mode speaking three MADE-UP protocols (app/fake_bytech.mjs;
// the real frames are not public). No vendor bytes are used.
// Run: node app/tests/bytech_iap_check.mjs
import { readCapture } from "../usbcap.mjs";
import { wrapImage, parseStock, soulCrc, SOUL_MAGIC, FLAG } from "../bytech.mjs";
import { eventsFromCapture, learn, plan, selfCheck, writeWithTemplate, describe, hidIoBy, LearnError } from "../bytech_iap.mjs";
import { FakeByBootloader, recordUpdate } from "../fake_bytech.mjs";
import { CapWriter } from "./make_usbcap.mjs";

let fails = 0, n = 0;
const ok = (c, m) => { n++; console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) fails++; };
const put32 = (b, o, v) => { b[o] = v & 255; b[o + 1] = (v >>> 8) & 255; b[o + 2] = (v >>> 16) & 255; b[o + 3] = (v >>> 24) & 255; };
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const throwsLike = async (f, re) => { try { await f(); return false; } catch (e) { return re.test(e.message); } };

const SIZE = 164380, TRAILER = 0x27ff1;
// A BY-style stock file (made up): KB header + tags, code, 0xFF fill, trailer
function makeStock(last = 0x61, seed = 3) {
  let x = seed;
  const b = new Uint8Array(SIZE).map(() => [0x00, 0x20, 0x46, 0x68, 0x70, 0xbd, 0xb5, 0xf0, 0x08, 0x48, 0x60, 0x4b, 0x01, 0xe7, 0xff, 0x30][((x = (Math.imul(x, 1103515245) + 12345) >>> 0) >>> 24) & 15] ^ ((x >>> 20) & 3));
  const tag = [0x4b, 0x42, 0x11, 0, 0, 0, 0, last];
  b.set(tag, 0); b.set([0x2e, 0x37, 0xa3, 0x10], 8); b.set(tag, 0x3ff8); b.set(tag, 0x4000);
  b.fill(0xff, 0x4008, 0x8000);
  put32(b, 0x8000, 0x20017240); put32(b, 0x8004, 0x080101a9);
  b.fill(0xff, 0x22000, TRAILER);
  b.set(tag, TRAILER);
  for (let i = 0; i < 0x40; i++) if (b[TRAILER + 8 + i] === 0x4b) b[TRAILER + 8 + i] = 0;
  return b;
}
function makeSoul(size = 0xc000) {
  const b = new Uint8Array(size), at = 0x188;
  put32(b, 0, 0x20020000); put32(b, 4, 0x080199b9);
  put32(b, at, SOUL_MAGIC); put32(b, at + 4, size); put32(b, at + 12, 4);
  b.set([..."SOULBY01"].map((c) => c.charCodeAt(0)), at + 16); put32(b, at + 24, FLAG.OFFER | FLAG.BOARD); put32(b, at + 28, 0x08040000);
  for (let i = 0x400; i < size; i += 4) put32(b, i, Math.imul(i, 2654435761));
  put32(b, at + 8, soulCrc(b, [at / 4 + 1, at / 4 + 2]));
  return b;
}

const stock = makeStock();
ok(parseStock(stock).uuid === "110000000061", "made-up stock file parses (UUID 110000000061)");
const soulFile = wrapImage(stock, makeSoul()).bytes;
const stock64 = makeStock(0x64, 9);

for (const v of ["A", "B", "C"]) {
  console.log(`--- protocol ${v}`);
  const rec = recordUpdate(CapWriter, v, stock);
  ok(rec.device.appValid && rec.device.bad.length === 0, `${v}: the pretend updater wrote the stock file (the recording)`);
  const cap = readCapture(rec.capture);
  const events = eventsFromCapture(cap);
  const normal = eventsFromCapture(cap, { vid: 0x372e, pid: 0x103e });
  let tpl = null;
  try { tpl = learn(events, stock, { normal, normalId: "372E:103E" }); } catch (e) { console.log("   " + e.message); }
  ok(tpl && tpl.check.exact, `${v}: learned, and the template rebuilds all ${tpl?.check?.frames} recorded frames byte for byte`);
  if (!tpl) continue;
  console.log(describe(tpl).split("\n").map((l) => "   | " + l).join("\n"));
  ok(tpl.enter && tpl.enter.bytes.startsWith("097faa55"), `${v}: the 7F AA 55 frame to the board in normal mode is in the template`);
  const json = JSON.parse(JSON.stringify(tpl));
  ok(selfCheck(json, events, stock).exact, `${v}: the template survives being saved as JSON`);

  // Soul goes on through the learned frames
  const dev = new FakeByBootloader({ variant: v, uuid: stock.subarray(2, 8), flash: stock });
  ok(await throwsLike(() => writeWithTemplate(dev.io(), json, soulFile), /research-only/) && dev.frames === 0, `${v}: without { research: true } nothing is sent`);
  await writeWithTemplate(dev.io(), json, soulFile, { research: true });
  ok(same(dev.flash.subarray(0, soulFile.length), soulFile) && dev.appValid && !dev.bad.length, `${v}: the wrapped Soul file is written exactly, the pretend bootloader accepts it, nothing it should never get`);
  // and the stock file goes back the same way
  await writeWithTemplate(dev.io(), json, stock, { research: true });
  ok(same(dev.flash.subarray(0, stock.length), stock) && dev.appValid && !dev.bad.length, `${v}: the stock file goes back on the same way`);
  // one recording serves every board of that kind: another UUID's own file
  const dev64 = new FakeByBootloader({ variant: v, uuid: stock64.subarray(2, 8) });
  let other = null;
  try { await writeWithTemplate(dev64.io(), json, stock64, { research: true }); other = true; } catch (e) { other = e.message; }
  ok(other === true && same(dev64.flash.subarray(0, stock64.length), stock64) && dev64.appValid && !dev64.bad.length, `${v}: a board with another UUID takes its own file with the same template${other === true ? "" : " (" + other + ")"}`);
  // the wrong file for a board: stopped at the UUID check, nothing written
  const devW = new FakeByBootloader({ variant: v, uuid: stock64.subarray(2, 8) });
  ok(await throwsLike(() => writeWithTemplate(devW.io(), json, soulFile, { research: true }), /Nothing was written/) && devW.written === 0 && !devW.erased, `${v}: another board's file stops at the UUID check, nothing erased or written`);
  // the plan carries the file's bytes and nothing outside the template
  const steps = plan(json, soulFile);
  const blank = (b) => { let k = 0; for (let f = 0; f < b.length; f += 48) if (b.subarray(f, f + 48).every((x) => x === 0xff)) k++; return k; };
  const expect = v === "C" ? tpl.check.frames - (blank(soulFile) - blank(stock)) : tpl.check.frames;
  ok(steps.length === expect && steps.every((s) => s.wire.length === 64), `${v}: a Soul file gives the frames the rules say (${steps.length}${v === "C" ? ", fewer: more blank chunks skipped" : ", as many as the recording"})`);
  // a damaged template is refused
  const bad = JSON.parse(JSON.stringify(tpl)); bad.check.exact = false;
  ok(await throwsLike(() => writeWithTemplate(dev.io(), bad, soulFile, { research: true }), /did not rebuild/), `${v}: a template that failed its own check is refused`);
}

console.log("--- resends");
{
  const rec = recordUpdate(CapWriter, "A", stock, { resend: [0, 100, 2500] });
  const tpl = learn(eventsFromCapture(readCapture(rec.capture)), stock);
  ok(tpl.check.exact && tpl.learnedFrom.retries === 3, "frames the updater sent twice in a row count once (3 resends), and the rest still rebuilds exactly");
}

console.log("--- refusals while learning");
{
  const rec = recordUpdate(CapWriter, "A", stock);
  const ev = eventsFromCapture(readCapture(rec.capture));
  ok(await throwsLike(() => learn(ev, makeStock(0x61, 77)), /not in the frames|don't match/), "a recording of another file is refused");
  const cut = recordUpdate(CapWriter, "A", stock, { drop: 1500 });
  ok(await throwsLike(() => learn(eventsFromCapture(readCapture(cut.capture)), stock), /stops at|rebuilt|differ/), "a recording that stops half way is refused");
  // a byte that changes for no reason (a random number) can't be explained
  const ev2 = ev.map((e) => ({ ...e, data: e.data.slice() }));
  let k = 7;
  for (const e of ev2) if (e.dir === "out" && e.data[0] === 0x24) { e.data[62] = (k = (k * 75 + 74) % 65537) & 255; e.data[63] = 0; e.data[63] = (0xff - e.data.reduce((a, x) => a + x, 0)) & 0xff; }
  ok(await throwsLike(() => learn(ev2, stock), /not an address, a counter or a known checksum|don't match/), "a data byte that follows no rule is refused");
  ok(await throwsLike(() => learn(ev.slice(0, 6), stock), /not a recording of a whole update/), "a few frames are not a recording of an update");
}

console.log("--- WebHID io (report ID 9)");
{
  const sent = [];
  const listeners = [];
  const device = {
    collections: [{ usagePage: 0xff00, usage: 1, outputReports: [{ reportId: 9 }] }],
    addEventListener: (t, f) => listeners.push(f),
    sendReport: async (id, body) => { sent.push([id, Uint8Array.from(body)]); setTimeout(() => listeners.forEach((f) => f({ reportId: 9, data: new DataView(Uint8Array.from([0x31, 0, 0]).buffer) })), 1); },
  };
  const io = hidIoBy(device);
  await io.write(Uint8Array.from([0x09, 0x31, 1, 2]), "output");
  const r = await io.read(500, "input", false);
  ok(sent[0][0] === 9 && same(sent[0][1], [0x31, 1, 2]) && r && same(r, [0x09, 0x31, 0, 0]), "report ID 9 goes as sendReport(9, rest) and answers come back with the ID in front");
  ok((await io.read(20, "input", false)) === null, "no answer within the time: null");
}

console.log(`\n${n - fails} of ${n} checks passed`);
if (fails) process.exit(1);
