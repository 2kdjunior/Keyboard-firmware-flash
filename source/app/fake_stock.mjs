// A pretend MAD68 HE Limited running its STOCK firmware, for tests: answers
// the settings reads in stock.mjs (VIA + MadLions channel 0x96, 32 bytes) with
// made-up but believable settings.
const STOCK_KEYMAP = [
  0x29, 0x1e, 0x1f, 0x20, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x2d, 0x2e, 0x2a, 0x49,
  0x2b, 0x14, 0x1a, 0x08, 0x15, 0x17, 0x1c, 0x18, 0x0c, 0x12, 0x13, 0x2f, 0x30, 0x31, 0x4c,
  0x39, 0x04, 0x16, 0x07, 0x09, 0x0a, 0x0b, 0x0d, 0x0e, 0x0f, 0x33, 0x34, 0x00, 0x28, 0x4b,
  0xe1, 0x00, 0x1d, 0x1b, 0x06, 0x19, 0x05, 0x11, 0x10, 0x36, 0x37, 0x38, 0xe5, 0x52, 0x4e,
  0xe0, 0xe3, 0xe2, 0x00, 0x00, 0x00, 0x2c, 0x00, 0x00, 0xe6, 0x409, 0xe4, 0x50, 0x51, 0x4f,
];
const SLOT = { W: 17, A: 31, S: 32, D: 33, CAPS: 30 };

export function fakeStock({ protocol = 9 } = {}) {
  const cm = (mm) => Math.round(mm * 100);
  const act = STOCK_KEYMAP.map((c) => (c ? cm(1.2) : 0));
  const rt = STOCK_KEYMAP.map(() => [0, 0, 0]);
  for (const s of [SLOT.W, SLOT.A, SLOT.S, SLOT.D]) { act[s] = cm(0.4); rt[s] = [1, cm(0.1), cm(0.15)]; }
  const deadBand = [cm(0.08), cm(0.15)];
  // slot: [mode, key1 row, col, key2 row, col, layer]
  const ak = { 0: [2, 2, 1, 2, 3, 0], 1: [1, 1, 2, 2, 2, 0], 2: [6, 0, 0, 0, 1, 0] }; // A/D SOCD, W/S Rappy Snappy, an OKS
  const keymap = [STOCK_KEYMAP.slice(), STOCK_KEYMAP.map(() => 0x01), STOCK_KEYMAP.map(() => 0x01), STOCK_KEYMAP.map(() => 0x01)];
  keymap[0][SLOT.CAPS] = 0xe0;                                   // Caps Lock made Left Ctrl
  for (let s = 1; s <= 12; s++) keymap[1][s] = 0x3a + s - 1;     // Fn + 1..= = F1..F12
  keymap[1][SLOT.W] = 0x7c01; keymap[1][SLOT.S] = 0x7c02;        // MadLions lighting keys
  const flat = keymap.flatMap((l) => l.flatMap((c) => [c >> 8, c & 255]));
  return (p) => {
    const r = new Uint8Array(32);
    r.set(p.subarray(0, 8));
    const put16 = (i, v) => { r[i] = v >> 8; r[i + 1] = v & 255; };
    if (p[0] === 0x01) { put16(1, protocol); return r; }
    if (p[0] === 0x02 && p[1] === 0x04) { r[2] = 0; r[3] = 0; r[4] = 1; r[5] = 1; return r; }   // firmware version 0x101
    if (p[0] === 0x12) {
      const off = (p[1] << 8) | p[2];
      r.set(flat.slice(off, off + p[3]), 4);
      return r;
    }
    if (p[0] === 0x02 && p[1] === 0x96) {
      const off = (p[5] << 8) | p[6], n = p[7];
      if (p[2] === 0x0d) { for (let i = 0; i < n; i++) put16(8 + i * 2, act[off + i]); return r; }
      if (p[2] === 0x0e) {
        for (let i = 0; i < n; i++) { const e = rt[off + i]; r[8 + i * 5] = e[0]; put16(9 + i * 5, e[1]); put16(11 + i * 5, e[2]); }
        return r;
      }
      if (p[2] === 0x0b) { put16(3, deadBand[0]); put16(5, deadBand[1]); return r; }
      if (p[2] === 0x20) {
        const a = ak[p[6]];
        r[7] = a ? a[0] : 0;
        if (a) { r[13] = a[1]; r[14] = a[2]; r[15] = a[3]; r[16] = a[4]; r[17] = a[5]; }
        return r;
      }
    }
    r[0] = 0xff;
    return r;
  };
}
