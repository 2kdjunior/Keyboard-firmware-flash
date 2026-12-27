// "Tell us how it went" (feedback.mjs): nothing private in the text or the
// address, whatever a keyboard or an error calls itself; the address stays
// short and only ever goes to this repository; tried.json is read with care.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { clean, buildIssue, ISSUE_NEW, MAX_URL, triedList, triedLine, triedFor, triedForRow } from "../feedback.mjs";
import { allKeyboards } from "../kblist.mjs";

const require = createRequire(import.meta.url);
const { isIssueUrl } = require("../../desktop/issueurl.js");
const { scrubber } = require("../../desktop/logbook.js");
let bad = 0;
const ok = (c, m) => { if (!c) bad++; console.log(c ? "ok  " : "FAIL", m); };

const SERIAL = "1209-0001-0123456789ABCDEF01234567";
const nasty = [
  "C:\\Users\\Jane Doe\\Documents\\Soul HE\\keyboard-info\\log.txt: send it", "c:/users/Jane Doe/AppData/x", "D:\\Jane Doe stuff\\fw.bin",
  "file:///C:/Users/Jane%20Doe/x.bin", "\\\\JANE-PC\\share\\Jane Doe\\x", "/home/janedoe/fw/x.bin", "/Users/Jane Doe/Desktop/a", "\\Users\\Jane Doe\\a",
  "%USERPROFILE%\\Jane Doe\\a", "~/Jane Doe/a", "C:\\Users\\Jane O'Brien-Doe\\x", "jane.doe@example.com",
  `chip ${SERIAL}`, "serial number: JD123456", "Chip ID 00AABBCC11", "Unique ID: 0123ABCD4567EF0189ABCDEF", "0123ABCD-4567EF01-89ABCDEF", "AA:BB:CC:DD:EE:FF",
];
const leaks = /jane|doe|brien|0123456789ABCDEF|JD123456|AABBCC11|0123ABCD|89ABCDEF|DD:EE/i;
for (const t of nasty) ok(!leaks.test(clean(t, 600)), `left out: ${JSON.stringify(t)} -> ${clean(t, 600)}`);
for (const field of ["keyboard", "chip", "way", "step", "said", "error", "version"]) {
  const i = buildIssue({ result: "failed", keyboard: "K", [field]: `x ${nasty[0]}\nand ${SERIAL} and /home/janedoe/q` });
  ok(!leaks.test(i.text) && !leaks.test(decodeURIComponent(i.url)), `nothing private through "${field}"`);
}
// The program also takes the user's and the PC's own name out before (desktop for-issue)
const scrub = scrubber({ home: "C:\\Users\\Jane Doe", user: "Jane Doe", host: "JANE-PC" });
ok(!/jane/i.test(clean(scrub("Jane Doe's keyboard on JANE-PC, in C:\\Users\\Jane Doe\\Documents"), 200)), "the user and PC name, as the program scrubs them");
ok(clean("Error: the updater did not answer (0x55 AA, 373B:105C)", 200) === "Error: the updater did not answer (0x55 AA, 373B:105C)", "a plain error stays as it is");
ok(clean("MAD68 HE Limited") === "MAD68 HE Limited" && clean("serial port busy") === "serial port busy", "plain words stay");

// Odd device names are encoded, never break the address or call somebody
const odd = ["A&title=x#frag?b=1", "100% 'Best' \"KB\" + more = ?", "@octocat <img src=x> [a](b)", "キーボード 🎹 \u202Eevil\u0000\u200B", "half \uD83C", "a\r\nb\tc", ""];
for (const name of odd) {
  let i, q;
  try { i = buildIssue({ result: "worked", keyboard: name }); q = new URL(i.url).searchParams; } catch (e) { ok(false, `${JSON.stringify(name)}: ${e.message}`); continue; }
  ok(isIssueUrl(i.url) && q.get("template") === "tried.yml" && q.getAll("title").length === 1 && (q.get("keyboard") || "") === (i.fields.keyboard || "") && !/[@<>\u0000-\u001f\u202e\u200b]/.test(q.get("keyboard") || ""), `encoded: ${JSON.stringify(name)}`);
}
ok(!buildIssue({ usb: "Jane" }).fields.usb && buildIssue({ usb: "373B:105C" }).fields.usb === "373B:105C", "USB ID only in its own shape");

