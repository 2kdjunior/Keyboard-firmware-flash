// One recording in, any image out: works out how a keyboard maker's own
// updater writes firmware from ONE recording of it, and sends another image
// the same way. Nothing in app/learn knows any brand.
//
//   readTrace(bytes or object)        our trace JSON, or a USBPcap .pcapng
//   learn(trace, { stock, second })   -> { ok, why, code, template, stock, proof, enter, chip, notes }
//   canCarry(template, image)         -> { ok, why }
//   prepare(template, stock, program) the maker's own block + a program + padding
//   replay(template, image, link)     sends it, checks every answer
//   enter(template, link)             the step from normal to update mode
//   describe(template)                what was learned, in plain words
//
// The rule for "ok": the same code that will send the new image is given the
// stock image and must produce the recording again, byte for byte. Anything
// that is not explained is refused, with the reason.
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU General Public License as published by the Free Software
// Foundation, either version 3 of the License, or (at your option) any later
// version. See <https://www.gnu.org/licenses/>.
import { entropy } from "../chipid.mjs";
import { covered, findSum, sayVar } from "./frames.mjs";
import { findKnownProgram, findProgram, headOk, noisy, randomLooking, sha256, studyImage, wrapProgram } from "./image.mjs";
import { blindCandidates, imageOf, locateFile, passes } from "./locate.mjs";
import { eraseLoops, longerSize, followSizes, markSizes, whyNotLonger } from "./grow.mjs";
import { PlayError, ProofError, expand, makePlan, play, ranges, recordingLink, wholePart } from "./play.mjs";
import { lastAttempt, note, saidSum, shape, takeNotes, tidy } from "./shape.mjs";
import { allSums, evalSum, fnOf, getN, mod, putN, sumName } from "./sums.mjs";
import { LearnError, chKey, hx, id4, idText, readTrace, same, sessions, unhx } from "./trace.mjs";

export { readTrace, LearnError, PlayError };
export const FORMAT = "soulhe-template";
export const NOT_TRIED = "Not tried on a real one yet";

//--------------------------------------------------------------------+
// learn
//--------------------------------------------------------------------+
export async function learn(trace, { stock = null, second = null } = {}) {
  takeNotes();
  try { const r = await learnIt(readTrace(trace), stock ? fileBytes(stock) : null); if (second) await checkSecond(r.template, second); return r; } catch (e) {
    if (!(e instanceof LearnError) && !(e instanceof ProofError)) throw e;
    return { ok: false, why: e.message, code: e.code || "proof", template: null, notes: takeNotes(), ...(e.detail ? { detail: e.detail } : {}), ...(e.enter ? { enter: e.enter } : {}) };
  }
}

// A stock file as raw bytes; Intel HEX is unpacked. A damaged HEX file is refused.
export function imageBytes(f) {
  const b = f instanceof Uint8Array ? f : new Uint8Array(f);
  if (!b.length || b[0] !== 0x3a) return b;
  const lines = new TextDecoder("latin1").decode(b).split(/\r?\n/);
  const first = lines.find((l) => l.trim());
  if (!first || !/^:([0-9a-fA-F]{2}){5,}$/.test(first.trim())) return b;
  const rows = [];
  let up = 0, ended = false;
  for (const raw of lines) {
    const l = raw.trim();
    if (!l) continue;
    if (ended) throw new LearnError("This HEX file has records after its end.", "damaged");
    if (!/^:([0-9a-fA-F]{2}){5,}$/.test(l)) throw new LearnError("This HEX file has a broken line.", "damaged");
    const r = unhx(l.slice(1));
    if (r.length !== r[0] + 5) throw new LearnError("This HEX file has a broken line.", "damaged");
    if ((r.reduce((s, x) => s + x, 0) & 255) !== 0) throw new LearnError("This HEX file has a line with a wrong check sum.", "damaged");
    const n = r[0], a = (r[1] << 8) | r[2], type = r[3], data = r.subarray(4, 4 + n);
    if (type === 0) rows.push([up + a, data]);
    else if (type === 1) { if (n !== 0) throw new LearnError("This HEX file has a broken line.", "damaged"); ended = true; }
    else if (type === 4) { if (n !== 2) throw new LearnError("This HEX file has a broken line.", "damaged"); up = ((data[0] << 8) | data[1]) * 65536; }
    else if (type === 2) { if (n !== 2) throw new LearnError("This HEX file has a broken line.", "damaged"); up = ((data[0] << 8) | data[1]) * 16; }
    else if (type === 3 || type === 5) { if (n !== 4) throw new LearnError("This HEX file has a broken line.", "damaged"); }
    else throw new LearnError("This HEX file has a record type this program does not read.", "damaged");
  }
  if (!rows.length) throw new LearnError("This HEX file has no data.", "damaged");
  const lo = Math.min(...rows.map((row) => row[0])), hi = Math.max(...rows.map((row) => row[0] + row[1].length));
  if (hi - lo > 16 << 20) throw new LearnError("This HEX file spans more than the chip.", "damaged");
  const out = new Uint8Array(hi - lo).fill(0xff);
  for (const [a, d] of rows) out.set(d, a - lo);
  return out;
}
function fileBytes(f) { return imageBytes(f); }

async function learnIt(T, file) {
  const all = sessions(T);
  const outOf = (s) => s.steps.reduce((n, x) => n + (x.k === "o" ? x.b.length : 0), 0);
  const main = [...all].sort((a, b) => outOf(b) - outOf(a))[0];
  if (!main || outOf(main) < 1024) throw new LearnError("There is no firmware update in this recording.", "no-update");
  // Without its start the part that clears the chip may be missing, without its
  // end the part that starts the firmware: what is left would look complete
  if (!main.seen) throw new LearnError("The recording starts in the middle of the update. Start recording first, then start the update from the beginning.", "truncated");
  if (main.ended == null && !all.some((s) => s.start > main.end)) throw new LearnError("The recording stops before the keyboard came back. Record the update again, and press Stop only when the keyboard works again.", "truncated");
  const enterStep = findEnter(all, main);
  const both = all.filter((s) => s !== main && s.dev.vid === main.dev.vid && s.dev.pid === main.dev.pid && s.start < main.end && s.end > main.start && s.steps.some((x) => x.k !== "i"));
  if (both.length) throw new LearnError("The maker's program talks to the keyboard on two channels at once. Soul HE can't follow that yet.", "layout", { enter: enterStep });
  main.steps = quiet(main.steps);
  let last = null;
  const tries = [];
  try {
    if (file) {
      const loc = locateFile(main.steps, file);
      if (loc) return await fromPlaces(T, main, enterStep, loc, file, false);
      if (randomLooking(file)) throw new LearnError("This keyboard's firmware file is encrypted. Soul HE does not break encryption, so it can't go on this keyboard this way.", "encrypted");
      last = new LearnError("The bytes of the stock file are not in the recording. Either it is another file, or the update is scrambled on the way.", "not-found");
    } else {
      let seen = false, hole = false, noise = 0;
      for (const c of blindCandidates(main.steps)) {
        if (c.hole) { hole = true; continue; }
        seen = true;
        if (randomLooking(c.image)) noise++;
        const image = asProgram(c, main.steps);
        if (!image) continue;
        const loc = locateFile(main.steps, image);
        if (!loc) continue;
        try { return await fromPlaces(T, main, enterStep, loc, image, true); } catch (e) { if (!(e instanceof LearnError) && !(e instanceof ProofError)) throw e; tries.push(e); }
      }
      last = tries[0] || (noise ? new LearnError("What goes to the keyboard looks encrypted or packed. Soul HE does not break encryption. If the maker's firmware file is plain, give Soul HE that file too.", "encrypted")
        : hole ? new LearnError("Pieces of the file are missing in the recording. Record it again, or give Soul HE the maker's firmware file too.", "truncated")
        : new LearnError(seen ? "Soul HE found no program in what went to the keyboard: it is scrambled, or packed in a way it does not know. The maker's firmware file may help." : "Soul HE could not find the firmware in this recording. The maker's firmware file may help.", "not-found"));
    }
  } catch (e) { e.enter = enterStep; throw e; }
  last.enter = enterStep;
  throw last;
}

