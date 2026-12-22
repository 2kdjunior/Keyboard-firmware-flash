// Share or back up a whole profile: a .json file, or a short share code
// ("SOUL1-" + base64url of the packed profile, deflated). Covers actuation
// and Rapid Trigger, the Soul key settings (Intent Trigger, Ultra Click,
// dead zones, Key Print), SOCD pairs, the game keys (Quick Stop, Multi-tap,
// full press), Lowest point mode, neighbour guard (2.08) and the keymap.
// Loading one shows what would change and asks first; it can be undone.
import { AK, DKS, dksBits, encodeSoulKey, decodeSoulKey } from "./protocol.mjs";
import { esc, addStyle } from "./ui208.mjs";
import { layoutOf } from "./kbid.mjs";

export const CODE_PREFIX = "SOUL1-";
const FP_PRESS = dksBits(DKS.PRESS, 0, 0, DKS.RELEASE), FP_ADD = dksBits(0, DKS.PRESS, DKS.RELEASE, DKS.RELEASE);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));

// Read profile p off the keyboard
export async function collect(kb, p, { N, layers, gameKeys, v208 }) {
  const out = {
    keys: N, layers,
    act: await kb.actuations(p), soul: await kb.soulKeys(p), socd: await kb.socdList(p),
    keymap: [], qs: null, multi: [], full: [], lowest: null, guard: null,
  };
  for (let l = 0; l < layers; l++) out.keymap.push(await kb.keymap(p, l));
  if (gameKeys) {
    out.qs = await kb.quickStop(p);
    delete out.qs.count;
    out.multi = await kb.multiTap(p);
    out.full = (await kb.advancedKeys(p)).filter((b) => b[0] === 0 && b[2] === AK.DKS && b[7] === FP_PRESS && b[8] === FP_ADD)
      .map((b) => ({ key: b[1], adds: b[4], depth: b[11] }));
    out.lowest = !!((await kb.lowest()).bits & (1 << p));
  }
  if (v208) out.guard = !!((await kb.neighbourGuard()) & (1 << p));
  return out;
}

// Make anything read from a file or a code safe to send: right sizes, values in range
export function normalise(o) {
  if (!o || typeof o !== "object") throw new Error("This is not a Soul HE profile.");
  const N = clamp(o.keys, 1, 128), L = clamp(o.layers ?? o.keymap?.length ?? 1, 1, 8);
  if (!Array.isArray(o.act) || o.act.length !== N || !Array.isArray(o.soul) || o.soul.length !== N) throw new Error("This profile is incomplete.");
  return {
    keys: N, layers: L,
    act: o.act.map((a) => ({ point: clamp(a.point, 4, 250), rtDown: clamp(a.rtDown, 0, 255), rtUp: clamp(a.rtUp, 0, 255), continuous: !!a.continuous })),
    soul: o.soul.map((s) => {
      const k = { intent: !!s.intent, keyPrint: !!s.keyPrint, ultra: !!s.ultra, topDz: clamp(s.topDz, 0, 200), bottomDz: clamp(s.bottomDz, 0, 200),
        itSpeed: clamp(s.itSpeed, 3, 255), itPoint: clamp(s.itPoint, 4, 255), itLift: clamp(s.itLift, 0, 255) };
      if (k.topDz + k.bottomDz > 200) k.bottomDz = 200 - k.topDz;
      return k;
    }),
    socd: (o.socd || []).filter((x) => x.a < N && x.b < N && x.a !== x.b && x.mode >= 1 && x.mode <= 5).slice(0, 32)
      .map((x) => ({ a: clamp(x.a, 0, N - 1), b: clamp(x.b, 0, N - 1), mode: clamp(x.mode, 1, 5) })),
    keymap: [...Array(L).keys()].map((l) => [...Array(N).keys()].map((k) => clamp(o.keymap?.[l]?.[k] ?? (l ? 1 : 0), 0, 255))),
    qs: o.qs ? { mask: clamp(o.qs.mask, 0, 15), ms: clamp(o.qs.ms || 40, 1, 150) } : null,
    multi: (o.multi || []).filter((m) => m.key < N).slice(0, 4).map((m) => ({ key: clamp(m.key, 0, N - 1), count: clamp(m.count, 2, 8), gapMs: clamp(m.gapMs, 5, 50) })),
    full: (o.full || []).filter((f) => f.key < N).slice(0, 32).map((f) => ({ key: clamp(f.key, 0, N - 1), adds: clamp(f.adds, 0, 255), depth: clamp(f.depth, 1, 255) })),
    lowest: typeof o.lowest === "boolean" ? o.lowest : null,
    guard: typeof o.guard === "boolean" ? o.guard : null,
  };
}

