// How does a keyboard's stock firmware go back to its maker's updater?
//
// Read-only: the stock program is looked at, never run on the PC as a
// program. The bootloader in front of it is not in the file, but the program
// has to leave it a message before it restarts: a magic word in RAM, a
// backup register, a flag in flash, or a page it erases; or it jumps to the
// bootloader or the chip's ROM loader itself. This file follows the Thumb-2
// code just far enough to see those writes: a small evaluator that knows, for
// every register, which bits it is sure of. It starts at each function, takes
// both ways at a branch it cannot decide, and notes writes to fixed places
// on every way that ends in a restart.
//
//   findBootEntry(stock, base, chip) -> null, or
//     {kind, addr, value, width, ways:[{kind, addr, value, width}], sure, at, rom, others}
//   kinds: "ram" | "backup" | "flash" | "erase" | "jump" (fw/include/soul_any.h)
//
// `sure` false: the write looks like a message, but it could be the program's
// own variable. Callers should say so and ask.

export const KINDS = { none: 0, ram: 1, backup: 2, flash: 3, erase: 4, jump: 5, self: 6 };
export const kindCode = (w) => KINDS[w.kind] | (((w.width ?? 4) & 0xff) << 8);

const ALL = 0xffffffff;
const U = { v: 0, m: 0 }; // nothing known
const K = (v) => ({ v: v >>> 0, m: ALL });
const known = (x) => x.m === ALL;

const ror = (v, n) => (n &= 31, n ? ((v >>> n) | (v << (32 - n))) >>> 0 : v >>> 0);
const sext = (v, bits) => (v << (32 - bits)) >> (32 - bits);
const and = (a, b) => ({ m: ((a.m & b.m) | (a.m & ~a.v) | (b.m & ~b.v)) >>> 0, v: (a.v & b.v & a.m & b.m) >>> 0 });
const or = (a, b) => ({ m: ((a.m & b.m) | (a.m & a.v) | (b.m & b.v)) >>> 0, v: ((a.v & a.m) | (b.v & b.m)) >>> 0 });
const xor = (a, b) => ({ m: (a.m & b.m) >>> 0, v: ((a.v ^ b.v) & a.m & b.m) >>> 0 });
const not = (a) => ({ m: a.m, v: (~a.v & a.m) >>> 0 });
const lsl = (a, n) => (n >= 32 ? K(0) : n ? { m: ((a.m << n) | ((1 << n) - 1)) >>> 0, v: (a.v << n) >>> 0 } : a);
const lsr = (a, n) => (n >= 32 ? K(0) : n ? { m: ((a.m >>> n) | ~(ALL >>> n)) >>> 0, v: a.v >>> n } : a);
const asr = (a, n) => (n = Math.min(n, 31), known(a) ? K((a.v | 0) >> n) : U);
// Sums keep the low bits both sides know
const add = (a, b, c = 0) => {
  if (known(a) && known(b)) return K(a.v + b.v + c);
  const lo = a.m & b.m, t = ~lo & (lo + 1), mask = t ? (t - 1) >>> 0 : ALL;
  return { m: mask, v: ((a.v + b.v + c) & mask) >>> 0 };
};
const sub = (a, b) => add(a, not(b), 1);

const thumbImm = (i12) => {
  const b = i12 & 0xff;
  if (i12 >>> 10) return ror(0x80 | (i12 & 0x7f), i12 >>> 7);
  return [b, (b << 16) | b, (b << 24) | (b << 8), (b << 24) | (b << 16) | (b << 8) | b][(i12 >>> 8) & 3] >>> 0;
};
const shiftR = (a, type, n) => (type === 0 ? lsl(a, n) : type === 1 ? lsr(a, n || 32) : type === 2 ? asr(a, n || 32) : n && known(a) ? K(ror(a.v, n)) : U);

const SCB_AIRCR = 0xe000ed0c, SCB_VTOR = 0xe000ed08;
const STACK = 0x2ffe0000; // where the evaluator keeps the stack: not a real address

// Register blocks that hold a message over a reset
const inBackup = (a) => (a >= 0x40002850 && a < 0x400028a0) || (a >= 0x40006c04 && a < 0x40006cc0) || (a >= 0x40024000 && a < 0x40025000);
// Flash controllers: F1 / GD32F30x / N32G (0x40022000), F4 / AT32F4 (0x40023C00)
const inFlashCtl = (a) => (a >= 0x40022000 && a < 0x40022400) || (a >= 0x40023c00 && a < 0x40024000);
const isRom = (a) => a >= 0x1fff0000 && a < 0x1fffff00;
const isRam = (a) => (a >= 0x20000000 && a < 0x20080000) || (a >= 0x10000000 && a < 0x10010000);

const F4_SECTORS = [16, 16, 16, 16, 64, 128, 128, 128, 128, 128, 128, 128].reduce((a, k) => (a.push([a.length ? a.at(-1)[0] + a.at(-1)[1] : 0x08000000, k * 1024]), a), []);

class Machine {
  constructor(stock, base) {
    this.b = stock;
    this.base = base >>> 0;
    this.end = base + stock.length;
    this.dv = new DataView(stock.buffer, stock.byteOffset, stock.byteLength);
    this.memo = new Map();
  }
  inside(a) { return a >= this.base && a < this.end; }
  h(a) { return this.dv.getUint16(a - this.base, true); }
  rom(a, w) {
    const o = a - this.base;
    if (o < 0 || o + w > this.b.length) return null;
    return w === 4 ? this.dv.getUint32(o, true) : w === 2 ? this.dv.getUint16(o, true) : this.b[o];
  }