// Key presses and the like: reports with a number of their own that turn up now
// and then between the data, in no order. They are not answers.
function quiet(steps) {
  const outs = [], lens = new Map();
  let cur = null;
  for (const s of steps) if (s.k === "o") { cur = { L: `${s.key}|${s.b.length}`, got: new Set() }; outs.push(cur); lens.set(cur.L, (lens.get(cur.L) || 0) + 1); } else if (s.k === "i" && cur) cur.got.add(s.key);
  const top = [...lens].sort((x, y) => y[1] - x[1])[0];
  if (!top || top[1] < 40) return steps;
  const row = outs.filter((o) => o.L === top[0]), drop = new Set();
  for (const key of new Set(steps.filter((s) => s.k === "i").map((s) => s.key))) {
    const at = []; row.forEach((o, i) => { if (o.got.has(key)) at.push(i); });
    if (at.length < 3 || at.length > row.length * 0.5) continue;
    const gaps = new Map(); for (let i = 1; i < at.length; i++) gaps.set(at[i] - at[i - 1], (gaps.get(at[i] - at[i - 1]) || 0) + 1);
    if (Math.max(...gaps.values()) < (at.length - 1) * 0.5) drop.add(key);
  }
  if (!drop.size) return steps;
  note("Reports from another part of the keyboard are skipped");
  return steps.filter((s) => s.k !== "i" || !drop.has(s.key));
}

// Do all the pieces have the same byte at one place? No program has: then a
// part of the messages themselves was taken for the file
function ownHead({ image, n }) {
  const rows = [];
  for (let a = 0; a + n <= image.length; a += n) { const r = image.subarray(a, a + n); if (r.some((x) => x && x !== 0xff)) rows.push(r); }
  if (n < 8 || rows.length < 24) return false;
  for (let q = 0; q < n; q++) {
    const had = new Map();
    for (const r of rows) had.set(r[q], (had.get(r[q]) || 0) + 1);
    for (const [v, k] of had) if (v && v !== 0xff && k > rows.length * 0.9) return true;
  }
  return false;
}

// A row of pieces as a program: as it is, with every bit flipped, or with the
// first piece from a message with a longer head in front of it
function asProgram(c, S) {
  if (ownHead(c)) return null;
  const good = (b) => { const p = findProgram(b, { deep: false, strict: true }); return p && coherent(b) ? p : null; };
  const flip = (b) => b.map((v) => v ^ 0xff);
  if (good(c.image)?.at === 0) return c.image;
  if (c.first != null) for (let i = c.first - 1; i >= Math.max(0, c.first - 6); i--) {
    const s = S[i];
    if (s.k !== "o" || s.key !== S[c.first].key || s.b.length < 24) continue;
    for (let q = s.hdr + 4; q + 16 <= s.b.length && q < 48; q++) {
      const v = new Uint8Array(s.b.length - q + c.image.length); v.set(s.b.subarray(q)); v.set(c.image, s.b.length - q);
      if (good(v)?.at === 0) return v;
    }
    break;
  }
  if (good(c.image)) return c.image;
  const f = flip(c.image);
  return good(f) ? f : null;
}

// Do the program's own calls land on the start of functions? False when bytes
// that are not the program (check numbers) are mixed into it.
export function coherent(b) {
  let n = 0, hit = 0;
  const h = (i) => b[i] | (b[i + 1] << 8);
  for (let i = 0; i + 4 <= b.length && n < 3000; i += 2) {
    const a = h(i), c = h(i + 2);
    if ((a & 0xf800) !== 0xf000 || (c & 0xd000) !== 0xd000) continue;
    const s = (a >> 10) & 1, i1 = ~((c >> 13) ^ s) & 1, i2 = ~((c >> 11) ^ s) & 1;
    let d = (i1 << 23) | (i2 << 22) | ((a & 0x3ff) << 12) | ((c & 0x7ff) << 1);
    if (s) d -= 1 << 24;
    const t = i + 4 + d;
    if (t < 0 || t + 2 > b.length || Math.abs(d) < 256) continue;
    n++;
    const x = h(t);
    if ((x & 0xff00) === 0xb500 || x === 0xe92d || (x & 0xff00) === 0xb400) hit++;
  }
  return n < 60 || hit / n > 0.25;
}

async function fromPlaces(T, main, enterStep, loc0, file, blind) {
  // the image, and the part of the recording that went through
  let S = main.steps;
  const outs = loc0.list.filter((c) => S[c.i].k === "o" && c.again == null);
  if (outs.length < 3) throw new LearnError("Too little of the firmware file is in the recording.", "truncated");
  let X = tidy(S, loc0);
  const top = Math.max(...outs.map((c) => c.f + c.n));
  const cut = lastAttempt(X, top);
  X = cut.X;
  const used = new Set(X.filter((x) => x.car).map((x) => x.i));
  const list = loc0.list.filter((c) => c.again == null && used.has(c.i));
  const { bytes: img, lo, seen } = imageOf(list, S);
  for (const c of list) c.f -= lo;
  for (const c of list) if (c.other && S[c.i].k !== "o") c.other = true;
  const { runs } = passes({ list }, S);
  // is all of it there?
  const lastCar = Math.max(...list.filter((c) => S[c.i].k === "o").map((c) => X.findIndex((x) => x.i === c.i)));
  const said = X.slice(lastCar + 1).some((x) => x.k === "o"), after = said || main.ended != null;      // something was sent after it, or the keyboard left
  const restBlank = (() => { for (let i = lo + img.length; i < file.length; i++) if (file[i] !== 0xff && file[i] !== 0) return false; return true; })();
  const whole = lo + img.length >= file.length || restBlank;
  if (!blind && !whole && !said) throw new LearnError("The recording stops before the whole file was sent. Record the update again, to its end.", "truncated");
  if (!blind && !after) throw new LearnError("The recording stops before the update was finished. Record the update again, to its end.", "truncated");
  if (blind && !after) throw new LearnError("The recording stops before the update was finished. Record the update again, to its end.", "truncated");
  if (!blind && !whole) {
    // a file with something behind the firmware is fine only if a good part went over
    if (file.length - lo - img.length < 2 * Math.max(...list.map((c) => c.S))) throw new LearnError("The last piece of the stock file is not in the recording, or it goes over in a way Soul HE can't follow.", "truncated");
    if (img.length < (file.length - lo) * 0.5) throw new LearnError("Only a part of the stock file went to the keyboard.", "truncated");
  }
  // places no message filled: only allowed when they are blank and always left out
  let holes = false;
  for (let i = 0; i < img.length; i++) if (!seen[i]) { holes = true; if (!blind && file[lo + i] !== 0xff) throw new LearnError("Pieces of the file are missing in the recording. Record the update again.", "truncated"); }
  if (holes) {
    const blankSent = list.some((c) => S[c.i].k === "o" && c.n >= 8 && img.subarray(c.f, c.f + c.n).every((v) => v === 0xff));
    if (blankSent) throw new LearnError("Pieces of the file are missing in the recording. Record the update again.", "truncated");
  }
  const items = new Map(X.map((x) => [x.i, x]));
  const sh = shape(X, runs.map((r) => r.list.map((c) => items.get(c.i))), img);
  X = sh.X;
  // after the last piece only what comes between pieces too: the goodbye is not in the recording
  if (main.ended == null && !X.slice(X.findLastIndex((x) => x.car && x.k === "o") + 1).some((x) => x.k === "o" && !x.like)) throw new LearnError("The recording stops before the update was finished. Record the update again, to its end.", "truncated");

  const template = {
    format: FORMAT, v: 1, tried: false,
    device: { vid: main.dev.vid, pid: main.dev.pid, collections: main.dev.collections || [] },
    image: { size: img.length, base: null, sha256: await sha256(img) },
    sections: [], ignore: sh.ignore, enter: enterStep, maker: { source: T.source, site: T.site || "", when: T.when || "" },
  };
  const ctx = { img, file, lo, X, sh, template, main, notes: [], base: null };
  ctx.base = addressBase(ctx);
  {                                                       // it must be where the program itself says it is
    const p = findProgram(img, { deep: false });
    if (ctx.base != null && p?.reset && !(p.reset >= ctx.base && p.reset < ctx.base + img.length)) ctx.base = null;
  }
  template.image.base = ctx.base;
  const info = studyImage(img, { base: ctx.base });
  ctx.info = info;
  if (!info.arch) {
    if (randomLooking(img)) throw new LearnError("This keyboard's firmware is encrypted. Soul HE does not break encryption, so it can't go on this keyboard this way.", "encrypted");
    throw new LearnError("The file that went to the keyboard is not a program Soul HE knows how to read, so it can't tell what would be safe to send.", "not-program");
  }
  if (info.signed) throw new LearnError(`The firmware is signed by its maker (${info.signed}). Soul HE can't make that signature, and does not try.`, "signed");
  template.image.info = { arch: info.arch, at: info.at, base: info.base, reset: info.reset, head: info.head, tail: info.tail };
  if (ctx.base == null) template.image.base = info.base;

  finishOnce(ctx);
  wholeNumbers(ctx);
  timing(ctx);
  template.sections = sh.sections.map((s) => (s.kind === "once" ? { kind: "once", s: s.s } : s));
  // a longer file than this one: does the recording show how it would go?
  template.sections = eraseLoops(template.sections, img.length, template.image.base, ctx.plainStep) || template.sections;
  markSizes(template.sections, img.length, template.image.base, ctx.ownSum);
  followSizes(template.sections, ctx.rawOf);
  {
    let no = whyNotLonger(template);
    // really try it, longer and longer: a counter may run over at some length
    let most = 0;
    if (!no) {
      const goes = (n) => { try { const big = new Uint8Array(longerSize(template, n)).fill(0xff); big.set(img); makePlan(template, big, { grow: true }); most = Math.max(most, big.length); return true; } catch (e) { if (!(e instanceof LearnError)) throw e; if (!most) no = e.message.replace(/\.$/, ""); return false; } };
      let ok = 0, bad = 0;
      for (const more of [1, 0x8000, 0x10000, 0x20000, 0x40000]) if (goes(img.length + more)) ok = more; else { bad = more; break; }
      while (ok && bad - ok > 512) { const mid = (ok + bad) >> 1; if (goes(img.length + mid)) ok = mid; else bad = mid; }
    }
    template.image.longer = no ? { ok: false, why: no } : { ok: true, most };
  }

  // the proof: the stock image through the same code gives the recording again
  const raw = X.flatMap((x) => x.seen);
  const ops = makePlan(template, img), link = recordingLink(raw);
  try { await play(ops, link, template); } catch (e) {
    if (e instanceof ProofError) throw new LearnError(`Soul HE could not make the recording again from what it learned: ${e.message}.`, "proof");
    if (e instanceof PlayError) throw new LearnError(`Soul HE could not make the recording again from what it learned. ${e.message}`, "proof");
    throw e;
  }
  const pr = link.progress;
  if (pr.sent !== pr.host || link.left.length) throw new LearnError("Soul HE could not make the whole recording again from what it learned.", "proof");
  template.proof = { packets: raw.length, sent: pr.sent, answers: pr.ins };
  // and it survives being saved
  const saved = JSON.parse(JSON.stringify(template));
  const notes = [...ctx.notes, ...takeNotes()];
  if (cut.dropped) notes.push("The recording had a broken off try before the good one; only the good one was used");
  if (!blind && !whole) notes.push("The file has more in it than what went to the keyboard");
  if (sh.ignore.length) notes.push("Some messages from the keyboard have nothing to do with the update and are skipped");
  if (!enterStep) notes.push("The recording starts with the keyboard already in update mode, so how it gets there is not known");
  saved.notes = notes;
  const done = { ok: true, why: "", code: "ok", template: saved, stock: { bytes: img, base: saved.image.base }, proof: { packets: raw.length, explained: raw.length }, enter: enterStep, chip: { arch: info.arch, base: info.base, at: info.at }, notes,
    noEnter: !enterStep && main.seen === "back" };   // it had just come back on USB: what sent it there is not in the recording
  return Object.defineProperty(done, "raw", { value: raw, enumerable: false });
}

