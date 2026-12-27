// Round 5: the big-brand Hall effect boards (app/routes_mainstream.mjs).
// None of them is an install; every SteelSeries keyboard has its update-mode ID;
// nothing is ever sent to Razer; boards with no USB ID are listed with what is owed.
// Run: node app/tests/mainstream_check.mjs
import { OTHER_BOARDS, KNOWN_VIDS, identify, forbiddenCommand } from "../devices.mjs";
import { SS_ROWS, CORSAIR_ROWS, LOGITECH_ROWS, MAINSTREAM_NOTES } from "../routes_mainstream.mjs";

let fails = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { console.log(`FAIL ${m}`); fails++; } };
const hex = (v) => v.toString(16).toUpperCase().padStart(4, "0");
const INSTALL = new Set(["ready", "family", "casefree", "recovery", "romdfu", "beta"]);
const id = (v, p) => identify(v, p) || { kind: "none" };

// 1. Every row of this round is wired into devices.mjs as given, and none is an install
const mine = [...SS_ROWS, ...CORSAIR_ROWS, ...LOGITECH_ROWS];
for (const r of mine) for (const p of r.pids) {
  const d = id(r.vid, p);
  ok(d.kind === "other" && d.name === r.name && d.status === r.status && !!d.updater === !!r.updater, `${hex(r.vid)}:${hex(p)} ${r.name}: wired as given`);
  ok(!INSTALL.has(d.status) && !d.casefree && !d.ryCheck, `${hex(r.vid)}:${hex(p)}: not an install`);
  ok(d.note && d.note.length > 60 && d.chip, `${hex(r.vid)}:${hex(p)}: has a chip and a note`);
}
ok(mine.every((r) => KNOWN_VIDS.includes(r.vid)), "no new vendor ID (desktop/main.js unchanged)");

// 2. No USB ID listed twice anywhere
{
  const seen = new Map();
  let dup = [];
  for (const b of OTHER_BOARDS) for (const p of b.pids || []) { const k = `${hex(b.vid)}:${hex(p)}`; if (seen.has(k)) dup.push(k); seen.set(k, b.name); }
  ok(dup.length === 0, `no USB ID listed twice (${dup.join(" ")})`);
}

// 3. SteelSeries: each wired keyboard comes with its update mode (normal PID + 1)
for (const [pid, name] of [[0x1628, "TKL (2023)"], [0x1642, "TKL Gen 3"], [0x1660, "Cyber"], [0x1662, "Steel"], [0x1610, "Apex Pro"], [0x1614, "first version"], [0x1640, "Gen 3 (full size)"], [0x161e, "Mini"], [0x1648, "Mini Gen 3"]]) {
  const a = id(0x1038, pid), b = id(0x1038, pid + 1);
  ok(a.kind === "other" && !a.updater && a.name.includes(name), `1038:${hex(pid)} ${a.name}`);
  ok(b.kind === "other" && b.updater && /in update mode/.test(b.name) && b.status === a.status, `1038:${hex(pid + 1)} is its update mode`);
}
ok(/STM32L412/.test(id(0x1038, 0x1628).chip) && /not confirmed/.test(id(0x1038, 0x1628).chip), "TKL 2023 / Gen 3: most likely STM32L412, said as not confirmed");
ok(/USB recording/.test(id(0x1038, 0x1642).note) && /STM32L4 port/.test(id(0x1038, 0x1642).note) && /read protection/.test(id(0x1038, 0x1642).note), "TKL Gen 3 note says what is owed and why the recovery mode is no good");
ok(/STM32F103/.test(id(0x1038, 0x1640).chip) && /serial/.test(id(0x1038, 0x1640).note), "Apex Pro Gen 3 full size: two STM32F103, ROM loader is serial only");
ok(id(0x1038, 0x1626).status === "no" && /nRF52833/.test(id(0x1038, 0x1626).chip) && id(0x1038, 0x1627).updater, "Apex Pro Mini Wireless: Nordic + STM32G0, no");
ok([0x1631, 0x1633, 0x1645, 0x1647].every((p) => id(0x1038, p).updater && id(0x1038, p).status === "no"), "TKL Wireless update modes listed, no");
ok(id(0x1038, 0x1702).kind === "none" && id(0x1038, 0x1836).kind === "none", "a SteelSeries mouse / headset is not listed");

// 4. Corsair / Logitech
ok(/LPC55/.test(id(0x1b1c, 0x1bc0).chip) && /USB recording/.test(id(0x1b1c, 0x1bc0).note), "K70 MAX: LPC55 class, owed listed");
ok(/not known/.test(id(0x1b1c, 0x2b14).chip) && /second/.test(id(0x1b1c, 0x2b14).note), "K70 PRO TKL: chip not known, the likely second key-reading chip named in the note");
ok(/GD32F470/.test(id(0x1b1c, 0x2b0e).note) && /AT32F437/.test(id(0x1b1c, 0x2b0e).note), "VANGUARD PRO 96: candidate chips named");
ok(id(0x046d, 0xc364).status === "no" && id(0x046d, 0xabdb).updater && id(0x046d, 0xc077).kind === "none", "Logitech PRO X2 RAPID and the RAPID update mode: no; a Logitech mouse is not listed");

// 5. Akko TAC75 HE (BY) on 38EE:0016 is the Bytech board, not RongYuan; 38EE:0001 stays RongYuan
ok(/Bytech/.test(id(0x38ee, 0x0016).name) && id(0x38ee, 0x0016).status === "research" && /APM32F405/.test(id(0x38ee, 0x0016).chip), "38EE:0016 Akko TAC75 HE (BY): Bytech, research");
ok(/RongYuan/.test(id(0x38ee, 0x0001).name) && id(0x38ee, 0x0001).status === "casefree" && id(0x38ee, 0x0001).ryCheck, "38EE:0001 (Akko 5075 V5 HE, FUN87 HE): still RongYuan");

// 6. Razer: still listed, still never sent anything
ok(["02a6", "02a7", "02b0", "02cf", "02e4", "02ea", "110e"].every((p) => id(0x1532, parseInt(p, 16)).status === "no"), "Razer V3 Pro / HE family: no");
ok(forbiddenCommand(0x1532, 0, new Uint8Array(90))?.all && forbiddenCommand(0x1532, 0, new Uint8Array([0, 0x10, 0x83]))?.bytes, "Razer: every report refused, 0x10/0x83 named");

// 7. Boards without a USB ID: each has a verdict and what is owed; covered ones point at a real route
ok(MAINSTREAM_NOTES.length >= 20 && MAINSTREAM_NOTES.every((x) => ["no", "covered", "not-hall"].includes(x.verdict) && x.owed && x.brand && x.model), `${MAINSTREAM_NOTES.length} boards without rows: verdict and owed`);
ok(["SteelSeries", "Corsair", "Logitech", "Razer", "ASUS ROG", "HyperX", "Cooler Master", "Endgame Gear", "Glorious", "Cherry Xtrfy", "Turtle Beach", "Roccat", "Lemokey", "Ducky", "Varmilo", "Leopold", "Akko"]
  .every((br) => MAINSTREAM_NOTES.some((x) => x.brand === br) || mine.some((r) => r.name.startsWith(br))), "every brand of the task is covered by a row or a note");
ok(id(0x046a, 0x012d).status === "casefree" && id(0x362d, 0x0510).status === "romdfu", "covered: Cherry MX 8.2 TMR (RongYuan AT32) and Lemokey L1 HE (STM32F401) keep their routes");

console.log(`${n} checks`);
console.log(fails ? `${fails} FAILED` : "all ok");
process.exit(fails ? 1 : 0);
