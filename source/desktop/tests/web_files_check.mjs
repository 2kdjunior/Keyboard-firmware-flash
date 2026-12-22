// The packed pages are whole (2.25.1): every script and module that
// web/index.html loads, directly or through another module, is in web/, and
// so is every firmware file the pages name. 2.24.0 and 2.25.0 went out
// without app/stockcfg/, so the page never started and no keyboard was found.
// build-web.sh runs this after copying; a missing file stops the build.
//   node tests/web_files_check.mjs [folder, default ../web]
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const web = resolve(process.argv[2] || join(dirname(fileURLToPath(import.meta.url)), "../web"));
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
  // firmware files named in full
  for (const m of text.matchAll(/["'`](firmware\/[\w./+-]+\.(?:bin|json))["'`]/g)) refs.push(join(web, m[1]));
  for (const r of refs) (/\.(?:mjs|js|html)$/.test(r) ? queue.push(r) : isFile(r) || missing.push(`${relative(web, r)} (named in ${relative(web, file)})`));
}
if (seen.size < 20) missing.push(`only ${seen.size} scripts found from index.html: this check no longer follows the imports`);
if (missing.length) {
  console.error("FAIL the packed pages miss:\n  " + [...new Set(missing)].join("\n  "));
  process.exit(1);
}
console.log(`ok   ${seen.size} page scripts and every file they name are in ${relative(process.cwd(), web) || "."}`);
