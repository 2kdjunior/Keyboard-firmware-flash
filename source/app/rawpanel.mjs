// Single-key recorder. Keep polling independent of live key view.
import { traceStatus, traceArm, traceFreeze, traceClear, traceRead, traceCSV } from "./rawtrace.mjs";
import { summarizeTrace } from "./rawsummary.mjs";

export function createRawPanel({keyName}) {
  const el = id => document.getElementById("rawtrace-" + id);
  const say = text => { el("status").textContent = text; };
  let kb, timer, capture, busy;
  function labels() {
    if (!kb) return;
    const key = el("key").value || "17";
    el("key").replaceChildren(...Array.from({length:68}, (_,i) => new Option(keyName(i) + " (" + i + ")", i)));
    el("key").value = key;
  }
  function render(c) {
    capture = c;
    const rows = c?.rows || [];
    el("count").textContent = rows.length + " samples";
    el("summary").textContent = c ? summarizeTrace(c) : "";
    el("export").disabled = !rows.length;
    el("table").replaceChildren();
    el("graph").replaceChildren();
    if (!rows.length) return;
    const peak = Math.max(1, ...rows.map(r => r.travel));
    const x = i => i * 400 / Math.max(1, rows.length - 1);
    const points = rows.map((r,i) => x(i) + "," + (82 - r.travel * 72 / peak)).join(" ");
    const marker = rows[c.trigger] ? `<path stroke="#e98732" d="M${x(c.trigger)} 0v90"/>` : "";
    el("graph").innerHTML = `<svg viewBox="0 0 400 90" role="img" aria-label="Travel by sample, orange line marks trigger">${marker}<polyline fill="none" stroke="currentColor" stroke-width="2" points="${points}"/></svg>`;
    const body = rows.map((r,i) => {
      const adc = r.flags & 128 ? "unverified" : [r.adc1,r.adc2,r.adc3].join(", ");
      const state = [r.flags & 1 ? "Down" : "Up", r.flags & 2 && "edge", r.flags & 32 && "early",
        i === c.trigger && "trigger", r.flags & 64 && "gate altered"].filter(Boolean).join(" · ");
      return `<tr><td>${i}</td><td>${r.us}</td><td>${adc}</td><td>${r.input}</td><td>${r.filtered}</td><td>${r.travel}</td><td>${state}</td></tr>`;
    });
    el("table").style.cssText = "max-height:320px;overflow:auto";
    el("table").innerHTML = `<table><thead><tr><th>#</th><th>Time µs</th><th>ADC 1–3</th><th>Input</th><th>Filtered</th><th>Travel</th><th>State</th></tr></thead><tbody>${body.join("")}</tbody></table>`;
    const edge = el("table").querySelectorAll("tbody tr")[c.trigger];
    if (edge) el("table").scrollTop = edge.getBoundingClientRect().top - el("table").getBoundingClientRect().top - 120;
  }
  function setBusy(value) {
    busy = value;
    for (const action of ["arm","freeze","clear","read"]) el(action).disabled = value;
  }
  async function run(action) {
    if (!kb || busy) return;
    const device = kb;
    setBusy(true);
    clearTimeout(timer);
    try {
      if (action === "arm") {
        await traceArm(device, Number(el("key").value), Number(el("edge").value));
        if (device === kb) render(null);
      }
      if (action === "clear") {
        await traceClear(device);
        if (device === kb) render(null);
      }
      if (action === "freeze") await traceFreeze(device);
      if (device !== kb) return;
      const s = await traceStatus(device);
      if (device !== kb) return;
      if (s.state === 3 && (action === "read" || action === "freeze")) {
        say("Reading capture…");
        const c = await traceRead(device);
        if (device !== kb) return;
        render(c);
      }
      const key = s.state ? keyName(s.key) + " (" + s.key + ")" : "";
      say(["Off.", "Armed on " + key + " for " + ["manual freeze","press","release"][s.edge] + ".",
        "Collecting samples after the edge.", "Frozen on " + key + ". " + (capture ? "Capture loaded." : "Choose Read capture.")][s.state]);
      el("count").textContent = s.count + " samples";
      if (s.state === 1 || s.state === 2) timer = setTimeout(() => run("status"), 1000);
    } catch (e) {
      if (kb === device) say("Sensor trace unavailable. " + e.message);
    } finally {
      if (kb === device) setBusy(false);
    }
  }
  for (const action of ["arm","freeze","clear","read"]) el(action).onclick = () => run(action);
  el("export").onclick = () => {
    if (!capture) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([traceCSV(capture)], {type:"text/csv"}));
    a.download = "soul-he-adc-" + capture.key + "-" + capture.id + ".csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  return { labels, connect(device) {
    clearTimeout(timer);
    kb = device;
    setBusy(false);
    el("panel").hidden = !kb;
    render(null);
    if (kb) { labels(); run("status"); }
  }};
}
