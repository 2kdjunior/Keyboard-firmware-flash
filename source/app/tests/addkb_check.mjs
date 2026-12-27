// "Add your keyboard": which ways every keyboard gets (app/route.mjs), and the
// file one owner shares with the next (app/addkb/share.mjs).
// Every row of tools/he_coverage.csv and every entry of app/devices.mjs, with
// each of its USB IDs: nobody gets an empty ladder, nothing is offered without
// a way back or an owner's yes, and the words stay short and plain.
// usage: node addkb_check.mjs
import { readFileSync } from "node:fs";
import { waysFor, bestWay, describe, blocker, chipOf, partOf, NEED, BADGE, BACK } from "../route.mjs";
import { KEYBOARDS, OTHER_BOARDS } from "../devices.mjs";
import { exportLearned, readLearned, holdsFirmware, FORMAT } from "../addkb/share.mjs";
import { createStore, keyOf, savedCopy, sha256 } from "../addkb/store.mjs";
import { shapeOf, keyCodeOf } from "../addkb/draw.mjs";
import { shapeKeys } from "../at32layouts.mjs";
import { startOf } from "../addkb/engine.mjs";
import { encodeBlock, emptyScan } from "../at32block.mjs";

let fails = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log("FAIL", m); } };
const ids = (w) => w.map((x) => x.id).join(" > ");
const say = (m) => console.log("ok  ", m);

const KINDS = ["known", "learn", "open", "settings", "never"];
const BOXES = ["devs", "wooting", "nuphy", "w669", "sonix", "nations", "sparklink", "keychron", "learn", "at32", "opencase", "probe", "stockcfg", "soul", null];
const JARGON = /bootloader|\bDFU\b|\bISP\b|\bHID\b|\bVID\b|\bPID\b|\bIAP\b|\bflash\b|firmware image|\bROM\b|protocol|\bSWD\b|template|payload|packet|—|–/i;
function checkLadder(who, w) {
  ok(Array.isArray(w) && w.length > 0, `${who}: empty ladder`);
  ok(new Set(w.map((x) => x.id)).size === w.length, `${who}: the same way twice (${ids(w)})`);
  for (const x of w) {
    const t = `${who} / ${x.id}`;
    ok(KINDS.includes(x.kind) && BOXES.includes(x.box), `${t}: kind ${x.kind}, box ${x.box}`);
    ok(x.title && x.title.length <= 42 && x.line && x.line.length <= 110, `${t}: words too long (${x.title.length}, ${x.line.length}) "${x.line}"`);
    ok(!JARGON.test(x.title + x.line), `${t}: jargon in "${x.title}: ${x.line}"`);
    ok(/[.?]$/.test(x.line) && !/[.]$/.test(x.title), `${t}: full stops`);
    ok(["real", "pretend"].includes(x.tested) && BADGE[x.tested], `${t}: tested ${x.tested}`);
    ok(x.needs.every((k) => NEED[k]), `${t}: needs ${x.needs}`);
    ok(BACK[x.back], `${t}: back ${x.back}`);
    // the safety rule: whatever puts a firmware on names its way back, or asks first
    if (["known", "learn", "open"].includes(x.kind)) ok(["saved", "again", "file", "maker"].includes(x.back) || (x.back === "oneway" && x.needs.includes("tick")), `${t}: no way back and no yes from the owner`);
    ok(x.kind === "never" ? !x.go && !x.box : true, `${t}: "can't" must have nothing to press`);
    ok((x.kind === "open") === x.caseOpen, `${t}: case ${x.caseOpen}`);
    let got = null; x.open({ open: (y) => { got = y; } }); ok(got === x, `${t}: open()`);
  }
  // best first
  const order = w.filter((x) => x.go).map((x) => KINDS.indexOf(x.kind));
  ok(order.every((v, i) => !i || v >= order[i - 1]), `${who}: not best first (${ids(w)})`);
  ok(bestWay(w), `${who}: no best way`);
}

// 1. The coverage table
function csv(text) {
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true; else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (cell || row.length) { row.push(cell); rows.push(row); row = []; cell = ""; } } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...rest] = rows;
  return rest.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}
