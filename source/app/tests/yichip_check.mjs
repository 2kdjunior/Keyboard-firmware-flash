// YiChip boards (round 5): the program names them and refuses them, by USB ID
// and by dev_id, and never points them at the AT32 recovery mode. Reads the
// RongYuan YiChip update-file layout (app/yichip.mjs).
// Optional real file (not in the repo): a public RongYuan YiChip update file,
// e.g. HabibAlShaikh/A75Keyboard firmware/firmwareFile.bin (VGN A75 v1.12).
// Run: node app/tests/yichip_check.mjs [firmwareFile.bin]
import fs from "node:fs";
import { ryPlatform, RY_PLATFORMS, RY_PLATFORM_IDS, YICHIP_WHY, RY_NOT_HALL } from "../ry_platforms.mjs";
import { RY_MORE_ROWS, RY_MORE_PLATFORMS } from "../ry_platforms_more.mjs";
import { RY_MODELS } from "../ry_models.mjs";
import { ryVerdict } from "../casefree.mjs";
import { identify } from "../devices.mjs";
import { yichipImage, yichipLines, YICHIP_VERDICT, YICHIP_OWED, YC_BOOT_FLAG, YC_APP_FLASH } from "../yichip.mjs";
import { ROUTES_ODDCHIPS } from "../routes_oddchips.mjs";

let fails = 0;
const ok = (c, m) => { console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) fails++; };
const put32 = (a, o, v) => { a[o] = v & 255; a[o + 1] = (v >>> 8) & 255; a[o + 2] = (v >>> 16) & 255; a[o + 3] = (v >>> 24) & 255; };

// --- 1. The extra platform table ---
ok(RY_MORE_ROWS.length > 500 && RY_MORE_ROWS.every((r) => typeof r[0] === "string" && r[3] in { 0: 1, 1: 1 } && r.slice(4).every(Number.isInteger)), `${RY_MORE_ROWS.length} extra rows in the shared shape`);
ok(RY_MORE_ROWS.every((r) => RY_PLATFORMS[r[0]]), "every extra row has a known platform");
ok(RY_MORE_ROWS.every((r) => r[0] !== "ry5088"), "no RY5088 rows in the extra table (ry_models.mjs owns those)");
ok(Object.values(RY_MORE_PLATFORMS).every((p) => p.at32 === false), "every new platform is refused (not AT32)");
const models = new Set(RY_MODELS.map((m) => m[0]));
ok(RY_MODELS.every((m) => ryPlatform(m[0])?.at32 || RY_NOT_HALL.has(m[0])), `all ${RY_MODELS.length} RY5088 models still read as Artery AT32, but for the ones without Hall sensors`);
ok(RY_MORE_ROWS.flatMap((r) => r.slice(4)).every((id) => models.has(id) || !ryPlatform(id).at32), "every extra dev_id is refused unless ry_models.mjs lists it");
ok(RY_PLATFORM_IDS.length > 750, `${RY_PLATFORM_IDS.length} dev_ids known by platform`);

// --- 2. YiChip Hall-effect boards by dev_id ---
const heYc = RY_MORE_ROWS.filter((r) => /^yc/.test(r[0]) && r[3] === 1).flatMap((r) => r.slice(4));
ok(heYc.length >= 50, `${heYc.length} YiChip Hall-effect dev_ids in the extra table`);
const bad = heYc.filter((id) => { const v = ryVerdict(id); return !v.refuse || !/YiChip/.test(v.why) || !v.why.includes(YICHIP_WHY) || /recovery|BOOT pad/i.test(v.why); });
ok(!bad.length, `each one is refused with the YiChip reason, never sent to the AT32 recovery mode${bad.length ? ` (bad: ${bad.slice(0, 5)})` : ""}`);
for (const [id, name] of [[3759, "HE60 Lite"], [2869, "GP75HE"], [1478, "A75"], [1674, "MG75S"], [3160, "MOD007B"], [3542, "D75HE"], [1466, "K85"], [3733, "M36"]]) {
  const v = ryVerdict(id);
  ok(v.refuse && v.platform.yichip && v.model.name.includes(name), `dev ${id} (${v.model?.brand} ${v.model?.name}): refused, YiChip`);
}
// A board on a shared USB ID that the casefree screen asks (3151:502E is in the
// RY5088 row): HE60 Lite V2 was "not on the list" before round 5
ok(ryVerdict(3759, { vid: 0x3151 }).refuse, "3151:502E HE60 Lite V2 (dev 3759): refused instead of \"not on the list\"");
// WCH boards from the same table keep their own reason
ok(ryVerdict(3850).refuse && /CH584M/.test(ryVerdict(3850).why) && !ryVerdict(3850).why.includes(YICHIP_WHY), "a WCH RY6602 board from the extra table: refused with its own chip, no YiChip note");