  /**
   * Every way through one function (calls are not followed, only noted).
   * -> [{ev: [...], end}]; ev: {t:"w", a, v, w, at} | {t:"call", to, r:[4], at}
   *    | {t:"reset", at} | {t:"go", a, at} (jump through the vector at a)
   */
  paths(start, args = null, { maxPaths = 48, maxSteps = 6000 } = {}) {
    const done = [];
    let steps = 0;
    const st0 = { pc: start, r: Array.from({ length: 16 }, (_, i) => (args && i < 4 && args[i] ? args[i] : U)), mem: new Map(), ev: [], fl: null, it: [], seen: new Map(), n: 0 };
    st0.r[13] = K(STACK);
    st0.r[14] = U;
    const todo = [st0];
    while (todo.length && done.length < maxPaths && steps < maxSteps) {
      const s = todo.pop();
      for (;;) {
        if (steps++ > maxSteps || s.n++ > 1500) { done.push({ ev: s.ev, end: "cut" }); break; }
        if (!this.inside(s.pc) || !this.inside(s.pc + 1)) { done.push({ ev: s.ev, end: "out" }); break; }
        const at = s.pc, fork = this.step(s);
        if (fork) {
          // A loop whose end is not known: round it twice at most
          const again = (s.seen.get(at) || 0) + 1;
          if (again > 2) { done.push({ ev: s.ev, end: "loop" }); break; }
          s.seen.set(at, again);
          fork.seen.set(at, again);
        }
        if (s.over) { done.push({ ev: s.ev, end: s.over }); break; }
        if (fork) {
          if (todo.length < 64) todo.push(fork);
        }
      }
    }
    return done;
  }

  clone(s, pc) {
    return { ...s, pc, r: s.r.slice(), mem: new Map(s.mem), ev: s.ev.slice(), it: s.it.slice(), seen: new Map(s.seen), over: undefined };
  }

  load(s, a, w) {
    if (!known(a)) return U;
    const at = a.v;
    const m = s.mem.get(at);
    if (m && m.w === w) return m.v;
    if (m) return U;
    const c = this.rom(at, w);
    if (c !== null) return K(c);
    // A word of the bootloader's or the ROM's vector table: remember which
    if (w === 4 && (at < this.base && at >= 0x08000000 || isRom(at) || at === 0 || at === 4)) return { v: 0, m: 0, from: at };
    if (inFlashCtl(at) || inBackup(at)) s.touch = true;
    return U;
  }

  store(s, a, v, w, at) {
    if (!known(a)) { s.ev.push({ t: "x" }); return; }
    s.mem.set(a.v, { v, w });
    if (a.v >= STACK - 0x10000 && a.v < STACK + 0x10000) return;
    s.ev.push({ t: "w", a: a.v, v, w, at });
    if (a.v === SCB_AIRCR && (v.v & v.m) >>> 16 === 0x05fa && v.v & v.m & 4) {
      s.ev.push({ t: "reset", at });
      s.over = "reset";
    }
  }

  // The condition with the flags known: true / false, null when not known
  cond(s, c) {
    const f = s.fl;
    if (c === 14) return true;
    if (!f) return null;
    const { a, b, op } = f;
    let r;
    if (op === "cmp" && known(a) && known(b)) {
      const x = a.v, y = b.v, sx = x | 0, sy = y | 0;
      r = [x === y, x !== y, x >= y, x < y, sx - sy < 0, sx - sy >= 0, false, true, x > y, x <= y, sx >= sy, sx < sy, sx > sy, sx <= sy][c];
    } else if (op === "res") {
      // Z and N only
      const z = a.v & a.m ? false : known(a) ? true : null;
      const n = a.m & 0x80000000 ? !!(a.v & 0x80000000) : null;
      r = c === 0 ? z : c === 1 ? (z === null ? null : !z) : c === 4 ? n : c === 5 ? (n === null ? null : !n) : null;
    } else if (op === "cmp" && (c === 0 || c === 1)) {
      // They differ in a bit both are sure of
      const d = (a.v ^ b.v) & a.m & b.m;
      r = d ? c === 1 : null;
    } else r = null;
    return r === undefined ? null : r;
  }

  branch(s, c, to, next) {
    const r = this.cond(s, c);
    if (r === true) { s.pc = to; return null; }
    if (r === false) { s.pc = next; return null; }
    const f = this.clone(s, to);
    s.pc = next;
    return f;
  }

  leave(s, target, at) {
    // bx / blx / pop pc / tail call
    if (target.from !== undefined) { s.ev.push({ t: "go", a: target.from - 4, at }); s.over = "go"; return; }
    s.over = "ret";
  }

  call(s, to, at, ret) {
    s.ev.push({ t: "call", to: to >>> 0, r: s.r.slice(0, 4), at });
    // Compiled code reads r1..r3 after a call only when it knows that the
    // function left them alone, so they keep their values
    s.r[0] = U;
    s.fl = null;
    s.pc = ret;
  }

