// Check my keys (calib.mjs), plain Node: no point is given that lies inside
// what a key was seen to move on its own, or that rests on another key's
// range, and Cancel's words are true on firmware that learns the bottoms.
//   node app/tests/calib_check.mjs
import fs from "node:fs";
import { analyse, safeFloor, learnsBottom, asItWas, createCalib } from "../calib.mjs";

let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };

const st = (pp, sd, deepest) => ({ pp, sd, deepest });
const at = (span) => ({ rest: 2000, bottom: 2000 + span });

// 1. The numbers
{
  const idle = [st(2, 0.4, 0), st(2, 0.4, 150), st(2, 0.4, 0), st(2, 0.4, 100)];
  const [fine, moved, unread, deep] = analyse(idle, [at(740), at(740), at(0), at(740)], [255, 255, 0, 255], 4000);
  ok(!fine.none && fine.grade === "quiet" && fine.reached, "a quiet key: a point");
  ok(moved.none === "moved" && moved.units > 150, `moved 150 units on its own: no safe point, never ${moved.units < 150 ? moved.units : 120}`);
  ok(unread.none === "unread" && unread.span === 0 && unread.grade === "none" && !unread.odd, "no range of its own: none, not the other keys' range");
  ok(!deep.none && deep.units === 102, "moved 100 units: the point is past that");
  ok(safeFloor(st(2, 0.4, 150), 740).units === 152, "the other checks that use it see past the movement too");
}

// 2. What "Use these points" writes
{
  const els = new Map(), on = {};
  const el = (id) => { if (!els.has(id)) els.set(id, { id, innerHTML: "", offsetParent: null, style: {}, classList: { toggle() {}, add() {}, remove() {} }, toggleAttribute() {}, dispatchEvent() {},
    addEventListener: (_, f) => { on[id] = f; } }); return els.get(id); };
  let mode = "all";
  globalThis.document = { ...globalThis.document, querySelector: () => ({ value: mode }) };
  const N = 5, idle = [st(2, 0.4, 0), st(2, 0.4, 150), st(2, 0.4, 0), st(2, 0.4, 0), st(2, 0.4, 0)];
  const spans = [740, 740, 0, 740, 740], keyDown = [255, 255, 0, 90, 90];
  let wrote = null, reads = 0, t = 0;
  const now = performance.now;
  performance.now = () => (t += 3000);   // no 5 s wait
  const said = [];
  const act = [116, 116, 2, 116, 2].map((point) => ({ point }));
  const ctx = { $: el, N, kbId: "x", v208: true, profile: 0, travelUm: 4000, BOARD: { layout: [[]] }, act, soul: act.map(() => ({ itPoint: 8, topDz: 0, bottomDz: 0, itSpeed: 6 })),
    keyName: (k) => "ABCDE"[k], toMm: (u) => u * 4 / 255, mark() {}, status: (m) => said.push(m), save: (f) => f(), loadProfile: async () => {}, learnsBottom: true,
    undoAll: { of: () => null, begin: async () => {}, done() {} },
    kb: { stopBottomCapture: async () => false, resetKeyStats: async () => {}, keyStats: async () => (reads++ % 2 ? spans.map(at) : idle), live: async () => { on.caldone && setTimeout(on.caldone); return keyDown.map((travel) => ({ travel })); },
      setActuations: async (_p, _o, l) => { wrote = l.map((a) => a.point); }, setSoulKeys: async () => {} } };
  const c = createCalib(ctx);
  await c.start();
  const html = el("calibbox").innerHTML;
  ok(/No safe point: B</.test(html) && /Not measured: C</.test(html), "the result names both");
  await on.caluse();
  ok(wrote[0] < 116 && wrote[1] === 116 && wrote[2] === 2, `all: the key with a point goes down, the two without stay as they were (${wrote})`);
  ok(wrote[3] === 116 && wrote[4] > 2, "all: a key not pressed all the way is only ever set deeper");
  mode = "raise"; await on.caluse();
  ok(wrote[0] === 116 && wrote[1] === 116 && wrote[2] === 2 && wrote[4] > 2, `only fix: the two without stay as they were (${wrote})`);
  delete on.caldone; reads = 0; said.length = 0;
  ctx.kb.live = async () => { on.calcancel(); return []; };
  await c.start();
  ok(said.length === 1 && /up to 3 minutes/.test(said[0]) && !/Nothing was changed/.test(said[0]), "Cancel, firmware that learns: " + said[0]);
  // 2.16: the keyboard stops at once and has its old bottoms back; a check that ran to its result keeps the new ones
  let stops = 0; said.length = 0;
  ctx.kb.stopBottomCapture = async () => (stops++, true);
  await c.start();
  ok(stops === 1 && said.at(-1) === "Check my keys cancelled. Nothing was changed.", "Cancel, firmware that can stop it: " + said.at(-1));
  said.length = 0; ctx.kb.keyStats = async () => { throw new Error("The keyboard did not answer"); };
  await c.start();
  ok(stops === 2 && /stopped: .*Nothing was changed/.test(said.at(-1)), "the check fails: stopped too: " + said.at(-1));
  ctx.kb.keyStats = async () => (reads++ % 2 ? spans.map(at) : idle);
  ctx.kb.stopBottomCapture = async () => false;
  ctx.learnsBottom = false; said.length = 0;
  await c.start();
  ok(said[0] === "Check my keys cancelled. Nothing was changed.", "Cancel, firmware that doesn't: as before");
  // Another page in the middle of it: says so, and what the keyboard still learns
  ctx.learnsBottom = true; said.length = 0;
  ctx.kb.live = async () => { c.page("keys"); return []; };
  await c.start();
  ok(said.length === 1 && /stopped: you left the page.*up to 3 minutes/.test(said[0]), "left for another page: " + said[0]);
  // the check that was left fails afterwards: the new one goes on
  let no; said.length = 0; reads = 0;
  ctx.kb.live = () => new Promise((_, r) => { no = r; });
  const first = c.start(); while (!no) await new Promise((r) => setTimeout(r));
  c.page("keys"); said.length = 0;
  ctx.kb.live = async () => keyDown.map(() => ({ travel: 255 })); reads = 0;
  const second = c.start(); no(new Error("The keyboard did not answer")); await first; await second;
  ok(!said.some((m) => /stopped/.test(m)) && c.result, "an old check that fails does not end the new one: " + said.join(" / "));
  performance.now = now;
}

