// The finder's diagnostics for newer Soul AT32 (SCAN op 11 raw ADC, op 12
// finder notes, op 10 busy details), against the real firmware code on
// pretend keyboards (fw/keyboards/soul-at32/tests/sa_ubridge.c). Firmware
// that has the new ops is played by a layer in front of the bridge: INFO
// byte 27 set, op 11 answered from the bridge's own ADC and pin modes, op 12
// with set notes, op 10 busy (status 3) with its numbers for one pin. With
// the bridge as it is (no new ops) the program must skip all of it.
//
//   node app/tests/at32_report_check.mjs     (BIN_TAG: a suffix for the test program)
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { Keyboard } from "../protocol.mjs";
import { At32Finder, RAW_MODE, NOTE, noteText } from "../at32finder.mjs";
import { finderReport } from "../at32report.mjs";
import { CMD, MODE, ADC_PIN } from "../at32block.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const T = path.join(root, "fw/keyboards/soul-at32/tests");
const tag = process.env.BIN_TAG || "";
const ubridgeBin = `/tmp/sa_ubridge_report${tag}`;
execFileSync("cc", ["-O1", "-DSA_HOST_TEST", `-I${root}/fw/include`, `-I${T}`,
  ...["soul_at32.c", "soul_rescue.c", "soul_wiring.c", "soul_finder.c"].map((f) => `${root}/fw/src/${f}`),
  `${T}/sa_ubridge.c`, `${T}/sa_universal_board.c`, "-o", ubridgeBin]);

let fails = 0, n = 0;
const ok = (c, msg) => { n++; if (!c) { fails++; console.log("FAIL", msg); } else if (process.env.VERBOSE) console.log("ok  ", msg); };
const P = (port, pin) => port * 16 + pin;

function bridge() {
  const p = spawn(ubridgeBin, [], { stdio: ["pipe", "pipe", "inherit"] });
  let buf = "";
  const waiting = [];
  p.stdout.on("data", (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); waiting.shift()?.(l); }
  });
  let chain = Promise.resolve();
  const line = (s) => (chain = chain.then(() => new Promise((res) => { waiting.push(res); p.stdin.write(s + "\n"); })));
  const tx = async (out) => {
    const r = await line("C " + Buffer.from(out).toString("hex"));
    return new Uint8Array(Buffer.from(r.slice(2), "hex"));
  };
  return { line, tx, close: () => p.stdin.end() };
}

const reply = (bytes) => { const r = new Uint8Array(64); r.set(bytes.slice(0, 64)); return r; };
const le = (v) => [v & 255, v >> 8];

// The new firmware ops played in front of a bridge. seen: the new ops sent.
function newFirmware(tx, { on = true, notes = [], busy = null, busyRaw = [78, 79, 455, 70, 81, 80, 79, 78] } = {}) {
  const seen = { op11: [], op12: 0, info: 0 };
  const RAW_TO_SET = { [RAW_MODE.ANALOG]: MODE.ANALOG, [RAW_MODE.FLOAT]: MODE.FLOAT, [RAW_MODE.PULL_UP]: MODE.PULL_UP, [RAW_MODE.PULL_DOWN]: MODE.PULL_DOWN };
  const wrapped = async (out) => {
    if (out[0] === CMD.SCAN && out[1] === 11) {
      seen.op11.push({ ch: out[2], mode: out[3], n: out[4], settle: out[5] });
      if (!on) return reply([0xff]);
      const [ch, mode, cnt] = [out[2], out[3], out[4]];
      if (ch > 15 || mode > 4 || cnt < 1 || cnt > 28) return reply([CMD.SCAN, 1]);
      if (mode) {
        const s = await tx(reply([CMD.SET, 1, ADC_PIN[ch], RAW_TO_SET[mode]]));
        if (s[0] !== CMD.SET) return reply([CMD.SCAN, 1]);
      }
      const vals = [];
      for (let i = 0; i < cnt; i++) {
        const a = await tx(reply([CMD.ADC, 1, 1, ch]));
        vals.push(...le(a[1] | (a[2] << 8)));
      }
      return reply([CMD.SCAN, 0, cnt, ...vals]);
    }
    if (out[0] === CMD.SCAN && out[1] === 12) {
      seen.op12++;
      if (!on) return reply([0xff]);
      return reply([CMD.SCAN, notes.length, ...notes.flatMap((x) => [x.pin, x.code, ...le(x.a), ...le(x.b)])]);
    }
    // op 10: [5] pin count, [6..9] pins; one pin alone, the busy one: status 3
    if (on && busy !== null && out[0] === CMD.SCAN && out[1] === 10 && out[5] === 1 && out[6] === busy)
      return reply([CMD.SCAN, 3, 0, ...le(Math.min(...busyRaw)), ...le(Math.max(...busyRaw)), ...busyRaw.flatMap(le)]);
    const r = await tx(out);
    if (out[0] === CMD.INFO) { seen.info++; r[27] = on ? 1 : 0; }
    return r;
  };
  return { tx: wrapped, seen };
}

