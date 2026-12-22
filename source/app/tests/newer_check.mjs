// Round 5 "newer models" rows: newer boards of brands Soul already supports
// (Keychron Q HE 8K, Keychron K3 HE, NuPhy Field75 HE V2, Wooting 60HE ARM,
// MadLions Titan68 Turbo / MAD Light 68 HE, ATK RS6 V2). None of them may be
// offered an install; each must be identified by its exact USB ID only.
// Run: node app/tests/newer_check.mjs
import { identify, OTHER_BOARDS } from "../devices.mjs";
import { KEYCHRON_8K, KEYCHRON_VARIANTS, KEYCHRON_VID, LEMOKEY_VID, keychronResearchByUsb, keychronVariantByUsb } from "../keychron_models.mjs";
import { NUPHY_MODELS, nuphyKind } from "../nuphy.mjs";
import * as W from "../wooting.mjs";
import { ML2_BOOT, ML2_BOOT_PIDS } from "../casefree.mjs";

let fails = 0;
const ok = (c, m) => { console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) fails++; };
const OFFERED = new Set(["ready", "family", "casefree", "romdfu", "beta", "recovery"]);

// Keychron Q HE 8K: IDs from Keychron Launcher, research only
const k8 = { 0x1010: "Q1 HE 8K ANSI", 0x1011: "Q1 HE 8K ISO", 0x1012: "Q1 HE 8K JIS", 0x1020: "Q2 HE 8K", 0x1030: "Q3 HE 8K ANSI",
  0x1031: "Q3 HE 8K ISO", 0x1032: "Q3 HE 8K JIS", 0x1050: "Q5 HE 8K", 0x1060: "Q6 HE 8K" };
for (const [pid, name] of Object.entries(k8)) {
  const r = identify(KEYCHRON_VID, Number(pid));
  ok(r?.name === `Keychron ${name}` && r.status === "research" && /HPM5321/.test(r.chip) && !r.keychron, `3434:${Number(pid).toString(16).toUpperCase()} ${name}: research, HPMicro, no Keychron install`);
}
ok(!KEYCHRON_8K.some((k) => k.pids.some((p) => keychronVariantByUsb(k.vid, p))), "no 8K ID is also an STM32F401 variant");
ok(KEYCHRON_VARIANTS.length === 35, "still 35 STM32F401 variants");
ok(keychronResearchByUsb(KEYCHRON_VID, 0x1060)?.name === "Keychron Q6 HE 8K", "the Keychron box names a Q6 HE 8K by its USB ID");
ok(KEYCHRON_8K.filter((k) => !k.pids.length).every((k) => !OTHER_BOARDS.some((b) => b.name === k.name && b.pids?.length)), "8K boards with no public ID never match a device");
ok(identify(LEMOKEY_VID, 0x0001)?.name !== "Lemokey L5 HE 8K", "Lemokey L5 HE 8K (no public ID) is not matched by guess");
ok(/HPM5321/.test(OTHER_BOARDS.find((b) => b.name === "Lemokey L5 HE 8K")?.chip || ""), "Lemokey L5 HE 8K listed as HPMicro HPM5321");
// Keychron K3 HE: newer model, research
ok([0x0e30, 0x0e31, 0x0e32].every((p) => identify(KEYCHRON_VID, p)?.status === "research" && identify(KEYCHRON_VID, p).name === "Keychron K3 HE"), "Keychron K3 HE 0E30-0E32: research");

// NuPhy
const f2 = identify(0x19f5, 0x6132);
ok(f2?.name === "NuPhy Field75 HE V2" && f2.status === "research" && !f2.nuphy, "NuPhy Field75 HE V2 19F5:6132: research, not on the Air75 HE route");
ok(!NUPHY_MODELS[0x6132] && NUPHY_MODELS[0xfee0].install === false, "the NuPhy box installs on the Air75 HE only");
ok(nuphyKind({ vendorId: 0x19f5, productId: 0x6132, collections: [{ usagePage: 1, usage: 0 }] }) === null, "a Field75 HE V2 is never taken for an Air75 HE");
ok(identify(0x19f5, 0xfee0).status === "later" && /216 MHz/.test(identify(0x19f5, 0xfee0).note), "Air60 HE: later, second read of its file noted");

// Wooting 60HE (ARM): evidence noted, still not offered
ok(W.MODELS[0x1310].offered === false && W.blockingGaps(0x1310).some((g) => g.id === "not-offered") && /screw-in/.test(W.MODELS[0x1310].why), "Wooting 60HE (ARM): still not offered, reason updated");
ok(W.MODELS[0x1340].offered === false && W.MODELS[0x1410].offered === false, "60HE v2 / 80HE+: never offered");

// MadLions
ok(identify(0x28e9, 0x31fd).status === "research" && /288 MHz/.test(identify(0x28e9, 0x31fd).chip), "Titan68 Turbo: research, 288 MHz noted");
const light68 = identify(0x373b, 0x1144);
ok(light68.status === "casefree" && ML2_BOOT[0x1144]?.[0] === 0x212d && ML2_BOOT_PIDS.includes(0x212d), "MAD Light 68 HE 1144: MadLions' Artery updater (212D), stock file first");

// ATK RS6 V2 (BITYUAN)
ok(identify(0x373b, 0x1330).status === "no" && /BITYUAN/.test(identify(0x373b, 0x1330).chip), "ATK RS6 V2 373B:1330: BITYUAN, no");

// Nothing in this round is offered
const rows = [...Object.keys(k8).map((p) => identify(KEYCHRON_VID, Number(p))), identify(KEYCHRON_VID, 0x0e30), f2, identify(0x28e9, 0x31fd), identify(0x373b, 0x1330)];
ok(rows.every((r) => !OFFERED.has(r.status)), "no new row offers an install");

console.log(fails ? `${fails} FAILED` : "all ok");
process.exit(fails ? 1 : 0);
