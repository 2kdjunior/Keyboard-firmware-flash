// "Always reading" on the MAD Light 60 HE (round 8, Soul AT32 1.17, SCAN op
// 22): a key that moves or is held is read again between the addresses of the
// scan, about every 50 us instead of once a scan (223 us). On unless it was
// turned off. No browser APIs in here, so the tests can run it in Node.
// Ask only a keyboard whose STATS has it (proto210.mjs liveUs is not null).

const SCAN = 0xde, OP = 22;
// Is it on? null: this keyboard can't
export const readLive = (kb) => kb.cmd(SCAN, OP, 0).then((r) => (r[1] === 0 ? r[2] === 1 : null), () => null);
export async function setLive(kb, on) {
  const r = await kb.cmd(SCAN, OP, 1, on ? 1 : 0);
  if (r[1]) throw new Error("The keyboard did not save it. Try again.");
  return r[2] === 1;
}
