// Home page box "Settings for your keyboard (no flashing)": Soul HE's look
// and game setups on a keyboard that keeps its maker's firmware. Reads first,
// changes only what that firmware already has (app/stockcfg/), checks by
// reading back, and keeps an Undo with the values it read. Nothing is
// flashed and no update command can be sent (each driver's guard).
// It makes its own <div id="stockcfgbox"> after the Sonix box on Home.
// Beta: checked with the pretend keyboards only, not yet on a real one.
import { DRIVERS, driverFor, openStock, snapshot, clone, applyPreset, setSnapPair, STOCK_PRESETS, USAGE } from "./stockcfg/index.mjs";

const UNDO_KEY = "soulhe-stockcfg-undo";   // { id, when, before }
const MAXPOLL_KEY = "soulhe-stockcfg-maxpoll";   // { [settings id]: Hz }
const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const mm = (v) => (v == null ? "" : (+v).toFixed(2));
const jget = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } };
const jset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full */ } };

if (!document.getElementById("stockcfg-style")) {
  const st = document.createElement("style"); st.id = "stockcfg-style";
  st.textContent = "#stockcfgbox label.scl{display:inline-block;margin:0 14px 6px 0} #sckeys button small{display:block;opacity:.75}";
  document.head.appendChild(st);
}
let box = document.getElementById("stockcfgbox");
if (!box) {
  const after = document.getElementById("sonixbox") || document.getElementById("nuphybox");
  if (after) { box = document.createElement("div"); box.id = "stockcfgbox"; after.after(box); }
}

let sess = null, cur = null, sel = new Set(), busy = false, msg = { text: "", kind: "" }, device = null;

async function hidList() { try { return navigator.hid ? await navigator.hid.getDevices() : []; } catch { return []; } }
const opts = () => (window.__stockcfgFast ? { waitMs: 0, gapMs: 0, settleMs: 0, timeoutMs: 300 } : {});
const undoFor = (s) => { const u = jget(UNDO_KEY); return u && s && u.id === s.id ? u : null; };

function say(text, kind = "") { msg = { text, kind }; const m = box?.querySelector("#scmsg"); if (m) { m.textContent = text; m.className = "note " + kind; } }
const run = (fn) => async () => {
  if (busy) return;
  busy = true; say("Working: talking to the keyboard...", "");
  box.querySelectorAll("button, input, select").forEach((b) => { b.disabled = true; });
  try { await fn(); } catch (e) {
    if (e.got) cur = e.got;
    say(e.message, "bad");
  } finally { busy = false; render(); }
};

async function connect() {
  sess = await openStock(device, opts());
  const seen = jget(MAXPOLL_KEY) || {};
  const sid = sess.info.driver + ":" + (sess.info.devId ?? sess.info.pid);
  if (seen[sid]) sess.info.maxPolling = seen[sid];
  cur = await sess.driver.readSettings(sess.io, sess.info);
  seen[sid] = sess.info.maxPolling || cur.polling || 0; jset(MAXPOLL_KEY, seen);
  sel = new Set();
  if (cur.readBack === false) return say(cur.why);
  say(cur.level === "write" ? "Settings read from the keyboard. Change what you like and press Save: only what you change is written, then read back." : cur.why || "Read-only.", cur.level === "write" ? "ok" : "");
}

// Every write goes through here: keep the values read before the first change for Undo
async function save(want, what) {
  // A keyboard that can't say what it is set to: the owner agrees first
  if (cur.blind) {
    if (!window.confirm(`${cur.blind}\n\nGo on?`)) throw new Error("Nothing was sent.");
    sess.driver.agree(sess.io);
  }
  if (!undoFor(cur)) jset(UNDO_KEY, { id: cur.id, when: Date.now(), before: snapshot(cur) });
  cur = await sess.driver.writeSettings(sess.io, sess.info, cur, want);
  say(`${what} ${cur.readBack === false ? "Sent to the keyboard (this model can't be read back)." : "Saved on the keyboard and read back."}`, "ok");
}

