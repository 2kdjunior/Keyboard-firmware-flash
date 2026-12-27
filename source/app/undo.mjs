// One Undo for everything that changes many keys at once: the quick setups,
// the game setups, Key Print's Auto optimise and suggestions, Check my keys.
//
// Before a change, begin() reads what the profile has; undo() puts all of it
// back: every key's numbers, every SOCD pair and other advanced key (byte for
// byte), Lowest point mode, Quick Stop and the neighbour guard. Only the last
// change can be undone: an older one would take the newer one with it. It
// belongs to one keyboard (its id) and one profile, and is still there after
// that keyboard was unplugged half way and is back.
// A change that is not one profile's numbers brings its own way back (note()).
// No browser APIs, so the tests can run it in Node.

const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// has: { gameKeys, v208 } what this firmware can do (older: that part is left out)
export async function readAll(kb, profile, { gameKeys = false, v208 = false } = {}, pad = false) {
  return {
    // the Controller page's changes (padui.mjs): the profile's gamepad settings
    pad: pad ? { buttons: await kb.gamepadButtons(profile), options: await kb.gamepadOptions(profile) } : null,
    profile, act: await kb.actuations(profile), soul: await kb.soulKeys(profile), aks: await kb.advancedKeys(profile),
    lowest: gameKeys ? !!((await kb.lowest()).bits & (1 << profile)) : null,
    qs: gameKeys ? await kb.quickStop(profile) : null,
    guard: v208 ? !!((await kb.neighbourGuard()) & (1 << profile)) : null,
  };
}
export async function putAll(kb, s) {
  await kb.setActuations(s.profile, 0, s.act);
  await kb.setSoulKeys(s.profile, 0, s.soul);
  const now = await kb.advancedKeys(s.profile);
  for (let i = 0; i < s.aks.length; i++) if (!same([...now[i]], [...s.aks[i]])) await kb.setAdvancedKey(s.profile, i, s.aks[i]);
  if (s.lowest !== null) await kb.setLowest(s.profile, s.lowest);
  if (s.qs) await kb.setQuickStop(s.profile, s.qs.mask, s.qs.ms || 40);
  if (s.guard !== null) await kb.setNeighbourGuard(s.profile, s.guard);
  if (s.pad) { await kb.setGamepadButtons(s.profile, s.pad.buttons); await kb.setGamepadOptions(s.profile, s.pad.options); }
  // Read back: the snapshot is not let go of until all of it is there
  const is = await readAll(kb, s.profile, { gameKeys: s.lowest !== null, v208: s.guard !== null }, !!s.pad), plain = ({ pad, act, soul, aks, lowest, qs, guard }) => JSON.stringify([pad, act, soul, aks.map((b) => [...b]), lowest, qs && [qs.mask, qs.ms || 40], guard]);
  if (plain(is) !== plain(s)) throw new Error("some settings did not go back");
}

// ctx: kb, kbId, profile, gameKeys, v208 as they are now (ctx208 of the page)
export function createUndo(ctx) {
  let last = null;           // { owner, name, id, half, ...readAll }
  let older = [];            // the changes before it: each has its Undo once the newer ones are undone
  const watchers = [];
  const tell = () => watchers.forEach((f) => f());
  const u = {
    onChange(f) { watchers.push(f); },
    // Is the last change this part's, and on this keyboard?
    of: (owner) => (last && last.owner === owner && last.id === ctx.kbId ? last : null),
    async begin(owner, name) {
      const id = ctx.kbId, all = await readAll(ctx.kb, ctx.profile, ctx, owner === "pad");
      if (last) older = [...older, last].slice(-4);
      last = { owner, name, id, half: true, ...all };
      return last;
    },
    // The change is whole (until then a stop half way is told as one)
    done() { if (last) last.half = false; tell(); },
    // A change that puts itself back, in the same one list (keys on several
    // profiles: everyprofile.mjs). Call done() when it is written.
    note(owner, name, back) {
      if (last) older = [...older, last].slice(-4);
      last = { owner, name, id: ctx.kbId, half: true, back };
      return last;
    },
    // Puts it back, then reload() reads the page's copy. Answers what was undone, or null
    async undo(owner, reload = null) {
      const s = u.of(owner);
      if (!s) return null;
      await (s.back ? s.back() : putAll(ctx.kb, s));
      if (last === s) last = older.pop() || null;
      if (reload) await reload();
      tell();
      return s;
    },
    // Another keyboard: nothing of the old one stays
    forget() { last = null; older = []; tell(); },
  };
  return u;
}
// What to say when a change stopped (the cable came out, a command refused)
export const stopped = (name, e) => `${name} stopped half way: ${goneWords(e)}. Press Undo to put everything back.`;
export function goneWords(e) {
  const t = String(e?.message || e);
  return /did not answer|disconnected|not open|null|undefined|NotAllowed|failed to write/i.test(t) ? "the keyboard went away" : t.replace(/\.$/, "");
}
