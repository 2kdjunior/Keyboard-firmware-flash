// The pretend keyboard's answers to the 2.10 tool commands (fake.mjs calls
// it): the event log (0xB4) and traces (0xB6) with made-up play, Tournament
// mode per profile (0xD5 sub-ops 2/3) and the USB link numbers (0xB3). Set
// globalThis.__soulFakeUsb = "slow" to pretend a slow USB port (tests);
// "at32old" / "at32": the numbers of Soul AT32 before / from r6, "fast" /
// "idle": from r7, typing / no key pressed (STATS and
// the INFO bytes the USB link card reads).
// While Key Print records, the movement keys get made-up strokes in the log
// too (Settings cost, settingscost.mjs).
import { WHY, EV_SIZE } from "./proto210.mjs";
import { pressModel, intentOn, intentPoint, fixedPoints } from "./settingscost.mjs";

// Made-up play, one stroke every 300 ms: [key, why, fast, peak, fire, ...]
const PLAY = [
  [17, WHY.CLEAN, true, 180, 14], [31, WHY.CLEAN, true, 160, 12], [33, WHY.MISCLICK, true, 28, 11],
  [32, WHY.BRUSH, false, 22, 0], [17, WHY.MEANT, true, 30, 13], [31, WHY.SHADOWED, false, 16, 0],
  [33, WHY.CLEAN, true, 200, 15], [33, WHY.DROPPED, false, 26, 0], [44, WHY.CLEAN, false, 255, 116],
  [17, WHY.CLEAN, true, 190, 12], [18, WHY.HELD_BACK, false, 18, 0], [31, WHY.CLEAN, true, 170, 13],
];

// Soul 2.17 (3.3): one key held, as counted in the emulator. us: one round over
// all keys, a held key's readings; the scan's [now, best, why, checks, worst,
// settle us, ADCs, live reading stopped]
const READS = {
  mad: { round: 342, live: 99, scan: [2, 2, 0, 40, 3, 10, 3, 0] },
  keychron: { round: 476, live: 238, scan: [4, 4, 0, 40, 3, 14, 1, 0] },
};

