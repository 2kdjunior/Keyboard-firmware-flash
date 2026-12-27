// A file longer than the recorded one: which update protocols allow it, and is
// what goes over right to the last byte? (app/learn/grow.mjs)
//
//   node app/tests/learn_grow_check.mjs             the makers' protocols and made-up ones
//   node app/tests/learn_grow_check.mjs 300 420     made-up ones with other seeds only
//
// 1. Every maker's protocol this repo has a pretend keyboard for: where the
//    recording shows how, a longer image goes onto a FRESH pretend keyboard,
//    which must take all of it. Everywhere else a longer file is refused
//    before anything is sent.
// 2. Made-up keyboards that check every byte (learn_synth.mjs).
// 3. A keyboard that is not told the size, or whose counter runs over, is refused.
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU General Public License as published by the Free Software
// Foundation, either version 3 of the License, or (at your option) any later
// version. See <https://www.gnu.org/licenses/>.
import { fakeClock, program, eq } from "./learn_rec.mjs";
fakeClock();
const { boards } = await import("./learn_boards.mjs"), S = await import("./learn_synth.mjs"), L = await import("../learn/learn.mjs"), { pretendLink } = await import("../learn/link.mjs");

let n = 0, fails = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log(`  FAIL ${m}`); } return !!c; };
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
const [a, z] = process.argv.slice(2).map(Number);
const grown = (t, img, more) => { const g = new Uint8Array(L.room(t).sizeFor(img.length + more)); g.set(img); for (let i = img.length; i < g.length; i++) g[i] = (i * 7 + (i >> 8)) & 255; return g; };

if (!a) {
  // the ones whose recording shows it, and how much longer to try
  const YES = [["rongyuan ry6602", 9000], ["rongyuan 3151:502a", 14000], ["bytech-style a", 6000], ["madlions v1", 12000], ["madlions v2", 12000]];
  const said = [];
  for (const b of boards) {
    if (b.expect !== "ok") continue;
    const stock = b.stock(), r = await L.learn(await b.record(stock), { stock });
    if (!ok(r.ok, `${b.name}: ${r.why}`)) continue;
    const t = L.loadTemplate(L.saveTemplate(r.template, { share: true })), want = YES.find(([w]) => b.name.toLowerCase().includes(w)), room = L.room(t);
    const src = r.stock.bytes;
    if (!want) {
      const big = new Uint8Array(src.length + 4096).fill(0xff); big.set(src);
      const c = L.canCarry(t, big, { grow: true });
      ok(!room.longer && !c.ok && c.code === "size", `${b.name}: a longer file must be refused`);
      let sent = 0;
      try { await L.replay(t, big, { send: async () => { sent++; }, read: async () => null, next: async () => null }, { grow: true }); ok(false, `${b.name}: replay went on`); } catch (e) { ok(!sent && !e.wrote, `${b.name}: something was sent`); }
      said.push(`no  ${b.name.slice(0, 60)}: ${t.image.longer.why}`);
      continue;
    }
    if (!ok(room.longer, `${b.name}: should allow a longer file: ${room.why}`)) continue;
    const img = grown(t, src, want[1]);
    ok(img.length > src.length && !L.canCarry(t, img).ok, `${b.name}: without grow it stays refused`);
    const c = L.canCarry(t, img, { grow: true });
    if (!ok(c.ok, `${b.name}: ${c.why}`)) continue;
    const f = b.fresh();
    try {
      if (f.normal) await L.enter(t, await f.normal());
      await L.replay(t, img, typeof f.link === "function" ? await f.link() : f.link, { grow: true });
      await f.settle?.(); await nap(500);
      ok(f.good(img), `${b.name}: the pretend flash holds the longer image`); ok(!f.bad().length, `${b.name}: ${JSON.stringify(f.bad()).slice(0, 200)}`);
      said.push(`yes ${b.name.slice(0, 60)}: ${src.length} recorded, ${img.length} written, up to ${room.most}`);
    } catch (e) { ok(false, `${b.name}: ${e.message}`); }
    const over = new Uint8Array(room.most + 4096).fill(0xff); over.set(src);
    ok(!L.canCarry(t, over, { grow: true }).ok, `${b.name}: past the length that was tried out`);
  }
  console.log(said.join("\n"));
}

// made-up keyboards, each strict about every byte
let yes = 0, no = 0, wrong = 0, stopped = 0; const why = new Map();
for (let seed = a || 1; seed <= (z || a || 70); seed++) {
  const p = S.makeProto(seed), stock = S.stockFor(p, 3), { trace } = await S.record(p, stock), r = await L.learn(trace, { stock });
  if (!r.ok) continue;
  const t = L.loadTemplate(L.saveTemplate(r.template)), room = L.room(t);
  if (!room.longer) { no++; why.set(room.why, (why.get(room.why) || 0) + 1); continue; }
  const img = S.stockFor({ ...p, size: Math.min(room.sizeFor(72 * 1024), room.most) }, 4), c = L.canCarry(t, img, { grow: true });
  if (!c.ok) { no++; why.set(c.why, (why.get(c.why) || 0) + 1); continue; }
  const { board, link } = S.fresh(p, 2);
  let err = null;
  try { await L.replay(t, img, pretendLink(link), { grow: true }); } catch (e) { err = e.message; }
  // (an answer that would look new with any other file of the same length too: it stops there, nothing wrong was sent)
  if (err && /gave an answer the recording does not have/.test(err) && !board.bad.length) { stopped++; continue; }
  if (ok(!err && !board.bad.length && board.done && board.total === img.length + c.padded && img.every((v, i) => board.flash[i] === v), `seed ${seed}: ${err || ""} ${board.bad.join("; ")} (${S.sayProto(p)})`)) yes++; else wrong++;
}
console.log(`\nmade-up keyboards: ${yes} took a longer file exactly, ${no} are refused, ${stopped} stopped at an answer they did not know, ${wrong} wrong`);
for (const [w, k] of [...why].sort((x, y) => y[1] - x[1])) console.log(`   ${k} x ${w}`);
ok(stopped * 20 <= yes + stopped + no, "few stop half way");
if (!a) ok(yes >= 25, "enough made-up keyboards allow it");
void program; void eq;
console.log(`${n - fails} of ${n} checks passed`);
process.exit(fails ? 1 : 0);