export const toJson = (o, meta = {}) => JSON.stringify({ soulhe: 1, ...meta, ...o }, null, 1);
export function fromJson(text) {
  let o;
  try { o = JSON.parse(text); } catch { throw new Error("This file is not a Soul HE profile (not JSON)."); }
  if (!o || o.soulhe !== 1) throw new Error("This file is not a Soul HE profile.");
  // where it was saved (files only): the keyboard's name and which key is where
  const from = { board: typeof o.board === "string" ? o.board.slice(0, 60) : "", layout: typeof o.layout === "string" ? o.layout : "" };
  return { ...normalise(o), from };
}

// Packed form (version 1): N, layers, flags, then 4 + 6 bytes per key,
// SOCD pairs, Quick Stop, Multi-tap, full press, the keymap
export function pack(o) {
  const b = [1, o.keys, o.layers,
    (o.lowest !== null ? 1 : 0) | (o.lowest ? 2 : 0) | (o.guard !== null ? 4 : 0) | (o.guard ? 8 : 0) | (o.qs ? 16 : 0)];
  for (const a of o.act) b.push(a.point, a.rtDown, a.rtUp, a.continuous ? 1 : 0);
  for (const s of o.soul) b.push(...encodeSoulKey(s));
  b.push(o.socd.length); for (const x of o.socd) b.push(x.a, x.b, x.mode);
  if (o.qs) b.push(o.qs.mask, o.qs.ms);
  b.push(o.multi.length); for (const m of o.multi) b.push(m.key, m.count, m.gapMs);
  b.push(o.full.length); for (const f of o.full) b.push(f.key, f.adds, f.depth);
  for (const l of o.keymap) b.push(...l);
  return Uint8Array.from(b, (v) => v & 255);
}
export function unpack(u) {
  let i = 0;
  const need = (n) => { if (i + n > u.length) throw new Error("This share code is cut short."); };
  const take = () => { need(1); return u[i++]; };
  if (take() !== 1) throw new Error("This share code is from a newer Soul HE. Update the program.");
  const N = take(), L = take(), f = take();
  const o = { keys: N, layers: L, act: [], soul: [], socd: [], multi: [], full: [], keymap: [], qs: null,
    lowest: f & 1 ? !!(f & 2) : null, guard: f & 4 ? !!(f & 8) : null };
  for (let k = 0; k < N; k++) { need(4); o.act.push({ point: u[i], rtDown: u[i + 1], rtUp: u[i + 2], continuous: !!u[i + 3] }); i += 4; }
  for (let k = 0; k < N; k++) { need(6); o.soul.push(decodeSoulKey(u.subarray(i, i + 6))); i += 6; }
  for (let n = take(); n > 0; n--) o.socd.push({ a: take(), b: take(), mode: take() });
  if (f & 16) o.qs = { mask: take(), ms: take() };
  for (let n = take(); n > 0; n--) o.multi.push({ key: take(), count: take(), gapMs: take() });
  for (let n = take(); n > 0; n--) o.full.push({ key: take(), adds: take(), depth: take() });
  for (let l = 0; l < L; l++) { need(N); o.keymap.push([...u.subarray(i, i + N)]); i += N; }
  return normalise(o);
}

