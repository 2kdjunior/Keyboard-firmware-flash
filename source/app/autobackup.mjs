// Copies of the keyboard's settings, kept by itself (3.0): when a keyboard
// connects, a moment after you change something, and right before a firmware
// update, a restore or a factory reset. Files in Documents\Soul HE\backups
// (desktop/backups.js keeps the newest few for each keyboard); in a browser,
// the last three of each kind in the page's own storage. The same files
// "Back up the whole keyboard" saves, so any of them loads by hand too.
//
// A keyboard that comes back with everything at its defaults, while the last
// copy has settings of yours (an update that starts over, a trip to the stock
// firmware and back), is asked about once: put them back?
import { CMD, OPT } from "./protocol.mjs";
import { collectKeyboard, toJson, fromJson } from "./share.mjs";
import { CMD_TRAVEL } from "./switchpick.mjs";
import { fnv, layoutOf } from "./kbid.mjs";
import { esc } from "./ui208.mjs";

const QUIET = 12000, FIRST = 2500, AGAIN = 60000;   // ms: after your last change; after it connects; after a copy failed (longer each time)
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
  for (const f of names.map(readName).filter(Boolean).sort((a, b) => b.at - a.at || b.name.localeCompare(a.name))) { const k = f.tag + (f.why === "auto"); by.set(k, [...(by.get(k) || []), f.name]); }
  return [...by.values()].flatMap((l) => l.slice(n));
}

// The settings in it. What the keyboard learns by itself is not in a backup;
// the learning lock and trim are yours
const plain = (o) => JSON.stringify({ p: o.profiles.map(({ qs, ...p }) => ({ ...p, qs: qs && { mask: qs.mask, ms: qs.ms } })), l: o.light && { ...o.light }, o: o.options, q: o.pairs, r: o.rtPlusOptions || 0 });
export const sameSettings = (a, b) => a.profiles.length === b.profiles.length && plain(a) === plain(b);
// As it comes: the same in every profile, every key where it was made to be
export function untouched(o, caps) {
  const core = (p) => JSON.stringify([p.act, p.soul, p.keymap, p.socd, p.multi, (p.ak || []).filter((b) => b[2])]);
  return o.profiles.every((p) => core(p) === core(o.profiles[0])) && caps.every((c, k) => o.profiles[0].keymap[0][k] === c);
}
// Soul's own lights and options, as a factory reset puts them back
const factoryLights = (o) => {
  const r = o.light?.rgb;
  // A refused lights read leaves no rgb. That is still the factory look:
  // firmware without lights, including Soul Instant 68, never reports them.
  return !r || (r.effect === 13 && r.hue === 0 && r.sat === 255 && r.val === 210 && r.speed === 70);
};
const factoryWhole = (o) => !!(o && o.light?.rgb && o.options != null);
// Switch by game, and Fn + Win, flip only the Windows key lock. That bit is
// not a setup of yours: a keyboard that came back at its defaults still asks,
// even if a game locked the key before this read. Any other option bit means
// the keyboard is not at the factory look.
const factoryOptions = (options) => options == null || (options & ~OPT.GUI_LOCK) === 4;
const factoryLook = (o, caps) => untouched(o, caps) && factoryLights(o) && factoryOptions(o.options);
// A first factory read during a game still remembers the factory look. The
// Windows key lock is not part of that look: a later compare uses the snapshot.
export const canRememberFactory = (o, caps) => factoryWhole(o) && factoryLook(o, caps);
// The Windows key lock alone is not a reason to offer the last copy back.
const apartFromLock = (o) => (o.options == null ? o : { ...o, options: o.options & ~OPT.GUI_LOCK });
const sameApartFromLock = (a, b) => sameSettings(apartFromLock(a), apartFromLock(b));

// Commands that change something kept in a backup. Some read and write with
// the same number: those only when the byte after the profile says write.
const WRITES = new Set([CMD.SET_OPTIONS, CMD.RESET_PROFILE, CMD.DUPLICATE_PROFILE, CMD.SET_KEYMAP, CMD.SET_ACTUATION_MAP, CMD.SET_ADVANCED_KEYS, CMD.SET_TICK_RATE, CMD.SET_GAMEPAD_BUTTONS,
  CMD.SET_GAMEPAD_OPTIONS, CMD.SET_MACROS, CMD.SET_RGB, CMD.SET_RGB_KEY_COLORS, CMD.SET_RGB_CAPS, CMD.SET_RGB_LAYER, CMD.SET_RGB_IDLE, CMD.SOUL_SET_KEYS, CMD.SOUL_RESET, CMD.KP_APPLY, CMD.APPLY_SOCD, CMD.SOCD_SET, CMD.LP_SET, CMD.FACTORY_RESET]);
