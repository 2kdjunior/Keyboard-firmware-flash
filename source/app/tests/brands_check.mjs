// Other brands: catalogue sanity, identify() and the firmware-file check.
// Run: node app/tests/brands_check.mjs [path to MAD68 HE Limited stock .bin]
import { KEYBOARDS, OTHER_BOARDS, KNOWN_VIDS, identify, STATUS_TEXT } from "../devices.mjs";
import { checkFirmwareFile } from "../fwcheck.mjs";
import { readStockBoard } from "../boardread.mjs";
import fs from "node:fs";

let fails = 0;
const ok = (c, m) => { console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) fails++; };
const h = (v) => v.toString(16).padStart(4, "0");

// Catalogue
const pids = KEYBOARDS.map((k) => k.pid);
ok(new Set(pids).size === pids.length, `${KEYBOARDS.length} MadLions-VID boards, no PID listed twice`);
ok(!KEYBOARDS.some((k) => k.boot != null && pids.includes(k.boot)), "no update-mode ID is also a normal ID");
const seen = new Set();
let dup = 0;
for (const b of OTHER_BOARDS) for (const p of b.pids || []) { const k = `${b.vid}:${p}`; if (seen.has(k)) dup++; seen.add(k); }
ok(dup === 0, `${OTHER_BOARDS.length} other-brand entries, no USB ID listed twice`);
ok([...KEYBOARDS, ...OTHER_BOARDS].every((k) => STATUS_TEXT[k.status] && k.note), "every entry has a known status and a note");
ok(KNOWN_VIDS.includes(0x3151) && KNOWN_VIDS.includes(0x3434) && KNOWN_VIDS.includes(0x0c45), "the Windows program asks for RongYuan, Keychron and Sonix IDs");

{
  const main = fs.readFileSync(new URL("../../desktop/main.js", import.meta.url), "utf8");
  const m = /const VENDORS = new Set\(\[([^\]]+)\]\)/.exec(main);
  const v = m ? m[1].split(",").map((x) => parseInt(x.trim(), 16)) : [];
  ok(v.length === KNOWN_VIDS.length && KNOWN_VIDS.every((x) => v.includes(x)), "desktop/main.js gives access to exactly the known vendor IDs");
}

