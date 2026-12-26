// The program's own log and "Save a report". The log is a small text file in
// the program's data folder: start-up time, errors, pages that crashed. It
// stays on this PC. A report is one text file in Documents\Soul HE\reports
// with the version, the keyboards seen, and the last lines of that log, with
// the user's name, folders and PC name taken out.
const path = require("node:path");
const nodeFs = require("node:fs");
const os = require("node:os");

const MAX = 256 * 1024;

// Takes out what names a person or their PC: their folder (either slash, any
// case, plain or in a file:// address), their user name and the PC's name
function scrubber({ home = os.homedir(), user = null, host = os.hostname(), more = [] } = {}) {
  if (user == null) try { user = os.userInfo().username; } catch { user = ""; }
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const anySlash = (p) => { const parts = p.split(/[\\/]+/).filter(Boolean); return parts.length > 1 ? parts.map((x) => `(?:${esc(x)}|${esc(encodeURIComponent(x))})`).join("[\\\\/]+") : null; };
  const rules = [[anySlash(home), "<home>"], ...more.filter(Boolean).map((p) => [anySlash(p), "<folder>"])];
  for (const [name, as] of [[user, "<user>"], [host, "<pc>"]]) if (name && name.length > 2) rules.push([`(?<![\\w-])${esc(name)}(?![\\w-])`, as]);
  const list = rules.filter(([r]) => r).map(([r, as]) => [new RegExp(r, "gi"), as]);
  // any other user's folder too
  list.push([/([a-z]:[\\/]+users[\\/]+|\/home\/)[^\\/\s"')]+/gi, "$1<user>"]);
  return (text) => list.reduce((t, [r, as]) => t.replace(r, as), String(text));
}

function createLog({ dir, fs = nodeFs, scrub = scrubber() }) {
  const file = path.join(dir, "soul-he.log");
  let ok = true;
  try {
    fs.mkdirSync(dir, { recursive: true });
    if (fs.existsSync(file) && fs.statSync(file).size > MAX) fs.renameSync(file, file + ".old");
  } catch { ok = false; }
  const seen = new Map();
  // The same line over and over (a page error in a loop) is written 5 times
  const write = (what, text) => {
    const line = `${what}: ${scrub(text instanceof Error ? text.stack || text.message : text)}`.replace(/\r?\n/g, "\n    ").slice(0, 4000);
    const n = (seen.get(line) || 0) + 1;
    if (seen.size > 500) seen.clear();
    seen.set(line, n);
    if (n > 5 || !ok) return;
    try { fs.appendFileSync(file, `${new Date().toISOString()} ${line}${n === 5 ? " (and again; not written any more)" : ""}\n`); } catch { ok = false; }
  };
  const tail = (lines = 200) => {
    let t = "";
    for (const f of [file + ".old", file]) try { t += fs.readFileSync(f, "utf8"); } catch { /* none yet */ }
    return t.split("\n").slice(-lines - 1).join("\n");
  };
  return { write, tail, file };
}

// devices: from the page: [{ vendorId, productId, productName, collections }]
function reportText({ version, versions = process.versions, devices = [], usb = [], log = "", notes = "", now = new Date(), scrub = scrubber() }) {
  const hex = (n) => Number(n || 0).toString(16).toUpperCase().padStart(4, "0");
  const by = new Map();
  for (const d of devices.slice(0, 200)) {
    const k = `${hex(d.vendorId)}:${hex(d.productId)} ${String(d.productName || "").slice(0, 80)}`;
    const parts = (d.collections || []).map((c) => `${hex(c.usagePage)}/${hex(c.usage)}`);
    by.set(k, [...(by.get(k) || []), ...parts]);
  }
  const L = [
    "Soul HE report", "",
    `Program: ${version}`, `Made: ${now.toISOString()}`,
    `System: ${os.type()} ${os.release()} ${os.arch()}, ${Math.round(os.totalmem() / 2 ** 30)} GB memory`,
    `Electron ${versions.electron || "-"}, Chrome ${versions.chrome || "-"}`, "",
    "Keyboards the program can see:", ...([...by].map(([k, p]) => `  ${k}${p.length ? "  parts " + [...new Set(p)].join(" ") : ""}`)),
  ];
  if (!by.size) L.push("  none");
  if (usb.length) L.push("", "Chips in update mode (USB):", ...usb.slice(0, 50).map((d) => `  ${hex(d.vendorId)}:${hex(d.productId)} ${String(d.productName || "").slice(0, 80)}`));
  if (notes) L.push("", "From the page:", String(notes).slice(0, 200000));
  L.push("", "Last lines of the program's log:", log || "  nothing written yet", "", "Names, folders and serial numbers are left out.");
  return scrub(L.join("\n")).replace(/\r?\n/g, "\r\n") + "\r\n";
}

module.exports = { createLog, scrubber, reportText };