// Long: capped, and the shown text is what the address carries
const long = buildIssue({ result: "failed", keyboard: "漢".repeat(500), said: "漢".repeat(500), error: "漢 ".repeat(5000), chip: "c".repeat(500), way: "w".repeat(500), step: "s".repeat(500), version: "v".repeat(500) });
ok(long.url.length <= MAX_URL && isIssueUrl(long.url), `capped at ${MAX_URL} (${long.url.length})`);
const q = new URL(long.url).searchParams;
ok(Object.entries(long.fields).every(([k, v]) => q.get(k) === v && long.text.includes(v)) && long.text.startsWith(q.get("title")), "shown text and address carry the same");
ok([...q.keys()].every((k) => ["template", "title", ...Object.keys(long.fields)].includes(k)), "nothing more in the address than shown");

// The form has a field for every parameter
const yml = readFileSync(new URL("../../../.github/ISSUE_TEMPLATE/tried.yml", import.meta.url), "utf8");
const full = buildIssue({ result: "worked", keyboard: "k", usb: "0001:0002", chip: "c", way: "w", step: "s", version: "v", said: "a", error: "e" });
for (const k of Object.keys(full.fields)) ok(new RegExp(`\\bid: ${k}\\b`).test(yml), `tried.yml has the field ${k}`);
ok(Object.keys(full.fields).length === 9, "all nine fields");

// Only this repository's new-issue page opens
ok(isIssueUrl(`${ISSUE_NEW}?template=tried.yml`), "the new-issue page opens");
for (const u of ["https://github.com/other/repo/issues/new?x=1", "https://github.com.evil.com/2kdjunior/Keyboard-firmware-flash/issues/new?x", "http://github.com/2kdjunior/Keyboard-firmware-flash/issues/new?x",
  `${ISSUE_NEW}/../../settings?x`, `${ISSUE_NEW}?a b`, `${ISSUE_NEW}?${"a".repeat(9000)}`, "file:///c:/x", `javascript:alert(1)`, null, {}]) ok(!isIssueUrl(u), `refused: ${String(u).slice(0, 70)}`);

// tried.json: empty to start, and only whole entries count
const file = JSON.parse(readFileSync(new URL("../tried.json", import.meta.url), "utf8"));
ok(Array.isArray(file.list) && triedList(file).length === file.list.length, `tried.json reads (${file.list.length} entries)`);
ok(file.list.every((e) => allKeyboards().some((k) => triedForRow(triedList({ list: [e] }), k).length)), "every entry names a keyboard on the list");
ok(triedList(null).length === 0 && triedList({ list: "x" }).length === 0 && triedList({ list: [null, { brand: "a" }, { brand: "a", model: "b", worked: -1 }, { brand: "a", model: "b", worked: "2" }] }).length === 0, "rubbish is ignored");
const list = triedList({ list: [{ brand: "MadLions", model: "MAD68 HE", worked: 2 }, { brand: "ATK", model: "68 RX", failed: 1 }] });
ok(triedLine(list[0]) === "Worked for 2 people." && triedLine(list[1]) === "Did not work for 1.", "the two lines");
ok(triedLine({ worked: 1, failed: 2 }) === "Worked for 1 person. Did not work for 2.", "both, one person");
ok(triedFor(list, "MadLions MAD68 HE") === list[0] && triedFor(list, "MAD68 HE") === list[0] && !triedFor(list, "MadLions MAD68 HE V2") && !triedFor(list, "") && !triedFor(list, "Mystery"), "the wizard matches the whole name only");
ok(triedForRow(list, { brand: "ATK", model: "60 RX / 68 RX" })[0] === "68 RX: Did not work for 1." && !triedForRow(list, { brand: "MadLions", model: "MAD68 HE V2" }).length, "the list row names the model");

console.log(bad ? `${bad} failed` : "all ok");
process.exit(bad ? 1 : 0);
