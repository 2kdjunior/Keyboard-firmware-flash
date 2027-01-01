// Every maker's update protocol this repo can speak, learned from ONE
// recording of it and nothing else: app/learn is not told the brand.
//
//   node app/tests/learn_boards_check.mjs           with the stock file, then another image
//   node app/tests/learn_boards_check.mjs blind     without the file, then the stock image back
//   node app/tests/learn_boards_check.mjs [blind] <words>   only boards with these words
//
// For each: record the repo's own driver writing a stock image to its pretend
// keyboard, learn, save and load the result as JSON, then replay onto a FRESH
// pretend keyboard (which checks counters, addresses and check numbers itself)
// and compare its flash. Boards that must be refused must be refused, for the
// right reason.
import { boards } from "./learn_boards.mjs";
import { eq } from "./learn_rec.mjs";
import * as L from "../learn/learn.mjs";
import { exportLearned, readLearned } from "../addkb/share.mjs";
import { sha256 } from "../addkb/store.mjs";

const blind = process.argv.includes("blind"), only = process.argv.slice(2).filter((x) => x !== "blind").join(" ").toLowerCase();
let n = 0, fails = 0, learned = 0, refused = 0, wrong = 0, plain = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log(`  FAIL ${m}`); } return c; };
const nap = (ms) => new Promise((r) => setTimeout(r, ms));

// stretches of the maker's firmware inside the saved JSON
function firmwareInside(json, stock) {
  const B = Buffer.from(stock), had = new Set();
  for (const [h] of json.matchAll(/(?:[0-9a-f]{2}){12,}/g)) {
    if (had.has(h)) continue;
    had.add(h);
    const b = Buffer.from(h, "hex");
    for (let i = 0; i + 12 <= b.length; i++) { const w = b.subarray(i, i + 12); if (new Set(w).size >= 7 && B.includes(w)) return w.toString("hex"); }
  }
  return null;
}

for (const b of boards) {
  if (only && !b.name.toLowerCase().includes(only)) continue;
  if (blind && b.blind === false) { console.log(`-- ${b.name}: not tried without the file`); continue; }
  const stock = b.stock(), trace = await b.record(stock);
  const t0 = performance.now(), r = await L.learn(trace, { stock: blind ? null : stock }), ms = Math.round(performance.now() - t0);
  const want = blind && b.noBlind ? b.noBlind : b.expect;
  if (b.expect === "ok") plain++;
  if (want !== "ok") {
    const good = ok(!r.ok && want.includes(r.code), `${b.name}: should be refused (${want}), got ${r.ok ? "ok" : r.code}`);
    ok(r.why && !/undefined|NaN|\u2014/.test(r.why) && r.template === null, `${b.name}: a plain reason`);
    if (good) refused++;
    console.log(`no ${b.name}\n     ${r.code}: ${r.why}`);
    continue;
  }
  if (!ok(r.ok, `${b.name}: ${r.code}: ${r.why}`)) continue;
  ok(r.proof.explained === r.proof.packets && r.proof.packets > 100, `${b.name}: the whole recording made again`);
  if (b.enter) ok(r.enter && r.enter.from.pid === b.enter[0] && r.enter.to.pid === b.enter[1], `${b.name}: update mode ${JSON.stringify(b.enter)}, got ${r.enter && [r.enter.from.pid, r.enter.to.pid]}`);
  const sentStock = b.sent ? b.sent(stock) : stock;
  ok(eq(r.stock.bytes.slice(0, sentStock.length), sentStock.slice(0, r.stock.bytes.length)) && r.stock.bytes.length >= sentStock.length - 8, `${b.name}: the stock image taken out of the recording is the stock file`);
  const json = L.saveTemplate(r.template, { share: true }), t = L.loadTemplate(json);
  ok(!firmwareInside(json, stock), `${b.name}: firmware in the saved JSON: ${firmwareInside(json, stock)}`);
  ok(!/"soft"/.test(json), `${b.name}: this keyboard's own answer bytes in the shared JSON`);
  ok([L.describe(t)].flat().join(" ").length > 40, `${b.name}: describe()`);
  ok(L.canCarry(r.template, r.stock.bytes).ok, `${b.name}: the learned stock goes back: ${L.canCarry(r.template, r.stock.bytes).why}`);
  const looked = L.vet(t);
  ok(looked.ok, `${b.name}: vet: ${looked.why}`);
  const D = r.template.device;
  let shared = "", back = { ok: false, why: "" };
  try {
    shared = exportLearned({ vid: D.vid, pid: D.pid, name: b.name.slice(0, 60), chip: "learned", template: t, stock: { bytes: r.stock.bytes, sha256: await sha256(r.stock.bytes), size: r.stock.bytes.length, base: (r.stock.base || 0) >>> 0 }, wiring: null });
    back = readLearned(shared, { vid: D.vid, pid: D.pid });
  } catch (e) { back = { ok: false, why: e.message }; }
  ok(back.ok, `${b.name}: shared file: ${back.why}`);
  // with the file: another image. Without: the image found in the recording goes back
  // (what the updater put behind the real end does not count)
  let img = blind ? r.stock.bytes : b.other();
  if (!blind) { if (b.sent) img = b.sent(img); if (b.program || (b.fill === "stock" && img.length < r.stock.bytes.length)) img = L.prepare(t, r.stock.bytes, img); }
  const c = L.canCarry(t, img);
  if (!ok(c.ok, `${b.name}: canCarry: ${c.why}`)) continue;
  const f = b.fresh();
  let last = 0, went = null;
  try {
    if (f.normal) await L.enter(t, await f.normal());
    const link = typeof f.link === "function" ? await f.link() : f.link;
    went = await L.replay(t, img, link, { onProgress: (p) => { last = p; } });
    await f.settle?.(); await nap(500);
  } catch (e) { ok(false, `${b.name}: ${e.message}`); continue; }
  const good = ok(f.good(b.at ? img.slice(b.at) : img.slice(0, t.image.used?.size)), `${b.name}: the pretend flash holds exactly the image`) & ok(f.bad().length === 0, `${b.name}: the pretend keyboard complained: ${JSON.stringify(f.bad()).slice(0, 200)}`);
  ok(last === 1, `${b.name}: progress gets to the end`);
  if (good) learned++; else wrong++;
  console.log(`ok ${b.name}\n     ${r.proof.packets} messages, learned in ${ms} ms, ${went.sent} sent, ${went.answers} answers checked, ${(json.length / 1024).toFixed(1)} KB saved`);
}
console.log(`\n${learned} of ${plain} plain protocols learned ${blind ? "without" : "with"} the file and replayed exactly, ${refused} refused as they should be, ${wrong} wrong`);
console.log(`${n - fails} of ${n} checks passed`);
process.exit(fails ? 1 : 0);
