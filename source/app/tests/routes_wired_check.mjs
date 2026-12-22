// Round 3: the route files (app/routes_*.mjs) are wired into app/devices.mjs.
// Every proposed row with a USB ID is on the list, its status fits its route,
// and no research-only route (Soul CH32V, Soul HPM, Soul M480, SparkLink,
// Nations, YiChip, WCH CH58x) is offered as an install. Only the Wooting
// 60HE+ / 80HE, the Sonix MINI 60 HE PRO (V1.53) and (round 4) the SparkLink
// XS117 AE64 Pro / SU75 Pro V1 are beta installs. Round 5: the HPMicro and
// Nuvoton M480 rows proven by the open-the-case tests are "opencase" (beta).
// Run: node app/tests/routes_wired_check.mjs
import { OTHER_BOARDS, KEYBOARDS, KNOWN_VIDS, STATUS_TEXT, identify } from "../devices.mjs";
import { ROUTES, ROUTES_IDENTIFIED, pidList } from "../routes_identified.mjs";
import { WCH_ROUTES } from "../routes_wch.mjs";
import { NUVOTON_ROWS } from "../routes_nuvoton.mjs";
import { SONIX_ROWS } from "../routes_sonix.mjs";
import { ROUTES_ODDCHIPS } from "../routes_oddchips.mjs";
import { RY_PLATFORMS } from "../ry_platforms.mjs";
import { OPENCASE_IDS } from "../routes_opencase.mjs";
import fs from "node:fs";

let fails = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { console.log(`FAIL ${m}`); fails++; } };
const hex = (v) => v.toString(16).toUpperCase().padStart(4, "0");
const INSTALL = new Set(["ready", "family", "casefree", "recovery", "romdfu", "beta", "opencase"]);

// 1. routes_identified (armids): every row with a USB ID is listed, with a status its route allows
let wired = 0;
for (const r of ROUTES_IDENTIFIED) {
  if (r.vid == null) continue;
  for (const p of pidList(r)) {
    const d = identify(r.vid, p);
    ok(d && d.kind === "other", `${r.brand} ${r.model} ${hex(r.vid)}:${hex(p)} is in devices.mjs`);
    if (!d) continue;
    wired++;
    ok(ROUTES[r.route].statuses.includes(d.status), `${hex(r.vid)}:${hex(p)} ${r.model}: status "${d.status}" fits route ${r.route}`);
    if (!ROUTES[r.route].existing) ok(!INSTALL.has(d.status), `${hex(r.vid)}:${hex(p)}: research-only route ${r.route} is not an install`);
  }
}
// The supersedes notes are applied
ok(identify(0x41e4, 0x2132).name === "MCHOSE Ace 68 Air III", "41E4:2132 is the Ace 68 Air III");
ok(identify(0x3837, 0x303c).name === "MCHOSE Ace 75 8K" && identify(0x3837, 0x300d).name === "MCHOSE Mix 87 III", "Ace 75 8K 3837:303C, Mix 87 III 3837:300D");
ok(/HPMicro/.test(identify(0x1ca6, 0x3002).chip) && /HPMicro/.test(identify(0x36a7, 0xf887).chip) && /HPMicro/.test(identify(0x1ca3, 0x0701).chip), "SparkLink XS117 boards are HPMicro");
ok(identify(0x1ca6, 0x3007).status === "no", "SU75 Ultra (XS125, several chips): no");
ok(/Nations/.test(identify(0x41e4, 0x2101).chip), "Ace 60: Nations");

// 2. routes_wch: not offered rows stay non-install, with the CH32V route in words
for (const r of WCH_ROUTES) for (const p of r.pids) {
  const d = identify(r.vid, p);
  ok(d && !INSTALL.has(d.status), `WCH ${r.name} ${hex(r.vid)}:${hex(p)}: listed, not an install (offered: ${r.offered})`);
  if (r.route === "wch-isp") ok(/Soul CH32V/.test(d.note) && /stock file/.test(d.note), `WCH ${r.name}: note names Soul CH32V and the stock file first`);
}

// 3. routes_nuvoton: wired, and (round 5) moved to the open-the-case box
for (const r of NUVOTON_ROWS) for (const p of r.pids) {
  const d = identify(r.vid, p);
  ok(d && r.status === "research" && d.status === "opencase" && !!d.updater === !!r.updater, `Nuvoton ${hex(r.vid)}:${hex(p)}: opencase (route file still says research)`);
}

// 3b. Round 5: "opencase" only on the rows the open-the-case tests prove, each
// note says beta and untested, and no WCH CH32V row is moved (no whole-chip stock)
{
  const want = [...OPENCASE_IDS.hpm, ...OPENCASE_IDS.m480].sort();
  const have = [];
  for (const b of [...KEYBOARDS, ...OTHER_BOARDS]) if (b.status === "opencase") for (const p of b.pids || [b.pid]) have.push(`${hex(b.vid)}:${hex(p)}`);
  ok(have.sort().join() === want.join(), `opencase rows are exactly ${want.join(", ")} (${have.join(", ")})`);
  ok(OPENCASE_IDS.ch32v.length === 0 && WCH_ROUTES.every((r) => r.pids.every((p) => identify(r.vid, p).status !== "opencase")), "no WCH CH32V row is opencase");
  for (const k of want) {
    const [v, p] = k.split(":").map((x) => parseInt(x, 16));
    const d = identify(v, p);
    ok(/open-the-case box/.test(d.note) && /not yet run on a real keyboard/.test(d.note) && /lock/.test(d.note), `${k} ${d.name}: note names the box, says untested, refuses a locked chip`);
    ok(OPENCASE_IDS.hpm.includes(k) ? /HPM|HPMicro/.test(d.chip) : /Nuvoton|M48/.test(d.chip), `${k}: chip fits its route`);
  }
  ok(/open the case once/i.test(STATUS_TEXT.opencase) && /not yet run/.test(STATUS_TEXT.opencase), "the opencase status text says open the case once, not yet run");
}

