// Windows key lock (2.25), plain Node: the option bit against the firmware's
// own struct, read-change-write on the pretend keyboard (every other bit
// kept, nothing written when nothing changes), Switch by game's per-game rule
// (pick, old saved rules) and the lock it sets and takes back (winlock.mjs).
//   node app/tests/winlock_check.mjs
import fs from "node:fs";
import { Keyboard, OPT, withOption, CMD } from "../protocol.mjs";
import { fakeKeyboard } from "../fake.mjs";
import { defaultRules, loadRules, pick, gameNames, createWatcher } from "../watcher.mjs";
import { GAMES, MORE_GAMES, gameForExe, ruledGames, SOCD_WORD } from "../games.mjs";
import { createWinLock } from "../winlock.mjs";

let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };

// 1. The bit order in fw/include/eeconfig.h (eeconfig_options_t)
{
  const h = fs.readFileSync(new URL("../../fw/include/eeconfig.h", import.meta.url), "utf8");
  const body = /typedef union __attribute__\(\(packed\)\) \{\s*struct __attribute__\(\(packed\)\) \{([\s\S]*?)\};\s*uint16_t raw;\s*\} eeconfig_options_t;/.exec(h);
  ok(!!body, "eeconfig_options_t found in eeconfig.h");
  const bits = {};
  let at = 0;
  for (const m of (body?.[1] || "").replace(/\/\/.*$/gm, "").matchAll(/\b(?:bool|uint16_t|uint8_t)\s+(\w+)\s*:\s*(\d+)\s*;/g)) { bits[m[1]] = at; at += +m[2]; }
  ok(at === 16, `the options fill 16 bits (${at})`);
  ok(bits.gui_lock_enabled === 4 && OPT.GUI_LOCK === 1 << bits.gui_lock_enabled, `gui_lock_enabled is bit ${bits.gui_lock_enabled}, OPT.GUI_LOCK 0x${OPT.GUI_LOCK.toString(16)}`);
  ok(OPT.XINPUT === 1 << bits.xinput_enabled && OPT.HIGH_POLL === 1 << bits.high_polling_rate_enabled && OPT.WASD_SWAP === 1 << bits.wasd_swap_enabled
    && OPT.NKRO_OFF === 1 << bits.nkro_disabled && OPT.MAC === 1 << bits.mac_mode_enabled, "the other option bits match too");
  const hid = fs.readFileSync(new URL("../../fw/src/hid.c", import.meta.url), "utf8");
  ok(/gui_lock_enabled\s*&[\s\S]{0,80}KC_LEFT_GUI[\s\S]{0,40}KC_RIGHT_GUI/.test(hid), "hid.c drops both Windows keys while gui_lock_enabled is set");
}

// 2. withOption keeps every other bit
ok(withOption(0x3044, OPT.GUI_LOCK, true) === 0x3054 && withOption(0x3054, OPT.GUI_LOCK, false) === 0x3044, "withOption sets and clears only bit 4");
ok(withOption(0xffff, OPT.GUI_LOCK, false) === 0xffef && withOption(0, OPT.GUI_LOCK, true) === 0x10, "withOption at the edges");

// 3. On the pretend keyboard: read, change one bit, write, read back
{
  const sent = [];
  const fake = fakeKeyboard({ options: 0x3044 });   // 2000 Hz, Mac mode on
  const kb = new Keyboard(async (out) => { sent.push(out[0]); return fake(out); }, 68);
  ok((await kb.winLock()) === false, "unlocked at first");
  ok((await kb.setWinLock(true)) === true && fake.options() === 0x3054, `locked: options 0x${fake.options().toString(16)} (polling and Mac mode kept)`);
  const n = sent.filter((c) => c === CMD.SET_OPTIONS).length;
  ok((await kb.setWinLock(true)) === true && sent.filter((c) => c === CMD.SET_OPTIONS).length === n, "locking again writes nothing");
  ok((await kb.setWinLock(false)) === false && fake.options() === 0x3044, "unlocked: back to 0x3044");
}

