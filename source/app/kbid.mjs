// Which keyboard is this? Every Soul keyboard shows up on USB as 1209:0001,
// so the USB IDs can't tell a MAD68 HE from an Attack Shark X68 HE, or two
// MAD68s apart. The firmware can: libhmk's GET_SERIAL (command 14) answers
// the chip's own 96-bit unique ID as 24 hex digits (board_serial(), the same
// text as the USB serial string). Every Soul build has it (Soul 68 HE,
// Soul V1, Soul AT32, Soul Bytech, and the other chip families).
//
// A keyboard's id is "<model>-<chip id>", for example "soul68-3A0021...".
// Firmware that does not answer GET_SERIAL (none known, kept for safety) gets
// "<model>-fp<hash of model, key count and default keymap>": that tells
// models and layouts apart, but not two keyboards of the same model.
// Boards that modelKey now calls soul-<n> were saved as soul68-<chip id>
// (and soul68-fp...). The page looks up only the id identityOf returns, so
// that saved id stays. modelKey still names the key count. A soul-<n> id
// written in between is moved back onto the soul68 id when that keyboard
// connects again.
//
// What this program keeps on the PC for one keyboard is stored under that id
// (keyKey(id, what)); nothing saved for one keyboard is put on another by
// itself.
//
// Data saved before keyboards had ids (migration, see app/README.md):
// - the MadLions settings read before Soul went on carry the MadLions model:
//   they belong to the first Soul keyboard of that model that connects;
// - the whole-chip copy and the no-case-opening install record belong to the
//   first Soul AT32 keyboard that connects (copy) or the first one behind the
//   same maker's updater (install record);
// - Switch by game rules carry nothing about the keyboard: they stay
//   unassigned and each keyboard is asked once whether they are its own.
// No Soul-side settings are on the PC at all: actuation, Key Print, SOCD,
// keymap, lighting and calibration live on the keyboard itself.

export const REGISTRY = "soulhe-keyboards-v1";   // { last, boards: { id: { name, model, via, first, seen } } }
export const kbKey = (id, what) => `soulhe-kb-${id}-${what}`;
export const SERIAL_CMD = 14;                    // libhmk COMMAND_GET_SERIAL

// The chip id as the firmware sent it, or "" when it is no use
export function cleanSerial(s) {
  const t = String(s || "").replace(/\0+$/, "").trim().toUpperCase();
  if (!/^[0-9A-F]{16,32}$/.test(t) || /^0+$/.test(t) || /^F+$/.test(t)) return "";
  return t;
}

// FNV-1a, 32 bits, as 8 hex digits
export function fnv(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}

// The firmware family a keyboard runs (from Soul INFO). INFO byte 20 is 2
// (AT32), 1 (V1, a board block) or 0 (every other Soul build: Soul 68 HE,
// Keychron, Wooting, Nations, HPM, CH32V, and the rest). boardId 5 is Instant.
// Key count tells the 68-key Soul 68 HE build apart from those other families
// when they report a different size. A 68-key board whose INFO is otherwise
// the same still uses "soul68": USB name is not passed in here.
export function modelKey(info = {}) {
  if (info.at32) return "at32";
  if (info.boardId === 5) return "instant";
  if (info.boardBlock) return "v1";
  if (info.numKeys && info.numKeys !== 68) return `soul-${info.numKeys}`;
  return "soul68";
}

// Which key is where: the default keymap's main layer
export function layoutOf(board) { return fnv(`${board.numKeys}|${JSON.stringify(board.defaultKeymap?.[0] || [])}`); }

// Ids already on this PC used "soul68" for every board modelKey now calls
// soul-<n>. Keep that prefix so the saved records still belong to it.
export function savedModel(model) {
  return /^soul-\d+$/.test(String(model || "")) ? "soul68" : model;
}

// { id, via: "chip" | "model", serial }
export function identityOf({ serial, model, layout = "" }) {
  const m = savedModel(model);
  const s = cleanSerial(serial);
  if (s) return { id: `${m}-${s}`, via: "chip", serial: s };
  return { id: `${m}-fp${fnv(`${m}|${layout}`)}`, via: "model", serial: "" };
}

// The end of the chip id, to tell two keyboards of the same name apart
export const shortId = (ident) => (ident.serial ? ident.serial.slice(-4) : "");

// Keys a browser store holds. A stand-in may only have getItem/setItem.
function storeKeys(storage) {
  try {
    if (storage && typeof storage.key === "function" && storage.length != null) {
      const out = [];
      for (let i = 0; i < storage.length; i++) { const k = storage.key(i); if (typeof k === "string") out.push(k); }
      return out;
    }
  } catch { /* no list */ }
  if (storage?.m instanceof Map) return [...storage.m.keys()];
  return [];
}

// The soul-<n> value is what the page last saved under the interim id,
// unless a failed move left that key behind and the page has since saved
// a new soul68 value. Removing the soul68 key (Windows-key lock cleanup,
// a finished blind test) is not a later save. The failed-move note lives
// on the keyboard list, so a full store does not need a new key.
// The interim key is removed only after the kept id holds the value that
// should stay.
function takeKey(storage, from, to, pending) {
  if (!from || from === to) return true;
  let v = null, cur = null;
  try { v = storage.getItem(from); cur = storage.getItem(to); } catch { return false; }
  if (v == null) { if (pending) delete pending[to]; return true; }
  const mark = pending?.[to];
  // A later soul68 save is a value still stored under soul68, different
  // from the value that was there when the interim copy failed.
  if (mark && mark.from === from && cur != null && cur !== mark.kept) {
    try { storage.removeItem(from); } catch { return false; }
    delete pending[to];
    return true;
  }
  try {
    storage.setItem(to, v);
    if (storage.getItem(to) === v) {
      storage.removeItem(from);
      if (pending) delete pending[to];
      return true;
    }
  } catch { /* full: the interim key stays */ }
  if (pending) pending[to] = { from, kept: cur };
  return false;
}

