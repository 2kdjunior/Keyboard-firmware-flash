// Box "Change its settings, no flashing" on the first screen: Soul HE's look
// and game setups on a keyboard that keeps its maker's firmware. Reads first,
// changes only what that firmware already has (app/stockcfg/), checks by
// reading back, and keeps an Undo with the values it read. Nothing is
// flashed and no update command can be sent (each driver's guard).
// It makes its own <div id="stockcfgbox"> after the Sonix box on Home.
// Beta: checked with the pretend keyboards only, not yet on a real one.
import { DRIVERS, driverFor, openStock, snapshot, clone, applyPreset, setSnapPair, STOCK_PRESETS, USAGE } from "./stockcfg/index.mjs";
import { pcKeys, pcText } from "./keycode.mjs";
import { apart, oneKeyboard, two } from "./safewrite.mjs";

const UNDO_KEY = "soulhe-stockcfg-undo";   // { id, when, before }
const MAXPOLL_KEY = "soulhe-stockcfg-maxpoll";   // { [settings id]: Hz }
const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const mm = (v) => (v == null ? "" : (+v).toFixed(2));
const jget = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } };
const jset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full */ } };

if (!document.getElementById("stockcfg-style")) {
  const st = document.createElement("style"); st.id = "stockcfg-style";
  st.textContent = `#sckeys{position:relative;margin:0 0 10px} #sckeys .k{position:absolute;display:block;transform:none;border:0;text-align:left;font-family:inherit;color:inherit;min-width:0;justify-content:flex-start}
    #sckeys .k[data-other]{opacity:.5} #sckeys .k .lab,#sckeys .k .sub,#sckeys .k .sub2{text-align:left} #sckeys .k[data-snap]::after{content:"";position:absolute;right:6px;bottom:8px;width:5px;height:5px;border-radius:50%;background:var(--d-socd);z-index:1}
    #stockcfgcard .two{margin-top:4px} #stockcfgcard .pgroup .ghead b{font-size:15px;color:var(--text)} #stockcfgcard .pgroup .row{grid-template-columns:126px minmax(0,1fr) 74px} #stockcfgcard .pgroup .row.off{opacity:.45}
    #stockcfgcard .scbar{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:14px 0 8px} #stockcfgcard .scpick{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:0 0 18px} #stockcfgcard .scpick span{margin-right:auto}
    #stockcfgcard .scwhat{display:flex;gap:10px 18px;align-items:center;flex-wrap:wrap;margin:0 0 14px} #stockcfgcard .scwhat b{font-size:15px;color:var(--text)} #stockcfgcard .scwhat label{margin-left:auto}`;
  document.head.appendChild(st);
}
let box = document.getElementById("stockcfgbox");
if (!box) {
  const after = document.getElementById("sonixbox") || document.getElementById("nuphybox");
  if (after) { box = document.createElement("div"); box.id = "stockcfgbox"; after.after(box); }
}