// 3. Which firmware learns the bottoms: the same boards as in the firmware
{
  const dir = new URL("../../fw/keyboards/", import.meta.url), text = (b) => fs.readFileSync(new URL(`${b}/config.h`, dir), "utf8");
  const has = fs.readdirSync(dir).filter((b) => fs.existsSync(new URL(`${b}/config.h`, dir)) && /define MATRIX_BOTTOM_CAPTURE_MS/.test(text(b)));
  ok(has.sort().join() === "mad68he-limited,soul-at32,soul-instant", `the builds that do it (${has})`);
  ok(has.every((b) => Number(/MATRIX_BOTTOM_CAPTURE_MS (\d+)/.exec(text(b))[1]) <= 180000) && /3 minutes/.test(asItWas(true)), "for up to 3 minutes");
  const v210 = true;
  ok(learnsBottom({ v210 }, { mad68: true }) && !learnsBottom({ v210: false }, { mad68: true }), "Soul 68 HE from 2.10 on");
  ok(!learnsBottom({ v210 }) && !learnsBottom({ v210, boardBlock: true }, { mad68: true }), "not Keychron's, Wooting's or Soul V1");
  ok(learnsBottom({ v210, boardId: 5 }) && !learnsBottom({ v210, boardId: 3 }), "Soul Instant, not NuPhy");
  ok([1, 2, 0x41, 0x69].every((vendor) => learnsBottom({ v210, at32: true }, { vendor })) && !learnsBottom({ v210, at32: true }), "Soul AT32 behind an updater, not the key finder builds without one");
}
console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
