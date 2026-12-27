// The answers of every Soul from 2.03 to 2.15 (and a newer one), with whatever
// the last answer left in the buffer (oldsoul.mjs): INFO says what that
// version is and has, and nothing it left is taken for a setting.
//   node app/tests/oldsoul_check.mjs
import { Keyboard } from "../protocol.mjs";
import { oldSoul, VERSIONS } from "./oldsoul.mjs";
let fails = 0;
const ok = (c, m, more = "") => { console.log((c ? "ok   " : "FAIL ") + m + (c ? "" : "  " + more)); if (!c) fails++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

for (const v of Object.keys(VERSIONS)) {
  const n = +v.split(".")[1], tx = oldSoul(v), kb = new Keyboard(tx, 68), wrong = [];
  const want = { soul: n >= 8 ? v : n === 5 ? "2.05" : null, gameKeys: n >= 6, v207: n >= 7, v208: n >= 8, v210: n >= 10, echoGuard: n >= 11, proof: n >= 11, v214: n >= 14, switches: n >= 15, boardBlock: false, at32: false, boardId: 0, leftOut: 0 };
  const before = { "nothing": () => {}, "the same byte everywhere": (b) => tx.left(b), "live view": () => kb.live(), "actuation": () => kb.actuations(0), "key settings": () => kb.soulKeys(0), "keymap": () => kb.keymap(0, 0), "pairs": () => kb.pairs(), "suggestions": () => kb.kpSuggestions() };
  for (const [name, f] of Object.entries(before)) for (const b of name.startsWith("the same") ? [1, 2, 3, 5, 255] : [0]) {
    await f(b);
    const i = await kb.soulInfo(), bad = Object.entries(want).filter(([k, x]) => i[k] !== x).map(([k]) => `${k} ${i[k]}`);
    if (bad.length) wrong.push(`after ${name} ${b || ""}: ${bad.join(", ")}`);
  }
  ok(!wrong.length, `${v}: INFO is read as what it is, whatever was asked before`, wrong[0]);

  tx.left(255);
  await kb.keyPrint(true); await new Promise((r) => setTimeout(r, 30)); tx.st.recStart -= 60000; await kb.keyPrint(false);
  const sug = await kb.kpSuggestions(), right = new Keyboard(tx.fk, 68), as = await right.kpSuggestions();
  ok(same(sug, n === 3 ? as.map((x) => ({ ...x, topDz: 0, bottomDz: 0 })) : as) && sug.some((x) => x.ok), `${v}: Key Print's suggestions${n === 3 ? " (8 bytes each)" : ""}`);
  if (n >= 6) { tx.left(255); const l = await kb.lowest(); ok(l.keys.every((k) => k.confirmMs === 0.5 && !k.reach), `${v}: what Lowest point learned`); }
  if (n < 11) { tx.left(1); ok(!(await kb.pairs()).lastChange, `${v}: no last change of direction in its pairs`); }
}
console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