// identify()
const id = (v, p) => identify(v, p) || { kind: "none" };
ok(id(0x373b, 0x105c).status === "ready", "MAD68 HE Limited still ready");
ok(id(0x373b, 0x1048).status === "family" && id(0x373b, 0x1048).boot == null, "ATK68 V2 Pro: auto-build, update mode taken from its file");
ok(id(0x373b, 0x1044).status === "later", "ATK RS7 RGB: later (6 rows)");
ok(id(0x373b, 0x2029).kind === "updater" && id(0x373b, 0x2029).status === "research" && /RISC-V/.test(id(0x373b, 0x105e).chip) && /Soul CH32V/.test(id(0x373b, 0x105e).note) && /whole-chip stock file/.test(id(0x373b, 0x105e).note), "ATK68 V2 (ARBITER, WCH RISC-V): research, Soul CH32V through the chip's loader, whole-chip stock file first");
ok(id(0x373b, 0x11e0).status === "no", "ATK RS7 Turbo (BITYUAN): no");
ok(id(0x3151, 0x5030).status === "casefree" && id(0x3151, 0x5030).casefree && /RongYuan/.test(id(0x3151, 0x5030).name), "Attack Shark / MonsGeek 3151:5030: RongYuan, case-free route (by model)");
ok(id(0x3151, 0x502a).updater && id(0x3151, 0x502a).status === "casefree", "RongYuan update mode 3151:502A known");
ok(id(0x3151, 0x4035).status === "no", "RongYuan YiChip board: no");
ok(id(0x3151, 0x9999).status === "no" && id(0x3151, 0x9999).kind === "other", "unknown RongYuan product: listed, not supported");
// RongYuan: every listed model's USB ID is known; the chip is told by model number, not by these IDs
{
  const { RY_MODELS } = await import("../ry_models.mjs");
  const { RY_NOT_HALL } = await import("../ry_platforms.mjs");
  const miss = RY_MODELS.filter((m) => !RY_NOT_HALL.has(m[0]) && (!["casefree", "recovery"].includes(id(m[1], m[2]).status) || id(m[1], m[2]).kind !== "other"));
  ok(id(0x3151, 0x5033).status === "no" && /mechanical/.test(id(0x3151, 0x5033).name), "RongYuan 3151:5033 (GVSTONE GV8M / GV10M, FF101): mechanical keys, no install");
  ok(miss.length === 0, `all ${RY_MODELS.length} RongYuan RY5088 models' USB IDs are on the list (${miss.map((m) => m[0]).join(",")})`);
}
ok(id(0x3151, 0x502e).casefree && id(0x3151, 0x5025).casefree && id(0x3151, 0x5054).casefree, "RongYuan 3151:502E / 5025 / 5054 (FUN60 2299, Ajazz, VGN): checked by model number");
ok(id(0x3151, 0x5056).status === "later" && id(0x3151, 0x504c).status === "later" && /WCH CH584M \(marked RY6602\)/.test(id(0x3151, 0x5056).chip) && /port/.test(id(0x3151, 0x5056).note), "RongYuan WCH CH584M (RY6602) / ry6609 boards (3151:5056 / 504C): later, needs a port");
ok(id(0x3151, 0x4015).status === "no" && id(0x3151, 0x5002).status === "no", "RongYuan YiChip 3151:4015 / 5002: no");
ok(["9016", "9007", "9008"].every((p) => { const r = id(0x39ab, parseInt(p, 16)); return r.status === "casefree" && r.ryCheck && !r.casefree && /nothing is written/.test(r.note); }), "39AB:9016 / 9007 / 9008: recovery only, update mode not confirmed (said on the card)");
ok(id(0x046a, 0x012d).name === "Cherry Xtrfy MX 8.2 Pro TMR" && id(0x046a, 0x0141).status === "casefree" && !id(0x046a, 0x012d).casefree, "Cherry Xtrfy MX 8.2 Pro TMR / K5 Pro TMR (046A): the RongYuan way, with a whole stock copy");
ok(id(0x0db0, 0x32c0).name === "MSI STRIKE 700 HE" && id(0x0db0, 0xebbe).status === "casefree", "MSI STRIKE 700 HE (0DB0:32C0 / EBBE): the RongYuan way, with a whole stock copy");
ok(id(0x391d, 0x2001).status === "casefree" && /VGN/.test(id(0x391d, 0x2001).name), "VGN Neon75 (391D:2001): the RongYuan way, with a whole stock copy");
ok(id(0x379a, 0x1803).status === "casefree" && id(0x379a, 0x1805).status === "no", "Hator 379A:1803 RongYuan AT32: the RongYuan way; 1805 YiChip: no");
ok([[0x046a, 0x0011], [0x0db0, 0x7c56], [0x391d, 0x1001], [0x046a, 0x012e]].every(([v, p]) => id(v, p).kind === "none"), "other Cherry / MSI / VGN products (mice, motherboards) are not listed");
ok([0x046a, 0x0db0, 0x391d].every((v) => KNOWN_VIDS.includes(v)), "the Windows program asks for Cherry, MSI and VGN IDs");
ok(id(0x3434, 0x0b60).name === "Keychron Q6 HE ANSI" && id(0x3434, 0x0b60).status === "romdfu", "Keychron Q6 HE ANSI: update mode, no case opening (beta)");
ok(OTHER_BOARDS.filter((b) => b.status === "romdfu" && (b.vid === 0x3434 || b.vid === 0x362d)).length === 35, "35 Keychron / Lemokey HE variants in the update-mode route");
ok(id(0x362d, 0x0612).name === "Lemokey P1 HE JIS" && id(0x362d, 0x0612).status === "romdfu", "Lemokey P1 HE JIS: update mode");
ok(id(0x3434, 0x0b14).status === "research" && id(0x3434, 0x0bb0).status === "research", "newer Keychron HE revisions and the Q11 HE: research");
ok(id(0x3434, 0x0123).kind === "none", "a non-HE Keychron product is not listed");
ok(id(0x0c45, 0x80a2).status === "beta" && id(0x0c45, 0x80a2).sonix && /V1\.53/.test(id(0x0c45, 0x80a2).note) && id(0x0c45, 0x6366).kind === "none", "AULA MINI 60 HE PRO: beta (Sonix box, V1.53); a Sonix webcam is not listed");
ok(id(0x372e, 0x103e).status === "research", "AULA HERO HE (Bytech): needs a closer look");
ok(id(0x1ca2, 0x1901).status === "research" && /CH32V/.test(id(0x1ca2, 0x1901).chip) && /not confirmed/.test(id(0x1ca2, 0x1901).chip), "AULA WIN 68 HE PRO (RISC-V): research, maybe a WCH CH32V30x (not confirmed)");
// Research of 2026-12-16 (docs/research/any-keyboard/)
ok(id(0x2e3c, 0xc365).status === "casefree" && id(0x2e3c, 0xc365).w669 && id(0x2e3c, 0xc365).beta && /Artery/.test(id(0x2e3c, 0xc365).chip) && /Redragon/.test(id(0x2e3c, 0xc365).name), "AULA W669 / Redragon K673: Artery AT32, Witmod's update mode (beta, W669 box)");
ok(["103e", "10a3", "10bf", "10c0", "105c"].every((p) => id(0x372e, parseInt(p, 16)).status === "research"), "Bytech/Geehy boards (AULA HERO HE, FURYCUBE, RK68 HE): research");
ok(id(0x373b, 0x10a7).status === "casefree" && id(0x373b, 0x10a7).casefree && /Artery/.test(id(0x373b, 0x10a7).chip), "MAD68 R 10A7: on MadLions' Artery updater, case-free route");
ok(id(0x373b, 0x1109).status === "research" && id(0x373b, 0x1109).name === "MADLIONS MAD 68 Pro R" && id(0x373b, 0x1109).boot === 0x2100, "MAD 68 Pro R 373B:1109 (RISC-V): research (Soul CH32V), update mode 2100");
// MadLions' own driver (Artery list, export Wl): the catalogue follows it
{
  const cf = await import("../casefree.mjs");
  const ml = KEYBOARDS.filter((k) => k.vid === 0x373b && k.casefree);
  ok(ml.length === 40 && ml.every((k) => k.status === "casefree" && cf.ML2_BOOT[k.pid]?.includes(k.boot)), "40 MadLions keyboards on the case-free route, each with its Artery update-mode ID");
  ok(Object.keys(cf.ML2_BOOT).every((p) => ml.some((k) => k.pid === Number(p))), "every keyboard on the Artery route is in the catalogue as case-free");
  ok(id(0x373b, 0x1202).status === "casefree" && id(0x373b, 0x1202).boot === 0x2195 && !/APM32|V1/.test(id(0x373b, 0x1202).chip), "MAD60 HE RGB (ISO) 1202: Artery (update mode 2195), no longer V1");
  ok(id(0x373b, 0x2195).kind === "updater" && id(0x373b, 0x2195).casefree, "its update mode 2195 is known");
  ok(["10d6", "10ad", "10bb", "10b8", "10f6", "1144", "1139", "112a", "1138", "110b", "10a9", "1077", "10a3", "10c5", "10a4", "10a5"]
    .every((p) => id(0x373b, parseInt(p, 16)).status === "casefree"), "MAD68 / MAD60 Pro, Light 10BB / 10B8, MAD Light 60 / 68 HE, MAG68, Z60 / Z68, MAD63 HE, FIRE68 and NANO68 (Artery revisions): case-free");
  ok(["10ba", "10b9", "107d"].every((p) => id(0x373b, parseInt(p, 16)).status === "research" && !id(0x373b, parseInt(p, 16)).casefree), "MAD60 / MAD68 Light 10BA / 10B9 and MAD Smart (older updater): not case-free");
  const fire = ["1038", "103b", "1050", "1061", "10c1", "10d5", "10f2", "10f5", "1064", "106b", "106d", "1100", "1101", "11a1", "106e", "10a8", "10d3", "1102", "1131"];
  ok(fire.every((p) => { const k = id(0x373b, parseInt(p, 16)); return k.status === "research" && /RISC-V/.test(k.chip) && /Soul CH32V/.test(k.note) && /open the case once/.test(k.note) && /not offered yet/.test(k.note); }), "FIRE68 / NANO68 / MAD68 R / Pro R RISC-V revisions: research, Soul CH32V with the case opened once, not offered");
  ok(id(0x373b, 0x202e).kind === "updater" && id(0x373b, 0x202e).status === "research", "a RISC-V update mode (NANO68 Pro 202E) is known, nothing offered");
  ok(KEYBOARDS.filter((k) => k.vid === 0x373b && !k.brand).every((k) => !/Tekkusai/i.test(k.name + k.note)), "no other product's name on a card");
}
ok(id(0x28e9, 0x31fd).status === "research" && id(0x28e9, 0x3265).status === "research", "Titan68 Turbo / MAD68 V2 Dual (28E9): research");
ok(id(0x1038, 0x1628).status === "research" && /GG/.test(id(0x1038, 0x1628).note) && id(0x1038, 0x1629).updater, "SteelSeries Apex Pro TKL 2023: research through GG's updater; 1629 is its update mode");
ok(id(0x1038, 0x1642).status === "research", "SteelSeries Apex Pro TKL Gen 3: research");
ok(id(0x1038, 0x161e).status === "no" && /read-protected/.test(id(0x1038, 0x161e).note), "SteelSeries Apex Pro Mini: not possible without losing stock");
ok(["02a6", "02a7", "02b0", "02cf"].every((p) => id(0x1532, parseInt(p, 16)).status === "no") && id(0x1532, 0x110e).updater, "Razer Huntsman V3 Pro family: not possible yet");
ok(id(0x046d, 0xc35b).status === "no", "Logitech RAPID: locked");
ok([[0x0b05, 0x1b7e], [0x03f0, 0x0cc2]].every(([v, p]) => id(v, p).status === "research" && /watches/.test(id(v, p).note)), "ASUS Falchion Ace HFX, HyperX Origins 2: nobody looked inside, so watching the maker's updater is the way to find out");
ok([0x0266, 0x0282, 0x02e4, 0x02ea].every((p) => id(0x1532, p).status === "no" && !/watches/.test(id(0x1532, p).note)), "Razer: still no, and no recording either");
ok(id(0x342d, 0xe3e0).status === "no" && /YiChip/.test(id(0x342d, 0xe3e0).chip), "Glorious GMMK 3 HE: YiChip, not possible");
ok([0x0110, 0x0112, 0x0114].every((p) => id(0x0416, p).status === "opencase" && /HPMicro RISC-V/.test(id(0x0416, p).chip) && /not a Nuvoton/.test(id(0x0416, p).note) && /Soul HPM/.test(id(0x0416, p).note) && /lock/.test(id(0x0416, p).note) && !/ARM chips only/.test(id(0x0416, p).note)), "MelGeek: HPMicro RISC-V (not Nuvoton), open the case once (beta, round 5): Soul HPM if not locked");
ok(id(0x34b7, 0x0005).updater && id(0x34b7, 0x0005).status === "opencase" && /whole chip twice/.test(id(0x34b7, 0x0005).note), "HPMicro ROM recovery mode 34B7:0005: open-the-case box (beta), whole chip read twice first");
ok(id(0x352d, 0x2383).status === "no" && id(0x352d, 0x2387).status === "later" && /LPC55/.test(id(0x352d, 0x2387).chip), "DrunkDeer A75: encrypted; A75 Ultra: later (NXP LPC55)");
ok(id(0x352d, 0x9999).kind === "other" && id(0x352d, 0x9999).status === "research", "an unknown DrunkDeer product: listed, research");
ok(id(0x0c45, 0x8032).status === "beta" && /by itself/.test(id(0x0c45, 0x8032).note) && id(0x0c45, 0x7210).updater, "other Sonix SN34F280 boards: beta (the recipe is made from the kept stock file); Sonix update mode known");
ok(id(0x0c45, 0x80a1).status === "beta" && /V1\.52/.test(id(0x0c45, 0x80a1).note), "AULA MINI 60 HE MAX (0C45:80A1): beta with the V1.52 recipe");
ok(id(0x046d, 0xc077).kind === "none" && id(0x1532, 0x0084).kind === "none", "a Logitech or Razer mouse is still not listed");
ok(id(0x31e3, 0x1312).name === "Wooting 60HE (ARM)" && id(0x31e3, 0x1312).status === "research", "Wooting 60HE (ARM): needs a closer look");
ok(id(0x31e3, 0x1400).status === "beta" && id(0x31e3, 0x140f).updater && id(0x31e3, 0x1320).status === "beta" && id(0x31e3, 0x132f).updater, "Wooting 80HE and 60HE+: beta (update modes 140F and 132F known)");
ok(id(0x31e3, 0x1340).status === "no" && id(0x31e3, 0x1410).status === "no" && id(0x31e3, 0x1300).status === "no" && id(0x31e3, 0x1999).kind === "other", "Wooting 60HE v2 / 80HE+ (signed) and AVR boards: no; unknown Wooting still listed");
ok(id(0x046d, 0xc08b).kind === "none", "a Logitech mouse is not listed");

