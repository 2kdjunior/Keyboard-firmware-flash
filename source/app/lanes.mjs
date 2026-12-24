// "16,000 Hz" on the MAD Light 60 HE (round 8, command 0xBC LANES, firmware
// fw/include/soul_lanes.h): the keyboard is two keyboards on USB that share
// the keys, so the PC picks up two reports in every 125 us instead of one. A
// key belongs to one of them, so one key on its own is not faster; two keys
// that change at the same moment don't wait for each other. The keyboard
// measures what this PC really does with it (the try-out, 2 seconds, nothing
// has to be pressed). No browser APIs in here, so the tests can run it in Node.

export const CMD_LANES = 0xbc;
export const LANES_RATE = 16000;
// The keyboard counts for 2 seconds
export const TRY_MS = 2100;

const u32 = (r, o) => (r[o] | (r[o + 1] << 8) | (r[o + 2] << 16) | (r[o + 3] << 24)) >>> 0;

// setting: 0 off, 1 on, 2 off because this PC would not set the keyboard up
// with it. inUse: the second half is carrying keys right now. test: null, or
// what the PC took a second from each half and when (us)
export function parseLanes(r) {
  const s = { setting: r[1], state: r[2], inUse: r[2] === 2, drops: r[3], testing: r[4] === 1, test: null };
  if (r[4] !== 2 || !u32(r, 8)) return s;
  const ms = u32(r, 8), us = (cycles) => cycles / r[5];
  const span = (o) => { const n = u32(r, o + 12); return n ? { min: us(u32(r, o)), max: us(u32(r, o + 4)), mean: us(u32(r, o + 8) / n), n } : null; };
  s.test = {
    ms, first: Math.round(u32(r, 12) * 1000 / ms), second: Math.round(u32(r, 16) * 1000 / ms),
    gap: span(24), afterStart: span(40),
  };
  s.test.secondFirst = !!s.test.gap && u32(r, 20) * 2 > s.test.gap.n;
  return s;
}

// null: this firmware has no 0xBC (it can't do it)
export const readLanes = async (kb) => (!kb ? null : kb.cmd(CMD_LANES, 0).then(parseLanes, () => null));
// The rate and the second half in one go: the keyboard reconnects once
export async function setLanes(kb, on, rate) {
  const slower = [8000, 4000, 2000, 1000].indexOf(on ? 8000 : rate);
  if (slower < 0) throw new Error(`No such polling rate: ${rate}`);
  await kb.cmd(CMD_LANES, 1, on ? 1 : 0, slower);
}
export const startLanesTest = (kb) => kb.cmd(CMD_LANES, 2).then(parseLanes);

const n = (x) => x.toLocaleString("en-GB");
// To the nearest 100: the count starts and stops inside a second
const hundreds = (x) => n(Math.round(x / 100) * 100);

// What the test says, in words: { ok, count, text } (null: no test yet).
// Apart: the second half comes well after the first inside the 125 us
export function lanesVerdict(s) {
  if (!s?.test) return null;
  const t = s.test, total = t.first + t.second;
  const count = hundreds(total);
  if (s.setting !== 1)
    return { ok: t.first >= 7600, count, text: `Your PC takes ${count} reports a second.` };
  if (!s.inUse || t.second < 1000)
    return { ok: false, count, text: "Your PC doesn't take the second half, so every key goes out at 8,000 Hz as before." };
  const took = `Your PC takes ${count} reports a second${total < 15200 ? ", not all 16,000" : ""}.`;
  if (!t.gap) return { ok: total >= 15200, count, text: took };
  const when = t.gap.mean < 20 ? "Both halves come at the same moment"
    : `The two halves come ${(t.gap.mean / 1000).toFixed(2)} ms apart`;
  return { ok: total >= 15200, count, text: `${took} ${when}: one key alone is no faster than at 8,000 Hz, two keys at once don't wait for each other.` };
}
