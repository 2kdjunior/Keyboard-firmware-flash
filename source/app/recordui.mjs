// "Record my keyboard's own update": the owner puts the maker's own firmware on
// once, with the maker's own website or Windows program, and Soul HE writes
// down every packet. app/learn works out the update from that one recording,
// and it holds the stock firmware: the way back.
//
//   const r = mountRecorder(el, { vid, pid, onTrace(trace, info) {…} });
//   r.destroy();
//
// trace: a "soulhe-trace" object (website), or the bytes of a USBPcap / Wireshark
//        recording or of a saved trace (app/learn/learn.mjs readTrace takes all).
// info:  { mode: "web"|"usb"|"file", name, file, files: [{ name, size, sha256, bytes }] }
//        files = the firmware files that went by, most likely the stock file.
//
// Works on window.soulDesktop (desktop/record.js). In a plain browser only
// "I already have a recording" is there. Nothing here talks to a keyboard.

// Makers' own pages, with where each address comes from. `does`:
//   "web"     the page itself updates the keyboard
//   "maybe"   the page sets the keyboard up; if it updates too is not known
//   "from"    a page of the maker's to start at; its driver opens from there
//   "program" the maker updates with a Windows program, to download there
// vids: whose keyboards (USB vendor IDs); a shared ID lists several makers.
export const MAKER_SITES = [
  // confirmed by this program's own research (docs/, app/)
  { name: "MadLions", url: "https://hub.f.gg/", does: "web", vids: [0x373b], from: "docs/research/any-keyboard-r2/madlions.md" },
  { name: "MadLions Titan, MAD68 V2 Dual", url: "https://v2-hub.fgg.com.cn/", does: "maybe", vids: [0x28e9, 0x373b], from: "docs/research/any-keyboard-r2/madlions.md" },
  { name: "ATK / VXE", url: "https://hub.atk.pro/", does: "web", vids: [0x373b, 0x1a81], from: "docs/research/vxe-atk.md" },
  { name: "AULA WIN 60 / 68 HE PRO or MAX, HERO 68 HE PRO", url: "https://win.aulacn.com/", does: "web", vids: [0x1ca2, 0x1ca5], from: "docs/research/aula.md" },
  { name: "AULA WIN 60 / 68 HE", url: "https://hed.aulacn.com/", does: "maybe", vids: [0x2e3c], from: "docs/W669.md" },
  { name: "AULA HERO, MINI and F75 HE", url: "https://hub.aulacn.com/", does: "maybe", vids: [0x372e, 0x0c45, 0x38a6], from: "docs/research/aula.md" },
  { name: "Attack Shark, MonsGeek, Akko, Womier and other RongYuan boards", url: "https://qmk.top/", does: "maybe", vids: [0x3151, 0x39ab, 0x38ee, 0x374a, 0x379a], from: "docs/research/attackshark.md" },
  { name: "NuPhy", url: "https://www.nuphy.io/en-US/firmwareUpdate", does: "web", vids: [0x19f5], from: "app/nuphy.mjs" },
  { name: "Wooting", url: "https://wootility.io/", does: "web", vids: [0x31e3], from: "docs/WOOTING.md" },
  { name: "Keychron / Lemokey", url: "https://launcher.keychron.com/", does: "web", vids: [0x3434, 0x362d], from: "keychron.com/blogs/news/keychron-launcher-guide" },
  { name: "IQUNIX", url: "https://ev.iqunix.com/", does: "web", vids: [], from: "docs/research/any-keyboard-r2/other-brands.md" },
  { name: "DrunkDeer", url: "https://drunkdeer-antler.com/", does: "maybe", vids: [0x352d, 0x19f5, 0x1a81], from: "docs/research/any-keyboard/nuphy-drunkdeer-others.md" },
  { name: "Royal Kludge", url: "https://drive.rkgaming.com/", does: "web", vids: [0x1ca2, 0x372e], from: "docs/research/any-keyboard" },
  { name: "Pulsar", url: "https://bbb.pulsar.gg/", does: "maybe", vids: [0x3710], from: "docs/COVERAGE.md; support.pulsar.gg: PCMK 2 HE copies a .uf2 file to a drive" },
  { name: "MelGeek", url: "https://hive.melgeek.com/", does: "maybe", vids: [0x0416], from: "docs/research/any-keyboard/melgeek.md" },
  // the maker's own pages, found on the web 2026-12-26; not opened from here
  { name: "MCHOSE", url: "https://www.mchose.store/pages/mchose-hub", does: "from", vids: [0x41e4, 0x3837], from: "support.mchose.store: M HUB user manual" },
  { name: "AJAZZ", url: "https://ajazz.driveall.cn/", does: "maybe", vids: [0x1ca4, 0x0c45, 0x3151], from: "AJAZZ support, on a shop page" },
  { name: "Epomaker", url: "https://epomaker.com/collections/he-series", does: "from", vids: [0x0c45, 0x3151], from: "epomaker.com" },
  { name: "Womier", url: "https://womierkeyboard.com/", does: "from", vids: [0x3151, 0x39ab], from: "womierkeyboard.com: the M68 HE V2 has a web driver" },
  { name: "GravaStar", url: "https://www.gravastar.com/", does: "from", vids: [0x1ca2, 0x1ca5, 0x372e], from: "gravastar.com" },
  { name: "Redragon", url: "https://redragonshop.com/blogs/product-download/fizz-k617-he-magnetic-hall-effect-keyboard", does: "program", vids: [0x2e3c, 0x372e, 0x19f5], from: "docs/W669.md" },
  { name: "Endgame Gear", url: "https://github.com/EndgameGear/KB65HE/releases", does: "program", vids: [], from: "docs/OTHER-BRANDS.md" },
  { name: "Attack Shark (Windows program)", url: "https://attackshark.com/pages/driver-download", does: "program", vids: [0x3151, 0x39ab], from: "docs/research/attackshark.md" },
  { name: "Akko / MonsGeek (Windows program)", url: "https://akkogear.eu/pages/download-center", does: "program", vids: [0x3151, 0x38ee], from: "docs/research/any-keyboard-r2/attackshark-rongyuan.md" },
];
// No address found for IROK and Lamzu keyboards: the free box is for them.