//--------------------------------------------------------------------
// Parsing, with a stub keyboard
//--------------------------------------------------------------------
{
  const sent = [];
  let answer = null;
  const kb = { cmd: async (id, ...args) => { sent.push([id, ...args.flat()]); return answer; } };
  const f = new At32Finder(kb);
  answer = reply([CMD.SCAN, 0, 3, ...le(100), ...le(2000), ...le(65535)]);
  let r = await f.rawAdc(6, RAW_MODE.PULL_UP, 3, 50);
  ok(r.status === 0 && JSON.stringify(r.values) === "[100,2000,65535]", `rawAdc parses n readings: ${JSON.stringify(r)}`);
  ok(JSON.stringify(sent.at(-1)) === JSON.stringify([CMD.SCAN, 11, 6, RAW_MODE.PULL_UP, 3, 50]), `rawAdc sends channel, mode, n, settle: ${sent.at(-1)}`);
  await f.rawAdc(2, RAW_MODE.ANALOG, 40, 900);
  ok(sent.at(-1)[4] === 28 && sent.at(-1)[5] === 200, "rawAdc keeps n to 28 and settle to 200 us");
  answer = reply([CMD.SCAN, 0, 28, ...Array(28).fill(0).flatMap((_, i) => le(1000 + i))]);
  r = await f.rawAdc(2, RAW_MODE.ANALOG, 28);
  ok(r.values.length === 28 && r.values[27] === 1027, "rawAdc reads all 28 readings of a full reply");
  answer = reply([CMD.SCAN, 1, 16]);
  r = await f.rawAdc(4, RAW_MODE.FLOAT, 16, 50);
  ok(r.status === 1 && r.values.length === 0, "rawAdc refused: no readings");
  ok(RAW_MODE.KEEP === 0 && RAW_MODE.ANALOG === 1 && RAW_MODE.FLOAT === 2 && RAW_MODE.PULL_UP === 3 && RAW_MODE.PULL_DOWN === 4, "op 11 mode numbers as the protocol says");

  const notes = [
    { pin: P(0, 6), code: NOTE.NOISY, a: 2470, b: 380 }, { pin: P(0, 4), code: NOTE.HELD_UP, a: 115, b: 412 },
    { pin: P(0, 1), code: NOTE.DRIVE_OK, a: 109, b: 0 }, { pin: P(0, 5), code: NOTE.HELD_FLOAT, a: 90, b: 300 },
    { pin: P(0, 0), code: NOTE.HELD_DOWN, a: 20, b: 260 }, { pin: P(2, 6), code: NOTE.DRIVE_FAILED, a: 1, b: 0 },
    { pin: P(0, 3), code: NOTE.OWN_ADC_FAILED, a: 1, b: 455 }, { pin: P(1, 1), code: NOTE.NEVER_AWAKE, a: 40, b: 120 },
    { pin: P(5, 4), code: 9, a: 1, b: 2 }, { pin: P(1, 0), code: NOTE.NOISY, a: 7, b: 8 },
  ];
  answer = reply([CMD.SCAN, notes.length, ...notes.flatMap((x) => [x.pin, x.code, ...le(x.a), ...le(x.b)])]);
  const got = await f.finderNotes();
  ok(JSON.stringify(got) === JSON.stringify(notes), `finderNotes parses ${got.length} notes of 6 bytes`);
  answer = reply([CMD.SCAN, 12, ...notes.flatMap((x) => [x.pin, x.code, ...le(x.a), ...le(x.b)])]);
  ok((await f.finderNotes()).length === 10, "finderNotes: never more than fit in one reply");
  const texts = notes.map(noteText);
  const want = [
    "ch6 (PA6) dropped as noisy (median 2470, spread 380)", "PA4 not steady with the pull-up (median 115, spread 412)",
    "PA1 accepted for driving (rests at 109)", "PA5 not steady floating (median 90, spread 300)",
    "PA0 not steady with the pull-down (median 20, spread 260)", "PC6 did not follow when driven high",
    "PA3 driven high, but its own input read 455", "ch9 (PB1) never read between 300 and 3795 (lowest 40, highest 120)",
    "PF4: note 9 (1, 2)", "ch8 (PB0) dropped as noisy (median 7, spread 8)",
  ];
  want.forEach((w, i) => ok(texts[i] === w, `note in words: "${texts[i]}" (want "${w}")`));
  ok(texts.every((t) => !/0x|undefined|NaN/.test(t)), "notes: no codes or blanks");

  // op 10 busy: the numbers only from firmware that has them
  const busy = reply([CMD.SCAN, 3, 0, ...le(70), ...le(455), ...[78, 79, 455, 70, 81, 80, 79, 78].flatMap(le)]);
  answer = reply([CMD.INFO]);
  answer[27] = 1;
  ok((await f.info()).rawAdc === true, "INFO byte 27 = 1: rawAdc");
  answer = busy;
  r = await f.driveSample([P(0, 4)], 1, [2, 6]);
  ok(r.status === 3 && r.lo === 70 && r.hi === 455 && r.raw.join(",") === "78,79,455,70,81,80,79,78", `driveSample status 3: lo, hi, readings ${JSON.stringify(r)}`);
  answer = reply([CMD.INFO]);
  ok((await f.info()).rawAdc === false, "INFO byte 27 = 0: no rawAdc");
  answer = busy;
  r = await f.driveSample([P(0, 4)], 1, [2, 6]);
  ok(r.status === 3 && r.raw === undefined && r.lo === undefined, "driveSample status 3 on older firmware: no numbers");
  sent.length = 0;
  ok((await f.logNotes()).length === 0 && !sent.some((s) => s[0] === CMD.SCAN && s[1] === 12), "older firmware: no notes asked for");
}