// 4. Switch by game's rules
{
  const rules = defaultRules();
  ok(rules.length > 3 && rules.every((r) => r.win === true), "new game rules lock the Windows key");
  const mem = new Map([["k", JSON.stringify({ on: true, rules: [{ exe: "cs2.exe", profile: 1, tm: "on" }], other: 0 })]]);
  const old = loadRules({ getItem: (k) => mem.get(k) ?? null }, "k");
  ok(old.rules[0].win === false && !("tm" in old.rules[0]), "rules saved before 2.25 leave the Windows key alone, and lose their Tournament mode choice");
  const cfg = { on: true, rules: [{ exe: "cs2.exe", profile: 1, win: true }, { exe: "mygame.exe", profile: 2, win: false }], other: 0 };
  ok(pick(cfg, "CS2.exe").win === true && pick(cfg, "mygame.exe").win === false && pick(cfg, "explorer.exe").win === false, "pick: the rule's lock; anything else unlocks");
  const apex = { rules: [{ exe: "r5apex.exe", profile: 2, win: true }, { exe: "cod.exe", profile: 1, win: false }], other: 0 };
  ok(pick(apex, "r5apex_dx12.exe")?.profile === 2 && pick(apex, "r5apex_dx12.exe").win, "pick: Apex under its DirectX 12 name goes by the Apex rule");
  ok(pick(apex, "cod25-cod.exe")?.profile === 1 && pick(apex, "cod25-cod.exe").why === "Call of Duty", "pick: every Call of Duty of a year goes by the Call of Duty rule");
  ok(pick(apex, "soul he.exe") === null, "pick: Soul HE itself in front changes no profile, even with 'Anything else' set");
  ok(["r5apex.exe", "r5apex_dx12.exe", "cod.exe"].every((n) => gameNames(apex).includes(n)), "gameNames: every name of the games with a rule");
  const all = [...GAMES, ...MORE_GAMES], exes = all.flatMap((g) => g.exe);
  ok(new Set(exes).size === exes.length && exes.every((e) => /^[^A-Z]+\.exe$/.test(e)) && all.every((g) => g.exe.every((e) => gameForExe(e) === g)), `games: ${exes.length} program names, lower case, each one game's`);
  ok(ruledGames().every((g) => SOCD_WORD[g.socd]) && MORE_GAMES.every((g) => g.rules || g.socd === "unknown"), "games: a verdict on SOCD only where a rule was read");
  ok(pick({ ...cfg, other: -1 }, "explorer.exe") === null, "pick: not on the list and no 'anything else': null (follow() still takes back its own lock)");
}

// 5. The lock Switch by game sets, and the one it must not touch
{
  const fake = fakeKeyboard({ options: 0x0004 });
  const kb = new Keyboard(fake, 68);
  const said = [];
  const ctx = { $: () => null, kb, kbId: "test", status: (t) => said.push(t) };
  const wl = createWinLock(ctx);
  await wl.connect();
  ok(wl.locked === false && wl.byGame === null, "card reads: unlocked");
  ok((await wl.auto(true, "Counter-Strike 2")) === "on" && wl.locked && wl.byGame === "Counter-Strike 2" && (fake.options() & OPT.GUI_LOCK), "a locked game in front: locked, for that game");
  ok((await wl.auto(true, "Valorant")) === null && wl.byGame === "Valorant", "the next locked game: stays locked, now for that game");
  ok((await wl.auto(false)) === "off" && !wl.locked && !(fake.options() & OPT.GUI_LOCK), "a program without the lock in front: unlocked again");
  ok((await wl.auto(false)) === null, "nothing to take back: nothing written");
  // your own lock (the card, or Fn + Win on the keyboard) stays
  await kb.setWinLock(true);
  ok((await wl.auto(true, "Valorant")) === null && wl.byGame === null, "already locked by you: Switch by game leaves it as yours");
  ok((await wl.auto(false)) === null && (fake.options() & OPT.GUI_LOCK), "and never unlocks it");
  // Fn + Win unlocked it while a game had it locked: nothing to take back later
  await kb.setWinLock(false);
  await wl.auto(true, "Apex Legends");
  await kb.setWinLock(false);   // Fn + Win
  ok((await wl.auto(false)) === null && wl.byGame === null, "unlocked on the keyboard meanwhile: Switch by game forgets its lock");
  // you lock it while Switch by game is taking back its own: yours wins, either order
  for (const order of ["auto first", "yours first"]) {
    await kb.setWinLock(false);
    await wl.auto(true, "Fortnite");
    const a = () => wl.auto(false), y = () => wl.set(true);
    await Promise.all(order === "auto first" ? [a(), y()] : [y(), a()]);
    ok(wl.locked && wl.byGame === null && (fake.options() & OPT.GUI_LOCK), `${order}: your lock stays on`);
  }
}

