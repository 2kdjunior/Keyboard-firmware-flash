// Rapid Trigger + on the Actuation page (Soul HE 4.0, docs/RAPID-TRIGGER-PLUS.md).
// A held key lets go when the finger starts to ease off it, before the key has
// risen. Here: the switch for the picked keys (the per-key flag, saved with
// the other key settings by the page's Save), one line that says what the
// picked key has learned (command 0xBF, read about once a second while that
// key shows), "Forget what this key learned", and the one option for the
// whole keyboard, "Off the floor only".
// Only shown when the keyboard says it has it (INFO byte 30). The keyboard
// gives it to at most `slots` keys of a profile (8; a build can have fewer).
// 4.1: on a key whose floor gives little the pressure part works too, for a
// smaller gain, when the keyboard's answer says so (hasStiff). Without that
// (4.0, or a 4.1 file built without it) such a key has the off-the-floor
// part only, and the line says so as it did in 4.0.
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU General Public License as published by the Free Software
// Foundation, either version 3 of the License, or (at your option) any later
// version. See <https://www.gnu.org/licenses/>.
import { addStyle } from "./ui208.mjs";
import { goneWords } from "./undo.mjs";
import { RTP_OPT, RTP_SCORE_ON, RTP_SEATS_MIN } from "./protocol.mjs";

export const NAME = "Rapid Trigger +";
// Layer, profile and menu keys never let go early (firmware: keycode 0xA0 and up on the first layer)
export const PLAIN_FROM = 0xa0;
export const READ_MS = 1000;
// A key on a floor that gives little whose pressure part is still not on after
// this many let-gos is told so. (About five times what a key needs where the
// pressure part works: it switches on after 12 let-gos it saw early.)
export const SEATS_LONG = 64;

const times = (n) => (n === 1 ? "once" : n >= 255 ? "255 times or more" : `${n} times`);

// What one key has learned, in one line. row: decodeRtpRow() (null: the
// keyboard has not given the key a place yet). floorOnly: the option is on.
// hasStiff: the keyboard's pressure part works on a floor that gives little
// too (4.1, the 0xBF answer).
export function rtPlusWords(row, { floorOnly = false, hasStiff = false } = {}) {
  if (!row) return "Getting ready…";
  if (!row.seat || !row.seats) return "Learning this key: let go of it a few times.";
  if (row.seats < RTP_SEATS_MIN) return `Learning: ${row.seats} of ${RTP_SEATS_MIN}.`;
  const back = row.wrongs ? ` Taken back ${times(row.wrongs)}.` : "";
  const floor = row.floorWorks ? "Off the floor part: working." : "Off the floor part: still learning, the key does not come to rest at the same place each time.";
  const still = row.floorWorks ? "The off-the-floor part still works." : floor;
  if (row.stiff && !hasStiff) return `This key's floor gives too little for the pressure part. ${still}${back}`;
  const score = `${Math.min(row.score, RTP_SCORE_ON)} of ${RTP_SCORE_ON}`;
  const little = row.stiff && !floorOnly;
  // Many let-gos and still not on. lead: a let-go was seen early at least once
  if (little && !row.on && row.seats >= SEATS_LONG)
    return `This key's floor gives little, and the pressure part has found ${row.lead ? `too little to gain on it so far (${score})` : "nothing to gain on it so far"}. ${still}${back}`;
  const pressure = floorOnly ? "Pressure part: switched off (Off the floor only)."
    : row.on ? `Pressure part: on, about ${row.leadMs.toFixed(1)} ms sooner.`
    : `Pressure part: proving itself, ${score}.`;
  return `${floor} ${pressure}${back}${little ? " This key's floor gives little, so the pressure part can only see the last moment before the key rises and gains less than on a floor that gives." : ""}`;
}

const listOf = (ks, name) => ks.slice(0, 4).map(name).join(", ") + (ks.length > 4 ? ` and ${ks.length - 4} more` : "");

// May the switch be used, and if not (or if it does nothing), why: one line.
//   keys     the picked keys (none: nothing is picked, which means every key)
//   all      every key of the profile
//   has(k)   the key has it on the keyboard now
//   rt(k)    Rapid Trigger is on for the key (as the page has it)
//   plain(k) a layer or menu key
//   checked  the switch as it shows
//   slots    keys that can have it at once
// A switch that is on can always be turned off.
export function rtPlusGate({ keys, all, has, rt, plain, checked, slots, name }) {
  const on = all.filter(has);
  if (!keys.length) return { disabled: true, why: on.length ? `On for ${listOf(on, name)}. Pick a key to change it.` : `Pick a key first, A or D for example. Up to ${slots} keys at once.` };
  const one = keys.length === 1, layer = keys.find(plain), noRt = keys.find((k) => !rt(k));
  if (checked) return { disabled: false, why: layer !== undefined ? `${name(layer)} is a layer or menu key, so it does nothing there.`
    : noRt !== undefined ? `${one ? "Rapid Trigger is off on this key" : `Rapid Trigger is off on ${name(noRt)}`}, so it does nothing there.` : "" };
  if (layer !== undefined) return { disabled: true, why: `${name(layer)} is a layer or menu key. Those never let go early.` };
  if (noRt !== undefined) return { disabled: true, why: one ? "Turn Rapid Trigger on for this key first." : `Turn Rapid Trigger on for ${name(noRt)} first.` };
  const others = on.filter((k) => !keys.includes(k));
  if (keys.length > slots) return { disabled: true, why: `Up to ${slots} keys at once. Pick fewer.` };
  if (others.length + keys.length > slots) return { disabled: true, why: `Up to ${slots} keys at once. On now: ${listOf(others, name)}.` };
  return { disabled: false, why: "" };
}