function editorValues() {
  const q = (id) => box.querySelector(id);
  return {
    actuation: q("#scact") ? +q("#scact").value : null,
    rt: q("#scrt") ? q("#scrt").checked : null,
    rtPress: q("#scrtp") ? +q("#scrtp").value : null,
    rtRelease: q("#scrtr") ? +q("#scrtr").value : null,
    release: q("#screl") ? +q("#screl").value : null,
    bottomDz: q("#scbdz") ? +q("#scbdz").value : null,
  };
}

async function saveKeys() {
  if (!sel.size) throw new Error("Pick one or more keys on the list first.");
  const v = editorValues(), want = clone(cur);
  for (const k of want.keys) {
    if (!sel.has(k.slot) || k.kind === "other") continue;
    if (cur.can.actuation && v.actuation != null) k.actuation = v.actuation;
    if (cur.can.release && v.release != null && k.release != null) k.release = v.release;
    if (cur.can.rt) { k.rt = v.rt; k.rtPress = v.rtPress; k.rtRelease = v.rtRelease; }
    if (cur.can.bottomDz && v.bottomDz != null && k.bottomDz != null) k.bottomDz = v.bottomDz;
  }
  await save(want, `${sel.size} key${sel.size > 1 ? "s" : ""} changed.`);
}

async function doUndo() {
  const u = undoFor(cur);
  if (!u) throw new Error("There is nothing to undo for this keyboard.");
  cur = await sess.driver.undo(sess.io, sess.info, u.before);
  localStorage.removeItem(UNDO_KEY);
  say("Undo done: every setting this program changed is back to what was read before, and read back.", "ok");
}

function keyGrid() {
  return `<div class="row" id="sckeys" style="flex-wrap:wrap;gap:4px">${cur.keys.map((k) => `<button class="${sel.has(k.slot) ? "primary" : "ghost"}" data-slot="${k.slot}" title="${esc(k.label)}: ${mm(k.actuation)} mm${k.rt ? `, Rapid Trigger ${mm(k.rtPress)} / ${mm(k.rtRelease)}` : ""}${k.kind === "snap" ? ", Snap Tap" : ""}${k.kind === "other" ? ", special mode from the maker's app (left alone)" : ""}" ${k.kind === "other" ? 'data-other="1"' : ""} style="min-width:3.2em;padding:4px 6px">${esc(k.label)}<br><small>${mm(k.actuation)}${k.rt ? " RT" : ""}${k.kind === "snap" ? " ST" : ""}${k.kind === "other" ? " *" : ""}</small></button>`).join("")}</div>`;
}

function editor() {
  const first = cur.keys.find((k) => sel.has(k.slot)) || cur.keys.find((k) => k.kind !== "other") || cur.keys[0];
  if (!first) return "";
  const r = cur.range, c = cur.can, step = Math.max(0.01, cur.unitMm);
  const num = (id, v, lo, hi) => `<input id="${id}" type="number" step="${step}" min="${lo}" max="${hi}" value="${mm(v)}" style="width:5em">`;
  return `<p>${sel.size ? `<b>${sel.size}</b> key${sel.size > 1 ? "s" : ""} picked.` : "Pick keys above (or use All keys / W A S D)."}
      <button id="scall">All keys</button> <button id="scwasd">W A S D</button> <button id="scnone">None</button></p>
    <p>${c.actuation ? `<label class="scl">Actuation ${num("scact", first.actuation, r.min, r.max)} mm</label>` : ""}
      ${c.release && first.release != null ? `<label class="scl">Release point ${num("screl", first.release, r.min, r.max)} mm</label>` : ""}
      ${c.rt ? `<label class="scl"><input type="checkbox" id="scrt" ${first.rt ? "checked" : ""}> Rapid Trigger</label>
      <label class="scl">press ${num("scrtp", first.rtPress, r.rtMin, r.rtMax)} mm</label> <label class="scl">release ${num("scrtr", first.rtRelease, r.rtMin, r.rtMax)} mm</label>` : ""}
      ${c.bottomDz && first.bottomDz != null ? `<label class="scl">Bottom dead zone ${num("scbdz", first.bottomDz, 0, r.dzMax)} mm</label>` : ""}</p>
    <p><button class="primary" id="scsave" ${sel.size ? "" : 'data-off="1"'}>Save these keys</button></p>`;
}

