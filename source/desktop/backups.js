// The keyboard's settings, kept by itself in Documents\Soul HE\backups
// (3.0, app/autobackup.mjs says when). Plain JSON files, the same as "Back up
// the whole keyboard" saves. The newest six plain ones and the newest six
// from before an update, reset or restore stay, for each keyboard.
const path = require("node:path");
const nodeFs = require("node:fs");

const KEEP = 6, MOST = 1 << 20;
const NAME = /^[\w-]{1,48}_([0-9a-f]{8})_(\d{4}-\d\d-\d\d_\d{6})_(auto|update|reset|restore|stock)\.json$/;

function tooMany(names, keep = KEEP) {
  const by = new Map();
  for (const n of names) { const m = NAME.exec(n); if (!m) continue; const k = m[1] + (m[3] === "auto"); by.set(k, [...(by.get(k) || []), [m[2], n]]); }
  return [...by.values()].flatMap((l) => l.sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(keep).map((x) => x[1]));
}

function createBackups({ folder, fs = nodeFs }) {
  const list = () => { try { return fs.readdirSync(folder()).filter((n) => NAME.test(n)); } catch { return []; } };
  const at = (name) => { if (!NAME.test(String(name))) throw new Error("not a backup of this program"); return path.join(folder(), name); };
  return {
    list,
    read(name) { return fs.readFileSync(at(name), "utf8"); },
    keep(name, text) {
      const file = at(name);
      if (typeof text !== "string" || text.length > MOST || !Number.isInteger(JSON.parse(text)?.soulhe)) throw new Error("not a backup");
      fs.mkdirSync(folder(), { recursive: true });
      // written whole or not at all: a full disk or a crash leaves the old ones
      try { fs.writeFileSync(file + ".part", text); fs.renameSync(file + ".part", file); }
      catch (e) { try { fs.unlinkSync(file + ".part"); } catch { /* not there */ } throw e; }
      for (const old of tooMany(list())) try { fs.unlinkSync(path.join(folder(), old)); } catch { /* open somewhere: next time */ }
      return file;
    },
  };
}

module.exports = { createBackups, tooMany, NAME };