  step(s) {
    const at = s.pc, i = this.h(at), r = s.r, pc4 = (at + 4) & ~3;
    // IT block: this one may be skipped
    let inIt = false;
    if (s.it.length) {
      inIt = true;
      const run = s.it.shift();
      if (!run) { s.pc += i >>> 11 >= 0x1d ? 4 : 2; return null; }
    }
    if (i >>> 11 >= 0x1d) {
      if (!this.inside(at + 3)) { s.over = "out"; return null; }
      return this.step32(s, i, this.h(at + 2), at, inIt);
    }
    s.pc = at + 2;
    const flags = (v) => { if (!inIt) s.fl = { op: "res", a: v }; };
    const top = i >>> 11, d3 = i & 7, n3 = (i >>> 3) & 7, m3 = (i >>> 6) & 7, imm5 = (i >>> 6) & 31, d8 = (i >>> 8) & 7, imm8 = i & 255;
    switch (top) {
      case 0: r[d3] = lsl(r[n3], imm5); flags(r[d3]); return null;
      case 1: r[d3] = lsr(r[n3], imm5 || 32); flags(r[d3]); return null;
      case 2: r[d3] = asr(r[n3], imm5 || 32); flags(r[d3]); return null;
      case 3: {
        const m = i & 0x400 ? K(m3) : r[m3];
        r[d3] = i & 0x200 ? sub(r[n3], m) : add(r[n3], m);
        flags(r[d3]);
        return null;
      }
      case 4: r[d8] = K(imm8); flags(r[d8]); return null;
      case 5: s.fl = { op: "cmp", a: r[d8], b: K(imm8) }; return null;
      case 6: r[d8] = add(r[d8], K(imm8)); flags(r[d8]); return null;
      case 7: r[d8] = sub(r[d8], K(imm8)); flags(r[d8]); return null;
      case 8: {
        if (!(i & 0x400)) {
          const a = r[d3], b = r[n3], op = (i >>> 6) & 15;
          const sh = known(b) ? b.v & 255 : -1;
          if (op === 8) { s.fl = { op: "res", a: and(a, b) }; return null; }
          if (op === 10) { s.fl = { op: "cmp", a, b }; return null; }
          if (op === 11) { s.fl = null; return null; }
          r[d3] = [() => and(a, b), () => xor(a, b), () => (sh < 0 ? U : lsl(a, sh)), () => (sh < 0 ? U : lsr(a, sh)), () => (sh < 0 ? U : asr(a, sh)),
            () => U, () => U, () => (sh < 0 || !known(a) ? U : K(ror(a.v, sh))), null, () => sub(K(0), b), null, null,
            () => or(a, b), () => (known(a) && known(b) ? K(Math.imul(a.v, b.v)) : U), () => and(a, not(b)), () => not(b)][op]();
          flags(r[d3]);
          return null;
        }
        const op = (i >>> 8) & 3, m = (i >>> 3) & 15, d = d3 | ((i >>> 4) & 8);
        const rm = m === 15 ? K(at + 4) : r[m];
        if (op === 3) {
          if (i & 0x80) {
            if (rm.from !== undefined) { this.leave(s, rm, at); return null; }
            if (known(rm) && this.inside(rm.v & ~1)) this.call(s, rm.v & ~1, at, at + 2);
            else { r[0] = r[1] = r[2] = r[3] = r[12] = U; s.fl = null; }
          } else if (m !== 14 && known(rm) && this.inside(rm.v & ~1)) s.pc = rm.v & ~1;
          else this.leave(s, rm, at);
          return null;
        }
        if (op === 1) { s.fl = { op: "cmp", a: r[d], b: rm }; return null; }
        const v = op === 0 ? add(d === 15 ? K(at + 4) : r[d], rm) : rm;
        if (d === 15) { if (known(v) && this.inside(v.v & ~1)) s.pc = v.v & ~1; else this.leave(s, v, at); } else r[d] = v;
        return null;
      }
      case 9: r[d8] = this.load(s, K(pc4 + imm8 * 4), 4); return null;
      case 10: case 11: {
        const a = add(r[n3], r[m3]), op = (i >>> 9) & 7;
        if (op < 3) this.store(s, a, op === 0 ? r[d3] : and(r[d3], K(op === 1 ? 0xffff : 0xff)), [4, 2, 1][op], at);
        else {
          const w = [0, 0, 0, 1, 4, 2, 1, 2][op];
          let v = this.load(s, a, w);
          if (op === 3 || op === 7) v = known(v) ? K(sext(v.v, w * 8)) : U;
          else if (w < 4) v = and(v, K(w === 2 ? 0xffff : 0xff));
          r[d3] = v;
        }
        return null;
      }
      case 12: this.store(s, add(r[n3], K(imm5 * 4)), r[d3], 4, at); return null;
      case 13: r[d3] = this.load(s, add(r[n3], K(imm5 * 4)), 4); return null;
      case 14: this.store(s, add(r[n3], K(imm5)), and(r[d3], K(255)), 1, at); return null;
      case 15: r[d3] = and(this.load(s, add(r[n3], K(imm5)), 1), K(255)); return null;
      case 16: this.store(s, add(r[n3], K(imm5 * 2)), and(r[d3], K(0xffff)), 2, at); return null;
      case 17: r[d3] = and(this.load(s, add(r[n3], K(imm5 * 2)), 2), K(0xffff)); return null;
      case 18: this.store(s, add(r[13], K(imm8 * 4)), r[d8], 4, at); return null;
      case 19: r[d8] = this.load(s, add(r[13], K(imm8 * 4)), 4); return null;
      case 20: r[d8] = K(pc4 + imm8 * 4); return null;
      case 21: r[d8] = add(r[13], K(imm8 * 4)); return null;
      case 22: case 23: {
        if ((i & 0xff00) === 0xb000) { r[13] = i & 0x80 ? sub(r[13], K((i & 0x7f) * 4)) : add(r[13], K((i & 0x7f) * 4)); return null; }
        if ((i & 0xf500) === 0xb100) {
          const to = at + 4 + (((i >>> 9) & 1) << 6) + (((i >>> 3) & 31) << 1), nz = !!(i & 0x800), v = r[d3];
          const z = v.v & v.m ? false : known(v) ? true : null;
          if (z === null) {
            const f = this.clone(s, to);
            // On the way where it is zero, it is known to be zero
            (nz ? s : f).r[d3] = K(0);
            return f;
          }
          if (z !== nz) s.pc = to;
          return null;
        }
        if ((i & 0xffc0) === 0xb200) { r[d3] = known(r[n3]) ? K(sext(r[n3].v, 16)) : U; return null; }
        if ((i & 0xffc0) === 0xb240) { r[d3] = known(r[n3]) ? K(sext(r[n3].v, 8)) : U; return null; }
        if ((i & 0xffc0) === 0xb280) { r[d3] = and(r[n3], K(0xffff)); return null; }
        if ((i & 0xffc0) === 0xb2c0) { r[d3] = and(r[n3], K(0xff)); return null; }
        if ((i & 0xfe00) === 0xb400) {
          const list = [];
          for (let k = 0; k < 8; k++) if (i & (1 << k)) list.push(k);
          if (i & 0x100) list.push(14);
          r[13] = sub(r[13], K(list.length * 4));
          list.forEach((k, j) => this.store(s, add(r[13], K(j * 4)), r[k], 4, at));
          return null;
        }
        if ((i & 0xfe00) === 0xbc00) {
          for (let k = 0; k < 8; k++) if (i & (1 << k)) { r[k] = this.load(s, r[13], 4); r[13] = add(r[13], K(4)); }
          if (i & 0x100) { r[13] = add(r[13], K(4)); s.over = "ret"; }
          return null;
        }
        if ((i & 0xff00) === 0xbf00 && i & 15) {
          // IT: with flags that are not known, both ways
          const c = (i >>> 4) & 15, mask = i & 15;
          const n = mask & 1 ? 4 : mask & 2 ? 3 : mask & 4 ? 2 : 1;
          const same = [true];
          for (let k = 1; k < n; k++) same.push(((mask >>> (4 - k)) & 1) === (c & 1));
          const res = this.cond(s, c);
          if (res !== null) { s.it = same.map((x) => x === res); return null; }
          const f = this.clone(s, s.pc);
          s.it = same.map((x) => !x);
          f.it = same;
          return f;
        }
        if ((i & 0xffc0) === 0xba00 && known(r[n3])) { const v = r[n3].v; r[d3] = K(((v & 255) << 24) | ((v & 0xff00) << 8) | ((v >>> 8) & 0xff00) | (v >>> 24)); return null; }
        if ((i & 0xff00) === 0xba00) { r[d3] = U; return null; }
        return null; // hints, cps
      }
      case 24: case 25: {
        for (let k = 0; k < 8; k++) if (i & (1 << k)) {
          if (top === 24) this.store(s, r[d8], r[k], 4, at); else r[k] = this.load(s, r[d8], 4);
          r[d8] = add(r[d8], K(4));
        }
        return null;
      }
      case 26: case 27: {
        const c = (i >>> 8) & 15;
        if (c === 14) { s.over = "bad"; return null; }
        if (c === 15) return null;
        return this.branch(s, c, at + 4 + sext(imm8, 8) * 2, at + 2);
      }
      case 28: s.pc = at + 4 + sext(i & 0x7ff, 11) * 2; return null;
      default: s.over = "bad"; return null;
    }
  }

