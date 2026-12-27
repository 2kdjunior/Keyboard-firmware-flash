// The copies on disk and the "still writing" guard (keep.js), plain Node.
//   node desktop/tests/keep_check.js
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { docsOf, keepFile, createWriting } = require("../keep");
let fails = 0;
const ok = (c, m, more = "") => { console.log((c ? "ok   " : "FAIL ") + m + (c ? "" : "  " + more)); if (!c) fails++; };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "keep-"));
const paths = (o) => ({ getPath: (k) => { if (o[k] === undefined) throw new Error(`Failed to get '${k}' path`); return o[k]; } });
const file = path.join(dir, "a file"); fs.writeFileSync(file, "x");
ok(docsOf(paths({ documents: path.join(dir, "docs"), home: dir, userData: dir })) === path.join(dir, "docs"), "the Documents folder when there is one");
ok(docsOf(paths({ home: path.join(dir, "home"), userData: dir })) === path.join(dir, "home", "Documents"), "no Documents folder: the next best place, no crash");
ok(docsOf(paths({ documents: path.join(file, "gone"), home: path.join(file, "gone"), userData: path.join(dir, "data") })) === path.join(dir, "data"), "Documents on a drive that is gone: still a place");
const f = path.join(dir, "stock-backup"), A = Uint8Array.from({ length: 5000 }, (_, i) => i * 7), B = A.map((x) => x ^ 1);
const one = keepFile(f, "k-stock.bin", A);
ok(fs.readFileSync(one).equals(Buffer.from(A)) && keepFile(f, "k-stock.bin", A) === one && fs.readdirSync(f).length === 1, "kept once, and the same file again is not doubled");
const two = keepFile(f, "k-stock.bin", B);
ok(two !== one && fs.readFileSync(one).equals(Buffer.from(A)) && fs.readFileSync(two).equals(Buffer.from(B)), "another firmware with the same name never takes an older copy's place");
ok(keepFile(f, "k-stock.bin", B, { replace: true }) === one && fs.readFileSync(one).equals(Buffer.from(B)), "unless asked to");
const w = fs.writeSync; fs.writeSync = (fd, b, o, l, p) => w(fd, b, o, l >> 1, p);   // a disk that keeps half of it
let e = null; try { keepFile(f, "half.bin", A); } catch (x) { e = x; } fs.writeSync = w;
ok(e && !fs.existsSync(path.join(f, "half.bin")), "half a file on the disk is never called a copy");
const log = []; let answer = false;
const W = createWriting({ powerSaveBlocker: { start: (k) => (log.push(k), 0), stop: (i) => log.push(`stop${i}`) }, ask: () => (log.push("ask"), answer) });
ok(W.mayLeave() && !log.length, "nothing is written: closes as always");
W.set(true); W.set(true); ok(log.join() === "prevent-app-suspension" && W.on, "writing: the PC stays awake");
ok(!W.mayLeave() && log.at(-1) === "ask", "closing in the middle asks, and stays open");
answer = true; ok(W.mayLeave() && W.mayLeave() && log.filter((x) => x === "ask").length === 2, "Close anyway is asked once");
W.set(false); W.set(false); ok(log.filter((x) => x === "stop0").length === 1 && !W.on, "done: the PC may sleep again");
const asks = () => log.filter((x) => x === "ask").length; let had = asks(); answer = false;
ok(!W.mayLeave(true) && asks() === ++had, "the page says it writes before its word came here: asks too");
W.set(true); answer = true; ok(W.mayLeave(true) && W.mayLeave() && asks() === ++had, "Close anyway is asked once there as well");
W.set(false); answer = false; ok(!W.mayLeave(true) && asks() === ++had && W.mayLeave(), "the next write asks again, and nothing written still closes");
fs.rmSync(dir, { recursive: true });
console.log(fails ? `${fails} FAILED` : "all ok");
process.exit(fails ? 1 : 0);