// Where a key sits, by what it types: the ANSI picture every keyboard shares.
// The same keys from 60% to full size; what isn't on it (Fn, media) goes below.
const SPOT = (() => {
  const at = new Map(), row = (y, x, list) => { for (const [u, w = 1, gap = 0] of list) { x += gap; at.set(u, [x, y, w]); x += w; } };
  const seq = (from, n) => [...Array(n).keys()].map((i) => [from + i]), abc = (t) => [...t].map((c) => [c.charCodeAt(0) - 93]);
  row(0, 0, [[0x29], [0x3a, 1, 1], ...seq(0x3b, 3), [0x3e, 1, 0.5], ...seq(0x3f, 3), [0x42, 1, 0.5], ...seq(0x43, 3)]);
  row(0, 15.25, [[0x46], [0x47], [0x48]]);
  row(1, 0, [[0x35], ...seq(0x1e, 10), [0x2d], [0x2e], [0x2a, 2]]);
  row(2, 0, [[0x2b, 1.5], ...abc("qwertyuiop"), [0x2f], [0x30], [0x31, 1.5]]);
  row(3, 0, [[0x39, 1.75], ...abc("asdfghjkl"), [0x33], [0x34], [0x28, 2.25]]);
  row(4, 0, [[0xe1, 2.25], ...abc("zxcvbnm"), [0x36], [0x37], [0x38], [0xe5, 2.75]]);
  row(5, 0, [[0xe0, 1.25], [0xe3, 1.25], [0xe2, 1.25], [0x2c, 6.25], [0xe6, 1.25], [0xe7, 1.25], [0x65, 1.25], [0xe4, 1.25]]);
  row(1, 15.25, [[0x49], [0x4a], [0x4b]]); row(2, 15.25, [[0x4c], [0x4d], [0x4e]]);
  row(4, 16.25, [[0x52]]); row(5, 15.25, [[0x50], [0x51], [0x4f]]);
  row(1, 18.5, seq(0x53, 4)); row(2, 18.5, seq(0x5f, 3)); row(3, 18.5, seq(0x5c, 3)); row(4, 18.5, seq(0x59, 3)); row(5, 18.5, [[0x62, 2], [0x63]]);
  at.set(0x57, [21.5, 2, 1]); at.set(0x58, [21.5, 4, 1]);
  return at;
})();

let sess = null, cur = null, sel = new Set(), edit = {}, busy = false, msg = { text: "", kind: "" }, device = null;

async function hidList() { try { return navigator.hid ? await navigator.hid.getDevices() : []; } catch { return []; } }
const matchesOf = (list) => list.filter((x) => driverFor(x));
const onlyMatch = (list) => {
  const m = matchesOf(list);
  // Two different stock keyboards: USB can tell them apart, but this box
  // talks to one of them, so it must not guess which.
  if (m.length > 1 && !apart(m)) {
    oneKeyboard(m, "plugged in that look the same on USB");
    throw two("plugged in that Soul HE can change settings on");
  }
  return m[0] || null;
};
const opts = () => (window.__stockcfgFast ? { waitMs: 0, gapMs: 0, settleMs: 0, timeoutMs: 300 } : {});
const undoFor = (s) => { const u = jget(UNDO_KEY); return u && s && u.id === s.id ? u : null; };

function say(text, kind = "") { msg = { text, kind }; const m = box?.querySelector("#scmsg"); if (m) { m.textContent = text; m.className = "note " + kind; } }
const run = (fn) => async () => {
  if (busy) return;
  busy = true; say("Talking to the keyboard...", "");
  box.querySelectorAll("button, input, select").forEach((b) => { b.disabled = true; });
  try { await fn(); } catch (e) {
    if (e.got) cur = e.got;
    say(e.message, "bad");
  } finally { busy = false; render(); }
};

async function connect() {
  onlyMatch(await hidList());
  sess = await openStock(device, opts());
  const seen = jget(MAXPOLL_KEY) || {};
  const sid = sess.info.driver + ":" + (sess.info.devId ?? sess.info.pid);
  if (seen[sid]) sess.info.maxPolling = seen[sid];
  cur = await sess.driver.readSettings(sess.io, sess.info);
  seen[sid] = sess.info.maxPolling || cur.polling || 0; jset(MAXPOLL_KEY, seen);
  sel = new Set(); edit = {};
  if (cur.readBack === false) return say("");
  say("");
}

// Every write goes through here: keep the values read before the first change for Undo
async function save(want, what) {
  onlyMatch(await hidList());
  // A keyboard that can't say what it is set to: the owner agrees first
  if (cur.blind) {
    if (!window.confirm(`${cur.blind}\n\nGo on?`)) throw new Error("Nothing was sent.");
    sess.driver.agree(sess.io);
  }
  if (!undoFor(cur)) jset(UNDO_KEY, { id: cur.id, when: Date.now(), before: snapshot(cur) });
  cur = await sess.driver.writeSettings(sess.io, sess.info, cur, want);
  say(`${what} ${cur.readBack === false ? "Sent. This model can't be read back." : "Saved and checked."}`, "ok");
}

