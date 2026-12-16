// Two more ways to get a keyboard's stock firmware when its maker does not
// publish the file, in <div id="getstockbox"> (inside "Get any keyboard's
// firmware file"):
//
//  1. "Updater program on this PC" (the Windows program only): the updater
//     watcher in desktop/updwatch.js. While it is on, firmware-looking files
//     a maker's updater puts in Temp, AppData, Downloads (or its own folder)
//     are copied into Documents\Soul HE\caught-firmware before the updater
//     deletes them. Each caught file is checked here (app/fwcheck.mjs).
//     Shown next to the existing "Updater in a web page" catcher
//     (desktop/catcher.js), which gets that heading from here.
//  2. "Read a USB recording" (browser and program): a Wireshark + USBPcap
//     recording of the maker's updater at work, read by app/usbcap.mjs, and
//     the firmware it sent put back together, checked, and saved like any
//     stock file.
//
// Nothing here talks to a keyboard: no WebHID, no WebUSB. It reads files the
// owner gives it and what the desktop program's watcher reports.
import { readCapture, rebuild, pickDevice, reportLines, hex8, idText } from "./usbcap.mjs";
import { checkFirmwareFile } from "./fwcheck.mjs";
import { identify } from "./devices.mjs";

const box = document.getElementById("getstockbox");
const desktop = () => window.soulDesktop || null;
const kb = (n) => `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
const LEVEL_CLASS = { ready: "ready", usable: "ready", casefree: "ready", later: "later", research: "family", no: "no" };
const el = (tag, attrs = {}, text = null) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (k === "class") e.className = v; else e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  return e;
};

function card(cls, title, verdict, small, lines) {
  const d = el("div", { class: "dev " + cls });
  d.append(el("h4", {}, title), el("div", { class: "st" }, verdict));
  if (small) d.append(el("small", {}, small));
  if (lines.length) {
    const ul = el("ul", { class: "note", style: "margin:6px 0 0;padding-left:18px" });
    for (const l of lines) ul.append(el("li", {}, l));
    d.append(ul);
  }
  return d;
}

// The file check on any bytes, never throwing
function check(bytes, name) {
  try { return checkFirmwareFile(bytes, name); } catch (e) { return { level: "research", verdict: "Needs a closer look: the file check could not read it.", lines: [] }; }
}

async function saveStock(name, bytes) {
  const dk = desktop();
  if (dk?.saveFirmware && /^[\w.-]{1,100}\.bin$/.test(name) && bytes.length <= 1 << 20) return dk.saveFirmware("stock", name, bytes);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
  a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  return name;
}

if (box) {
  box.innerHTML = `
  <style>
    #getstockbox h5 { margin:18px 0 6px; font-size:15px; }
    #getstockbox ol.note { margin:6px 0 10px; padding-left:20px; }
    #getstockbox pre { font-size:11.5px; max-height:280px; overflow:auto; background:var(--s1, #0b0d11); padding:8px; border-radius:6px; white-space:pre; }
    #gsrecdevs .row { margin-bottom:6px; }
  </style>
  <section id="gswatch" aria-labelledby="gswtitle">
    <h5 id="gswtitle">Updater program on this PC</h5>
    <p class="note">Many makers' updater programs download the firmware, write it to the keyboard, then delete it. Soul HE can keep a copy as it goes by.</p>
    <ol class="note"><li>Press <b>Start watching</b>.</li><li>Run your maker's updater and update the keyboard.</li><li>Press <b>Stop</b>.</li></ol>
    <div class="row" id="gswrow">
      <button id="gswstart" class="primary">Start watching</button>
      <button id="gswfolder">Also watch the updater's folder…</button>
      <button id="gswstop" disabled>Stop</button>
    </div>
    <p class="note" id="gswstate"></p>
    <details class="tuck"><summary>What it looks at</summary><p class="note">Only new or changed files in Temp, AppData, Downloads and the folder you add, and only while it is on. It stops by itself after 15 minutes. Files that look like firmware are copied into Documents\\Soul HE\\caught-firmware. It sends nothing anywhere and runs nothing. If the updater keeps a file locked until it deletes it, no copy can be made; a USB recording still works then.</p></details>
    <div id="gswlist" class="devs"></div>
  </section>
  <section id="gsrec" aria-labelledby="gsrectitle">
    <h5 id="gsrectitle">Read a USB recording</h5>
    <p class="note">An updater has to send the firmware to the keyboard over USB. Record that once, and Soul HE puts the file back together from the recording.</p>
    <details class="tuck" id="gsrechow"><summary>How to make a recording</summary>
      <ol class="note">
        <li>Install Wireshark. In its installer, tick USBPcap. Restart the PC.</li>
        <li>Open Wireshark and pick a USBPcap entry (USBPcap1, USBPcap2, …). Not sure which? Pick one and press a key: if lines appear, that root hub has your keyboard.</li>
        <li>Start the recording. Run your maker's updater and update the keyboard.</li>
        <li>When the update is done, stop the recording.</li>
        <li>Save it: File, Save As, as .pcapng.</li>
        <li>Open that file here.</li>
      </ol>
      <p class="note">The recording stays on this PC. Soul HE only reads it.</p>
    </details>
    <div class="row"><label class="small" style="width:auto"><input type="file" id="gsrecfile" accept=".pcapng,.pcap" class="hidden"><button id="gsrecpick" type="button">Open a USB recording…</button></label></div>
    <p class="note" id="gsrecstate"></p>
    <div id="gsrecdevs"></div>
    <div id="gsrecout" class="devs"></div>
  </section>`;
  const $ = (id) => document.getElementById(id);

  //------------------------------------------------------------------+
  // 1. Updater program on this PC
  //------------------------------------------------------------------+
  // The existing web-page catcher gets its heading, so both read as one card
  const webRow = document.getElementById("catcherrow");
  if (webRow && !document.getElementById("gswebtitle")) webRow.before(el("h5", { id: "gswebtitle", style: "margin:14px 0 6px;font-size:15px" }, "Updater in a web page"));
  const dk = desktop();
  let extra = null, watching = false, folder = null, count = 0;
  const state = (t) => { $("gswstate").textContent = t; };
  const buttons = () => {
    $("gswstart").disabled = watching; $("gswstop").disabled = !watching; $("gswfolder").disabled = watching;
  };
  if (!dk?.watchUpdater) {
    $("gswrow").classList.add("hidden");
    state("This works in the Soul HE program for Windows. Here you can still read a USB recording (below).");
  } else {
    buttons();
    $("gswfolder").addEventListener("click", async () => {
      const r = await dk.pickUpdaterFolder?.();
      if (!r) return;
      if (r.error) return state(r.error);
      extra = r.folder;
      $("gswfolder").textContent = "Also watching: " + extra.split(/[\\/]/).filter(Boolean).pop();
      state(`It will also watch ${extra}.`);
    });
    $("gswstart").addEventListener("click", async () => {
      try {
        const r = await dk.watchUpdater(true, extra);
        if (!r?.ok) return state(r?.note || "Watching could not start.");
        watching = true; folder = r.folder; count = 0; buttons();
        const at = r.until ? new Date(r.until).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : null;
        state(`Watching ${r.roots?.length || "the"} folders${at ? `. It stops by itself at ${at}` : ""}. Now run your maker's updater.`);
      } catch (e) { state("Watching could not start: " + e.message); }
    });
    $("gswstop").addEventListener("click", async () => {
      try { await dk.watchUpdater(false); } catch { /* the stopped news says the rest */ }
    });
    dk.onUpdWatch?.((m) => {
      if (m.type === "copying") state(`Copying ${m.name} (${kb(m.size)})…`);
      else if (m.type === "missed") $("gswlist").prepend(card("no", m.name, "Missed: the updater kept this file locked until it deleted it.", m.from, ["Try a USB recording instead (below)."]));
      else if (m.type === "caught") { count++; showCaught(m); state(`Caught ${count} file${count === 1 ? "" : "s"} so far. Press Stop when the update is done.`); }
      else if (m.type === "stopped") {
        watching = false; buttons();
        const why = m.reason === "time" ? "Stopped after 15 minutes. " : "Stopped. ";
        state(why + (m.count ? `Kept ${m.count} file${m.count === 1 ? "" : "s"} in ${m.folder}.` : "No firmware file went by. Some updaters keep the file inside the program; try a USB recording."));
      }
    });
  }

  function showCaught(m) {
    const it = m.item;
    const bytes = it.bytes instanceof Uint8Array ? it.bytes : it.bytes ? new Uint8Array(it.bytes) : null;
    let cls = "family", verdict, lines = [];
    if (!bytes) verdict = "Kept, but it could not be checked here. Use Check a firmware file… on it.";
    else if (bytes[0] === 0x50 && bytes[1] === 0x4b) verdict = "A zip package. Unzip it and check the files inside.";
    else {
      const r = check(bytes, it.name);
      cls = LEVEL_CLASS[r.level] || "family"; verdict = r.verdict; lines = r.lines;
    }
    const d = card(cls, it.name, verdict, `${kb(it.size)} · from ${it.from}${it.gone ? " (the updater deleted it)" : ""}`, lines);
    const row = el("div", { class: "row" });
    const show = el("button", { type: "button" }, "Show folder");
    show.addEventListener("click", () => dk?.showFolder?.(m.folder));
    row.append(show, el("span", { class: "note" }, "Kept in " + m.folder));
    d.append(row);
    $("gswlist").prepend(d);
  }

  //------------------------------------------------------------------+
  // 2. Read a USB recording
  //------------------------------------------------------------------+
  let cap = null;
  const rstate = (t) => { $("gsrecstate").textContent = t; };
  $("gsrecpick").addEventListener("click", () => { $("gsrecfile").value = ""; $("gsrecfile").click(); });
  $("gsrecfile").addEventListener("change", async () => {
    const f = $("gsrecfile").files[0];
    if (!f) return;
    $("gsrecdevs").textContent = ""; $("gsrecout").textContent = "";
    rstate(`Reading ${f.name}…`);
    try { cap = readCapture(new Uint8Array(await f.arrayBuffer())); } catch (e) { cap = null; return rstate(e.message); }
    const sent = cap.devices.filter((d) => d.out > 0);
    if (!sent.length) return rstate("Nothing was sent to any USB device in this recording. Record again while the updater runs, on the root hub your keyboard is on.");
    rstate(`${cap.devices.length} USB device${cap.devices.length === 1 ? "" : "s"} in the recording. Pick the one the updater wrote to.`);
    const best = pickDevice(cap);
    for (const d of sent) {
      const row = el("div", { class: "row" });
      const b = el("button", { type: "button", "data-dev": d.id, class: d === best ? "primary" : "" }, `Rebuild from ${d.id}`);
      const known = identify(d.vid, d.pid);
      row.append(b, el("span", { class: "note" }, `${d.name || known?.name || "Unknown device"} · ${d.out} report${d.out === 1 ? "" : "s"} sent (${kb(d.bytesOut)})`));
      b.addEventListener("click", () => {
        for (const x of $("gsrecdevs").querySelectorAll("button")) x.className = x === b ? "primary" : "";
        showRebuild(d);
      });
      $("gsrecdevs").append(row);
    }
    if (best) showRebuild(best);
  });

  function showRebuild(d) {
    const out = $("gsrecout");
    out.textContent = "";
    const results = rebuild(cap, d.vid, d.pid);
    if (!results.length) out.append(card("no", `${d.id}: nothing to rebuild`, "The data sent to this device is not a firmware transfer Soul HE can read.", d.name || "", ["Its reports are listed below, in order, if you want to look at them."]));
    for (const r of results) {
      const lines = [...r.notes, ...r.problems.map((p) => "Problem: " + p)];
      let cls, verdict;
      if (r.encrypted) { cls = "no"; verdict = "Encrypted: can't be read."; }
      else {
        const c = check(r.bytes, r.name);
        cls = r.guess ? "family" : r.problems.length ? "later" : LEVEL_CLASS[c.level] || "family";
        verdict = (r.guess ? "Guess: " : r.problems.length ? "Rebuilt with problems: " : "Rebuilt. ") + c.verdict;
        lines.push(...c.lines);
      }
      const title = `${r.label}${r.guess ? " (guess)" : ""}: ${d.id}`;
      const card1 = card(cls, title, verdict, `${kb(r.bytes.length)} from ${hex8(r.base)} · ${r.name}`, lines);
      const row = el("div", { class: "row" });
      const save = el("button", { type: "button", class: "gssave" }, r.guess ? "Save the guess" : "Save as stock file");
      save.disabled = !r.bytes.length;
      save.addEventListener("click", async () => {
        try { const where = await saveStock(r.name, r.bytes); row.querySelector(".note").textContent = "Saved: " + where; } catch (e) { row.querySelector(".note").textContent = "Not saved: " + e.message; }
      });
      row.append(save, el("span", { class: "note" }, r.guess ? "The packet layout is a guess: check the file before relying on it." : "Keep it: it is the way back to stock."));
      card1.append(row);
      out.append(card1);
    }
    // the reports in order, for anything the program does not know (open by default then)
    const lines = reportLines(cap, d.vid, d.pid, 400);
    if (lines.length) {
      const det = el("details", { class: "tuck", id: "gsreports" });
      if (!results.length || results.some((r) => r.guess)) det.open = true;
      det.append(el("summary", {}, `Reports to and from ${idText(d.vid, d.pid)}, in order (${lines.length}${lines.length >= 400 ? "+" : ""})`));
      det.append(el("pre", {}, lines.map((l) => `${l.t.toFixed(4).padStart(10)}  ${l.dir.padEnd(3)}  ${l.what.padEnd(20)} ${l.hex}`).join("\n")));
      out.append(det);
    }
  }
}