const BOTH = new Set([CMD.QSTOP, CMD.MULTI, CMD.NEIGHBOUR, CMD.ECHO]), FIRST_ARG = new Set([CMD.LEARN, CMD.PAIRS, CMD_TRAVEL]);
// (0xB5 with 3, firmware 2.18: every key adjusts itself in a profile, or not)
export const isWrite = (id, args) => WRITES.has(id) || (BOTH.has(id) && args[1] === 1) || (FIRST_ARG.has(id) && args[0] === 1) || (id === CMD.PROOF && args[0] === 3) || (id === CMD.LEARN && args[0] === 3)
  || (id === CMD.RTP && args[0] === 2);   // 4.0: Rapid Trigger +'s option (not its forget: what a key learns is not in a backup)

const LOCAL = "soulhe-kept-", KEEP_PAGE = 3;   // browser: newest three of each kind, as the comment above says
function localFiles(storage) {   // no program around the page
  const names = () => { const out = []; for (let i = 0; i < storage.length; i++) { const k = storage.key(i); if (k.startsWith(LOCAL)) out.push(k.slice(LOCAL.length)); } return out; };
  const prune = (keep) => { for (const old of tooMany(names(), keep)) storage.removeItem(LOCAL + old); };
  return { folder: null, async list() { return names(); }, async read(n) { return storage.getItem(LOCAL + n); },
    async save(n, t) {
      // Write the new copy first: a full store must not drop an older one
      // and then fail to keep the new one.
      try { storage.setItem(LOCAL + n, t); }
      catch (e) {
        const drop = tooMany([...names(), n], KEEP_PAGE);
        if (!drop.length) throw e;
        const held = drop.map((old) => [old, storage.getItem(LOCAL + old)]);
        for (const old of drop) storage.removeItem(LOCAL + old);
        try { storage.setItem(LOCAL + n, t); }
        catch (e2) {
          for (const [old, text] of held) if (text != null) try { storage.setItem(LOCAL + old, text); } catch { /* still no room */ }
          throw e2;
        }
      }
      prune(KEEP_PAGE);
      return n;
    } };
}