// Nothing picked means every key; keys with a special mode are never touched
const picked = () => cur.keys.filter((k) => k.kind !== "other" && (!sel.size || sel.has(k.slot)));
const firstRt = () => Math.min(cur.range.rtMax, Math.max(cur.range.rtMin, 0.3));   // Rapid Trigger never on before: no distance yet
const many = (n) => (sel.size ? `${n} key${n === 1 ? "" : "s"}` : "Every key");

// Only the numbers you moved are written
async function saveKeys() {
  const want = clone(cur), mine = new Set(picked().map((k) => k.slot));
  for (const k of want.keys) {
    if (!mine.has(k.slot)) continue;
    for (const [f, v] of Object.entries(edit)) if (typeof v === "boolean" || k[f] != null) k[f] = v;
    if (edit.rt) for (const f of ["rtPress", "rtRelease"]) if (!(k[f] > 0)) k[f] = firstRt();
  }
  await save(want, `${many(mine.size)} changed.`);
  edit = {};
}

async function doUndo() {
  onlyMatch(await hidList());
  const u = undoFor(cur);
  if (!u) throw new Error("There is nothing to undo for this keyboard.");
  cur = await sess.driver.undo(sess.io, sess.info, u.before);
  localStorage.removeItem(UNDO_KEY);
  edit = {};
  say(cur.readBack === false ? "Undo done: the values shown before are back on the keyboard." : "Undo done. Everything is back as it was, read back from the keyboard.", "ok");
}

// by what this PC types with it (Soul's codes for these keys are two less)
const nameOf = (k) => (k.usage > 3 && k.usage < 0x65 && pcKeys.get(k.usage - 2)) || k.label;
function picture() {
  // no F row: Esc starts the number row, and ` moves to the right of it
  const low = !cur.keys.some((k) => k.usage === 0x3a) && cur.keys.some((k) => k.usage === 0x29);
  // two keys set to the same job: the second goes below, not on top of the first
  const had = new Set(), once = (k) => !had.has(k.usage) && !!had.add(k.usage);
  const spots = cur.keys.map((k) => (!once(k) ? null : low && k.usage === 0x29 ? [0, 1, 1] : low && k.usage === 0x35 ? [15.25, 1, 1] : SPOT.get(k.usage)) || null), top = Math.min(...spots.filter(Boolean).map((p) => p[1]), 1);
  let x = 0;
  const under = Math.max(...spots.filter(Boolean).map((p) => p[1]), 0) + 1.25, all = spots.map((p) => { if (p) return p; const at = [x, under, 1.25]; x += 1.25; return at; });
  const W = Math.max(15, ...all.map((p) => p[0] + p[2])), H = Math.max(...all.map((p) => p[1])) + 1 - top, pc = (v, of) => `${(v / of * 100).toFixed(3)}%`;
  return `<div id="sckeys" role="group" aria-label="Keys" style="aspect-ratio:${W}/${H};max-width:${Math.round(W * 54)}px">${cur.keys.map((k, i) => {
    const [kx, ky, kw] = all[i], more = k.kind === "other" ? ", has a special mode from the maker's app, left alone" : k.kind === "snap" ? ", Snap Tap" : "";
    return `<button type="button" class="k${sel.has(k.slot) ? " sel" : ""}" aria-pressed="${sel.has(k.slot)}" data-slot="${k.slot}" ${k.kind === "other" ? 'data-other="1"' : ""}${k.kind === "snap" ? ' data-snap="1"' : ""} title="${esc(nameOf(k))}: ${mm(k.actuation)} mm${k.rt ? `, Rapid Trigger ${mm(k.rtPress)} / ${mm(k.rtRelease)}` : ""}${more}" style="left:${pc(kx, W)};top:${pc(ky - top, H)};width:calc(${pc(kw, W)} - 3px);height:calc(${pc(1, H)} - 3px)"><span class="lab">${esc(nameOf(k))}</span><span class="sub">${mm(k.actuation)}</span>${k.rt ? `<span class="sub2">${mm(k.rtPress)}</span>` : ""}</button>`;
  }).join("")}</div>`;
}

