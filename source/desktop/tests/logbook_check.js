// The log and "Save a report" (logbook.js), plain Node: names, folders and the
// PC's name are taken out everywhere, a repeated error is not written for
// ever, and the report has what is needed to help.
//   node desktop/tests/logbook_check.js
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { createLog, scrubber, reportText } = require("../logbook");
let fails = 0;
const ok = (c, m, more = "") => { console.log((c ? "ok   " : "FAIL ") + m + (c ? "" : "  " + more)); if (!c) fails++; };
const scrub = scrubber({ home: "C:\\Users\\Jo Smith", user: "Jo Smith", host: "JOS-PC", more: ["D:\\Work\\Private keys"] });
const nasty = ["C:\\Users\\Jo Smith\\Documents\\Soul HE\\a.bin", "c:/users/jo smith/AppData/x", "file:///C:/Users/Jo%20Smith/x.js:10:2", "D:\\Work\\Private keys\\Soul-HE.exe", "C:\\Users\\Someone Else\\x", "hello Jo Smith on JOS-PC", "/home/bob/x"];
const out = nasty.map(scrub).join("\n");
ok(!/jo.?smith|jo%20smith|jos-pc|private keys|bob|someone/i.test(out), "no names or folders of a person are left", out);
ok(/Documents\\Soul HE\\a\.bin/.test(out) && scrub("Jonas pressed Install") === "Jonas pressed Install", "what helps stays, and other words are left alone");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "logbook-"));
const log = createLog({ dir, scrub });
for (let i = 0; i < 50; i++) log.write("page error", "same thing at C:\\Users\\Jo Smith\\x");
log.write("program error", new Error("boom"));
const text = fs.readFileSync(log.file, "utf8");
ok((text.match(/same thing/g) || []).length === 5 && /not written any more/.test(text) && /boom/.test(text) && !/Jo Smith/.test(text), "a repeated error is written 5 times, the next one still is");
fs.appendFileSync(log.file, "x".repeat(300 * 1024));
createLog({ dir, scrub }).write("start", "next");
ok(fs.statSync(log.file).size < 1000 && fs.existsSync(log.file + ".old"), "a long log starts over and keeps the last one");
ok(createLog({ dir: path.join(log.file, "no") }).write("a", "b") === undefined, "no place to write: nothing breaks");
const rep = reportText({ version: "3.0.0", scrub, log: "page error: at C:\\Users\\Jo Smith\\x", notes: "card says no", devices: [{ vendorId: 0x373b, productId: 0x105c, productName: "MAD68", serialNumber: "SECRET1", collections: [{ usagePage: 0xff60, usage: 0x61 }] }, { vendorId: 0x373b, productId: 0x105c, productName: "MAD68", collections: [{ usagePage: 1, usage: 6 }] }], usb: [{ vendorId: 0x2e3c, productId: 0xdf11, productName: "AT32", serialNumber: "SECRET2" }] });
ok(/Program: 3\.0\.0/.test(rep) && /373B:105C MAD68 {2}parts FF60\/0061 0001\/0006/.test(rep) && /2E3C:DF11 AT32/.test(rep) && /card says no/.test(rep) && /page error/.test(rep), "the report: version, each keyboard once with its parts, chips in update mode, the log", rep);
ok(!/SECRET|Jo Smith/.test(rep), "no serial numbers, no names");
fs.rmSync(dir, { recursive: true });
console.log(fails ? `${fails} FAILED` : "all ok");
process.exit(fails ? 1 : 0);
