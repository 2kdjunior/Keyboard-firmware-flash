// What the lights do, on the picture: the firmware's own effects (fw/src/rgb.c)
// in the same whole-number arithmetic, so the preview shows the frames the
// keyboard draws. tests/rgbfx_check.mjs builds rgb.c for the PC and compares
// every effect frame by frame: a change there has to be made here too.
// The effects are ports of QMK RGB Matrix (GPL-2.0-or-later) and FastLED
// lib8tion (MIT), like the firmware's.
import { placeKeys } from "./ui/layout.mjs";

export const FRAME_MS = 20;
const NONE = 255, HITS = 8, CX = 112, CY = 32;
const trunc = Math.trunc;

// Where each light sits (QMK's 224 x 64 field, as the firmware's tables): one
// light under each key, wired row by row, back and forth
export function lightLayout(layout, cols = 15) {
  const at = placeKeys(layout).keys.map((k) => ({ key: k.key, cx: k.x + k.w / 2, cy: k.y + k.h / 2 }));
  const minY = Math.min(...at.map((k) => k.cy)), maxX = Math.max(...at.map((k) => k.cx)), maxY = Math.max(...at.map((k) => k.cy));
  const y = (k) => (maxY > minY ? Math.round(((k.cy - minY) / (maxY - minY)) * 64) : 0);
  const row = (k) => Math.round(k.cy - minY);
  const rows = Math.max(...at.map(row)) + 1;
  at.sort((a, b) => row(a) - row(b) || (row(a) % 2 ? b.cx - a.cx : a.cx - b.cx));
  const matrix = Array.from({ length: rows }, () => new Array(cols).fill(NONE));
  const keyLed = [];
  at.forEach((k, i) => {
    keyLed[k.key] = i;
    let c = Math.min(cols - 1, Math.round((k.cx / maxX) * (cols - 1)));
    for (let d = 0; d < cols; d++) for (const t of [c - d, c + d]) if (matrix[row(k)][t] === NONE) { c = t; d = cols; break; }
    if (matrix[row(k)][c] === NONE) matrix[row(k)][c] = i;
  });
  return { points: at.map((k) => [Math.round((k.cx / maxX) * 224), y(k)]), flags: at.map(() => 4), keyLed, matrix };
}

// ---- lib8tion
const scale8 = (i, s) => ((i & 255) * (1 + (s & 255))) >> 8;
const scale16 = (i, s) => (((i & 65535) * (1 + (s & 255))) >>> 8) & 65535;
const qadd = (a, b) => Math.min(255, (a & 255) + (b & 255));
const qsub = (a, b) => ((a & 255) > (b & 255) ? (a & 255) - (b & 255) : 0);
const i8 = (v) => (v << 24) >> 24;
const abs8 = (v) => Math.abs(i8(v));
const WAVE = [0, 49, 49, 41, 90, 27, 117, 10];
function sin8(theta) {
  theta &= 255;
  let o = theta & 64 ? 255 - theta : theta;
  o &= 63;
  const sec = (o & 15) + (theta & 64 ? 1 : 0), p = (o >> 4) * 2;
  const y = ((WAVE[p + 1] * sec) >> 4) + WAVE[p];
  return ((theta & 128 ? -y : y) + 128) & 255;
}
const cos8 = (t) => sin8(t + 64);
function atan2(dy, dx) {
  if (dy === 0) return dx >= 0 ? 0 : 128;
  const ay = Math.abs(dy);
  const a = dx >= 0 ? 32 - trunc((32 * (dx - ay)) / (dx + ay)) : 96 - trunc((32 * (dx + ay)) / (ay - dx));
  return (dy < 0 ? -a : a) & 255;
}
function sqrt16(x) {
  x &= 65535;
  return x <= 1 ? x : Math.min(255, Math.floor(Math.sqrt(x)));
}
export function hsvToRgb(h, s, v) {
  if (!s) return [v, v, v];
  const region = trunc((h * 6) / 255), rem = ((h * 2 - region * 85) * 3) & 255;
  const p = (v * (255 - s)) >> 8, q = (v * (255 - ((s * rem) >> 8))) >> 8, t = (v * (255 - ((s * (255 - rem)) >> 8))) >> 8;
  return [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q], [v, t, p]][region];
}

