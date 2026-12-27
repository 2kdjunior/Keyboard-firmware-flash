// "Always reading" (SCAN op 22): a key that moves or is held is read again
// between the others instead of once a round. On unless it was turned off.
// Which keyboards have it is not listed here: the keyboard says so (STATS
// [23] bit 2, proto210.mjs liveUs is not null). So far the MAD Light 60 HE and
// the RongYuan boards, from 3.2 also the MAD68 HE Limited, the other MadLions V1
// boards and most Keychron / Lemokey boards.
// No browser APIs in here, so the tests can run it in Node.

const INFO = 0xd8, SCAN = 0xde, OP = 22;

// { on, runs (the scan that can do it is running), stopped (its readings did
// not match the normal ones, so there are none until the keyboard is plugged
// in again), earlyUs (RongYuan: a pressed key's own, shorter wait; 0 none),
// earlyStopped (that shorter wait did not match: the whole one is used) }
// null: this keyboard can't. stats: its STATS, just read
export async function readLive(kb, stats = null) {
  // Replies keep the bytes a command does not write from the reply before.
  // Soul AT32's INFO has the number of keys in [6], which op 22 never says
  // itself (0 to 2): so an older build that leaves [4] to [6] alone shows
  const at32 = !stats?.scan && await kb.cmd(INFO).then(() => true, () => false);
  const r = await kb.cmd(SCAN, OP, 0).catch(() => null);
  if (!r) return null;
  const told = at32 && r[6] <= 2;
  return { on: r[2] === 1, runs: r[3] === 1, stopped: stats?.scan ? stats.scan.liveStopped : told && r[6] === 2,
    earlyUs: told ? r[4] : 0, earlyStopped: told && r[6] === 1 };
}
export async function setLive(kb, on) {
  // ([1] can be left over from another reply on 1.17 to 1.19: [2] is how it is)
  const r = await kb.cmd(SCAN, OP, 1, on ? 1 : 0);
  if ((r[2] === 1) !== on) throw new Error("The keyboard did not save it. Try again.");
  return on;
}
// What it does now, for the folded numbers (null: nothing to add)
export function liveWords(l) {
  if (!l?.on || !l.runs || l.stopped) return null;
  if (l.earlyStopped) return "A pressed key is read after the full wait: the shorter one did not read right.";
  return l.earlyUs ? `A pressed key is read after ${l.earlyUs} us instead of the full wait.` : null;
}
