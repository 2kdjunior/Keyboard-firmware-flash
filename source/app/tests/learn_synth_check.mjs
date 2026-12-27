// Made-up keyboards against app/learn: every seed is another update protocol
// (HID, feature reports, bulk, control transfers; pieces of 8 to 4096 bytes;
// counters, places, lengths and check numbers of many kinds). Each one is
// recorded once and learned from that recording, with the maker's file and
// without it. Then another program goes to a fresh pretend keyboard that
// checks every byte it gets.
//
//   node app/tests/learn_synth_check.mjs            the fixed list (under a minute)
//   node app/tests/learn_synth_check.mjs 261 300    any other seeds: counts only, a wrong replay still fails
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU General Public License as published by the Free Software
// Foundation, either version 3 of the License, or (at your option) any later
// version. See <https://www.gnu.org/licenses/>.
import { fakeClock } from "./learn_rec.mjs";
fakeClock();
const S = await import("./learn_synth.mjs"), L = await import("../learn/learn.mjs"), { pretendLink } = await import("../learn/link.mjs");

const [a, z] = process.argv.slice(2).map(Number);
// one of every way of talking, and the ones that once went wrong
const FIXED = [1, 2, 3, 7, 8, 11, 14, 15, 17, 19, 24, 33, 38, 54, 55, 56, 139, 178, 208, 246, 436, 467, 499];
const TWO_ANSWERS = [227];             // one byte in it could be two things: has to be refused
const seeds = a ? Array.from({ length: (z || a) - a + 1 }, (_, i) => a + i) : [...FIXED, ...TWO_ANSWERS];
let fails = 0;
const count = { file: { ok: 0, no: 0 }, blind: { ok: 0, no: 0 } }, wrong = [];
const fail = (m) => { fails++; console.log(`  FAIL ${m}`); };

for (const seed of seeds) {
  const p = S.makeProto(seed), stock = S.stockFor(p, 3), { trace, board: first } = await S.record(p, stock);
  if (first.bad.length || !first.done) { fail(`${seed}: the made-up updater and its keyboard do not agree`); continue; }
  const said = [];
  for (const way of ["file", "blind"]) {
    const r = await L.learn(trace, { stock: way === "file" ? stock : null });
    let why = r.ok ? null : `${r.code}: ${r.why}`, good = false;
    if (r.ok) {
      if (r.proof.explained !== r.proof.packets) fail(`${seed} ${way}: ok without a whole proof`);
      const img = S.stockFor({ ...p, size: r.stock.bytes.length }, 4), t = L.loadTemplate(L.saveTemplate(r.template)), can = L.canCarry(t, img);
      if (!can.ok) why = `${can.code}: ${can.why}`;
      else {
        const { board, link } = S.fresh(p, 2);
        let err = null;
        try { await L.replay(t, img, pretendLink(link)); } catch (e) { err = e.message; }
        good = !err && !board.bad.length && board.done && img.every((v, i) => board.flash[i] === v);
        if (!good) { wrong.push(`${seed} ${way}`); fail(`${seed} ${way}: WRONG: ${err || ""} ${board.bad.join("; ")}`); }
      }
    }
    count[way][good ? "ok" : "no"]++;
    if (!a && good !== !TWO_ANSWERS.includes(seed) && !wrong.includes(`${seed} ${way}`)) fail(`${seed} ${way}: ${why || "learned, and should have been refused"}`);
    said.push(good ? "ok" : why ? why.split(":")[0] : "wrong");
  }
  console.log(`${said.join(" / ").padEnd(24)} ${seed}: ${S.sayProto(p)}`);
}
const n = seeds.length;
console.log(`\nwith the file ${count.file.ok} of ${n}, without it ${count.blind.ok} of ${n} learned and replayed exactly; ${wrong.length} wrong`);
console.log(fails ? `${fails} checks failed` : "all checks passed");
process.exit(fails ? 1 : 0);
