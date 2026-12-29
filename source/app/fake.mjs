// A pretend Soul 68 HE, so the app can be tried (and tested) without the
// keyboard. It answers the same 64-byte commands as the firmware. Its numbers
// are made up: they only show what the pages look like.
import { CMD, FLAG, SOCD, AK, encodeLearned, RTP_ROW, RTP_ROWS, RTP_OPT, RTP_HAS_STIFF } from "./protocol.mjs";
import { BOARD } from "./board.js";
import { parseBlock } from "./boardpatch.mjs";
import { RATES, optionsWithRate, rateFromOptions } from "./polling.mjs";
import { fake210 } from "./fake210.mjs";

// opts.block: a filled-in Soul V1 board block -> a pretend keyboard running
// the Soul V1 firmware for that board (INFO says so, 0xCE hands the block back)
// opts.at32: { numKeys, keymap, pairs, extra(out) } -> a pretend keyboard
// running Soul AT32 (INFO byte 20 = 2; commands it does not know go to extra)
// opts.instant: { extra(out) } -> a pretend Soul Instant 68 (INFO byte 25 = 5;
// commands it does not know, 0xBA and READ_MEMORY among them, go to extra)
// opts.fw: "2.07" -> a keyboard on 2.07 (no 2.08 commands, INFO byte 24 = 0)
// opts.part: "setup" | "everyday" -> one of the two Soul AT32 files of a chip
// with no room for everything (small.mjs soulPart), or a function that says
// which one is on it now: a pretend install changes it
// opts.options: its saved libhmk options (16 bits; .options() reads them back,
// the Windows key lock is bit 4)
// opts.serial: the chip ID it answers GET_SERIAL with (24 hex digits; null =
// refuses the command, as firmware without it would)
// opts.ghost: ADC carry-over, 0..1 (Ghost Check, ghostcheck.mjs): this share
// of a key's change also shows on the next key in key order (the order the
// pretend scan reads them), as on a scan whose sample time is too short.
// opts.fw: "4.0" -> Soul 4.0: all of the newest, and Rapid Trigger + (INFO
// byte 30 = 1 and 31 = opts.rtSlots, 8 unless given; the per-key flag bit 3 is
// kept; command 0xBF). Every other level answers as older firmware does: 0 in
// both INFO bytes, bit 3 dropped, 0xBF refused. .rtp (4.0 and 4.1): what tests
// may put into a key's slot.
// opts.fw: "4.1" -> Soul 4.1 (Soul 2.19, INFO byte 24 = 12): all of 4.0, and
// the pressure part of Rapid Trigger + on a stiff floor too: the 0xBF answer's
// options byte has bit 7 (read only: a set still takes bit 0 alone), a row
// has `sway` in byte 15 (64 after a forget) and may have bit 5 in its bits.
// opts.rtStiff: false -> a 4.1 file built without that (SOUL_RTP_STIFF 0):
// bit 7 clear, `sway` stays 64, no bit 5.
// opts.fw: "3.3" -> the newest without Rapid Trigger +, whatever
// FAKE_DEFAULT_FW says: for tests that need a keyboard without it. It answers
// as a file of the default's Soul version that leaves Rapid Trigger + out does
// (INFO byte 24 as the default's: 12 = Soul 2.19; 0 in bytes 30 and 31), so
// the page offers it no update.
// opts.floor (or window.pretendFloor): how much the floor under a held key
// gives, for the Pressure check (pressurecheck.mjs): { give, noise, keys: {
// 33: { give, noise } } }, in counts per unit of the hand's force.
// The returned function has .hand { hold(k, how), release(k) }: a pretend
// finger for the sensor readings (ANALOG_INFO); without it every key sits
// still. how: { force } (0 = the lightest hold that keeps the key down, 1 =
// a normal hold, more = harder; the floor's give times this is how far the
// reading goes past the seat), or { push } in counts, and { noise } in
// counts on top of the key's own.
// .typed(k, down): a key typed in the page's window (pretend mode), so A/D
// and W/S switch timing (PAIRS) follows the real presses while recording.

// THE ONE PLACE that says which firmware a pretend keyboard has when none is
// asked for. "4.1" = what the bundled firmware is (Soul 2.19): Rapid Trigger +
// with the pressure part on stiff floors too. "4.0" = Soul 2.18, Rapid
// Trigger + as it first was. "" = the newest before 4.0.
export const FAKE_DEFAULT_FW = "4.1";
// The pretend firmwares that have Rapid Trigger +. rev: INFO byte 24 (the
// Soul version: 11 = 2.18, 12 = 2.19). stiff: the pressure part works on a
// stiff floor too (4.1)
export const FAKE_RTP_FW = { "4.0": { rev: 11, stiff: false }, "4.1": { rev: 12, stiff: true } };
// The floor of a pretend key when nothing else is said (counts per unit of force)
export const FAKE_FLOOR_GIVE = 14;

// One Rapid Trigger + row (18 bytes, docs/RAPID-TRIGGER-PLUS.md) from its
// fields; what is left out is 0. key: the key it belongs to (none: a free
// slot). sway (4.1): byte 15, which 4.0 leaves 0
export function encodeRtpRow(f = {}) {
  const b = new Uint8Array(RTP_ROW), seat = f.seat || 0;
  b.set([seat & 255, seat >> 8, f.spread, f.squash, f.noise, f.lead, f.score, f.step, f.seats, f.flags, f.clean, f.odd, f.wrongs, f.trim,
    f.key == null ? 0 : f.key + 1, f.sway, f.state, f.bits].map((v) => (v || 0) & 255));
  return b;
}

