// What app/learn must NOT do: guess. Encrypted and signed updates, broken and
// noisy recordings, damaged files, wrong answers in the middle of a write.
//
//   node app/tests/learn_refuse_check.mjs [words]
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU General Public License as published by the Free Software
// Foundation, either version 3 of the License, or (at your option) any later
// version. See <https://www.gnu.org/licenses/>.
import { fakeClock, rng } from "./learn_rec.mjs";
fakeClock();
const S = await import("./learn_synth.mjs"), L = await import("../learn/learn.mjs"), { pretendLink, hidLink, usbLink } = await import("../learn/link.mjs");
const { unhx, hx } = await import("../learn/trace.mjs");

const only = process.argv.slice(2).join(" ").toLowerCase();
let n = 0, fails = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log(`  FAIL ${m}`); } return !!c; };
const tests = [];
const test = (name, f) => tests.push([name, f]);
const plain = (why) => why && !/undefined|NaN|\[object|\u2014/.test(why) && /[.!]$/.test(why.trim());
const no = async (trace, opts, codes, what) => {
  const r = await L.learn(trace, opts);
  ok(!r.ok && r.template === null, `${what}: learned, and should have been refused`);
  if (r.ok) return r;
  ok(!codes || codes.includes(r.code), `${what}: refused as ${r.code} (${r.why}), not ${codes}`);
  ok(plain(r.why), `${what}: a plain reason: ${r.why}`);
  return r;
};
const HID = S.makeProto(17), CTL = S.makeProto(22), BULK = S.makeProto(8), ASK = S.makeProto(3), RUN = S.makeProto(1);
const stockOf = (p) => S.stockFor(p, 3), otherFor = (p, r) => S.stockFor({ ...p, size: r.stock.bytes.length }, 4);
const good = new Map();
const learned = async (p) => { if (!good.has(p)) { const stock = stockOf(p), { trace } = await S.record(p, stock), r = await L.learn(trace, { stock }); if (!r.ok) throw new Error(`${p.seed}: ${r.why}`); good.set(p, { stock, trace, r }); } return good.get(p); };
const holds = (board, img) => board.done && !board.bad.length && img.every((v, i) => board.flash[i] === v);
// bytes that only the maker can make: well mixed, from the data
const secret = (d, len, key = 7) => { let a = S.crc32(d) ^ key; const f = rng(a >>> 0); return f.bytes(len); };

test("encrypted firmware", async () => {
  for (const p of [HID, CTL, BULK]) {
    const stock = stockOf(p), key = rng(99).bytes(stock.length), enc = stock.map((v, i) => v ^ key[i]), { trace } = await S.record(p, enc);
    await no(trace, { stock }, ["not-found", "encrypted"], `${p.via}, plain file, scrambled on the wire`);
    await no(trace, {}, ["encrypted", "not-found", "not-program"], `${p.via}, no file`);
    await no(trace, { stock: enc }, ["encrypted", "not-program"], `${p.via}, the maker's file is scrambled too`);
  }
});
test("signed firmware", async () => {
  for (const [p, len] of [[HID, 32], [CTL, 32], [ASK, 16], [BULK, 32]]) {
    const stock = stockOf(p), { trace } = await S.record(p, stock, { blob: secret(stock, len) });
    await no(trace, { stock }, ["signed", "unexplained"], `${p.via}, ${len} bytes in the last message`);
    await no(trace, {}, null, `${p.via}, ${len} bytes in the last message, no file`);
  }
  for (const [p, len] of [[HID, 8], [BULK, 16], [CTL, 4]]) {
    const stock = stockOf(p), { trace } = await S.record(p, stock, { hook: (b) => Uint8Array.from([...b, ...secret(b, len)]) });
    await no(trace, { stock }, ["signed", "unexplained"], `${p.via}, ${len} bytes in every message`);
    await no(trace, {}, null, `${p.via}, ${len} bytes in every message, no file`);
  }
});
test("a check number of the maker's own", async () => {
  for (const len of [2, 3, 4]) for (const key of [1, 2, 3]) {
    const stock = stockOf(HID), blob = secret(stock, len, key).map((v) => (v & 0x7f) | 0x81), { trace } = await S.record(HID, stock, { blob });
    await no(trace, { stock }, ["signed", "unexplained"], `${len} bytes (${hx(blob)}) nobody knows`);
  }
});
test("cut short, or with pieces missing", async () => {
  for (const p of [HID, CTL, BULK]) {
    const stock = stockOf(p), N = Math.ceil(stock.length / p.S);
    for (const stop of [Math.floor(N / 4), Math.floor(N / 2), N - 1, N]) {
      const { trace } = await S.record(p, stock, stop < N ? { stop } : { noEnd: true });
      await no(trace, { stock }, ["truncated"], `${p.via}, stopped after ${stop} of ${N}`);
      await no(trace, {}, null, `${p.via}, stopped after ${stop} of ${N}, no file`);
    }
    for (const lost of [[Math.floor(N / 3)], [2, 3, 4], [N - 2]]) {
      const { trace } = await S.record(p, stock, { lost });
      await no(trace, { stock }, null, `${p.via}, message ${lost} of ${N} missing`);
      await no(trace, {}, null, `${p.via}, message ${lost} of ${N} missing, no file`);
    }
  }
});
test("the wrong file, no update, damaged recordings", async () => {
  const { trace } = await learned(HID);
  await no(trace, { stock: S.stockFor({ ...HID, seed: 5 }, 9) }, ["not-found", "truncated"], "another keyboard's file");
  await no(trace, { stock: new Uint8Array(0) }, null, "an empty file");
  await no({ ...trace, events: trace.events.slice(0, 6) }, {}, ["no-update", "not-found", "truncated"], "a few messages");
  await no({ ...trace, events: [] }, {}, null, "nothing at all");
  for (const [x, what] of [["{", "half a file"], [new Uint8Array([1, 2, 3]), "three bytes"], [{ ...trace, v: 2 }, "a newer format"], [{ format: "soulhe-trace", v: 1 }, "no events"], [new Uint8Array([0x0a, 0x0d, 0x0d, 0x0a, 1, 2, 3, 4]), "a broken capture"]]) {
    let e = null; try { L.readTrace(x); } catch (y) { e = y; }
    ok(e instanceof L.LearnError && e.code === "damaged" && plain(e.message), `${what}: ${e}`);
  }
});
test("other things in the recording", async () => {
  const f = rng(5), keys = (R, d, m, other) => { if (f() < 0.1) R.ev(d, "in", { r: 9, h: hx(f.bytes(8)) }); if (f() < 0.1) R.ev(other, "in", { r: 0, h: hx(f.bytes(8)) }); };
  for (const p of [HID, ASK, RUN]) {
    const stock = stockOf(p), { trace } = await S.record(p, stock, { after: keys });
    for (const opts of [{ stock }, {}]) {
      const r = await L.learn(trace, opts);
      if (!ok(r.ok, `${p.seed}: key presses in between: ${r.why}`)) continue;
      const img = otherFor(p, r), { board, link } = S.fresh(p);
      await L.replay(r.template, img, pretendLink(link));
      ok(holds(board, img), `${p.seed}: ${board.bad}`);
    }
  }
});
test("a first try that broke off, then a good one", async () => {
  const p = HID, stock = stockOf(p), a = (await S.record(p, stock, { stop: 60 })).trace, { trace } = await learned(p);
  const at = a.events[a.events.length - 1].t + 4000 - trace.events[0].t;
  const both = { ...trace, events: [...a.events, ...trace.events.map((e) => ({ ...e, t: e.t + at }))] };
  const r = await L.learn(both, { stock });
  if (ok(r.ok, r.why)) { const img = otherFor(p, r), { board, link } = S.fresh(p); await L.replay(r.template, img, pretendLink(link)); ok(holds(board, img), `${board.bad}`); }
});
test("sent again only where the maker did", async () => {
  const p = ASK, stock = stockOf(p), { trace } = await S.record(p, stock, { resend: [20, 21, 90] }), again = await L.learn(trace, { stock }), once = (await learned(p)).r;
  if (!ok(again.ok, `a recording with three messages sent twice: ${again.why}`)) return;
  const img = otherFor(p, again), deaf = () => { let k = 0; return (i, b) => { const hit = b[p.magic.length] === p.cmd.data && ++k === 50; return hit; }; };
  let t = S.fresh(p, 2, { deaf: deaf() });
  await L.replay(again.template, img, pretendLink(t.link));
  ok(holds(t.board, img), `one message lost, sent again: ${t.board.bad}`);
  t = S.fresh(p, 2, { deaf: deaf() });
  let e = null; try { await L.replay(once.template, img, pretendLink(t.link)); } catch (x) { e = x; }
  ok(e?.name && /did not answer/.test(e.message) && e.wrote === true && !t.board.done, `never seen sending twice: stops (${e?.message})`);
});
test("a wrong answer stops it there", async () => {
  for (const p of [HID, CTL, ASK]) {
    const { r } = await learned(p), img = otherFor(p, r);
    for (const when of [2, 40, 300]) for (const lie of [(a) => { a[0] ^= 0xff; return a; }, (a) => a.slice(0, 4)]) {
      let asked = 0;
      const { board, link } = S.fresh(p, 2, { lie: (i, a) => { asked = i; return i === when ? lie(a.slice()) : a; } });
      let e = null; try { await L.replay(r.template, img, pretendLink(link)); } catch (x) { e = x; }
      ok(e && plain(e.message) && e.at >= 0 && e.of > e.at && asked === when && !board.done, `${p.via}: message ${when} answered wrong: ${e?.message}, ${asked} sent`);
    }
  }
});
test("one byte changed in the recording", async () => {
  const f = rng(11);
  let refused = 0, all = 0;
  for (const p of [HID, CTL, BULK]) {
    const { trace, stock } = await learned(p), kinds = ["out", "ctlout", "bulkout"], big = Math.max(...trace.events.filter((e) => kinds.includes(e.k)).map((e) => e.h.length));
    const data = trace.events.map((e, i) => [e, i]).filter(([e]) => kinds.includes(e.k) && e.h.length === big && unhx(e.h)[p.magic.length] === p.cmd.data).map(([, i]) => i).slice(1, -2);
    for (let q = 0; q < 12; q++) {
      const i = f.pick(data), e = trace.events[i], b = unhx(e.h), o = f.int(p.magic.length, b.length - 1);
      b[o] ^= 1 << f.int(0, 7);
      const events = trace.events.slice(); events[i] = { ...e, h: hx(b) };
      all++;
      const r = await L.learn({ ...trace, events }, { stock });
      if (!r.ok) refused++; else ok(false, `${p.via}: byte ${o} of message ${i} changed, and it was learned`);
    }
  }
  ok(refused === all, `${refused} of ${all} refused`);
});
test("a damaged template", async () => {
  const { r } = await learned(HID), img = otherFor(HID, r), json = L.saveTemplate(r.template);
  for (const [x, what] of [["{}", "nothing in it"], [json.slice(0, 500), "half of it"], [json.replace('"v":1', '"v":9'), "newer"], [JSON.stringify({ ...JSON.parse(json), sections: null }), "no steps"]]) {
    let e = null; try { L.loadTemplate(x); } catch (y) { e = y; }
    ok(e instanceof L.LearnError && plain(e.message), `${what}: ${e}`);
  }
  // one byte of what is sent changed: the keyboard says no, and nothing goes on after it
  const t = L.loadTemplate(json), pass = t.sections.find((s) => s.kind === "pass"), b = unhx(pass.steps[0].tp.base);
  b[HID.magic.length] ^= 1; pass.steps[0].tp.base = hx(b);
  const { board, link } = S.fresh(HID);
  let e = null; try { await L.replay(t, img, pretendLink(link)); } catch (x) { e = x; }
  ok(e && board.bad.length === 1 && !board.done, `stops at the first no: ${e?.message}, ${board.bad.length} refused`);
});
test("what a keyboard can't take", async () => {
  const { r, stock } = await learned(HID), t = r.template, size = r.stock.bytes.length;
  const c = (b) => L.canCarry(t, b);
  ok(c(otherFor(HID, r)).ok, "another program of the same size");
  ok(c(S.stockFor({ ...HID, size: size - 5000 }, 4)).padded >= 5000, "a shorter one is filled up");
  for (const [b, code, what] of [[S.stockFor({ ...HID, size: size + 1 }, 4), "size", "one byte more than was recorded"], [new Uint8Array(0), "size", "nothing"], [rng(3).bytes(size), "not-program", "noise"], [new Uint8Array(size).fill(255), "not-program", "blank"], [S.stockFor({ ...HID, base: HID.base + 0x40000 }, 4), "not-program", "a program for another place"]]) {
    const x = c(b);
    ok(!x.ok && x.code === code && plain(x.why), `${what}: ${x.code} ${x.why}`);
    let e = null, sent = 0; try { await L.replay(t, b, { async send() { sent++; }, async read() {}, async next() {} }); } catch (y) { e = y; }
    ok(e && e.wrote === false && sent === 0, `${what}: replay() sends nothing`);
  }
  ok(c(stock).ok, "the stock file goes back");
});
test("the browser's own links", async () => {
  // WebHID
  for (const p of [HID, S.makeProto(33)]) {
    const { r } = await learned(p), img = otherFor(p, r), { board } = S.fresh(p), hear = new Set();
    let last = null;
    const dev = {
      collections: [{ usagePage: 0xff00, usage: 1, outputReports: [{ reportId: p.rid }], inputReports: [{ reportId: p.rid }], featureReports: [{ reportId: p.rid }] }],
      addEventListener: (_, f) => hear.add(f), removeEventListener: (_, f) => hear.delete(f),
      async sendReport(id, d) { ok(id === p.rid || fails > 9, `report ID ${id}`); const a = board.handle(Uint8Array.from(d)); if (a) for (const f of hear) f({ reportId: p.rid, data: new DataView(a.buffer) }); },
      async sendFeatureReport(id, d) { last = board.handle(Uint8Array.from(d)); },
      async receiveFeatureReport(id) { return new DataView(Uint8Array.from(id ? [id, ...last] : last).buffer); },
    };
    const link = hidLink(dev);
    await L.replay(r.template, img, link); link.close();
    ok(holds(board, img) && hear.size === 0, `${p.via}: ${board.bad}`);
  }
  // WebUSB
  for (const p of [CTL, BULK]) {
    const { r } = await learned(p), img = otherFor(p, r), { board } = S.fresh(p), q = [], wait = [];
    let last = null;
    const say = (a) => { if (a) { const w = wait.shift(); if (w) w(a); else q.push(a); } };
    const dev = {
      async controlTransferOut(s, d) { ok((s.requestType === "class" && s.recipient === "interface" && s.request === 1) || fails > 9, JSON.stringify(s)); last = board.handle(Uint8Array.from(d)); return { status: "ok" }; },
      async controlTransferIn(s, len) { return { status: "ok", data: new DataView(last.slice(0, len).buffer) }; },
      async transferOut(ep, d) { say(board.handle(Uint8Array.from(d))); return { status: "ok" }; },
      transferIn: (ep) => new Promise((res) => { const f = (a) => res({ status: "ok", data: new DataView(a.buffer) }); if (q.length) f(q.shift()); else wait.push(f); }),
    };
    await L.replay(r.template, img, usbLink(dev));
    ok(holds(board, img), `${p.via}: ${board.bad}`);
  }
});

test("reports that are not the answer never hold up the wait for it", async () => {
  const { play } = await import("../learn/play.mjs");
  const IN = { k: "in", r: 1 }, OTHER = { k: "in", r: 2 }, OUT = { k: "out", r: 0 };
  const answer = { ch: IN, ans: { tp: { mode: "B", L: 2, S: 0, p: 2, R: 0, base: "8100" }, echo: [], free: [] }, c: { n: 0 } };
  // every: another part of the keyboard talks this often. at: when the answer comes after a message (null: never)
  const run = async ({ every = 0, at = null, retry = null, ignore = [], noise = { ch: OTHER, bytes: Uint8Array.of(2) }, queued = [], stall = 0 }) => {
    let t = 0, sent = 0, due = null, tick = every, heard = 0;
    const q = [...queued];
    const link = { now: () => t, sleep: async (ms) => { t += ms; }, send: async () => { sent++; t += stall; stall = 0; const w = Array.isArray(at) ? at[sent - 1] : at; due = w == null ? null : t + w; },
      next: async (ms) => {
        if (++heard > 5000) throw new Error("it waits for good");
        if (q.length) return q.shift();
        const end = t + ms, n = every ? tick : Infinity, d = due ?? Infinity;
        if (d <= end && d <= n) { t = Math.max(t, d); due = null; return { ch: IN, bytes: Uint8Array.of(0x81, 0) }; }
        if (n <= end || (every && !ms)) { t = Math.max(t, n); tick = t + every; return noise; }
        t = end; return null;
      } };
    let e = null;
    const ops = [{ k: "o", ch: OUT, bytes: Uint8Array.of(1), retry }, { k: "i", ...answer, wait: 50, img: new Uint8Array(1), t: { image: { size: 1 } }, fill: () => {} }];
    try { await play(ops, link, { ignore }); } catch (x) { e = x; }
    return { e, t, sent };
  };
  const quiet = await run({}); ok(/did not answer/.test(quiet.e?.message) && quiet.t === 50, `quiet: ${quiet.t} ms, ${quiet.e?.message}`);
  for (const every of [1, 10, 49]) { const r = await run({ every }); ok(/did not answer/.test(r.e?.message) && r.e.wrote === true && r.t <= 150, `another part talks every ${every} ms: gave up after ${r.t} ms, ${r.e?.message}`); }
  const skip = await run({ every: 10, ignore: [{ key: "in:1", len: 1, first: 9 }], noise: { ch: IN, bytes: Uint8Array.of(9) } });
  ok(/did not answer/.test(skip.e?.message) && skip.t <= 150, `the kind the recording says to skip: ${skip.t} ms, ${skip.e?.message}`);
  const just = await run({ every: 10, at: 49 }); ok(!just.e, `an answer just in time counts: ${just.e?.message}`);
  // the PC was busy: more than the wait went by, and the answer is behind other reports
  const late = await run({ stall: 500, queued: [...Array(300).fill({ ch: OTHER, bytes: Uint8Array.of(2) }), { ch: IN, bytes: Uint8Array.of(0x81, 0) }] }); ok(!late.e, `one that already came in counts: ${late.e?.message}`);
  const again = await run({ every: 10, at: [null, null, 40], retry: { max: 2, nak: [], silence: true } }); ok(!again.e && again.sent === 3, `sent again as the maker's program did, each with its own wait: ${again.sent}, ${again.e?.message}`);
  const enough = await run({ every: 10, retry: { max: 2, nak: [], silence: true } }); ok(enough.e && enough.sent === 3 && enough.t <= 450, `and no more often than that: ${enough.sent} in ${enough.t} ms`);
});

for (const [name, f] of tests) {
  if (only && !name.includes(only)) continue;
  const before = fails, t0 = performance.now();
  try { await f(); } catch (e) { ok(false, `${name}: ${e.stack}`); }
  console.log(`${fails === before ? "ok  " : "FAIL"} ${name} (${Math.round(performance.now() - t0)} ms)`);
}
console.log(`\n${n - fails} of ${n} checks passed`);
process.exit(fails ? 1 : 0);