function slider(field, name, lo, hi, off = false) {
  const own = picked().map((k) => (/^rt/.test(field) && !(k[field] > 0) ? firstRt() : k[field])).filter((v) => v != null);
  if (!own.length) return "";
  const v = edit[field] ?? own[0], differ = edit[field] == null && own.some((x) => mm(x) !== mm(own[0]));
  return `<div class="row${differ ? " mixed" : ""}${off ? " off" : ""}"><label for="sc-${field}">${name}</label><input type="range" id="sc-${field}" data-field="${field}" min="${lo}" max="${hi}" step="${Math.max(0.01, cur.unitMm)}" value="${v}"${off ? " disabled" : ""} style="--fill:${(v - lo) / (hi - lo || 1) * 100}%"><span class="val">${differ ? "" : `${mm(v)} mm`}</span></div>`;
}

function editor() {
  const r = cur.range, c = cur.can, keys = picked(), rtOn = edit.rt ?? keys.some((k) => k.rt), moved = Object.keys(edit).length > 0;
  const more = `${c.release ? slider("release", "Lets go at", r.min, r.max) : ""}${c.bottomDz ? slider("bottomDz", "Bottom dead zone", 0, r.dzMax) : ""}`;
  return `<p class="scpick"><span>${sel.size ? `<b>${sel.size}</b> key${sel.size > 1 ? "s" : ""} picked` : "Changes go to every key. Pick keys to set only those."}</span><button class="small" id="scwasd">${pcText("W A S D")}</button>${sel.size ? '<button class="small ghost" id="scnone">Every key</button>' : ""}</p>
    <div class="two"><div class="pgroup"><div class="ghead"><b>Press</b></div>${c.actuation ? slider("actuation", "Fires at", r.min, r.max) : ""}</div>
    ${c.rt ? `<div class="pgroup"><div class="ghead"><b>Rapid Trigger</b><label class="switch" style="margin-left:auto"><span class="sr">Rapid Trigger</span><input type="checkbox" id="scrt" ${rtOn ? "checked" : ""}></label></div>${slider("rtRelease", "Lets go", r.rtMin, r.rtMax, !rtOn)}${slider("rtPress", "Fires again", r.rtMin, r.rtMax, !rtOn)}</div>` : ""}</div>
    ${more ? `<details class="tuck" data-fold="keys"><summary>More for these keys</summary><div class="pgroup">${more}</div></details>` : ""}
    <div class="scbar"><button class="primary" id="scsave" ${moved ? "" : 'data-off="1"'}>${sel.size ? `Save to ${sel.size} key${sel.size > 1 ? "s" : ""}` : "Save to every key"}</button>${moved ? '<button class="ghost" id="scdrop">Discard</button>' : ""}</div>`;
}