const table = csv(readFileSync(new URL("../../tools/he_coverage.csv", import.meta.url), "utf8"));
ok(table.length > 400, `coverage table: ${table.length} rows`);
const count = {};
let real = [];
for (const r of table) {
  const list = r.usb.match(/[0-9A-F]{4}:[0-9A-F]{4}/gi) || [""];
  for (const u of list) {
    const [vid, pid] = u ? u.split(":").map((h) => parseInt(h, 16)) : [undefined, undefined];
    const who = `${r.brand} ${r.model} ${u}`;
    const w = waysFor({ vid, pid, name: `${r.brand} ${r.model}`, chip: /not known|not public/i.test(r.chip) ? "" : r.chip, owed: r.owed });
    checkLadder(who, w);
    const can = w.some((x) => x.go && x.kind !== "settings");
    // What the table calls impossible is said plainly, and nothing is offered
    if (/^impossible/.test(r.owed)) ok(!can && w.some((x) => x.id === "never"), `${who}: "${r.owed}" but offered ${ids(w)}`);
    // What the table says is built must be offered
    if (r.status === "A" || r.status === "B") ok(can, `${who}: status ${r.status} but nothing offered (${ids(w)})`);
    if (/YiChip|Nordic|LPC55/.test(r.chip) && !/WCH|Artery/.test(r.chip)) ok(!can, `${who}: no Soul for ${r.chip}, but offered ${ids(w)}`);
    if (w.some((x) => x.tested === "real")) real.push(`${r.brand} ${r.model}`);
    const k = w[0].kind; count[k] = (count[k] || 0) + 1;
  }
}
real = [...new Set(real)].sort();
ok(JSON.stringify(real) === JSON.stringify(["Attack Shark X68 HE", "MadLions MAD Light 60 HE", "MadLions MAD68 HE Limited"]), `"tried on a real one" said for: ${real.join(", ")}`);
say(`coverage table: ${table.length} rows, first way: ${JSON.stringify(count)}; tried on a real one: ${real.join(", ")}`);

// 2. Every entry of devices.mjs, every USB ID of it
let entries = 0;
for (const b of [...KEYBOARDS, ...OTHER_BOARDS]) {
  const pids = b.pids === undefined ? [b.pid, b.boot].filter((x) => x != null) : b.pids === null ? [0xfffe] : b.pids;
  for (const pid of pids) {
    entries++;
    const w = waysFor({ vid: b.vid, pid }), who = `${b.name} ${keyOf(b.vid, pid)}`;
    checkLadder(who, w);
    ok(describe({ vid: b.vid, pid }).name.length <= 60, `${who}: name too long`);
    if (b.stockcfg && !b.updater && b.pids) ok(w.some((x) => x.id === "settings" && x.go), `${who}: settings are known but not offered`);
    if (b.vid === 0x1532) ok(w.every((x) => !x.go), `${who}: Razer must never be sent anything`);
    if (["ready", "family", "beta", "romdfu"].includes(b.status) || (b.status === "casefree" && b.vid !== 0x3151)) ok(w[0].kind === "known", `${who}: ${b.status}, first way ${w[0].id}`);
  }
}
say(`devices.mjs: ${entries} USB IDs`);

// 3. A keyboard nobody has heard of gets the whole ladder
const unknown = waysFor({ vid: 0x1234, pid: 0x5678, name: "Mystery 65" });
ok(ids(unknown) === "learn > open-probe > settings-none > why-not", `unknown: ${ids(unknown)}`);
ok(ids(waysFor()) === ids(unknown), "nothing known at all: the same ladder");
// What is at hand moves it on
const st = (f) => waysFor({ vid: 0x1234, pid: 0x5678, ...f });
ok(/already have a recording/.test(st({ trace: {} })[0].line), "a recording at hand is used");
ok(st({ template: { a: 1 } })[0].id === "learned" && st({ template: { a: 1 } })[0].needs.includes("stock"), "an imported description needs the owner's own stock file");
ok(!st({ template: { a: 1 }, copy: { from: "learned" } })[0].needs.includes("stock"), "learned here, stock kept: carry on");
ok(st({ learned: { ok: false, why: "too short" } }).findIndex((w) => w.kind === "learn") === 1 , "a recording that said no goes under the next way");
ok(st({ stock: { encrypted: true } })[0].id === "never", "an encrypted stock file says no");
ok(st({ stock: { chip: "WCH CH32V307" } }).some((w) => w.id === "open-loader"), "the chip named by its stock file is used");
const noise = new Uint8Array(65536); { let x = 9; for (let i = 0; i < noise.length; i++) { x = (Math.imul(x, 1103515245) + 12345) >>> 0; noise[i] = (x >>> 16) & 255; } }
ok(st({ stock: { bytes: noise } })[0].id === "never", "random-looking stock bytes are taken for encrypted");
// RongYuan: the model number beats the USB ID
ok(waysFor({ vid: 0x3151, pid: 0x502d, devId: 2270 })[0].tested === "real" && waysFor({ vid: 0x3151, pid: 0x502d })[0].tested === "pretend", "X68 HE: tried on a real one only once its model number says so");
ok(ids(waysFor({ vid: 0x3151, pid: 0x502d, devId: 1724 })) === "settings > never", `YiChip board on a shared ID: ${ids(waysFor({ vid: 0x3151, pid: 0x502d, devId: 1724 }))}`);
ok(waysFor({ vid: 0x3151, pid: 0x502d, devId: 4039 })[0].kind === "learn", "WCH board on a shared ID: not RongYuan's Artery route");
ok(blocker({ chip: "x", owed: "updates are not signed" }) === null && blocker({ chip: "unsigned" }) === null && blocker({ chip: "x (signed updates)" })?.code === "signed", "signed / not signed");
ok(partOf("Artery AT32F405 (Witmod W669 board)") === "at32f405" && partOf("GigaDevice GD32F303") === "gd32f303" && !partOf("most likely Nations N32H48x (ARM Cortex-M4F)") && !partOf("probably Artery AT32F405") && !partOf("WCH RISC-V (CH32V30x class)") && !partOf("an STM32F4-style chip with ST-style ID addresses: ST STM32F4, Geehy APM32F4 or GigaDevice GD32F4 (not an Artery AT32)"), "the exact chip, never a guess");
ok(chipOf("not known") === null && chipOf("Artery AT32F405") === "at32" && chipOf("ARM Cortex-M at 288 MHz, maybe an Artery AT32F435 class chip") === null, "chip names");
ok(waysFor({ vid: 0x1209, pid: 1 })[0].id === "soul", "Soul already on it");
say("unknown keyboards, files at hand, model numbers");