//--------------------------------------------------------------------
// The universal finder's notes in its log, weak and driving runs
//--------------------------------------------------------------------
const NOTES = [{ pin: P(0, 6), code: NOTE.NOISY, a: 2470, b: 380 }, { pin: P(0, 4), code: NOTE.HELD_UP, a: 115, b: 412 },
  { pin: P(0, 1), code: NOTE.DRIVE_OK, a: 109, b: 0 }];

async function finderRun(model, { on, drive }) {
  const b = bridge();
  await b.line(`M ${model}`);
  const forbidden = (await b.line("F")).split(" ").slice(1).map(Number);
  const fw = newFirmware(b.tx, { on, notes: NOTES });
  const logs = [];
  const f = new At32Finder(new Keyboard(fw.tx, 110), { log: (s) => logs.push(s), forbidden, pollMs: 0 });
  let err = null;
  try { await f.discover(() => {}, { drive }); } catch (e) { err = e; }
  b.close();
  return { logs, seen: fw.seen, err };
}

for (const [model, drive] of [["keychron", false], ["rydrive", true]]) {
  const run = drive ? "driving run" : "weak run";
  const a = await finderRun(model, { on: true, drive });
  ok(!a.err, `${model} ${run}: the finder works (${a.err?.message || "ok"})`);
  const noteLines = a.logs.filter((l) => l.startsWith("finder note: "));
  ok(noteLines.length === 3 && noteLines[0] === "finder note: ch6 (PA6) dropped as noisy (median 2470, spread 380)"
    && noteLines[1] === "finder note: PA4 not steady with the pull-up (median 115, spread 412)"
    && noteLines[2] === "finder note: PA1 accepted for driving (rests at 109)", `${model} ${run}: notes in the log in plain words: ${JSON.stringify(noteLines)}`);
  const at = a.logs.findIndex((l) => l.startsWith("finder note: "));
  ok(at > 0 && a.logs[at - 1].startsWith("universal finder: ") && a.logs[at + 3]?.startsWith("universal finder: "), `${model} ${run}: notes between the finder's start and result lines`);
  ok(a.seen.op12 === 1, `${model} ${run}: notes asked for once (${a.seen.op12})`);
  const o = await finderRun(model, { on: false, drive });
  ok(!o.err, `${model} ${run}, older firmware: the finder works (${o.err?.message || "ok"})`);
  ok(o.seen.op12 === 0 && o.seen.op11.length === 0 && !o.logs.some((l) => /finder note/.test(l)), `${model} ${run}, older firmware: no notes asked for, none in the log`);
}