addStyle("f40-rtplus", `
  #rtpbox { margin-top:10px; }
  #rtgrp:not(.hidden) ~ #rtpbox { margin-top:8px; }
  .pgroup #rtprow { grid-template-columns:140px minmax(0, 1fr) auto; min-height:28px; margin-bottom:0; }
  #rtprow > .sw { justify-self:end; margin-right:6px; }
  #rtpmid { display:flex; align-items:center; justify-content:space-between; gap:4px 8px; flex-wrap:wrap; }
  #rtpforget { white-space:nowrap; margin-left:auto; }
  #rtpline { margin-top:2px; }
  #rtpline:empty { display:none; }
`);

export function createRtPlus(ctx) {
  const { $ } = ctx;
  const box = $("rtpbox"), sw = $("rtp"), line = $("rtpline"), forget = $("rtpforget"), optRow = $("rtpoptrow"), opt = $("rtpfloor");
  // What the keyboard last said: the option, and the picked key's row
  let floorOnly = false, hasStiff = false, shown = null, slot = -1, misses = 0, timer = 0, reading = false, said = "";
  const plain = (k) => (ctx.keymap?.[0]?.[k] ?? 0) >= PLAIN_FROM;
  const has = (k) => !!ctx.soul[k]?.rtPlus;
  const all = () => [...Array(ctx.soul.length).keys()];
  // The one key whose learning is shown: picked alone, and on on the keyboard
  const watched = () => { const ks = ctx.picked(); return ctx.rtPlus && ctx.kb && ks.length === 1 && has(ks[0]) ? ks[0] : null; };

  function paint() {
    if (!box) return;
    const on = !!(ctx.kb && ctx.rtPlus);
    box.classList.toggle("hidden", !on); optRow.classList.toggle("hidden", !on);
    if (!on) { shown = null; stop(); return; }
    opt.checked = floorOnly;
    const keys = ctx.picked(), slots = ctx.rtPlusSlots;
    const g = rtPlusGate({ keys, all: all(), has, rt: ctx.rtOn, plain, checked: sw.checked, slots, name: ctx.keyName });
    sw.disabled = g.disabled;
    const k = watched();
    if (k === null || shown?.key !== k) { if (shown && shown.key !== k) { shown = null; slot = -1; misses = 0; } }
    let text = g.why;
    if (!text && keys.length) {
      const saved = keys.filter(has).length;
      if (ctx.unsaved()) text = sw.checked ? "Save to turn it on." : saved ? "Save to turn it off." : "";
      else if (!saved) text = "";
      else if (keys.length > 1) text = saved < keys.length ? `On for ${listOf(keys.filter(has), ctx.keyName)}.` : "Pick one of them alone to see what it has learned.";
      else if (shown?.row) text = rtPlusWords(shown.row, { floorOnly, hasStiff });
      // no place for it on the keyboard: more keys have it than it can watch
      else if (misses >= 3) text = `Not at work on this key: other keys have it. Up to ${slots} keys at once.`;
      else text = rtPlusWords(null);
    }
    if (text !== said) line.textContent = said = text;
    forget.classList.toggle("hidden", !(k !== null && !ctx.unsaved() && !g.why && shown?.row?.seats));
    if (k !== null && ctx.page() === "keys") start(); else stop();
  }

  async function read() {
    const k = watched(), kb = ctx.kb;
    if (k === null || reading || ctx.page() !== "keys" || document.hidden || document.body.classList.contains("flashing")) return;
    reading = true;
    try {
      const a = await kb.rtPlusKey(k, slot);
      if (kb !== ctx.kb || watched() !== k) return;
      floorOnly = a.floorOnly; hasStiff = a.hasStiff;
      shown = { key: k, row: a.row }; slot = a.row ? a.row.slot : -1; misses = a.row ? 0 : misses + 1;
    } catch { /* unplugged, or busy with an update: the next turn asks again */ } finally { reading = false; }
    paint();
  }
  function start() { if (!timer) { timer = setInterval(read, READ_MS); read(); } }
  function stop() { clearInterval(timer); timer = 0; }

  forget?.addEventListener("click", async () => {
    const k = watched();
    if (k === null) return;
    try {
      await ctx.kb.rtPlusForget(k);
      shown = null; misses = 0;
      ctx.status(`${ctx.keyName(k)} starts learning again.`, "ok");
      await read();
    } catch (e) { ctx.status(`Not forgotten: ${goneWords(e)}.`, "bad"); }
  });
  opt?.addEventListener("change", async () => {
    const want = opt.checked;
    try {
      const a = await ctx.kb.setRtPlusOptions(want ? RTP_OPT.FLOOR_ONLY : 0);
      floorOnly = a.floorOnly; hasStiff = a.hasStiff;
      ctx.status(floorOnly ? `${NAME}: off the floor only, on every key. Saved on the keyboard.` : `${NAME}: the pressure part may let go again. Saved on the keyboard.`, "ok");
    } catch (e) { ctx.status(`Not changed: ${goneWords(e)}.`, "bad"); }
    paint();
  });

  return {
    paint,
    get floorOnly() { return floorOnly; },
    // The keyboard's pressure part works on a floor that gives little too (the Pressure check words its verdict by this)
    get hasStiff() { return hasStiff; },
    // A keyboard was connected: what it has, and its option
    async connect() {
      shown = null; slot = -1; misses = 0; floorOnly = hasStiff = false; stop();
      if (ctx.kb && ctx.rtPlus) try { const a = await ctx.kb.rtPlus(0); floorOnly = a.floorOnly; hasStiff = a.hasStiff; } catch { /* asked again with the first key */ }
      paint();
    },
    // The profile was read again (a save, another profile, the keyboard gone)
    refresh() { if (!ctx.kb) stop(); paint(); if (watched() !== null && shown && !shown.row) read(); },
  };
}