const b64url = (u) => { let t = ""; for (const x of u) t += String.fromCharCode(x); return btoa(t).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
const unb64url = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
async function squeeze(u, back) {
  const S = back ? DecompressionStream : CompressionStream;
  const st = new Blob([u]).stream().pipeThrough(new S("deflate-raw"));
  return new Uint8Array(await new Response(st).arrayBuffer());
}
export async function toCode(o) { return CODE_PREFIX + b64url(await squeeze(pack(o), false)); }
export async function fromCode(text) {
  const s = String(text || "").trim().replace(/\s+/g, "");
  if (!s.startsWith(CODE_PREFIX)) throw new Error(`A share code starts with ${CODE_PREFIX}`);
  let u;
  try { u = await squeeze(unb64url(s.slice(CODE_PREFIX.length)), true); } catch { throw new Error("This share code is damaged. Copy all of it again."); }
  return unpack(u);
}

// What loading `next` over `cur` would change, in plain words
export function describeChanges(cur, next, { keyName, label, mm }) {
  const out = [];
  const list = (ks) => ks.slice(0, 6).map(keyName).join(", ") + (ks.length > 6 ? ` and ${ks.length - 6} more` : "");
  const keys = [...Array(next.keys).keys()];
  const ap = keys.filter((k) => cur.act[k].point !== next.act[k].point);
  if (ap.length) out.push(`Actuation on ${ap.length} key${ap.length === 1 ? "" : "s"} (${list(ap)}), for example ${keyName(ap[0])} ${mm(cur.act[ap[0]].point)} → ${mm(next.act[ap[0]].point)}`);
  const rt = keys.filter((k) => ["rtDown", "rtUp", "continuous"].some((f) => cur.act[k][f] !== next.act[k][f]));
  if (rt.length) out.push(`Rapid Trigger on ${rt.length} key${rt.length === 1 ? "" : "s"} (${list(rt)})`);
  const modeOf = (s) => (s.ultra ? "Ultra Click" : s.intent ? "Intent Trigger" : "actuation point");
  const md = keys.filter((k) => modeOf(cur.soul[k]) !== modeOf(next.soul[k]));
  if (md.length) out.push(`How a press fires on ${md.length} key${md.length === 1 ? "" : "s"} (${list(md)}), for example ${keyName(md[0])}: ${modeOf(cur.soul[md[0]])} → ${modeOf(next.soul[md[0]])}`);
  const sk = keys.filter((k) => !md.includes(k) && JSON.stringify(cur.soul[k]) !== JSON.stringify(next.soul[k]));
  if (sk.length) out.push(`Intent Trigger numbers, dead zones or Key Print on ${sk.length} key${sk.length === 1 ? "" : "s"} (${list(sk)})`);
  const pairText = (x) => `${keyName(x.a)} + ${keyName(x.b)}`;
  const same = (x, y) => (x.a === y.a && x.b === y.b) || (x.a === y.b && x.b === y.a);
  const gone = cur.socd.filter((x) => !next.socd.some((y) => same(x, y)));
  const added = next.socd.filter((y) => !cur.socd.some((x) => same(x, y) && x.mode === y.mode));
  if (gone.length) out.push(`SOCD removed from ${gone.map(pairText).join(", ")}`);
  if (added.length) out.push(`SOCD set on ${added.map(pairText).join(", ")}`);
  let km = 0, ex = "";
  next.keymap.forEach((l, li) => l.forEach((c, k) => { if (cur.keymap[li] && cur.keymap[li][k] !== c) { km++; if (!ex) ex = `${keyName(k)}${li ? ` (${li === 1 ? "Fn" : "layer " + li})` : ""} → ${label(c) || "nothing"}`; } }));
  if (km) out.push(`Keymap: ${km} key${km === 1 ? "" : "s"}, for example ${ex}`);
  const onOff = (v) => (v ? "on" : "off");
  if (next.lowest !== null && cur.lowest !== null && next.lowest !== cur.lowest) out.push(`Lowest point mode ${onOff(cur.lowest)} → ${onOff(next.lowest)}`);
  if (next.guard !== null && cur.guard !== null && next.guard !== cur.guard) out.push(`Neighbour guard ${onOff(cur.guard)} → ${onOff(next.guard)}`);
  if (next.qs && cur.qs && (next.qs.mask !== cur.qs.mask || (next.qs.mask && next.qs.ms !== cur.qs.ms))) out.push(`Quick Stop ${next.qs.mask ? `on (${next.qs.ms} ms)` : "off"}`);
  if (cur.qs && JSON.stringify(cur.multi) !== JSON.stringify(next.multi)) out.push(`Multi-tap: ${next.multi.length ? next.multi.map((m) => `${keyName(m.key)} ×${m.count}`).join(", ") : "none"}`);
  if (cur.qs && JSON.stringify(cur.full) !== JSON.stringify(next.full)) out.push(`Full press: ${next.full.length ? next.full.map((f) => `${keyName(f.key)} adds ${label(f.adds)}`).join(", ") : "none"}`);
  return out;
}

// Write `o` onto profile p (cur = what is on it now, from collect())
export async function applyProfile(kb, p, o, cur, { gameKeys, v208 }) {
  await kb.setActuations(p, 0, o.act);
  await kb.setSoulKeys(p, 0, o.soul);
  for (let l = 0; l < Math.min(o.layers, cur.keymap.length); l++)
    for (let k = 0; k < o.keys; k++) if (cur.keymap[l][k] !== o.keymap[l][k]) await kb.setKey(p, l, k, o.keymap[l][k]);
  let aks = gameKeys ? await kb.advancedKeys(p) : [];
  // full-press keys made here come off first (a key with one can't be in a SOCD pair)
  for (let i = 0; i < aks.length; i++) {
    const b = aks[i];
    if (b[0] === 0 && b[2] === AK.DKS && b[7] === FP_PRESS && b[8] === FP_ADD) { await kb.setAdvancedKey(p, i, new Uint8Array(12)); aks[i] = new Uint8Array(12); }
  }
  const same = (x, y) => (x.a === y.a && x.b === y.b) || (x.a === y.b && x.b === y.a);
  for (const x of cur.socd) if (!o.socd.some((y) => same(x, y))) await kb.socdSet(p, x.a, x.b, 0);
  const skipped = [];
  for (const y of o.socd) { const r = await kb.socdSet(p, y.a, y.b, y.mode, true); if (r.result !== 0) skipped.push(y); }
  if (gameKeys) {
    aks = await kb.advancedKeys(p);
    for (const f of o.full) {
      const i = aks.findIndex((b) => b[2] === AK.NONE);
      if (i < 0 || aks.some((b) => b[0] === 0 && b[1] === f.key && b[2] !== AK.NONE)) { skipped.push(f); continue; }
      const own = o.keymap[0][f.key], b = new Uint8Array(12);
      b.set([0, f.key, AK.DKS, own, f.adds, 0, 0, FP_PRESS, FP_ADD, 0, 0, f.depth]);
      await kb.setAdvancedKey(p, i, b); aks[i] = b;
    }
    if (o.qs) await kb.setQuickStop(p, o.qs.mask, o.qs.ms);
    await kb.setMultiTap(p, o.multi);
    if (o.lowest !== null) await kb.setLowest(p, o.lowest);
  }
  if (v208 && o.guard !== null) await kb.setNeighbourGuard(p, o.guard);
  return skipped;
}

addStyle("f8-share", `
  #sharebox textarea { width:100%; min-height:64px; background:#0f1218; color:var(--text, #e8eaf0); border:1px solid var(--line, #2a2f3a); border-radius:6px; padding:8px; font:12px/1.4 ui-monospace, "Cascadia Mono", Consolas, monospace; word-break:break-all; resize:vertical; }
  #sharebox input[type=text] { flex:1; min-width:200px; width:auto; background:#0f1218; color:var(--text, #e8eaf0); border:1px solid var(--line, #2a2f3a); border-radius:6px; padding:7px 9px; font:inherit; }
  #shpreview .f8-list li { margin:2px 0; }
`);

export function createShare(ctx) {
  const { $ } = ctx;
  const box = $("sharebox");
  let pending = null, undo = null;
  const opts = () => ({ N: ctx.N, layers: ctx.BOARD.numLayers, gameKeys: ctx.gameKeys, v208: ctx.v208 });
  const words = () => ({ keyName: ctx.keyName, label: (c) => ctx.label(c) || (c === 42 ? "Space" : ""), mm: (u) => ctx.toMm(u, ctx.travelUm).toFixed(2) + " mm" });

  function render() {
    if (!box) return;
    if (!ctx.kb) { box.innerHTML = ""; return; }
    box.innerHTML = `<h4>Share or back up profile <span class="profnum">${ctx.profile + 1}</span></h4>
      <p class="note" style="margin:0 0 8px">Keep it as a file, or send a friend a short code.</p>
      <div class="row"><button id="shsave">Save as a file</button><button id="shmake">Make a share code</button>
        <input type="file" id="shfile" accept=".json,application/json" class="hidden"><button id="shload">Load a file…</button></div>
      <div id="shcodebox" class="hidden"><textarea id="shcode" readonly aria-label="Share code"></textarea><div class="row" style="margin-top:6px"><button class="small" id="shcopy">Copy</button><span class="note" style="margin:0" id="shcodenote"></span></div></div>
      <div class="row" style="margin-top:8px"><input type="text" id="shpaste" placeholder="Paste a share code (${CODE_PREFIX}…)" aria-label="Share code to load"><button id="shcheck">Check it</button></div>
      <div id="shpreview"></div>
      <details class="tuck" id="shwhat"><summary>What is included</summary><p class="note">Everything on this profile: actuation and Rapid Trigger, how each key fires, dead zones, SOCD pairs, game keys, Lowest point mode${ctx.v208 ? ", neighbour guard" : ""} and the keymap.</p></details>
      <div class="f8-undo ${undo ? "" : "hidden"}" id="shundorow"><button id="shundo">Undo the import</button><span class="note">Puts profile ${(undo?.profile ?? ctx.profile) + 1} back to how it was.</span></div>`;
    $("shsave").addEventListener("click", saveFile);
    $("shmake").addEventListener("click", makeCode);
    $("shcopy").addEventListener("click", copyCode);
    $("shload").addEventListener("click", () => { $("shfile").value = ""; $("shfile").click(); });
    $("shfile").addEventListener("change", async () => {
      const f = $("shfile").files[0];
      if (f) preview(() => f.text().then(fromJson), `the file ${f.name}`);
    });
    $("shcheck").addEventListener("click", () => preview(() => fromCode($("shpaste").value), "the share code"));
    $("shundo")?.addEventListener("click", doUndo);
  }

  async function saveFile() {
    try {
      const o = await collect(ctx.kb, ctx.profile, opts());
      const text = toJson(o, { board: ctx.kbName || ctx.BOARD.name, layout: layoutOf(ctx.BOARD), profile: ctx.profile + 1, saved: new Date().toISOString() });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      a.download = `soul-profile-${ctx.profile + 1}-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      ctx.status(`Profile ${ctx.profile + 1} saved as ${a.download}.`, "ok");
    } catch (e) { ctx.status(e.message, "bad"); }
  }
  async function makeCode() {
    try {
      const code = await toCode(await collect(ctx.kb, ctx.profile, opts()));
      $("shcodebox").classList.remove("hidden");
      $("shcode").value = code;
      $("shcodenote").textContent = `${code.length} characters, profile ${ctx.profile + 1}.`;
      ctx.status("Share code made. Copy it and paste it anywhere.", "ok");
    } catch (e) { ctx.status(e.message, "bad"); }
  }
  async function copyCode() {
    const t = $("shcode");
    try { await navigator.clipboard.writeText(t.value); }
    catch { t.select(); document.execCommand?.("copy"); }
    $("shcodenote").textContent = "Copied.";
  }

  async function preview(read, from) {
    const out = $("shpreview");
    try {
      const next = await read();
      if (next.keys !== ctx.N) throw new Error(`This profile is for a keyboard with ${next.keys} keys; this one has ${ctx.N}.`);
      // Every setting in it is by key number: from a keyboard whose keys are
      // numbered differently it would land on the wrong keys
      if (next.from?.layout && next.from.layout !== layoutOf(ctx.BOARD))
        throw new Error(`This profile was saved on ${next.from.board || "another keyboard"}, whose keys are in a different order. It can't go on ${ctx.kbName || "this keyboard"}: the settings would land on the wrong keys.`);
      const cur = await collect(ctx.kb, ctx.profile, opts());
      const lines = describeChanges(cur, next, words());
      pending = { next, cur, profile: ctx.profile };
      const other = next.from?.board && next.from.board !== (ctx.kbName || ctx.BOARD.name) ? `<p class="note" style="margin:0 0 6px">Saved on ${esc(next.from.board)}. Same key order as this keyboard.</p>` : "";
      out.innerHTML = `<div class="auto f8-box"><h4>Load ${esc(from)} onto profile ${ctx.profile + 1}?</h4>${other}
        ${lines.length ? `<p class="note" style="margin:0">This will change:</p><ul class="f8-list">${lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>`
          : `<p class="note" style="margin:0">Nothing would change: profile ${ctx.profile + 1} already matches.</p>`}
        <div class="row" style="margin-top:10px">${lines.length ? `<button class="primary" id="shgo">Put it on profile ${ctx.profile + 1}</button>` : ""}<button id="shcancel">Cancel</button></div></div>`;
      $("shgo")?.addEventListener("click", doImport);
      $("shcancel").addEventListener("click", () => { pending = null; out.innerHTML = ""; });
    } catch (e) { pending = null; out.innerHTML = `<p class="note f8-old">${esc(e.message)}</p>`; }
  }

  async function doImport() {
    const p = pending;
    if (!p || p.profile !== ctx.profile) return;
    try {
      const skipped = await applyProfile(ctx.kb, p.profile, p.next, p.cur, opts());
      undo = { profile: p.profile, data: p.cur };
      pending = null;
      await ctx.loadProfile();
      render();
      ctx.status(`Loaded onto profile ${p.profile + 1}.${skipped.length ? ` ${skipped.length} SOCD pair or full-press key could not go on (a key already has another advanced key).` : ""} Press Undo to go back.`, "ok");
    } catch (e) { ctx.status("Loading stopped: " + e.message, "bad"); }
  }
  async function doUndo() {
    const u = undo;
    if (!u) return;
    try {
      const cur = await collect(ctx.kb, u.profile, opts());
      await applyProfile(ctx.kb, u.profile, u.data, cur, opts());
      undo = null;
      await ctx.loadProfile();
      render();
      ctx.status(`Import undone. Profile ${u.profile + 1} is back to how it was.`, "ok");
    } catch (e) { ctx.status("Undo failed: " + e.message, "bad"); }
  }

  return {
    connect() { pending = null; undo = null; render(); },
    refresh() {
      if (!box) return;
      if (!box.firstChild) return render();
      box.querySelectorAll(".profnum").forEach((e) => { e.textContent = ctx.profile + 1; });
      if (pending && pending.profile !== ctx.profile) { pending = null; $("shpreview").innerHTML = ""; }
    },
  };
}