// A second recording (the same updater with another file of the same size):
// what was learned from the first must make that one too, byte for byte
async function checkSecond(t, second) {
  const T = readTrace(second.trace || second), r = await learnIt(T, second.stock ? fileBytes(second.stock) : null);
  if (r.stock.bytes.length !== t.image.size) throw new LearnError("The second recording is of a file of another size, so it can't be compared.", "size");
  try { await play(makePlan(t, r.stock.bytes), recordingLink(r.raw), t); } catch (e) { throw new LearnError("The two recordings do not agree on how the update works.", "ambiguous", { cause: e }); }
}

// The address the messages use for the first byte. The bytes that never change
// (0x0800....) are part of the number too.
function addressBase(ctx) {
  const inChip = (a) => (a >= 0x08000000 && a < 0x08400000) || (a >= 0x80000000 && a < 0x81000000) || (a >= 0x10000000 && a < 0x10100000);
  const { sh, X } = ctx;
  const look = (st, x, f0) => {
    for (const f of st.tp?.fields || []) {
      if (!f.alts.some((a) => a.v === "f" && a.m === 1)) continue;
      for (let at = f.be ? f.at + f.w - 4 : f.at; at === (f.be ? f.at + f.w - 4 : f.at); at++) {
        if (at < 0 || at + 4 > (st.tp.S ? st.tp.p : x.b.length)) continue;
        const a = getN(x.b, at, 4, f.be) - f0;
        if (inChip(a) && a % 256 === 0) return a;
      }
    }
    return null;
  };
  for (const s of sh.sections) if (s.kind === "pass") {
    for (const st of s.steps) { const x = X.find((q) => q.car && q.key === chKey(st.ch) && q.car.f === s.from && q.k === "o"); const a = st.k === "o" && x && look(st, x, s.from); if (a) return a; }
  }
  for (const s of sh.sections) if (s.kind === "pass") for (const r of s.rules) for (const [j, st] of r.items.entries()) if (st.k === "o" && r.first) { const a = look(st, r.first[j].x, r.first[j].f); if (a) return a; }
  return null;
}

//--------------------------------------------------------------------+
// Messages sent once
//--------------------------------------------------------------------+
const plainTp = (b) => ({ L: b.length, p: b.length, S: 0, R: 0, mode: "A", base: hx(b), fields: [], sums: [], dsums: [], echo: [] });
const waitFor = (seen) => Math.min(120000, Math.round(Math.max(2000, seen * 5) + (seen > 300 ? 5000 : 0)));

function finishOnce(ctx) {
  const secs = ctx.sh.sections, passAt = secs.findIndex((s) => s.kind === "pass"), lastPass = secs.map((s) => s.kind).lastIndexOf("pass");
  secs.forEach((sec, i) => {
    if (sec.kind !== "once") return;
    const x = sec.x;
    const s = sec.s = { k: x.k, ch: x.ch };
    if (x.like) { Object.assign(s, x.like); if (x.retry) s.retry = trim(x.retry); if (x.k !== "o") s.wait = Math.max(s.wait, waitFor(x.took)); return; }
    if (x.k === "o") { s.tp = plainTp(x.b); s.gap = Math.min(3000, Math.round(x.gap * 100) / 100); if (x.retry) s.retry = trim(x.retry); }
    else {
      s.wait = waitFor(x.took);
      if (x.k === "r") { s.req = plainTp(x.b); s.m = x.m || 1; s.busy = x.busy || []; s.gap = Math.round((x.ask || x.gap) * 100) / 100; if (!x.a) s.none = true; }
      const a = x.a || new Uint8Array(0);
      s.ans = { tp: plainTp(a), echo: [], free: [] };
      if (i < passAt) { const soft = personal(a, x.sent); if (soft.length) s.ans.soft = ranges(soft); }
    }
    s.what = i < passAt ? "before the data" : i > lastPass ? "finishing" : "between";
  });
  // a step told as one of those between the data, by itself again
  ctx.plainStep = (s) => {
    const x = secs.find((q) => q.s === s)?.x;
    if (!x) return s;
    const q = { k: x.k, ch: x.ch, what: s.what };
    if (x.k === "o") { q.tp = plainTp(x.b); q.gap = s.gap; if (s.retry) q.retry = s.retry; }
    else { q.wait = s.wait; if (x.k === "r") Object.assign(q, { req: plainTp(x.b), m: x.m || 1, busy: s.busy || [], gap: s.gap }); q.ans = { tp: plainTp(x.a || new Uint8Array(0)), echo: [], free: structuredClone(s.ans?.free || []) }; }
    return q;
  };
  ctx.rawOf = (s) => secs.find((q) => q.s === s)?.x;
  // the keyboard may restart before it has answered the last message
  if (ctx.main.ended != null) for (let i = secs.length - 1; i > lastPass; i--) {
    const s = secs[i].s;
    if (s.k === "o") { s.mayFail = true; break; }
    s.tail = true;
  }
  function trim(r) { return { max: r.max, silence: r.silence, nak: r.nak }; }
}
// Bytes of an answer that may be this one keyboard's own (a serial number, a version)
function personal(a, sent) {
  const out = [];
  for (let i = 2; i < a.length;) {
    if (!a[i] || a[i] === 0xff) { i++; continue; }
    let z = i; while (z < a.length && a[z] && a[z] !== 0xff) z++;
    if (z - i >= 4 && !(sent && hx(sent).includes(hx(a.subarray(i, z))))) for (let k = i; k < z; k++) out.push(k);
    i = z;
  }
  return out;
}