export function fake210({ N, P, now, st, setRate, reads = null }) {
  const way = READS[reads];
  st.live = { on: true };
  const SIZE = 256;
  const ring = [];        // events, oldest first (at most SIZE)
  let head = 0, tail = 0, made = 0, t0 = null;
  const traces = [];      // up to 8: { key, flags, id, pre, d, step, ms }
  let traceId = 0;
  st.tourProfiles = st.tourProfiles || 0;
  st.sw = st.sw || { k8: 0, t20: 0 };
  const push = (ev) => {
    ring.push(ev);
    head = (head + 1) & 0xffff;
    if (ring.length > SIZE) { ring.shift(); tail = (head - SIZE) & 0xffff; }
  };
  // Strokes up to now
  const play = () => {
    const t = now();
    if (t0 === null) t0 = t;
    while (t0 + (made + 1) * 300 <= t) {
      const [key, why, fast, peak, fire] = PLAY[made % PLAY.length];
      const ms = (t0 + (made + 1) * 300) & 0xffff;
      const step = 2 + (made % 3);
      let tid = 0, chg = 0;
      if (why === WHY.MISCLICK && made % 24 === 2 + 12) chg = 1;
      if (why === WHY.DROPPED) chg = 2;
      if (fast && fire) {
        tid = (++traceId) & 255 || 1;
        const pre = [0, 0, 1, 3, 6, 9, fire - 2, fire];
        const after = [...Array(24)].map((_, i) => Math.max(0, Math.round(peak * Math.sin(Math.min(Math.PI, ((i + 1) / 24) * Math.PI * (peak > 60 ? 0.6 : 1.2))))));
        const slot = traces.findIndex((x) => !x.marked && x.id === Math.min(...traces.filter((y) => !y.marked).map((y) => y.id)));
        const tr = { key, id: tid, pre: 8, d: [...pre, ...after].map((v) => Math.min(255, Math.max(0, v))), step, ms, marked: false, lp: true };
        if (traces.length < 8) traces.push(tr); else if (slot >= 0) traces[slot] = tr;
      }
      push({ key, b1: why | 0x10 | (fast ? 0x20 : 0), b2: chg | (tid ? 0x40 : 0), peak, fire, speed: fast ? 20 + (made % 9) : 4,
        ttf: fire ? (fast ? 6 + (made % 5) : 140) : 0, hold: fire ? (why === WHY.MISCLICK ? 2 : 12 + (made % 7)) : 0, step, tid, ms });
      made++;
    }
  };
  // Settings cost (settingscost.mjs): while Key Print records, the keys of
  // the A/D and W/S pairs get a made-up stroke every 60 ms in turn. Most are
  // presses (1.6 to 4.0 mm deep, peak speed 10 to 40 units/ms), about one in
  // six a brush that stops short (0.2 to 0.5 mm, slow). Whether, where and
  // how fast each one fires comes from the key's settings at that moment,
  // through the card's own stroke model, so a change on the keyboard shows.
  let moveT = null, moveN = 0;
  const rnd = (i, j) => { const x = Math.sin(i * 12.9898 + j * 78.233) * 43758.5453; return x - Math.floor(x); };
  const moveStrokes = () => {
    if (!st.rec) { moveT = null; return; }
    const t = now();
    if (moveT === null) moveT = t;
    const keys = st.pairs.filter(([a, b]) => a < N && b < N).flat();
    if (!keys.length) return;
    while (moveT + 60 <= t) {
      moveT += 60;
      const key = keys[moveN % keys.length], i = moveN++;
      const a = st.act[st.profile][key], s = st.soul[st.profile][key];
      const p = { ap: a[0], rtDown: a[1], rtUp: a[2], continuous: !!a[3], flags: s[0], topDz: s[1], bottomDz: s[2], itSpeed: s[3], itPoint: s[4], itLift: s[5],
        lowest: !!((st.lowest >> st.profile) & 1) };
      const brush = rnd(i, 1) < 0.17;
      const depth = Math.round(brush ? 13 + 19 * rnd(i, 2) : 102 + 153 * rnd(i, 2));
      const speed = brush ? 1.5 + 3 * rnd(i, 3) : 10 + 30 * rnd(i, 3);
      const live = way && st.live.on && way.live <= 180;   // (2.17 decides sooner on a key it always reads)
      const ttf = pressModel(p, depth, speed, fixedPoints(4000, live));
      const fired = ttf !== Infinity;
      const early = fired && intentOn(p) && speed >= p.itSpeed * 1.05 && ttf < pressModel({ ...p, flags: 0 }, depth, speed);
      const ms = moveT & 0xffff;
      push({ key, b1: (fired ? WHY.CLEAN : WHY.BRUSH) | (p.lowest ? 0x10 : 0) | (early ? 0x20 : 0), b2: 0, peak: depth,
        fire: fired ? Math.min(depth, early ? intentPoint(p) : p.ap) : 0, speed: intentOn(p) ? Math.floor(speed) : 0,
        ttf: fired ? Math.min(255, Math.round(ttf * 10) + 3) : 0, hold: fired ? 20 + Math.floor(rnd(i, 4) * 30) : 0, step: 255, tid: 0, ms });
    }
  };
  const evBytes = (e) => [e.key, e.b1, e.b2, e.peak, e.fire, e.speed, e.ttf, e.hold, e.step, e.tid, e.ms & 255, e.ms >> 8];

  return {
    // true: handled (r filled), false: refused, null: not one of these
    handle(out, r) {
      switch (out[0]) {
        case 0xb3: {
          const mode = globalThis.__soulFakeUsb, slow = mode === "slow";
          const put = (o, v, n) => { for (let i = 0; i < n; i++) r[o + i] = (v >>> (8 * i)) & 255; };
          put(1, slow ? 41000 : 52000, 4); put(5, 1540, 4); put(9, 34, 2);
          put(11, slow ? 2900 : 480, 2); put(13, slow ? 7900 : 990, 2); put(15, slow ? 37 : 0, 2);
          put(17, slow ? 3600 : 820, 2); r[19] = 0;
          r[22] = 1; // r6: 1000 Hz in effect; [23] 0: timed in the main loop (a MAD68)
          if (way && !mode) {
            const hs = !!st.usb.high, on = st.live.on && !(globalThis.__soulFakeScan || way.scan)[7];
            put(5, Math.round(1e6 / (on ? way.round : way.round * 0.87)), 4);
            put(11, hs ? 64 : 434, 2); put(13, hs ? 124 : 990, 2); put(17, 33, 2);
            r[19] = hs ? 1 : 0; r[22] = hs ? 8 : 1; r[23] = 2 | 4 | 8;
            put(24, 58, 2); put(26, 14, 2); put(28, on ? way.live : 0, 2); put(30, on ? Math.round(1e6 / way.live) : 0, 2);
            r.set(way.scan, 32);
          }
          if (mode === "at32old") {
            // Soul AT32 before r6: [19] always 0, no [22] / [23], and every
            // wait a whole key scan (about 0.75 ms) long
            put(1, 1330, 4); put(5, 1330, 4); put(11, 760, 2); put(13, 1500, 2); put(15, 1300, 2);
            r[22] = 0;
          } else if (mode === "at32") {
            // Soul AT32 from r6 at 4000 Hz: the wait timed in the USB interrupt
            put(1, 1860, 4); put(5, 1860, 4); put(11, 140, 2); put(13, 250, 2); put(15, 0, 2);
            r[19] = 1; r[22] = 4; r[23] = 1;
          } else if (mode === "fast" || mode === "idle") {
            // Soul AT32 from r7 at 8000 Hz: 4,200 scans a second and the
            // changes counted. "idle": no key is pressed, so no times
            put(1, 4200, 4); put(5, 4200, 4); put(9, 80, 2); r[19] = 1; r[22] = 8; r[23] = 3;
            const n = mode === "fast" ? 14 : 0;
            // "Always reading" (reading.mjs), with globalThis.__soulFakeLive =
            // { on, early, bad }: a pressed key every 47 us
            const live = globalThis.__soulFakeLive;
            if (live) { r[23] |= 4; const r1 = n && live.on && live.bad !== 2; put(28, r1 ? 47 : 0, 2); put(30, r1 ? 8600 : 0, 2); }
            put(11, n ? 62 : 0, 2); put(13, n ? 121 : 0, 2); put(15, 0, 2); put(17, n ? 48 : 0, 2); put(24, n ? 71 : 0, 2); put(26, n, 2);
          }
          // 3.0: how the keys are read ([32..39], speedinfo.mjs), with
          // globalThis.__soulFakeScan = [now, best, why, checks, worst, us, ADCs]
          if (globalThis.__soulFakeScan) { r[23] |= 8; r.set(globalThis.__soulFakeScan, 32); }
          return true;
        }
        case 0xde: {
          // 3.0: the learnt settle (op 20), with globalThis.__soulFakeSettle =
          // { runs, state, now, def, fails }
          const t = globalThis.__soulFakeSettle;
          if (t && out[1] === 20) {
            if (out[2] === 2 && t.runs) { t.state = 1; t.now = t.def; }
            r[1] = t.runs ? 0 : 1; r[9] = t.fails || 0; r[13] = 1;
            if (t.runs) { r[2] = t.state; r[4] = t.now; r[6] = t.def; r[10] = t.state === 3 ? t.now - 3 : 0; }
            return true;
          }
          const at32 = globalThis.__soulFakeLive, live = at32 || (way && st.live);
          if (!live || out[1] !== 22) return null; // the finder's and the lights' ops: not this file's
          if (out[2] > 1 || out[3] > 1) return false;
          if (out[2]) live.on = !!out[3];
          r[1] = 0; r[2] = live.on ? 1 : 0;
          const scan = globalThis.__soulFakeScan || way?.scan;
          r[3] = at32 || (scan[0] === scan[1] && !scan[7]) ? 1 : 0;
          // RongYuan boards (3.3): { early: us, bad: 1 or 2 }. The others leave
          // what was there: INFO's MAX_KEYS and number of keys
          if (at32) r.set("bad" in at32 ? [at32.early || 0, 0, at32.bad] : [0, 126, N], 4);
          return true;
        }
        case 0xd8: {
          // Soul AT32 INFO in the USB link tests: only what the card reads
          // ([40] high speed, [41] the rate). Otherwise not this file's (a
          // pretend Soul AT32 answers it itself, a MAD68 refuses it)
          if (globalThis.__soulFakeLive) { r[6] = N; r[40] = 2; r[41] = 8; return true; }
          if (globalThis.__soulFakeSettle) { r[29] = 2; r[40] = 2; r[41] = 8; return true; }
          if (!/^at32/.test(globalThis.__soulFakeUsb || "")) return null;
          r[40] = 2; r[41] = globalThis.__soulFakeUsb === "at32" ? 4 : 8;
          return true;
        }
        case 0xbc: {
          // The two halves of 16,000 Hz (lanes.mjs), only with
          // globalThis.__soulFakeLanes = { setting, pc }: pc "together" (both
          // reports come right after each other), "apart", "one" (the PC never
          // takes the second), "refuses" (it does not set the keyboard up)
          const l = globalThis.__soulFakeLanes;
          if (!l || out[1] > 2 || (out[1] === 1 && (out[2] > 1 || out[3] > 3 || (out[2] && out[3])))) return false;
          if (out[1] === 1) {
            l.setting = out[2] && l.pc === "refuses" ? 2 : out[2]; l.tryAt = 0;
            setRate?.(out[3]);
          }
          if (out[1] === 2) l.tryAt = Date.now();
          const two = l.setting === 1, used = two && l.pc !== "one";
          r[1] = l.setting; r[2] = used ? 2 : two ? 1 : 0; r[3] = 0; r[5] = 216;
          r[4] = !l.tryAt ? 0 : Date.now() - l.tryAt < 2000 ? 1 : 2;
          if (r[4] === 2) {
            const gap = l.pc === "apart" ? 13500 : 324, k = used ? 15990 : 0;
            [2000, 15992, k, 0, k && gap - 100, k && gap + 700, gap * k, k, 800, 1500, 864 * 15992, 15992]
              .forEach((v, i) => { for (let b = 0; b < 4; b++) r[8 + i * 4 + b] = (v >>> (8 * b)) & 255; });
          }
          return true;
        }
        case 0xbd: {
          // Which switches (switchpick.mjs): the numbers, and every key's
          // point moved to the same place on the new curve
          if (out[1] > 1 || (out[1] && ((out[2] && out[2] < 8) || (out[3] && (out[3] < 100 || out[3] > 250))))) return false;
          if (out[1]) {
            const k = (k8) => (k8 ? k8 / 8 : 8.49), a = k(st.sw.k8), b = k(out[2]);
            const move = (u) => (u ? Math.max(1, Math.round(255 * Math.log1p(b * Math.expm1((u / 255) * Math.log1p(a)) / a) / Math.log1p(b))) : 0);
            if (out[4] && a !== b) for (let p = 0; p < P; p++) for (let i = 0; i < N; i++) {
              st.act[p][i][0] = move(st.act[p][i][0]);
              st.soul[p][i][4] = move(st.soul[p][i][4]); st.soul[p][i][1] = move(st.soul[p][i][1]);
            }
            st.sw = { k8: out[2], t20: out[3] };
          }
          r[1] = st.sw.k8; r[2] = st.sw.t20; r[3] = 1;
          return true;
        }
        case 0xb4: {
          play();
          moveStrokes();
          if (out[1] === 1) { tail = head; ring.length = 0; }
          else if (out[1] !== 0) return false;
          let cur = out[1] === 1 ? head : out[2] | (out[3] << 8);
          const kept = (head - tail) & 0xffff;
          r[4] = 0;
          if (((head - cur) & 0xffff) > kept) { r[4] = 1; cur = tail; }
          const n = Math.min(4, (head - cur) & 0xffff);
          for (let i = 0; i < n; i++) r.set(evBytes(ring[ring.length - ((head - cur) & 0xffff) + i]), 5 + i * EV_SIZE);
          cur = (cur + n) & 0xffff;
          r[1] = cur & 255; r[2] = cur >> 8; r[3] = n;
          r[53] = head & 255; r[54] = head >> 8;
          const ms = now() & 0xffff;
          r[55] = ms & 255; r[56] = ms >> 8; r[57] = SIZE & 255; r[58] = SIZE >> 8;
          return true;
        }
        case 0xb6: {
          play();
          if (out[1] === 1) { traces.length = 0; r[1] = 8; return true; }
          if (out[1] !== 0 || out[2] >= 8) return false;
          r[1] = 8;
          const t = traces[out[2]];
          if (t) {
            r.set([t.key, 1 | (t.lp ? 2 : 0) | (t.marked ? 4 : 0), t.id, t.pre, t.d.length, t.step, 255, 0, 250 & 255, 0, t.ms & 255, t.ms >> 8], 2);
            r[10] = 0x8a; r[11] = 0x02; // 650 us between samples
            r.set(t.d, 14);
          }
          return true;
        }
        default:
          return null;
      }
    },
    // 0xD5: sub-ops 0-3 (2.10 answers: [2] on now, [3] the other value)
    tournament(out, r) {
      if (out[1] > 3 || (out[1] === 1 && out[2] > 3) || (out[1] === 3 && out[2] >> P)) return false;
      if (out[1] === 1) st.tournament = out[2];
      if (out[1] === 3) st.tourProfiles = out[2];
      const bits = st.tourProfiles;
      r[1] = out[1] < 2 ? st.tournament : bits;
      r[2] = st.tournament & 1 || (bits >> st.profile) & 1 ? 1 : 0;
      r[3] = out[1] < 2 ? bits : st.tournament;
      return true;
    },
    // The misclick key / 0xB1 marked `key`: a mark event, the key's last
    // fired event and its trace marked
    mark(key, value) {
      play();
      for (let i = ring.length - 1; i >= Math.max(0, ring.length - 64); i--)
        if (ring[i].key === key && ring[i].fire && (ring[i].b1 & 15) !== WHY.MARK) { ring[i].b1 |= 0x80; break; }
      const tr = traces.filter((t) => t.key === key).sort((a, b) => b.id - a.id)[0];
      if (tr) tr.marked = true;
      push({ key, b1: WHY.MARK, b2: 1, peak: 0, fire: 0, speed: 0, ttf: 0, hold: 0, step: value, tid: 0, ms: now() & 0xffff });
    },
  };
}