// Round 2 (docs/research/any-keyboard-r2/)
const r2 = (v, p) => id(v, p);
ok(["103e", "10a3", "10bf", "10c0", "105c", "106c", "10e0", "10f8", "10f9", "1058", "1042", "1043"].every((p) => { const k = r2(0x372e, parseInt(p, 16)); return k.status === "research" && /APM32F405/.test(k.chip) && /7F AA 55 on report 09/.test(k.note) && /one recording of the maker's updater/.test(k.note); }), "Bytech boards (AULA HERO, FURYCUBE, IPI, RK): APM32F405 class, research, missing one recording of the updater");
ok(r2(0x372e, 0x10a3).name.includes("M35HE") && r2(0x314b, 0x03ec).updater, "FURYCUBE M35HE named; Bytech update mode 314B:03EC still known");
ok(r2(0x372e, 0x1000).kind === "none" && r2(0x372e, 0x9999).kind === "none", "a Bytech 2.4G dongle or unknown 372E product is not listed");
ok(r2(0x2e3c, 0xc365).status === "casefree" && /Witmod/.test(r2(0x2e3c, 0xc365).note) && /stock firmware comes first/.test(r2(0x2e3c, 0xc365).note) && /AT32F405/.test(r2(0x2e3c, 0xc365).chip), "W669: case-free beta, stock file first, Artery AT32F405");
ok(r2(0x2e3c, 0x2f00).updater && r2(0x2e3c, 0x2f00).status === "casefree" && r2(0x2e3c, 0x2f00).w669, "W669 update mode 2E3C:2F00: written by the W669 box");
ok(r2(0x0416, 0x7372).status === "opencase" && /ICE pads/.test(r2(0x0416, 0x7372).note) && /E-YOOSO HZ-94/.test(r2(0x0416, 0x7372).name) && /AK820 MAX HE \(wired 8K\)/.test(r2(0x0416, 0x7372).name) && /M484/.test(r2(0x0416, 0x7372).chip), "Witmod M484 (IROK ND75, E-YOOSO HZ-94, AJAZZ AK820 MAX HE wired 8K): open the case once (beta, Soul M480 through a probe)");
ok(r2(0x0416, 0x3f00).updater && r2(0x0416, 0xa316).status === "opencase" && /stock file/.test(r2(0x0416, 0x3f00).note) && /can't read the chip back/.test(r2(0x0416, 0x3f00).note), "Nuvoton ISP loader 0416:3F00 / A316: open-the-case box (beta), the maker's stock file first");
ok(r2(0x0c45, 0x80b1).status === "beta" && /Sonix/.test(r2(0x0c45, 0x80b1).chip), "AJAZZ AK820 MAX HE on Sonix 0C45:80B1 still Sonix");
ok(r2(0x1038, 0x1628).status === "research" && /CRC32/.test(r2(0x1038, 0x1628).note) && /One chip reads the keys/.test(r2(0x1038, 0x1628).note) && /never been recorded/.test(r2(0x1038, 0x1628).note), "SteelSeries Apex Pro TKL 2023: research (CRC32 only, one chip, update sequence not recorded)");
ok(r2(0x1532, 0x02a6).status === "no" && /never sends Razer/.test(r2(0x1532, 0x02a6).note), "Razer: still never sent anything");
ok(r2(0x1b1c, 0x1bc0).status === "research" && /LPC55/.test(r2(0x1b1c, 0x1bc0).chip), "Corsair K70 MAX: likely NXP LPC55, research");
ok(r2(0x1b1c, 0x2b14).status === "research" && r2(0x1b1c, 0x2b0e).status === "research" && r2(0x1b1c, 0x1b2d).kind === "none", "Corsair K70 PRO TKL / VANGUARD PRO 96: research; another Corsair product is not listed");
ok(/AES/.test(r2(0x352d, 0x2383).note) && /RongYuan's update tool/.test(r2(0x352d, 0x2383).note), "DrunkDeer A75 / G-series: AES-encrypted, RongYuan's tool");
ok(/blhost/.test(r2(0x352d, 0x2387).note) && /DualBankBoot/.test(r2(0x352d, 0x2387).note), "DrunkDeer A75 Ultra / Master: blhost + DualBankBoot (NXP)");
ok(r2(0x38a6, 0x28de).status === "research" && /SparkLink/.test(r2(0x38a6, 0x28de).name), "AULA AG75: SparkLink board, research");
ok(r2(0x1ca5, 0x2201).status === "research" && /ARM/.test(r2(0x1ca5, 0x2201).chip) && r2(0x1ca2, 0x2201).status === "research" && /RISC-V/.test(r2(0x1ca2, 0x2201).chip), "GravaStar Mercury V75 (ARM): research; V75 Lite (RISC-V, model not known): research");
ok([[0x1ca6, 0x3001], [0x1ca6, 0x5a01], [0x1ca6, 0x5e01], [0x1ca2, 0x0401], [0x1ca5, 0x0806], [0x1ca4, 0x0601]].every(([v, p]) => r2(v, p).status === "research" && /SparkLink/.test(r2(v, p).note)), "SparkLink: Everglide, Weikav, EWEADN, IROK, AJAZZ AK680 MAX: research");
ok([[0x36a7, 0xf887], [0x1ca3, 0x0701]].every(([v, p]) => r2(v, p).status === "opencase" && /HPMicro/.test(r2(v, p).chip) && /XS117/.test(r2(v, p).note) && /older SparkLink head/.test(r2(v, p).note) && /recovery mode/.test(r2(v, p).note)), "SparkLink XS117 boards with the older file head (Ying75, Slice75 HE): HPMicro, open the case once (beta); case-shut route not offered");
ok([[0x1ca6, 0x300a], [0x1ca6, 0x3002]].every(([v, p]) => r2(v, p).status === "beta" && r2(v, p).sparklink && /HPMicro/.test(r2(v, p).chip) && /SparkLink box/.test(r2(v, p).note) && /stock file .* kept first/.test(r2(v, p).note)), "SparkLink XS117 AE64 Pro and SU75 Pro V1: beta (SparkLink box, stock file kept first)");
ok(r2(0x1ca6, 0x3007).status === "no" && /several chips/.test(r2(0x1ca6, 0x3007).chip), "Everglide SU75 Ultra (XS125, several chips): no");
ok(r2(0x1ca2, 0x1601).status === "research" && r2(0x1ca2, 0x161b).status === "research" && /guess/.test(r2(0x1ca2, 0x160a).chip), "Royal Kludge HE (1CA2:1601-161B): research, chip a guess");
ok(r2(0x1ca6, 0x1a10).status === "no" && r2(0x1c4f, 0xee88).updater && r2(0x1c4f, 0x0002).kind === "none" && r2(0x36a7, 0x0001).kind === "none", "IPI Flash75 Pro (multi-chip): no; SparkLink update mode known; other SiGma / WLMOUSE products (mice) not listed");
ok(r2(0x3837, 0x3003).status === "research" && r2(0x41e4, 0x2132).status === "research" && /Nations/.test(r2(0x3837, 0x3003).chip) && /Nations/.test(r2(0x3837, 0x3003).note), "MCHOSE ARM group: research, most likely Nations N32 (no port yet)");
ok(r2(0x41e4, 0x2132).name === "MCHOSE Ace 68 Air III" && r2(0x3837, 0x303c).name === "MCHOSE Ace 75 8K" && r2(0x3837, 0x300d).name === "MCHOSE Mix 87 III", "MCHOSE IDs: 41E4:2132 Ace 68 Air III, 3837:303C Ace 75 8K, 3837:300D Mix 87 III");
ok(r2(0x41e4, 0x2101).status === "research" && /N32G43x/.test(r2(0x41e4, 0x2101).chip) && r2(0x41e4, 0x2102).updater, "MCHOSE Ace 60: Nations N32G43x, update mode 2102 known");
ok(r2(0x41e4, 0x2103).status === "research" && r2(0x3837, 0x3002).status === "research" && /Soul CH32V/.test(r2(0x41e4, 0x2103).note) && r2(0x3837, 0x3026).status === "no" && /RISC-V/.test(r2(0x41e4, 0x2103).chip), "MCHOSE WCH RISC-V first versions: research (Soul CH32V); Ace 68 GT / Turbo 16K: no");
ok(r2(0x19f5, 0xfb49).status === "beta" && r2(0x19f5, 0xfb49).nations && r2(0x19f5, 0xaf1f).updater && /N32H48x/.test(r2(0x19f5, 0xfb49).chip) && !r2(0x19f5, 0xfb49).nuphy, "Luminkey Magger60 HE (19F5:FB49): Nations N32H48x, beta (Luminkey box, update mode AF1F), not taken for a NuPhy");
ok(r2(0x372e, 0x1083).status === "research" && /Dareu/.test(r2(0x372e, 0x1083).name) && r2(0x260d, 0x0117).status === "research", "Dareu COOL 68 (Bytech) and EK60 HE: research");
ok(r2(0x3837, 0x3040).status === "research" && r2(0x3837, 0x0001).kind === "none" && r2(0x41e4, 0x0001).kind === "none", "MCHOSE board with no image: research; an MCHOSE mouse ID is not listed");
ok([[0x0c45, 0x80b5], [0x0c45, 0x80ac], [0x30fa, 0x1440]].every(([v, p]) => r2(v, p).status === "beta" && /SN34F280/.test(r2(v, p).chip) && r2(v, p).sonix) && /Red Square/.test(r2(0x0c45, 0x80a2).name), "more Sonix SN34F280 boards (Langtu BOOM68, Red Square Alumix, Fantech ATOM HE68): beta (Sonix box: Soul finds its places in the kept stock file)");
ok(OTHER_BOARDS.filter((b) => b.status === "beta").every((b) => b.wooting || b.sonix || b.nations || b.sparklink), "only Wooting, Sonix and Nations (Magger60) and SparkLink XS117 boards are beta installs");
ok([[0x046d, 0xc35b], [0x0b05, 0x1c10], [0x0b05, 0x1c11], [0x0b05, 0x1c2f], [0x0b05, 0x1c30]].every(([v, p]) => r2(v, p).status === "no" && /Nordic/.test(r2(v, p).chip)), "Nordic boards (Logitech PRO X TKL RAPID, ASUS Azoth 96 HE, Falcata): no");
ok(r2(0x0b05, 0x1b2c).kind === "none", "an ASUS motherboard / other ASUS product is not listed");
ok(r2(0x19f5, 0xfb28).status === "research" && /WCH RISC-V/.test(r2(0x19f5, 0xfb28).chip) && r2(0x19f5, 0xff8b).updater && !r2(0x19f5, 0xfb28).nuphy && !/NuPhy/.test(r2(0x19f5, 0xfb28).note), "FuryCube M30HE (WCH RISC-V on NuPhy's ID): research, not taken for a NuPhy");
ok([0x6112, 0xfe70].every((p) => r2(0x19f5, p).status === "research" && /whole-chip/.test(r2(0x19f5, p).note) && /NuPhy's own files/.test(r2(0x19f5, p).note)), "NuPhy Halo65 / Field75 HE: research, NuPhy's app-only files can't be the way back");
ok(OTHER_BOARDS.every((b) => b.pids !== null || [0x31e3, 0x3151, 0x39ab, 0x38ee, 0x374a, 0x379a, 0x352d].includes(b.vid)), "no new whole-vendor entries (round 2 rows use exact product IDs)");

// Firmware files
const le = (n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
const prog = (reset, len = 4096) => { const a = new Uint8Array(len); for (let i = 8; i < len; i++) a[i] = (i * 7 + (i >> 5)) & 0x7f; a.set([...le(0x20008000), ...le(reset)]); return a; };
// RongYuan whole flash: bootloader, header "AT32F405 8KMKB" at 0x5000, program at 0x5200
{
  const f = new Uint8Array(0x5200 + 4096).fill(0xff);
  f.set(prog(0x08000101, 0x1000), 0);
  f.set(new TextEncoder().encode("AT32F405 8KMKB"), 0x5000);
  f.set(prog(0x08005301), 0x5200);
  const r = checkFirmwareFile(f, "x65he.bin");
  ok(r.level === "later" && /RongYuan/.test(r.verdict), `RongYuan whole-flash file -> ${r.level}`);
  const r2 = checkFirmwareFile(f.subarray(0x5000), "app.bin");
  ok(r2.level === "later" && /RongYuan/.test(r2.verdict), `RongYuan app-only file -> ${r2.level}`);
}
{
  const f = new Uint8Array(0x8000 + 4096).fill(0xff);
  f.set(prog(0x08010101), 0x8000);
  const r = checkFirmwareFile(f, "firmware.bin");
  ok(r.level === "research" && /Bytech/.test(r.verdict), `Bytech file -> ${r.level}`);
}
{
  const r = checkFirmwareFile(prog(0x00000101), "sonix.bin");
  ok(r.level === "no" && /Sonix/.test(r.verdict), `Sonix-style file -> ${r.level}`);
}
// A MadLions-style file for an ATK BITYUAN board is refused by name
{
  const img = prog(0x08020101);
  let sum = 0; for (const x of img) sum = (sum + x) >>> 0;
  const f = new Uint8Array(14 + img.length + 4); const dv = new DataView(f.buffer);
  dv.setUint16(0, 0x373b); dv.setUint16(2, 0x11e0); dv.setUint16(4, 0x373b); dv.setUint16(6, 0x21c9); f[8] = 1; f[9] = 2; dv.setUint32(10, img.length);
  f.set(img, 14); dv.setUint32(14 + img.length, (0x55555555 - sum) >>> 0);
  const r = checkFirmwareFile(f, "rs7turbo.bin");
  ok(r.level === "no" && /RS7 Turbo/.test(r.verdict), `ATK RS7 Turbo file -> ${r.level}`);
}
// A stock file of a case-free MadLions board: kept as the way back, not "later"
{
  const img = prog(0x08010201);
  let sum = 0; for (const x of img) sum = (sum + x) >>> 0;
  const f = new Uint8Array(14 + img.length + 4); const dv = new DataView(f.buffer);
  dv.setUint16(0, 0x373b); dv.setUint16(2, 0x10a7); dv.setUint16(4, 0x373b); dv.setUint16(6, 0x204e); f[8] = 1; f[9] = 5; dv.setUint32(10, img.length);
  f.set(img, 14); dv.setUint32(14 + img.length, (0x55555555 - sum) >>> 0);
  const r = checkFirmwareFile(f, "MAD68R_V105.bin");
  ok(r.level === "casefree" && /MAD68 R/.test(r.verdict) && /way back/.test(r.verdict), `MAD68 R stock file -> ${r.level}`);
}
// The real stock file still passes, and the new update-mode flag check is in
const stock = process.argv[2];
if (stock && fs.existsSync(stock)) {
  const b = new Uint8Array(fs.readFileSync(stock));
  const r = readStockBoard(b);
  ok(r.ok, "MAD68 HE Limited stock file still reads cleanly (update-mode flag found)");
  const nf = b.slice();
  for (let i = 14; i + 4 <= nf.length - 4; i += 4) if (nf[i] === 0xfc && nf[i + 1] === 0xff && nf[i + 2] === 0x01 && nf[i + 3] === 0x20) nf[i] = 0xf8;
  const len = new DataView(nf.buffer).getUint32(10);
  let sum = 0; for (let i = 14; i < 14 + len; i++) sum = (sum + nf[i]) >>> 0;
  new DataView(nf.buffer).setUint32(14 + len, (0x55555555 - sum) >>> 0);
  const r2 = readStockBoard(nf);
  ok(r2.problems.some((p) => p.includes("0x2001FFFC")), "a file without the update-mode flag is refused");
}
console.log(fails ? `${fails} FAILED` : "all ok");
process.exit(fails ? 1 : 0);