//--------------------------------------------------------------------+
// Numbers over the whole image, and what is left unexplained
//--------------------------------------------------------------------+
const isMarker = (v) => [0xaa, 0x55, 0xa5, 0x5a, 0x33, 0xcc, 0x00, 0xff, 0x66, 0x99, 0x11, 0x22, 0x44, 0x77, 0x88, 0xbb, 0xdd, 0xee].includes(v);
const isText = (b) => b.length >= 4 && b.every((c) => c >= 0x20 && c < 0x7f);
// bytes a person would type: markers, small numbers, text, one value again and again, 01 02 03 04
function plainBytes(b) {
  if (b.every((v) => isMarker(v) || v < 0x10)) return true;
  if (isText(b)) return true;
  if (b.length >= 3 && b.every((v, i) => !i || v === b[i - 1] + (b[1] - b[0]))) return true;
  return new Set(b).size === 1 && b.length > 1;
}

// CRC-16 the ways it has a name for
const USUAL16 = new Set([
  ...[[0xffff, 0], [0, 0], [0x1d0f, 0], [0xffff, 0xffff], [0, 0xffff]].map(([i, x]) => `crc:16:1021:n|${i}|${x}`),
  ...[[0, 0], [0xffff, 0xffff], [0xffff, 0]].map(([i, x]) => `crc:16:1021:r|${i}|${x}`),
  ...[[0xffff, 0], [0, 0], [0xffff, 0xffff], [0, 0xffff]].map(([i, x]) => `crc:16:8005:r|${i}|${x}`),
  ...[[0xffff, 0], [0, 0]].map(([i, x]) => `crc:16:8005:n|${i}|${x}`),
]);
const ONE_BYTE = "One byte in a message after the file may be a check number over it. One recording does not settle it.";
function wholeNumbers(ctx) {
  const { img, sh, template: t, info, X } = ctx;
  const secs = sh.sections, size = img.length;
  const outs = secs.filter((s) => s.kind === "once" && s.s.k === "o" && !s.x.like);
  const passes = secs.filter((s) => s.kind === "pass");
  const steps = passes.flatMap((p) => [...p.steps, ...p.rules.flatMap((r) => r.items)]);
  const S = Math.max(...passes.map((p) => p.S));
  // numbers that are something else
  const known = new Set([size, size - 1, ctx.file.length]);
  const base = t.image.base || 0;
  for (const b of new Set([base, info.base || 0])) if (b) { known.add(b); known.add(b + size); known.add(b + size - 1); }
  for (const q of [S, 8, 16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192]) { known.add(Math.ceil(size / q)); known.add(Math.ceil(size / q) - 1); known.add(q); }
  for (const p of passes) { known.add(p.to - p.from); known.add(p.from + base); }
  for (const d of [ctx.main.dev, t.enter?.from]) if (d) { known.add(d.vid); known.add(d.pid); }
  // which parts of the image such a number could be about
  const scopes = new Map([["image", size]]);
  const add = (s) => { const n = wholePart(s, img).length; if (n >= 64) scopes.set(s, n); };
  if (info.at) add(`from:${info.at}`);
  for (const n of [4, 2]) add(`less:${n}`);
  for (const q of [...new Set([S, 64, 128, 256, 512, 1024, 2048, 4096])]) if (size % q) for (const f of [255, 0]) add(`pad:${q}:${f}`);
  for (const p of passes) for (const r of p.rules) if (r.P >= 256) add(`lastpage:${r.P}`);
  const common = (scope) => scope === "image" || /^(upto|from)/.test(scope);
  // two bytes match one of the thousand rules by chance every so often: only the usual ones count
  const usual = (r) => common(r.scope) && ((r.fn === "add2" && !r.k) || USUAL16.has(`${r.fn}|${r.init || 0}|${r.x || 0}`));
  const short = new Set(allSums(img, 2, (r) => usual({ ...r, scope: "image" })).map((q) => q[1]));
  const weak = new Set();                      // a length by its looks only
  // a true length in one of the messages, a little under what was sent
  const heads = [...outs.map((s) => s.x.b), ...passes.filter((p) => p.to - p.from <= p.S * 2).flatMap((p) => p.steps).filter((s) => s.k === "o" && s.tp.S).map((s) => unhx(s.tp.base).subarray(0, s.tp.p))];
  for (const b of heads) for (let o = 0; o < b.length; o++) for (const w of [4, 3, 2]) for (const be of [false, true]) {
    if (o + w > b.length) continue;
    const v = getN(b, o, w, be);
    if (v < size && v > size - Math.max(S, 256) && v > 0x400 && !short.has(v) && !(v < 0x10000 && short.has((v & 255) << 8 | v >> 8))) { if ([...scopes.keys()].filter((k) => k.startsWith("upto")).length < 6) add(`upto:${v}`); if (!known.has(v)) weak.add(v); known.add(v); if (w > 2 || !t.image.used) filler(ctx, v, w > 2); }
  }
  // worked out only when a message has a number in it that needs explaining
  const maps = {};
  const look = (w, v) => {
    if (!maps[w]) {
      const m = maps[w] = new Map();
      for (const scope of scopes.keys()) if (w > 2 || common(scope)) for (const [r, x] of allSums(wholePart(scope, img), w, w > 2 ? null : (r) => (w === 2 ? usual : usual1)({ ...r, scope }))) (m.get(x) || m.set(x, []).get(x)).push({ ...r, scope });
    }
    return maps[w].get(v);
  };
  const isOpening = (x, o) => x.b[o] && steps.some((s) => s.k === "o" && s.tp.S && chKey(s.ch) === x.key && o < s.tp.p) && steps.every((s) => s.k !== "o" || chKey(s.ch) !== x.key || unhx(s.tp.base)[o] === x.b[o]) && outs.every((q) => q.x.key !== x.key || q.x.b[o] === x.b[o]);
  const usual1 = (r) => common(r.scope) && (["add1", "xor1"].includes(r.fn) || (["crc:8:7:n", "crc:8:31:r"].includes(r.fn) && !r.init && !r.x));
  // where the messages say what they are: the data has one value there, the others have others
  const isCommand = (x, o) => o < (x.ch.k === "ctlout" ? 8 : 4) && steps.some((s) => s.k === "o" && s.tp.S && chKey(s.ch) === x.key && o < s.tp.p && unhx(s.tp.base)[o] && ![...s.tp.fields, ...s.tp.sums].some((f) => o >= f.at && o < f.at + f.w)) && new Set(outs.filter((q) => q.x.key === x.key && q.x.b.length > o).map((q) => q.x.b[o])).size > 2;
  const told = () => (t.image.used ? `upto:${t.image.used.size}` : null);
  const good2 = (r) => usual(r) && (!r.scope.startsWith("upto") || r.scope === told());          // not over a length by its looks only
  const look2 = (w, v) => { const h = look(w, v)?.filter((r) => w > 2 || good2(r)); return h?.length ? h : null; };
  // one byte (with zeros next to it), after the data, that is the plain sum of the file
  const lone = (x, part) => { const v = part.filter((q) => q); return v.length === 1 && x.g > firstCar(X) && !!look(1, v[0])?.some((r) => r.scope === "image" && ["add1", "xor1"].includes(r.fn) && !r.k && !r.neg); };
  const isKnown = (b, o, w, be) => { const v = getN(b, o, w, be); return known.has(v) && v > 0; };

  const ownSum0 = groupSums(ctx, outs, steps), own = new Map();
  const ownSum = (x) => { if (!own.has(x)) own.set(x, ownSum0(x)); return own.get(x); };
  ctx.ownSum = (s) => { const q = outs.find((o) => o.s === s); return q ? ownSum(q.x) : null; };
  // a running number, the way the data messages have it
  const counts = (x, o, n) => steps.some((s) => s.tp && s.ch.k === x.ch.k && s.tp.fields.some((f) => f.at <= o && f.at + f.w >= o + n && f.at < s.tp.p && f.alts.some((a) => a.v === "g" && getN(x.b, f.at, f.w, f.be) === mod(a.a + a.m * x.g, f.w))));

  for (const sec of outs) {
    const b = sec.x.b, h0 = sec.x.ch.k === "ctlout" ? 4 : 0, tp = sec.s.tp;
    const done = new Uint8Array(b.length), whole = [], echo = [];
    const mark = (o, n) => { for (let i = o; i < o + n; i++) done[i] = 1; };
    for (let i = 0; i < Math.min(h0, b.length); i++) done[i] = b[i] < 0x10 ? 1 : 0;
    // the frame's own check number
    // how every message starts, and what this one is
    for (let i = h0; i < Math.min(b.length, h0 + 4); i++) if (isCommand(sec.x, i) || isOpening(sec.x, i)) done[i] = 1;
    const sum = ownSum(sec.x);
    if (sum) mark(sum.at, sum.w);
    const guess = new Uint8Array(b.length);           // bytes that look like a number we know
    const wide = (list, sure = false) => { const later = new Uint8Array(b.length); for (const w of list) for (const known2 of [false, true]) for (let o = h0 || (w === 4 ? 0 : 1); o + w <= b.length; o++) for (const be of [false, true]) {
      if (done.subarray(o, o + w).some((x) => x) || later.subarray(o, o + w).some((x) => x)) continue;
      const v = getN(b, o, w, be), part = b.subarray(o, o + w);
      if (!v || v === 2 ** (8 * w) - 1) continue;
      const is = isKnown(b, o, w, be) && v > 0xff;
      if (known2) { if (is && sure && weak.has(v)) later.fill(1, o, o + w); else if (is && !lone(sec.x, part)) { mark(o, w); if (w === 2) guess.fill(1, o, o + w); } continue; }
      if (is && w > 2) continue;
      const plain = plainBytes(part), hit = (!plain || v > 0xff) && look2(w, v);
      if (!hit) continue;
      whole.push({ at: o, w, alts: [...dedupe(hit.map((r) => ({ ...r, w, be, at: o }))), ...(is ? [{ lit: hx(part) }] : [])] }); mark(o, w);
    } };
    // its running number
    for (const s of steps) if (s.k === "o" && chKey(s.ch) === sec.x.key) for (const f of s.tp.fields) if (f.at < s.tp.p && f.at + f.w <= b.length && f.alts.some((a) => a.v === "g" && getN(b, f.at, f.w, f.be) === mod(a.a + a.m * sec.x.g, f.w))) mark(f.at, f.w);
    wide([4], true);
    // bytes the keyboard said earlier: a question it wants to hear back
    for (let o = h0; o < b.length; o++) {
      if (done[o] || !b[o] || b[o] === 0xff || b.length < o + 3 || plainBytes(b.subarray(o, o + 3))) continue;
      let best = null;
      for (let q = X.indexOf(sec.x) - 1; q >= 0; q--) {
        const a = X[q].a; if (!a || X[q].car) continue;
        for (let j = 0; j < a.length; j++) { let n = 0; while (o + n < b.length && j + n < a.length && !done[o + n] && a[j + n] === b[o + n]) n++; while (n && !b[o + n - 1]) n--; if (n >= 3 && (!best || n > best.n)) best = { at: o, n, j, q }; }
      }
      if (!best) continue;
      const part = b.subarray(o, o + best.n);
      if (plainBytes(part)) continue;
      const src = X[best.q];
      if (X.slice(0, best.q).some((x) => x.b.length && hx(x.b).includes(hx(part)))) { mark(o, best.n); continue; }        // the PC said it first
      echo.push({ at: o, n: best.n, abs: (src.histN || 0), j: best.j }); mark(o, best.n);
      freeAnswer(secs, src, best.j, best.n);
    }
    wide([4]);
    wide([3, 2]);
    // copied out of the file (a model mark in the maker's own block)
    for (let o = h0; o + 4 <= b.length; o++) {
      if (done.subarray(o, o + 4).some((x) => x) || plainBytes(b.subarray(o, o + 4)) || b.subarray(o, o + 4).filter((v) => v).length < 4) continue;
      const f = find(img, b.subarray(o, o + 4), 0x1000);
      if (f < 0) continue;
      let n = 4; while (o + n < b.length && !done[o + n] && f + n < img.length && b[o + n] === img[f + n] && b[o + n]) n++;
      whole.push({ at: o, w: n, alts: [{ copy: f }, { lit: hx(b.subarray(o, o + n)) }], say: "A mark that the update sends from the maker's file is different in this file." }); mark(o, n);
    }
    // what is left
    const left = [];
    for (let i = h0; i < b.length;) {
      if (done[i] || b[i] === 0 || b[i] === 0xff) { i++; continue; }
      let z = i; while (z < b.length && !done[z] && b[z] !== 0 && b[z] !== 0xff) z++;
      left.push([i, z - i]); i = z;
    }
    const firstFew = h0 + 2;
    for (let [o, n] of left) {
      if (o < firstFew) { const d = firstFew - o; o += d; n -= d; }
      if (n <= 0) continue;
      let part = b.subarray(o, o + n);
            // one byte that is the plain sum of the whole file, in a message after it: chance or not, one recording can't tell
      if (n === 1 && !isCommand(sec.x, o) && lone(sec.x, part)) { whole.push({ at: o, w: 1, alts: [{ lit: hx(part) }, ...dedupe(look(1, part[0]).filter(usual1).map((r) => ({ ...r, w: 1, be: false, at: o })))], say: ONE_BYTE }); continue; }
      if (plainBytes(part)) continue;
      // the same bytes at the same place in other messages of the update: part of the way it talks
      if (X.filter((x) => x !== sec.x && x.k === "o" && !x.car && x.key === sec.x.key && x.b.length > o + n && same(x.b.subarray(o, o + n), part) && !same(x.b, b)).length >= 1) continue;
      if (steps.some((s) => s.tp && s.ch.k === sec.x.ch.k && s.tp.p >= o + n && same(unhx(s.tp.base).subarray(o, o + n), part))) continue;
      if (n >= 8 && (n < 32 || noisy(part))) throw new LearnError(`One message of the update has ${n} bytes in it that Soul HE can't explain. They may be a signature over the file, so this keyboard is left alone.`, "signed", { detail: { message: hx(b), at: o, n } });
      if (n === 1 && known.has(part[0])) continue;
      // next to a number we know by its looks only: the two may be one number we do not know
      if (n === 1 && !isCommand(sec.x, o) && o > firstFew && ((guess[o - 1] && b[o - 1]) || (guess[o + 1] && b[o + 1]))) { const a = guess[o - 1] && b[o - 1] ? o - 1 : o; throw new LearnError(`2 bytes in one message of the update (${hx(b.subarray(a, a + 2))}) follow no rule Soul HE knows. They may be a check number over the file.`, "unexplained", { detail: { message: hx(b), at: a, n: 2 } }); }
      if (counts(sec.x, o, n)) continue;
      if (n === 1 && isCommand(sec.x, o)) continue;
      // the same message between the data has a number here
      if (steps.some((s) => s.k === "o" && !s.tp.S && chKey(s.ch) === sec.x.key && s.tp.L === b.length && [...s.tp.fields, ...s.tp.dsums].some((f) => o >= f.at && o < f.at + f.w) && same(unhx(s.tp.base).subarray(0, firstFew), b.subarray(0, firstFew)))) throw new LearnError(`${n} byte${n > 1 ? "s" : ""} in the last message between the data (${hx(part)}) do not follow the rule of the others.`, "unexplained", { detail: { message: hx(b), at: o, n } });
      const one = n === 1 && look(1, part[0])?.filter(usual1);
      if (n === 1) {
        if (echo.length || whole.some((q) => !q.alts.some((z) => z.lit))) throw new LearnError(`One byte (${hx(part)}) in a message that is different for every file follows no rule Soul HE knows.`, "unexplained", { detail: { message: hx(b), at: o, n } });
        if (one?.length && sec.x.g > firstCar(X)) whole.push({ at: o, w: 1, alts: [{ lit: hx(part) }, ...dedupe(one.map((r) => ({ ...r, w: 1, be: false, at: o })))], say: ONE_BYTE });
        // after the file it may be a check over it: right for the recorded file and for no other
        else if (sec.x.g > firstCar(X) && !isCommand(sec.x, o)) whole.push({ at: o, w: 1, alts: [{ lit: hx(part) }], stock: ["crc:32:4c11db7:r", "crc:32:1edc6f41:r"].map((fn) => ({ fn, scope: "image", v: evalSum({ fn }, img) })), say: ONE_BYTE });
        else ctx.notes.push(`Byte ${o} of one message (${hx(part)}) is sent as it was recorded; what it means is not known`);
        continue;
      }
      // with the zeros around it, a stretch of the file (settings of the chip that are in both)
      let near = null;
      for (let z = Math.min(b.length, o + n + 6); z >= o + n && !near; z--) for (let a = Math.max(h0, o - 6); a <= o; a++) if (z - a >= 6) { const f = find(img, b.subarray(a, z), 0x4000); if (f >= 0 && (!near || z - a > near.w)) near = { at: a, w: z - a, f }; }
      if (near) { whole.push({ at: near.at, w: near.w, alts: [{ copy: near.f }, { lit: hx(b.subarray(near.at, near.at + near.w)) }], say: "A mark that the update sends from the maker's file is different in this file." }); continue; }
      if (n < 8) throw new LearnError(`${n} bytes in one message of the update (${hx(part)}) follow no rule Soul HE knows. They may be a check number over the file.`, "unexplained", { detail: { message: hx(b), at: o, n } });
    }
    if (whole.length) tp.whole = whole;
    if (echo.length) tp.echo = echo;
    if ((whole.some((p) => !p.alts.some((a) => a.lit)) || echo.length) && sum) { tp.sums = [sum]; const base = unhx(tp.base); for (let i = sum.at; i < sum.at + sum.w; i++) base[i] = 0; tp.base = hx(base); }
  }
  // a sum in one byte with a 0 in front of it: one byte, or two? The data messages say which
  for (const s of steps) if (s.k === "o" && !s.tp.S) for (const r of s.tp.sums) if (r.or) {
    const peers = steps.filter((q) => q.k === "o" && q.tp.S && chKey(q.ch) === chKey(s.ch)).flatMap((q) => q.tp.sums.filter((z) => z.at < q.tp.p ? z.at === r.at || z.at === r.or.at : q.tp.p + q.tp.S + q.tp.R - z.at - q.tp.S - z.w === s.tp.L - r.at - r.w));
    if (peers.some((z) => z.fn === r.or.fn && !z.or)) Object.assign(r, r.or), delete r.or; else if (peers.some((z) => z.fn === r.fn && !z.or)) delete r.or;
  }
  // the same in the data messages: a number over the file repeated in each
  for (const s of steps) for (const tp of [s.tp].filter(Boolean)) {
    const b = unhx(tp.base), whole = [], h0 = s.ch.k === "ctlout" ? 4 : 0;
    const busy = (i) => [...tp.fields, ...tp.sums, ...tp.dsums].some((f) => i >= f.at && i < f.at + f.w) || (tp.echo || []).some((e) => i >= e.at && i < e.at + e.n) || (s.ans && tp === s.ans.tp && expand([...s.ans.free, ...s.ans.echo.map((e) => [e.at, e.n])]).includes(i));
    const done = new Set();
    for (const w of [4, 2]) for (let o = h0 + (w === 2 ? 2 : 0); o + w <= b.length; o++) for (const be of [false, true]) {
      if (o < tp.p && o + w > tp.p) continue;
      let bad = false; for (let i = o; i < o + w; i++) if (busy(i) || done.has(i)) bad = true;
      const v = getN(b, o, w, be), hit = !bad && v && !plainBytes(b.subarray(o, o + w)) && !isKnown(b, o, w, be) && look2(w, v);
      if (!hit) continue;
      whole.push({ at: o, w, alts: dedupe(hit.map((r) => ({ ...r, w, be, at: o }))) }); for (let i = o; i < o + w; i++) done.add(i);
    }
    if (whole.length) tp.whole = whole;
    if (s.tp !== tp) continue;
    // an unexplained block that never changes: a pass for this file only?
    for (let i = h0; i < b.length;) {
      if (busy(i) || done.has(i) || !b[i] || b[i] === 0xff) { i++; continue; }
      let z = i; while (z < b.length && z !== tp.p && !busy(z) && !done.has(z) && b[z] && b[z] !== 0xff) z++;
      if (z - i >= 8 && !plainBytes(b.subarray(i, z))) throw new LearnError(`The data messages have ${z - i} bytes in them that Soul HE can't explain. They may be a signature, so this keyboard is left alone.`, "signed");
      i = z;
    }
  }
  // check numbers over what was sent, and bytes that follow no rule: single answers have them where the others do
  const kin = steps.filter((s) => s.k !== "o" && !s.ans.tp.S && (s.ans.said?.length || s.ans.free?.length));
  for (const sec of secs) if (sec.kind === "once" && sec.s.k !== "o" && sec.x.a && !sec.x.like) for (const s of kin) {
    if (chKey(s.ch) !== chKey(sec.s.ch) || s.ans.tp.L !== sec.x.a.length) continue;
    const good = (s.ans.said || []).filter((r) => sec.x.sent && evalSum(r, sec.x.sent.subarray(r.from)) === getN(sec.x.a, r.at, r.w, r.be));
    if (good.length) sec.s.ans.said = good;
    sec.s.ans.free = ranges(new Set([...expand(sec.s.ans.free), ...expand(s.ans.free)]));
    break;
  }
  // answers that contain a number over the file: only once all of it was sent
  const allSent = secs.findIndex((s) => s.kind === "pass" && s.steps[0].k === "o" && s.to >= size);
  for (const sec of secs) if (sec.kind === "once" && sec.s.k !== "o" && !sec.x.like && sec.x.a) {
    const a = sec.x.a, tp = sec.s.ans.tp, whole = [], done = new Uint8Array(a.length);
    for (const i of [...expand(sec.s.ans.free), ...expand((sec.s.ans.said || []).map((r) => [r.at, r.w]))]) done[i] = 1;
    const after = secs.indexOf(sec) > allSent;
    if (after) for (const w of [4, 3, 2]) for (let o = 1; o + w <= a.length; o++) for (const be of [false, true]) {
      if (done.subarray(o, o + w).some((x) => x)) continue;
      const v = getN(a, o, w, be), hit = v && !plainBytes(a.subarray(o, o + w)) && !isKnown(a, o, w, be) && look2(w, v);
      if (!hit) continue;
      whole.push({ at: o, w, alts: dedupe(hit.map((r) => ({ ...r, w, be, at: o }))).slice(0, 1), ...(w === 2 ? { or: hx(a.subarray(o, o + 2)) } : {}) }); done.fill(1, o, o + w);
    }
    if (whole.length) tp.whole = whole;
    // it repeats what the message before it said
    const sent = sec.x.sent, src = sent && outs.find((s) => s.x.b === sent);
    if (src?.s.tp.whole || src?.s.tp.echo?.length || src?.s.tp.sums?.length) {
      const echo = sec.s.ans.echo;
      for (let i = 0; i < a.length; i++) {
        if (done[i] || !a[i] || (sec.s.ans.free || []).some(([f, n]) => i >= f && i < f + n)) continue;
        for (const j of [...Array(33).keys()].map((q) => i + (q & 1 ? -((q + 1) >> 1) : q >> 1))) {
          if (j < 0 || sent[j] !== a[i]) continue;
          let n = 1; while (i + n < a.length && sent[j + n] === a[i + n] && !done[i + n]) n++;
          let m = n; while (m && !a[i + m - 1]) m--;                     // zeros behind it may be anything
          if (m >= 3) { echo.push({ at: i, n: m, j }); done.fill(1, i, i + n); if (n > m) sec.s.ans.free = ranges(new Set([...expand(sec.s.ans.free), ...Array.from({ length: Math.min(n - m, 16) }, (_, q) => i + m + q)])); i += n - 1; break; }
        }
      }
      // shorter ones at the same distance
      if (echo.length) for (let i = 0; i < a.length; i++) { const j = i + echo[0].j - echo[0].at; if (!done[i] && a[i] && j >= 0 && sent[j] === a[i]) { echo.push({ at: i, n: 1, j }); done[i] = 1; } }
    }
    // the message before it is not the same for every file or keyboard: a check number over it is worked out
    const moving = src && (src.s.tp.whole || src.s.tp.echo?.length || src.s.tp.sums?.length);
    if (moving && !sec.s.ans.said) for (const w of [4, 2]) for (let i = 1; i + w <= a.length; i++) {
      if (done.subarray(i, i + w).some((x) => x) || plainBytes(a.subarray(i, i + w)) || (w === 2 && (!a[i] || !a[i + 1] || src.x.b.subarray(0, 8).includes(a[i])))) continue;
      const r = saidSum([{ b: a, sent }], i, w);
      if (r && (w === 4 || usual({ ...r, scope: "image" }))) { (sec.s.ans.said ||= []).push(r); done.fill(1, i, i + w); }
    }
    // random bytes after the data that nothing explains: seen, not checked
    if (after || moving) for (let i = moving && !after ? 2 : 1; i < a.length;) {
      if (done[i] || !a[i] || a[i] === 0xff) { i++; continue; }
      let z = i; while (z < a.length && !done[z] && a[z] && a[z] !== 0xff) z++;
      const part = a.subarray(i, z);
      if ((z - i >= 2 || moving) && !plainBytes(part) && !(sent && hx(sent).includes(hx(part)))) { sec.s.ans.free = ranges(new Set([...expand(sec.s.ans.free), ...Array.from({ length: z - i }, (_, k) => i + k)])); ctx.notes.push("One answer has bytes in it that follow no rule; they are not checked"); }
      i = z;
    }
  }
}
const firstCar = (X) => X.find((x) => x.car).g;
function dedupe(list) {
  // rules that are the same thing said twice
  const seen = new Set(), out = [];
  for (const r of list) { const k = JSON.stringify([r.fn, !!r.neg, r.k || 0, r.init || 0, r.x || 0, r.scope]); if (!seen.has(k)) { seen.add(k); out.push(r); } }
  return out;
}
function find(b, x, lim) { for (let i = 0; i + x.length <= Math.min(b.length, lim); i++) { let k = 0; while (k < x.length && b[i + k] === x[k]) k++; if (k === x.length) return i; } return -1; }
function freeAnswer(secs, x, j, n) {
  const s = secs.find((q) => q.x === x)?.s;
  if (s?.ans) s.ans.free = ranges(new Set([...expand(s.ans.free), ...Array.from({ length: n }, (_, k) => j + k)]));
}

