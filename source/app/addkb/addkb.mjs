// "Add your keyboard": one flow for almost every Hall effect keyboard, in
// <section id="addkb">. Four steps: plug in, save the way back, install,
// check your keys. app/route.mjs says which ways a keyboard has; this file is
// only the screens. For makers Soul HE already knows, it brings that maker's
// own box in (boxes.mjs) and changes nothing about how it works. The rest go
// through "watch the maker's updater once" (engine.mjs), always in this order:
//   record -> learn -> keep the stock firmware -> put the stock firmware back
//   on as the proof -> Soul -> find the keys
// Nothing is written before the stock firmware is kept on this PC and read
// back right, and Soul never goes on before the proof passed on this keyboard.
//
// The page may hand over hooks (setAddKbPage), all optional:
//   scan()          look at the keyboards again
//   connectSoul()   connect to a keyboard that runs Soul
//   soul()          null, or { setUp, finds } for the Soul keyboard connected now
//                   (finds: its keys come from the key finder, not from its firmware)
//   link()          the connection to it (app/protocol.mjs Keyboard)
//   picture()       the keyboard on the page: { layout, codes, name(k) }
//   done()          the owner is finished: go to the settings
//   leave()         the owner does not want to add a keyboard after all
//   moving()        true while the page puts another Soul on it by itself: the
//                   keyboard comes and goes, and the screen on show stays
import { waysFor, bestWay, describe, NEED, BADGE, BACK, partOf } from "../route.mjs";
import { SOUL_USB, identify, notKeyboard, KNOWN_VIDS } from "../devices.mjs";
import { cleanSerial } from "../kbid.mjs";
import { fingerprint } from "../chipid.mjs";
import { sameTwice } from "../safewrite.mjs";
import { openFeedback, loadTried, triedFor, triedLine } from "../feedback.mjs";
import { createStore, keyOf, savedCopy } from "./store.mjs";
import { exportLearned, readLearned } from "./share.mjs";
import { createEngine, Missing } from "./engine.mjs";
import { createHost, BOXES } from "./boxes.mjs";
import { board, shapeOf, keysOf, keyCodeOf, sameKey, countable } from "./draw.mjs";
import { CSS } from "./style.mjs";

const STEPS = ["Plug in", "Save the way back", "Install", "Check your keys"];
const STEP_OF = { settings: 0, wait: 1, pick: 1, found: 1, never: 1, save: 2, record: 2, reading: 2, refused: 2, needstock: 2, learned: 2, proof: 2, proofgood: 2, prooffail: 2,
  install: 3, ready: 3, cantfit: 3, writing: 3, cut: 3, nosoul: 3, start: 4, finder: 4, keys: 4, done: 4, back: 4, backing: 4, backdone: 4, backfail: 4 };
// What a browser says when the cable comes out
const GONE = /Failed to (?:execute|write|read|open|send|receive)|not open|disconnected|went away|did not answer|stopped answering/i;
// Screens that end a try, well or badly: each gets "Tell us how it went"
const TELL = { done: "worked", back: "failed", install: "", refused: "failed", prooffail: "failed", cantfit: "failed", cut: "failed", nosoul: "failed", backfail: "failed" };
const MS = { poll: 250, back: 25000, soul: 25000, tick: 400, attach: 4000, settle: 400 };
const NAMED = ["settings", "save", "install", "record", "learned", "proof", "ready", "writing", "cut", "nosoul", "back", "backing", "backfail"];   // these say which keyboard, small, above the title
const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const soulKind = (f) => identify(f.vid, f.pid)?.kind === "soul";
const isSoul = (d) => d.vendorId === SOUL_USB.vendorId && d.productId === SOUL_USB.productId;

// A device nobody listed that may be a keyboard: it has a channel of its own
// (what makers' updaters talk through) and does not call itself something else
function maybeKeyboard(d) {
  const c = d.collections || [];
  const kb = c.some((x) => x.usagePage === 1 && x.usage === 6), mouse = c.some((x) => x.usagePage === 1 && x.usage === 2);
  return !notKeyboard(d.vendorId, d.productId, d.productName) && (kb || (!mouse && c.some((x) => x.usagePage >= 0xff00)));
}

const openCheck = async () => (await import("../kbcheck.mjs")).openKeyboardCheck();

