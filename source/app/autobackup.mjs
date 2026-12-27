// Copies of the keyboard's settings, kept by itself (3.0): when a keyboard
// connects, a moment after you change something, and right before a firmware
// update, a restore or a factory reset. Files in Documents\Soul HE\backups
// (desktop/backups.js keeps the newest few for each keyboard); in a browser,
// the last three in the page's own storage. The same files "Back up the whole
// keyboard" saves, so any of them loads by hand too.
//
// A keyboard that comes back with everything at its defaults, while the last
// copy has settings of yours (an update that starts over, a trip to the stock
// firmware and back), is asked about once: put them back?
import { CMD } from "./protocol.mjs";
import { collectKeyboard, toJson, fromJson } from "./share.mjs";
import { fnv, layoutOf } from "./kbid.mjs";
import { esc } from "./ui208.mjs";

const QUIET = 12000, FIRST = 2500;   // ms: after your last change; after it connects
const WHY = { auto: "", update: "before the update", reset: "before the factory reset", restore: "before a restore", stock: "before other firmware" };
export const NAME = /^([\w-]{1,48})_([0-9a-f]{8})_(\d{4}-\d\d-\d\d)_(\d\d)(\d\d)(\d\d)_(auto|update|reset|restore|stock)\.json$/;
export const fileName = (board, id, why, d = new Date()) => {
  const p = (n) => String(n).padStart(2, "0");
  return `${(board || "keyboard").replace(/[^\w]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "keyboard"}_${fnv(id)}_${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}_${why}.json`;
};
// "MAD60-HE_1a2b3c4d_2026-12-26_140210_update.json" -> what it is
export function readName(name) {
  const m = NAME.exec(name);
  return m && { name, board: m[1].replace(/-/g, " "), tag: m[2], why: m[7], at: new Date(`${m[3]}T${m[4]}:${m[5]}:${m[6]}`) };
}
// Which ones go when there are too many: the newest `n` of a keyboard stay,
// the plain ones and the "before ..." ones counted apart
export function tooMany(names, n = 6) {
  const by = new Map();
  for (const f of names.map(readName).filter(Boolean).sort((a, b) => b.at - a.at)) { const k = f.tag + (f.why === "auto"); by.set(k, [...(by.get(k) || []), f.name]); }
  return [...by.values()].flatMap((l) => l.slice(n));
}

// The settings in it, without what changes by itself (learning)
const plain = (o) => JSON.stringify({ p: o.profiles.map(({ learn, qs, ...p }) => ({ ...p, qs: qs && { mask: qs.mask, ms: qs.ms } })), l: o.light && { ...o.light }, o: o.options });
export const sameSettings = (a, b) => a.profiles.length === b.profiles.length && plain(a) === plain(b);
// As it comes: the same in every profile, every key where it was made to be
export function untouched(o, caps) {
  const core = (p) => JSON.stringify([p.act, p.soul, p.keymap, p.socd, p.multi, (p.ak || []).filter((b) => b[2])]);
  return o.profiles.every((p) => core(p) === core(o.profiles[0])) && caps.every((c, k) => o.profiles[0].keymap[0][k] === c);
}

// Commands that change something kept in a backup. Some read and write with
// the same number: those only when the byte after the profile says write.
const WRITES = new Set([CMD.SET_OPTIONS, CMD.RESET_PROFILE, CMD.DUPLICATE_PROFILE, CMD.SET_KEYMAP, CMD.SET_ACTUATION_MAP, CMD.SET_ADVANCED_KEYS, CMD.SET_TICK_RATE, CMD.SET_GAMEPAD_BUTTONS,
  CMD.SET_GAMEPAD_OPTIONS, CMD.SET_MACROS, CMD.SET_RGB, CMD.SET_RGB_KEY_COLORS, CMD.SET_RGB_CAPS, CMD.SET_RGB_LAYER, CMD.SET_RGB_IDLE, CMD.SOUL_SET_KEYS, CMD.KP_APPLY, CMD.APPLY_SOCD, CMD.SOCD_SET, CMD.LP_SET, CMD.FACTORY_RESET]);
const BOTH = new Set([CMD.QSTOP, CMD.MULTI, CMD.NEIGHBOUR, CMD.ECHO]);
export const isWrite = (id, args) => WRITES.has(id) || (BOTH.has(id) && args[1] === 1) || (id === CMD.PROOF && args[0] === 3);

const LOCAL = "soulhe-kept-";
function localFiles(storage) {   // no program around the page
  const names = () => { const out = []; for (let i = 0; i < storage.length; i++) { const k = storage.key(i); if (k.startsWith(LOCAL)) out.push(k.slice(LOCAL.length)); } return out; };
  return { folder: null, async list() { return names(); }, async read(n) { return storage.getItem(LOCAL + n); },
    async save(n, t) { for (const old of tooMany([...names(), n], 2)) storage.removeItem(LOCAL + old); storage.setItem(LOCAL + n, t); return n; } };
}

