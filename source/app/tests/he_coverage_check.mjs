// Checks tools/he_coverage.csv (the master list of Hall effect keyboards)
// against the program (app/devices.mjs), the search list (app/kblist.mjs), the
// page (docs/COVERAGE.md) and, once it is there, app/route.mjs.
//
//   node app/tests/he_coverage_check.mjs           check only
//   node app/tests/he_coverage_check.mjs --write   also refill the "catalogue" column
//
// Letters and ways: A known (case shut), B open (the case, once), L learn (watch
// the maker's updater), S settings (nothing installed), X never.
// Shared IDs (one VID:PID on several chips, decided by model number at install
// time) only warn.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { identify } from "../devices.mjs";
import { allKeyboards, findKeyboards, countKeyboards } from "../kblist.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const CSV = join(here, "..", "..", "tools", "he_coverage.csv");
const PY = join(here, "..", "..", "tools", "he_coverage.py");
const write = process.argv.includes("--write");

const LETTER = { known: "A", open: "B", learn: "L", settings: "S", never: "X" };
const A_CLASS = new Set(["ready", "family", "casefree", "romdfu", "beta"]);
const B_CLASS = new Set(["recovery", "casefree", "opencase"]);
const NEEDS = { known: ["", "stock file", "stock copy or one-way"], open: ["case"], learn: ["maker's updater"], settings: [""], never: [""] };
const OWED = ["nothing", "hardware test", "hardware check", "stock file", "usb capture", "recording", "chip photo", "port", "impossible: "];
// The only keyboards Soul has really run on. Nobody else may be marked real.
const REAL = new Set(["MadLions MAD68 HE Limited", "MadLions MAD Light 60 HE", "Attack Shark X68 HE"]);