  step32(s, i, j, at, inIt) {
    const r = s.r, pc4 = (at + 4) & ~3;
    s.pc = at + 4;
    const n = i & 15, t = j >>> 12, d = (j >>> 8) & 15, m = j & 15;
    const flags = (v) => { if (i & 0x10 && !inIt) s.fl = { op: "res", a: v }; };
    if (i >>> 11 === 0x1e && j & 0x8000) {
      const sbit = (i >>> 10) & 1;
      if (j & 0x1000) {
        // BL / B.W
        const i1 = ~((j >>> 13) ^ sbit) & 1, i2 = ~((j >>> 11) ^ sbit) & 1;
        const off = sext((sbit << 24) | (i1 << 23) | (i2 << 22) | ((i & 0x3ff) << 12) | ((j & 0x7ff) << 1), 25);
        const to = at + 4 + off;
        if (j & 0x4000) { this.call(s, to, at, at + 4); return null; }
        // A branch far away is a call that does not come back
        if (Math.abs(off) > 0x800) { this.call(s, to, at, at + 4); s.over = "ret"; } else s.pc = to;
        return null;
      }
      const c = (i >>> 6) & 15;
      if ((c & 14) !== 14) {
        const off = sext((sbit << 20) | (((j >>> 11) & 1) << 19) | (((j >>> 13) & 1) << 18) | ((i & 0x3f) << 12) | ((j & 0x7ff) << 1), 21);
        return this.branch(s, c, at + 4 + off, at + 4);
      }
      if ((i & 0xffe0) === 0xf3e0) r[d] = U; // mrs
      return null; // msr, barriers
    }
    if (i >>> 11 === 0x1e) {
      const i12 = ((i >>> 10) & 1) << 11 | ((j >>> 12) & 7) << 8 | (j & 255);
      if (!(i & 0x200)) {
        const op = (i >>> 5) & 15, b = K(thumbImm(i12)), a = r[n];
        let v;
        switch (op) {
          case 0: v = and(a, b); break;
          case 1: v = and(a, not(b)); break;
          case 2: v = n === 15 ? b : or(a, b); break;
          case 3: v = n === 15 ? not(b) : or(a, not(b)); break;
          case 4: v = xor(a, b); break;
          case 8: v = add(a, b); if (d === 15) { s.fl = null; return null; } break;
          case 13: v = sub(a, b); if (d === 15) { s.fl = { op: "cmp", a, b }; return null; } break;
          case 14: v = sub(b, a); break;
          default: v = U;
        }
        if (d === 15) { s.fl = { op: "res", a: v }; return null; }
        r[d] = v;
        flags(v);
        return null;
      }
      const op = (i >>> 4) & 31, imm16 = (n << 12) | i12;
      if (op === 4) r[d] = K(imm16);
      else if (op === 12) r[d] = or(and(r[d], K(0xffff)), K(imm16 << 16));
      else if (op === 0) r[d] = n === 15 ? K(pc4 + i12) : add(r[n], K(i12));
      else if (op === 10) r[d] = n === 15 ? K(pc4 - i12) : sub(r[n], K(i12));
      else {
        const lsb = ((j >>> 12) & 7) << 2 | ((j >>> 6) & 3), w = j & 31;
        if (op === 28) r[d] = and(lsr(r[n], lsb), K(w === 31 ? ALL : (1 << (w + 1)) - 1));
        else if (op === 20) r[d] = known(r[n]) ? K(sext((r[n].v >>> lsb) & (w === 31 ? ALL : (1 << (w + 1)) - 1), w + 1)) : U;
        else if (op === 22) {
          const mask = ((w - lsb === 31 ? ALL : (1 << (w - lsb + 1)) - 1) << lsb) >>> 0;
          r[d] = or(and(r[d], K(~mask)), n === 15 ? K(0) : and(lsl(r[n], lsb), K(mask)));
        } else r[d] = U;
      }
      return null;
    }
    // 0b11101x and 0b11111x
    const hi = i >>> 9;
    if (hi === 0x74) {
      if (!(i & 0x40)) { // ldm / stm
        const load = !!(i & 0x10), db = ((i >>> 7) & 3) === 2, list = [];
        for (let k = 0; k < 16; k++) if (j & (1 << k)) list.push(k);
        let a = db ? sub(r[n], K(list.length * 4)) : r[n];
        const end = db ? a : add(r[n], K(list.length * 4));
        for (const k of list) {
          if (load) { const v = this.load(s, a, 4); if (k === 15) s.over = "ret"; else r[k] = v; } else this.store(s, a, r[k], 4, at);
          a = add(a, K(4));
        }
        if (i & 0x20) r[n] = end;
        return null;
      }
      // ldrd / strd, exclusives, tbb / tbh
      if ((i & 0xfff0) === 0xe8d0 && (j & 0xffe0) === 0xf000) { s.over = "switch"; return this.table(s, i, j, at); }
      if ((i & 0x120) === 0) { r[(i & 0x10) ? t : m] = U; if (i & 0x10) r[d] = d === 15 ? r[d] : U; return null; }
      const off = K((j & 255) * 4), base = n === 15 ? K(pc4) : r[n], x = i & 0x80 ? add(base, off) : sub(base, off), a = i & 0x100 ? x : base;
      if (i & 0x10) { r[t] = this.load(s, a, 4); r[d] = this.load(s, add(a, K(4)), 4); } else { this.store(s, a, r[t], 4, at); if (!s.over) this.store(s, add(a, K(4)), r[d], 4, at); }
      if (i & 0x20) r[n] = x;
      return null;
    }
    if (hi === 0x75) { // shifted register
      const op = (i >>> 5) & 15, b = shiftR(r[m], (j >>> 4) & 3, ((j >>> 12) & 7) << 2 | ((j >>> 6) & 3)), a = r[n];
      let v;
      switch (op) {
        case 0: v = and(a, b); break;
        case 1: v = and(a, not(b)); break;
        case 2: v = n === 15 ? b : or(a, b); break;
        case 3: v = n === 15 ? not(b) : or(a, not(b)); break;
        case 4: v = xor(a, b); break;
        case 8: v = add(a, b); if (d === 15) { s.fl = null; return null; } break;
        case 13: v = sub(a, b); if (d === 15) { s.fl = { op: "cmp", a, b }; return null; } break;
        case 14: v = sub(b, a); break;
        default: v = U;
      }
      if (d === 15) { s.fl = { op: "res", a: v }; return null; }
      r[d] = v;
      flags(v);
      return null;
    }
    if ((i & 0xfe00) === 0xf800) { // single load / store
      const size = [1, 2, 4, 0][(i >>> 5) & 3], load = !!(i & 0x10), sign = !!(i & 0x100);
      if (!size) { s.over = "bad"; return null; }
      let a, wb = null;
      if (n === 15) a = K(i & 0x80 ? pc4 + (j & 0xfff) : pc4 - (j & 0xfff));
      else if (i & 0x80) a = add(r[n], K(j & 0xfff));
      else if (j & 0x800) {
        const x = j & 0x200 ? add(r[n], K(j & 255)) : sub(r[n], K(j & 255));
        a = j & 0x400 ? x : r[n];
        if (j & 0x100) wb = x;
      } else a = add(r[n], lsl(r[m], (j >>> 4) & 3));
      if (load) {
        let v = this.load(s, a, size);
        if (sign) v = known(v) ? K(sext(v.v, size * 8)) : U; else if (size < 4) v = and(v, K(size === 2 ? 0xffff : 0xff));
        if (t === 15) {
          if (size === 4) { if (known(v) && this.inside(v.v & ~1)) s.pc = v.v & ~1; else this.leave(s, v, at); }
        } else r[t] = v;
      } else this.store(s, a, size === 4 ? r[t] : and(r[t], K(size === 2 ? 0xffff : 0xff)), size, at);
      if (wb) r[n] = wb;
      return null;
    }
    if ((i & 0xff00) === 0xfa00) {
      const op = (i >>> 4) & 15;
      if (!(j & 0x80)) { // shift by register
        const sh = known(r[m]) ? r[m].v & 255 : -1, a = r[n];
        r[d] = sh < 0 ? U : op < 2 ? lsl(a, sh) : op < 4 ? lsr(a, sh) : op < 6 ? asr(a, sh) : known(a) ? K(ror(a.v, sh)) : U;
        return null;
      }
      const x = known(r[m]) ? K(ror(r[m].v, ((j >>> 4) & 3) * 8)) : j & 0x30 ? U : r[m];
      if (n === 15 && op === 1) r[d] = and(x, K(0xffff));
      else if (n === 15 && op === 5) r[d] = and(x, K(0xff));
      else r[d] = U;
      return null;
    }
    if ((i & 0xff80) === 0xfb00) {
      const a = r[n], b = r[m], ra = r[t];
      if (((i >>> 4) & 7) === 0 && known(a) && known(b)) {
        const p = K(Math.imul(a.v, b.v)), op2 = (j >>> 4) & 15;
        r[d] = t === 15 ? p : op2 ? sub(ra, p) : add(ra, p);
      } else r[d] = U;
      return null;
    }
    if ((i & 0xff80) === 0xfb80) {
      if ((i & 0xf0) === 0xb0 && known(r[n]) && known(r[m])) r[d] = K(r[m].v ? Math.floor(r[n].v / r[m].v) : 0);
      else { r[d] = U; if (t < 13) r[t] = U; }
      return null;
    }
    // Floating point: only what lands in a core register matters
    if ((i & 0xff00) === 0xee00 && i & 0x10 && j & 0x10 && t < 13) r[t] = U;
    if ((i & 0xffe0) === 0xec40 && i & 0x10) { r[t] = U; if (n < 13) r[n] = U; }
    if (i >>> 12 === 0xf && (i & 0x0c00) !== 0x0c00 && i >>> 11 !== 0x1e) { /* preloads */ }
    return null;
  }