// How the single messages carry a check number over themselves: the same way
// the data messages do, or as three or more of them agree on
function groupSums(ctx, outs, steps) {
  const cache = new Map();
  const cands = steps.filter((s) => s.tp?.sums.length).flatMap((s) => s.tp.sums.filter((r) => !r.kl).map((r) => ({ r, tp: s.tp, ch: chKey(s.ch) })));
  // bytes that never change in the data messages may or may not be part of the sum: other messages settle it
  for (const c of [...cands]) {
    const f = fnOf(c.r.fn), tp = c.tp, b = unhx(tp.base);
    if (f.kind !== "add" && f.kind !== "xor") continue;
    let k = c.r.k || 0;
    for (let i = c.r.from; i < tp.p && i < c.r.at; i++) {
      if ([...tp.fields, ...tp.sums, ...tp.dsums, ...(tp.echo || []).map((e) => ({ at: e.at, w: e.n }))].some((x) => i >= x.at && i < x.at + x.w)) break;
      const one = new Uint8Array(i + 1 - c.r.from); one[one.length - 1] = b[i];
      k = f.kind === "xor" ? (k ^ f.f(one)) >>> 0 : mod(k + (c.r.neg ? -1 : 1) * f.f(one), c.r.w);
      cands.push({ ...c, r: { ...c.r, from: i + 1, k } });
    }
  }
  // every way to read a data message's rule on a message of another length: the one most messages agree on counts
  const ways = new Map();
  const place = (z, b) => {
    const { r, tp } = z.c, L = b.length, full = tp.S ? tp.p + tp.S + tp.R : tp.L, at0 = r.at < tp.p ? r.at : r.at + tp.S, at = z.back ? L - (full - at0) : at0;
    return at < 0 || at + r.w > L ? null : { ...r, at, to: z.to, from: Math.min(r.from, L) };
  };
  const holds = (rule, b) => {               // 0 no, 1 nothing in it and 0 as its number, 2 yes
    const d = rule && covered({ p: b.length, S: 0, R: 0, mode: "A", L: b.length }, rule, b, 0), v = rule && getN(b, rule.at, rule.w, rule.be);
    return !d?.length || evalSum(rule, d) !== v ? 0 : v || d.some((q) => q) ? 2 : 1;
  };
  const wayOf = (key) => {
    if (ways.has(key)) return ways.get(key);
    const msgs = [...new Map(outs.filter((s) => s.x.key === key).map((s) => [hx(s.x.b), s.x.b])).values()];
    let best = null;
    for (const c of cands) if (c.ch === key) for (const back of c.r.at < c.tp.p && c.tp.S ? [false, true] : [true, false]) for (const to of c.r.to === "at" ? ["at"] : c.r.to === "end" ? ["end"] : ["end", "at"]) {
      const z = { c, back, to }, h = msgs.map((b) => holds(place(z, b), b)), yes = h.filter((v) => v === 2).length, all = h.filter((v) => v !== 1).length;
      if (yes && (c.r.w > 1 || yes * 2 > all) && (!best || yes > best.yes)) best = { ...z, yes };
    }
    ways.set(key, best);
    return best;
  };
  return (x) => {
    const b = x.b, L = b.length, z = wayOf(x.key);
    if (z) { const rule = place(z, b); return holds(rule, b) ? rule : null; }
    const k = `${x.key}|${L}`;
    if (!cache.has(k)) {
      const F = [], had = new Set();
      for (const s of outs) if (s.x.key === x.key && s.x.b.length === L && !had.has(hx(s.x.b))) { had.add(hx(s.x.b)); F.push({ b: s.x.b, n: 0 }); }
      let r = null;
      for (const c of ctx.X.filter((q) => q.car && q.k === "o" && q.key === x.key && q.b.length === L).slice(0, 12)) if (F.length && !had.has(hx(c.b))) { had.add(hx(c.b)); F.push({ b: c.b, n: 0 }); }
      if (F.length >= 3) {
        const tp = { L, p: L, S: 0, R: 0, mode: "A" }, H = F.map((f) => f.b);
        const spots = [...new Set([L - 1, L - 2, L - 4, 0, 1, 2, 3, 4, 5, 6, 7])].filter((i) => i >= 0 && i < L && F.some((f) => f.b[i] !== F[0].b[i]));
        for (const s of spots) for (const run of [1, 2, 4]) { if (r || s + run > L) continue; const num = H.map((b) => hx(b.subarray(s, s + run))).filter((v) => /[^0]/.test(v)); r = findSum(F, tp, H, s, run, new Set(num).size); }
      }
      cache.set(k, r);
    }
    return cache.get(k);
  };
}