export function fakeKeyboard(opts = {}) {
  // 4.0, 4.1: Rapid Trigger +, on top of everything the newest has. rtp: what
  // this one's firmware is (null: none of it). stiff: its pressure part works
  // on a stiff floor too. A keyboard of the newest level without Rapid
  // Trigger + ("3.3") says the default's version
  const rtp = FAKE_RTP_FW[opts.fw || FAKE_DEFAULT_FW] || null, stiff = !!rtp?.stiff && opts.rtStiff !== false;
  const rev = (rtp || (opts.fw === "3.3" && FAKE_RTP_FW[FAKE_DEFAULT_FW]) || FAKE_RTP_FW["4.0"]).rev;
  if (opts.fw in FAKE_RTP_FW || opts.fw === "3.3") opts = { ...opts, fw: "" };
  const v208 = opts.fw !== "2.07";
  const v209 = v208 && opts.fw !== "2.08";
  const v210 = v209 && opts.fw !== "2.09"; // 2.10: 0xB5 live learning, 0xB7 USB speed
  const v211 = v210 && opts.fw !== "2.10"; // 2.11: 0xB8 Echo Guard
  const newest = !opts.fw || opts.fw === "newest" || (opts.fw !== "2.28" && +opts.fw.split(".")[1] >= 16);
  const stops = newest && !(+opts.fw?.split(".")[1] < 17); // 0xD6 [1] = 2 ends the bottom capture: Soul 2.17
  // Every key adjusts itself (0xB5 [1] = 3, byte 7 bit 1 and byte 20) and what
  // else the keys learned (0xBB): Soul 2.18 (INFO byte 24 = 11). opts.fw "2.17"
  // = a build from before
  const adjusts = stops && !(+opts.fw?.split(".")[1] < 18);
  // Counter-strafe practice: PAIRS also tells the last switch per pair
  // (opts.fw "2.11" = a 2.11 build from before it)
  const strafe = v211 && opts.fw !== "2.11";
  // 2.25: the actuation and Rapid Trigger keys (0xB5 byte 7 bit 0; opts.fw
  // "2.12" = a build from before them)
  const onboard = strafe && opts.fw !== "2.12";
  const keys30 = onboard && opts.fw !== "2.28"; // 3.0: 0xBE
  // 3.3: how it reads its keys and "always reading" (fake210.mjs), as a MAD68 HE
  // Limited or another MadLions V1 board, or a Keychron / Lemokey (not the three
  // that have no room for it) does. null: a board that has neither
  const board = opts.board?.name || "";
  const reads = opts.fw || opts.at32 || opts.instant ? null : !opts.board ? "mad" : /Keychron|Lemokey/.test(board) && !/Q0|Q6 HE (ISO|JIS)/.test(board) ? "keychron" : null;
  const blk = opts.block ? parseBlock(opts.block) : null;
  const a32 = opts.at32 || null, keysOf = a32 || opts.board; // opts.board: { numKeys, keymap, pairs } of a Keychron or Wooting build
  const N = blk ? blk.numKeys : keysOf?.numKeys || BOARD.numKeys;
  const P = BOARD.numProfiles;
  const okKey = (a, b) => (a < N && b < N ? [a, b] : [255, 255]);
  const st = {
    profile: 0,
    act: [...Array(P)].map(() => [...Array(N)].map(() => [116, 11, 11, 0])),
    soul: [...Array(P)].map(() => [...Array(N)].map(() => [FLAG.INTENT | FLAG.PRINT, 0, 0, 6, 8, 8])),
    keymap: [...Array(P)].map(() => (blk ? blk.keymap : keysOf?.keymap || BOARD.defaultKeymap).map((l) => [...l])),
    pairs: keysOf?.pairs ? [...keysOf.pairs, [255, 255], [255, 255], [255, 255], [255, 255]].slice(0, 4) : blk ? [okKey(blk.keys.a, blk.keys.d), okKey(blk.keys.w, blk.keys.s), [255, 255], [255, 255]]
      : [[31, 33], [17, 32], [255, 255], [255, 255]],
    options: opts.options ?? 0x0004, // libhmk default: 8000 Hz on high speed
    rec: false, recStart: 0, recMs: 0,
    rgb: [13, 0, 255, 210, 70, 255],
    bumpTrips: 0,
    lowest: 0, // bit per profile
    tournament: opts.tournament || 0, // left on by an older program (tournoff.mjs): flags (1 on, 2 keep SOCD)
    tourProfiles: opts.tourProfiles || 0, // the same per profile (2.10)
    nguard: 0b1111, // neighbour guard, bit per profile (on out of the box)
    echoOff: 0, echoCaught: 12, echoPassed: 3, echoChanged: 1,
    // Proof Recorder (2.11): fires, refused, marked, marked and refused
    trialFloor: 26, proof: [1840, 18, 34, 15], floorOn: 0, floorUnits: 0, // Echo Guard (2.11)
    learn: [...Array(P)].fill(0), // 2.10: per profile, bit 0 locked, bits 4-7 trim (signed); 2.18: bit 1 every key adjusts itself
    lastNear: 19, // the last key that should have fired (made up: R)
    lastEarly: 18, // the last key that fired early (made up: E)
    statsT0: -1e9, // when the idle measurement started (0xD6 reset)
    learned: [...Array(N)].map((_, k) => ({ speed: 6 + (k % 5 === 0 ? 3 : 0), firm: 38 + (k % 9 === 0 ? 8 : 0), rest: k % 4 })),
    presses: [...Array(N)].map((_, k) => (k * 13) % 120), misclicks: [...Array(N)].map((_, k) => (k % 9 === 0 ? 3 : 0)),
    // 2.18, what else each key learned (0xBB): rt = its let-go distance
    // (signed, on top of the key's own), depth = how deep it is usually
    // pressed, back = how careful per kind (speed, slow press, let-go), ev =
    // what it did that was no press (fastest, deepest, bounce), trial = bit
    // per kind on trial after a step lower
    more: [...Array(N)].map(() => ({ rt: 0, depth: 0, back: [0, 0, 0], ev: [0, 0, 0], trial: 0 })),
    qstop: [...Array(P)].map(() => ({ mask: 0, ms: 40 })), qcount: 0,
    multi: [...Array(P)].map(() => []),
    // advanced keys, 32 x 12 bytes per profile; SOCD pairs are Null Binds
    // in them, as on the real keyboard (fw/src/soul.c soul_write_socd)
    ak: [...Array(P)].map(() => [...Array(32)].map(() => new Uint8Array(12))),
    // macro nodes, 128 x 4 bytes per profile (keycode, action+delay, next = none)
    macros: [...Array(P)].map(() => Uint8Array.from({ length: 128 * 4 }, (_, i) => (i % 4 === 3 ? 255 : 0))),
    tick: [...Array(P)].fill(30),
    gpButtons: [...Array(P)].map(() => new Array(N).fill(0)),
    gpOptions: [...Array(P)].map(() => [4, 20, 85, 95, 165, 170, 255, 255, 0x09]),
    keyColors: [...Array(N)].map((_, k) => [255, (k * 7) & 255, 0]),
    capsHsv: [0, 0, 200], layerHsv: [...Array(BOARD.numLayers - 1)].map((_, l) => [40 * (l + 1), 255, 200]), rgbIdle: 0,
    t0: Date.now(),
    // 2.10 USB speed (usbspeed.mjs): setting, link high speed now, the last
    // try fell back, this start on the high-speed port. opts.usb overrides.
    usb: { setting: 0, high: 0, fell: 0, hsPort: 0, ...(opts.usb || {}) },
    // 4.0 Rapid Trigger +: the options byte and a row per slot (key + 1 at 14: 0 = free)
    rtp: { opts: 0, rows: [...Array(rtp ? Math.max(1, Math.min(8, opts.rtSlots ?? 8)) : 0)].map(() => new Uint8Array(RTP_ROW)) },
  };
  const now = () => Date.now() - st.t0;
  // 2.18: a learner that tends lower has made-up keys to show (MAD68 numbers):
  // W lower and finer with nothing in its way, A on trial after a step lower,
  // D careful after a misclick, Q held up by a resting finger that sinks, E by
  // a brush, Space by the finger's bounce, S as low as it goes
  if (adjusts) for (const [k, learned, more] of [
    [17, { speed: 5, firm: 26 }, { rt: -4, depth: 180 }],
    [31, { firm: 32 }, { rt: -2, depth: 170, trial: 2 }],
    [33, {}, { depth: 176, back: [2, 0, 0] }],
    [16, {}, { depth: 150, ev: [0, 29, 0] }],
    [18, {}, { depth: 140, ev: [6, 0, 0], back: [0, 1, 0] }],
    [61, {}, { rt: 1, depth: 230, ev: [0, 0, 9] }],
    [32, { speed: 4, firm: 13 }, { rt: -8, depth: 185 }],
  ]) if (k < N) { Object.assign(st.learned[k], learned); Object.assign(st.more[k], more); }
  // What a key plays with (core/soul_core.c lp_firm, lp_rt, lp_plain,
  // lp_effective_key), and the 9 bytes of 0xBB
  const lpFirm = (firm, m, point) => {
    let f = Math.max(13, Math.min(51, firm));
    if (m.ev[1]) f = Math.max(f, Math.min(m.ev[1] + 8, 38));
    return Math.min(255, Math.max(f, point + 2));
  };
  const lpRt = (m, own) => (own ? Math.max(3, Math.min(255, Math.max(own + m.rt, m.ev[2] ? m.ev[2] + Math.min(3, Math.max(1, Math.floor(m.ev[2] / 3))) : 0))) : 0);
  const learnedKey = (k) => {
    const p = st.profile, m = st.more[k], l = st.learned[k], [point, rtDown, rtUp] = st.act[p][k], u = st.soul[p][k];
    const all = !!(st.learn[p] & 2), menu = st.keymap[p][0][k] >= 0xa0;   // (layer, profile and menu keys never learn)
    const lp = !menu && (!!(st.lowest >> p & 1) || (all && !!(u[0] & (FLAG.INTENT | FLAG.ULTRA))));
    // (over: stricter, or a deeper slow press, than where a key starts: 6 units/ms, 0.6 mm and a step)
    const out = { letGoLearned: m.rt, depth: m.depth, careful: { speed: m.back[0], slow: m.back[1], letGo: m.back[2] },
      seen: { speed: m.ev[0], deep: m.ev[1], bounce: m.ev[2] }, trial: { speed: m.trial & 1, slow: m.trial & 2, letGo: m.trial & 4 },
      over: { speed: l.speed > 6, slow: l.firm >= 41 } };
    if (!lp && !(all && !menu)) return out;
    const rest = Math.min(l.rest, 20), early = Math.max(6, rest + 2), top = Math.max(Math.min(rest, early - 1), u[1]);
    if (lp) out.slow = lpFirm(l.firm, m, Math.max(early, top + 1));
    else { out.slow = Math.min(point, lpFirm(l.firm, m, top)); out.plain = true; }   // (never deeper than its own point)
    out.letGo = rtDown ? lpRt(m, rtUp || rtDown) : lp ? lpRt(m, (u[5] || 8) - 1) + 1 : 0;
    out.lift = lp && !rtDown;   // (its let-go is the lift: it has no Rapid Trigger)
    return out;
  };
  // 2.10 tools (fake210.mjs): event log, traces, Tournament per profile, USB
  // link; opts.fw "2.09" -> without them
  const setRate = (slower) => { st.options = optionsWithRate(st.options, RATES[slower]); opts.onOptions?.(st.options); };
  const fx = v209 && opts.fw !== "2.09" ? fake210({ N, P, now, st, setRate, reads }) : null;
  // SOCD pairs are Null Binds on the base layer (behaviour <-> SOCD mode as
  // soul.c socd_to_behavior / socd_from_behavior)
  const NB_OF = { 1: 0, 2: 4, 3: 1, 4: 2, 5: 3 }, MODE_OF = [SOCD.LAST, SOCD.FIRST, SOCD.SECOND, SOCD.NEUTRAL, SOCD.DEEPER];
  const nbList = (p) => st.ak[p].filter((x) => x[2] === AK.NULL_BIND && x[0] === 0).map((x) => ({ a: x[1], b: x[3], mode: MODE_OF[x[4]] ?? SOCD.OTHER }));
  // Same rules as the firmware (soul_write_socd): a key is in one advanced
  // key per layer; a key with another kind (tap-hold, full press...) refuses
  const setSocd = (p, a, b, mode, replace) => {
    if (p >= P || a >= N || b >= N || a === b || mode > 5) return [4, [255, 255]];
    const aks = st.ak[p];
    const uses = (x, k) => x[1] === k || (x[2] === AK.NULL_BIND && x[3] === k);
    const isPair = (x) => x[2] === AK.NULL_BIND && x[0] === 0 && ((x[1] === a && x[3] === b) || (x[1] === b && x[3] === a));
    let idx = -1, free = -1;
    const remove = [];
    for (let i = 0; i < aks.length; i++) {
      const x = aks[i];
      if (x[2] === AK.NONE) { if (free < 0) free = i; continue; }
      if (isPair(x)) { idx = i; continue; }
      if (mode === 0 || x[0] !== 0 || !(uses(x, a) || uses(x, b))) continue;
      if (x[2] !== AK.NULL_BIND) return [2, [x[1], 255]];
      if (!replace) return [1, [x[1], x[3]]];
      remove.push(i);
    }
    if (mode !== 0 && idx < 0) {
      idx = free;
      if (idx < 0 && remove.length) idx = remove.pop();
      if (idx < 0) return [3, [255, 255]];
    }
    for (const i of remove) aks[i] = new Uint8Array(12);
    if (idx >= 0) { const x = new Uint8Array(12); if (mode !== 0) x.set([0, a, AK.NULL_BIND, b, NB_OF[mode], 0]); aks[idx] = x; }
    return [0, [255, 255]];
  };
  // Rapid Trigger + as the firmware keeps it (fw/src/soul_plus.c, core/soul_rtp.c):
  // a key forgets everything but which key it is and its trim. (4.1 starts
  // `sway` at one count, 64; 4.0 has nothing in that byte)
  const rtpForget = (row) => { const key1 = row[14], trim = row[13]; row.fill(0); row[14] = key1; row[13] = trim; row[7] = 2; row[4] = 16; row[15] = rtp.rev >= 12 ? 64 : 0; };
  // The keys that have it: a slot whose key lost the flag (in the profile that
  // is on) is given back, then the flagged keys, lowest first, each take a free
  // one. A key that has a slot keeps it. (The firmware does this four times a
  // second; here before each 0xBF answer.)
  const rtpRefresh = () => {
    const soul = st.soul[st.profile], rows = st.rtp.rows;
    for (const row of rows) { const k = row[14] - 1; if (k < 0 || k >= N || !(soul[k][0] & FLAG.RTP)) row[14] = 0; }
    for (let k = 0; k < N; k++) {
      if (!(soul[k][0] & FLAG.RTP) || rows.some((row) => row[14] === k + 1)) continue;
      const free = rows.find((row) => !row[14]);
      if (!free) break;
      free[13] = 0; free[14] = k + 1; rtpForget(free);
    }
  };
  const recSeconds = () => (st.rec ? (now() - st.recStart) / 1000 : st.recMs / 1000);
  // Made-up typing: the movement keys get the most strokes
  const strokesFor = (k) => {
    if (opts.strokes) return Math.floor(opts.strokes(k, recSeconds())); // tests
    const busy = { 17: 6, 31: 9, 32: 4, 33: 9, 61: 3, 44: 2, 30: 1 }[k] || (k % 7 === 0 ? 1 : 0);
    return Math.floor(recSeconds() * busy * 0.8);
  };
  const stats = (k) => {
    const n = strokesFor(k);
    if (!n) return [0, 0, 0, 0, 0, 0, 2 + (k % 3), 0, 0, 0];
    const s = st.soul[st.profile][k];
    const intentOn = s[0] & (FLAG.INTENT | FLAG.ULTRA);
    const depth = 150 + ((k * 37) % 90);
    const fires = intentOn ? Math.min(255, Math.floor(n * 0.7)) : 0;
    return [n & 255, n >> 8, depth, 18 + (k % 9), 40 + (k % 30), 45 + (k % 25), 2 + (k % 3), 20 + (k % 15),
      fires, k === 44 ? Math.floor(fires / 3) : 0];
  };
  const suggest = (k) => {
    const s = stats(k);
    const n = s[0] | (s[1] << 8);
    if (n < 8) return [0, 73, 11, 11, 6, 8, 8, 0, 0, 0];
    const depth = s[2], wob = s[6], down = s[4], up = s[5];
    const ap = Math.max(8, Math.min(200, Math.max(wob + 11, Math.round((wob + 11 + depth / 3) / 2))));
    const rt = Math.max(4, Math.min(36, Math.max(Math.floor(depth / 8), wob + 2)));
    // as kp_suggest (round 5): the let-go and the Intent speed no stricter
    // than the Soul defaults (0.17 mm, 6 units/ms) unless the key misfired
    const rtUp = Math.min(11, up > down ? Math.max(4, Math.floor((rt * 3) / 4)) : rt);
    const half = Math.max(4, Math.min(60, Math.floor(down / 2)));
    let itSpeed = Math.min(half, 6);
    let itPoint = Math.max(6, Math.min(40, wob + 6));
    let flags = 0;
    if (s[8] >= 5 && s[9] * 5 > s[8]) {
      itSpeed = Math.min(60, Math.floor((half * 3) / 2) + 1);
      itPoint = Math.min(40, itPoint + 4);
      flags |= 2;
    } else if (wob + 2 <= 6) flags |= 1;
    let top = wob + 1;
    if (flags & 1 && top > 5) top = 5;
    if (top > itPoint - 4) top = itPoint - 4;
    top = Math.max(0, Math.min(30, top));
    const bottom = depth >= 235 ? Math.max(2, Math.min(6, 256 - depth)) : 0;
    return [1, ap, rt, rtUp, itSpeed, itPoint, rtUp, flags, top, bottom];
  };
  const madeUpChanges = (p) => Math.floor(recSeconds() * (p === 0 ? 1.6 : 0.6));
  // Typed keys (the page passes on the letter keys typed in its window): once
  // a pair's key is typed while Key Print records, that pair's switches are
  // the typed ones (a gap: the other key went up at most 250 ms before; both
  // held: the old key goes up while the new one is down)
  const typedPair = [], typedDown = new Map(), typedUp = new Map();
  const typed = (k, down) => {
    const t = now();
    if (down) { if (typedDown.has(k)) return; typedDown.set(k, t); }
    else { if (!typedDown.has(k)) return; typedDown.delete(k); typedUp.set(k, t); }
    if (!st.rec) return;
    const p = st.pairs.findIndex(([a, b]) => a !== 255 && (a === k || b === k));
    if (p < 0) return;
    const [a, b] = st.pairs[p], o = k === a ? b : a;
    const s = (typedPair[p] ||= { n: 0, base: madeUpChanges(p), last: [0, 255], both: null });
    const hit = (ms, to) => { s.n++; s.last = [Math.round(ms), to]; };
    if (down) {
      if (typedDown.has(o)) s.both = { to: k, t };
      else if (typedUp.has(o) && t - typedUp.get(o) <= 250) hit(t - typedUp.get(o), k);
    } else if (s.both && s.both.to === o && typedDown.has(o)) { hit(-(t - s.both.t), o); s.both = null; }
  };
  const pairInfo = (p) => {
    const [a, b] = st.pairs[p];
    if (a === 255) return [255, 255, 0, 0, 0, 0, 0, 0, 0, 0, SOCD.UNKNOWN];
    const changes = typedPair[p] ? typedPair[p].base + typedPair[p].n : madeUpChanges(p);
    const overlaps = Math.floor(changes * (p === 0 ? 0.45 : 0.1));
    const ov = p === 0 ? 14 : 55;
    let socd = SOCD.UNKNOWN;
    if (changes >= 8) socd = overlaps * 4 < changes ? SOCD.NONE : ov >= 40 ? SOCD.DEEPER : SOCD.LAST;
    return [a, b, changes & 255, changes >> 8, overlaps & 255, overlaps >> 8, ov, 0, 60, 0, socd];
  };
  // The last switch of a pair (made up): direction alternates, the time
  // goes round a list of gaps (> 0) and both-held times (< 0) in ms
  const SWITCH_MS = [12, -8, 31, 4, -26, 16, -3, 47, 9, -14, 22, 0];
  const lastSwitch = (p) => {
    const i = pairInfo(p), n = i[2] | (i[3] << 8);
    if (i[0] === 255 || !n) return [0, 255];
    if (typedPair[p]) return typedPair[p].last;
    return [SWITCH_MS[(n + p * 5) % SWITCH_MS.length], n % 2 ? i[1] : i[0]];
  };
  // Live: a key or two moving now and then
  // Q, W, E and A are brushed now and then (a slow, shallow dip that never
  // fires), W and E sometimes stop just short of firing (a near miss).
  // After a key-stats reset (Check my keys): 5 s still, then every key is
  // pressed to the floor once in turn; key 50 only goes part of the way.
  const live = (k) => {
    const ap = st.act[st.profile][k][0];
    const since = now() - st.statsT0;
    if (since >= 0 && since < 5000) return [(k * 3) % 2, 0];
    const at = since - 5500 - k * 45;
    if (since >= 5000 && since < 5500 + N * 45 + 400) {
      const travel = at > 0 && at < 260 ? Math.round(Math.sin((at / 260) * Math.PI) * (k === 50 ? 170 : 255)) : 0;
      return [travel, travel >= ap ? 1 : 0];
    }
    const t = now() / 1000;
    const pos = t * (0.7 + (k % 5) * 0.13) + k * 0.37, phase = pos % 6, cycle = Math.floor(pos / 6);
    const brush = [16, 17, 18, 31].includes(k) && cycle % 3 === 1, near = (k === 17 || k === 18) && cycle % 3 === 2;
    const peak = brush ? Math.round(ap * 0.4) : near ? Math.round(ap * 0.88) : 230;
    const dur = brush ? 0.6 : 0.35;
    const travel = phase < dur ? Math.round(Math.sin((phase / dur) * Math.PI) * peak) : (k * 3) % 3;
    const s = st.soul[st.profile][k];
    const intentOn = s[0] & (FLAG.INTENT | FLAG.ULTRA) && !brush && !near;
    const point = s[0] & FLAG.ULTRA ? 6 : s[4];
    const pressed = intentOn ? travel >= point && phase < 0.3 : travel >= ap;
    return [travel, (pressed ? 1 : 0) | (pressed && intentOn ? 2 : 0) | (phase < 0.12 && travel > 4 && !brush ? 4 : 0)];
  };
  // 2.08 key stats (made up): the bottom row is noisy (as with a moving
  // lighting effect), Caps a little, key 23 (I) has a weak magnet
  const keyStat = (k) => {
    const rest = 1980 + ((k * 37) % 70), span = k === 23 ? 470 : 820 + ((k * 53) % 90) - 45;
    const bottomRow = k >= 58 && N === 68 && st.rgb[0] > 5 && st.rgb[3] > 60;
    const pp = bottomRow ? 14 + (k % 6) : k === 30 ? 8 : 3 + (k % 3);
    const sd = bottomRow ? 22 + (k % 5) : k === 30 ? 12 : 4 + (k % 3);
    return [rest & 255, rest >> 8, (rest - span) & 255, (rest - span) >> 8, pp, sd, Math.round(pp * 1.1), 0];
  };

  // Sensor readings (ANALOG_INFO, command 5): rest and span from keyStat,
  // a little noise (its peak-to-peak), keys the pretend hand holds at the
  // bottom, and the carry-over of opts.ghost onto the next key
  const ghost = Math.max(0, Math.min(1, +opts.ghost || 0));
  const hand = new Map();   // key -> { force, push, noise } of the finger holding it down
  // How far past its seat a held key reads: the hand's push, through a floor that gives
  const squash = (k) => {
    const h = hand.get(k), fl = opts.floor || globalThis.pretendFloor, give = fl?.keys?.[k]?.give ?? fl?.give ?? FAKE_FLOOR_GIVE;
    return h ? [h.push ?? (h.force || 0) * give, (h.noise || 0) + (fl?.keys?.[k]?.noise ?? fl?.noise ?? 0)] : [0, 0];
  };
  let seed = 0x50f1;
  const rnd = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32;
  const restSpan = (k) => { const s = keyStat(k), rest = s[0] | (s[1] << 8); return [rest, rest - (s[2] | (s[3] << 8)), s[4]]; };
  const analog = (k) => {
    const [rest, span, pp] = restSpan(k);
    const carry = k > 0 && hand.has(k - 1) ? ghost * restSpan(k - 1)[1] : 0;
    // (tests: a stuck key, a desk or a finger as counts toward "pressed" on
    // key k, extra noise, or the cable pulled; deskcheck.mjs)
    const d = opts.desk || globalThis.pretendDesk;
    const [push, wobble] = squash(k);
    const adc = Math.round(rest - (hand.has(k) ? span + push : 0) - carry - (d?.shift?.[k] || 0) + (rnd() - 0.5) * (pp + wobble + (d?.noise?.[k] || 0)));
    const f = (rest - adc) / span;
    return [adc & 255, adc >> 8, f < 0.02 ? 0 : Math.min(255, Math.round(f * 255))];
  };

  const transport = async (out) => {
    await new Promise((r) => setTimeout(r, 2));
    if ((opts.desk || globalThis.pretendDesk)?.gone) throw new Error("the keyboard did not answer");
    const r = new Uint8Array(64);
    const id = out[0];
    r[0] = id;
    const refuse = () => { r[0] = 0xff; return r; };
    const part = typeof opts.part === "function" ? opts.part() : opts.part;
    if (part === "setup" && ((id >= 0xcf && id <= 0xd1) || (id >= 136 && id <= 141))) return refuse();
    if (opts.fw === "small" && ([0xcf, 0xd0, 0xd1, 0xd2, 0xd3, 0xd4, 0xb1, 0xb9].includes(id) || (id >= 136 && id <= 141))) return refuse();
    switch (id) {
      case CMD.FIRMWARE_VERSION: r[1] = 0x01; r[2] = 0x02; break;
      case CMD.GET_PROFILE: r[1] = st.profile; break;
      case CMD.GET_SERIAL:
        if (opts.serial === null) return refuse();
        r.set([...(opts.serial || "50524554454E440000000001")].map((c) => c.charCodeAt(0)), 1);
        break;
      // libhmk options (polling rate: app/polling.mjs); opts.onOptions keeps
      // them across a pretend reconnect
      case CMD.GET_OPTIONS: r[1] = st.options & 255; r[2] = st.options >> 8; break;
      case CMD.SET_OPTIONS: st.options = out[1] | (out[2] << 8); opts.onOptions?.(st.options); break;
      case CMD.BOOTLOADER: case CMD.REBOOT: case CMD.RECALIBRATE: break;
      case CMD.FACTORY_RESET:
        st.rtp.opts = 0;
        for (let p = 0; p < P; p++) for (let k = 0; k < N; k++) {
          st.act[p][k] = [116, 11, 11, 0];
          st.soul[p][k] = [FLAG.INTENT | FLAG.PRINT, 0, 0, 6, 8, 8];
          st.ak[p] = st.ak[p].map(() => new Uint8Array(12));
        }
        break;
      case CMD.GET_ACTUATION_MAP: {
        const [p, off] = [out[1], out[2]];
        if (p >= P || off >= N) return refuse();
        for (let i = 0; i < Math.min(15, N - off); i++) r.set(st.act[p][off + i], 1 + i * 4);
        break;
      }
      case CMD.SET_ACTUATION_MAP: {
        const [p, off, len] = [out[1], out[2], out[3]];
        if (p >= P || off + len > N || len > 15) return refuse();
        for (let i = 0; i < len; i++) st.act[p][off + i] = [...out.slice(4 + i * 4, 8 + i * 4)];
        break;
      }
      case CMD.GET_KEYMAP: {
        const [p, l, off] = [out[1], out[2], out[3]];
        if (p >= P || l >= BOARD.numLayers || off >= N) return refuse();
        r.set(st.keymap[p][l].slice(off, off + 63), 1);
        break;
      }
      case CMD.SET_KEYMAP: {
        const [p, l, off, len] = [out[1], out[2], out[3], out[4]];
        if (p >= P || l >= BOARD.numLayers || off + len > N) return refuse();
        for (let i = 0; i < len; i++) st.keymap[p][l][off + i] = out[5 + i];
        break;
      }
      case CMD.GET_RGB: if (opts.instant) return refuse(); r.set([...st.rgb.slice(0, 5), BOARD.effects.length, 255, st.rgb[5]], 1); break;
      case CMD.SET_RGB: if (out[1] >= BOARD.effects.length) return refuse(); st.rgb = [...out.slice(1, 7)]; break;
      case CMD.SOUL_INFO: {
        r.set([83, 79, 85, 76, 3, a32 ? 110 : N, P, 4, st.rec ? 1 : 0], 1);   // (Soul AT32 has room for 110 keys, whatever its wiring says)
        const s = Math.floor(recSeconds());
        r.set([s & 255, (s >> 8) & 255, 0, 0, st.bumpTrips, 0, 0, 6, 4000 & 255, 4000 >> 8, a32 ? 2 : blk ? 1 : 0, 1, 1, st.tournament, onboard ? (adjusts ? rev : stops ? 10 : newest ? 9 : opts.fw < "2.15" ? 7 : 8) : strafe ? 5 : v211 ? 4 : v210 ? 3 : v209 ? 2 : v208 ? 1 : 0], 10);
        if (v211) { r[27] = 1; r[28] = 1; }
        // 3.0: the switches can be picked (0xBD, fake210.mjs)
        if (onboard && fx) { r[29] = 1; const um = (st.sw.t20 || 200) * 20; r[18] = um & 255; r[19] = um >> 8; }
        // ?pretend=small: a small Soul image (small.mjs), which refuses what it leaves out
        if (opts.fw === "small") { r[21] = 0; r[28] = 0; r[58] = 0x53; r[59] = 0x4c; r[60] = 63; }
        if (part === "setup" || part === "everyday") { r[58] = 0x53; r[59] = 0x4c; r[60] = part === "setup" ? 7 : 64; }
        if (part === "setup") r[21] = 0;   // (as fw/ does without Lowest point mode)
        if (opts.instant) r[25] = 5;
        // 4.0: Rapid Trigger +, and how many keys can have it at once
        if (rtp) { r[30] = 1; r[31] = st.rtp.rows.length; }
        break;
      }
      case 0xce: { // board block
        if (!blk) { r.set([0, 0, 0], 1); break; }
        const off = out[1] | (out[2] << 8);
        const part = opts.block.subarray(off, off + 56);
        r.set([opts.block.length & 255, opts.block.length >> 8, part.length], 1);
        r.set(part, 4);
        break;
      }
      case CMD.SOUL_GET_KEYS: {
        const [p, off] = [out[1], out[2]];
        if (p >= P || off >= N) return refuse();
        for (let i = 0; i < Math.min(10, N - off); i++) r.set(st.soul[p][off + i], 1 + i * 6);
        break;
      }
      case CMD.SOUL_SET_KEYS: {
        const [p, off, len] = [out[1], out[2], out[3]];
        if (p >= P || off >= N || len > 10 || len > N - off) return refuse();
        for (let i = 0; i < len; i++) {
          const k = [...out.slice(4 + i * 6, 10 + i * 6)];
          if (k[1] + k[2] > 200) return refuse();
          k[0] &= rtp ? 15 : 7;   // (unknown flag bits are dropped: bit 3 is Rapid Trigger +, 4.0)
          st.soul[p][off + i] = k;
        }
        break;
      }
      case CMD.KEY_PRINT:
        if (out[1] === 1) { st.rec = true; st.recStart = now(); typedPair.length = 0; }
        else if (out[1] === 0) { if (st.rec) st.recMs = now() - st.recStart; st.rec = false; }
        else return refuse();
        r[1] = st.rec ? 1 : 0;
        break;
      case CMD.KP_STATS:
        for (let i = 0; i < Math.min(6, N - out[1]); i++) r.set(stats(out[1] + i), 1 + i * 10);
        break;
      case CMD.KP_SUGGEST:
        for (let i = 0; i < Math.min(6, N - out[1]); i++) r.set(suggest(out[1] + i), 1 + i * 10);
        break;
      case CMD.KP_APPLY: {
        const p = out[1];
        let n = 0;
        for (let k = 0; k < Math.min(N, 72); k++) { // (the bitmap has 9 bytes, as fw/src/soul.c)
          if (!(out[2 + (k >> 3)] & (1 << (k & 7)))) continue;
          const g = suggest(k);
          if (!g[0]) continue;
          st.act[p][k] = [g[1], g[2], g[3], 0];
          const s = st.soul[p][k];
          let f = s[0] | (out[11] & 1 ? FLAG.INTENT : 0);
          if (out[11] & 4) f = g[7] & 1 ? f | FLAG.ULTRA : f & ~FLAG.ULTRA;
          st.soul[p][k] = out[11] & 2 ? [f, g[8], g[9], g[4], g[5], g[6]] : [f, s[1], s[2], g[4], g[5], g[6]];
          n++;
        }
        r[1] = n;
        break;
      }
      case CMD.PAIRS:
        if (out[1] === 1) for (let p = 0; p < 4; p++) st.pairs[p] = [out[2 + p * 2], out[3 + p * 2]];
        for (let p = 0; p < 4; p++) r.set(pairInfo(p), 1 + p * 11);
        if (strafe) {
          for (let p = 0; p < 4; p++) {
            const [ms, to] = lastSwitch(p);
            r[45 + p * 2] = ms & 255; r[46 + p * 2] = (ms >> 8) & 255; r[53 + p] = to;
          }
          r[57] = 1; r[58] = CMD.PAIRS;
        } else r[57] = 1; // what an older build's leftover bytes can look like
        break;
      case CMD.APPLY_SOCD: {
        let mode = out[3];
        if (mode === SOCD.UNKNOWN) mode = pairInfo(out[2])[10];
        if (mode === SOCD.UNKNOWN) return refuse();
        const [a, b] = st.pairs[out[2]];
        if (setSocd(out[1], a, b, mode, false)[0] !== 0) return refuse();
        r[1] = mode;
        break;
      }
      case CMD.SOCD_STATE:
        if (out[1] >= P) return refuse();
        st.pairs.forEach(([a, b], p) => {
          const e = nbList(out[1]).find((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a));
          let m = e ? e.mode : 0;
          if (e && e.a === b && (m === 3 || m === 4)) m = 7 - m;
          r.set([a, b, m], 1 + p * 3);
        });
        break;
      case CMD.SOCD_SET: {
        const [res, clash] = setSocd(out[1], out[2], out[3], out[4], out[5] === 1);
        r[1] = res; r[2] = clash[0]; r[3] = clash[1];
        break;
      }
      case CMD.SOCD_LIST: {
        if (out[1] >= P) return refuse();
        const all = nbList(out[1]), list = all.slice(out[2], out[2] + 20);
        r[1] = all.length; r[2] = list.length;
        list.forEach((x, i) => r.set([x.a, x.b, x.mode], 3 + i * 3));
        break;
      }
      case CMD.LIVE:
        for (let i = 0; i < Math.min(31, N - out[1]); i++) r.set(live(out[1] + i), 1 + i * 2);
        break;
      case CMD.ANALOG_INFO:
        if (out[1] >= N) return refuse();
        for (let i = 0; i < Math.min(21, N - out[1]); i++) r.set(analog(out[1] + i), 1 + i * 3);
        break;
      case CMD.LP_GET: {
        const off = out[1];
        if (off >= N) return refuse();
        const n = Math.min(8, N - off);
        r.set([st.lowest, st.profile, n], 1);
        for (let i = 0; i < n; i++) {
          const k = off + i, l = st.learned[k];
          r.set([l.speed, l.firm, l.rest, st.presses[k] & 255, st.presses[k] >> 8, st.misclicks[k] & 255, st.misclicks[k] >> 8], 4 + i * 7);
        }
        break;
      }
      case CMD.RTP: { // Rapid Trigger + (4.0): 0 read from slot [2], 1 forget key [2] (255: all), 2 set the options
        if (!rtp) return refuse();
        rtpRefresh();
        const rows = st.rtp.rows, v = out[2];
        let slot = 0;
        if (out[1] === 0) slot = v;
        else if (out[1] === 1) { for (const row of rows) if (v === 255 || v + 1 === row[14]) rtpForget(row); }
        else if (out[1] === 2 && !(v & ~RTP_OPT.FLOOR_ONLY)) st.rtp.opts = v;
        else return refuse();
        // (4.1: bit 7 says the stiff floor's way is in this firmware. It is not a saved option)
        r.set([rows.length, st.rtp.opts | (stiff ? RTP_HAS_STIFF : 0), RTP_ROW], 1);
        for (let n = 0; n < RTP_ROWS && slot < rows.length; n++, slot++) r.set(rows[slot], 4 + n * RTP_ROW);
        break;
      }
      case CMD.LP_SET:
        if (out[1] >= P || out[2] > 1) return refuse();
        st.lowest = out[2] ? st.lowest | (1 << out[1]) : st.lowest & ~(1 << out[1]);
        r[1] = st.lowest;
        break;
      case CMD.LP_RESET:
        if (out[1] !== 255 && out[1] >= N) return refuse();
        for (let k = 0; k < N; k++) if (out[1] === 255 || out[1] === k) {
          st.learned[k] = { speed: 6, firm: 38, rest: 0 }; st.presses[k] = 0; st.misclicks[k] = 0;
          st.more[k] = { rt: 0, depth: 0, back: [0, 0, 0], ev: [0, 0, 0], trial: 0 };
        }
        break;
      case CMD.LP_MORE: { // 2.18: what else the keys learned
        const off = out[1];
        if (!adjusts || off >= N) return refuse();
        let bits = 0;
        st.learn.forEach((v, p) => { if (v & 2) bits |= 1 << p; });
        return encodeLearned({ bits, current: st.profile, keys: [...Array(Math.min(6, N - off))].map((_, i) => learnedKey(off + i)) });
      }
      case CMD.QSTOP: {
        const p = out[1];
        if (p >= P || out[2] > 1) return refuse();
        if (out[2] === 1) {
          if (out[3] >> 4 || !out[4] || out[4] > 150) return refuse();
          st.qstop[p] = { mask: out[3], ms: out[4] };
        }
        r.set([st.qstop[p].mask, st.qstop[p].ms, st.qcount & 255, st.qcount >> 8], 1);
        break;
      }
      case CMD.MULTI: {
        const p = out[1];
        if (p >= P || out[2] > 1) return refuse();
        if (out[2] === 1) {
          const list = [];
          for (let i = 0; i < 4; i++) {
            const [key, count, gap] = out.slice(3 + i * 3, 6 + i * 3);
            if (key === 255) continue;
            if (key >= N || count < 2 || count > 8 || gap < 5 || gap > 50 || list.some((m) => m.key === key)) return refuse();
            list.push({ key, count, gap });
          }
          st.multi[p] = list;
        }
        for (let i = 0; i < 4; i++) { const m = st.multi[p][i]; r.set(m ? [m.key, m.count, m.gap] : [255, 0, 0], 1 + i * 3); }
        break;
      }
      case CMD.TOURNAMENT:
        if (fx) { if (!fx.tournament(out, r)) return refuse(); break; }
        if (out[1] > 1 || (out[1] === 1 && out[2] > (v208 ? 3 : 1))) return refuse();
        if (out[1] === 1) st.tournament = out[2];
        r[1] = st.tournament;
        break;
      case CMD.SET_PROFILE:
        if (!v208 || out[1] >= P) return refuse();
        st.profile = out[1]; r[1] = st.profile;
        break;
      case CMD.MISCLICK: {
        if (!v208 || (out[1] !== 255 && out[1] >= N)) return refuse();
        const k = out[1] === 255 ? st.lastEarly : out[1];
        if (k === 255) { r[1] = 255; break; }
        const l = st.learned[k];
        st.learned[k] = { ...l, speed: Math.min(12, l.speed + 1), firm: Math.min(80, l.firm + 4) };
        st.misclicks[k]++;
        // (2.18: the step back makes the key more careful, and ends its trial:
        // how strict it is, or the one point of a key without early presses)
        const kind = learnedKey(k).plain ? 1 : 0;
        st.more[k].back[kind] = Math.min(3, st.more[k].back[kind] + 1); st.more[k].trial &= ~(1 << kind);
        if (out[1] === 255) st.lastEarly = 255;
        fx?.mark(k, st.learned[k].speed);
        r[1] = k;
        break;
      }
      case CMD.LEARN: {
        if (!v210 || out[1] > (adjusts ? 3 : 2)) return refuse();
        if (out[1] === 2) {
          const k = st.lastNear;
          if (k === 255 || !(st.lowest >> st.profile & 1) || st.learn[st.profile] & 1 || st.tournament & 1) { r[1] = 255; break; }
          st.lastNear = 255; // marked once
          const l = st.learned[k];
          st.learned[k] = { ...l, speed: Math.max(4, l.speed - 1) };
          r[1] = k; r[2] = st.learned[k].speed;
          break;
        }
        const trim = (out[4] << 24) >> 24;
        if (out[1] === 1) {
          if (out[2] >= P || out[3] & ~1 || trim < -4 || trim > 4) return refuse();
          st.learn[out[2]] = ((trim & 15) << 4) | out[3] | (st.learn[out[2]] & 2);   // (the 2.18 switch is not this call's to change)
        }
        // 2.18: every key adjusts itself in profile [2], or not; answers as a read
        if (out[1] === 3) {
          if (out[2] >= P || out[3] > 1) return refuse();
          st.learn[out[2]] = (st.learn[out[2]] & ~2) | (out[3] ? 2 : 0);
        }
        let locked = 0, all = 0;
        st.learn.forEach((v, p) => { if (v & 1) locked |= 1 << p; if (v & 2) all |= 1 << p; r[8 + p] = ((v << 24) >> 28) & 255; });
        r.set([st.lowest, locked, st.profile, (locked >> st.profile & 1) | (st.tournament & 1), 1, P, (onboard ? 1 : 0) | (adjusts ? 2 : 0)], 1);
        if (adjusts) r[20] = all;
        break;
      }
      case CMD.NEIGHBOUR:
        if (!v208 || out[1] >= P || out[2] > 1 || out[3] > 1) return refuse();
        if (out[2] === 1) st.nguard = out[3] ? st.nguard | (1 << out[1]) : st.nguard & ~(1 << out[1]);
        r[1] = st.nguard;
        break;
      case 0xb9: { // Proof Recorder (2.11)
        if (!v211 || out[1] > 3 || (out[1] === 1 && out[2] > 128) || (out[1] === 3 && (out[2] >= P || out[3] > 1 || out[4] > 128))) return refuse();
        if (out[1] === 1) { st.trialFloor = out[2]; st.proof = [0, 0, 0, 0]; }
        if (out[1] === 2) st.proof = [0, 0, 0, 0];
        if (out[1] === 3) { st.floorOn = out[3] ? st.floorOn | (1 << out[2]) : st.floorOn & ~(1 << out[2]); if (out[3]) st.floorUnits = out[4]; }
        r[1] = st.trialFloor;
        st.proof.forEach((v, i) => r.set([v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24], 2 + 4 * i));
        r[18] = st.floorUnits; r[19] = st.floorOn; r[20] = 26;
        break;
      }
      case 0xb8: { // Echo Guard (2.11)
        if (!v211 || out[1] >= P || out[2] > 2 || (out[2] === 1 && out[3] > 1)) return refuse();
        if (out[2] === 1) st.echoOff = out[3] ? st.echoOff & ~(1 << out[1]) : st.echoOff | (1 << out[1]);
        if (out[2] === 2) st.echoChanged = 0;
        r[1] = ~st.echoOff & ((1 << P) - 1);
        r.set([st.echoCaught & 255, st.echoCaught >> 8, 0, 0, st.echoPassed & 255, st.echoPassed >> 8, 0, 0, 3, 0, 1, 64, st.echoChanged, 80, 30], 2);
        break;
      }
      case CMD.KEY_STATS: {
        if (!v208 || out[1] > (stops ? 2 : 1)) return refuse();
        if (out[1] === 2) break;   // stop the bottom capture (2.17)
        if (out[1] === 1) { st.statsT0 = now(); break; }
        const off = out[2];
        if (off >= N) return refuse();
        const n = Math.min(7, N - off);
        r[1] = n;
        for (let i = 0; i < n; i++) r.set(keyStat(off + i), 2 + i * 8);
        break;
      }
      case CMD.UNFIRED: {
        const off = out[1];
        if (off >= N) return refuse();
        for (let i = 0; i < Math.min(15, N - off); i++) {
          const k = off + i, n = strokesFor(k);
          // Made up: Q and E get brushed by a resting hand, Space taps stop short
          const brushed = k === 16 || k === 18, short = k === 61, ap = st.act[st.profile][k][0];
          const c = n ? (brushed ? Math.max(3, n >> 2) : short ? Math.max(4, n >> 3) : 0) : (brushed ? 6 : short ? 5 : 0);
          // brushes nearly reach the key's actuation point; short taps stop just before it
          const deep = brushed ? Math.max(0, ap - 5) : short ? Math.max(0, ap - 3) : 0;
          const avg = brushed ? Math.round(ap * 0.4) : short ? Math.round(ap * 0.85) : 0;
          r.set([c & 255, c >> 8, deep, avg], 1 + i * 4);
        }
        break;
      }
      case CMD.GET_ADVANCED_KEYS: {
        const p = out[1], off = out[2] | (out[3] << 8);
        if (p >= P || off >= 32 * 12) return refuse();
        const all = new Uint8Array(32 * 12);
        st.ak[p].forEach((a, i) => all.set(a, i * 12));
        // SOCD pairs live in the same slots on the real keyboard
        const part = all.subarray(off, Math.min(off + 62, all.length));
        r[1] = part.length; r.set(part, 2);
        break;
      }
      case CMD.SET_ADVANCED_KEYS: {
        // whole keys only here (the firmware also takes parts of one)
        const p = out[1], off = out[2] | (out[3] << 8), len = out[4];
        if (p >= P || off % 12 || !len || len % 12 || len > 59 || off + len > 32 * 12) return refuse();
        for (let o = 0; o < len; o += 12) {
          const b = out.slice(5 + o, 17 + o);
          // as command_write_staged_advanced_key: an unknown type, or a key or layer that does not exist
          if (b[2] > AK.TAP_DANCE || (b[2] !== AK.NONE && (b[0] >= BOARD.numLayers || b[1] >= N))) return refuse();
          st.ak[p][(off + o) / 12] = b;
        }
        break;
      }
      case CMD.GET_MACROS: {
        const p = out[1], off = out[2] | (out[3] << 8);
        if (p >= P || off >= st.macros[p].length) return refuse();
        const part = st.macros[p].subarray(off, Math.min(off + 62, st.macros[p].length));
        r[1] = part.length; r.set(part, 2);
        break;
      }
      case CMD.SET_MACROS: {
        // whole nodes only here
        const p = out[1], off = out[2] | (out[3] << 8), len = out[4];
        if (p >= P || off % 4 || !len || len % 4 || len > 59 || off + len > st.macros[p].length) return refuse();
        st.macros[p].set(out.slice(5, 5 + len), off);
        break;
      }
      case CMD.KEYS: if (!keys30) return refuse(); r[1] = 1; break;
      case CMD.GET_TICK_RATE: if (out[1] >= P) return refuse(); r[1] = st.tick[out[1]]; break;
      case CMD.SET_TICK_RATE: if (out[1] >= P) return refuse(); st.tick[out[1]] = out[2]; break;
      case CMD.GET_GAMEPAD_BUTTONS: {
        const [p, off] = [out[1], out[2]];
        if (p >= P || off >= N) return refuse();
        r.set(st.gpButtons[p].slice(off, off + 63), 1);
        break;
      }
      case CMD.SET_GAMEPAD_BUTTONS: {
        const [p, off, len] = [out[1], out[2], out[3]];
        if (p >= P || off >= N || len > 60 || len > N - off) return refuse();
        const b = [...out.slice(4, 4 + len)];
        if (b.some((x) => x > 25)) return refuse();
        b.forEach((x, i) => { st.gpButtons[p][off + i] = x; });
        break;
      }
      case CMD.GET_GAMEPAD_OPTIONS: if (out[1] >= P) return refuse(); r.set(st.gpOptions[out[1]], 1); break;
      case CMD.SET_GAMEPAD_OPTIONS: {
        const c = out.slice(2, 10);
        if (out[1] >= P || !(c[0] <= c[2] && c[2] <= c[4] && c[4] <= c[6])) return refuse();
        st.gpOptions[out[1]] = [...out.slice(2, 11)];
        break;
      }
      case CMD.DUPLICATE_PROFILE: {
        const [d, s] = [out[1], out[2]];
        if (d >= P || s >= P) return refuse();
        st.act[d] = st.act[s].map((a) => [...a]); st.soul[d] = st.soul[s].map((a) => [...a]); st.keymap[d] = st.keymap[s].map((l) => [...l]);
        st.ak[d] = st.ak[s].map((a) => a.slice()); st.macros[d] = st.macros[s].slice(); st.tick[d] = st.tick[s];
        st.gpButtons[d] = [...st.gpButtons[s]]; st.gpOptions[d] = [...st.gpOptions[s]];
        st.qstop[d] = { ...st.qstop[s] }; st.multi[d] = st.multi[s].map((m) => ({ ...m }));
        st.lowest = (st.lowest & ~(1 << d)) | (((st.lowest >> s) & 1) << d);
        break;
      }
      // Lighting extras (fw/src/rgb.c)
      case CMD.GET_RGB_KEY_COLORS: {
        if (out[1] >= N) return refuse();
        const n = Math.min(20, N - out[1]);
        r[1] = n;
        for (let i = 0; i < n; i++) r.set(st.keyColors[out[1] + i], 2 + i * 3);
        break;
      }
      case CMD.SET_RGB_KEY_COLORS: {
        const [off, len] = [out[1], out[2]];
        if (off >= N || len > 20 || len > N - off) return refuse();
        for (let i = 0; i < len; i++) st.keyColors[off + i] = [...out.slice(3 + i * 3, 6 + i * 3)];
        break;
      }
      case CMD.GET_RGB_CAPS: r.set(st.capsHsv, 1); break;
      case CMD.SET_RGB_CAPS: st.capsHsv = [...out.slice(1, 4)]; break;
      case CMD.GET_RGB_LAYER: { const l = Math.max(out[1], 1); if (l >= BOARD.numLayers) return refuse(); r.set(st.layerHsv[l - 1], 1); break; }
      case CMD.SET_RGB_LAYER: { const l = Math.max(out[4], 1); if (l >= BOARD.numLayers) return refuse(); st.layerHsv[l - 1] = [...out.slice(1, 4)]; break; }
      case CMD.GET_RGB_IDLE: r[1] = st.rgbIdle; break;
      case CMD.SET_RGB_IDLE: st.rgbIdle = out[1]; break;
      // 2.10 USB speed (a MAD68, and from 3.0 the other MadLions V1 boards:
      // Soul AT32 has its own rates, Keychron can't). A set
      // that needs a restart takes effect at once here; opts.usb.noHs: the
      // pretend PC only does full speed, so 8000 Hz falls back
      case 0xb7: {
        if (!v210 || a32 || opts.board || opts.instant || out[1] > 1 || (out[1] === 1 && out[2] > 1)) return refuse();
        const u = st.usb;
        if (out[1] === 1) {
          u.setting = out[2];
          const restart = (u.setting === 1) !== !!u.hsPort;
          if (restart) {
            const hs = u.setting === 1 && !opts.usb?.noHs;
            Object.assign(u, { hsPort: hs ? 1 : 0, high: hs ? 1 : 0, fell: u.setting === 1 && !hs ? 1 : 0 });
          }
          r[6] = restart ? 1 : 0;
        }
        r.set([u.setting, u.high, 1, u.fell, u.hsPort], 1);
        break;
      }
      case CMD.SOUL_RESET:
        for (let k = 0; k < N; k++) st.soul[st.profile][k] = [FLAG.INTENT | FLAG.PRINT, 0, 0, 6, 8, 8];
        break;
      default:
        if (fx) {
          const h = fx.handle(out, r);
          if (h === true) return r;
          if (h === false) return refuse();
        }
        if (opts.instant?.extra) return (await opts.instant.extra(out)) || refuse();
        if (a32?.extra) {
          const x = await a32.extra(out);
          // Soul AT32 INFO: the rate in effect follows the saved options on a
          // high-speed link, as the firmware's does (usb_poll.h)
          if (x && out[0] === 0xd8 && x[0] === 0xd8 && x[40] === 2) x[41] = rateFromOptions(st.options) / 1000;
          return x || refuse();
        }
        return refuse();
    }
    return r;
  };
  transport.typed = typed;
  // 2.25: a keyboard-only actuation / Rapid Trigger key pressed on the
  // pretend keyboard (as fw/src/soul_live.c, saved at once): 0xE2 deeper,
  // 0xE3 higher, 0xE4 RT less sensitive, 0xE5 more. false = refused.
  transport.fnKey = (kc) => {
    if (!onboard || st.tournament & 1 || st.learn[st.profile] & 1 || kc < 0xe2 || kc > 0xe5) return false;
    const ap = kc === 0xe2 ? 6 : kc === 0xe3 ? -6 : 0, rt = kc === 0xe4 ? 3 : kc === 0xe5 ? -3 : 0;
    const sh = (v, d, lo, hi) => { const n = v + d; return d > 0 && n > hi ? Math.max(v, hi) : d < 0 && n < lo ? Math.min(v, lo) : n; };
    st.act[st.profile] = st.act[st.profile].map(([p, d, u, c]) => [sh(p, ap, 4, 250), d ? sh(d, rt, 1, 60) : 0, d && u ? sh(u, rt, 1, 60) : u, c]);
    return true;
  };
  // everything it holds, to look at or to put back (settings_storm_check.mjs)
  transport.st = st;
  // its saved options as they are now (the Windows key lock is bit 4, OPT.GUI_LOCK)
  transport.options = () => st.options;
  transport.hand = { hold: (k, how = {}) => { hand.set(k, how); }, release: (k) => { if (k == null) hand.clear(); else hand.delete(k); } };
  // 4.0, for tests: what a key has learned. set(key, fields) writes the
  // fields of encodeRtpRow into the key's slot (false: the key has none),
  // row(key) is its 18 bytes, keys() the keys that have a slot, in slot order.
  // A row only holds what this firmware can say: without the stiff floor's
  // way no bit 5, and `sway` as a forget leaves it (4.0: 0). With it, a row
  // given no `sway` has the 64 it starts with. stiff: bit 7 of the answer
  if (rtp) transport.rtp = {
    get slots() { return st.rtp.rows.length; }, get options() { return st.rtp.opts; }, get stiff() { return stiff; },
    keys() { rtpRefresh(); return st.rtp.rows.map((row) => row[14] - 1); },
    row(key) { rtpRefresh(); return st.rtp.rows.find((row) => row[14] === key + 1) || null; },
    set(key, fields) {
      const row = this.row(key); if (!row) return false;
      row.set(encodeRtpRow({ ...fields, key }));
      if (!stiff) { row[17] &= ~32; row[15] = rtp.rev >= 12 ? 64 : 0; } else if (fields.sway == null) row[15] = 64;
      return true;
    },
  };
  return transport;
}