// 4. The shared file
const stock = new Uint8Array(20000); for (let i = 0; i < stock.length; i++) stock[i] = (i * 73 + (i >> 5)) & 255;
const sum = await sha256(stock);
const scan = emptyScan();
const block = encodeBlock({ name: "Mystery 65", numKeys: 2, travel: 900, scan, keySite: [0, 1], keymap: [[4, 5], [1, 1]], keyPos: [[0, 4, 0], [4, 4, 0]] });
const good = { vid: 0x1234, pid: 0x5678, name: "Mystery 65", chip: "at32f405", template: { v: 1, steps: [{ h: "a5 01 02" }] }, stock: { bytes: stock, sha256: sum, size: stock.length, base: 0x08005000 }, wiring: { block, wire: null } };
const text = exportLearned(good);
const back = readLearned(text, { vid: 0x1234, pid: 0x5678 });
ok(back.ok && back.data.wiring.block.length === block.length && back.data.wiring.keys === 2 && back.data.stock.sha256 === sum, "share: there and back");
ok(text.length < 4000 && !text.includes(Buffer.from(stock.subarray(0, 48)).toString("base64").slice(0, 60)), "share: none of the maker's firmware in it");
const hex = (a, b) => Buffer.from(stock.subarray(a, b)).toString("hex");
ok(holdsFirmware({ x: [{ h: "ffff" + hex(100, 140) }] }, stock) && holdsFirmware({ x: [...stock.subarray(500, 560)] }, stock) && !holdsFirmware({ h: hex(100, 120) }, stock), "share: a piece of firmware in the description is found");
let threw = ""; try { exportLearned({ ...good, template: { h: hex(300, 400) } }); } catch (e) { threw = e.message; }
ok(/piece of the maker's firmware/.test(threw), "share: and never exported");
const edit = (f) => { const d = JSON.parse(text); f(d); return readLearned(JSON.stringify(d), { vid: 0x1234, pid: 0x5678 }); };
const bad = {
  "not JSON": () => readLearned("{"), "a list": () => readLearned("[]"), "wrong format": () => edit((d) => { d.format = "x"; }), "extra field": () => edit((d) => { d.firmware = "AAAA"; }),
  "bad USB ID": () => edit((d) => { d.vid = "373b"; }), "another keyboard": () => edit((d) => { d.pid = 1; }), "newer version": () => edit((d) => { d.v = 2; }),
  "HTML in the name": () => edit((d) => { d.name = "\u0000<img>"; }), "bad chip": () => edit((d) => { d.chip = "../x"; }), "no description": () => edit((d) => { d.template = {}; }),
  "huge description": () => edit((d) => { d.template = { a: Array.from({ length: 900 }, () => "x".repeat(1000)) }; }), "long text": () => edit((d) => { d.template = { a: "x".repeat(5000) }; }),
  "deep description": () => edit((d) => { let o = d.template; for (let i = 0; i < 40; i++) o = o.a = {}; }), "trap name": () => readLearned(text.replace('"template":{', '"template":{"__proto__":{"x":1},')),
  "bad checksum": () => edit((d) => { d.stock.sha256 = "zz"; }), "stock bytes sneaked in": () => edit((d) => { d.stock.bytes = "AAAA"; }), "bad address": () => edit((d) => { d.stock.base = -4; }),
  "damaged key map": () => edit((d) => { d.wiring.block = d.wiring.block.slice(0, 200) + "AAAA" + d.wiring.block.slice(204); }), "short key map": () => edit((d) => { d.wiring.block = "AAAA"; }),
  "bad wire": () => edit((d) => { d.wiring.wire = "AAAA"; }), "too big": () => readLearned(" ".repeat(300000) + text),
};
for (const [what, f] of Object.entries(bad)) { const r = f(); ok(r.ok === false && r.why && !/undefined/.test(r.why), `share: "${what}" was taken`); }
const evil = encodeBlock({ name: "<img src=x onerror=a()>", numKeys: 2, travel: 900, scan, keySite: [0, 1], keymap: [[4, 5], [1, 1]] });
threw = ""; try { exportLearned({ ...good, wiring: { block: evil } }); } catch (e) { threw = e.message; }
ok(threw && FORMAT, "share: markup in a key map's name is refused");
say(`share file: ${text.length} bytes, ${Object.keys(bad).length + 1} bad files refused`);

// 5. What this PC remembers
const mem = new Map(), ls = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => { if (String(v).length > (ls.max ?? 1e9)) throw new Error("full"); mem.set(k, String(v)); }, removeItem: (k) => mem.delete(k) };
const store = createStore(ls), key = keyOf(0x1234, 0x5678);
await store.keepStock(key, stock, { base: 0x08005000, name: "Mystery 65" });
ok((await store.stock(key)).bytes.length === stock.length && savedCopy(ls, { vid: 0x1234, pid: 0x5678 }), "stock kept");
const v = JSON.parse(mem.get(`soulhe-addkb-stock-${key}`)); v.b64 = "AAAA" + v.b64.slice(4); mem.set(`soulhe-addkb-stock-${key}`, JSON.stringify(v));
ok((await store.stock(key)) === null, "a damaged copy is not a way back");
ls.max = 1000; mem.clear(); threw = ""; try { await store.keepStock(key, stock, {}); } catch (e) { threw = e.message; }
ok(/could not be kept/.test(threw), "a full PC: refuses instead of going on");
ls.max = 1e9; store.note(key, { vid: 0x1234, pid: 0x5678, name: "Mystery 65", way: "learn" });
ok(store.last().name === "Mystery 65" && store.last().key === key, "the last keyboard is remembered"); store.forget(key); ok(store.last() === null, "and forgotten");
mem.set("soulhe-cf-stock-1-4387", "{}"); mem.set("soulhe-sonix-stock", JSON.stringify({ vid: 0x0c45, pid: 0x80a1 })); mem.set("soulhe-sonix-stock-0C45-80A2", JSON.stringify({ vid: 0x0c45, pid: 0x80a2 }));
ok(savedCopy(ls, { vid: 0x0c45, pid: 0x80a2, box: "sonix" }) && savedCopy(ls, { vid: 0x0c45, pid: 0x80a1, box: "sonix" }) && !savedCopy(ls, { vid: 0x0c45, pid: 0x80a3, box: "sonix" }), "a second Sonix keyboard's stock file is found too, not only the one kept last");
ok(savedCopy(ls, { vid: 0x373b, pid: 0x1123, box: "devs" }) && !savedCopy(ls, { vid: 0x373b, pid: 0x1124, box: "devs" }), "a copy the older box kept is found, for that keyboard only");
ok(shapeOf("MAD Light 60 HE") === "60" && shapeOf("X68 HE") === "65" && shapeOf("Q1 HE") === "65" && shapeOf("NuPhy Air75 HE") === "75" && shapeOf("Wooting 80HE") === "tkl" && shapeOf("K98") === "full", "keyboard shapes");
{ // every browser key name lights the key with that label
  const by = (l, s = "full") => shapeKeys(s).filter((k) => k.label === l).map((k) => k.code);
  for (const [dom, label] of [["KeyA", "A"], ["KeyM", "M"], ["Digit1", "1"], ["Digit0", "0"], ["Escape", "Esc"], ["F12", "F12"], ["Tab", "Tab"], ["ShiftLeft", "Shift"], ["ArrowUp", "Up"], ["Backslash", "\\"], ["Delete", "Del"]]) ok(by(label).includes(keyCodeOf(dom)), `key ${dom} lights ${label}`);
  ok(keyCodeOf("Fn") === null, "Fn is never seen");
}
const im = new Uint8Array(0x1000); new DataView(im.buffer).setUint32(0x200, 0x20018000, true); new DataView(im.buffer).setUint32(0x204, 0x08005301, true);
ok(startOf(im, 0x08005000) === 0x08005200 && startOf(new Uint8Array(4096), 0x08005000) === 0x08005000, "the program's start behind a maker's header");
say("this PC's memory, shapes");

console.log(fails ? `${fails} of ${n} checks FAILED` : `all ${n} checks passed`);
process.exit(fails ? 1 : 0);
