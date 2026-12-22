// Tournament mode is gone (Soul HE 2.26). Firmware 2.07 to 2.13 still has it,
// and a keyboard may still have it on: with no switch for it left in the
// program, SOCD, Quick Stop, Multi-tap, Full press and macros would stay
// paused for no visible reason. So each time a keyboard connects it is
// switched off for good: the keyboard's own switch, the profiles marked for
// it, and the key that toggled it (keycode 0xF8, Fn + T out of the box).
// Newer firmware answers "off" to all of it.
import { CMD } from "./protocol.mjs";

export const RETIRED_KEY = 0xf8;
const KC_NONE = 0, KC_TRNS = 1;
// The key on a keymap from an older keyboard or backup: nothing on the base
// layer, "as the layer below" on the others
export const withoutRetiredKey = (codes, layer) => codes.map((c) => (c === RETIRED_KEY ? (layer ? KC_TRNS : KC_NONE) : c));

export const GONE_TEXT = "Tournament mode is gone, so it was switched off on this keyboard. SOCD, Quick Stop, Multi-tap, Full press and macros in your profiles work again. "
  + "CS2 kicks players for SOCD and Quick Stop: play it on a profile without them.";
export const STUCK_TEXT = "Tournament mode is gone from this program, but this keyboard would not switch it off. SOCD, Quick Stop, Multi-tap, Full press and macros stay paused. Unplug the keyboard, plug it back in, and open Soul HE again.";

// kb: Keyboard. info: soulInfo(). Returns { was, stuck, keys }: it was on
// somewhere, it could not be switched off, how many keys were cleared.
export async function retireTournament(kb, info, numLayers) {
  const out = { was: false, stuck: false, keys: 0 };
  if (!info.v207) return out;
  if (info.tournamentFlags) {
    out.was = !!(info.tournamentFlags & 1);
    try { out.stuck = !!((await kb.cmd(CMD.TOURNAMENT, 1, 0))[1] & 1); } catch { out.stuck = out.was; }
  }
  if (info.v210) {
    // Per profile (2.10; the generic Soul AT32 build refuses it: it has none)
    let marked = 0;
    try { marked = (await kb.cmd(CMD.TOURNAMENT, 2))[1]; } catch { /* none */ }
    if (marked) {
      out.was = true;
      try { if ((await kb.cmd(CMD.TOURNAMENT, 3, 0))[1]) out.stuck = true; } catch { out.stuck = true; }
    }
  }
  for (let p = 0; p < info.numProfiles; p++)
    for (let l = 0; l < numLayers; l++) {
      let codes;
      try { codes = await kb.keymap(p, l); } catch { continue; } // not in use
      for (let k = 0; k < codes.length; k++) {
        if (codes[k] !== RETIRED_KEY) continue;
        try { await kb.setKey(p, l, k, withoutRetiredKey([RETIRED_KEY], l)[0]); out.keys++; } catch { /* the key only toggles it: next connect */ }
      }
    }
  return out;
}
