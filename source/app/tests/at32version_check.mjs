// The table of Soul AT32 builds (app/at32builds.mjs, made by
// tools/gen_at32_builds.py) knows every AT32 file this program carries, so the
// program can tell a keyboard that it has the newest one. Run it after new
// AT32 files are bundled. usage: node at32version_check.mjs
import fs from "node:fs";
import { buildOfFile, buildOnKeyboard, buildVersion, compareVersions, settingsKept } from "../at32version.mjs";
import { FIRMWARE_AT32, FIRMWARE_CASEFREE } from "../devices.mjs";
import { FIRMWARE_W669, personalize } from "../w669.mjs";
import { makeStockApp } from "../fake_w669.mjs";
import { soulPart, LEFT } from "../small.mjs";
import { partFor, readPart } from "../soulparts.mjs";

let bad = 0;
const ok = (c, m) => { if (!c) bad++; console.log(c ? "ok  " : "FAIL", m); };
const families = [[0, FIRMWARE_AT32], ...Object.entries(FIRMWARE_CASEFREE).map(([v, x]) => [+v, x]), [0x69, FIRMWARE_W669]];
// The setup files (devices.mjs `setup`) are bundled together, or none is yet
const there = (f) => fs.existsSync(new URL("../" + f, import.meta.url)), twin = families.filter(([, f]) => f.setup);
ok(twin.map(([v]) => v).join() === "0,1,105", "recovery mode, MadLions and Witmod have two files, RongYuan has one");
const haveSetup = twin.filter(([, f]) => there(f.setup));
ok(!haveSetup.length || haveSetup.length === twin.length, `the setup files are bundled together: ${haveSetup.length} of ${twin.length}`);
if (!haveSetup.length) console.log("note  no setup file is bundled yet, so only the everyday files were looked at");
for (const [, f] of twin) ok(f.setup === f.file.replace("-v" + f.version, "-setup-v" + f.version) && f.setup !== f.file, `${f.setup}: named like the everyday one`);
for (const [vendor, f] of families.flatMap(([v, f]) => [[v, f], ...(f.setup && there(f.setup) ? [[v, { ...f, file: f.setup }]] : [])])) {
  let bytes = new Uint8Array(fs.readFileSync(new URL("../" + f.file, import.meta.url)));
  const key = buildOfFile(bytes, vendor);
  ok(buildVersion(key) === f.version, `${f.file} is known as ${buildVersion(key)} (run tools/gen_at32_builds.py if not)`);
  // (Witmod: with the info block of the keyboard it went on, another one on every model)
  if (vendor === 0x69) bytes = personalize(bytes, makeStockApp({ model: "SI2825HEARGB", boot: Array(16).fill(3) }));
  // the same build, read back from a keyboard that runs it
  const at = { 0: 0, 1: 0x10000, 2: 0x5000, 0x69: 0x4000 }[vendor], chip = new Uint8Array(256 * 1024).fill(0xff);
  chip.set(bytes, at);
  const kb = { cmd: async (c, a, b, d, e, n) => { const o = (a | (b << 8) | (d << 16) | (e << 24)) - 0x08000000, r = new Uint8Array(64); r[0] = c; r.set(chip.subarray(o, o + n), 1); return r; } };
  ok(await buildOnKeyboard(kb, vendor) === key, "read from the keyboard: the same build");
  ok(await buildOnKeyboard({ cmd: async () => { throw new Error("gone"); } }, vendor) === null, "keyboard gone: can't tell");
}
// The two files of one version are two builds, so the end of a change from one to the other can be checked
for (const [vendor, f] of haveSetup) {
  const [a, b] = [f.file, f.setup].map((x) => buildOfFile(new Uint8Array(fs.readFileSync(new URL("../" + x, import.meta.url))), vendor));
  ok(a !== b, `${f.setup}: told apart from the everyday one`);
}
// Which one is on the keyboard, from what INFO says it leaves out
ok(soulPart(0) === "whole" && soulPart(7) === "setup" && soulPart(LEFT.FINDER) === "everyday" && soulPart(LEFT.FINDER | 7) === "everyday" && soulPart(3) === "whole", "INFO: whole, setup and everyday files are told apart");
ok(partFor(true) === "everyday" && partFor(false) === "setup", "keys set up: the everyday file; no keys yet: the setup file");
{
  const files = { e: new Uint8Array([1]), s: new Uint8Array([2]) }, fw = { file: "e", setup: "s", version: "9" };
  const desk = (list) => ({ readBundled: async (f) => { if (!list.includes(f)) throw new Error("ENOENT"); return files[f]; } });
  const got = async (...a) => readPart(...a).then((r) => `${r.part}:${r.file}:${r.bytes[0]}`, (e) => e.message);
  ok(await got(fw, "setup", { desktop: desk(["e", "s"]) }) === "setup:s:2" && await got(fw, "everyday", { desktop: desk(["e", "s"]) }) === "everyday:e:1", "readPart: the file that was asked for");
  ok(await got(fw, "setup", { desktop: desk(["e"]) }) === "everyday:e:1", "no setup file in the program: the everyday one instead");
  ok(/does not have the file with the key finder/.test(await got(fw, "setup", { desktop: desk(["e"]), must: true })), "but not when the key finder is what it is for");
  ok(await got({ file: "e", version: "9" }, "setup", { desktop: desk(["e"]) }) === "everyday:e:1", "one file for everything: that one");
}
ok(compareVersions("1.9.1", "1.13.0") < 0 && compareVersions("2.09", "2.11") < 0 && compareVersions("1.13", "1.13.0") === 0 && compareVersions("2.11", "2.10") > 0, "versions compare by number");
ok(settingsKept(1, "1.4") === false && settingsKept(2, "1.9.1") === "check" && settingsKept(1, "1.10") === true && settingsKept(1, "1.12.0") === true, "which updates keep the settings");
ok(settingsKept(0x69, "1.11.0") === true, "Witmod: the settings are in the same place since its first release");
ok(settingsKept(1, null) === "check" && settingsKept(2, null) === "check" && settingsKept(0, null) === true, "a maker's-updater build that can't be told: no promise that the settings stay");
console.log(bad ? `${bad} FAILED` : "ALL OK");
process.exit(bad ? 1 : 0);
