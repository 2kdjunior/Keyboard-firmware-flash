// A pretend keyboard with an older (or a newer) Soul firmware on it, around
// app/fake.mjs: which commands that version knows, what its INFO says, and,
// as every Soul firmware does, an answer buffer that is never emptied: what a
// version does not write is what the last answer left there.
// The table is out of this repository's history (fw/src/soul.c, INFO, at the
// commit or tag of each release).
import { fakeKeyboard } from "../fake.mjs";

// sv: settings version, byte 5; last: the last INFO byte it writes; rev: byte 24
export const VERSIONS = {
  "2.03": { sv: 1, last: 19 }, "2.04": { sv: 1, last: 19 }, "2.05": { sv: 1, last: 20 }, "2.06": { sv: 2, last: 21 }, "2.07": { sv: 3, last: 23 },
  "2.08": { sv: 4, last: 24, rev: 1 }, "2.09": { sv: 4, last: 24, rev: 2 }, "2.10": { sv: 5, last: 24, rev: 3 }, "2.11": { sv: 5, last: 28, rev: 4 },
  "2.12": { sv: 5, last: 28, rev: 5 }, "2.13": { sv: 5, last: 28, rev: 6 }, "2.14": { sv: 5, last: 28, rev: 7 }, "2.15": { sv: 5, last: 29, rev: 8 },
  // newer than any there is
  "2.20": { sv: 6, last: 29, rev: 13 },
};
// The version each command came with (0xD5, Tournament mode: gone in 2.14, but answered)
const SINCE = [[[0xce], 5], [[0xcf, 0xd0, 0xd1, 0xd2, 0xd3, 0xd4], 6], [[0xd5], 7], [[0xb0, 0xb1, 0xb2, 0xd6], 8], [[0xb3, 0xb4, 0xb5, 0xb6, 0xb7], 10], [[0xb8, 0xb9], 11], [[0xbc, 0xbd, 0xbe], 15], [[0xbb], 18]];
const since = new Map(SINCE.flatMap(([ids, v]) => ids.map((id) => [id, v])));
// Bytes 1 to here are written by the answer (the rest of them write all, or what they leave is not read)
const written = (id, minor, v) => ({ 0: 2, 8: 1, 9: 2, 14: 32, 0xc0: v.last, 0xc7: minor >= 11 ? 58 : 44, 0xcf: minor >= 8 ? 62 : 59, 0xb0: 1, 0xb2: 4, 0xb5: minor >= 18 ? 20 : 7 + 4 })[id] ?? 63;

export function oldSoul(version, opts = {}) {
  const v = VERSIONS[version], minor = +version.split(".")[1];
  const fk = fakeKeyboard({ ...opts, fw: minor <= 7 ? "2.07" : minor <= 10 ? version : minor <= 12 ? "2.12" : minor <= 14 ? "2.28" : "" });
  const buf = opts.left ? Uint8Array.from(opts.left) : new Uint8Array(64);   // left: what the last answer before this program left in it
  const log = [];
  let turn = Promise.resolve();
  const answer = async (q) => {
    const id = q[0], no = () => { buf[0] = 0xff; return buf.slice(); };
    log.push([...q]);
    if ((since.get(id) ?? 0) > minor || (id === 0xd6 && q[1] === 2 && minor < 16) || (id === 0xb5 && q[1] === 3 && minor < 18)) { log.at(-1).refused = true; return no(); }
    const r = await fk(q);
    if (r[0] === 0xff) { log.at(-1).refused = true; return no(); }
    if (id === 0xc0) { r[5] = v.sv; r[24] = v.rev || 0; if (minor >= 14) r[23] = 0; if (minor < 15) { r[18] = 4000 & 255; r[19] = 4000 >> 8; } if (opts.instant) r[25] = 5; }
    if (id === 0xd5 && minor >= 14) r[1] = r[2] = r[3] = 0;
    if (id === 0xb5) r[7] = (minor >= 13 ? 1 : 0) | (minor >= 18 ? 2 : 0);   // bit 1 (2.18): every key can adjust itself, and byte 20 says where
    // 2.03: seven suggestions of 8 bytes, without the dead zones
    if (id === 0xc5 && minor === 3) { const o = q.slice(); r.fill(0, 1); for (let i = 0; i < 7; i++) { o[1] = q[1] + i; if (o[1] >= fk.st.act[0].length) break; r.set((await fk(o)).subarray(1, 9), 1 + i * 8); } }
    const left = fk.st.act[0].length - q[1];
    const n = id === 0xc0 && opts.instant ? Math.max(25, v.last) : id === 0xc5 ? (minor === 3 ? 8 * Math.min(7, left) : 10 * Math.min(6, left)) : written(id, minor, v);
    const was = buf.slice();
    buf[0] = id; buf.set(r.subarray(1, 1 + n), 1);
    if (id === 0xc0 && !opts.instant) buf.set(was.subarray(25, 27), 25);   // only a build with its own maker's updater writes these two
    return buf.slice();
  };
  const tx = (q) => { const p = turn.then(() => answer(q), () => answer(q)); turn = p.catch(() => {}); return p; };
  return Object.assign(tx, { left: (b) => buf.fill(b), st: fk.st, options: fk.options, fk, log, version });
}
