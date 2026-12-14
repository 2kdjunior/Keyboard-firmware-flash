// The app's protocol code against the real firmware build (in the emulator).
// usage: node protocol_vs_firmware.mjs firmware.elf
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { Keyboard, SOCD } from "../protocol.mjs";

const py = spawn("python3", [new URL("./emu_bridge.py", import.meta.url).pathname, process.argv[2]]);
const rl = createInterface({ input: py.stdout });
const lines = [];
let wake = null;
rl.on("line", (l) => { lines.push(l); if (wake) { const w = wake; wake = null; w(); } });
py.stderr.on("data", (d) => process.stderr.write(d));
const next = async () => { while (!lines.length) await new Promise((r) => (wake = r)); return lines.shift(); };
const tx = async (out) => {
  py.stdin.write(Buffer.from(out).toString("hex") + "\n");
  return Uint8Array.from(Buffer.from(await next(), "hex"));
};
const ok = (c, m) => { if (!c) { console.log("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };

if ((await next()) !== "ready") throw new Error("emulator did not start");
const kb = new Keyboard(tx, 68);
const info = await kb.soulInfo();
ok(info.magic === "SOUL" && info.numKeys === 68 && info.numProfiles === 4 && info.ultraPoint === 6 && info.travelUm === 4000, "soulInfo " + JSON.stringify(info));
const act = await kb.actuations(0);
ok(act.length === 68 && act.every((a) => a.point === 116 && a.rtDown === 11 && a.rtUp === 11), "actuations: 68 keys at 116, Rapid Trigger on (11/11)");
const soul = await kb.soulKeys(0);
ok(soul.length === 68 && soul.every((s) => s.keyPrint && s.intent && !s.ultra && s.itPoint === 8), "soul keys: defaults (Intent Trigger + Key Print on)");
// write keys 29..34 (crosses a 10-key packet edge and a 15-key one)
const want = soul.slice(29, 35).map((s, i) => ({ ...s, intent: i % 2 === 0, ultra: i === 3, topDz: i, bottomDz: 2 * i, itSpeed: 7 + i, itPoint: 9 + i, itLift: 10 + i }));
await kb.setSoulKeys(0, 29, want);
const back = (await kb.soulKeys(0)).slice(29, 35);
ok(JSON.stringify(back) === JSON.stringify(want), "soul keys written and read back across packets");
const acts = act.slice(10, 20).map((a, i) => ({ point: 50 + i, rtDown: 5 + i, rtUp: 3 + i, continuous: i % 2 === 1 }));
await kb.setActuations(0, 10, acts);
ok(JSON.stringify((await kb.actuations(0)).slice(10, 20)) === JSON.stringify(acts), "actuations written and read back");
const km = await kb.keymap(0, 0);
ok(km.length === 68 && km[31] === 0x02 && km[33] === 0x05, "keymap layer 0: A and D where expected");
await kb.setKey(0, 2, 5, 0x10);
ok((await kb.keymap(0, 2))[5] === 0x10, "keymap write");
const pairs = await kb.pairs();
ok(pairs[0].a === 31 && pairs[0].b === 33 && pairs[1].a === 17 && pairs[1].b === 32 && pairs[0].socd === SOCD.UNKNOWN, "pairs A/D, W/S, no advice yet");
ok((await kb.keyPrint(true)) === true && (await kb.soulInfo()).recording, "Key Print starts");
ok((await kb.keyPrint(false)) === false, "Key Print stops");
const st = await kb.kpStats();
ok(st.length === 68 && st.every((s) => s.strokes === 0), "stats: 68 keys, nothing recorded");
const sg = await kb.kpSuggestions();
ok(sg.length === 68 && sg.every((s) => !s.ok && s.point === 73), "suggestions: 68 keys, safe defaults");
ok((await kb.kpApply(0, [31, 33], true)) === 0, "apply with nothing recorded changes nothing");
let refused = false;
try { await kb.applySocd(0, 0, SOCD.UNKNOWN); } catch { refused = true; }
ok(refused, "SOCD 'use the advice' refused before there is advice");
ok((await kb.socdState(0)).every((x) => x.state === 0), "SOCD state: nothing on yet");
ok((await kb.applySocd(0, 0, SOCD.LAST)) === SOCD.LAST, "SOCD last input wins written");
let sst = await kb.socdState(0);
ok(sst[0].a === 31 && sst[0].b === 33 && sst[0].state === 1 && sst[1].state === 0, "SOCD state reads A/D last input wins " + JSON.stringify(sst));
ok((await kb.applySocd(0, 1, SOCD.DEEPER)) === SOCD.DEEPER && (await kb.socdState(0))[1].state === 2, "SOCD state reads W/S deeper key wins");
ok((await kb.socdState(1)).every((x) => x.state === 0), "SOCD state is per profile");
await kb.applySocd(0, 1, SOCD.NONE);
ok((await kb.applySocd(0, 0, SOCD.NONE)) === SOCD.NONE, "SOCD removed");
ok((await kb.socdState(0)).every((x) => x.state === 0), "SOCD state: off again");
const live = await kb.live();
ok(live.length === 68, "live: 68 keys");
const rgb = await kb.rgb();
ok(rgb.count === 52 && rgb.effect === 13, "lighting read " + JSON.stringify(rgb));
await kb.setRgb({ ...rgb, effect: 2, val: 100 });
const rgb2 = await kb.rgb();
ok(rgb2.effect === 2 && rgb2.val === 100, "lighting write");
ok((await kb.profile()) === 0 && (await kb.firmwareVersion()) > 0, "profile and firmware version");
py.stdin.end();