// --- 3. By USB ID (no question asked) ---
for (const pid of [0x4010, 0x4015, 0x4035, 0x5002]) ok(identify(0x3151, pid).status === "no" && /YiChip/.test(identify(0x3151, pid).chip), `3151:${pid.toString(16)}: YiChip, not possible`);
const boot = identify(0x3151, 0x4016);
ok(boot.updater && boot.status === "no" && /YiChip/.test(boot.chip) && /sends nothing/.test(boot.note), "3151:4016 (RongYuan's YiChip boot): known, nothing sent");
ok(!/K86 HE/.test(identify(0x3151, 0x4015).note), "the YiChip row no longer calls the (mechanical) K86 a Hall-effect board");

// --- 4. Plain lines ---
ok(YICHIP_VERDICT.length === 4 && /can't go on it yet/.test(YICHIP_VERDICT[0]) && YICHIP_OWED.length >= 3, "verdict and owed lines");
ok(ROUTES_ODDCHIPS.filter((r) => /YiChip/.test(r.chip)).every((r) => r.caseFree === false), "no YiChip catalogue row claims case-free");

// --- 5. Update-file layout, made-up file ---
function fakeYc() {
  const b = new Uint8Array(0x10000 + 0x2000);
  const table = (at) => { for (let n = 0; n < 32; n++) { b[at + 4 * n] = (4 * n) & 255; b[at + 4 * n + 1] = 0x20 | ((4 * n) >> 8); b[at + 4 * n + 2] = 0x00; b[at + 4 * n + 3] = 0xe0; } };
  table(0x1c); table(0x1001c);
  put32(b, 0x770, YC_APP_FLASH); put32(b, 0x76c, YC_BOOT_FLAG);    // the boot's literals
  put32(b, 0x10210, 0x30000); put32(b, 0x11000, YC_BOOT_FLAG);       // app: stack top, 7F handler's flag
  return b;
}
const f = yichipImage(fakeYc());
ok(f && f.bootWritesAt === YC_APP_FLASH && f.bootChecksFlag && f.appWritesFlag && f.appStackTop === 0x30000, "made-up update file: boot write base, flag, app stack top");
ok(f.plan.chunks === 0x2000 / 64 && /0x01000200/.test(yichipLines(f).join(" ")), "the boot plan skips the first 64 KB; file offset 0 = flash 0x01000200");
ok(yichipImage(new Uint8Array(0x20000)) === null, "a blank file is not read as YiChip");

// --- 6. Real file, when given ---
for (const p of process.argv.slice(2)) {
  if (!fs.existsSync(p)) { console.log(`skip ${p} (not found)`); continue; }
  const r = yichipImage(new Uint8Array(fs.readFileSync(p)));
  console.log(`  ${p}:\n    ${yichipLines(r).join("\n    ")}`);
  ok(r && r.bootWritesAt === YC_APP_FLASH && r.bootChecksFlag && r.appWritesFlag && r.appStackTop === 0x30000,
    "real file: boot writes the app at 0x01010200, checks the flag at 0x01000120, the app writes it, stack top 0x30000");
}

console.log(fails ? `${fails} FAILED` : "all ok");
process.exit(fails ? 1 : 0);