// The true length is told, and what was sent is longer: the rest is filler,
// and the filler stays as it was recorded
function filler(ctx, v, sure) {
  const { img, template: t } = ctx, f = img[v];
  if (v < img.length && (f === 0 || f === 0xff) && img.subarray(v).every((x) => x === f) && (sure || img[v - 1] !== f)) t.image.used = { size: v, fill: f };
}

function timing(ctx) {
  // the recording never shows less than what the maker's program waited for
  for (const s of ctx.sh.sections) if (s.kind === "once" && s.s.k === "o" && !(s.s.gap >= 0)) s.s.gap = 0;
}

//--------------------------------------------------------------------+
// Into update mode
//--------------------------------------------------------------------+
function findEnter(all, main) {
  // the keyboard left before it came back in update mode; one that stayed is another one
  const before = all.filter((s) => s !== main && s.start < main.start && s.steps.some((x) => x.k !== "i") && s.end <= main.start + 1 && s.ended != null && s.ended <= main.start + 1);
  if (!before.length) return null;
  const from = before.reduce((a, b) => (b.ended >= a.ended ? b : a));
  const host = from.steps.filter((x) => x.k !== "i");
  const last = host[host.length - 1];
  let steps = from.steps.filter((x) => x.t >= last.t - 2000);
  if (steps.length > 64) steps = steps.slice(-64);
  while (steps.length && steps[0].k === "i") steps.shift();
  return {
    from: { vid: from.dev.vid, pid: from.dev.pid, name: from.dev.name || "", collections: from.dev.collections || [] },
    to: { vid: main.dev.vid, pid: main.dev.pid, name: main.dev.name || "", collections: main.dev.collections || [] },
    sameId: from.dev.vid === main.dev.vid && from.dev.pid === main.dev.pid,
    goneMs: from.ended != null ? Math.round(from.ended - last.t) : null,
    backMs: Math.max(0, Math.round(main.start - (from.ended ?? last.t))),
    steps: steps.map((x, i) => ({ k: x.k, ch: x.ch, ...(x.k !== "i" ? { b: hx(x.b) } : {}), ...(x.a ? { a: hx(x.a) } : {}), gap: i ? Math.min(3000, Math.round((x.t - steps[i - 1].t) * 100) / 100) : 0 })),
  };
}