function parse(text) {
  const out = [];
  for (const line of text.split("\n")) {
    if (!line) continue;
    const cells = [];
    let cur = "", q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (q) {
        if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c;
      } else if (c === '"') q = true;
      else if (c === ",") { cells.push(cur); cur = ""; } else cur += c;
    }
    cells.push(cur);
    out.push(cells);
  }
  return out;
}
const esc = (v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

const [head, ...body] = parse(readFileSync(CSV, "utf8"));
const col = Object.fromEntries(head.map((h, i) => [h, i]));
for (const need of ["status", "way", "tested", "needs", "brand", "model", "usb", "chip", "platform", "owed", "next_step", "catalogue", "source"])
  if (!(need in col)) throw new Error(`he_coverage.csv: no column ${need}`);

let fail = 0, warn = 0;
const bad = (m) => { fail++; console.log("FAIL", m); };
const note = (m) => { warn++; if (process.argv.includes("-v")) console.log("warn", m); };
const seen = new Set();
const count = { A: 0, B: 0, L: 0, S: 0, X: 0 };
const brands = new Set();
const listed = new Map(allKeyboards().map((k) => [`${k.brand}|${k.model}`, k]));
const routeFile = join(here, "..", "route.mjs");
const route = existsSync(routeFile) ? await import("../route.mjs") : null;

for (const r of body) {
  const g = (k) => r[col[k]] ?? "";
  const who = `${g("brand")} ${g("model")}`;
  const st = g("status"), way = g("way"), tested = g("tested"), needs = g("needs");
  if (!(way in LETTER)) { bad(`${who}: way "${way}" is not ${Object.keys(LETTER).join(" / ")}`); continue; }
  if (st !== LETTER[way]) { bad(`${who}: letter ${st} does not go with way ${way}`); continue; }
  if (!["real", "pretend"].includes(tested)) bad(`${who}: tested "${tested}" is not real / pretend`);
  if (tested === "real" && !REAL.has(who)) bad(`${who}: marked real, but Soul has not run on one`);
  if (!NEEDS[way].includes(needs)) bad(`${who}: needs "${needs}" does not go with way ${way}`);
  count[st]++;
  brands.add(g("brand"));
  if (!g("brand") || !g("model")) bad(`row without brand or model: ${r.join(",")}`);
  const key = `${g("brand")}|${g("model")}`.toLowerCase();
  if (seen.has(key)) bad(`${who}: listed twice`);
  seen.add(key);
  if (!OWED.some((o) => (o.endsWith(": ") ? g("owed").startsWith(o) : g("owed") === o))) bad(`${who}: owed "${g("owed")}" is not one of ${OWED.join(" / ")}`);
  if (!g("source")) bad(`${who}: no source`);

  const ids = g("usb").split(/\s+/).filter((x) => /^[0-9A-F]{4}:[0-9A-F]{4}$/i.test(x));
  const cat = [...new Set(ids.map((id) => {
    const [v, p] = id.split(":").map((x) => parseInt(x, 16));
    return identify(v, p)?.status || "unlisted";
  }))];
  r[col.catalogue] = cat.join(" ");

  const rowsOf = ids.map((id) => identify(...id.split(":").map((x) => parseInt(x, 16)))).filter(Boolean);
  const ry = /RY5088/.test(g("chip"));
  const maker = ids.length && ids.every((id) => !/^3151:/i.test(id));   // the ID belongs to this keyboard alone
  if (way === "known") {
    if (!ids.length) bad(`${who}: a known row needs its USB ID`);
    else if (!cat.some((c) => A_CLASS.has(c))) bad(`${who}: marked known but the program lists ${g("usb")} as ${cat.join("/")}`);
    const file = rowsOf.some((k) => A_CLASS.has(k.status) && (k.w669 || k.sonix || k.sparklink || (k.status === "family" && k.brand)));
    if (file !== (needs === "stock file")) bad(`${who}: needs "${needs}", but the program ${file ? "asks" : "does not ask"} for the maker's file`);
    if (ry && !needs && !/server/.test(g("note"))) bad(`${who}: a RongYuan board with no stock on the server needs a copy, or the one-way tick`);
  } else if (way === "open") {
    if (cat.includes("no")) bad(`${who}: marked open but the program says "no" for ${g("usb")}`);
    if (!ry && !cat.some((c) => B_CLASS.has(c))) bad(`${who}: marked open but the program lists ${cat.join("/") || "no USB ID"}`);
    if (ry && ids.some((id) => /^3151:/i.test(id))) bad(`${who}: an RY5088 board on RongYuan's own ID can go case shut`);
  } else if (way === "learn") {
    if (maker && cat.includes("no")) bad(`${who}: marked learn but the program says "no" for ${g("usb")}`);
  } else if (way === "settings") {
    if (ids.length ? !rowsOf.some((k) => k.stockcfg) : !/^RongYuan/.test(g("platform"))) bad(`${who}: marked settings, but no settings driver answers for ${g("usb") || g("platform")}`);
  } else {
    if (!/^impossible: |^port$/.test(g("owed"))) bad(`${who}: marked never without a reason ("${g("owed")}")`);
    if (maker && cat.some((c) => A_CLASS.has(c))) bad(`${who}: marked never but the program offers ${g("usb")} as ${cat.join("/")}`);
  }
  if (rowsOf.some((k) => k.vid === 0x1532 && k.status !== "no")) bad(`${who}: the program must list every Razer keyboard as "no"`);
  if (ids.some((id) => /^1532:/.test(id)) !== (g("brand") === "Razer") || (g("brand") === "Razer" && way !== "never")) bad(`${who}: Razer keyboards are never sent anything`);
  if (!["known", "open"].includes(way) && cat.some((c) => A_CLASS.has(c))) note(`${who}: ${way}, but shares a USB ID the program offers (${cat.join("/")}): model number decides`);

  // The list people search says the same
  const k = listed.get(`${g("brand")}|${g("model").replace(/\s*\[guess\]|\s*\(model code\)/g, "").trim()}`);
  if (!k) bad(`${who}: not in app/kblist.mjs (run python3 tools/he_coverage.py)`);
  else if (k.way !== way || k.tested !== tested) bad(`${who}: app/kblist.mjs says ${k.way}/${k.tested}, the CSV ${way}/${tested}`);
  // ... and so does the ladder in the wizard: this way is on it, and nothing better when we say it can't
  if (route && maker) {
    const ladders = ids.map((id) => route.waysFor({ vid: parseInt(id.slice(0, 4), 16), pid: parseInt(id.slice(5), 16), chip: g("chip"), owed: g("owed"), name: who }));
    const has = (kind) => ladders.some((l) => l.some((w) => w.kind === kind && (w.go || kind === "never")));
    if (!has(way)) bad(`${who}: ${way} here, but app/route.mjs gives ${[...new Set(ladders.map((l) => route.bestWay(l).kind))].join("/")}`);
    else if (["settings", "never"].includes(way) && ["known", "learn", "open"].some(has)) bad(`${who}: ${way} here, but app/route.mjs offers an install`);
  }
}

// What an owner really gets: every row with a USB ID through the program's own
// detection and ladder, with nothing from the CSV handed over. A RongYuan ID is
// shared, so there the model number the keyboard answers with decides: the ones
// named in the row's note, or else the models RongYuan's registry has on that ID.
if (route) {
  const { RY_REGISTRY_ROWS } = await import("../stockcfg/ry_registry.mjs");
  const { RY_OWN_VIDS } = await import("../casefree.mjs");
  const { KEYBOARDS, OTHER_BOARDS } = await import("../devices.mjs");
  const { ryPlatform } = await import("../ry_platforms.mjs");
  const onRecord = new Set(RY_REGISTRY_ROWS.map((r) => r[0]));
  const hex = (v) => v.toString(16).toUpperCase().padStart(4, "0");
  const models = new Map();
  for (const r of RY_REGISTRY_ROWS) { const id = `${hex(r[8])}:${hex(r[9])}`; models.set(id, [...(models.get(id) || []), r[0]]); }
  const inList = new Set();
  let walked = 0;
  for (const r of body) {
    const g = (k) => r[col[k]] ?? "", who = `${g("brand")} ${g("model")}`, way = g("way");
    const named = (/RongYuan model ([\d ]+)/.exec(g("note"))?.[1].trim().split(/\s+/) || []).map(Number);
    for (const id of g("usb").toUpperCase().split(/\s+/).filter((x) => /^[0-9A-F]{4}:[0-9A-F]{4}$/.test(x))) {
      walked++; inList.add(id);
      const [vid, pid] = id.split(":").map((x) => parseInt(x, 16));
      const get = (devId) => {
        const w = route.waysFor({ vid, pid, name: who, ...(devId ? { devId } : {}) }), b = route.bestWay(w);
        return { best: b.go ? b.kind : "never", all: w.filter((x) => x.go).map((x) => x.kind) };
      };
      const here = models.get(id) || [], ask = named.filter((n) => here.includes(n) || (!onRecord.has(n) && ryPlatform(n)));
      if (named.length && !ask.length) bad(`${who}: none of the RongYuan models ${named.join(" ")} is on ${id}`);
      const got = (ask.length ? ask : here.length ? here : [0]).map(get);
      // A model with a USB ID of RongYuan's and one of its own: the second is only "open" until there is a copy
      const want = way === "known" && RY_OWN_VIDS.includes(vid) && /^3151:/m.test(g("usb").replace(/\s+/g, "\n")) ? "open" : way;
      // "Open" may come second, after a try with the case shut
      const same = (o) => o.best === want || (want === "open" && o.best === "learn" && o.all.includes("open"));
      if (!(ask.length ? got.every(same) : got.some(same))) bad(`${who}: ${want} here, but with ${id} plugged in the program offers ${[...new Set(got.map((o) => o.best))].join(" / ")}`);
    }
  }
  // ... and back: a keyboard the program offers an install for is on the list. 5027 and 5028
  // are RongYuan's own IDs with no model on record: the model number decides there.
  const spare = new Set(["3151:5027", "3151:5028"]);
  const offered = [...KEYBOARDS.map((k) => ({ ...k, pids: [k.pid] })), ...OTHER_BOARDS.filter((b) => b.pids && !b.updater)];
  for (const k of offered) if (A_CLASS.has(k.status) || B_CLASS.has(k.status))
    for (const p of k.pids) { const id = `${hex(k.vid)}:${hex(p)}`; if (!inList.has(id) && !spare.has(id)) bad(`${id} (${k.name}) is offered an install, but no row of the CSV has it`); }
  console.log(`walked ${walked} USB IDs of ${body.filter((r) => /[0-9A-F]{4}:[0-9A-F]{4}/i.test(r[col.usb])).length} rows through detection and route`);
}

// Search: what people type
const top = (q) => findKeyboards(q)[0];
const ok = (c, m) => { if (!c) bad(m); };
ok(listed.size === body.length, `app/kblist.mjs has ${listed.size} keyboards, the CSV ${body.length}`);
ok(top("mad68 he limited")?.tested === "real" && top("MAD 68 HE Limited")?.model === "MAD68 HE Limited", "search: MAD68 HE Limited, with and without the space");
ok(top("fun60 ultra")?.way === "known" && top("monsgeek fun60ultra")?.brand === "MonsGeek", "search: FUN60 Ultra by model, and by brand and model");
ok(top("60he v2")?.way === "never" && /signed/.test(top("60he v2").verdict), "search: Wooting 60HE v2, with the reason");
ok(findKeyboards("wooting").every((k) => k.brand === "Wooting") && findKeyboards("wooting").length > 5, "search: a brand gives its keyboards");
ok(!findKeyboards("").length && !findKeyboards("  ").length && !findKeyboards("zzqqx").length, "search: nothing for nothing");
ok(findKeyboards("a", 5).length === 5, "search: the limit holds");
for (const k of allKeyboards()) {
  if (/[\u2014\u2013;]/.test(k.verdict) || k.verdict.length > 260) bad(`${k.brand} ${k.model}: verdict is not plain: ${k.verdict}`);
  if (k.way !== "never" && k.tested === "pretend" && !k.verdict.endsWith("Not tried on a real one yet.")) bad(`${k.brand} ${k.model}: must say it was not tried on a real one`);
}
const n = countKeyboards();
ok(n.known === count.A && n.open === count.B && n.learn === count.L && n.settings === count.S && n.never === count.X, "countKeyboards() agrees with the CSV");

if (write) {
  writeFileSync(CSV, [head, ...body].map((r) => r.map((c) => esc(c ?? "")).join(",")).join("\n") + "\n");
  console.log("catalogue column refilled");
}
// The page and the list are made from this CSV
const py = spawnSync("python3", ["-I", PY, "--check"], { encoding: "utf8" });
if (py.status !== 0) bad(`tools/he_coverage.py --check: ${(py.stdout + py.stderr).trim()}`);
console.log(`he_coverage: ${body.length} models, ${brands.size} brands; A ${count.A}, B ${count.B}, L ${count.L}, S ${count.S}, X ${count.X}; ${warn} shared-ID notes (-v shows them)${route ? "" : "; app/route.mjs not here yet, not compared"}`);
if (body.length < 680 || brands.size < 170) bad("the list got shorter: fewer than 680 models or 170 brands");
if (fail) { console.log(`${fail} problem(s)`); process.exit(1); }
console.log("all ok");