  // tbb / tbh with an index that is not known: every case (up to 40)
  table(s, i, j, at) {
    const n = i & 15, half = !!(j & 0x10), tb = n === 15 ? at + 4 : known(s.r[n]) ? s.r[n].v : 0;
    s.over = "switch";
    if (!tb) return null;
    s.cases = [];
    let min = Infinity;
    for (let k = 0; k < 40; k++) {
      const o = this.rom(tb + (half ? k * 2 : k), half ? 2 : 1);
      if (o === null || tb + (half ? k * 2 : k) >= min) break;
      const to = at + 4 + o * 2;
      min = Math.min(min, to);
      if (!s.cases.includes(to)) s.cases.push(to);
    }
    return null;
  }
}

// What a write looks like
function classify(e, m, sp, busy) {
  if (e.t !== "w") return null;
  const v = e.v, sure = known(v) || (e.w < 4 && (v.m & (e.w === 1 ? 0xff : 0xffff)) === (e.w === 1 ? 0xff : 0xffff));
  if (inBackup(e.a) && sure && v.v) return { kind: "backup", addr: e.a, value: v.v, width: e.w === 1 ? 4 : e.w, score: v.v > 1 ? 6 : 4, at: e.at };
  if (e.a >= 0x08000000 && e.a < 0x08200000 && sure) return { kind: "flash", addr: e.a, value: v.v, width: e.w, score: 5, at: e.at };
  if (isRam(e.a) && sure) {
    const x = v.v >>> 0;
    if (e.w === 4 && isRam(x) || (x >= 0x08000000 && x < 0x08200000) || (x >= 0x40000000 && x < 0x60000000)) return null; // pointers
    let score = 0;
    if (x > 0xff && x !== 0xffff && x !== ALL) score += 2;
    if (x > 0xffff) score += 1;
    const bytes = [x & 255, (x >>> 8) & 255, (x >>> 16) & 255, x >>> 24];
    // 0x96969696, 0xDEADBEEF, 0x55AA55AA: not a count, a size or a flag word
    const bits = [...x.toString(2)].filter((c) => c === "1").length;
    if (e.w === 4 && bits >= 8 && bits <= 26 && bytes.every((b) => b && b !== 255)) score += 2;
    // At or above the first stack word: nothing of the program is there
    if (e.a >= sp) score += 2;
    if (((e.a + 0x40) & 0xfff) < 0x40 || ((e.a + 4) & 0x3ff) === 0) score += 1; // the last words of a RAM block
    // In the middle of the program's own variables
    if (e.a < sp && busy(e.a)) score -= 3;
    return score >= 3 ? { kind: "ram", addr: e.a, value: x, width: e.w, score, at: e.at } : null;
  }
  return null;
}