// Sends the learned step to the keyboard in its normal mode. The keyboard then
// goes away and comes back as template.enter.to; the caller picks it again.
export async function enter(template, link, { log = () => {} } = {}) {
  const e = template.enter;
  if (!e) throw new PlayError("The recording does not show how this keyboard gets into update mode.");
  const nap = link.sleep ? (ms) => link.sleep(ms) : (ms) => new Promise((r) => setTimeout(r, ms));
  for (const [i, s] of e.steps.entries()) {
    const lastOne = !e.steps.slice(i + 1).some((x) => x.k !== "i");
    if (s.k !== "i" && s.gap) await nap(s.gap);
    try {
      if (s.k === "o") { await link.send(s.ch, unhx(s.b)); log(`-> ${s.b}`); }
      else if (s.k === "r") {
        const a = await link.read(s.ch, unhx(s.b), (s.a || "").length / 2);
        log(`<- ${hx(a || [])}`);
        if (s.a && a && !same(a, unhx(s.a))) throw new PlayError("The keyboard gave an answer the recording does not have.");
        if (s.a && !a && !lastOne) throw new PlayError("The keyboard did not answer.");
      } else {
        const x = await link.next(lastOne ? 500 : 2000, s.ch);
        if (x) log(`<- ${hx(x.bytes)}`);
        if (s.a && x && !same(x.bytes, unhx(s.a))) throw new PlayError("The keyboard gave an answer the recording does not have.");
        if (s.a && !x && !lastOne) throw new PlayError("The keyboard did not answer.");
      }
    } catch (err) {
      if (err instanceof PlayError) throw err;
      if (!lastOne) throw new PlayError("The keyboard went away before the update mode was asked for.", { cause: err });
    }
  }
  return { to: e.to, waitMs: Math.max(5000, 4 * ((e.goneMs || 0) + (e.backMs || 0))) };
}