export function createAutoBackup(ctx, { busy = () => false, wait = {}, onChange = () => {} } = {}) {
  const { $, desktop } = ctx, quiet = wait.quiet ?? QUIET, first = wait.first ?? FIRST;
  const disk = desktop?.keepBackup ? { folder: true, list: () => desktop.keptBackups(), read: (n) => desktop.readBackup(n), save: (n, t) => desktop.keepBackup(n, t) }
    : null;
  const page = localFiles((() => { try { return window.localStorage; } catch { return { length: 0, key: () => "", getItem: () => null, setItem() {}, removeItem() {} }; } })());
  const files = () => (disk && !ctx.pretend ? disk : page);   // a pretend keyboard leaves nothing in Documents
  let list = [], timer = null, last = null, lastId = null;
  const caps = () => ({ N: ctx.N, layers: ctx.BOARD.numLayers, gameKeys: ctx.gameKeys, v208: ctx.v208, echoGuard: ctx.echoGuard, proof: ctx.proof, numProfiles: ctx.numProfiles || 1 });
  const can = () => !!(ctx.kb && ctx.kbId);
  const mine = () => list.filter((f) => f.tag === fnv(ctx.kbId || ""));
  async function look() {
    try { list = (await files().list()).map(readName).filter(Boolean).sort((a, b) => b.at - a.at); } catch { list = []; }
    return list;
  }
  async function newest() {
    for (const f of mine()) try { return { file: f, data: fromJson(await files().read(f.name)) }; } catch { /* damaged: the one before it */ }
    return null;
  }
  // One copy now. Answers its name, or null when nothing changed since the last
  async function keep(why, now = null) {
    const id = ctx.kbId, kb = ctx.kb, meta = metaOf();
    const o = now || await collectKeyboard(kb, caps());
    if (kb !== ctx.kb || id !== ctx.kbId) throw new Error("The keyboard was unplugged.");
    const text = toJson(o, meta), was = why === "auto" && (lastId === id ? last : (await newest())?.data);
    last = fromJson(text); lastId = id;
    if (was && sameSettings(was, last)) return null;
    const name = fileName(meta.board, id, why);
    await files().save(name, text);
    await look(); onChange();
    return name;
  }
  const metaOf = () => ({ board: ctx.kbName || ctx.BOARD.name, layout: layoutOf(ctx.BOARD), caps: ctx.BOARD.defaultKeymap[0].slice(0, ctx.N), travel: ctx.travelUm, saved: new Date().toISOString() });
  function soon(ms = quiet) {
    clearTimeout(timer);
    timer = setTimeout(() => { if (!can()) return; if (busy()) return soon(quiet); keep("auto").catch((e) => console.debug("[backup]", e.message)); }, ms);
  }
  function watch(kb) {
    if (kb.watched) return;
    kb.watched = true;
    const cmd = kb.cmd.bind(kb);
    kb.cmd = (id, ...args) => { if (isWrite(id, args)) soon(); return cmd(id, ...args); };
  }
  const when = (d) => { const today = new Date().toDateString() === d.toDateString(); return `${today ? "Today" : d.toLocaleDateString([], { day: "numeric", month: "short" })} ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`; };

  return {
    meta: metaOf,
    get folder() { return !!files().folder; },
    read: async (name) => fromJson(await files().read(name)),
    keepDefaults: () => keep("auto").catch((e) => console.debug("[backup]", e.message)),
    // Before something that can lose settings. Answers true when they are kept.
    async before(why) {
      clearTimeout(timer);
      if (!can()) return false;
      try { await keep(why); return true; } catch (e) { console.debug("[backup]", e.message); return false; }
    },
    async connect() {
      clearTimeout(timer); clearTimeout(this.t);
      $("backbar").classList.add("hidden");
      await look(); onChange();
      if (!can()) return;
      const kb = ctx.kb;
      watch(kb);
      this.t = setTimeout(async () => {
        if (kb !== ctx.kb || !can()) return;
        if (busy()) return void this.connect();
        try {
          const now = await collectKeyboard(kb, caps()), had = await newest(), clean = untouched(now, metaOf().caps);
          if (kb !== ctx.kb) return;
          if (clean && had && !untouched(had.data, metaOf().caps) && had.data.keys === ctx.N) {
            $("backtext").textContent = `This keyboard is back at its defaults. Your settings from ${when(had.file.at).replace("Today", "today")} are kept. Put them back?`;
            $("backbar").classList.remove("hidden"); $("backgo").dataset.name = had.file.name;
            return;   // no copy of the defaults until you answer, so the question comes back after a re-plug
          }
          await keep("auto", now);
        } catch (e) { console.debug("[backup]", e.message); }
      }, first);
    },
    // The list in Settings
    html() {
      const one = (f, other) => `<li><span>${esc(when(f.at))}${WHY[f.why] ? `<small>${WHY[f.why]}</small>` : ""}${other ? `<small>${esc(f.board)}</small>` : ""}</span><button class="small" data-kept="${esc(f.name)}">Put back</button></li>`;
      const own = mine(), rest = [], seen = new Set();
      for (const f of list) if (!own.includes(f) && !seen.has(f.tag)) { seen.add(f.tag); rest.push(f); }   // another keyboard: its newest
      return `${own.length ? `<ul class="kept">${own.slice(0, 3).map((f) => one(f)).join("")}</ul>` : `<p class="note" style="margin:0">The first copy is made a moment after your keyboard connects.</p>`}
        ${own.length > 3 ? `<details class="tuck" data-fold="keptmore"><summary>Older copies</summary><ul class="kept">${own.slice(3).map((f) => one(f)).join("")}</ul></details>` : ""}
        ${rest.length ? `<details class="tuck" data-fold="keptother"><summary>From your other keyboards</summary><ul class="kept">${rest.map((f) => one(f, true)).join("")}</ul><p class="note">Each setting goes to the same key on this keyboard. Keys it doesn't have are left out.</p></details>` : ""}`;
    },
  };
}
