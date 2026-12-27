// The table of Soul AT32 builds (app/at32builds.mjs, made by
// tools/gen_at32_builds.py) knows every AT32 file this program carries, so the
// program can tell a keyboard that it has the newest one. Run it after new
// AT32 files are bundled. usage: node at32version_check.mjs
import fs from "node:fs";
import { buildOfFile, buildOnKeyboard, buildVersion, compareVersions, settingsKept } from "../at32version.mjs";
import { FIRMWARE_AT32, FIRMWARE_CASEFREE } from "../devices.mjs";

let bad = 0;
const ok = (c, m) => { if (!c) bad++; console.log(c ? "ok  " : "FAIL", m); };
for (const [vendor, f] of [[0, FIRMWARE_AT32], ...Object.entries(FIRMWARE_CASEFREE).map(([v, x]) => [+v, x])]) {
  const bytes = new Uint8Array(fs.readFileSync(new URL("../" + f.file, import.meta.url)));
  const key = buildOfFile(bytes, vendor);
  ok(buildVersion(key) === f.version, `${f.file} is known as ${buildVersion(key)} (run tools/gen_at32_builds.py if not)`);
  // the same build, read back from a keyboard that runs it
  const at = { 0: 0, 1: 0x10000, 2: 0x5000 }[vendor], chip = new Uint8Array(256 * 1024).fill(0xff);
  chip.set(bytes, at);
  const kb = { cmd: async (c, a, b, d, e, n) => { const o = (a | (b << 8) | (d << 16) | (e << 24)) - 0x08000000, r = new Uint8Array(64); r[0] = c; r.set(chip.subarray(o, o + n), 1); return r; } };
  ok(await buildOnKeyboard(kb, vendor) === key, "read from the keyboard: the same build");
  ok(await buildOnKeyboard({ cmd: async () => { throw new Error("gone"); } }, vendor) === null, "keyboard gone: can't tell");
}
ok(compareVersions("1.9.1", "1.13.0") < 0 && compareVersions("2.09", "2.11") < 0 && compareVersions("1.13", "1.13.0") === 0 && compareVersions("2.11", "2.10") > 0, "versions compare by number");
ok(settingsKept(1, "1.4") === false && settingsKept(2, "1.9.1") === "check" && settingsKept(1, "1.10") === true && settingsKept(1, "1.12.0") === true, "which updates keep the settings");
ok(settingsKept(1, null) === "check" && settingsKept(2, null) === "check" && settingsKept(0, null) === true, "a maker's-updater build that can't be told: no promise that the settings stay");
console.log(bad ? `${bad} FAILED` : "ALL OK");
process.exit(bad ? 1 : 0);