// cfg: { effect, hue, sat, val, speed, range, colors: [[r,g,b] per key] }
export function createEffects({ points, flags, keyLed, matrix }) {
  const n = points.length, rows = matrix.length, cols = matrix[0].length, mid = cols >> 1;
  const frame = new Uint8Array(n * 3);
  let timer = 0, h0 = 0, s0 = 0, v0 = 0, speed = 0, range = 255, last = -1;
  let hits = [];                                  // { x, y, index, tick }, oldest first
  let seed16 = 1337, rain = 2463534242;
  let drop = 0, decay = 0, pixIndex = 0, pixTimer = 0, flowWait = 0, fracWait = 0, coolTimer = 0;
  const cells = matrix.map(() => new Uint8Array(cols)), phase = new Uint8Array(n), heat = new Uint8Array(n);
  let flow = [], lit = [];

  const rnd = () => { seed16 = (Math.imul(seed16, 2053) + 13849) & 65535; return (seed16 + (seed16 >> 8)) & 255; };
  const rndMax = (lim) => (rnd() * lim) >> 8, rndIn = (lo, hi) => rndMax(hi - lo) + lo;
  const rnd32 = () => { let x = rain; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (rain = x >>> 0); };
  const set = (i, r, g, b) => { if (i < n) { frame[i * 3] = r; frame[i * 3 + 1] = g; frame[i * 3 + 2] = b; } };
  const hsv = (i, h, s, v) => { const c = hsvToRgb(h & 255, s & 255, v & 255); set(i, c[0], c[1], c[2]); };
  const each = (f) => { for (let i = 0; i < n; i++) f(i, points[i][0], points[i][1]); };
  const wheel = (o) => { o &= 255; return range === 255 ? (h0 + o) & 255 : (h0 + scale8(o < 128 ? o * 2 : (255 - o) * 2, range) - (range >> 1)) & 255; };
  const timeI = () => scale16(timer, qadd(speed >> 2, 1)) & 255, timeXY = () => scale16(timer, speed >> 1) & 255;
  const pulse = (t) => (abs8(sin8(t) - 128) * 2) & 255;
  const slowHue = () => scale16(timer, qadd(speed, 8) >> 4);
  const far = (dx, dy) => sqrt16(dx * dx + dy * dy);
  const beacon = (f) => {
    const t = scale16(timer, speed >> 2), c = i8(cos8(t) - 128), s = i8(sin8(t) - 128);
    each((i, x, y) => hsv(i, wheel(trunc(f(x, y, c, s) / 128)), s0, v0));
  };
  const xy = (f) => { const t = timeXY(); each((i, x, y) => f(i, x - CX, y - CY, t)); };
  const pixel = () => { if (rnd() & 2) return [0, 0, 0]; const h = wheel(rnd()); return [h, rndIn(127, 255), v0]; };

  // Every hit adds light: the newest only, or all of them
  function splash(all, f) {
    each((i, x, y) => {
      let h = h0, v = 0;
      for (const hit of all ? hits : hits.slice(-1)) {
        const dx = x - hit.x, dy = y - hit.y, tick = scale16(hit.tick, qadd(speed, 1));
        const [e, hue] = f(dx, dy, far(dx, dy), tick);
        v = qadd(v, 255 - Math.min(255, e & 65535));
        if (hue !== undefined) h = hue & 255;
      }
      hsv(i, h, s0, scale8(v, v0));
    });
  }
  function rings(all, cross) {   // splash and cross: the hue comes from all hits together
    each((i, x, y) => {
      let v = 0, o = 0;
      for (const hit of all ? hits : hits.slice(-1)) {
        const dx = x - hit.x, dy = y - hit.y, tick = scale16(hit.tick, qadd(speed, 1)), d = far(dx, dy);
        let e;
        if (cross) { e = Math.min(255, (tick + d + Math.min(255, Math.abs(dx) * 16, Math.abs(dy) * 16)) & 65535); o = slowHue(); }
        else { e = Math.min(255, (tick - d) & 65535); o = (o + e) & 255; }
        v = qadd(v, 255 - e);
      }
      hsv(i, wheel(o), s0, scale8(v, v0));
    });
  }
  const tickOf = (i) => { const max = trunc(65535 / qadd(speed, 1)); for (let j = hits.length - 1; j >= 0; j--) if (hits[j].index === i && hits[j].tick < max) return hits[j].tick; return max; };
  const sinceHit = (i) => Math.min(255, scale16(tickOf(i), qadd(speed, 1)));

  function digitalRain(init) {
    if (init || !v0) { frame.fill(0); for (const r of cells) r.fill(0); drop = 0; if (!v0) return; }
    const pure = (v0 * 3) >> 2, ticks = trunc(255 / v0), c = hsvToRgb(h0, s0, v0);
    decay = (decay + 1) & 255;
    for (let col = 0; col < cols; col++) for (let row = 0; row < rows; row++) {
      const r = cells[row];
      if (row === 0 && drop === 0 && rnd32() < trunc(4294967295 / 24)) r[col] = v0;
      else if (r[col] > 0 && r[col] < v0 && decay === ticks) r[col]--;
      const led = matrix[row][col], v = r[col];
      if (led === NONE) continue;
      if (v > pure) { const b = trunc((pure * (v - pure)) / (v0 - pure)) & 255; set(led, ...c.map((x) => Math.min(qadd(x, b), v0))); }
      else set(led, ...c.map((x) => trunc((x * v) / pure)));
    }
    if (decay === ticks) decay = 0;
    if (++drop > 28) {
      drop = 0;
      for (let row = rows - 1; row > 0; row--) for (let col = 0; col < cols; col++) {
        if (row === rows - 1 && cells[row][col] === v0) cells[row][col]--;
        if (cells[row - 1][col] >= v0) { cells[row - 1][col] = v0 - 1; cells[row][col] = v0; }
      }
    }
  }
  function starlight(init, extra) {
    const one = (i) => { const v = scale8(pulse(scale16(timer, speed >> 3)), v0); hsv(i, h0 + (extra === "h" ? rndMax(31) : 0), s0 + (extra === "s" ? rndMax(31) : 0), v); };
    if (init) each(one); else if (scale16(timer, qadd(speed, 5)) % 5 === 0) one(rndMax(n));
  }
  const flowMs = () => trunc(3000 / scale16(qadd(speed, 16), 16));

  const FX = {
    OFF: () => frame.fill(0),
    CUSTOM: (_, cfg) => keyLed.forEach((l, k) => { const c = cfg.colors?.[k]; if (c && l !== undefined && l !== NONE) set(l, scale8(c[0], v0), scale8(c[1], v0), scale8(c[2], v0)); }),
    SOLID_COLOR: () => each((i) => hsv(i, h0, s0, v0)),
    ALPHAS_MODS: () => each((i) => hsv(i, flags[i] & 1 ? h0 + speed : h0, s0, v0)),
    GRADIENT_UP_DOWN: () => { const s = scale8(64, speed); each((i, x, y) => hsv(i, h0 + s * (y >> 4), s0, v0)); },
    GRADIENT_LEFT_RIGHT: () => { const s = scale8(64, speed); each((i, x) => hsv(i, h0 + ((s * x) >> 5), s0, v0)); },
    BREATHING: () => { const v = scale8(pulse(timeI() >> 1), v0); each((i) => hsv(i, h0, s0, v)); },
    BAND_SAT: () => { const t = timeI(); each((i, x) => hsv(i, h0, scale8(Math.max(0, s0 - Math.abs(scale8(x, 228) + 28 - t) * 8), s0), v0)); },
    BAND_VAL: () => { const t = timeI(); each((i, x) => hsv(i, h0, s0, scale8(Math.max(0, v0 - Math.abs(scale8(x, 228) + 28 - t) * 8), v0))); },
    CYCLE_ALL: () => { const h = wheel(timeI()); each((i) => hsv(i, h, s0, v0)); },
    HUE_BREATHING: () => { const h = h0 + scale8(pulse(timeI() >> 1), 12); each((i) => hsv(i, h, s0, v0)); },
    HUE_WAVE: () => { const t = timeI(); each((i, x) => hsv(i, h0 + scale8(abs8(x - t), 24), s0, v0)); },
    BAND_PINWHEEL_SAT: () => xy((i, dx, dy, t) => hsv(i, h0, scale8(s0 - t - atan2(dy, dx) * 3, s0), v0)),
    BAND_PINWHEEL_VAL: () => xy((i, dx, dy, t) => hsv(i, h0, s0, scale8(v0 - t - atan2(dy, dx) * 3, v0))),
    BAND_SPIRAL_SAT: () => xy((i, dx, dy, t) => hsv(i, h0, scale8(s0 + far(dx, dy) - t - atan2(dy, dx), s0), v0)),
    BAND_SPIRAL_VAL: () => xy((i, dx, dy, t) => hsv(i, h0, s0, scale8(v0 + far(dx, dy) - t - atan2(dy, dx), v0))),
    CYCLE_PINWHEEL: () => xy((i, dx, dy, t) => hsv(i, wheel(atan2(dy, dx) + t), s0, v0)),
    CYCLE_SPIRAL: () => xy((i, dx, dy, t) => hsv(i, wheel(far(dx, dy) - t - atan2(dy, dx)), s0, v0)),
    CYCLE_OUT_IN: () => xy((i, dx, dy, t) => hsv(i, wheel(trunc((3 * far(dx, dy)) / 2) + t), s0, v0)),
    CYCLE_OUT_IN_DUAL: () => xy((i, dx, dy, t) => hsv(i, wheel(3 * far((CX >> 1) - abs8(dx), dy) + t), s0, v0)),
    CYCLE_LEFT_RIGHT: () => { const t = timeI(); each((i, x) => hsv(i, wheel(x - t), s0, v0)); },
    CYCLE_UP_DOWN: () => { const t = timeI(); each((i, x, y) => hsv(i, wheel(y - t), s0, v0)); },
    RAINBOW_MOVING_CHEVRON: () => { const t = timeI(); each((i, x, y) => hsv(i, wheel(abs8(y - CY) + x - t), s0, v0)); },
    RAINBOW_PINWHEELS: () => beacon((x, y, c, s) => (y - CY) * 3 * s + (56 - abs8(x - CX)) * 3 * c),
    DUAL_BEACON: () => beacon((x, y, c, s) => (y - CY) * s + (x - CX) * c),
    RAINBOW_BEACON: () => beacon((x, y, c, s) => (y - CY) * 2 * s + (x - CX) * 2 * c),
    HUE_PENDULUM: () => { const t = timeI(); each((i, x) => hsv(i, h0 + scale8(abs8(sin8(t) + x - 128) * 2, 12), s0, v0)); },
    RIVERFLOW: () => each((i) => hsv(i, h0, s0, scale8(pulse(scale16(timer + i * 315, speed >> 3)), v0))),
    FLOWER_BLOOMING: () => { const t = scale16(timer, qadd(trunc(speed / 10), 1)) & 255; each((i, x, y) => { const low = y > CY, c = hsvToRgb(wheel(x * 3 - y * 3 + (low ? t : -t)), s0, v0); set(i, low ? c[2] : c[0], c[1], low ? c[0] : c[2]); }); },
    JELLYBEAN_RAINDROPS: (init) => { const one = (i) => { const h = wheel(rnd()); hsv(i, h, rndIn(127, 255), v0); }; if (init) each(one); else if (scale16(timer, qadd(speed, 16)) % 5 === 0) one(rndMax(n)); },
    RAINDROPS: (init) => { const one = (i) => hsv(i, h0 - 32 * rndMax(3), s0, v0); if (init) each(one); else if (scale16(timer, qadd(speed, 16)) % 10 === 0) one(rndMax(n)); },
    DIGITAL_RAIN: digitalRain,
    PIXEL_RAIN: (init) => { if (init) pixIndex = rndMax(n); if (pixTimer < timer) { hsv(pixIndex, ...pixel()); pixIndex = rndMax(n); pixTimer = timer + 2048 - scale16(1792, speed); } },
    PIXEL_FLOW: (init) => {
      if (flowWait > timer) return;
      if (init || !flow.length) { frame.fill(0); flow = [...Array(n)].map(() => hsvToRgb(...pixel())); }
      flow.forEach((c, i) => set(i, ...c));
      flow.shift(); flow.push(hsvToRgb(...pixel()));
      flowWait = timer + flowMs();
    },
    PIXEL_FRACTAL: (init) => {
      if (init || !lit.length) { frame.fill(0); lit = matrix.map(() => new Array(mid).fill(false)); }
      if (timer <= fracWait) return;
      const on = hsvToRgb(h0, s0, v0);
      matrix.forEach((m, r) => {
        for (let c = 0; c < mid; c++) for (const l of [m[c], m[cols - 1 - c]]) if (l !== NONE) set(l, ...(lit[r][c] ? on : [0, 0, 0]));
        lit[r].shift(); lit[r].push(!(rnd() & 3));
      });
      fracWait = timer + flowMs();
    },
    STARLIGHT: (init) => starlight(init), STARLIGHT_DUAL_HUE: (init) => starlight(init, "h"), STARLIGHT_DUAL_SAT: (init) => starlight(init, "s"),
    STARLIGHT_SMOOTH: (init) => { if (init) phase.fill(0); const t = timeI(); each((i) => { phase[i] ||= rnd(); hsv(i, h0, s0, scale8(pulse((t + phase[i]) >> 1), v0)); }); },
    // ---- the ones that react to typing
    TYPING_HEATMAP: (init) => {
      if (init) { frame.fill(0); heat.fill(0); coolTimer = timer; }
      const ms = trunc(3200 / (speed + 1)), steps = trunc((timer - coolTimer) / ms);
      coolTimer += steps * ms;
      each((i) => { const v = heat[i]; hsv(i, 170 - qsub(v, 85), s0, scale8((qadd(170, v) - 170) * 3, v0)); heat[i] = qsub(v, Math.min(steps, 255)); });
    },
    SOLID_REACTIVE_SIMPLE: () => each((i) => hsv(i, wheel(slowHue()), s0, scale8(255 - sinceHit(i), v0))),
    SOLID_REACTIVE: () => each((i) => hsv(i, wheel(slowHue() + scale8(255 - sinceHit(i), 64)), s0, v0)),
    SOLID_REACTIVE_CROSS: () => rings(false, true), SOLID_REACTIVE_MULTICROSS: () => rings(true, true),
    SPLASH: () => rings(false), MULTISPLASH: () => rings(true),
    SOLID_SPLASH: () => splash(false, (dx, dy, d, t) => [t - d]), SOLID_MULTISPLASH: () => splash(true, (dx, dy, d, t) => [t - d]),
    SOLID_REACTIVE_WIDE: () => splash(false, wide), SOLID_REACTIVE_MULTIWIDE: () => splash(true, wide),
    SOLID_REACTIVE_NEXUS: () => splash(false, nexus), SOLID_REACTIVE_MULTINEXUS: () => splash(true, nexus),
  };
  const wide = (dx, dy, d, t) => [t + d * 5, wheel(slowHue())];
  const nexus = (dx, dy, d, t) => [d > 72 || (Math.abs(dx) > 8 && Math.abs(dy) > 8) ? 255 : t - d, h0 + trunc(dy / 4)];

  return {
    frame, keyLed,
    // A key went down (call before the frame, as the keyboard does)
    hit(key, effect) {
      const led = keyLed[key];
      if (led === undefined || led === NONE) return;
      if (hits.length >= HITS) hits.shift();
      hits.push({ x: points[led][0], y: points[led][1], index: led, tick: 0 });
      if (!/TYPING_HEATMAP$/.test(effect)) return;
      each((i, x, y) => {
        if (i === led) { heat[i] = qadd(qadd(heat[i], 32), 32); return; }
        const d = far(x - points[led][0], y - points[led][1]);
        if (d <= 40) heat[i] = qadd(heat[i], Math.min(40 - d, 16));
      });
    },
    // One frame at `now` ms: R, G, B per light
    draw(cfg, now) {
      const gone = now - timer;
      hits = hits.filter((x) => 65535 - gone >= x.tick).map((x) => ({ ...x, tick: x.tick + gone }));
      timer = now;
      h0 = cfg.hue & 255; s0 = cfg.sat & 255; v0 = cfg.val & 255; speed = cfg.speed & 255; range = cfg.range ?? 255;
      const init = cfg.effect !== last;
      last = cfg.effect;
      (FX[cfg.effect.replace("RGB_EFFECT_", "")] || FX.OFF)(init, cfg);
      return frame;
    },
    reset() { last = -1; hits = []; },
  };
}