// The makers a keyboard's USB ID points to, then all others
export function sitesFor(vid) {
  const mine = MAKER_SITES.filter((s) => vid && s.vids.includes(vid));
  return { mine, others: MAKER_SITES.filter((s) => !mine.includes(s)) };
}
// What was typed, as an https:// address (or null)
export function siteAddress(text) {
  const t = String(text || "").trim();
  if (!t) return null;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(t) && !/^[\w.-]+:\d/.test(t) ? t : "https://" + t);
    if (u.protocol === "http:") u.protocol = "https:";
    return u.protocol === "https:" && (u.hostname.includes(".") || u.hostname === "localhost") ? u.href : null;
  } catch { return null; }
}

const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (typeof v === "function") e.addEventListener(k, v); else if (v !== false && v != null) e.setAttribute(k, v === true ? "" : v);
  e.append(...kids.filter((x) => x != null));
  return e;
};
const kb = (n) => (n < 1024 ? `${n} bytes` : `${Math.round(n / 1024)} KB`);
const clock = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

const CSS = `
.soulrec-big { display:grid; gap:10px; max-width:620px; margin:12px 0; }
.soulrec-big > button { display:block; width:100%; height:auto; text-align:left; padding:14px 16px; line-height:1.4; white-space:normal; }
.soulrec-big > button b { display:block; font-size:15px; }
.soulrec-big > button span { display:block; font-weight:400; font-size:13px; opacity:.8; margin-top:2px; }
.soulrec ol { margin:10px 0; padding-left:20px; }
.soulrec ol li { margin:0 0 6px; }
.soulrec-now { display:flex; align-items:center; gap:10px; margin:14px 0; font-size:15px; }
.soulrec-now i { flex:none; width:10px; height:10px; border-radius:50%; background:var(--faint, #888); }
.soulrec-now[data-state=talking] i, .soulrec-now[data-state=recording] i { background:var(--accent, #7c9cff); }
.soulrec-now[data-state=updating] i { background:var(--warn, #f1c466); }
.soulrec-now[data-state=done] i { background:var(--ok, #5fd08a); }
`;

const WEB_NOW = {
  idle: "Waiting. Connect your keyboard on the maker's page.",
  talking: "Your keyboard is connected. Now start the update on the maker's page.",
  updating: "The update is running. Don't unplug the keyboard.",
};

