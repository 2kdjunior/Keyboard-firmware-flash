// The program itself, not the keyboard (3.0): "Soul HE 3.0.1 is out", its
// switch, "Save a report", and what to do when the PC wakes up or the window
// goes out of sight. Nothing here is shown in a browser, except the report,
// which downloads instead.
import { addStyle } from "./ui208.mjs";

addStyle("f30-program", `html.unseen * { animation-play-state:paused !important; }
  #newverrow .pollctl { display:flex; align-items:center; gap:12px; }`);

export function createProgram({ $, desktop, status, info, woke, seen }) {
  // A newer version: told once in a quiet line, never fetched (desktop/newver.js)
  let hid = "";
  function show(r) {
    if (!r) return;
    $("newveron").checked = r.on;
    $("newvernote").textContent = r.latest ? `You have ${r.version}. Soul HE ${r.latest.version} is out.` : r.on ? `You have ${r.version}. Soul HE asks GitHub once a day and tells you here. It never downloads by itself.` : `You have ${r.version}. Off: Soul HE never asks.`;
    $("newvergo").classList.toggle("hidden", !r.latest);
    const on = !!r.latest && hid !== r.latest.version;
    $("newbar").classList.toggle("hidden", !on);
    if (r.latest) $("newtext").textContent = `Soul HE ${r.latest.version} is out. You have ${r.version}.`;
  }
  try { hid = localStorage.getItem("soulhe-newver-seen") || ""; } catch { /* shown again */ }
  if (desktop?.newVersion) {
    $("newverrow").classList.remove("hidden");
    const ask = () => desktop.newVersion().then(show).catch(() => {});
    setTimeout(ask, 4000);
    setInterval(ask, 6 * 3600e3);   // in the tray for days: the program itself asks once a day at most
    $("newveron").addEventListener("change", async () => { show(await desktop.newVersion($("newveron").checked)); if ($("newveron").checked) ask(); });
    for (const id of ["newgo", "newvergo"]) $(id).addEventListener("click", () => desktop.openNewVersion());
    $("newlater").addEventListener("click", () => { hid = /Soul HE ([\d.]+) is out/.exec($("newtext").textContent)?.[1] || ""; try { localStorage.setItem("soulhe-newver-seen", hid); } catch { /* fine */ } $("newbar").classList.add("hidden"); });
  }

  // One text file for support. Only what helps: no name, no serial number.
  $("report").addEventListener("click", async () => {
    $("report").disabled = true;
    try {
      const r = await info();
      if (desktop?.saveReport) status(`Report saved in ${await desktop.saveReport(r)}. To ask about it, press Tell us how it went and drag the file in.`, "ok");
      else {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([`Soul HE report\n\n${r.notes}\n`], { type: "text/plain" })); a.download = "soul-he-report.txt"; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        status("Report saved as soul-he-report.txt.", "ok");
      }
    } catch (e) { status("The report could not be saved: " + e.message, "bad"); } finally { $("report").disabled = false; }
  });

  desktop?.onWoke?.(() => setTimeout(woke, 2500));   // USB needs a moment
  desktop?.onSeen?.((on) => { document.documentElement.classList.toggle("unseen", !on); seen(on); });
  return { info };
}

// A number that tells one keyboard from another stays out of a report
export const noSerial = (id) => String(id || "").replace(/-[0-9A-F]{16,32}$/, "-(chip id left out)");
