// "Which keyboards work?" (3.0): type a name, get one plain answer. It opens
// over any page, from the first screen, the add-a-keyboard steps and Settings,
// with or without a keyboard. The list is kblist.mjs, loaded when it opens.
import { esc, addStyle } from "./ui208.mjs";
import { loadTried, triedForRow } from "./feedback.mjs";   // "Worked for 2 people" (tried.json)

const TONE = { known: "yes", open: "yes", learn: "try", settings: "part", never: "no" };

addStyle("f30-kbcheck", `
  #kbcheck { width:min(620px, calc(100vw - 48px)); height:min(640px, calc(100vh - 64px)); padding:0; border:1px solid var(--line); border-radius:12px; background:var(--bg); color:var(--text); overflow:hidden; }
  #kbcheck[open] { display:flex; flex-direction:column; }
  #kbcheck::backdrop { background:rgba(5, 7, 10, .62); }
  #kbcheck header { padding:18px 20px 14px; border-bottom:1px solid var(--line); }
  #kbcheck header > div { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:12px; }
  #kbcheck h2 { margin:0; font-size:18px; }
  #kbcheck input { width:100%; box-sizing:border-box; }
  #kbcheck .res { flex:1; overflow:auto; padding:6px 20px 18px; }
  #kbcheck .res > p { color:var(--dim); margin:14px 0; }
  #kbcheck .one { padding:12px 0; border-top:1px solid var(--line); }
  #kbcheck .one:first-child { border-top:0; }
  #kbcheck .one b { font-weight:600; }
  #kbcheck .one .tag { float:right; margin-left:12px; font-size:13px; color:var(--dim); }
  #kbcheck .one[data-tone=yes] .tag { color:var(--ok); }
  #kbcheck .one[data-tone=try] .tag, #kbcheck .one[data-tone=part] .tag { color:var(--warn); }
  #kbcheck .one p { margin:4px 0 0; color:var(--dim); font-size:14px; max-width:62ch; }
`);

let dlg = null, list = null, tried = [];
export async function openKeyboardCheck(text = "") {
  const lib = list ??= await import("./kblist.mjs");
  tried = await loadTried();
  if (!dlg) {
    dlg = document.createElement("dialog");
    dlg.id = "kbcheck";
    dlg.setAttribute("aria-labelledby", "kbchecktitle");
    dlg.innerHTML = `<header><div><h2 id="kbchecktitle">Which keyboards work?</h2><button type="button" class="ghost small" data-close>Close</button></div>
      <input type="search" id="kbq" autocomplete="off" spellcheck="false" placeholder="Type your keyboard's name, like Mad68 or X65 HE" aria-label="Your keyboard's name"></header><div class="res" aria-live="polite"></div>`;
    document.body.append(dlg);
    dlg.querySelector("[data-close]").onclick = () => dlg.close();
    dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
    dlg.querySelector("#kbq").addEventListener("input", () => paint(lib));
  }
  dlg.querySelector("#kbq").value = text;
  paint(lib);
  if (!dlg.open) dlg.showModal();
  dlg.querySelector("#kbq").focus();
}
const MOST = 40;
function paint({ findKeyboards: search, countKeyboards }) {
  const q = dlg.querySelector("#kbq").value.trim(), box = dlg.querySelector(".res"), n = countKeyboards();
  const hits = search(q, MOST + 1);
  box.innerHTML = !q ? `<p>${n.all} Hall effect keyboards from ${n.brands} brands are on the list.</p><p>Not on it, or not sure of the name? Plug it in with its cable: Soul HE looks at the keyboard itself.</p>`
    : !hits.length ? `<p>"${esc(q)}" is not on the list. It may still work: plug it in with its cable and Soul HE looks at the keyboard itself.</p><p>Only Hall effect (magnetic switch) keyboards can work.</p>`
    : hits.slice(0, MOST).map((k) => { const t = triedForRow(tried, k); return `<div class="one" data-tone="${TONE[k.way]}"><span class="tag">${esc(k.short)}</span><b>${esc(k.brand)} ${esc(k.model)}</b><p>${esc(t.some((x) => x.includes("Worked")) ? k.verdict.replace(" Not tried on a real one yet.", "") : k.verdict)}</p>${t.map((x) => `<p class="tried">${esc(x)}</p>`).join("")}</div>`; }).join("")
      + (hits.length > MOST ? "<p>There are more. Type a bit more of the name.</p>" : "");
  box.scrollTop = 0;
}
// Any button with data-kbcheck opens it, also ones drawn later
export function wireKeyboardCheck(doc = document) {
  doc.addEventListener("click", (e) => { const b = e.target.closest?.("[data-kbcheck]"); if (b) { e.preventDefault(); openKeyboardCheck(b.dataset.kbcheck); } });
}
