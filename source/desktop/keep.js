// Two things a keyboard's owner can't do without (3.0, plain Node but for what
// is handed in): the copies of a stock firmware, really on the disk, and a PC
// that stays awake and a program that stays open while a keyboard is written.
const fs = require("node:fs"), path = require("node:path");

// The Documents folder, or the next best place when Windows has none (moved,
// on a drive that is gone, OneDrive off): never a crash, never no copy
function docsOf(app) {
  for (const get of [() => app.getPath("documents"), () => path.join(app.getPath("home"), "Documents"), () => app.getPath("userData")])
    try { const p = get(); if (p) { fs.mkdirSync(path.join(p, "Soul HE"), { recursive: true }); return p; } } catch { /* the next one */ }
  return app.getPath("userData");
}

// Writes a copy and reads it back; an older, different file with that name
// stays (it may be the only copy of another keyboard). Gives the file's path.
function keepFile(folder, name, bytes, { replace = false } = {}) {
  const want = Buffer.from(bytes), ext = path.extname(name), stem = name.slice(0, name.length - ext.length);
  const same = (f) => { try { return fs.readFileSync(f).equals(want); } catch { return false; } };
  fs.mkdirSync(folder, { recursive: true });
  let file = path.join(folder, name);
  for (let i = 2; !replace && fs.existsSync(file); i++) { if (same(file)) return file; file = path.join(folder, `${stem}-${i}${ext}`); }
  const part = `${file}.part`;
  const fd = fs.openSync(part, "w");
  try { fs.writeSync(fd, want, 0, want.length, 0); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  if (!same(part)) { fs.rmSync(part, { force: true }); throw new Error("The file did not come back right from the disk."); }
  fs.renameSync(part, file);
  return file;
}

// on(true) while a box in the page writes to a keyboard (app/safewrite.mjs)
function createWriting({ powerSaveBlocker, ask }) {
  let id = null, sure = false;
  return {
    get on() { return id !== null; },
    set(v) {
      if (v && id === null) id = powerSaveBlocker.start("prevent-app-suspension");
      if (!v) { if (id !== null) powerSaveBlocker.stop(id); id = null; sure = false; }
    },
    // May the page go away now? Asked once. pageSaysNo: the page itself holds
    // on; it knows first that a write began, its word above comes a moment later
    mayLeave(pageSaysNo = false) { if ((id === null && !pageSaysNo) || sure) return true; sure = ask() === true; return sure; },
  };
}
module.exports = { docsOf, keepFile, createWriting };