// 4. routes_sonix: wired as given; only the MINI 60 HE PRO is beta
for (const r of SONIX_ROWS) for (const p of r.pids) {
  const d = identify(r.vid, p);
  ok(d && d.status === r.status && d.sonix && d.note === r.note, `Sonix ${hex(r.vid)}:${hex(p)}: ${r.status}`);
}
{
  // beta only where a verified recipe (with its own overlay build) names the ID
  const ov = JSON.parse(fs.readFileSync(new URL("../firmware/sonix/soul-sonix-overlay.json", import.meta.url), "utf8"));
  const withRecipe = new Set(ov.recipes.filter((r) => r.overlay && r.overlay.blob).flatMap((r) => r.pids.map((p) => `${r.vid}:${p}`)));
  const beta = SONIX_ROWS.filter((r) => r.status === "beta").flatMap((r) => r.pids.map((p) => `${r.vid}:${p}`));
  ok(beta.length && beta.every((k) => withRecipe.has(k)), `Sonix beta only on IDs with a recipe (${beta.length} IDs: 80A2, 80B2, 80A1)`);
  ok(beta.sort().join() === [0x80a2, 0x80b2, 0x80a1].map((p) => `${0x0c45}:${p}`).sort().join(), "Sonix beta IDs are exactly 0C45:80A2 / 80B2 / 80A1");
}

// 5. routes_oddchips: rows with a USB ID are listed and never an install
for (const r of ROUTES_ODDCHIPS) {
  if (r.vid == null || r.pid == null) continue;
  const d = identify(r.vid, r.pid);
  ok(d && !INSTALL.has(d.status) || (d && d.ryCheck) || (d && d.casefree && d.vid === 0x3151), `odd chip ${r.brand} ${r.model} ${hex(r.vid)}:${hex(r.pid)}: listed, not an install by USB ID alone`);
}
ok(/CH584M \(marked RY6602\)/.test(identify(0x3151, 0x5056).chip) && RY_PLATFORMS.ry6602.chip === "WCH CH584M (marked RY6602)", "RY6602 named as the WCH CH584M it is");
ok(/Cortex-M0/.test(identify(0x3151, 0x4035).note) && /no public documents/.test(identify(0x3151, 0x4035).note), "YiChip note: Cortex-M0, no public USB documents");

// 6. Only Wooting and Sonix boards are beta, and the notes have no stale "ARM only" text
const beta = OTHER_BOARDS.filter((b) => b.status === "beta");
ok(beta.every((b) => b.wooting || b.sonix || b.nations || b.sparklink), `beta rows are Wooting, Sonix or Nations (Magger60) or SparkLink XS117 only (${beta.map((b) => b.name).join(" | ")})`);
ok(beta.filter((b) => b.sparklink).flatMap((b) => b.pids.map((p) => hex(b.vid) + ":" + hex(p))).join() === "1CA6:300A,1CA6:3002", "SparkLink beta only on 1CA6:300A (AE64 Pro) and 1CA6:3002 (SU75 Pro V1)");
ok(beta.some((b) => b.name === "Wooting 60HE+") && beta.some((b) => /MINI 60 HE PRO/.test(b.name)), "Wooting 60HE+ and AULA MINI 60 HE PRO are offered (beta)");
const stale = [...KEYBOARDS, ...OTHER_BOARDS].filter((b) => /ARM chips only|built for ARM chips|Soul runs on ARM|runs on Artery, ST and Geehy|too little memory|Ruilian/.test(b.note + b.chip));
ok(stale.length === 0, `no stale "ARM only" / Ruilian notes (${stale.map((b) => b.name).join(" | ")})`);
ok([...KEYBOARDS, ...OTHER_BOARDS].every((b) => STATUS_TEXT[b.status]), "every status is one the page knows");

// 7. The Windows program asks for exactly these vendor IDs
{
  const main = fs.readFileSync(new URL("../../desktop/main.js", import.meta.url), "utf8");
  const m = /const VENDORS = new Set\(\[([^\]]+)\]\)/.exec(main);
  const v = m ? m[1].split(",").map((x) => parseInt(x.trim(), 16)) : [];
  ok(v.length === KNOWN_VIDS.length && KNOWN_VIDS.every((x) => v.includes(x)), "desktop/main.js gives access to exactly the known vendor IDs");
}

console.log(`${wired} armids USB IDs wired; ${n} checks`);
console.log(fails ? `${fails} FAILED` : "all ok");
process.exit(fails ? 1 : 0);
