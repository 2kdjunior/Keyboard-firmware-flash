// "Windows check" card on the Keyboard page, in the Windows program only
// (desktop/wincheck.js does the work): Filter Keys switched on, extra
// keyboard filter drivers, the keyboard behind a hub. It only reads until you
// press a Fix button, and every fix has an Undo.
import { esc, addStyle } from "./ui208.mjs";

addStyle("f10-wincheck", `
  #wincheckbox .wc-row { display:flex; gap:10px; align-items:flex-start; padding:8px 0; border-top:1px solid var(--line, #2a2f3a); }
  #wincheckbox .wc-row i { width:9px; height:9px; border-radius:50%; margin-top:6px; flex:none; background:var(--dim, #9aa3b2); }
  #wincheckbox .wc-row i.ok { background:var(--ok, #5fd08a); } #wincheckbox .wc-row i.warn { background:var(--warn, #f1c466); }
  #wincheckbox .wc-row i.bad { background:var(--bad, #ef6b6b); }
  #wincheckbox .wc-row div { flex:1; } #wincheckbox .wc-row small { display:block; color:var(--dim, #9aa3b2); }
`);

export function createWinCheck(ctx) {
  const { $, desktop } = ctx;
  let box = $("wincheckbox");
  if (!box && typeof document !== "undefined") {
    const after = $("usbbox") || $("calibbox");
    if (after) { box = document.createElement("div"); box.id = "wincheckbox"; box.className = "auto f8-box"; after.after(box); }
  }
  let res = null, busy = false;

  function render() {
    if (!box) return;
    if (!desktop?.winCheck) { box.innerHTML = ""; box.classList.add("hidden"); return; }
    box.classList.remove("hidden");
    const rows = res?.checks?.map((c) => `<div class="wc-row"><i class="${esc(c.state)}"></i><div><b>${esc(c.title)}</b> ${esc(c.text)}
        ${c.fix && !c.undo ? `<small>${esc(c.fixText || "")}</small>` : ""}</div>
        ${c.undo ? `<button class="small ghost" data-wcundo="${esc(c.id)}">Undo</button>` : c.fix ? `<button class="small primary" data-wcfix="${esc(c.id)}">Fix</button>` : ""}</div>`).join("") || "";
    box.innerHTML = `<h4>Windows check</h4>
      <p class="note" style="margin:4px 0 0">Looks for Windows settings that swallow quick re-presses or slow the keyboard down. It only reads until you press Fix, and every fix has an Undo.</p>
      ${res && !res.ok ? `<p class="note f8-old">${esc(res.note || "The check could not run.")}</p>` : ""}${rows}
      <div class="row" style="margin-top:8px"><button class="small" id="wcgo" ${busy ? "disabled" : ""}>${res ? "Check again" : "Check Windows"}</button></div>`;
    $("wcgo").addEventListener("click", run);
    box.querySelectorAll("[data-wcfix]").forEach((b) => b.addEventListener("click", () => act(desktop.winFix, b.dataset.wcfix)));
    box.querySelectorAll("[data-wcundo]").forEach((b) => b.addEventListener("click", () => act(desktop.winUndo, b.dataset.wcundo)));
  }

  async function run() {
    busy = true; render();
    try { res = await desktop.winCheck(); } catch (e) { res = { ok: false, note: e.message }; }
    busy = false; render();
  }
  async function act(fn, id) {
    try {
      const r = await fn(id);
      ctx.status(r.note || (r.ok ? "Done." : "That didn't work."), r.ok ? "ok" : "bad");
    } catch (e) { ctx.status(e.message, "bad"); }
    await run();
  }

  return { connect() { render(); }, refresh() {} };
}
