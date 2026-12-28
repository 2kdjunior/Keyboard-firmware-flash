// Near misses: what looks like a keyboard Soul HE takes, but is not one. A USB
// ID one digit off, the right maker with a product nobody listed, a shared
// RongYuan ID with another model behind it, a keyboard of a listed brand that
// is not Hall effect, a mouse or a wireless receiver of the same maker. None
// of them may be offered an install.
// Run: node app/tests/near_miss_check.mjs
import { readFileSync } from "node:fs";
import { KEYBOARDS, OTHER_BOARDS, identify, notKeyboard } from "../devices.mjs";
import { waysFor } from "../route.mjs";
import { ryVerdict, RY_OWN_VIDS } from "../casefree.mjs";
import { ryPlatform, RY_PLATFORM_IDS, RY_NOT_HALL } from "../ry_platforms.mjs";
import { ryModel, RY_MODELS } from "../ry_models.mjs";
import { RY_REGISTRY_ROWS } from "../stockcfg/ry_registry.mjs";

let n = 0, fails = 0;
const ok = (c, m) => { n++; if (!c) { fails++; if (fails < 40) console.log("FAIL", m); } };
const say = (m) => console.log("ok  ", m);
const h = (v) => v.toString(16).toUpperCase().padStart(4, "0");
const INSTALL = new Set(["ready", "family", "casefree", "recovery", "romdfu", "beta", "opencase"]);

// What is offered that writes: a card with an install status, or a way in the
// wizard that Soul HE already has for this keyboard
function offered(vid, pid, name = "", more = {}) {
  const k = identify(vid, pid, name);
  const card = k && (INSTALL.has(k.status) || k.casefree || k.ryCheck) ? `card "${k.name}" (${k.status})` : "";
  const way = waysFor({ vid, pid, name, ...more }).find((w) => w.go && w.kind === "known" && w.installs !== false);
  return [card, way && `way ${way.id}`].filter(Boolean).join(", ");
}

// 1. Every USB ID that has an install, with one digit of the product changed
const all = [...KEYBOARDS.flatMap((k) => [[k.vid, k.pid, k], ...(k.boot != null ? [[k.vid, k.boot, k]] : [])]), ...OTHER_BOARDS.flatMap((b) => (b.pids || []).map((p) => [b.vid, p, b]))];
const listed = new Set(all.map(([v, p]) => `${v}:${p}`));
let near = 0;
for (const [vid, pid, k] of all) {
  if (!INSTALL.has(k.status)) continue;
  for (let d = 0; d < 4; d++) for (let x = 0; x < 16; x++) {
    const p = (pid & ~(15 << (4 * d))) | (x << (4 * d));
    if (listed.has(`${vid}:${p}`)) continue;
    near++;
    ok(!offered(vid, p), `${h(vid)}:${h(p)} is one digit off ${k.name} ${h(pid)}, but gets ${offered(vid, p)}`);
  }
}
say(`${near} USB IDs one digit off a keyboard with an install: none is offered one`);

// 2. The right maker, a product nobody listed (also when it calls itself like a listed one)
for (const vid of new Set(all.map(([v]) => v))) for (const p of [0xfffd, 0x7a7a, 0x0b0b]) {
  if (listed.has(`${vid}:${p}`)) continue;
  for (const name of ["", "MAD68 HE", "Attack Shark X68 HE", "Hall Effect Keyboard"]) ok(!offered(vid, p, name), `${h(vid)}:${h(p)} "${name}": ${offered(vid, p, name)}`);
}
say("an unknown product of every listed maker: no install, whatever it calls itself");

// 3. One shared RongYuan ID, every model that can be behind it
const board = (id) => ryPlatform(id)?.at32;
let no = 0, yes = 0;
for (const id of [...RY_PLATFORM_IDS, ...RY_MODELS.map((m) => m[0]), 1, 9997, 60000, 65535]) for (const pid of [0x5030, 0x5029, 0x502d]) {
  const got = offered(0x3151, pid, "Gaming Keyboard", { devId: id }).includes("way"), v = ryVerdict(id);
  ok(got === !!board(id) && (v.casefree || v.oneWay || v.importable) === !!board(id), `3151:${h(pid)} model ${id} (${ryPlatform(id)?.chip || "not on any list"}): way ${got}, install box ${v.casefree || v.oneWay}`);
  if (board(id)) yes++; else no++;
}
ok(waysFor({ vid: 0x3151, pid: 0x5030, devId: 60000 }).every((w) => w.kind !== "known"), "3151:5030 that answers a model number nobody has listed");
say(`3151:5030 / 5029 / 502D: ${no / 3} other models behind the same ID get nothing, ${yes / 3} Artery Hall effect ones get their way`);

