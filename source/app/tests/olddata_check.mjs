// What 3.1.1 learned from a recording of a maker's updater, kept on the PC or
// sent to a friend as a file, still puts a firmware on with this program; and
// what this one learned does with 3.1.1. The 3.1.1 half is the released one,
// out of this repository's tag. Every board of learn_boards.mjs, both ways.
//   node app/tests/olddata_check.mjs [words of a board's name]
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { boards } from "./learn_boards.mjs";
import * as NOW from "../learn/learn.mjs";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url)), only = process.argv.slice(2).join(" ").toLowerCase();
let tar;
try { tar = execFileSync("git", ["-C", ROOT, "archive", "v3.1.1:source/app"], { maxBuffer: 1 << 30, stdio: ["ignore", "pipe", "ignore"] }); }
catch { console.log("skipped: 3.1.1 is not in this git copy"); process.exit(0); }
const dir = mkdtempSync(join(tmpdir(), "olddata-"));
execFileSync("tar", ["-x", "-C", dir], { input: tar });
const OLD = await import(join(dir, "learn/learn.mjs"));
let n = 0, fails = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log(`FAIL ${m}`); } return c; };

for (const b of boards) {
  if (b.expect !== "ok" || (only && !b.name.toLowerCase().includes(only))) continue;
  const stock = b.stock(), rec = await b.record(stock), said = [];
  const trace = rec instanceof Uint8Array ? rec : JSON.parse(JSON.stringify(rec));   // as the file on the PC
  for (const [way, from, to] of [["3.1.1 -> now", OLD, NOW], ["now -> 3.1.1", NOW, OLD]]) {
    const r = await from.learn(trace, { stock });
    if (from === OLD && !r.ok) { said.push(`${way}: 3.1.1 could not learn it`); continue; }
    if (!ok(r.ok, `${b.name}, ${way}: not learned: ${r.why}`)) continue;
    try {
      const t = to.loadTemplate(from.saveTemplate(r.template, { share: true }));
      let img = b.other();
      if (b.sent) img = b.sent(img);
      if (b.program || (b.fill === "stock" && img.length < r.stock.bytes.length)) img = to.prepare(t, r.stock.bytes, img);
      const c = to.canCarry(t, img);
      if (!ok(c.ok, `${b.name}, ${way}: ${c.why}`)) continue;
      const f = b.fresh();
      if (f.normal) await to.enter(t, await f.normal());
      await to.replay(t, img, typeof f.link === "function" ? await f.link() : f.link, {});
      await f.settle?.(); await new Promise((z) => setTimeout(z, 300));
      if (ok(f.good(b.at ? img.slice(b.at) : img.slice(0, t.image.used?.size)) && !f.bad().length, `${b.name}, ${way}: the pretend keyboard does not hold the file`)) said.push(`${way} goes on`);
    } catch (e) { ok(false, `${b.name}, ${way}: ${e.message}`); }
  }
  console.log(`ok   ${b.name}: ${said.join(", ")}`);
}
rmSync(dir, { recursive: true, force: true });
console.log(fails ? `${fails} of ${n} FAILED` : `all ${n} passed`);
process.exit(fails ? 1 : 0);