// 6. Switch by game follows the keyboard: a switch that did not happen shows
// no other profile and locks nothing, and is tried again
{
  const real = globalThis.setTimeout, waits = [];
  globalThis.setTimeout = (f, ms, ...a) => { waits.push(ms); return real(f, Math.min(ms, 1), ...a); };   // no real waiting
  const RULES = { on: true, rules: [{ exe: "game.exe", profile: 1, win: true }, { exe: "other.exe", profile: 2, win: false }], other: -1 };
  globalThis.window = { localStorage: { getItem: () => JSON.stringify(RULES), setItem() {} } };
  const rig = (over = {}) => {
    const s = { at: 0, asks: 0, shown: [], locks: [], said: [], deaf: Infinity, late: 0, foreground: null };
    const kb = { profile: async () => { if (s.want !== undefined && s.late-- <= 0) { s.at = s.want; s.want = undefined; } s.onRead?.(); return s.at; },
      setProfile: async (p) => { if (++s.asks > s.deaf) s.want = p; return s.at; } };
    const ctx = { $: () => null, kbId: "x", v208: true, kb, profile: 0, BOARD: { numProfiles: 4 }, status: (t, c) => s.said.push([t, c]),
      showProfile: async (p) => { s.shown.push(p); }, winLock: { auto: async (v) => { s.locks.push(v); return v ? "on" : null; } },
      desktop: { watchGames: async () => ({ ok: true, current: "game.exe" }), onForeground: (f) => { s.foreground = f; } }, ...over };
    return { s, ctx, w: createWatcher(ctx) };
  };
  const calm = () => new Promise((r) => real(r, 700));   // every try and its waits, at 1 ms each
  {
    const { s, w } = rig();
    await w.connect(); await calm();
    ok(!s.shown.length && !s.locks.includes(true), "the keyboard never switched: no other profile shown, no Windows key lock");
    ok(s.asks === 4 && waits.includes(3000), `asked again a few times, then not for ever (${s.asks})`);
    ok(s.said.length === 1 && s.said[0][1] === "bad" && /stayed on profile 1/.test(s.said[0][0]), "and says it: " + s.said.map((x) => x[0]).join(" / "));
    s.deaf = 0;
    s.foreground("other.exe"); await calm();
    ok(s.shown.at(-1) === 2 && s.at === 2, "the next program in front: tried again");
  }
  {
    const { s, w } = rig();
    s.deaf = 1;
    await w.connect(); await calm();
    ok(s.at === 1 && s.shown.join() === "1" && s.locks.join() === "true" && s.said.length === 1 && s.said[0][1] === "ok", "refused once: the second try shows it and locks, with nothing said in between");
  }
  {
    const { s, w } = rig();
    s.deaf = 0; s.late = 5;
    await w.connect(); await w.follow();
    ok(s.asks === 1 && s.shown.join() === "1" && s.locks.join() === "true", "a switch that waits for the keys to come up is waited for");
  }
  {
    const { s, w } = rig();
    s.deaf = 0; s.late = 5;
    let n = 0;
    s.onRead = () => { if (++n === 3) s.foreground("other.exe"); };
    await w.connect(); await calm();
    ok(!s.locks.includes(true) && s.at === 2 && s.shown.at(-1) === 2, "another program came to the front meanwhile: the first one's lock is never set");
  }
  {
    const { s, ctx, w } = rig();
    s.deaf = 0; s.late = 5;
    let n = 0;
    s.onRead = () => { if (++n === 3) { ctx.kbId = "y"; ctx.kb = { ...ctx.kb }; } };
    await w.connect(); await calm();
    ok(!s.shown.length && !s.locks.length, "another keyboard meanwhile: nothing shown or locked on that one");
  }
  globalThis.setTimeout = real;
}

console.log(fails ? `${fails} failed` : "all ok");
process.exit(fails ? 1 : 0);