export function mountAddKb(el, env = {}) {
  const hid = env.hid === undefined ? navigator.hid : env.hid, usb = env.usb === undefined ? navigator.usb : env.usb;
  const desktop = env.desktop === undefined ? window.soulDesktop || null : env.desktop;
  const ls = env.storage || localStorage, st = createStore(ls), host = createHost(document);
  const eng = env.engine || createEngine({ mods: env.mods, hid, usb, wait: env.wait });
  const ms = { ...MS, ...env.ms };
  let page = env.page || {};
  const S = { screen: "", facts: null, key: null, ways: [], way: null, learned: null, learnResult: null, list: [], hits: new Set(), run: 0, choice: 0 };

  if (!document.getElementById("akb-style")) { const s = document.createElement("style"); s.id = "akb-style"; s.textContent = CSS; document.head.append(s); }
  el.classList.add("akb-host");
  el.setAttribute("aria-label", "Add your keyboard");

  //------------------------------------------------------------------ devices
  const hidList = async () => { try { return hid ? await hid.getDevices() : []; } catch { return []; } };
  const usbList = async () => { try { return usb?.getDevices ? await usb.getDevices() : []; } catch { return []; } };
  async function look() {
    const seen = new Map();
    for (const d of [...await hidList(), ...(await usbList()).filter((x) => identify(x.vendorId, x.productId))]) {
      const id = identify(d.vendorId, d.productId, d.productName);
      if (!id && !maybeKeyboard(d)) continue;
      const k = keyOf(d.vendorId, d.productId);
      if (!seen.has(k)) seen.set(k, { key: k, vid: d.vendorId, pid: d.productId, name: d.productName || "", collections: [], listed: !!id, two: false });
      const f = seen.get(k);
      (f.parts ||= []).push(d);
      f.name ||= d.productName || "";
      f.collections.push(...(d.collections || []));
    }
    for (const f of seen.values()) f.two = f.parts.some((d) => (d.collections || []).some((c) => c.usagePage >= 0xff00)) && sameTwice(f.parts);
    const list = [...seen.values()], known = list.filter((f) => f.listed);
    // (while another one is added, the Soul ones that are there don't hide one nobody listed)
    return known.length && !(S.others && known.every(soulKind)) ? known : list;
  }
  // (while another keyboard is added, the Soul ones that were there already don't count)
  const newSoul = async () => (await hidList()).find((d) => isSoul(d) && !S.others?.has(d));
  const soulHere = async () => !!(await newSoul());
  const here = async (key) => [...await hidList(), ...await usbList()].some((d) => keyOf(d.vendorId, d.productId) === key);
  async function waitFor(test, limit) {
    for (let t = 0; t <= limit; t += ms.poll) { if (await test()) return true; await sleep(ms.poll); }
    return false;
  }

  function factsFor(f) {
    const learned = st.learned(f.key);
    const devId = f.devId;   // only as this keyboard said it itself: another model can have the same USB number
    return { ...f, ...(devId != null ? { devId } : {}), template: learned?.template || null, copy: savedCopy(ls, { ...f, devId, box: "devs" }), learned: S.learnResult?.key === f.key ? S.learnResult : null };
  }
  async function choose(f) {
    // Picked from the list under its updater's USB number, while another one like it is plugged in
    const h = st.get(`soulhe-addkb-half-${f.key}`);
    if (h && h.key !== f.key && st.learned(h.key)?.template) { run(() => takeUp(h)); return true; }
    // Checking a learned copy waits. A newer look, or a newer choice, must win.
    const mine = ++S.choice, seen = S.run;
    let facts = factsFor(f);
    if (facts.copy?.from === "learned" && !(await st.stock(f.key))) facts = { ...facts, copy: null };
    if (mine !== S.choice || seen !== S.run) return false;
    S.facts = facts; S.key = f.key; S.learned = st.learned(f.key);
    S.ways = waysFor(S.facts); S.info = describe(S.facts);
    S.way = bestWay(S.ways);
    const p = st.progress(f.key);
    S.began = p?.way && S.ways.some((w) => w.id === p.way && w.go) ? p : null;
    if (S.began) S.way = S.ways.find((w) => w.id === p.way);
    go(S.ways[0].id === "soul" ? "start" : S.ways.some((w) => w.id === "never") ? "never" : "found");
    return true;
  }
  const rethink = () => { S.facts = factsFor(S.facts); S.ways = waysFor(S.facts); };

  // The program was closed, or the PC went off, while this keyboard was being
  // written: it waits in its updater, with another USB number and no keys
  // Kept from the first message of a write until the keyboard is seen working again
  const HALF = () => { const to = S.learned?.template?.device; return to?.vid != null ? `soulhe-addkb-half-${keyOf(to.vid, to.pid)}` : null; };
  const half = () => { const h = HALF() && st.get(HALF()); return h?.key === S.key && !h.done ? h : null; };
  async function halfWay(list) {
    if (S.screen && STEP_OF[S.screen] !== 1) return false;
    let h = null;
    for (const d of [...await hidList(), ...await usbList()]) { const k = keyOf(d.vendorId, d.productId), x = st.get(`soulhe-addkb-half-${k}`); if (x && !(x.done && x.key === k)) h = x; }
    if (!h || !st.learned(h.key)?.template || list.some((f) => f.key === h.key || (!S.others && soulKind(f)))) return false;
    await takeUp(h);
    return true;
  }
  async function takeUp(h) {
    if (!await choose({ key: h.key, vid: h.vid, pid: h.pid, name: h.name, collections: [], listed: false })) return;
    S.way = S.ways.find((w) => w.id === "learned") || S.way;
    await goOn(h);
  }
  async function goOn(h) {
    S.wrote = true;
    if (h.done) return go("backfail", { why: `A keyboard waits for a firmware. Soul HE takes it for your ${S.info.name}. If it is another one, unplug it.` });
    // (no Soul for it any more: what is on it is half a firmware, so its own has to go back)
    if (h.to === "cut") { await prepare(); if (S.screen === "cantfit") return go("backfail", { why: S.why }); if (S.screen !== "ready") return; }
    go(h.to, { why: "The last try was not finished." });
  }

  // Look around and show the right first screen. Never pulls the owner out of
  // a step that expects the keyboard to come and go.
  async function refresh() {
    if (page.moving?.()) return;
    const run = ++S.run;
    const list = await look(), soulIn = await soulHere();
    if (run !== S.run) return;
    S.list = list;
    if (S.others && !list.some(soulKind)) S.others = null;   // all unplugged: the next one is just a keyboard
    if (await halfWay(list)) return;
    if (soulIn && !["finder", "keys", "done", "back", "backing", "backfail", "start"].includes(S.screen)) {
      if (["writing", "proof", "reading", "nosoul"].includes(S.screen)) return;   // that step waits for it by itself
      const last = st.last();
      if (last?.vid != null) { S.key = last.key; S.facts = factsFor({ key: last.key, vid: last.vid, pid: last.pid, name: last.name }); S.info = describe(S.facts); S.ways = waysFor(S.facts); S.way = S.ways.find((w) => w.id === last.way) || null; S.learned = st.learned(S.key); }
      else { S.key = null; S.facts = null; S.way = null; S.learned = null; S.info = { name: "Your keyboard" }; }
      return go("start", { from: S.screen });
    }
    if (S.screen === "back" && S.key && list.some((f) => f.key === S.key)) return go("backdone");
    const step = STEP_OF[S.screen] ?? 1;
    if (step !== 1 && S.screen) {
      if (["finder", "keys", "done"].includes(S.screen) && !list.length) go("wait");
      return;
    }
    const rest = list.filter((f) => !soulKind(f));
    if (!rest.length) return S.screen === "wait" ? undefined : go("wait");
    if (["found", "never"].includes(S.screen) && rest.some((f) => f.key === S.key && f.two === S.facts.two)) return;
    const same = ["found", "never"].includes(S.screen) && rest.find((f) => f.key === S.key);
    if (same) return choose({ ...same, devId: S.facts.devId });
    if (rest.length === 1 && (rest[0].listed || st.learned(rest[0].key))) return choose(rest[0]);   // one we know, or learned before
    S.list = rest;
    go("pick");
  }

  //---------------------------------------------------------------- the frame
  const $ = (sel) => el.querySelector(sel);
  let tick = null, statusWatch = null, keyWatch = null;
  function stop() {
    clearInterval(tick); tick = null; statusWatch?.disconnect(); statusWatch = null;
    if (keyWatch) { removeEventListener("keydown", keyWatch, true); keyWatch = null; }
  }
  // One screen: { html, main: [label, fn, off?], more: [[label, fn]], fold, ready(box) }
  function draw(v) {
    stop(); host.restore();
    const step = STEP_OF[S.screen];
    const act = (list) => list.filter(Boolean).map(([t], i) => `<button type="button" class="ghost" data-more="${i}">${esc(t)}</button>`).join("");
    const more = (v.more || []).filter(Boolean);
    // (the way back from Settings is no failure: only "Some keys are wrong")
    if (S.screen in TELL && (S.screen !== "back" || S.why === "keys")) more.push(["Tell us how it went", tell]);
    const buttons = v.main || more.length ? `<div class="akb-do">${v.main ? `<button type="button" class="primary akb-go" ${v.main[2] ? "disabled" : ""}>${esc(v.main[0])}</button>` : ""}${act(more)}</div>` : "";
    el.innerHTML = `<div class="akb" data-screen="${S.screen}">
      <ol class="akb-steps${step && !["never", "back", "backing", "backdone", "backfail"].includes(S.screen) ? "" : " hidden"}">${STEPS.map((t, i) => `<li class="${i + 1 < step ? "akb-past" : i + 1 === step ? "akb-now" : ""}" ${i + 1 === step ? 'aria-current="step"' : ""}>${i + 1}. ${t}</li>`).join("")}</ol>
      <div class="akb-main${v.mid ? " akb-mid" : ""}">${NAMED.includes(S.screen) && S.info?.name ? `<p class="akb-who">${esc(S.info.name)}</p>` : ""}${v.html}
        <div class="akb-flash"></div>
        <div class="akb-box"></div>
        <div class="akb-say" role="status" aria-live="polite"></div>
        ${buttons}</div>
      ${v.fold || ""}</div>`;
    const go1 = $(".akb-go");
    if (v.main) go1.onclick = () => run(v.main[1]);
    el.querySelectorAll("[data-more]").forEach((b) => { b.onclick = () => run(more[+b.dataset.more][1]); });
    el.querySelectorAll("[data-way]").forEach((b) => { b.onclick = () => run(() => begin(S.ways.find((w) => w.id === b.dataset.way))); });
    v.ready?.($(".akb-box"));
    const h = $("h2");
    if (h && S.moved) { h.tabIndex = -1; h.focus({ preventScroll: true }); if (el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: "start" }); }
  }
  function tell() {
    const failed = TELL[S.screen] === "failed", said = $(".akb-say")?.textContent;
    openFeedback({ result: TELL[S.screen], keyboard: S.info?.name, usb: S.info?.usb, chip: S.learned?.chip || S.info?.chip, way: S.way?.title, step: `${STEPS[(STEP_OF[S.screen] ?? 1) - 1]} (${S.screen})`,
      error: S.screen === "back" ? "Some keys are wrong" : failed || $(".akb-say.akb-bad") ? [failed ? S.why : "", said].filter(Boolean).join(" ") : "" });
  }
  const say = (text = "", kind = "") => { const s = $(".akb-say"); if (s) { delete s.dataset.away; s.textContent = text; s.className = `akb-say${kind === "bad" ? " akb-bad" : kind === "ok" ? " akb-good" : ""}`; } };
  async function run(fn) {
    try { await fn(); } catch (e) { console.debug("[addkb]", e); say(e.message, "bad"); }
  }
  function go(screen, extra = {}) {
    S.moved = !!S.screen;
    S.screen = screen; S.canHelp = false; S.from = ""; Object.assign(S, extra);
    if (S.key && S.way && STEP_OF[screen] >= 2 && !["backdone"].includes(screen))
      st.note(S.key, { vid: S.facts?.vid ?? null, pid: S.facts?.pid ?? null, name: S.info?.name || "", devId: S.facts?.devId ?? null, way: S.way.id, screen });
    draw(SCREENS[screen]());
  }
  const badge = (w) => { const b = BADGE[w.tested]; return `<li class="akb-tag ${w.tested === "real" ? "akb-ok" : "akb-warn"}">${b.text}</li>`; };
  // The rest of the ladder, one fold
  function otherWays() {
    const rest = S.ways.filter((w) => w !== S.way && w.id !== S.way?.id);
    const one = (w) => `<div class="akb-alt"><div><b>${esc(w.title)}</b><p>${esc(w.line)}${w.refused ? ` ${esc(w.refused)}` : ""}</p></div>${w.go ? `<button type="button" class="small" data-way="${w.id}">Use this way</button>` : ""}</div>`;
    return `<details class="akb-fold"><summary>Other ways for this keyboard</summary><div class="akb-foldin">${rest.map(one).join("")}
      <div class="akb-alt"><div><b>Got a file from another owner?</b><p>If somebody shared what they learned about this keyboard, open it here. It tells Soul HE what to send to your keyboard, so only use one from a person you trust.</p></div><button type="button" class="small" data-open-learned>Open the file</button></div></div></details>`;
  }
  const wireFold = () => { const b = $("[data-open-learned]"); if (b) b.onclick = () => run(importLearned); };

  function pickFile(accept = "") {
    return new Promise((resolve) => {
      const i = document.createElement("input"); i.type = "file"; i.accept = accept;
      i.onchange = async () => { const f = i.files[0]; resolve(f ? { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) } : null); };
      i.oncancel = () => resolve(null);
      i.click();
    });
  }

  //-------------------------------------------------------------- box screens
  const CUT = "The keyboard went away before it was done. Plug it back in, then press Install Soul again. It may not type until then.";
  // Bring a brand box in; watch the page's own messages while it works
  function useBox(id, into, job) {
    const any = host.show(id, into);
    const flash = document.getElementById("flashbox");
    if (flash) host.show("flashbox", $(".akb-flash"));
    const s = document.getElementById("status");
    if (s) {
      const was = s.textContent;
      statusWatch = new MutationObserver(() => { if (s.textContent && s.textContent !== was && !s.classList.contains("gone")) { const bad = s.classList.contains("bad"); say(bad && S.screen === "install" && S.pressed && GONE.test(s.textContent) && !/Nothing was/.test(s.textContent) ? CUT : s.textContent, bad ? "bad" : s.className); S.statusOk = s.classList.contains("ok") && !!S.pressed; if (bad) s.classList.add("gone"); } });   // said here: not a second time at the bottom
      statusWatch.observe(s, { childList: true, characterData: true, subtree: true, attributes: true });
    }
    if (!any) say("This part is not on this page. Use another way.", "bad");
    return any && job;
  }
  const isFlashing = () => document.body.classList.contains("flashing");
  // The big button presses the box's own button. jobs: tried in this order
  function drive(id, jobs, labels, { onSaved, lead = {} } = {}) {
    S.pressed = null; S.statusOk = false;
    const b = $(".akb-go"), p = $(".akb-lead"), words = p?.textContent;
    let away = 0;
    const find = () => { for (const j of jobs) { const x = host.button(id, j); if (x) return [j, x]; } return [null, null]; };
    const upd = () => {
      if (!b.isConnected) return;
      if (onSaved?.()) return;
      const [job, x] = find();
      b.disabled = !job || isFlashing();
      // The maker has no file to save: the box's button asks for one instead
      const as = job === "save" && /Choose|I have/.test(x.textContent) ? "file" : job;
      if (job && b.textContent !== labels[as]) b.textContent = labels[as];
      if (p && job) { const t = lead[as] || words; if (p.textContent !== t) p.textContent = t; }
      gone(!job && !isFlashing());
      const d = $(".akb-details");
      if (d && !job && !isFlashing() && !S.opened && S.waited++ > 6) { d.open = true; S.opened = true; }
    };
    // Nothing to press because the keyboard is not there: say so, and take it back when it is
    async function gone(maybe) {
      const out = maybe && !(await here(S.key)) && !(await soulHere());
      away = out ? away + 1 : 0;
      const s = $(".akb-say");
      if (away === 2 && s && !s.textContent) { say(`The ${S.info.name} is not plugged in. Plug it back in to go on.`); s.dataset.away = 1; }
      else if (!away && s?.dataset.away) say("");
    }
    S.waited = 0; S.opened = false;
    b.onclick = () => { const [job, x] = find(); if (x) { S.pressed = job; S.statusOk = false; say(""); x.click(); setTimeout(upd, 50); } };
    upd(); tick = setInterval(upd, ms.tick);
  }
  const details = () => `<details class="akb-details"><summary>Details</summary><div class="akb-in"></div></details>`;
  const steps = (l) => l?.length ? `<ol class="akb-num">${l.map((t) => `<li>${esc(t)}</li>`).join("")}</ol>` : "";
  // A learned copy counts only when its bytes still match the fingerprint
  const saved = async () => {
    const c = savedCopy(ls, { ...S.facts, box: S.way?.box });
    if (!c) return null;
    if (c.from === "learned" && !(await st.stock(S.key))) return null;
    return c;
  };

  //------------------------------------------------------------------ screens
  const notNow = () => (S.others ? ["Not now", leave] : null);
  // The same model twice: nothing here could tell which one is meant
  const twoLine = () => (S.facts?.two ? `<p class="akb-two">It looks like two of these are plugged in. Unplug the other one first.</p>` : "");
  // One USB number for many models: only the keyboard itself can say which
  const askFirst = () => S.way?.box === "devs" && S.facts?.vid !== 0x373b && S.facts?.devId == null;
  const SCREENS = {
    wait: () => {
      if (S.others) return { mid: true, html: `${board("65")}<div><h2>Plug in the other keyboard</h2><p>Use its cable. The one you have now can stay plugged in.</p></div>${desktop ? `<span class="akb-wait">Watching for it</span>` : ""}`,
        main: desktop ? null : ["Choose your keyboard", askBrowser], more: [notNow()] };
      const last = st.last();
      const carry = last?.name && last.screen !== "done" ? `Plug the ${last.name} back in to carry on.` : "Use the cable, not wireless. Soul HE finds it by itself.";
      return { mid: true, html: `${board("65")}<div><h2>Plug in your keyboard</h2><p>${esc(carry)}</p></div>${desktop ? `<span class="akb-wait">Watching for your keyboard</span>` : ""}`,
        main: desktop ? null : ["Choose your keyboard", askBrowser] };
    },
    pick: () => ({
      html: `<div><h2>${S.list.length > 1 ? "Which one is your keyboard?" : "Is this your keyboard?"}</h2><p>${S.list.some((f) => f.listed) ? "More than one is plugged in." : "Soul HE has not seen it before. That is fine, pick it to go on."}</p></div>
        <div class="akb-list">${S.list.map((f, i) => `<button type="button" data-pick="${i}"><span>${esc(describe(f).name)}</span><small>USB ${f.key.replace("-", ":")}</small></button>`).join("")}</div>`,
      more: [desktop ? null : ["It's not in the list", askBrowser], ["Which keyboards work?", openCheck], notNow()],
      ready() { el.querySelectorAll("[data-pick]").forEach((b) => { b.onclick = () => run(() => choose(S.list[+b.dataset.pick])); }); },
    }),
    found: () => {
      const w = S.way, i = S.info;
      const chips = [i.chip && `Chip: ${esc(i.chip)}`, `USB ${i.usb}`, S.facts.copy && "Stock firmware saved"].filter(Boolean);
      return {
        html: `<div class="akb-pair"><div><h2>${esc(i.name)}</h2><p>${askFirst() ? "Many models share this USB number. Soul HE asks it which model it is." : i.updating ? "It is waiting for a firmware. It does not type until it gets one." : esc(i.line)}</p><ul class="akb-tags">${chips.map((t) => `<li class="akb-tag">${t}</li>`).join("")}</ul></div>${board(shapeOf(i.name))}</div>
          ${twoLine()}<div class="akb-way"><h3>${esc(w.title)}</h3><p>${esc(w.line)} ${w.installs === false || w.kind === "settings" || w.box === "sonix" ? "" : "Soul takes the place of the maker's firmware and app. "}${BACK[w.back]}</p>
            <ul class="akb-tags">${badge(w)}<li class="akb-tag">${w.caseOpen ? "Case opened once" : "Case stays shut"}</li></ul>
            <p class="akb-small">${BADGE[w.tested].why}${w.needs.length > 1 ? ` You need: ${w.needs.filter((n) => n !== "tick" && n !== "case").map((n) => NEED[n].replace(/^(The|A)/, (m) => m.toLowerCase())).join(", ")}.` : ""}</p></div>`,
        main: [S.began ? "Carry on" : "Start", () => begin(w)], more: [notNow()], fold: otherWays(),
        ready() {
          wireFold();
          const tags = $(".akb-pair .akb-tags");
          loadTried().then((list) => { const t = triedFor(list, i.name); if (t && tags?.isConnected) tags.insertAdjacentHTML("beforeend", `<li class="akb-tag akb-tried">${esc(triedLine(t))}</li>`); });
        },
      };
    },
    never: () => {
      const w = S.ways.find((x) => x.id === "never") || S.way, set = S.ways.find((x) => x.kind === "settings" && x.go);
      return {
        html: `<div class="akb-pair"><div><h2>${esc(S.info.name)}</h2><p><b>${esc(w.title)}.</b> ${esc(w.line)}</p></div>${board(shapeOf(S.info.name))}</div>
          ${twoLine()}${set ? `<div class="akb-way"><h3>${esc(set.title)}</h3><p>${esc(set.line)}</p></div>` : `<p>Its maker's app keeps working as before. Soul HE changed nothing.</p>`}`,
        main: set ? ["Change its settings", () => begin(set)] : null, more: [["Which keyboards work?", openCheck], notNow()],
      };
    },

    settings: () => ({
      html: `<div><h2>Change its settings</h2><p>The maker's firmware stays on. Nothing is installed.</p></div>`,
      more: [["Back", home]], ready(box) { useBox(S.way.box, box); },
    }),

    // Step 2 and 3 with a brand box
    save: () => {
      const b = BOXES[S.way.box] || {}, driven = !!b.drive;
      return {
        html: `<div><h2>Save the way back</h2><p class="akb-lead">${driven ? "Soul HE keeps your keyboard's own firmware on this PC, so you can put it back later." : "Follow the card below up to where your stock firmware is saved. Then go on to install."}</p></div>${steps(b.how)}${b.wait ? `<span class="akb-wait">${b.wait}</span>` : ""}${driven ? details() : ""}`,
        main: driven ? ["Save my stock firmware", null, true] : null,
        more: [driven ? null : ["It is saved, go on", () => go("install")], ["Back", home]],
        ready(box) {
          useBox(S.way.box, driven ? $(".akb-in") : box);
          page.scan?.();
          const next = async () => {
            if (S.screen !== "save" || !(await saved()) || S.screen !== "save") return false;
            go("install");
            return true;
          };
          if (!driven) { if (!S.stay) saved().then((c) => { if (c) next(); }); tick = setInterval(next, ms.tick); return; }
          // drive() needs a yes or no now. The copy check finishes later, so the button stays usable until then.
          let looking = false, held = false;
          drive(S.way.box, ["ask", "save"], { ask: "Check which model it is", save: "Save my stock firmware", file: "Choose the stock firmware file" }, {
            lead: { ask: "Soul HE has to know which model it is first. It only asks, nothing is changed.", file: "Pick the maker's firmware file for this keyboard. Soul HE keeps it, so you can put it back later." }, onSaved() {
            if (held) return true;
            if (!looking) {
              looking = true;
              next().then((yes) => { looking = false; held = yes; }).catch(() => { looking = false; });
            }
            if (held) return true;
            // Nothing to save here first (it is part of the install), or just saved to the Documents folder
            const quiet = !isFlashing() && !host.button(S.way.box, "ask");
            if (quiet && host.button(S.way.box, "install") && (!host.button(S.way.box, "save") || (S.pressed === "save" && S.statusOk))) { go("install"); return true; }
            return false;
          } });
        },
      };
    },
    install: () => {
      const b = BOXES[S.way.box] || {}, driven = !!b.drive;
      return {
        html: `<div><h2>Put Soul on it</h2><p>${driven ? "This takes about a minute. Leave the cable in until it says it is done." : "Press Install in the card below. Leave the cable in until it says it is done."}</p></div>
          <ul class="akb-tags">${badge(S.way)}</ul><p class="akb-small">${S.way.installs === false ? "" : `${BADGE[S.way.tested].why} ${BACK[S.way.back]}`}</p>${driven ? details() : ""}`,
        main: driven ? ["Install Soul", null, true] : null,
        more: [["Back", () => go("save", { stay: true })]],
        ready(box) {
          useBox(S.way.box, driven ? $(".akb-in") : box);
          page.scan?.();
          if (driven) drive(S.way.box, ["install"], { install: "Install Soul" });
        },
      };
    },

    // Step 2, watching the maker's updater
    record: () => ({
      html: `<div><h2>Watch the maker's updater once</h2></div>`,
      more: [S.noRecorder ? ["I already have a recording", openTrace] : null, ["Pick another way", home]],   // the recorder has its own words and buttons
      ready(box) {
        run(async () => {
          const spot = document.createElement("div"); spot.className = "akb-rec"; box.append(spot);
          let m;
          try { m = await eng.part("record"); }
          catch (e) { if (!(e instanceof Missing)) throw e; if (!S.noRecorder) return go("record", { noRecorder: true }); say(`${e.message} You can still open a recording you already have.`, "bad"); return; }
          if (spot.isConnected) m.mountRecorder(spot, { vid: S.facts.vid, pid: S.facts.pid, onTrace: (t, i) => (i?.update === false ? undefined : run(() => read(t, i?.files))) });   // it says itself when no update went by
        });
      },
    }),
    reading: () => ({ html: `<div><h2>Reading the recording</h2><p>Soul HE works out how the updater talks to your keyboard. It only trusts itself if it can rebuild every single message.</p></div><span class="akb-wait">Working on it</span>` }),
    refused: () => ({
      html: `<div><h2>That recording was not enough</h2><p>${esc(S.why)}</p></div><p>Nothing was changed on your keyboard.</p>`,
      main: ["Record again", () => go("record")], more: [S.canHelp ? ["Add the maker's firmware file", async () => { const f = await pickFile(".bin,.hex,.img,.fw,.dfu"); if (f) await read(S.trace, [f]); }] : null, ["Open another recording", openTrace], ["Back", home]], fold: otherWays(), ready: wireFold,
    }),
    needstock: () => ({
      html: `<div><h2>Bring the maker's firmware</h2><p>Somebody already learned how this keyboard updates. To keep your way back, Soul HE needs the maker's firmware file for it. It checks that the file is the right one.</p></div>
        <details class="akb-details"><summary>Where do I get that file?</summary><div class="akb-in"></div></details>`,
      main: ["Choose the firmware file", chooseStock], more: [["Make a recording instead", () => go("record")], ["Back", home]],
      ready() { if (!useBox("getstock", $(".akb-in"), true)) { say(""); $(".akb-in").innerHTML = "<p>The maker's download page usually has it, or a recording of their updater holds it.</p>"; } },
    }),
    learned: () => ({
      html: `<div><h2>Put your own firmware back first</h2><p>Soul HE worked out how this keyboard updates${S.packets ? ` and rebuilt all <b>${S.packets.toLocaleString("en")}</b> messages` : ""}. Before Soul goes on, it proves that by putting your own stock firmware back on.</p></div>
        <div class="akb-way"><h3>Your stock firmware is saved</h3><p>${S.where ? `A copy is in ${esc(S.where)}.` : "It is kept in this program on this PC."} Your keyboard stops typing for up to a minute.</p></div>`,
      main: ["Put my firmware back", proof], more: [["Back", home]],
    }),
    proof: () => progress("Putting your own firmware back", "Leave the cable in. Your keyboard comes back by itself."),
    proofgood: () => ({
      html: `<div><h2>It works</h2><p>Your own firmware went on and the keyboard came back. So the way back is real.</p></div><p>Type a few letters on it now. If they come out right, go on.</p>`,
      main: ["It types, go on", () => prepare()], more: [["It doesn't type", () => go("prooffail", { why: "The keyboard came back but does not type." })]],
    }),
    prooffail: () => ({
      html: `<div><h2>Your keyboard did not come back right</h2><p>${esc(S.why)}</p></div>
        ${S.wrote ? `<ol class="akb-num"><li>Unplug it, wait five seconds, plug it back in.</li><li>If it still does not work, press Try again.</li><li>The maker's own updater can also finish it. It waits for that.</li></ol>` : "<p>Nothing was written, so your keyboard is as it was.</p>"}
        <p>Soul will not go on this way until this step works.</p>`,
      main: ["Try again", () => proof(S.wrote || !!half())], more: [["Back", home]], fold: otherWays(), ready: wireFold,
    }),

    // Step 3, watching the maker's updater
    ready: () => ({
      html: `<div><h2>Ready to install Soul</h2><p>Soul is made for the chip in your keyboard, and your stock firmware just proved the way back. This takes about a minute.</p></div>
        <ul class="akb-tags">${badge(S.way)}</ul><p class="akb-small">${BADGE.pretend.why}</p>
        ${S.soul.small ? `<p class="akb-small" id="akb-smallsoul">${esc(S.soul.notes?.find((n) => /small Soul/.test(n)) || "")}</p>` : ""}
        ${S.soul.back ? `<p class="akb-small">${BACK.saved}</p>` : ""}
        ${needsTick() ? `<label class="akb-tick"><input type="checkbox" id="akb-oneway"><span>${S.soul.back
          ? "I know this can go wrong. Soul HE worked out the chip from the firmware. If that is wrong, the keyboard stays off until its case is opened."
          : "I know this is one way. Soul HE could not find how this keyboard goes back into its maker's updater. To put the stock firmware back later, the case may have to be opened."}</span></label>` : ""}`,
      main: ["Install Soul", () => install(), needsTick()], more: [["Back", home]],
      ready() { const t = $("#akb-oneway"); if (t) t.onchange = () => { $(".akb-go").disabled = !t.checked; }; },
    }),
    cantfit: () => ({
      html: `<div><h2>Soul does not fit this keyboard yet</h2><p>${esc(S.why)}</p></div><p>Your stock firmware is on it and works as before.</p>`,
      fold: otherWays(), more: [["Back", home]], ready: wireFold,
    }),
    writing: () => progress("Installing Soul", "Leave the cable in until it says it is done."),
    cut: () => ({
      html: `<div><h2>The keyboard went away in the middle</h2><p>${esc(S.why)}</p></div><ol class="akb-num"><li>Plug it back in. It waits for a firmware, so it does not type yet.</li><li>Press Finish the install.</li></ol>
        <p>The part of the chip that takes updates was not touched.</p>`,
      main: ["Finish the install", () => install(true)], more: [["Put my stock firmware back", () => backLearned("updater")]],
    }),
    nosoul: () => ({
      html: `<div><h2>Soul did not start</h2><p>Soul was written, but the keyboard has not come back yet. Unplug it, wait five seconds, plug it back in.</p></div><span class="akb-wait">Watching for it</span>`,
      main: ["Put my stock firmware back", () => backLearned("updater")], more: [["Try the install again", () => install(true)]],
      ready() { tick = setInterval(async () => { if (S.screen === "nosoul" && await soulHere()) { whole(); S.fresh = true; go("start"); } }, ms.tick); },
    }),

    // Step 4
    start: () => ({
      html: `<div><h2>Soul is on your keyboard</h2><p>One moment, it is starting.</p></div><span class="akb-wait">Connecting</span>`,
      ready() {
        const t0 = Date.now();
        let same = 0, last;
        page.scan?.();
        tick = setInterval(async () => {
          const s = soulState();
          same = s && s.setUp === last ? same + 1 : 0; last = s?.setUp;
          if (same >= 2) {   // the page may still be connecting: only a steady answer counts
            clearInterval(tick);
            const other = await another();
            if (S.screen !== "start") return;
            if (other) return notThisOne();
            // (its write was not finished as far as we knew, and yet Soul runs: it is on)
            if (half()) { whole({ to: "cut" }); S.fresh = true; }
            remember(); go(s.setUp ? "keys" : "finder");
          } else if (Date.now() - t0 > ms.attach) go(finderBox() || page.soul?.() ? "finder" : "keys");
        }, ms.tick / 2);
      },
    }),
    finder: () => {
      const map = S.learned?.wiring && page.link;
      return {
        html: `<div><h2>Show Soul your keys</h2><p>${map ? "Another owner already found where the keys of this keyboard are. Use their key map, then check it." : "Soul does not know yet which key sits where. Press each key it asks for. It takes about two minutes."}</p></div>`,
        main: map ? ["Use the shared key map", useWiring] : null,
        more: [["Put my stock firmware back", () => goBack()]],
        ready(box) {
          useBox("finder", box);
          let seen = false, same = 0;
          tick = setInterval(async () => {
            const open = finderOpen();
            seen ||= open;
            same = soulState()?.setUp && !page.moving?.() ? same + 1 : 0;
            // (soul() is empty while the keyboard restarts: that is not "keys set up")
            if (same >= 3 || (seen && !open && !isFlashing() && !page.moving?.() && page.soul == null && await soulHere())) go("keys");
          }, ms.tick);
        },
      };
    },
    keys: () => {
      const known = pictured(), shape = known || shapeOf(S.info?.name);
      S.hits = new Set();
      return {
        html: `<div><h2>Press every key once</h2><p>Each key turns green when it works. ${known ? "Fn never shows up here." : "Fn never shows up here, and keys your keyboard does not have stay dark."} No mouse? Press Tab a second time.</p></div>${board(shape, { labels: true })}<p><b class="akb-count">0 keys seen</b></p>`,
        main: ["All my keys work", () => go("done")], more: [["Some keys are wrong", () => go("back", { why: "keys" })]],
        ready() {
          keyWatch = (e) => {
            const h = keyCodeOf(e.code); if (h == null || !el.offsetParent) return;   // only while the step is on screen
            if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || "") && e.target.type !== "checkbox") return;
            // (seen already: Tab goes to the buttons, Enter and Space press them)
            if (S.hits.has(h) && !e.repeat && (e.code === "Tab" || (/^(Enter|NumpadEnter|Space)$/.test(e.code) && e.target?.closest?.("button, summary")))) return;
            e.preventDefault(); S.hits.add(h);
            for (const c of sameKey(h)) el.querySelectorAll(`[data-code="${c}"]`).forEach((k) => k.classList.add("akb-hit"));
            $(".akb-count").textContent = `${S.hits.size} ${S.hits.size === 1 ? "key" : "keys"} seen, ${known ? "of" : "about"} ${countable(shape)}${known ? "" : " to go through"}`;
          };
          addEventListener("keydown", keyWatch, true);
          // Not set up after all: its keys have to be found first
          let no = 0;
          tick = setInterval(() => { no = soulState()?.setUp === false && !page.moving?.() ? no + 1 : 0; if (no >= 2 && S.screen === "keys") go("finder"); }, ms.tick);
        },
      };
    },
    done: () => ({
      mid: true, html: `${board(pictured() || shapeOf(S.info?.name)).replace("akb-kb", "akb-kb akb-lit")}<div><h2>Your keyboard is ready</h2><p>Soul is on it and your keys work.</p></div>`,
      main: page.done ? ["Set up my keys", () => { S.others = null; page.done(); }] : null,
      more: [S.learned?.template && S.learned.from !== "file" ? ["Share what I learned", share] : null, ["Put my stock firmware back", () => goBack()]],
    }),
    back: () => {
      const learnt = S.way?.kind === "learn", id = learnt ? null : S.way?.caseOpen || !BOXES[S.way?.box]?.drive ? S.way?.box || "soul" : S.way.box;
      const b = id ? BOXES[id] : null;
      const again = S.why === "keys", finds = again && page.findAgain && soulState()?.finds !== false;   // (keys built into its Soul: there is nothing to search)
      return {
        html: `<div><h2>${again ? "Some keys are wrong" : "Put the stock firmware back"}</h2><p>${finds ? "Run the key search again to find them, or go back to the maker's firmware." : again ? "Keep Soul and try Recalibrate first (Test, then Check keys). Still wrong? Go back to the maker's firmware." : learnt ? "Soul comes off and the firmware you saved goes back on. Your keyboard stops typing for up to a minute." : "Soul comes off and the maker's firmware goes back on, the same way it went off."}</p></div>${b?.drive ? details() : ""}`,
        main: learnt ? ["Put my stock firmware back", () => backLearned("soul")] : b?.drive ? ["Put my stock firmware back", null, true] : null,
        more: [finds ? ["Find my keys again", async () => { await page.findAgain(); go("finder"); }] : null, ["Keep Soul", () => go("keys")]],
        ready(box) {
          if (learnt) return;
          useBox(id, b?.drive ? $(".akb-in") : box);
          page.scan?.();
          if (b?.drive) drive(id, ["back"], { back: "Put my stock firmware back" });
        },
      };
    },
    backing: () => progress("Putting your stock firmware back", "Leave the cable in. Your keyboard comes back by itself."),
    backdone: () => ({ mid: true, html: `${board(shapeOf(S.info?.name))}<div><h2>Your stock firmware is back</h2><p>The keyboard is as the maker made it. The saved copy stays on this PC.</p></div>`, main: ["Done", async () => { st.forget(S.key); S.began = null; S.screen = ""; await refresh(); }] }),
    backfail: () => ({
      html: `<div><h2>The stock firmware is not back yet</h2><p>${esc(S.why)}</p></div><ol class="akb-num"><li>Unplug it, wait five seconds, plug it back in.</li><li>Press Try again. The maker's own updater can finish it too.</li></ol>`,
      main: ["Try again", async () => backLearned((await soulHere()) ? "soul" : "updater")],
    }),
  };
  // The real keyboard, once Soul on it says where its keys are. Only then: a guess stays a guess
  function pictured() { try { const p = soulState()?.setUp && page.picture?.(); return p ? keysOf(p) : null; } catch { return null; } }
  function progress(title, line) {
    return { html: `<div><h2>${title}</h2><p>${line}</p></div><div class="akb-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100"><i></i></div><p class="akb-small akb-now2">Starting</p>` };
  }
  function bar(f, text) {
    const i = $(".akb-bar i"); if (!i) return;
    i.style.transform = `scaleX(${Math.max(0, Math.min(1, f || 0))})`;
    $(".akb-bar").setAttribute("aria-valuenow", Math.round((f || 0) * 100));
    $(".akb-now2").textContent = `${text || "Writing"}${f > 0 && f < 1 ? `, ${Math.round(f * 100)}%` : ""}`;
  }

  //------------------------------------------------------------------ actions
  async function askBrowser() {
    // Every keyboard, not only the ones we know: the owner picks it in the browser's list
    try { await hid.requestDevice({ filters: [] }); }
    catch { try { await hid.requestDevice({ filters: KNOWN_VIDS.map((vendorId) => ({ vendorId })) }); } catch { /* closed */ } }
    await refresh();
  }
  async function home() { S.screen = ""; S.stay = false; const list = await look(); S.list = list; const f = list.find((x) => x.key === S.key); if (f) await choose(f); else await refresh(); }

  // Start a way, or carry on with it from what is already done
  async function begin(w) {
    S.way = w; S.stay = false;
    if (w.kind === "settings") return go("settings");
    if (w.kind !== "learn") return go((await saved()) ? "install" : "save");
    const l = S.learned = st.learned(S.key), was = (l?.usbName || l?.template?.enter?.from?.name)?.trim(), now = S.facts.name?.trim(), to = l?.template?.device;
    if (half() && !l.template.enter?.sameId && await here(keyOf(to.vid, to.pid))) return goOn(half());   // it waits for a firmware, whatever else is plugged in
    if (was && now && was.toLowerCase() !== now.toLowerCase() && !l.template.enter?.sameId) {
      go("record");   // another model with the same USB number: nothing learned or saved for the other one counts here
      return say(`Soul HE knows a "${was}" with this USB number, and this one is a "${now}". It learns this one by itself, to be safe.`);
    }
    if (!l?.template) return S.facts.trace ? read(S.facts.trace) : go("record");
    const s = await st.stock(S.key);
    if (!s) return go("needstock");
    S.where = s.where; S.packets = l.packets || 0;
    if (half() && l.template.enter?.sameId) return goOn(half());   // USB does not say that it waits for a firmware
    return l.proven ? prepare() : go("learned");
  }

  async function openTrace() {
    const f = await pickFile(".json,.pcapng,.pcap,.cap");
    if (f) await read(f.bytes);
  }
  // files: firmware files that went by while it recorded, or the owner's own
  async function read(trace, files = []) {
    go("reading"); S.trace = null;
    await sleep(30);   // let the screen show before the work starts
    let r;
    try {
      const m = await eng.part("learn");
      const t = await m.readTrace(trace);
      if (S.facts.vid != null && t?.devices?.length && !t.devices.some((d) => d.vid === S.facts.vid && d.pid === S.facts.pid))
        throw new Error("That recording is of another keyboard.");
      S.trace = t;
      r = await m.learn(t, {});
      // The maker's file helps where the recording alone was not enough
      for (const f of files || []) if (!r?.ok && f?.bytes?.length) { const again = await m.learn(t, { stock: new Uint8Array(f.bytes) }); if (again?.ok) r = again; }
    } catch (e) { r = { ok: false, why: e.message }; }
    if (!r?.ok || !r.template) {
      const why = r?.why || "Soul HE could not make sense of it.";
      S.learnResult = { key: S.key, ok: false, why }; rethink();
      return go("refused", { why, canHelp: !!S.trace && !/^(encrypted|signed|no-update|layout|damaged)$/.test(r?.code || "") });
    }
    // It must explain everything it saw, or it is not believed
    if (!(r.proof?.packets > 0) || r.proof.explained !== r.proof.packets)
      return go("refused", { why: "Soul HE could not rebuild every message in it, so it does not trust what it learned." });
    const no = await strange(r);
    if (no) { S.learnResult = { key: S.key, ok: false, why: no }; rethink(); return go("refused", { why: no }); }
    if (!r.stock?.bytes?.length) return go("refused", { why: "The recording does not hold the whole firmware. Let the maker's updater run to the end, even if the keyboard is already up to date." });
    // Where in the chip it belongs: the program itself knows it better than the messages, which may count from zero
    const name = S.info.name, base = ([r.template.image?.info?.base, r.stock.base].find((b) => b >= 0x08000000) ?? r.stock.base ?? 0) >>> 0;
    const kept = await st.keepStock(S.key, r.stock.bytes, { base, name }, desktop).catch((e) => ({ error: e.message }));
    if (kept.error) return go("refused", { why: kept.error });
    S.learned = { template: r.template, chip: chipFor(r), name, usbName: S.facts.name || "", from: "recording", proven: false, packets: r.proof.packets, stock: { sha256: kept.sha256, size: r.stock.bytes.length, base }, wiring: null };
    if (!st.keepLearned(S.key, S.learned)) return go("refused", { why: "This PC's storage is full, so what was learned could not be kept. Nothing was changed on the keyboard." });
    // Next to the stock firmware in Documents too: the copy alone does not say how it goes back on
    try { await desktop?.saveSettings?.(kept.file.replace(/-stock\.bin$/, "-learned.json"), exportLearned({ vid: S.facts.vid, pid: S.facts.pid, name, chip: S.learned.chip, template: await eng.shareFor(r.template), stock: { ...S.learned.stock, bytes: r.stock.bytes }, wiring: null })); } catch (e) { console.debug("[addkb]", e); }
    S.learnResult = null; rethink();
    S.way = S.ways.find((w) => w.id === "learned") || S.way;
    go("learned", { where: kept.where, packets: r.proof.packets });
  }
  // Is what was learned about the keyboard in front of us? More than one may be in a recording
  async function strange({ template: t, noEnter }) {
    const from = t.enter?.from, to = t.device, mine = (x) => x && x.vid === S.facts.vid && x.pid === S.facts.pid;
    if (S.facts.vid == null || (!from && !to)) return "";
    if (noEnter || (!mine(from) && !mine(to))) return from ? "The update in this recording went to another keyboard. Unplug every other keyboard, then record again."
      : "The recording does not show how your keyboard gets into its update mode, or the update went to another one. Unplug every other keyboard. Start recording while yours still types, then update it.";
    const was = (mine(from) ? from.name : "")?.trim(), low = (n) => String(n || "").trim().toLowerCase();
    // (the one that is plugged in now, not the one that was there when this page opened)
    const on = (await hidList()).filter((d) => keyOf(d.vendorId, d.productId) === S.key && d.productName?.trim());
    const now = (on.find((d) => low(d.productName) === low(S.facts.name)) || on[0])?.productName.trim() || S.facts.name?.trim();
    return was && now && low(was) !== low(now) ? `That recording is of a "${was}", and this keyboard is a "${now}". Record this one's own update.` : "";
  }
  // The page's word on the Soul keyboard; an open key finder always means "not set up yet"
  function finderBox() { return document.getElementById("finderbox"); }
  function finderOpen() { const f = finderBox(); return !!(f && !f.classList.contains("hidden") && f.childElementCount); }
  function soulState() { const s = page.soul?.(); return finderOpen() ? { setUp: false } : s || null; }
  // Which chip: what was learned says, then the firmware itself, then our list. Never a guess.
  function chipFor(r) {
    const said = typeof r.chip === "string" ? r.chip : r.chip?.id || r.chips?.[0]?.id || (typeof r.chips?.[0] === "string" ? r.chips[0] : "");
    if (said) return said;
    const f = fingerprint(r.stock.bytes);
    // (an Artery F405 image reads "most likely": high confidence there rests on its own flash registers)
    const read = f.confidence === "high" && f.family === "stf4" && f.vendor === "Artery" ? "at32f405" : f.confidence === "high" ? partOf(f.familyText) : "";
    return read || partOf(identify(S.facts.vid, S.facts.pid)?.chip);
  }
  // Is it said by our own list ("sure"), only worked out ("read"), or does the firmware look like another chip ("wrong")?
  function chipCheck(chip, bytes) {
    if (partOf(identify(S.facts.vid, S.facts.pid)?.chip) === chip) return "sure";
    const f = fingerprint(bytes);
    if (f.confidence === "high" && /^at32f40[25]/i.test(chip) && (f.family !== "stf4" || (f.vendor && f.vendor !== "Artery"))) return "wrong";
    return "read";
  }
  async function chooseStock() {
    const f = await pickFile();
    if (!f) return;
    const c = await eng.checkStock(S.learned, f.bytes);
    if (!c.ok) return say(c.why, "bad");
    const kept = await st.keepStock(S.key, c.bytes, { base: S.learned.stock.base, name: S.info.name }, desktop);
    go("learned", { where: kept.where, packets: 0 });
  }
  async function importLearned() {
    const f = await pickFile(".json,.soullearn");
    if (!f) return;
    const r = readLearned(f.bytes.length > 300000 ? "" : new TextDecoder().decode(f.bytes), S.facts);
    if (!r.ok) return say(r.why, "bad");
    const d = r.data, w = d.wiring, v = await eng.vet?.(d.template);
    if (v && !v.ok) return say(v.why, "bad");
    S.learned = { template: d.template, chip: d.chip, name: d.name, from: "file", proven: false, packets: 0, stock: d.stock,
      wiring: w ? { block: [...w.block], wire: w.wire ? [...w.wire] : null } : null };
    if (!st.keepLearned(S.key, S.learned)) return say("This PC's storage is full, so the file was not kept.", "bad");
    rethink();
    await begin(S.ways.find((x) => x.id === "learned"));
  }

  // Right before anything is written: is the right keyboard there, is its stock copy still good?
  async function check(updater = false) {
    const s = await st.stock(S.key);
    if (!s) throw new Error("The saved stock firmware is gone or damaged, so nothing was written. Make a new recording first.");
    if (!updater && !(await here(S.key))) {
      const other = (await look()).find((f) => f.key !== S.key);
      throw new Error(other ? `That is a different keyboard (${describe(other).name}). Unplug it and plug in the ${S.info.name}.` : `The ${S.info.name} is not plugged in. Plug it in and try again.`);
    }
    return s;
  }
  // to: where to go on when this breaks off
  async function write(bytes, from, doing, to) {
    S.wrote = false;
    const was = st.get(HALF()), broke = !!half();
    // (another model may use the same updater, and still wait there itself: that is not forgotten)
    const other = was?.key === S.key ? was.other : was && !was.done ? was : null;
    st.set(HALF(), { key: S.key, vid: S.facts.vid, pid: S.facts.pid, name: S.info.name, to, ...(other && { other }) });
    try {
      await eng.write({ template: S.learned.template, bytes, vid: S.facts.vid, pid: S.facts.pid, from, half: broke, other: S.learned.from === "file",
        onProgress: (f) => { if (f > 0) S.wrote = true; bar(f, doing); }, log: (t) => console.debug("[addkb]", t) });
      S.wrote = true;
    } catch (e) {
      if (e.written) S.wrote = true;
      e.touched = S.wrote || !!e.entered;
      if (!e.touched) { if (was) st.set(HALF(), was); else st.del(HALF()); }
      throw e;
    }
  }
  // (kept as done: one that waits there later is still known by its updater's USB number)
  const whole = (more) => { const h = st.get(HALF()); if (h) st.set(HALF(), h.other || { ...h, ...more, done: true }); };
  // How to get at a keyboard whose write broke off: it waits, or it still runs what it had
  async function where() {
    const t = S.learned.template, apart = !t.enter?.sameId;
    if (apart && t.device?.vid != null && await here(keyOf(t.device.vid, t.device.pid)) && !(await here(S.key))) return "updater";
    return await here(S.key) ? "stock" : await soulHere() && !(await another()) ? "soul" : "updater";
  }
  // Is it back with the maker's firmware? Where its update mode has the same USB number, the parts it has tell
  async function isBack() {
    const e = S.learned.template.enter, uses = (c) => (c || []).map((x) => `${x.usagePage}:${x.usage}`).sort().join();
    if (!e?.sameId || uses(e.from.collections) === uses(e.to.collections)) return here(S.key);
    const now = (await hidList()).filter((d) => keyOf(d.vendorId, d.productId) === S.key);
    return now.length > 0 && !now.some((d) => uses(d.collections) === uses(e.to.collections));
  }

  // The proof: the owner's own firmware, written by Soul HE, comes back alive
  async function proof(again = false) {
    again = again === true || !!half();   // it may wait for a firmware already
    const s = await check(again);
    go("proof");
    try { await write(s.bytes, again ? await where() : "stock", "Writing your firmware", "prooffail"); }
    catch (e) { return go("prooffail", { why: e.message }); }
    bar(1, "Waiting for the keyboard to come back");
    await sleep(ms.settle);
    if (!(await waitFor(isBack, ms.back))) return go("prooffail", { why: "It did not show up again after its firmware was written." });
    if (!(await answers())) return go("prooffail", { why: "It is back on USB but does not answer." });
    whole(); S.learned.proven = true; st.keepLearned(S.key, S.learned);
    go("proofgood");
  }
  async function answers() {
    for (let i = 0; i < 8; i++) {
      for (const d of (await hidList()).filter((x) => keyOf(x.vendorId, x.productId) === S.key)) {
        try { if (!d.opened) { await d.open(); await d.close(); } return true; } catch { /* the next channel, or a moment later */ }
      }
      if (!hid || (await usbList()).some((d) => keyOf(d.vendorId, d.productId) === S.key)) return true;
      await sleep(ms.poll);
    }
    return false;
  }

  async function prepare() {
    const s = await st.stock(S.key);
    if (!s) return go("needstock");
    if (!S.learned.proven) return go("learned", { where: s.where });
    if (!S.learned.chip) return go("cantfit", { why: "Soul HE can't tell which chip is inside, and it never guesses." });
    const sure = chipCheck(S.learned.chip, s.bytes);
    if (sure === "wrong") return go("cantfit", { why: "Your firmware looks like it is for another chip than the one that was learned." });
    let r;
    try { r = await eng.soulFor({ chip: S.learned.chip, stock: s, template: S.learned.template }); } catch (e) { r = { ok: false, why: e.message }; }
    if (!r.ok) return go("cantfit", { why: r.why });
    go("ready", { soul: { ...r, sure: sure === "sure" } });
  }
  // The owner has to agree first when the way back, or the chip, is not certain
  const needsTick = () => !S.soul.back || !S.soul.sure;
  async function install(again = false) {
    if (!S.learned?.proven || !S.soul?.ok) return prepare();
    if (needsTick() && !again && !$("#akb-oneway")?.checked) return;
    await check(again === true);
    go("writing");
    try { await write(S.soul.bytes, again === true ? await where() : "stock", "Writing Soul", "cut"); }
    catch (e) {
      if (e.touched || again === true) return go("cut", { why: e.message });
      go("ready");
      return say(/Nothing was written/.test(e.message) ? e.message : `${e.message} Nothing was written.`, "bad");
    }
    bar(1, "Waiting for Soul to start");
    if (!(await waitFor(soulHere, ms.soul))) return go("nosoul");
    whole(); S.fresh = true;   // the Soul keyboard that shows up now is this one
    if (S.others) await page.connectSoul?.(await newSoul());   // the page still shows the other one
    go("start");
    if (!S.others) page.connectSoul?.();
  }
  // The chip's own number: Soul keyboards all look the same on USB
  async function serial() { try { return cleanSerial(await page.link?.()?.serial?.()); } catch { return ""; } }
  async function remember() {
    if (!S.fresh || !S.learned) return;
    S.fresh = false;
    const l = S.learned, key = S.key, id = await serial();
    if (id) { l.soul = id; st.keepLearned(key, l); }
  }
  // Is the Soul keyboard on the page another one than the one we work on? The
  // chip's own number says so. Before that is known: one that has its own
  // firmware, or half of one, does not run Soul with its keys set up
  async function another() {
    if (S.fresh || !S.learned?.template) return false;
    const id = await serial(), h = HALF() && st.get(HALF());
    if (id && S.learned.soul) return id !== S.learned.soul;
    if (h?.key !== S.key) return false;
    return h.done ? h.to !== "cut" : h.to === "prooffail" || (h.to === "cut" && soulState()?.setUp === true);
  }
  // Back to where we were: from here on that Soul keyboard doesn't count
  async function notThisOne() {
    const from = S.from;
    if (from && STEP_OF[from] !== 1) { S.others = new Set((await hidList()).filter(isSoul)); return go(from); }
    S.key = null; S.facts = null; S.way = null; S.learned = null; S.info = { name: "Your keyboard" };
    go(soulState()?.setUp === false ? "finder" : "keys");
  }
  const goBack = () => go("back", { why: "" });
  async function backLearned(from) {
    const s = await check(true);
    if (from === "soul" && await another()) throw new Error(`This is another keyboard with Soul on it, not the ${S.info.name}. Nothing was written.`);
    if (from === "soul" && await soulHere() && await here(S.key)) throw new Error(`Another ${S.info.name} is plugged in. Unplug the other one, so it is clear which one is meant. Nothing was written.`);
    go("backing");
    try { await write(s.bytes, from === "soul" && await soulHere() ? "soul" : await where(), "Writing your firmware", "backfail"); }
    catch (e) { return go("backfail", { why: e.message }); }
    bar(1, "Waiting for the keyboard to come back");
    if (!(await waitFor(isBack, ms.back))) return go("backfail", { why: "It did not show up again after its firmware was written." });
    whole(); go("backdone");
  }

  // Another owner's key map: the keyboard checks every pin of it before it scans
  async function useWiring() {
    const { At32Finder } = await import("../at32finder.mjs");
    const kb = page.link?.();
    if (!kb) return say("Soul is not connected yet. Give it a moment and try again.", "bad");
    if (await another()) return say(`This is another keyboard with Soul on it, not the ${S.info.name}. Nothing was written.`, "bad");
    const block = Uint8Array.from(S.learned.wiring.block);
    if (S.learned.wiring.wire) block.wire = Uint8Array.from(S.learned.wiring.wire);
    await new At32Finder(kb).commit(block);
    try { await kb.cmd(1); } catch { /* it restarts */ }
    go("start");
    await sleep(ms.settle * 4);
    await page.connectSoul?.();
  }
  async function share() {
    let wiring = null;
    const kb = (await another()) ? null : page.link?.();   // (another one's keys are somewhere else)
    if (kb) {
      const { At32Finder } = await import("../at32finder.mjs");
      const f = new At32Finder(kb);
      try { const block = await f.readBlock(); const wire = await f.readWire().catch(() => null); wiring = { block, wire: wire?.length > 8 ? wire : null }; } catch { /* without the key map then */ }
    }
    const text = exportLearned({ vid: S.facts.vid, pid: S.facts.pid, name: S.info.name, chip: S.learned.chip, template: await eng.shareFor(S.learned.template), stock: await st.stock(S.key), wiring });
    const name = `${S.info.name.replace(/[^\w-]+/g, "-").slice(0, 40)}-learned.json`;
    if (desktop?.saveInfo) { say(`Saved as ${await desktop.saveInfo(name, text)}. It holds none of the maker's firmware. To share it, press Tell us how it went and drag it in.`, "ok"); return; }
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: "application/json" })); a.download = name; a.click();
    say(`Saved as ${name}. It holds none of the maker's firmware. To share it, press Tell us how it went and drag it in.`, "ok");
  }

  // "Add another keyboard" while one with Soul is connected
  async function add() { if (isFlashing() || ["writing", "proof", "backing"].includes(S.screen)) return; S.others = new Set((await hidList()).filter(isSoul)); S.screen = ""; S.key = null; go("wait"); await refresh(); }
  function leave() { S.others = null; S.screen = ""; S.key = null; page.leave?.(); refresh(); }

  let soon = null;
  const later = () => { clearTimeout(soon); soon = setTimeout(() => refresh().catch(() => {}), ms.settle); };
  for (const bus of [hid, usb]) { bus?.addEventListener?.("connect", later); bus?.addEventListener?.("disconnect", later); }
  // A RongYuan keyboard just said which model it is (app/casefreeui.mjs): many
  // models share one USB number, so the ways are looked at again. Another way
  // is best now, or none: say so instead of waiting in front of a dead button.
  addEventListener("soulhe-ry-model", ({ detail: m }) => {
    if (!S.facts || S.facts.vid !== m.vid || S.facts.pid !== m.pid || S.facts.devId === m.devId || !["found", "never", "save"].includes(S.screen)) return;
    S.facts = { ...S.facts, devId: m.devId }; rethink(); S.info = describe(S.facts);
    const best = bestWay(S.ways);
    if (best.id === S.way?.id) return;
    S.way = best; S.began = null;
    go(S.ways.some((w) => w.id === "never") ? "never" : "found");
  });
  refresh();
  return { refresh, add, leave, setPage(p) { page = p || {}; later(); }, get screen() { return S.screen; }, get state() { return S; }, store: st };
}

let app = null, waiting = null;
// index.html hands its hooks over here, before or after the section is there
export function setAddKbPage(p) { if (app) app.setPage(p); else waiting = p; return app; }
const root = typeof document !== "undefined" ? document.getElementById("addkb") : null;
if (root && !root.hasAttribute("data-manual")) app = mountAddKb(root, { page: waiting || {} });
