// Small helpers shared by the Soul 2.08 feature modules (travel.mjs,
// calib.mjs, presets.mjs, guard.mjs, share.mjs, watcher.mjs). Each module
// adds its own few CSS rules, built on the page's colour variables, so the
// main stylesheet stays as it is.

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export function addStyle(id, css) {
  if (typeof document === "undefined" || document.getElementById(id)) return;
  const s = document.createElement("style");
  s.id = id;
  s.textContent = css;
  document.head.appendChild(s);
}

// The line shown where a feature needs the 2.08 firmware
export const needs208 = (what) => `<p class="note f8-old">${what} needs Soul firmware 2.08. Install it from the Home page; your settings stay.</p>`;

addStyle("f8-base", `
  .f8-old { color:var(--warn, #f1c466) !important; }
  .f8-box h4 { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
  .f8-mini { position:relative; margin:8px 0 4px; }
  .f8-mini .mk { position:absolute; border:1px solid var(--line, #2a2f3a); border-radius:5px; background:var(--key, #1f2430);
    font-size:10px; line-height:1.1; padding:2px 4px; overflow:hidden; color:var(--text, #e8eaf0); transition:background-color .15s, border-color .15s; }
  .f8-mini .mk b { display:block; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .f8-mini .mk span { color:var(--dim, #9aa3b2); font-variant-numeric:tabular-nums; white-space:nowrap; }
  .f8-mini .mk.ok { border-color:#2f5a41; background:#173024; }
  .f8-mini .mk.some { border-color:#6a5a2c; background:#2c2716; }
  .f8-mini .mk.bad { border-color:#7a3434; background:#321a1d; }
  .f8-mini .mk.done { border-color:var(--ok, #5fd08a); background:#1d3a2a; }
  .f8-mini .mk.part { border-color:var(--warn, #f1c466); }
  .f8-legend { display:flex; gap:14px; flex-wrap:wrap; color:var(--dim, #9aa3b2); font-size:13px; margin:4px 0 8px; }
  .f8-legend i { display:inline-block; width:10px; height:10px; border-radius:3px; margin-right:6px; vertical-align:-1px; }
  .f8-undo { display:flex; gap:10px; align-items:center; flex-wrap:wrap; margin-top:10px; }
  .f8-undo .note { margin:0; }
  .f8-list { margin:8px 0 0; padding-left:18px; font-size:13px; color:var(--dim, #9aa3b2); }
  .f8-list b { color:var(--text, #e8eaf0); font-weight:600; }
`);

// A small picture of the keyboard (layout from board.js); cell(k) gives
// { cls, html, title } for each key
export function miniBoard(layout, cell, unit = 36) {
  let y = 0, maxX = 0, html = "";
  for (const row of layout) {
    let x = 0;
    for (const k of row) {
      x += k.x || 0;
      const w = k.w || 1, c = cell(k.key) || {};
      html += `<div class="mk ${c.cls || ""}" data-mk="${k.key}" title="${esc(c.title || "")}" style="left:${x * unit}px;top:${y * unit}px;width:${w * unit - 3}px;height:${unit - 3}px">${c.html || ""}</div>`;
      x += w;
      maxX = Math.max(maxX, x);
    }
    y++;
  }
  return `<div class="f8-mini" style="width:${maxX * unit}px;height:${y * unit}px">${html}</div>`;
}

// Scale a mini board down to fit its box
export function fitMini(box) {
  const m = box?.querySelector(".f8-mini");
  if (!m || !box.clientWidth) return;
  m.style.zoom = Math.min(1, box.clientWidth / parseFloat(m.style.width));
}