// Page erases: the controllers' "address" and "start" registers in one path
function erases(ev) {
  const out = [];
  let addr = null, per = false;
  for (const e of ev) {
    if (e.t !== "w") continue;
    const v = e.v;
    if (e.a === 0x40022014 || e.a === 0x40023c14) { addr = known(v) ? v.v : null; continue; } // F1 style and AT32
    if (e.a === 0x40022010 || e.a === 0x40023c10) {
      const ones = v.v & v.m;
      if (ones & 2) per = true;
      // AT32 / F1: SECERS bit 1, ERSTR bit 6. F4: SER bit 1, SNB bits 3..6, STRT bit 16
      if (e.a === 0x40023c10 && ones & 0x10000 && ones & 2 && (v.m & 0x78) === 0x78) {
        const s = F4_SECTORS[(ones >>> 3) & 15];
        if (s) out.push({ kind: "erase", addr: s[0], value: 0, width: 4, score: 4, at: e.at });
      } else if (ones & 0x40 && per && addr !== null && addr >= 0x08000000 && addr < 0x08200000) {
        out.push({ kind: "erase", addr, value: 0, width: 4, score: 4, at: e.at });
      }
    }
  }
  return out;
}

export function findBootEntry(stock, base, chip = "") {
  const bytes = stock.bytes || stock;
  if (!(bytes instanceof Uint8Array) || bytes.length < 0x200) return null;
  const m = new Machine(bytes, base ?? stock.base ?? 0x08000000);
  // Thumb only: no vector table, no answer (RISC-V chips, encrypted files)
  let head = -1;
  for (const o of [0, 0x40, 0x80, 0x100, 0x200, 0x400, 0x800, 0x1000]) {
    if (o + 8 > bytes.length) break;
    const sp = m.dv.getUint32(o, true), pc = m.dv.getUint32(o + 4, true);
    if (isRam(sp - 4) && !(sp & 3) && pc & 1 && m.inside(pc & ~1)) { head = o; break; }
  }
  if (head < 0) return null;
  const sp = m.dv.getUint32(head, true), app = m.base + head;

  // 1. Where functions start: the vector table, call targets, code pointers
  const starts = new Set();
  for (let o = head + 4; o < Math.min(head + 0x200, bytes.length - 3); o += 4) {
    const w = m.dv.getUint32(o, true);
    if (w & 1 && m.inside(w & ~1)) starts.add(w & ~1);
  }
  for (let o = 0; o + 4 <= bytes.length; o += 4) {
    const w = m.dv.getUint32(o, true);
    if (w & 1 && m.inside(w & ~1)) starts.add(w & ~1);
  }
  for (let o = 0; o + 4 <= bytes.length; o += 2) {
    const i = m.dv.getUint16(o, true), j = m.dv.getUint16(o + 2, true);
    if (i >>> 11 !== 0x1e || (j & 0xd000) !== 0xd000 && (j & 0xd000) !== 0x9000) continue;
    const sb = (i >>> 10) & 1, i1 = ~((j >>> 13) ^ sb) & 1, i2 = ~((j >>> 11) ^ sb) & 1;
    const to = m.base + o + 4 + sext((sb << 24) | (i1 << 23) | (i2 << 22) | ((i & 0x3ff) << 12) | ((j & 0x7ff) << 1), 25);
    if (m.inside(to)) starts.add(to);
  }

  const ramWords = [];
  for (let o = 0; o + 4 <= bytes.length; o += 4) { const w = m.dv.getUint32(o, true); if (isRam(w) && w < sp) ramWords.push(w); }
  const crowded = new Map();
  const busy = (a) => {
    if (!crowded.has(a)) crowded.set(a, ramWords.filter((w) => w !== a && Math.abs(w - a) < 0x200).length >= 2);
    return crowded.get(a);
  };

  // 2. One look at each function
  const fns = new Map();
  const memo = new Map();
  const look = (a, args = null) => {
    const k = a + (args ? ":" + args.map((x) => (x.m ? `${x.v}/${x.m}` : "")).join() : "");
    if (!memo.has(k)) memo.set(k, m.paths(a, args, args ? { maxPaths: 40, maxSteps: 5000 } : { maxPaths: 24, maxSteps: 4000 }));
    return memo.get(k);
  };
  const useful = (e) => e.t === "reset" || e.t === "go" || (e.t === "w" && (inBackup(e.a) || inFlashCtl(e.a) || (e.a >= 0x08000000 && e.a < 0x08200000)));
  const told = (e) => useful(e) || (e.t === "w" && isRam(e.a));
  for (const a of starts) {
    const ps = look(a);
    const f = { a, ps, calls: new Set(), ends: false, use: false };
    for (const p of ps) for (const e of p.ev) {
      if (e.t === "call") f.calls.add(e.to);
      if (e.t === "reset" || (e.t === "go" && (e.a < app || isRom(e.a)))) f.ends = true;
      if (useful(e)) f.use = true;
    }
    // bkp_write(n, value): a few lines that write where they are told
    f.small = ps.length <= 4 && !f.calls.size && ps.every((p) => p.ev.length <= 6) && ps.some((p) => p.ev.some((e) => e.t === "x"));
    fns.set(a, f);
  }
  // Functions that write to a place they are given (flash_program(addr, x),
  // backup_write(n, x)) touch the flash controller or the backup block, or
  // are called from one that does: up to three calls deep
  for (let k = 0; k < 3; k++) for (const f of fns.values()) if (!f.use) for (const c of f.calls) if (fns.get(c)?.use) { f.use = true; break; }

  // 3. From every restart back up through its callers
  const found = [];
  let budget = 60_000;
  const flatMemo = new Map();
  const flat = (a, args, depth) => {
    const k = `${a}:${depth}:${args ? args.map((x) => (x.m ? `${x.v}/${x.m}` : "")).join() : ""}`;
    if (!flatMemo.has(k)) flatMemo.set(k, budget < 0 ? [] : flat1(a, args, depth));
    return flatMemo.get(k);
  };
  const flat1 = (a, args, depth) => {
    // All ways through a function, with what its useful callees do put in
    const out = [];
    for (const p of look(a, args)) {
      let acc = [[]];
      let ended = false;
      budget--;
      for (const e of p.ev) {
        if (ended) break;
        if (e.t === "call" && depth > 0 && (fns.get(e.to)?.use || fns.get(e.to)?.small)) {
          const inner = flat(e.to, e.r, depth - 1);
          // The way that writes most, and every way that ends in a restart
          const best = inner.filter((x) => !x.end).sort((x, y) => y.ev.filter(told).length - x.ev.filter(told).length)[0];
          const stops = inner.filter((x) => x.end);
          for (const st of stops.slice(0, 6)) for (const pre of acc.slice(0, 4)) out.push({ ev: [...pre, ...st.ev], end: st.end });
          if (best?.ev.length) { budget -= best.ev.length >> 3; acc = acc.map((x) => (x.length > 400 ? x : [...x, ...best.ev])); }
          else if (stops.length) { ended = true; acc = []; }
          continue;
        }
        if (!told(e)) continue;
        budget -= acc.length;
        acc = acc.map((x) => [...x, e]);
        if (e.t === "reset" || e.t === "go") { ended = true; for (const x of acc) out.push({ ev: x, end: e }); acc = []; }
      }
      for (const x of acc) out.push({ ev: x, end: null });
      if (out.length > 200) break;
    }
    return out;
  };
  const roots = new Map(); // function -> how many calls above the restart
  for (const f of fns.values()) if (f.ends) roots.set(f.a, 0);
  for (let k = 1; k <= 3; k++) for (const f of [...fns.values()]) if (!roots.has(f.a)) for (const c of f.calls) if (roots.get(c) === k - 1) { roots.set(f.a, k); break; }
  for (const [a, lvl] of [...roots].sort((x, y) => x[1] - y[1]).slice(0, 160)) {
    for (const p of flat(a, null, Math.min(4, lvl + 2))) {
      if (!p.end) continue;
      const ways = [];
      for (const e of p.ev) {
        const c = classify(e, m, sp, busy);
        if (c && !ways.some((w) => w.kind === c.kind && w.addr === c.addr && w.value === c.value)) {
          const i = ways.findIndex((w) => w.kind === c.kind && w.addr === c.addr);
          if (i >= 0) ways[i] = c; else ways.push(c);
        }
      }
      for (const e of erases(p.ev)) if (!ways.some((w) => w.kind === "erase" && w.addr === e.addr) && !ways.some((w) => w.kind === "flash" && Math.abs(w.addr - e.addr) < 0x800)) ways.push(e);
      if (p.end.t === "go") {
        const to = p.end.a;
        if (isRom(to)) ways.push({ kind: "jump", addr: to, value: 0, width: 4, score: 3, at: p.end.at, rom: true });
        else if (to < app && !ways.length) continue; // back to the bootloader with no message: just a restart
      }
      if (ways.length) found.push({ ways, lvl, at: p.end.at, score: Math.max(...ways.map((w) => w.score)) - lvl * 0.5 });
    }
  }
  return choose(found, app, bytes, m, sp);
}