function rewriteJson(storage, key, fn) {
  try {
    const raw = storage.getItem(key);
    if (raw == null) return;
    const next = fn(JSON.parse(raw));
    if (next !== undefined) storage.setItem(key, JSON.stringify(next));
  } catch { /* leave it */ }
}

function swapId(list, from, to) {
  if (!Array.isArray(list) || !list.includes(from)) return list;
  return [...new Set(list.map((id) => (id === from ? to : id)))];
}

// Move one soul-<n> id's PC records onto the soul68 id the page still uses.
function adoptId(storage, o, from, to) {
  if (!from || !to || from === to) return;
  if (o.boards[from] && !o.boards[to]) o.boards[to] = o.boards[from];
  else if (o.boards[from] && o.boards[to] && o.boards[from].first && (!o.boards[to].first || o.boards[from].first < o.boards[to].first))
    o.boards[to] = { ...o.boards[to], first: o.boards[from].first };
  if (!o.boards[to]) o.boards[to] = { first: new Date().toISOString() };
  const pending = o.boards[to].pending && typeof o.boards[to].pending === "object" ? o.boards[to].pending : {};
  o.boards[to].pending = pending;
  delete o.boards[from];
  if (o.last === from) o.last = to;
  const kbFrom = `soulhe-kb-${from}-`, kbTo = `soulhe-kb-${to}-`;
  for (const k of storeKeys(storage)) {
    if (k.startsWith(kbFrom)) takeKey(storage, k, kbTo + k.slice(kbFrom.length), pending);
    else if (k === `soul-blind:${from}`) takeKey(storage, k, `soul-blind:${to}`, pending);
  }
  // Known keys even when the store cannot list itself
  takeKey(storage, kbKey(from, "watch"), kbKey(to, "watch"), pending);
  takeKey(storage, kbKey(from, "winlock-auto"), kbKey(to, "winlock-auto"), pending);
  takeKey(storage, `soul-blind:${from}`, `soul-blind:${to}`, pending);
  if (!Object.keys(pending).length) delete o.boards[to].pending;
  rewriteJson(storage, "soulhe-keep-rate", (v) => swapId(v, from, to));
  rewriteJson(storage, "soulhe-watch-v1-not", (v) => swapId(v, from, to));
  rewriteJson(storage, "soulhe-madlions-settings", (v) => {
    if (!v || typeof v !== "object") return v;
    if (v.kb === from) v.kb = to;
    if (v.not === from) v.not = to;
    return v;
  });
}

// soul-<n>-<chip id> written while the id followed modelKey. Same chip, so
// the same keyboard: put it back on soul68-<chip id>.
function adoptSoulCount(storage, o, ident) {
  if (!ident?.serial || ident.id !== `soul68-${ident.serial}`) return;
  const found = new Set();
  for (const id of Object.keys(o.boards)) {
    if (/^soul-\d+-/.test(id) && id.endsWith(`-${ident.serial}`)) found.add(id);
  }
  for (const k of storeKeys(storage)) {
    const m = /^soulhe-kb-(soul-\d+-[0-9A-F]+)-/.exec(k) || /^soul-blind:(soul-\d+-[0-9A-F]+)$/.exec(k);
    if (m && m[1].endsWith(`-${ident.serial}`)) found.add(m[1]);
  }
  for (const from of found) adoptId(storage, o, from, ident.id);
}

// The keyboards this PC has seen. storage: localStorage or a stand-in.
export function createRegistry(storage) {
  const read = () => {
    try { const o = JSON.parse(storage.getItem(REGISTRY) || "null"); if (o && o.boards) return o; } catch { /* fresh */ }
    return { last: null, boards: {} };
  };
  const write = (o) => { try { storage.setItem(REGISTRY, JSON.stringify(o)); return true; } catch { return false; } };
  return {
    read,
    // A keyboard connected: { previous: { id, name } or null, known, saved }
    remember(ident, name, model) {
      const o = read();
      adoptSoulCount(storage, o, ident);
      const prevId = o.last;
      const previous = prevId && prevId !== ident.id ? { id: prevId, name: o.boards[prevId]?.name || "another keyboard" } : null;
      const known = !!o.boards[ident.id];
      const now = new Date().toISOString();
      o.boards[ident.id] = { ...(o.boards[ident.id] || { first: now }), name, model, via: ident.via, seen: now };
      o.last = ident.id;
      const saved = write(o);
      return { previous, known, saved };
    },
    name(id) { return read().boards[id]?.name || ""; },
    get(id, what) { try { return JSON.parse(storage.getItem(kbKey(id, what)) || "null"); } catch { return null; } },
    set(id, what, v) { try { storage.setItem(kbKey(id, what), JSON.stringify(v)); return true; } catch { return false; } },
    remove(id, what) { try { storage.removeItem(kbKey(id, what)); } catch { /* none */ } },
  };
}