//--------------------------------------------------------------------
// The finder report on the pretend X68 (rydrive; PA0 PA3 PC3 busy)
//--------------------------------------------------------------------
async function report({ on }) {
  const b = bridge();
  await b.line("M rydrive");
  await b.line("N 0 3 13");
  const fw = newFirmware(b.tx, { on, busy: P(0, 4) });
  const f = new At32Finder(new Keyboard(fw.tx, 110), { pollMs: 0 });
  const asked = [];
  const text = await finderReport(f, { lines: ["universal finder: weak pulls only", `finder note: ${noteText(NOTES[1])}`], ask: (t) => { asked.push(t); return !/^Hold down/.test(t); } });
  const s = (await b.line("S")).split(" ");
  b.close();
  return { text, seen: fw.seen, asked, s };
}
const section = (rep, name) => (rep.split(`===== ${name} =====`)[1] || "").split("\n=====")[0];

{
  const t0 = Date.now();
  const { text: rep, seen, asked, s } = await report({ on: true });
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  if (process.env.REPORT_OUT) (await import("node:fs")).writeFileSync(process.env.REPORT_OUT, rep);
  ok(rep.startsWith("Soul AT32 finder report (4)\n"), "report: header (4)");
  ok(/^log: universal finder: weak pulls only\nlog: finder note: PA4 not steady with the pull-up \(median 115, spread 412\)$/m.test(rep), "report: the finder's notes among its log lines");
  ok(!/STOPPED/.test(rep) && /sensor power switch: PA8/.test(rep), `report: power switch found, no stop (${secs} s)`);
  // power-on settle: every woken input at 4 times, 28 readings each
  const woke = (rep.match(/sensor power switch: PA8 pull-up wakes (.*)/) || [])[1]?.split(" ") || [];
  const settle = rep.split("\n").filter((l) => l.startsWith("power-on settle ch"));
  const listed = (rep.match(/power-on settle: 28 readings back to back of (\S+), ms after the power went on/) || [])[1]?.split(",") || [];
  ok(woke.length >= 9 && woke.every((c) => listed.includes(c)) && settle.length === 4 * listed.length
    && listed.every((c) => settle.filter((l) => l.startsWith(`power-on settle ${c} `)).length === 4),
  `report: power-on settle lines for every awake input (${listed.length}, ${woke.length} woken by the switch) x 4 (${settle.length})`);
  ok(settle.every((l) => /^power-on settle ch\d+ \(P[A-F]\d+\) at \d+ ms: (\d+,){27}\d+ \(spread \d+\)$/.test(l)), "report: power-on settle lines read: chN (pin) at T ms: 28 readings (spread)");
  const times = settle.map((l) => Number(l.match(/at (\d+) ms/)[1]));
  ok(times.every((t, i) => i === 0 || t >= times[i - 1]) && times.at(-1) >= 100, `report: power-on settle at rising times up to 100 ms (${times[0]}..${times.at(-1)})`);
  const pos = rep.indexOf("power-on settle:");
  ok(pos > rep.indexOf("sensor power switch: PA8") && pos < rep.indexOf("===== with the sensor power ON") + 200 && pos < rep.indexOf("probe (bit0", rep.indexOf("power ON")),
    "report: power-on settle right after the power goes on, before the second look");
  ok(seen.op11.filter((x) => x.n === 28).every((x) => x.mode === RAW_MODE.ANALOG && x.settle === 0), "report: power-on settle reads in analog mode, no settle time");
  // ADC check
  const chk = section(rep, "ADC check");
  ok(rep.indexOf("===== ADC check =====") > rep.indexOf("awake inputs over 4 s") && rep.indexOf("===== ADC check =====") < rep.indexOf("===== drive survey ====="),
    "report: the ADC check after the 4 s watch, before the drive survey");
  const head = (chk.match(/held ADC pins (.*); sensor inputs to compare (.*)/) || []);
  const held = (head[1] || "").split(" "), refs = (head[2] || "").split(" ");
  ok(["PA0", "PA1", "PA3", "PA4", "PA5", "PC3"].every((x) => held.includes(x)) && !held.includes("PA8") && !held.includes("PA2"), `report: ADC check on the held ADC pins: ${head[1]}`);
  ok(refs.length === 2 && refs.every((x) => !held.includes(x)), `report: two sensor inputs to compare: ${head[2]}`);
  const modes = ["analog/0us", "analog/50us", "float/50us", "pull-up/50us", "pull-down/50us"];
  ok([...held, ...refs].every((p) => modes.every((m) => new RegExp(`^${p} ${m}: (\\d+,){15}\\d+ \\(spread \\d+\\)$`, "m").test(chk))),
    "report: every pin in every mode: PA4 analog/0us: 16 readings (spread N)");
  ok(chk.trim().split("\n").length === 1 + 5 * (held.length + refs.length), "report: nothing else in the ADC check");
  const chkCalls = seen.op11.filter((x) => x.n === 16);
  ok(chkCalls.length === 5 * (held.length + refs.length) && chkCalls.every((x) => x.mode >= RAW_MODE.ANALOG && x.mode <= RAW_MODE.PULL_DOWN), "report: the ADC check only reads, with the pulls (never drives)");
  // drive survey: PA4 busy with its numbers
  const drv = section(rep, "drive survey");
  ok(/^PA4 high: its input moved while being checked \(busy\): lo 70 hi 455, readings 78,79,455,70,81,80,79,78$/m.test(drv),
    "report: busy pin with its numbers: " + (drv.match(/^PA4 high:.*/m) || ["none"])[0]);
  ok(/^PC6 high: ch\d+ \d+->\d+/m.test(drv) && /^PC9 high: nothing/m.test(drv), "report: the rest of the drive survey as before");
  ok(asked.length === 5 && asked.every((t) => !/0x|undefined/.test(t)), `report: the same questions as before (${asked.length})`);
  ok(s[1] === "0" && s[2] === "0", `report: never drove a driven pin or an off-limits pin (${s.slice(1).join(" ")})`);
  ok(!/undefined|NaN/.test(rep), "report: no blanks");
}
{
  const { text: rep, seen, s } = await report({ on: false });
  ok(rep.startsWith("Soul AT32 finder report (4)\n") && !/STOPPED/.test(rep), "older firmware report: header (4), no stop");
  ok(!/ADC check/.test(rep) && !/power-on settle/.test(rep) && seen.op11.length === 0 && seen.op12 === 0, "older firmware report: no ADC check, no power-on settle, no new ops sent");
  ok(/===== drive survey =====/.test(rep) && /^PC6 high: ch\d+/m.test(section(rep, "drive survey")), "older firmware report: drive survey as before");
  ok(s[1] === "0" && s[2] === "0", "older firmware report: never drove a driven pin or an off-limits pin");
}

console.log(`${n} checks, ${fails} failed`);
process.exit(fails ? 1 : 0);