//--------------------------------------------------------------------+
// Another image
//--------------------------------------------------------------------+
const kb = (n) => `${Math.floor(n / 1024)} KB`;
// The bytes that would really go over: the image, filled up to the recorded
// size (or, for a longer one, to the next size that ends like the recorded one)
function fitted(t, bytes, grow = false) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length === t.image.size) return b;
  const U = t.image.used;
  if (U && b.length > U.size) throw new LearnError(`This file is ${kb(b.length)}, and the recording only shows how ${kb(U.size)} go over.`, "size");
  if (b.length > t.image.size) {
    const L = t.image.longer;
    if (!grow || !L?.ok) throw new LearnError(`This file is ${kb(b.length)}, and the recording only shows how ${kb(t.image.size)} go over.${L?.why ? ` ${L.why}.` : ""}`, "size");
    if (whyNotLonger(t)) throw new LearnError(`${whyNotLonger(t)}.`, "size");   // (whatever a shared file claims)
    const n = longerSize(t, b.length);
    if (n > L.most) throw new LearnError(`This file is ${kb(b.length)}, and the recording only shows how up to ${kb(L.most)} go over.`, "size");
    if (n === b.length) return b;
    const out = new Uint8Array(n).fill(0xff);
    out.set(b);
    return out;
  }
  const out = new Uint8Array(t.image.size).fill(0xff);
  if (U) out.fill(U.fill, U.size);
  out.set(b);
  return out;
}
// grow: true = a file longer than the recorded one may go too, when the
// recording shows how (template.image.longer, grow.mjs)
export function canCarry(template, bytes, { grow = false } = {}) {
  try {
    checkTemplate(template);
    if (!bytes || !bytes.length) return { ok: false, why: "The file is empty.", code: "size" };
    const img = fitted(template, bytes, grow), I = template.image.info;
    const base = template.image.base != null && template.image.base >= 0x08000000 ? template.image.base + I.at : null;
    const prog = findKnownProgram(img.subarray(I.at), { base });
    if (I.arch === "arm" || I.arch === "riscv") {
      if (!prog || prog.arch !== I.arch || prog.at !== 0) return { ok: false, why: "This file has no program where this keyboard looks for one.", code: "not-program" };
      if (I.arch === "arm" && I.base != null && prog.base != null && !(prog.reset >= I.base + I.at && prog.reset < I.base + img.length)) return { ok: false, why: "This program was made for another place in the chip's memory.", code: "not-program" };
    }
    if (!headOk(I, img)) return { ok: false, why: "The numbers in front of the program do not fit the program. Make the file with prepare().", code: "head" };
    makePlan(template, img, { grow: grow && img.length > template.image.size });
    return { ok: true, why: "", code: "ok", padded: img.length - bytes.length, longer: Math.max(0, img.length - template.image.size) };
  } catch (e) {
    if (!(e instanceof LearnError)) throw e;
    return { ok: false, why: e.message, code: e.code };
  }
}
// How long a file can be: the recorded size (or its used part), and whether a
// longer one may go. sizeFor(n): the length to make the file for n bytes.
export function room(template) {
  const t = checkTemplate(template), most = t.image.used?.size || t.image.size;
  return { recorded: most, longer: !!t.image.longer?.ok, most: t.image.longer?.ok ? t.image.longer.most : most, why: t.image.longer?.why || "", sizeFor: (n) => longerSize(t, n) };
}
// A program (Soul) in the shape of this keyboard's own firmware file
export function prepare(template, stock, program, opts = {}) {
  checkTemplate(template);
  return wrapProgram(template.image.info, stock, program, opts);
}

export async function replay(template, bytes, link, { onProgress, log, otherUnit = false, grow = false } = {}) {
  const c = canCarry(template, bytes, { grow });
  if (!c.ok) throw new PlayError(c.why, { wrote: false, sent: 0 });
  const img = fitted(template, bytes, grow);
  const ops = makePlan(template, img, { grow: img.length > template.image.size });
  return play(ops, link, template, { onProgress, log, otherUnit });
}

//--------------------------------------------------------------------+
// Saving and showing
//--------------------------------------------------------------------+
export function checkTemplate(t) {
  if (!t || t.format !== FORMAT) throw new LearnError("This is not a learned update.", "damaged");
  if (t.v !== 1) throw new LearnError("This learned update was made by a newer Soul HE.", "damaged");
  if (!Array.isArray(t.sections) || !t.proof || !(t.image?.size > 0) || !t.image.info) throw new LearnError("This learned update is damaged.", "damaged");
  return t;
}
// share: for other owners of this model. This one keyboard's own bytes (a serial
// number in an answer) are taken out and not checked any more.
export function saveTemplate(t, { share = false } = {}) {
  const c = structuredClone(checkTemplate(t));
  if (share) for (const s of c.sections) if (s.kind === "once" && s.s.ans?.soft) {
    const A = s.s.ans, b = unhx(A.tp.base), soft = expand(A.soft);
    for (const i of soft) if (i < b.length) b[i] = 0;
    A.tp.base = hx(b); A.free = ranges(new Set([...expand(A.free), ...soft])); delete A.soft;
  }
  if (share && c.enter) for (const s of c.enter.steps) delete s.a;
  return JSON.stringify(c);
}
export function loadTemplate(x) {
  let t = x;
  if (x instanceof Uint8Array) x = new TextDecoder().decode(x);
  if (typeof x === "string") try { t = JSON.parse(x); } catch { throw new LearnError("This learned update is damaged.", "damaged"); }
  return checkTemplate(t);
}

export function describe(t) {
  const out = [];
  const D = t.device;
  if (t.enter) out.push(`Update mode: ${idText(t.enter.from)} becomes ${idText(t.enter.to)}.`);
  out.push(`${kb(t.image.size)} go to ${id4(D.vid)}:${id4(D.pid)}${t.image.base != null ? `, from address 0x${t.image.base.toString(16)}` : ""}.`);
  for (const s of t.sections) if (s.kind === "pass") {
    const x = s.steps[0], tp = x.tp || x.ans.tp;
    const says = [...new Set([...tp.fields.map((f) => sayVar(f.alts[0].v)), ...tp.sums.map(sumName)])];
    out.push(`${x.k === "o" ? "Data" : "Read back"}: ${s.pat.map((p) => p.n).filter((v, i, a) => a.indexOf(v) === i).join("/")} bytes a message${says.length ? `, with ${says.join(", ")}` : ""}.`);
  }
  const w = [...new Set(t.sections.filter((s) => s.kind === "once").flatMap((s) => [...(s.s.tp?.whole || []), ...(s.s.ans?.tp?.whole || [])]).flatMap((p) => p.alts.slice(0, 1)).filter((a) => a.fn).map(sumName))];
  if (w.length) out.push(`Over the whole file: ${w.join(", ")}.`);
  return out;
}
export { entropy, putN };
export { vet } from "./vet.mjs";
