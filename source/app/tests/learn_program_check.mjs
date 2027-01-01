// Program checks learning and adding a keyboard share: the same stack-pointer
// window, a RISC-V file that is a program, Intel HEX records, and a shared
// template without this keyboard's own answer bytes.
//
//   node app/tests/learn_program_check.mjs
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU General Public License as published by the Free Software
// Foundation, either version 3 of the License, or (at your option) any later
// version. See <https://www.gnu.org/licenses/>.
import { boards } from "./learn_boards.mjs";
import * as L from "../learn/learn.mjs";
import { exportLearned, readLearned } from "../addkb/share.mjs";
import { sha256 } from "../addkb/store.mjs";
import { createEngine } from "../addkb/engine.mjs";

let n = 0, fails = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log(`  FAIL ${m}`); } return !!c; };

function hexFile(bytes, { badSum = false, badLen = false } = {}) {
  const lines = [];
  const rec = (len, addr, type, data) => {
    const b = [len, (addr >> 8) & 255, addr & 255, type, ...data];
    let sum = 0; for (const x of b) sum = (sum + x) & 255;
    const cc = badSum ? 0 : ((~sum + 1) & 255);
    return ":" + [...b, cc].map((x) => x.toString(16).padStart(2, "0")).join("").toUpperCase();
  };
  for (let i = 0; i < bytes.length; i += 16) {
    const d = [...bytes.subarray(i, Math.min(i + 16, bytes.length))];
    const nlen = badLen && i === 0 ? Math.max(0, d.length - 1) : d.length;
    lines.push(rec(nlen, i & 0xffff, 0, d));
    if ((i + 16) % 0x10000 === 0 && i + 16 < bytes.length) {
      const hi = (i + 16) >> 16;
      lines.push(rec(2, 0, 4, [(hi >> 8) & 255, hi & 255]));
    }
  }
  lines.push(rec(0, 0, 1, []));
  return new TextEncoder().encode(lines.join("\n") + "\n");
}

const ml = boards.find((b) => b.name === "MadLions V2");
const hpm = boards.find((b) => /HPMicro/.test(b.name));
const woot = boards.find((b) => /Wooting 80HE, bootloader 2.3/.test(b.name));

{
  const stock = ml.stock(), rec = await ml.record(stock), r = await L.learn(rec, { stock });
  ok(r.ok, `MadLions V2 learns: ${r.why}`);
  ok(r.ok && L.canCarry(r.template, r.stock.bytes).ok, "learn and canCarry agree on the stock image");
  const badSp = stock.slice();
  new DataView(badSp.buffer).setUint32(0, 0x24000000, true);
  const recSp = await ml.record(badSp), rSp = await L.learn(recSp, { stock: badSp });
  ok(!rSp.ok && rSp.code === "not-program", `a stack pointer outside the window is refused at learn, got ${rSp.ok ? "ok" : rSp.code}: ${rSp.why}`);
  const edge = stock.slice();
  new DataView(edge.buffer).setUint32(0, 0x20000000, true);
  const recEdge = await ml.record(edge), rEdge = await L.learn(recEdge, { stock: edge });
  ok(!rEdge.ok && rEdge.code === "not-program", `stack pointer 0x20000000 is refused at learn, got ${rEdge.ok ? "ok" : rEdge.code}`);
  const hex = hexFile(stock), rh = await L.learn(rec, { stock: hex });
  ok(rh.ok && rh.stock.bytes.length === stock.length && stock.every((v, i) => rh.stock.bytes[i] === v), `a good HEX file learns: ${rh.why}`);
  const bad = await L.learn(rec, { stock: hexFile(stock, { badSum: true }) });
  ok(!bad.ok && /check sum|HEX/.test(bad.why), `a HEX file with a wrong check sum is refused: ${bad.why}`);
  const short = await L.learn(rec, { stock: hexFile(stock, { badLen: true }) });
  ok(!short.ok, `a HEX file whose length does not match the record is refused: ${short.why}`);
  const eng = createEngine();
  if (r.ok) {
    const same = await eng.checkStock({ template: r.template, stock: { sha256: await sha256(r.stock.bytes) } }, hex);
    ok(same.ok && same.same, `the wizard unpacks a HEX stock file: ${same.why || ""}`);
    const refused = await eng.checkStock({ template: r.template, stock: { sha256: await sha256(r.stock.bytes) } }, hexFile(stock, { badSum: true }));
    ok(!refused.ok, `the wizard refuses a damaged HEX stock file: ${refused.why}`);
  }
}

