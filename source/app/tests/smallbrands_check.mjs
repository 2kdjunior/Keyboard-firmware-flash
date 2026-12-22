// Round 5 (smallbrands): DrunkDeer, Pulsar, WLMOUSE Ying75 / Chilkey Slice75 rows
// and the RongYuan dev_ids added for Akko / MonsGeek / Ajazz / Epomaker / Yunzii.
// Nothing here is an install: every row stays research / later / no.
// Run: node app/tests/smallbrands_check.mjs
import { OTHER_BOARDS, KNOWN_VIDS, identify } from "../devices.mjs";
import { SMALLBRANDS_ROWS } from "../routes_smallbrands.mjs";
import { ryPlatform, RY_PLATFORM_IDS } from "../ry_platforms.mjs";
import { ryVerdict } from "../casefree.mjs";
import fs from "node:fs";

let fails = 0, n = 0;
const ok = (c, m) => { n++; console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) fails++; };
const id = (v, p) => identify(v, p) || { kind: "none" };
const hex = (v) => v.toString(16).toUpperCase().padStart(4, "0");
const INSTALL = new Set(["ready", "family", "casefree", "recovery", "romdfu", "beta"]);

// 1. Every new row is listed, exactly as given, and is not an install
for (const r of SMALLBRANDS_ROWS) for (const p of r.pids) {
  const d = id(r.vid, p);
  ok(d.kind === "other" && d.name === r.name && d.status === r.status && !INSTALL.has(d.status), `${hex(r.vid)}:${hex(p)} ${r.name}: listed, ${d.status}, not an install`);
}
ok(OTHER_BOARDS.filter((b) => b.vid === 0x3710).every((b) => Array.isArray(b.pids) && b.pids.length), "Pulsar rows use exact product IDs only (3710 also covers Pulsar mice)");
ok(id(0x3710, 0x5406).kind === "none" && id(0x3710, 0x2499).kind === "none", "a Pulsar mouse dongle / unknown Pulsar product is not listed");
ok(KNOWN_VIDS.includes(0x3710), "the program asks for Pulsar's vendor ID");
{
  const main = fs.readFileSync(new URL("../../desktop/main.js", import.meta.url), "utf8");
  const m = /const VENDORS = new Set\(\[([^\]]+)\]\)/.exec(main);
  const v = m ? m[1].split(",").map((x) => parseInt(x.trim(), 16)) : [];
  ok(v.includes(0x3710) && v.length === KNOWN_VIDS.length, "desktop/main.js gives access to Pulsar's ID and stays in step with KNOWN_VIDS");
}

