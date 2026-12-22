// Checks tools/he_coverage.csv (the master list of Hall effect keyboards,
// docs/COVERAGE.md) against the program's own catalogue (app/devices.mjs).
//
//   node app/tests/he_coverage_check.mjs           check only
//   node app/tests/he_coverage_check.mjs --write   also refill the "catalogue" column
//
// Status letters:
//   A  case-free beta in Soul HE (catalogue: ready, family, casefree, romdfu, beta)
//   B  open the case once (catalogue: recovery, or casefree when the user has the maker's file)
//   C  a Soul build exists for the chip but the route is research only
//   D  no route yet (or impossible)
// Hard failures: an A row whose USB IDs the program does not offer as A, a B
// row the catalogue calls "no", bad letters, unknown "owed" words, duplicates.
// Shared IDs (one VID:PID on several chips, decided by model number at
// install time) only warn.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { identify } from "../devices.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const CSV = join(here, "..", "..", "tools", "he_coverage.csv");
const write = process.argv.includes("--write");

const A_CLASS = new Set(["ready", "family", "casefree", "romdfu", "beta"]);
const B_CLASS = new Set(["recovery", "casefree"]);
const OWED = ["nothing", "hardware test", "hardware check", "stock file", "usb capture", "chip photo", "port", "impossible: "];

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
for (const need of ["status", "brand", "model", "usb", "chip", "platform", "owed", "next_step", "catalogue", "source"])
  if (!(need in col)) throw new Error(`he_coverage.csv: no column ${need}`);

let fail = 0, warn = 0;
const bad = (m) => { fail++; console.log("FAIL", m); };
const note = (m) => { warn++; if (process.argv.includes("-v")) console.log("warn", m); };
const seen = new Set();
const count = { A: 0, B: 0, C: 0, D: 0 };
const brands = new Set();

for (const r of body) {
  const g = (k) => r[col[k]] ?? "";
  const who = `${g("brand")} ${g("model")}`;
  const st = g("status");
  if (!(st in count)) { bad(`${who}: status "${st}" is not A/B/C/D`); continue; }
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

  if (st === "A") {
    if (!ids.length) bad(`${who}: an A row needs its USB ID`);
    else if (!cat.some((c) => A_CLASS.has(c))) bad(`${who}: marked A but the program lists ${g("usb")} as ${cat.join("/")}`);
  } else if (st === "B") {
    if (cat.includes("no")) bad(`${who}: marked B but the program says "no" for ${g("usb")}`);
    else if (ids.length && !cat.some((c) => B_CLASS.has(c))) note(`${who}: marked B, program lists ${cat.join("/")}`);
  } else {
    if (cat.some((c) => A_CLASS.has(c))) note(`${who}: marked ${st} but shares a USB ID the program offers (${cat.join("/")}): model number decides`);
  }
}

if (write) {
  writeFileSync(CSV, [head, ...body].map((r) => r.map((c) => esc(c ?? "")).join(",")).join("\n") + "\n");
  console.log("catalogue column refilled");
}
console.log(`he_coverage: ${body.length} models, ${brands.size} brands; A ${count.A}, B ${count.B}, C ${count.C}, D ${count.D}; ${warn} shared-ID notes (-v shows them)`);
if (body.length < 250 || brands.size < 50) bad("fewer than 250 models or 50 brands");
if (fail) { console.log(`${fail} problem(s)`); process.exit(1); }
console.log("all ok");