export function mountRecorder(root, { vid = 0, pid = 0, onTrace = () => {}, desktop = globalThis.soulDesktop || null } = {}) {
  root.classList.add("soulrec");
  const style = el("style", {}, CSS), body = el("div"), file = el("input", { type: "file", accept: ".json,.pcapng,.pcap", class: "hidden", style: "display:none", change: () => pickFile() });
  root.replaceChildren(style, body, file);
  let off = null, view = "", files = [], left = false, back = false, hidOff = null, now = null, stopBtn = null, dead = false;
  const show = (name, ...kids) => { view = name; body.replaceChildren(...kids.filter(Boolean)); root.dataset.view = name; };
  const note = (t) => el("p", { class: "note" }, t);
  const err = (t) => { let e = body.querySelector("[role=alert]"); if (!e) body.append(e = el("p", { class: "note", role: "alert" })); e.textContent = t; };
  const link = (url, text) => el("a", { href: url, target: "_blank", rel: "noreferrer" }, text);
  const done = (trace, info) => { try { Promise.resolve(onTrace(trace, info)).catch((e) => err(e.message)); } catch (e) { err(e.message); } };

  //------------------------------------------------------------------+
  // 1. Choose
  //------------------------------------------------------------------+
  const big = (title, sub, f, attrs = {}) => el("button", { type: "button", click: f, ...attrs }, el("b", {}, title), el("span", {}, sub));
  function choose(why = null) {
    show("choose",
      why ? el("p", { role: "status" }, why) : null,
      note("Put your maker's own firmware on once more, the way they tell you to. Soul HE writes down how it is done. After that it can put Soul on, and put this firmware back."),
      el("div", { class: "soulrec-big" },
        desktop?.recordWeb ? big("Open my keyboard's website", "Most keyboards: the maker's page opens in a window here.", website, { class: "primary", "data-go": "web" }) : null,
        desktop?.recordUsb ? big("I use a Windows program", "Your maker's updater is a program (.exe) on this PC.", program, { "data-go": "usb" }) : null,
        big("I already have a recording", "Open a file you or someone with the same keyboard saved.", () => { file.value = ""; file.click(); }, { "data-go": "file" })),
      desktop?.recordWeb ? null : note("Making a recording needs the Soul HE program for Windows."));
  }
  async function pickFile() {
    const f = file.files[0];
    if (!f) return;
    if (f.size > 1 << 30) return err("That file is over 1 GB. Record only the update itself.");
    const bytes = new Uint8Array(await f.arrayBuffer());
    const m = bytes.length >= 4 ? new DataView(bytes.buffer).getUint32(0, true) : 0;
    let trace = bytes;
    if (![0x0a0d0d0a, 0xa1b2c3d4, 0xa1b23c4d, 0xd4c3b2a1, 0x4d3cb2a1].includes(m)) {
      try { trace = JSON.parse(new TextDecoder().decode(bytes)); } catch { trace = null; }
      if (trace?.format !== "soulhe-trace") return err("That is not a recording. It should be a .json file from Soul HE, or a .pcapng or .pcap file.");
    }
    finished({ mode: "file", name: f.name, files: [] }, trace);
  }

  //------------------------------------------------------------------+
  // 2a. The maker's website
  //------------------------------------------------------------------+
  function website() {
    const { mine, others } = sitesFor(vid);
    const select = el("select", { "aria-label": "Your keyboard's maker", style: "width:320px;max-width:100%", change: sync });
    const add = (label, list) => { if (list.length) select.append(el("optgroup", { label }, ...list.map((s) => el("option", { value: s.url }, s.name)))); };
    if (!mine.length) select.append(el("option", { value: "-" }, "Pick your keyboard's maker"));
    add("Your keyboard is most likely from", mine);
    add(mine.length ? "Other makers" : "Makers", others);
    select.append(el("option", { value: "" }, "Another maker: type the address"));
    const box = el("input", { type: "text", inputmode: "url", placeholder: "The address in your keyboard's manual", "aria-label": "Web address", style: "width:320px;max-width:100%", input: sync, keydown: (e) => { if (e.key === "Enter" && !go.disabled) go.click(); } });
    const hint = el("p", { class: "note" });
    const go = el("button", { type: "button", class: "primary", click: start }, "Open and record");
    const site = () => MAKER_SITES.find((s) => s.url === select.value);
    function sync() {
      const s = site(), own = select.value === "";
      box.hidden = !own; box.style.display = own ? "" : "none";
      go.disabled = own ? !siteAddress(box.value) : !s || s.does === "program";
      hint.replaceChildren(...(!s ? []
        : s.does === "program" ? ["This maker updates with a Windows program. ", link(s.url, "Get it here"), ", then use ", el("button", { type: "button", click: program }, "I use a Windows program")]
        : s.does === "from" ? [`This is ${s.name}'s own site. Open its web driver from there: links stay in the same window.`]
        : s.does === "maybe" ? ["This page may only change settings. If you find no firmware update on it, the maker has a Windows program for that."] : []));
    }
    async function start() {
      const url = select.value || siteAddress(box.value);
      go.disabled = true;
      try { files = []; listen(); recordingWeb(); await desktop.recordWeb({ url, vid, pid }); } catch (e) { stopListening(); website(); err(clean(e)); }
    }
    show("site", el("h4", {}, "Which website?"), el("div", { class: "row" }, select, box), hint, el("div", { class: "row" }, go, el("button", { type: "button", click: () => choose() }, "Back")));
    sync();
  }
  function recordingWeb() {
    show("recording",
      el("ol", {},
        el("li", {}, "In the window that opened, connect your keyboard the way the page asks."),
        el("li", {}, "Find its firmware update and start it. If it says you are up to date, pick the same version again."),
        el("li", {}, "Wait until the keyboard works again. Then press Stop here.")),
      now = el("div", { class: "soulrec-now", role: "status", "data-state": "idle" }, el("i"), el("span", {}, WEB_NOW.idle)),
      el("div", { class: "row" }, stopBtn = el("button", { type: "button", class: "primary", click: () => stop() }, "Stop and save"), el("span", { class: "note", "data-count": "" })),
      note("What you type is not recorded, only what goes to the keyboard's settings and update part. Still, don't type a password while it runs. The recording stays on this PC."));
  }

  //------------------------------------------------------------------+
  // 2b. A Windows program
  //------------------------------------------------------------------+
  async function program() {
    show("program", el("h4", {}, "Your maker's Windows program"), note("Looking…"));
    let s;
    try { s = await desktop.recordUsbStatus(); } catch (e) { s = { ok: false, why: "failed", note: clean(e) }; }
    if (dead || view !== "program") return;
    const backBtn = el("button", { type: "button", click: () => choose() }, "Back");
    const again = el("button", { type: "button", click: program }, "Check again");
    if (!s.ok) {
      const kids = s.why === "missing" ? [
        el("p", {}, "This needs USBPcap, a small free driver that lets Windows record USB traffic. It is made by others and is not part of Soul HE."),
        el("ol", {}, el("li", {}, link(s.page, "Get USBPcap"), " and run the file that starts with USBPcapSetup."), el("li", {}, "Restart the PC."), el("li", {}, "Open Soul HE again and press Check again."))]
        : s.why === "restart" ? [el("p", {}, "USBPcap is installed but not running yet. Restart the PC, then press Check again.")]
        : [el("p", {}, s.note || "Recording a Windows program works on Windows only.")];
      show("program", el("h4", {}, "Your maker's Windows program"), ...kids, el("div", { class: "row" }, again, backBtn));
      return;
    }
    show("program", el("h4", {}, "Your maker's Windows program"),
      el("ol", {}, el("li", {}, "Close other USB tools. Leave the keyboard plugged in."), el("li", {}, "Press Start. Windows asks for permission: press Yes."), el("li", {}, "Then run your maker's program and update the keyboard.")),
      el("div", { class: "row" }, el("button", { type: "button", class: "primary", click: startUsb }, "Start recording"), backBtn),
      note("Before anything is saved, other USB devices and what is typed are taken out. Don't type a password while it runs."));
  }
  async function startUsb(ev) {
    ev.target.disabled = true;
    files = []; left = back = false;
    let r;
    try { r = await desktop.recordUsb({ vid, pid }); } catch (e) { r = { ok: false, note: clean(e) }; }
    if (dead) return;
    if (!r.ok) { await program(); err(r.note || "The recording could not start."); return; }
    listen();
    show("recording",
      el("ol", {}, el("li", {}, "Run your maker's program now and update the keyboard."), el("li", {}, "Wait until the keyboard works again."), el("li", {}, "Then press Stop here.")),
      now = el("div", { class: "soulrec-now", role: "status", "data-state": "recording" }, el("i"), el("span", {}, "Recording.")),
      el("div", { class: "row" }, stopBtn = el("button", { type: "button", class: "primary", click: () => stop() }, "Stop and save"), el("span", { class: "note", "data-count": "" })));
    // the keyboard going away and coming back is its restart after the update
    const hid = navigator.hid;
    if (hid) {
      const gone = (e) => { if (!vid || e.device.vendorId === vid) { left = true; back = false; } };
      const here = (e) => { if (left && (!vid || e.device.vendorId === vid)) back = true; };
      hid.addEventListener("disconnect", gone); hid.addEventListener("connect", here);
      hidOff = () => { hid.removeEventListener("disconnect", gone); hid.removeEventListener("connect", here); };
    }
  }

  //------------------------------------------------------------------+
  // While it records
  //------------------------------------------------------------------+
  const clean = (e) => String(e?.message || e).replace(/^Error invoking remote method '[^']*': (Error: )?/, "");
  function listen() {
    stopListening();
    off = desktop.onRecord((m) => {
      if (m.type === "state") state(m);
      else if (m.type === "file") files.push(m.item);
      else if (m.type === "failed") err("The page did not open. Check the address and your internet connection.");
      else if (m.type === "saved") { stopListening(); finished({ mode: m.mode, file: m.file, name: m.file.split(/[\\/]/).pop(), files: m.files || files, status: m.status }, m.trace || new Uint8Array(m.bytes)); }
      else if (m.type === "empty") { stopListening(); choose(m.why + " Nothing was saved."); }
    });
  }
  function stopListening() { off?.(); off = null; hidOff?.(); hidOff = null; }
  function state(m) {
    if (view !== "recording" || !now) return;
    const usb = m.mode === "usb", st = usb ? (back ? "done" : "recording") : m.state;
    now.dataset.state = st;
    now.lastChild.textContent = usb
      ? (back ? "Your keyboard came back. If the update is finished, press Stop and save." : left ? "Your keyboard is restarting." : "Recording. Run your maker's program now.")
      : st === "done" ? (m.sure ? "The update is done and your keyboard is back. Press Stop and save." : "The update looks finished. If the keyboard works again, press Stop and save.") : WEB_NOW[st];
    stopBtn.disabled = st === "updating";
    stopBtn.textContent = st === "updating" ? "Wait for the update…" : "Stop and save";
    const c = [clock(m.ms || 0)];
    if (m.updated) c.push(kb(m.updated) + " written");
    if (files.length) c.push(`${files.length} firmware file${files.length === 1 ? "" : "s"} caught`);
    body.querySelector("[data-count]").textContent = c.join(" · ");
  }
  async function stop() {
    stopBtn.disabled = true;
    try {
      const r = await desktop.recordStop();
      if (r && !r.ok && stopBtn) { stopBtn.disabled = false; err("The update is still running. Wait until it is finished."); }
    } catch (e) { if (stopBtn) stopBtn.disabled = false; err("Could not stop: " + clean(e)); }
  }

  //------------------------------------------------------------------+
  // 3. Finished
  //------------------------------------------------------------------+
  function finished(info, trace) {
    const web = info.mode === "web", s = info.status || {};
    const warn = web && !s.updated ? "No firmware went over in this recording, only settings. Record again and start the update itself." : null;
    const folder = info.file && desktop?.showFolder ? el("button", { type: "button", click: () => desktop.showFolder(info.file.replace(/[\\/][^\\/]*$/, "")) }, "Show the file") : null;
    show("finished",
      el("p", {}, el("b", {}, warn ? "Recording saved, but it has no update in it." : info.mode === "file" ? "Recording opened." : "Recording saved."), " ", el("span", { class: "note" }, info.name)),
      warn ? note(warn) : null,
      info.files.length ? note(`Caught ${info.files.length} firmware file${info.files.length === 1 ? "" : "s"} too: ${info.files.map((f) => f.name).join(", ")}.`) : null,
      el("div", { class: "row" }, el("button", { type: "button", click: () => choose() }, "Record again"), folder));
    done(trace, { ...info, update: web ? !!s.updated : null });
  }

  choose();
  return {
    destroy() { dead = true; stopListening(); root.replaceChildren(); root.classList.remove("soulrec"); },
    get view() { return view; },
  };
}
