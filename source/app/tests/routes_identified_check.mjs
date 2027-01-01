// Checks app/routes_identified.mjs (round 3 "armids" chip and route table):
// every row is well formed, no USB ID is listed twice by accident, and any
// USB ID that app/devices.mjs already lists either agrees with its status or
// says what it changes (supersedes).
// Run: node app/tests/routes_identified_check.mjs
import { ROUTES, ROUTES_IDENTIFIED, identifiedFor, pidList, routeSummary, usbKey } from "../routes_identified.mjs";
import { KEYBOARDS, OTHER_BOARDS, STATUS_TEXT } from "../devices.mjs";

let fails = 0;
const ok = (c, m) => { if (!c) { console.log(`FAIL ${m}`); fails++; } return c; };
const SURE = new Set(["confirmed", "likely", "guess", "unknown"]);
const isId = (v) => Number.isInteger(v) && v > 0 && v <= 0xffff;

// --- Routes table ------------------------------------------------------------------
for (const [id, r] of Object.entries(ROUTES)) {
  ok(typeof r.text === "string" && r.text.length > 10 && typeof r.existing === "boolean", `route ${id} has text and existing`);
  for (const s of r.statuses) ok(s in STATUS_TEXT, `route ${id}: status "${s}" is a devices.mjs status`);
}
for (const id of ["ch32v", "hpm", "m480", "sonix", "gd32f303", "none"]) ok(id in ROUTES, `route id ${id} exists`);

// --- Row schema ------------------------------------------------------------------------
let n = 0;
for (const r of ROUTES_IDENTIFIED) {
  const who = `${r.brand} ${r.model}`;
  n++;
  ok(typeof r.brand === "string" && r.brand && typeof r.model === "string" && r.model, `${who}: brand and model`);
  ok(r.vid === null || isId(r.vid), `${who}: vid is a USB ID or null`);
  ok(r.pid === null || isId(r.pid) || (Array.isArray(r.pid) && r.pid.length && r.pid.every(isId)), `${who}: pid is a USB ID, a list, or null`);
  ok(!(r.vid === null && r.pid !== null), `${who}: no pid without a vid`);
  ok(r.bootVidPid == null || /^[0-9A-F]{4}:[0-9A-F]{4}/.test(r.bootVidPid), `${who}: bootVidPid looks like VVVV:PPPP`);
  ok(typeof r.chip === "string" && r.chip.length > 3, `${who}: chip`);
  ok(SURE.has(r.chipSure), `${who}: chipSure is one of ${[...SURE]}`);
  ok(typeof r.evidence === "string" && r.evidence.length > 20, `${who}: evidence`);
  ok(r.route in ROUTES, `${who}: route "${r.route}" is known`);
  ok(typeof r.caseFree === "boolean", `${who}: caseFree is true/false`);
  ok(typeof r.wayBack === "string" && r.wayBack.length > 3, `${who}: wayBack`);
  ok(typeof r.owed === "string" && r.owed.length > 3, `${who}: owed`);
  ok(r.nextPort === undefined || r.route === "none", `${who}: nextPort only on route none`);
  // safety rules of the brief
  ok(!r.caseFree || !/^not known/.test(r.wayBack), `${who}: case-free only with a way back to stock`);
  ok(!(r.chipSure === "unknown" && r.caseFree), `${who}: no case-free claim on an unknown chip`);
  ok(!(r.chipSure === "unknown" && r.route !== "none"), `${who}: an unknown chip has no route`);
  ok(!(r.route === "none" && r.caseFree && !r.nextPort), `${who}: case-free with no route must name the port that would open it`);
}

// --- No accidental duplicate USB IDs inside the table --------------------------------
const seen = new Map();
for (const r of ROUTES_IDENTIFIED) for (const p of pidList(r)) {
  const k = usbKey(r.vid, p);
  if (!seen.has(k)) seen.set(k, []);
  seen.get(k).push(r);
}
for (const [k, rows] of seen) {
  if (rows.length < 2) continue;
  const ps = rows.map((r) => r.productString);
  ok(ps.every(Boolean) && new Set(ps).size === ps.length, `${k} listed ${rows.length} times: each needs its own productString (${rows.map((r) => r.model).join(" / ")})`);
  ok(new Set(rows.map((r) => r.route)).size === 1, `${k}: boards sharing one USB ID share one route`);
}

// --- Against app/devices.mjs -------------------------------------------------------------
const dev = new Map();
for (const b of KEYBOARDS) dev.set(usbKey(b.vid, b.pid), b);
for (const b of OTHER_BOARDS) for (const p of b.pids || []) if (!dev.has(usbKey(b.vid, p))) dev.set(usbKey(b.vid, p), b);
let overlap = 0, agree = 0, changes = 0;
for (const r of ROUTES_IDENTIFIED) for (const p of pidList(r)) {
  const d = dev.get(usbKey(r.vid, p));
  if (!d) continue;
  overlap++;
  const fits = ROUTES[r.route].statuses.includes(d.status);
  if (fits && !r.supersedes) agree++;
  else changes++;
  ok(fits || typeof r.supersedes === "string", `${usbKey(r.vid, p)} ${r.model}: devices.mjs says "${d.status}" (${d.name}); route ${r.route} doesn't match and the row doesn't say what it supersedes`);
  ok(!["ready", "family", "romdfu", "beta"].includes(d.status) || ROUTES[r.route].statuses.includes(d.status), `${usbKey(r.vid, p)}: never re-route a board Soul already ships for`);
}

// --- Lookups ---------------------------------------------------------------------------------
{
  const all = identifiedFor(0x2e3c, 0xc365);
  ok(all.length >= 5 && all.every((r) => r.route === "w669-casefree"), `2E3C:C365 has ${all.length} W669 boards, all on the Witmod case-shut route`);
  const one = identifiedFor(0x2e3c, 0xc365, "W669,01,KB,SI,SI2828HEARGB,V3.14.30");
  ok(one.length === 1 && one[0].model === "WIN 68 HE (standard)" && one[0].chipSure === "confirmed", "the W669 firmware string picks the WIN 68 HE row");
  const kz = identifiedFor(0x2e3c, 0xc365, "W669,01,KB,SI,SI2828KZHEARGB,V3.17.07");
  ok(kz.length === 1 && /KZ/.test(kz[0].model), "SI2828KZHEARGB picks the KZ row, not the plain one");
  ok(identifiedFor(0x1ca6, 0x300a)[0]?.route === "sparklink-xs117", "Everglide AE64 Pro (XS117) goes to Soul HPM through SparkLink's loader (round 4)");
  ok(identifiedFor(0x1ca6, 0x3007)[0]?.route === "none", "SU75 Ultra (XS125, several chips) has no route");
  ok(identifiedFor(0x19f5, 0xfb49)[0]?.route === "nations-casefree", "Luminkey Magger60 HE goes to the N32H48x route (round 4)");
  ok(identifiedFor(0x1234, 0x5678).length === 0, "an unknown USB ID finds nothing");
}

console.log(`${n} rows, ${seen.size} USB IDs; routes: ${JSON.stringify(routeSummary())}`);
console.log(`devices.mjs overlap: ${overlap} USB IDs (${agree} agree, ${changes} with a stated change)`);
console.log(fails ? `${fails} FAILED` : "all ok");
process.exit(fails ? 1 : 0);