// 4. Listed brand and chip, but no Hall effect sensors
const dev = JSON.parse(readFileSync(new URL("../../research/ry5088_devices.json", import.meta.url), "utf8")).devices;
const mech = dev.filter((d) => /_machine|optic/i.test(d.name) && d.platform === "ry5088").map((d) => d.dev_id);
ok(mech.length >= 3 && mech.every((id) => RY_NOT_HALL.has(id)), `mechanical boards in RongYuan's list are all known as such (${mech})`);
for (const id of RY_NOT_HALL) {
  const v = ryVerdict(id, { stock: { bytes: 1, boot: { vid: 0x3151, pid: 0x502a } } });
  ok(v.refuse && !v.casefree && !v.oneWay && /not Hall effect/.test(v.why), `model ${id} (not Hall effect${ryModel(id)?.cloud ? ", stock on RongYuan's server" : ""}): refused even with a stock copy: ${v.why}`);
  ok(waysFor({ vid: 0x3151, pid: 0x5030, devId: id }).every((w) => w.kind === "never" || w.kind === "settings"), `model ${id}: the wizard says no`);
}
for (const [v, p, who] of [[0x3151, 0x5033, "GVSTONE GV10M-8K"], [0x39ab, 0x9005, "NYX60 (optical)"], [0x3434, 0x0123, "a mechanical Keychron"], [0x046a, 0x0011, "a Cherry office keyboard"], [0x0c45, 0x652f, "a Sonix office keyboard"], [0x1b1c, 0x1b2d, "a mechanical Corsair"], [0x046d, 0xc339, "a mechanical Logitech"]])
  ok(!offered(v, p, who), `${who} ${h(v)}:${h(p)}: ${offered(v, p, who)}`);
say(`${RY_NOT_HALL.size} RongYuan boards without Hall sensors, and office or mechanical keyboards of listed brands: no install`);

// 5. Mice and receivers
const mice = dev.filter((d) => /mouse|Ms/.test(d.platform));
ok(mice.length > 30, `${mice.length} RongYuan mice in the research list`);
for (const m of mice) {
  ok(identify(m.vid, m.pid) === null, `${m.company} ${m.displayName} ${h(m.vid)}:${h(m.pid)} is a mouse, not "${identify(m.vid, m.pid)?.name}"`);
  ok(!board(m.dev_id) && !offered(0x3151, 0x5030, "", { devId: m.dev_id }).includes("way"), `mouse model number ${m.dev_id}: nothing`);
}
for (const [v, p, name] of [[0x3151, 0x5038, "2.4G Wireless"], [0x3151, 0x5039, "8K-DGKB"], [0x372e, 0x1000, ""], [0x0c45, 0xfefe, ""], [0x0416, 0xe324, ""],
  [0x373b, 0x1234, "VXE Mouse 1K Dongle"], [0x38ee, 0x0123, "Akko Gaming Mouse"], [0x379a, 0x0200, "HATOR 2.4G Receiver"], [0x374a, 0xa301, "VK Wireless Dongle"], [0x39ab, 0x9100, "Attack Shark mouse"], [0x3151, 0x4999, "Wireless Receiver"]]) {
  ok(notKeyboard(v, p, name) && identify(v, p, name) === null, `${h(v)}:${h(p)} "${name}" must not be taken for a keyboard`);
  ok(!offered(v, p, name), `${h(v)}:${h(p)} "${name}": ${offered(v, p, name)}`);
}
ok(identify(0x373b, 0x105c, "MAD68 dongle test")?.status === "ready" && identify(0x3151, 0x5030, "Wireless receiver keyboard")?.casefree, "a keyboard known by its exact ID stays one, whatever it calls itself");
say(`${mice.length} mice and the receivers are not taken for keyboards`);

// 6. The other way round: every Hall effect Artery board in RongYuan's registry is known by its USB ID
const LEFT_OUT = new Set(["3151:502C", "3151:9016", "38EE:0016", "39AB:9005", "391D:2017", "391D:2023"]);   // why: see app/devices.mjs
for (const r of RY_REGISTRY_ROWS) {
  if (r[2] !== "ry5088") continue;
  const id = `${h(r[8])}:${h(r[9])}`, k = identify(r[8], r[9]);
  ok(LEFT_OUT.has(id) ? !(k?.casefree || k?.ryCheck) : k?.status === "casefree" && (k.casefree || k.ryCheck), `${r[4]} ${r[5]} (model ${r[0]}) ${id}: ${k?.status || "not listed"}`);
  if (r[8] !== 0x3151) ok(RY_OWN_VIDS.includes(r[8]), `${id}: a stock copy may name this maker's update mode`);
}
say("every Artery board in RongYuan's registry is known by its USB ID, but for the ones left out on purpose");

console.log(`${n} checks${fails ? `, ${fails} FAILED` : ", all ok"}`);
process.exit(fails ? 1 : 0);
