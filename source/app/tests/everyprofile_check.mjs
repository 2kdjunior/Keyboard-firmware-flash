// "On every profile" (3.1), plain Node: which profiles a change goes to
// (everyprofile.mjs) and its way back through the one Undo (undo.mjs).
//   node app/tests/everyprofile_check.mjs
import { planProfiles, planWords } from "../everyprofile.mjs";
import { createUndo } from "../undo.mjs";

let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const maps = () => [[55, 2, 3], [55, 2, 3], [41, 2, 3], [39, 2, 3]];
let r = planProfiles(maps(), 0, [[0, 39]]);
ok(same(r.writes, [[0, 0, 55, 39], [1, 0, 55, 39]]), "written where the key had the same old code");
ok(same(r.changed, [0, 1]) && same(r.already, [3]) && same(r.skipped, [2]), "another code is left alone; one that has the new code already is not counted as changed");
ok(planWords(r, 4) === "Changed on 2 profiles; 1 had it already; profile 3 has its own key there.", planWords(r, 4));
r = planProfiles([[39], [39]], 0, [[0, 39]]);
ok(!r.writes.length && planWords(r, 2) === "It was so on all 2 profiles already.", "nothing to change: says so");
ok(planWords(planProfiles([[55], [55]], 0, [[0, 39]]), 2) === "Changed on all 2 profiles.", "all of them: says so");
ok(planWords(planProfiles([[55], [1], [2], [55]], 0, [[0, 39]]), 4) === "Changed on 2 profiles; profiles 2 and 3 have their own keys there.", "two with their own are both named");

// a swap of keys 0 and 1: profile 2 differs on one of them
const sw = [[55, 2], [55, 9], [55, 2]];
r = planProfiles(sw, 0, [[0, 2], [1, 55]], true);
ok(same(r.skipped, [1]) && !r.writes.some((w) => w[0] === 1) && r.writes.length === 4, "a swap is whole or not at all");
// profile 2 has one of the two codes on both keys (its own), 3 is swapped
// already, 4 has other keys, 5 is as the one shown
const dup = [[31, 33], [33, 33], [33, 31], [9, 8], [31, 33]];
r = planProfiles(dup, 0, [[0, 33], [1, 31]], true);
ok(same(r.writes, [[0, 0, 31, 33], [0, 1, 33, 31], [4, 0, 31, 33], [4, 1, 33, 31]]), "a swap writes only where both keys were as on the one shown");
ok(same(r.changed, [0, 4]) && same(r.already, [2]) && same(r.skipped, [1, 3]), "one code on both keys is its own; swapped before is not changed");
r = planProfiles(sw, 0, [[0, 2], [1, 55]]);
ok(same(r.skipped, [1]) && r.writes.some((w) => w[0] === 1 && w[1] === 0), "several keys (Clear): each on its own");

{
  const u = createUndo({ kbId: "a" });
  let back = 0;
  u.note("keys", "the change on Caps", async () => { back++; });
  u.done();
  ok(u.of("keys")?.name === "the change on Caps", "the change has its Undo");
  await u.undo("keys");
  ok(back === 1 && !u.of("keys"), "Undo runs its own way back, once");
}
console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