// 2. DrunkDeer
const a75 = id(0x352d, 0x2383), boot = id(0x352d, 0x1101), ultra = id(0x352d, 0x2387);
ok(a75.status === "no" && /RY7203/.test(a75.chip) && /AES/.test(a75.note) && /RongYuan's update tool/.test(a75.note) && /stock firmware back/.test(a75.note), "A75 / A75 Pro / G-series (RY7203): no, encrypted, DrunkDeer's updater gives stock back");
ok(boot.updater && boot.status === "no" && /RY USB Adapter/.test(boot.note), "352D:1101 = the RY7203 update mode (\"RY USB Adapter\"): no");
ok(ultra.status === "later" && /LPC55/.test(ultra.chip) && /blhost/.test(ultra.note) && /DualBankBoot/.test(ultra.note) && /LPC55S28/.test(ultra.note) && /no LPC55 port/.test(ultra.note), "A75 Ultra / Master: later (NXP LPC55, plain files, needs a port)");
ok(id(0x1fc9, 0x0021).status === "later" && id(0x1fc9, 0x0021).updater, "NXP ROM update mode 1FC9:0021: later, nothing written");
ok([0x238f, 0x2390, 0x2394, 0x23b3, 0x23b6].every((p) => id(0x352d, p).status === "research" && /RY7203 or NXP LPC55/.test(id(0x352d, p).chip)), "newer DrunkDeer IDs from the web driver: research, chip told only by the board");
ok(id(0x1a81, 0x2094).status === "research" && /DrunkDeer/.test(id(0x1a81, 0x2094).name), "1A81:2094 (in DrunkDeer's web driver list): research");
ok(id(0x352d, 0x9999).status === "research" && id(0x352d, 0x9999).kind === "other", "an unknown DrunkDeer product: still listed, research");
ok(id(0x05ac, 0x024f).kind === "none", "05AC:024F (DrunkDeer / Akko Mac mode) is Apple's ID and is not listed");
ok(id(0x19f5, 0xfb5c).status === "research" && /Keyboard 2\.0/.test(id(0x19f5, 0xfb5c).note) && !id(0x19f5, 0xfb5c).nuphy, "DrunkDeer gen-2 on 19F5 (A75 Pro FB5C): research, not NuPhy");

// 3. Pulsar
ok(/PULSARUF2/.test(id(0x3710, 0x2402).note) && /\.uf2/.test(id(0x3710, 0x2402).note), "PCMK 2 HE TKL: UF2 drive, chip owed (one .uf2)");
ok(/SayoDevice/.test(id(0x3710, 0x2404).note) && /several chips/.test(id(0x3710, 0x2502).chip), "PCMK 3 HE 60 / TKL: SayoDevice firmware; the TKL has several chips");

// 4. Ying75 / Slice75 (SparkLink XS117, older head)
for (const [v, p] of [[0x36a7, 0xf887], [0x1ca3, 0x0701]]) {
  const d = id(v, p);
  // Round 5: open the case once through the HPMicro recovery mode (routes_opencase.mjs); the case-shut KB2 route stays not offered
  ok(d.status === "opencase" && /HPMicro/.test(d.chip) && /XS117/.test(d.note) && /KB2/.test(d.note) && /0x80020000/.test(d.note) && /Not offered yet/.test(d.note), `${hex(v)}:${hex(p)} ${d.name}: open case once; KB2 protocol, file at 0x80020000, case-shut route not offered`);
}

// 5. RongYuan dev_ids (decided by dev_id, never by USB ID)
const plat = (i) => ryPlatform(i)?.platform;
ok(plat(2871) === "ry5088" && plat(2872) === "ry5088" && plat(1637) === "yc3121", "Akko MOD007B V3 HE: Artery revisions 2871/2872, YiChip 1637");
ok(plat(2829) === "ry5088" && plat(3095) === "yc3123", "Akko 5087B V2 HE: Artery 2829, YiChip 3095");
ok([3518, 3365, 3746, 3703, 3662, 3691, 3692, 2376, 3417, 3664, 2465].every((i) => plat(i) === "ry5088"), "Epomaker HE75 V2 / HE108 / HE60 / G84 HE JIS / H60 / HE65 / HE68: Artery (RY5088)");
ok(plat(3218) === "ry5088" && ryPlatform(3218).brand === "Ajazz", "Ajazz ALUX60 3218: Artery");
ok([1604, 1674, 1933].every((i) => plat(i) === "yc3121") && plat(2923) === "yc3123", "MonsGeek M1W HE / MG75S HE / M1 V5 and Yunzii AL75 PRO: YiChip");
{
  const y = ryVerdict(1674), r = ryVerdict(2871), s = ryVerdict(2871, { stock: { bytes: 1 } });
  ok(y.refuse && !y.casefree && /YiChip/.test(y.why), "MG75S HE: refused by dev_id (YiChip), nothing sent");
  ok(!r.refuse && !r.casefree && r.importable && s.casefree, "MOD007B V3 HE (Artery 2871): case-free only once a stock copy (the maker's update file) is kept");
  ok(!ryVerdict(2871, { vid: 0x39ab }).casefree, "the same model on a newer RongYuan USB ID: no case-free install");
}
ok(new Set(RY_PLATFORM_IDS).size === RY_PLATFORM_IDS.length, `${RY_PLATFORM_IDS.length} dev_ids, none listed twice`);

console.log(`${n} checks`);
console.log(fails ? `${fails} FAILED` : "all ok");
process.exit(fails ? 1 : 0);
