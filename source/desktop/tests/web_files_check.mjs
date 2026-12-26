// The packed pages are whole (2.25.1): every script and module that
// web/index.html loads, directly or through another module, is in web/, and
// so is every firmware file the pages name. 2.24.0 and 2.25.0 went out
// without app/stockcfg/, so the page never started and no keyboard was found.
// build-web.sh runs this after copying; a missing file stops the build.
// 3.0 looks harder: style sheets (@import, url()), new URL("./x"), fetch("./x"),
// firmware named in lists (.json), every module and style sheet of app/ is in
// web/ and the same as in app/ (one that is loaded by a made-up name can't be
// followed), and every file desktop/main.js needs is packed (package.json).
//   node tests/web_files_check.mjs [web folder, default ../web] [app folder, default ../../app if there]
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const web = resolve(process.argv[2] || join(here, "../web"));
const app = process.argv[3] ? resolve(process.argv[3]) : join(here, "../../app");
const isFile = (p) => existsSync(p) && statSync(p).isFile();
const missing = [], seen = new Set(), queue = [join(web, "index.html")];
while (queue.length) {
  const file = queue.pop();
  if (seen.has(file)) continue;
  seen.add(file);
  if (!isFile(file)) { missing.push(relative(web, file)); continue; }
  const text = readFileSync(file, "utf8");
  // import ... from "./x", export ... from "./x", import "./x", import("./x")
  const refs = [...text.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)["'](\.{1,2}\/[^"']+)["']/g)].map((m) => join(dirname(file), m[1]));
  if (file.endsWith(".html"))
    for (const m of text.matchAll(/<(?:script|link|img)\b[^>]*?\b(?:src|href)="([^":#?]+)"/g)) refs.push(join(dirname(file), m[1]));
  // new URL("./x", import.meta.url), fetch("./x"); and in style sheets @import and url()
  for (const m of text.matchAll(/(?:\bnew URL\(|\bfetch\()\s*["'](\.{1,2}\/[\w./+-]+\.\w+)["']/g)) refs.push(join(dirname(file), m[1]));
  if (/\.(css|html)$/.test(file)) for (const m of text.matchAll(/(?:@import\s+(?:url\()?|\burl\()\s*["']?((?!data:|https?:|blob:|#|\$)[\w./+-]+\.\w+)/g)) refs.push(join(dirname(file), m[1]));
  if (file.endsWith(".html")) for (const m of text.matchAll(/["'`]((?:\.\/)?[\w/-]+\.css)["'`]/g)) refs.push(join(dirname(file), m[1]));
  // firmware files named in full
  for (const m of text.matchAll(/["'`](firmware\/[\w./+-]+\.(?:bin|json))["'`]/g)) refs.push(join(web, m[1]));
  for (const r of refs) (/\.(?:mjs|js|html|css)$/.test(r) ? queue.push(r) : isFile(r) || missing.push(`${relative(web, r)} (named in ${relative(web, file)})`));
}
// Lists of firmware (firmware/any/index.json and the like): each file they name is there
const walk = (d) => (existsSync(d) ? readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)])) : []);
for (const f of walk(join(web, "firmware")).filter((x) => x.endsWith(".json")))
  for (const m of readFileSync(f, "utf8").matchAll(/"([\w./+-]+\.bin)"/g)) if (![dirname(f), web, join(web, "firmware")].some((d) => isFile(join(d, m[1])))) missing.push(`${m[1]} (named in ${relative(web, f)})`);
// Every module and style sheet of the app made it, unchanged
let same = 0;
if (existsSync(app)) for (const f of walk(app)) {
  const r = relative(app, f);
  if (!/\.(mjs|css)$/.test(r) || /^(tests|firmware)[\\/]/.test(r)) continue;
  if (!isFile(join(web, r))) missing.push(`${r} (in app/, not copied)`);
  else if (!readFileSync(f).equals(readFileSync(join(web, r)))) missing.push(`${r} (an older copy: run build-web.sh)`);
  else same++;
}
// The program's own files: every ./x that main.js and what it loads need is packed
const pkg = join(here, "../package.json");
if (existsSync(pkg)) {
  const packed = JSON.parse(readFileSync(pkg, "utf8")).build.files, todo = ["main.js", "preload.js"], done = new Set();
  while (todo.length) {
    const f = todo.pop();
    if (done.has(f)) continue;
    done.add(f);
    if (!packed.includes(f)) missing.push(`${f} (not in package.json "files")`);
    if (!isFile(join(here, "..", f))) { missing.push(`${f} (desktop/)`); continue; }
    const text = readFileSync(join(here, "..", f), "utf8");
    for (const m of text.matchAll(/require\("\.\/([\w-]+)(?:\.js)?"\)|join\(__dirname, "([\w-]+\.js)"\)/g)) todo.push(m[2] || m[1] + ".js");
  }
  if (done.size < 10) missing.push(`only ${done.size} program files found from main.js: this check no longer follows them`);
}
if (seen.size < 20) missing.push(`only ${seen.size} scripts found from index.html: this check no longer follows the imports`);
if (missing.length) {
  console.error("FAIL the packed pages miss:\n  " + [...new Set(missing)].join("\n  "));
  process.exit(1);
}
console.log(`ok   ${seen.size} page scripts and every file they name are in ${relative(process.cwd(), web) || "."}${same ? `, ${same} app files all copied` : ""}`);