const folds = new Set();   // open ones stay open
let drawing = 0;
async function render() {
  if (!box) return;
  const my = ++drawing;
  const list = await hidList();
  if (my !== drawing || busy) return;   // a newer redraw, or a job that draws when it ends
  let d = null;
  try { d = onlyMatch(list); }
  catch (e) {
    box.innerHTML = `<div class="card" id="stockcfgcard"><h3>Change its settings, no flashing</h3><p>${esc(e.message)}</p></div>`;
    sess = null; cur = null; device = null; return;
  }
  if (!d) { box.innerHTML = ""; sess = null; cur = null; device = null; return; }
  if (device && d !== device && !list.includes(device)) { sess = null; cur = null; }
  device = sess ? device : d;
  const drv = driverFor(device);
  const u = cur ? undoFor(cur) : null;
  const writable = cur && cur.level === "write";
  const head = `<h3>Change its settings, no flashing <span class="chip warn">Not tried on a real one yet</span></h3>`;
  if (!cur) {
    box.innerHTML = `<div class="card" id="stockcfgcard">${head}
      <p>Your <b>${esc(device.productName || drv.name)}</b> keeps its maker's firmware. Soul HE reads its settings, changes only what you pick, and can put everything back.</p>
      <p><button class="primary" id="scread">Read its settings</button></p>
      <p id="scmsg" role="status" class="note ${msg.kind}">${esc(msg.text)}</p></div>`;
    box.querySelector("#scread").onclick = run(connect);
    return;
  }
  const c = cur.can, snapOn = cur.keys.find((k) => k.usage === USAGE.A)?.kind === "snap";
  const dz = (id, name, v) => `<div class="row"><label for="${id}">${name}</label><input type="range" id="${id}" min="0" max="${cur.range.dzMax}" step="0.01" value="${v}" ${c.deadzone ? "" : "disabled"} style="--fill:${v / (cur.range.dzMax || 1) * 100}%"><span class="val">${mm(v)} mm</span></div>`;
  const whole = `${cur.polling != null ? `<p><label>Polling rate ${c.polling ? `<select id="scpoll">${cur.pollingChoices.map((hz) => `<option ${hz === cur.polling ? "selected" : ""} value="${hz}">${hz} Hz</option>`).join("")}</select>` : `<b>${cur.polling} Hz</b>`}</label></p>` : ""}
    ${writable && c.snap ? `<p><label class="switch"><input type="checkbox" id="scsnap" ${snapOn ? "checked" : ""}> Snap Tap on ${pcText("A and D")}</label></p><p class="note">The last key pressed wins. Counter-Strike 2 kicks players for it and most leagues ban it. Valorant allows it.</p>` : ""}
    ${cur.deadzone ? `<div class="pgroup">${dz("scdzt", "Top dead zone", cur.deadzone.top)}${dz("scdzb", "Bottom dead zone", cur.deadzone.bottom)}</div>${c.deadzone ? '<button class="small" id="scdzsave">Save dead zones</button>' : ""}` : ""}`.trim();
  box.innerHTML = `<div class="card" id="stockcfgcard">${head}
    <div class="scwhat"><span><b>${esc(cur.model.name.startsWith(cur.model.brand) ? cur.model.name : `${cur.model.brand} ${cur.model.name}`)}</b> <span class="note">firmware ${esc(cur.firmware)}</span></span>
      ${c.profile ? `<label>Profile <select id="scprof">${[...Array(cur.profiles)].map((_, i) => `<option value="${i}" ${i === cur.profile ? "selected" : ""}>${i + 1}</option>`).join("")}</select></label>` : ""}</div>
    ${cur.why ? `<p>${esc(cur.why)}</p>` : ""}
    ${writable ? `<div class="quick" role="group" aria-label="Quick setup"><b>Quick setup</b>${STOCK_PRESETS.map((p) => `<button data-preset="${p.id}" title="Every key fires at ${mm(p.actuation)} mm${p.rt ? `, Rapid Trigger ${mm(p.rt)} mm` : ", no Rapid Trigger"}">${esc(p.name)}</button>`).join("")}</div>` : ""}
    ${picture()}
    ${writable ? editor() : ""}
    ${whole ? `<details class="tuck" data-fold="whole"><summary>Whole keyboard</summary><div>${whole}</div></details>` : ""}
    <div class="scbar">${u ? `<button id="scundo">Undo everything since ${esc(new Date(u.when).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }))}</button>` : ""}<button class="ghost small" id="screread">Read again</button></div>
    <p id="scmsg" role="status" class="note ${msg.kind}">${esc(msg.text)}</p></div>`;
  box.querySelectorAll("details[data-fold]").forEach((d) => { d.open = folds.has(d.dataset.fold); d.addEventListener("toggle", () => folds[d.open ? "add" : "delete"](d.dataset.fold)); });
  const q = (id) => box.querySelector(id);
  box.querySelectorAll("#sckeys [data-slot]").forEach((b) => b.addEventListener("click", () => {
    if (b.dataset.other) { say("This key has a special mode from the maker's app, so Soul HE leaves it alone.", ""); return; }
    const s = +b.dataset.slot; sel.has(s) ? sel.delete(s) : sel.add(s); render();
  }));
  if (q("#scwasd")) q("#scwasd").onclick = () => { sel = new Set(cur.keys.filter((k) => [USAGE.W, USAGE.A, USAGE.S, USAGE.D].includes(k.usage) && k.kind !== "other").map((k) => k.slot)); render(); };
  if (q("#scnone")) q("#scnone").onclick = () => { sel = new Set(); render(); };
  if (q("#scsave")) q("#scsave").onclick = run(saveKeys);
  if (q("#scdrop")) q("#scdrop").onclick = () => { edit = {}; render(); };
  if (q("#scrt")) q("#scrt").onchange = () => { edit.rt = q("#scrt").checked; render(); };
  const live = (r) => { r.style.setProperty("--fill", `${(r.value - r.min) / (r.max - r.min || 1) * 100}%`); r.nextElementSibling.textContent = `${mm(r.value)} mm`; r.parentElement.classList.remove("mixed"); };
  box.querySelectorAll("input[type=range]").forEach((r) => {
    r.addEventListener("input", () => { live(r); if (!r.dataset.field) return; edit[r.dataset.field] = +r.value; q("#scsave").disabled = false; });
    if (r.dataset.field) r.addEventListener("change", () => { const id = r.id; render().then(() => q(`#${id}`)?.focus({ preventScroll: true })); });
  });
  box.querySelectorAll("[data-preset]").forEach((b) => { b.onclick = run(async () => { const p = STOCK_PRESETS.find((x) => x.id === b.dataset.preset); edit = {}; await save(applyPreset(cur, p), `${p.name}: set on every key.`); }); });
  if (q("#scsnap")) q("#scsnap").onchange = run(async () => { const on = q("#scsnap").checked; await save(setSnapPair(cur, clone(cur), USAGE.A, USAGE.D, on), on ? pcText("Snap Tap is on for A and D.") : "Snap Tap is off."); });
  if (q("#scpoll")) q("#scpoll").onchange = run(async () => save({ ...clone(cur), polling: +q("#scpoll").value }, `Polling rate ${q("#scpoll").value} Hz.`));
  if (q("#scprof")) q("#scprof").onchange = run(async () => {
    const n = +q("#scprof").value;
    if (n === cur.profile) { say(""); return; }
    onlyMatch(await hidList());
    if (!undoFor(cur)) jset(UNDO_KEY, { id: cur.id, when: Date.now(), before: snapshot(cur) });
    cur = await sess.driver.writeSettings(sess.io, sess.info, cur, { ...clone(cur), profile: n });
    sel = new Set(); edit = {}; say(`Profile ${n + 1} is on. These are its settings.`, "ok");
  });
  if (q("#scdzsave")) q("#scdzsave").onclick = run(async () => save({ ...clone(cur), deadzone: { top: +q("#scdzt").value, bottom: +q("#scdzb").value } }, "Dead zones changed."));
  if (q("#scundo")) q("#scundo").onclick = run(doUndo);
  q("#screread").onclick = run(async () => { cur = await sess.driver.readSettings(sess.io, sess.info); edit = {}; say("Read again.", "ok"); });
  box.querySelectorAll("[data-off='1']").forEach((b) => { b.disabled = true; });
}

if (box && navigator.hid?.addEventListener) {
  navigator.hid.addEventListener("connect", () => { if (!busy) setTimeout(render, 300); });
  navigator.hid.addEventListener("disconnect", () => { if (!busy) { sess = null; cur = null; setTimeout(render, 300); } });
}
if (box) render();
export { render as renderStockcfg, DRIVERS };