{
  const stock = hpm.stock(), rec = await hpm.record(stock), r = await L.learn(rec, { stock });
  ok(r.ok && r.template.image.info.arch === "riscv", `HPM learns as RISC-V: ${r.why}`);
  if (r.ok) {
    ok(L.canCarry(r.template, r.stock.bytes).ok, "HPM stock is a program canCarry accepts");
    ok(L.canCarry(r.template, hpm.other()).ok, `HPM other image: ${L.canCarry(r.template, hpm.other()).why}`);
    const fill = r.stock.bytes.slice();
    for (let i = 0; i < fill.length; i++) if (i < 1024 || i >= 1035) fill[i] = 0x11;
    const c = L.canCarry(r.template, fill);
    ok(!c.ok && c.code === "not-program", `a RISC-V file that is not a program is refused: ${c.code} ${c.why}`);
    const json = L.saveTemplate(r.template, { share: true }), t = L.loadTemplate(json);
    const looked = L.vet(t);
    ok(looked.ok, `HPM share form passes vet: ${looked.why}`);
    const D = r.template.device;
    let text = "", back = { ok: false };
    try {
      text = exportLearned({ vid: D.vid, pid: D.pid, name: "HPM", chip: "hpm5300", template: t, stock: { bytes: r.stock.bytes, sha256: await sha256(r.stock.bytes), size: r.stock.bytes.length, base: 0 }, wiring: null });
      back = readLearned(text, { vid: D.vid, pid: D.pid });
    } catch (e) { back = { ok: false, why: e.message }; }
    ok(back.ok, `HPM template can be shared: ${back.why || ""}`);
  }
}

{
  const stock = woot.stock(), rec = await woot.record(stock), r = await L.learn(rec, { stock });
  ok(r.ok, `Wooting learns: ${r.why}`);
  if (r.ok) {
    const raw = L.saveTemplate(r.template), shared = L.saveTemplate(r.template, { share: true });
    ok(/"soft"/.test(raw), "the local template still holds this keyboard's answer bytes");
    ok(!/"soft"/.test(shared), "the shared template does not");
    const D = r.template.device;
    const text = exportLearned({ vid: D.vid, pid: D.pid, name: "Wooting", chip: "wooting", template: JSON.parse(shared), stock: { bytes: r.stock.bytes, sha256: await sha256(r.stock.bytes), size: r.stock.bytes.length, base: (r.stock.base || 0) >>> 0 }, wiring: null });
    ok(!/"soft"/.test(text) && readLearned(text).ok, "export of the share form has no soft answer bytes");
  }
}

{
  const stock = woot.stock(), rec = await woot.record(stock), r = await L.learn(rec, { stock });
  ok(r.ok && r.enter?.steps?.some((s) => s.a), `Wooting learn keeps update-mode answers: ${r.why}`);
  if (r.ok && r.enter) {
    const f = woot.fresh();
    let err = null;
    try { await L.enter(r.template, await f.normal()); } catch (e) { err = e; }
    ok(!err, `Wooting enter accepts the recorded answers: ${err?.message || ""}`);
    const bad = woot.fresh();
    const link = await bad.normal();
    const next = link.next.bind(link);
    link.next = async (...a) => { const x = await next(...a); if (x?.bytes?.length) x.bytes[0] ^= 1; return x; };
    let wrong = null;
    try { await L.enter(r.template, link); } catch (e) { wrong = e; }
    ok(wrong && /answer/.test(wrong.message), `Wooting enter refuses a wrong answer: ${wrong?.message || "accepted"}`);
  }
}

console.log(`${n - fails} of ${n} checks passed`);
process.exit(fails ? 1 : 0);