export function createAutoBackup(ctx, { busy = () => false, wait = {}, onChange = () => {} } = {}) {
  const { $, desktop } = ctx, quiet = wait.quiet ?? QUIET, first = wait.first ?? FIRST, again = wait.again ?? AGAIN;
  const disk = desktop?.keepBackup ? { folder: true, list: () => desktop.keptBackups(), read: (n) => desktop.readBackup(n), save: (n, t) => desktop.keepBackup(n, t) }
    : null;
  const page = localFiles((() => { try { return window.localStorage; } catch { return { length: 0, key: () => "", getItem: () => null, setItem() { throw new Error("no storage"); }, removeItem() {} }; } })());
  const files = () => (disk && !ctx.pretend ? disk : page);   // a pretend keyboard leaves nothing in Documents
  let list = [], timer = null, last = null, lastId = null, failed = 0, chain = Promise.resolve(), keptAt = 0, asking = null, holdId = null;   // keptAt: copies finished; asking: the keyboard and defaults the open question is about; holdId: that keyboard's connect read failed
  const factoryKey = () => "soulhe-factory-" + fnv(ctx.kbId || "");
  let factoryMem = null, factoryMemId = null;
  const readFactory = () => {
    try {
      const stored = JSON.parse(globalThis.localStorage?.getItem(factoryKey()) || "null");
      if (factoryWhole(stored)) return stored;
    } catch { /* private mode */ }
    return factoryMemId === ctx.kbId ? factoryMem : null;
  };
  const writeFactory = (o) => {
    factoryMem = o; factoryMemId = ctx.kbId;
    try { globalThis.localStorage?.setItem(factoryKey(), JSON.stringify(o)); } catch { /* no room: the key-only question still works */ }
  };
  const rememberFactory = (o, capsNow) => {
    const had = readFactory();
    // A first read can miss the lights or the options. A later complete factory read replaces it.
    if (canRememberFactory(o, capsNow) && (!had || !factoryWhole(had))) writeFactory(o);
  };
  const caps = () => ({ N: ctx.N, layers: ctx.BOARD.numLayers, gameKeys: ctx.gameKeys, v208: ctx.v208, echoGuard: ctx.echoGuard, proof: ctx.proof, rtPlus: !!ctx.rtPlus, numProfiles: ctx.numProfiles || 1 });
  const can = () => !!(ctx.kb && ctx.kbId);
  const mine = () => list.filter((f) => f.tag === fnv(ctx.kbId || ""));
  async function look() {
    try { list = (await files().list()).map(readName).filter(Boolean).sort((a, b) => b.at - a.at || b.name.localeCompare(a.name)); } catch { list = []; }
    return list;
  }
  async function newest() {
    for (const f of mine()) try { return { file: f, data: fromJson(await files().read(f.name)) }; } catch { /* damaged: the one before it */ }
    return null;
  }
  // A name that is not already a copy. The name only has the time to the
  // second, so two copies of one keyboard in that second would sort as a
  // tie and the older one could look newest. Each copy gets its own second.
  async function unusedName(board, id, why) {
    const have = await files().list();
    const tag = fnv(id);
    let d = new Date();
    for (let i = 0; i < 16; i++) {
      const n = fileName(board, id, why, d), at = readName(n)?.at;
      const taken = have.some((old) => { const f = readName(old); return old === n || (f && f.tag === tag && at && +f.at === +at); });
      if (!taken) return n;
      d = new Date(d.getTime() + 1000);
    }
    throw new Error("A copy from this second is already kept.");
  }
  // A keyboard that is back at its defaults, while the last copy has settings
  // of yours, is asked about instead of having the defaults saved over it.
  async function shouldAsk(now, capsNow) {
    const had = await newest();
    if (!had || sameApartFromLock(had.data, now) || had.data.keys !== ctx.N) return null;
    const snap = readFactory();
    const clean = factoryWhole(snap) ? untouched(now, capsNow) && sameApartFromLock(now, snap) : factoryLook(now, capsNow);
    return clean ? had : null;
  }
  function showAsk(had, now) {
    // Compare later copies with the same normalized settings a copy would save.
    // The question belongs to the keyboard that was read, not to whichever one connects next.
    asking = { id: ctx.kbId, now: fromJson(toJson(now, metaOf())) };
    holdId = null;
    $("backtext").textContent = `This keyboard is back at its defaults. Your settings from ${when(had.file.at).replace("Today", "today")} are kept. Put them back?`;
    $("backbar").classList.remove("hidden"); $("backgo").dataset.name = had.file.name;
  }
  // One copy now. Answers its name, null when nothing changed since the last,
  // or { ask } when a connect copy found the keyboard back at its defaults.
  async function keepNow(why, who, ask, snap = null) {
    const { kb, id, meta } = who;
    if (kb !== ctx.kb || id !== ctx.kbId) throw new Error("The keyboard was unplugged.");
    // A capture taken before this copy ran can already be older than a copy
    // that finished since. The connect read is reused only while nothing has
    // been kept since that read began. A copy that had to wait reads again.
    const o = snap && snap.at === keptAt ? snap.now : await collectKeyboard(kb, caps());
    if (kb !== ctx.kb || id !== ctx.kbId) throw new Error("The keyboard was unplugged.");
    const text = toJson(o, meta), next = fromJson(text);
    rememberFactory(next, meta.caps);
    if (ask) {
      const had = await shouldAsk(next, meta.caps);
      if (had) return { ask: had, now: next };
    } else if (why === "auto" && asking?.id === id && sameApartFromLock(next, asking.now)) {
      // A game lock can schedule a plain copy while the question is open.
      // The defaults, with or without that lock, must not replace the copy
      // the question is offering. A real change of yours is still saved.
      return null;
    } else if (why === "auto" && holdId === id && await shouldAsk(next, meta.caps)) {
      // The connect read failed before it could ask. A plain copy must not
      // save those defaults over the copy this keyboard kept.
      return null;
    } else if (why === "auto" && asking?.id === id) asking = null;
    const was = why === "auto" && (lastId === id ? last : (await newest())?.data);
    const name = was && sameSettings(was, next) ? null : await unusedName(meta.board, id, why);
    if (name) await files().save(name, text);
    // only now: a copy that was not saved is not the last one
    last = next; lastId = id; keptAt++;
    const back = failed; failed = 0;
    if (name) await look();
    if (name || back) onChange();
    return name;
  }
  let queued = 0;
  function keep(why, ask = false, snap = null) {
    // Remember the keyboard that asked. A copy that waits must not read
    // whichever keyboard is plugged in when the wait ends.
    const who = { kb: ctx.kb, id: ctx.kbId, meta: metaOf() };
    const reuse = queued === 0 ? snap : null;
    queued++;
    const run = chain.then(() => keepNow(why, who, ask, reuse), () => keepNow(why, who, ask, reuse));
    chain = run.then(() => { queued--; }, () => { queued--; });
    return run;
  }
  // A copy could not be made: Settings says so, and it tries again
  function trouble(e, retry = soon) {
    console.debug("[backup]", e.message);
    failed++; onChange();
    retry(again * 2 ** Math.min(failed - 1, 5));
  }
  const metaOf = () => ({ board: ctx.kbName || ctx.BOARD.name, layout: layoutOf(ctx.BOARD), caps: ctx.BOARD.defaultKeymap[0].slice(0, ctx.N), travel: ctx.travelUm, saved: new Date().toISOString() });
  function soon(ms = quiet) {
    clearTimeout(timer);
    timer = setTimeout(() => { if (!can()) return; if (busy()) return soon(quiet); keep("auto").catch(trouble); }, ms);
  }
  function watch(kb) {
    if (kb.watched) return;
    kb.watched = true; failed = 0;
    const cmd = kb.cmd.bind(kb);
    kb.cmd = (id, ...args) => { if (isWrite(id, args)) soon(); return cmd(id, ...args); };
  }
  const when = (d) => { const today = new Date().toDateString() === d.toDateString(); return `${today ? "Today" : d.toLocaleDateString([], { day: "numeric", month: "short" })} ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`; };

  return {
    meta: metaOf,
    get folder() { return !!files().folder; },
    read: async (name) => fromJson(await files().read(name)),
    keepDefaults: () => { asking = null; holdId = null; return keep("auto").catch(trouble); },
    // Before something that can lose settings. Answers true when they are
    // kept, false when that failed, null when no keyboard's settings are open.
    async before(why) {
      clearTimeout(timer);
      if (!can()) return null;
      try { await keep(why); return true; } catch (e) { trouble(e); return false; }
    },
    async connect() {
      clearTimeout(timer); clearTimeout(this.t);
      // Keep the open-question guard until this read decides. A reconnect
      // while the question is open used to clear it first, and a Windows-key
      // lock copy already on its way then saved the defaults over the copy.
      // Another keyboard does not inherit that question.
      if (!can() || (asking && asking.id !== ctx.kbId)) asking = null;
      if (!can() || (holdId && holdId !== ctx.kbId)) holdId = null;
      $("backbar").classList.add("hidden");
      await look(); onChange();
      if (!can()) return;
      const kb = ctx.kb;
      watch(kb);
      this.t = setTimeout(async () => {
        if (kb !== ctx.kb || !can()) return;
        if (busy()) return void this.connect();
        try {
          const readAt = keptAt, now = await collectKeyboard(kb, caps()), capsNow = metaOf().caps;
          if (kb !== ctx.kb) return;
          // Remember the factory look the first time this keyboard is seen
          // with Soul's own lights, so a later lights-only or options-only
          // reset can still ask. Asking just because the last copy differs
          // would offer to undo a change you just made.
          rememberFactory(now, capsNow);
          // With a remembered factory look, ask only when the keyboard matches
          // it. Without one, ask only when the keyboard is at that factory look
          // now: a lights-only reset still asks, a refused lights read still
          // asks, a Windows key lock from a game still asks, and a change you
          // just made does not.
          const ask = await shouldAsk(now, capsNow);
          if (ask) {
            showAsk(ask, now);
            return;   // no copy of the defaults until you answer, so the question comes back after a re-plug
          }
          asking = null;
          holdId = null;
          // Keep the read above only while it is still the newest keyboard
          // state. If a newer copy was kept after that read, or this copy
          // has to wait, read the keyboard again.
          const keptNow = await keep("auto", true, { now, at: readAt });
          if (keptNow?.ask) showAsk(keptNow.ask, keptNow.now);
        } catch (e) {
          if (kb === ctx.kb) {
            // The read failed before this keyboard could be asked. Drop the
            // previous question, and do not let a plain copy save the defaults.
            asking = null;
            holdId = ctx.kbId;
            trouble(e, (ms) => { this.t = setTimeout(() => this.connect(), ms); });
          }
        }
      }, first);
    },
    // The list in Settings
    html() {
      const one = (f, other) => `<li><span>${esc(when(f.at))}${WHY[f.why] ? `<small>${WHY[f.why]}</small>` : ""}${other ? `<small>${esc(f.board)}</small>` : ""}</span><button class="small" data-kept="${esc(f.name)}">Put back</button></li>`;
      const own = mine(), rest = [], seen = new Set();
      for (const f of list) if (!own.includes(f) && !seen.has(f.tag)) { seen.add(f.tag); rest.push(f); }   // another keyboard: its newest
      return `${failed ? `<p class="note f8-old" style="margin:0 0 6px">The newest copy could not be made. Soul HE tries again by itself.</p>` : ""}${own.length ? `<ul class="kept">${own.slice(0, 3).map((f) => one(f)).join("")}</ul>` : `<p class="note" style="margin:0">The first copy is made a moment after your keyboard connects.</p>`}
        ${own.length > 3 ? `<details class="tuck" data-fold="keptmore"><summary>Older copies</summary><ul class="kept">${own.slice(3).map((f) => one(f)).join("")}</ul></details>` : ""}
        ${rest.length ? `<details class="tuck" data-fold="keptother"><summary>From your other keyboards</summary><ul class="kept">${rest.map((f) => one(f, true)).join("")}</ul><p class="note">Each setting goes to the same key on this keyboard. Keys it doesn't have are left out.</p></details>` : ""}`;
    },
  };
}