// A word written as two half-words is one message
function joined(ways) {
  const out = [];
  for (const w of [...ways].sort((a, b) => a.addr - b.addr)) {
    const p = out.at(-1);
    if (p && p.kind === w.kind && w.kind === "flash" && p.width === 2 && w.width === 2 && w.addr === p.addr + 2 && !(p.addr & 3)) { p.value = (p.value | (w.value << 16)) >>> 0; p.width = 4; } else out.push({ ...w });
  }
  return out;
}

function choose(found, app, bytes, m, sp) {
  if (!found.length) return null;
  for (const f of found) f.ways = joined(f.ways);
  // The same message on several ways counts once; the best way holds the
  // strongest write, then the fewest others
  const key = (w) => `${w.kind}:${w.addr}:${w.value}`;
  const seen = new Map();
  for (const f of found) {
    for (const w of f.ways) {
      const k = key(w), s = seen.get(k);
      if (!s || f.score > s.f.score || (f.score === s.f.score && f.ways.length < s.f.ways.length)) seen.set(k, { w, f });
    }
  }
  const all = [...seen.values()].sort((a, b) => b.w.score - b.f.lvl * 0.5 - (a.w.score - a.f.lvl * 0.5));
  // RongYuan's updater stays put when 0x55AA55AA is at 0x08004800, in the
  // page before the app. A rebuilt image can also show a stronger-looking
  // write that is only data the reader walked as code. That mailbox word
  // is the way back, so it wins when the walk found it.
  const mailbox = all.find((x) => x.w.kind === "flash" && x.w.value === 0x55aa55aa && x.w.addr < app);
  const best = mailbox || all[0], ways = best.f.ways.filter((w) => w.score >= 4 || w === best.w).slice(0, 3).map(({ kind, addr, value, width }) => ({ kind, addr, value, width }));
  const { kind, addr, value, width } = best.w;
  return {
    kind, addr, value, width, ways, rom: !!best.w.rom, at: best.w.at, sure: best.w.score >= (kind === "ram" ? 5 : 3),
    others: all.slice(1, 9).map(({ w }) => ({ kind: w.kind, addr: w.addr, value: w.value, width: w.width, score: w.score })),
  };
}
