// app/switchpick.mjs: the switch list, the curve against the firmware's own
// (core/bench/distance_lut.h is the old table, k = 8.49), and the command
// against the pretend keyboard.   node app/tests/switchpick_check.mjs
import { readFileSync } from "node:fs";
import { SWITCHES, depthMm, realMm, findSwitch, readSwitch, writeSwitch } from "../switchpick.mjs";
import { countsToUnits, useCurve } from "../calib.mjs";
import { Keyboard, toMm } from "../protocol.mjs";
import { applyProfile, collect, fromCode, fromJson, toCode, toJson } from "../share.mjs";
import { fakeKeyboard } from "../fake.mjs";

let checks = 0, fails = 0;
const ok = (c, m) => { checks++; if (!c) { fails++; console.log("FAIL " + m); } };

const lut = readFileSync(new URL("../../core/bench/distance_lut.h", import.meta.url), "utf8")
  .match(/\{([\d,\s]+)\}/)[1].split(",").map((x) => x.trim()).filter(Boolean).map(Number);
ok(lut.length === 1024, "the table: " + lut.length);
ok(lut.every((u, n) => Math.abs((depthMm(SWITCHES[0], n / 1023) / 4) * 255 - u) <= 1.01), "Standard is the table");
for (const s of SWITCHES) {
  ok((s.k8 === 0 || (s.k8 >= 8 && s.k8 <= 255)) && (s.t20 === 0 || (s.t20 >= 100 && s.t20 <= 250)), s.id + ": numbers the keyboard takes");
  ok(s.id === "std" || /\w\.\w/.test(s.src), s.id + ": says where from");
  ok(findSwitch(s) === s, s.id + ": found again");
  ok(Math.abs(depthMm(s, 1) - (s.t20 || 200) / 50) < 1e-9 && depthMm(s, 0) === 0, s.id + ": ends");
  ok(!/[\u2013\u2014]/.test(s.name + s.src), s.id + ": no dashes");
  // calib.mjs works its millimetres out on the same curve
  useCurve(s.k8);
  ok([10, 100, 400, 900].every((c) => Math.abs((countsToUnits(c, 1000) / 255) * ((s.t20 || 200) / 50) - depthMm(s, c / 1000)) < 0.002), s.id + ": Check my keys agrees");
}
useCurve(0);
ok(Math.abs(realMm(SWITCHES[0], 1.3) - 1.3) < 1e-9, "Standard: a number stays");

const kb = new Keyboard(fakeKeyboard()), before = await kb.actuations(0);
const info = await kb.soulInfo();
ok(info.switches && info.travelUm === 4000, "offered, 4.0 mm at first");
for (const s of SWITCHES.slice(1)) {
  await writeSwitch(kb, s);
  const now = await readSwitch(kb), acts = await kb.actuations(0), um = (await kb.soulInfo()).travelUm;
  ok(findSwitch(now) === s && um === (s.t20 || 200) * 20, s.id + ": set");
  const want = realMm(s, toMm(before[0].point, 4000)), is = toMm(acts[0].point, um);
  ok(Math.abs(want - is) < 0.03, `${s.id}: ${want.toFixed(2)} mm, got ${is.toFixed(2)}`);
  ok(acts[0].rtDown === before[0].rtDown, s.id + ": Rapid Trigger kept");
  await writeSwitch(kb, SWITCHES[0]);
  ok(Math.abs((await kb.actuations(0))[0].point - before[0].point) <= 1, s.id + ": and back");
}
// A profile saved before the pick, loaded after it: the keys fire where they did
const caps = { N: before.length, layers: 4, gameKeys: true, v208: true, echoGuard: true, proof: true };
const saved = fromJson(toJson(await collect(kb, 0, caps)));
await writeSwitch(kb, SWITCHES[2]);
const picked = await kb.actuations(0), cur = await collect(kb, 0, caps);
ok(saved.sw === 0 && cur.sw === 75, "a backup says which curve it is on");
await applyProfile(kb, 0, saved, cur, caps);
ok((await kb.actuations(0)).every((a, k) => Math.abs(a.point - picked[k].point) <= 1), "an old backup lands on the same places");
const code = await fromCode(await toCode(cur));
ok(code.sw === 0 && code.act.every((a, k) => Math.abs(a.point - before[k].point) <= 1), "a share code is on the standard curve");
const again = fromJson(toJson(cur));
ok(again.sw === 75 && again.act.every((a, k) => a.point === cur.act[k].point), "a new backup keeps its curve");
await writeSwitch(kb, SWITCHES[0]);
let refused = 0;
for (const a of [[2], [1, 7, 0, 0], [1, 0, 99, 0], [1, 0, 251, 1]]) await kb.cmd(0xbd, ...a).catch(() => refused++);
ok(refused === 4, "nonsense is refused");
const old = new Keyboard(fakeKeyboard({ fw: "2.09" }));
ok(!(await old.soulInfo()).switches, "older firmware: not offered");
console.log(`${checks} checks, ${fails} failed`);
process.exit(fails ? 1 : 0);