async function render() {
  if (!box) return;
  const list = await hidList();
  const d = list.find((x) => driverFor(x));
  if (!d) { box.innerHTML = ""; sess = null; cur = null; device = null; return; }
  if (device && d !== device && !list.includes(device)) { sess = null; cur = null; }
  device = sess ? device : d;
  const drv = driverFor(device);
  const u = cur ? undoFor(cur) : null;
  const writable = cur && cur.level === "write";
  const head = `<h3>Settings for your keyboard (no flashing) <span class="tag">beta, not yet run on a real keyboard</span></h3>
    <p class="note">Your keyboard keeps its maker's firmware. Soul HE talks to it the way the maker's own app does, reads its settings first, and changes only what that firmware already has. Nothing is flashed or erased. Every change is read back, and Undo puts back what was read.</p>`;
  if (!cur) {
    box.innerHTML = `<div class="card" id="stockcfgcard">${head}
      <p>Found: <b>${esc(device.productName || drv.name)}</b> (${esc(drv.name)}). Nothing has been sent to it yet.</p>
      <p><button class="primary" id="scread">Read its settings</button></p>
      <p id="scmsg" class="note ${msg.kind}">${esc(msg.text)}</p></div>`;
    box.querySelector("#scread").onclick = run(connect);
    return;
  }
  const c = cur.can;
  box.innerHTML = `<div class="card" id="stockcfgcard">${head}
    <p><b>${esc(cur.model.brand)} ${esc(cur.model.name)}</b>, firmware ${esc(cur.firmware)}. ${writable ? "Its settings can be changed here." : "Its settings are shown read-only."} ${cur.why ? esc(cur.why) : ""}</p>
    ${c.profile ? `<p><label>Profile <select id="scprof">${[...Array(cur.profiles)].map((_, i) => `<option value="${i}" ${i === cur.profile ? "selected" : ""}>Profile ${i + 1}</option>`).join("")}</select></label> <span class="note">Changes go to the profile shown.</span></p>` : ""}
    ${cur.polling != null ? `<p><label>Polling rate ${c.polling ? `<select id="scpoll">${cur.pollingChoices.map((hz) => `<option ${hz === cur.polling ? "selected" : ""} value="${hz}">${hz} Hz</option>`).join("")}</select>` : `<b>${cur.polling} Hz</b>`}</label></p>` : ""}
    ${cur.deadzone ? `<p>Dead zones (whole keyboard): ${c.deadzone ? `<label>top <input id="scdzt" type="number" step="0.01" min="0" max="${cur.range.dzMax}" value="${mm(cur.deadzone.top)}" style="width:5em"> mm</label> <label>bottom <input id="scdzb" type="number" step="0.01" min="0" max="${cur.range.dzMax}" value="${mm(cur.deadzone.bottom)}" style="width:5em"> mm</label> <button id="scdzsave">Save dead zones</button>` : `top ${mm(cur.deadzone.top)} mm, bottom ${mm(cur.deadzone.bottom)} mm`}</p>` : ""}
    ${writable ? `<p><b>Soul HE game setups</b> (every key that has no special mode; Snap Tap is never turned on by a setup):</p>
      <div class="row" style="flex-wrap:wrap;gap:6px">${STOCK_PRESETS.map((p) => `<button data-preset="${p.id}" title="${esc(p.what)}">${esc(p.name)}: ${mm(p.actuation)} mm${p.rt ? `, RT ${mm(p.rt)}` : ""}</button>`).join("")}</div>` : ""}
    ${writable && c.snap ? `<p><label><input type="checkbox" id="scsnap" ${cur.keys.find((k) => k.usage === USAGE.A)?.kind === "snap" ? "checked" : ""}> Snap Tap on A / D (last key pressed wins)</label> <span class="note">Counter-Strike 2 kicks players for this on official servers, and most leagues ban it. Valorant's VCT allows it.</span></p>` : ""}
    <p class="note">Keys (mm where each fires; RT = Rapid Trigger on, ST = Snap Tap, * = special mode set in the maker's app, left alone):</p>
    ${keyGrid()}
    ${writable ? editor() : ""}
    <p>${u ? `<button id="scundo">Undo every change since ${esc(new Date(u.when).toLocaleTimeString())}</button>` : ""} <button class="ghost" id="screread">Read again</button></p>
    <p id="scmsg" class="note ${msg.kind}">${esc(msg.text)}</p></div>`;
  const q = (id) => box.querySelector(id);
  box.querySelectorAll("#sckeys [data-slot]").forEach((b) => b.addEventListener("click", () => {
    if (b.dataset.other) { say("This key has a special mode from the maker's app (DKS, mod-tap or toggle). This program leaves it alone.", ""); return; }
    const s = +b.dataset.slot; sel.has(s) ? sel.delete(s) : sel.add(s); render();
  }));
  if (q("#scall")) q("#scall").onclick = () => { sel = new Set(cur.keys.filter((k) => k.kind !== "other").map((k) => k.slot)); render(); };
  if (q("#scwasd")) q("#scwasd").onclick = () => { sel = new Set(cur.keys.filter((k) => [USAGE.W, USAGE.A, USAGE.S, USAGE.D].includes(k.usage) && k.kind !== "other").map((k) => k.slot)); render(); };
  if (q("#scnone")) q("#scnone").onclick = () => { sel = new Set(); render(); };
  if (q("#scsave")) q("#scsave").onclick = run(saveKeys);
  box.querySelectorAll("[data-preset]").forEach((b) => { b.onclick = run(async () => { const p = STOCK_PRESETS.find((x) => x.id === b.dataset.preset); await save(applyPreset(cur, p), `${p.name} setup on every key.`); }); });
  if (q("#scsnap")) q("#scsnap").onchange = run(async () => { const on = q("#scsnap").checked; await save(setSnapPair(cur, clone(cur), USAGE.A, USAGE.D, on), on ? "Snap Tap on A / D." : "Snap Tap off on A / D."); });
  if (q("#scpoll")) q("#scpoll").onchange = run(async () => save({ ...clone(cur), polling: +q("#scpoll").value }, `Polling rate ${q("#scpoll").value} Hz.`));
  if (q("#scprof")) q("#scprof").onchange = run(async () => { const n = +q("#scprof").value; cur = await sess.driver.writeSettings(sess.io, sess.info, cur, { ...clone(cur), profile: n }); sel = new Set(); say(`Profile ${n + 1} is on; its own settings are shown.`, "ok"); });
  if (q("#scdzsave")) q("#scdzsave").onclick = run(async () => save({ ...clone(cur), deadzone: { top: +q("#scdzt").value, bottom: +q("#scdzb").value } }, "Dead zones changed."));
  if (q("#scundo")) q("#scundo").onclick = run(doUndo);
  q("#screread").onclick = run(async () => { cur = await sess.driver.readSettings(sess.io, sess.info); say("Read again from the keyboard.", "ok"); });
  box.querySelectorAll("[data-off='1']").forEach((b) => { b.disabled = true; });
}

if (box && navigator.hid?.addEventListener) {
  navigator.hid.addEventListener("connect", () => { if (!busy) setTimeout(render, 300); });
  navigator.hid.addEventListener("disconnect", () => { if (!busy) { sess = null; cur = null; setTimeout(render, 300); } });
}
if (box) render();
export { render as renderStockcfg, DRIVERS };
