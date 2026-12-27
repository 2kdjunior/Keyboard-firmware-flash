// "Tell us how it went" (3.1): Worked or did not work, one line of the
// person's own words, and the exact text of a GitHub issue shown before
// anything leaves the PC. The program sends nothing: "Open on GitHub" opens a
// filled-in form (.github/ISSUE_TEMPLATE/tried.yml) in the person's own
// browser and they press Submit there. Long details go in a file they save
// and drag in. No chip serial, user name or folder goes into the text.
//
// Also "Worked for 2 people": tried.json next to this file, edited by hand
// after reading a report:
//   { "list": [ { "brand": "MadLions", "model": "MAD68 HE", "worked": 2, "failed": 0 } ] }
// brand and model as in kblist.mjs (one model of a "A / B" row is fine);
// worked and failed are how many different people said so.
import { addStyle, esc } from "./ui208.mjs";

export const REPO = "https://github.com/2kdjunior/Keyboard-firmware-flash";
export const ISSUE_NEW = `${REPO}/issues/new`;
export const MAX_URL = 6000;   // GitHub answers 414 somewhere above 8000

//--------------------------------------------------------------- what may go in
const LEFT = "(folder left out)";
// Unseen characters: control codes, direction overrides, zero width
const UNSEEN = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u00AD\u200B-\u200F\u2028-\u202E\u2060-\u2069\uFEFF]/g;
const HIDE = [
  [/\bfile:\/+[^\r\n"<>|]*/gi, LEFT],
  [/\\\\[^\\\s]+\\[^\r\n"<>|:]*/g, LEFT],                                       // \\server\share
  [/(?<![A-Za-z])[A-Za-z]:[\\/][^\r\n"<>|:*?]*/g, LEFT],                       // C:\Users\Jane Doe\...
  [/(?:%[A-Za-z]+%|~)[\\/][^\r\n"<>|:*?]*/g, LEFT],
  [/(?<![\w.])[\\/](?:users|home|root|mnt|media|Volumes)[\\/][^\r\n"<>|:]*/gi, LEFT],
  [/[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[A-Za-z]{2,}/g, "(e-mail left out)"],
  [/\b(serial(?: ?(?:number|no\.?))?|chip ?id|unique ?id|uid|s\/n)(\s*[:=#]?\s*)(?=[\w-]*\d)[\w-]{4,}/gi, "$1$2(left out)"],
  [/(?<![0-9A-Fa-f])(?:[0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}(?![0-9A-Fa-f])/g, "(number left out)"],
  [/(?:[0-9A-Fa-f]{4,}[-:]){2,}[0-9A-Fa-f]{4,}/g, "(number left out)"],
  [/[0-9A-Fa-f]{16,}/g, "(number left out)"],
];
// One value made safe to show in public: unseen characters, folders, e-mail
// and long numbers out, no @ (it would call somebody) and no HTML
export function clean(value, max = 100, { lines = false } = {}) {
  let t = String(value ?? "").replace(/\p{Surrogate}/gu, "").normalize("NFC").replace(/\r\n?/g, "\n").replace(UNSEEN, " ").replace(/\t/g, " ");
  for (const [re, as] of HIDE) t = t.replace(re, as);
  t = t.replace(/@/g, "(at)").replace(/</g, "(").replace(/>/g, ")");
  t = lines ? t.replace(/ {2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim() : t.replace(/\s+/g, " ").trim();
  const c = Array.from(t);
  return c.length > max ? c.slice(0, max - 3).join("") + "..." : t;
}

//------------------------------------------------------------------ the issue
export const RESULTS = { worked: "Worked", failed: "Did not work" };
// id (as in tried.yml and the address), label, longest
const FIELDS = [["result", "Result", 20], ["keyboard", "Keyboard", 80], ["usb", "USB ID", 9], ["chip", "Chip", 40], ["way", "Way", 80],
  ["step", "Step reached", 60], ["version", "Version", 90], ["said", "In my words", 300], ["error", "What it said", 600]];

export function buildIssue(facts = {}) {
  const v = {};
  for (const [id, , max] of FIELDS) {
    const t = clean(id === "result" ? RESULTS[facts.result] : facts[id], max, { lines: id === "said" || id === "error" });
    if (t && (id !== "usb" || /^[0-9A-F]{4}:[0-9A-F]{4}$/i.test(t))) v[id] = t;
  }
  const make = () => {
    const title = clean(`${v.result || "Report"}: ${v.keyboard || "a keyboard"}`, 100);
    const q = [["template", "tried.yml"], ["title", title], ...FIELDS.filter(([id]) => v[id]).map(([id]) => [id, v[id]])];
    return { title, url: `${ISSUE_NEW}?${q.map(([k, x]) => `${k}=${encodeURIComponent(x)}`).join("&")}` };
  };
  let out = make();
  // Too long for an address: the longest part is cut, and the shown text with it
  while (out.url.length > MAX_URL) {
    const id = Object.keys(v).reduce((a, b) => (encodeURIComponent(v[b]).length > encodeURIComponent(v[a]).length ? b : a));
    const c = Array.from(v[id].replace(/\.\.\.$/, ""));
    v[id] = c.slice(0, Math.floor(c.length * 0.8)).join("") + "...";
    out = make();
  }
  const text = [out.title, "", ...FIELDS.filter(([id]) => v[id]).map(([id, label]) => `${label}: ${v[id]}`)].join("\n");
  return { ...out, text, fields: v };
}

//-------------------------------------------------------------- tried.json
const squeeze = (t) => String(t || "").normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const count = (n) => (Number.isInteger(n) && n > 0 ? n : 0);
export const triedList = (json) => (Array.isArray(json?.list) ? json.list : [])
  .filter((e) => e && typeof e.brand === "string" && typeof e.model === "string" && squeeze(e.model))
  .map((e) => ({ brand: e.brand, model: e.model, worked: count(e.worked), failed: count(e.failed) }))
  .filter((e) => e.worked || e.failed);
export function triedLine(e) {
  return [e?.worked ? `Worked for ${e.worked} ${e.worked === 1 ? "person" : "people"}.` : "", e?.failed ? `Did not work for ${e.failed}.` : ""].filter(Boolean).join(" ");
}
// The entries of one row of the keyboard list ("A / B": each names itself)
export function triedForRow(list, row) {
  const models = [row.model, ...row.model.split(/\s+\/\s+/)].map(squeeze);
  return list.filter((e) => squeeze(e.brand) === squeeze(row.brand) && models.includes(squeeze(e.model)))
    .map((e) => (squeeze(e.model) === squeeze(row.model) ? triedLine(e) : `${e.model}: ${triedLine(e)}`));
}
// The entry for the keyboard the wizard found, by its whole name only:
// "MAD68 HE" says nothing about the "MAD68 HE V2"
export function triedFor(list, name) {
  const n = squeeze(name);
  return (n && list.find((e) => squeeze(e.brand + e.model) === n || squeeze(e.model) === n)) || null;
}
let tried = null;
export const loadTried = () => (tried ||= fetch(new URL("./tried.json", import.meta.url)).then((r) => r.json()).then(triedList).catch(() => []));

//------------------------------------------------------------------ the panel
addStyle("f31-tell", `
  #tellbox { width:min(640px, calc(100vw - 48px)); max-height:calc(100vh - 48px); box-sizing:border-box; padding:18px 22px; border:1px solid var(--line); border-radius:12px; background:var(--bg); color:var(--text); overflow:auto; }
  #tellbox::backdrop { background:rgba(5, 7, 10, .62); }
  #tellbox header { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:14px; }
  #tellbox h2 { margin:0; font-size:18px; }
  #tellbox label { display:block; margin:12px 0 0; font-size:13.5px; font-weight:500; }
  #tellbox label input { display:block; width:100%; box-sizing:border-box; margin-top:4px; }
  #tellbox pre { margin:4px 0 0; max-height:min(230px, 28vh); overflow:auto; padding:10px 12px; border:1px solid var(--line); border-radius:8px; font-size:12.5px; line-height:1.5; white-space:pre-wrap; overflow-wrap:anywhere; user-select:text; }
  #tellbox .note { margin:10px 0 0; }
  #tellbox .row { margin-top:14px; gap:10px; }
`);

// From the page: desktop, info() (what "Save a report" collects), about() (the
// keyboard on the page now)
let page = {}, dlg = null, facts = {}, issue = null, turn = 0;
const desktopNow = () => page.desktop || globalThis.window?.soulDesktop || null;

export function wireFeedback(hooks = {}, doc = document) {
  page = hooks;
  // Any button with data-tell opens it, also ones drawn later
  doc.addEventListener("click", (e) => { if (e.target.closest?.("[data-tell]")) { e.preventDefault(); openFeedback(); } });
}

function build() {
  dlg = document.createElement("dialog");
  dlg.id = "tellbox";
  dlg.setAttribute("aria-labelledby", "telltitle");
  dlg.innerHTML = `<header><h2 id="telltitle">Tell us how it went</h2><button type="button" class="ghost small" data-close>Close</button></header>
    <div class="seg" role="group" aria-label="How it went">${Object.entries(RESULTS).map(([k, t]) => `<button type="button" data-result="${k}">${t}</button>`).join("")}</div>
    <label>Keyboard<input type="text" id="tellkb" maxlength="80" autocomplete="off" spellcheck="false" placeholder="Its brand and model"></label>
    <label>In your own words, if you like<input type="text" id="tellsaid" maxlength="300" autocomplete="off" placeholder="One line"></label>
    <label for="telltext">Exactly what would be sent</label><pre id="telltext" tabindex="0" role="region" aria-label="Exactly what would be sent"></pre>
    <p class="note">GitHub issues are public and need a free account. Soul HE sends nothing: you press Submit there.</p>
    <div class="row"><button type="button" class="primary" id="tellopen">Open on GitHub</button><button type="button" id="tellcopy">Copy the text</button><button type="button" class="ghost" id="tellfile">Save a details file</button></div>
    <p class="note" id="tellsay" role="status">More to show? Save the file, read it, and drag it into the issue.</p>`;
  document.body.append(dlg);
  const $ = (s) => dlg.querySelector(s);
  $("[data-close]").onclick = () => dlg.close();
  for (const b of dlg.querySelectorAll("[data-result]")) b.onclick = () => { facts.result = b.dataset.result; paint(); };
  $("#tellkb").oninput = (e) => { facts.keyboard = e.target.value; paint(); };
  $("#tellsaid").oninput = (e) => { facts.said = e.target.value; paint(); };
  $("#tellopen").onclick = () => openIssue().catch((e) => say(`It did not open: ${e.message}. Copy the text instead.`));
  $("#tellcopy").onclick = async () => {
    if (!issue) return;
    try { await navigator.clipboard.writeText(issue.text); say(`Copied. The page for it: ${ISSUE_NEW}`); }
    catch { const r = document.createRange(); r.selectNodeContents($("#telltext")); getSelection().removeAllRanges(); getSelection().addRange(r); say("Press Ctrl+C to copy the marked text."); }
  };
  $("#tellfile").onclick = () => saveDetails().catch((e) => say(`The file was not saved: ${e.message}`));
}
const say = (t) => { dlg.querySelector("#tellsay").textContent = t; };

// The program knows the user's and the PC's name; the page does not
async function scrubbed(all) {
  const ids = Object.keys(all).filter((k) => typeof all[k] === "string" && k !== "result");
  const r = await desktopNow()?.forIssue?.(ids.map((k) => all[k]));
  const out = { ...all };
  if (r) { ids.forEach((k, i) => { out[k] = r.texts[i]; }); if (r.version) out.version = [`Soul HE ${r.version}`, all.version].filter(Boolean).join(", "); }
  else out.version = ["Soul HE in a browser", all.version].filter(Boolean).join(", ");
  return out;
}
async function paint() {
  const now = ++turn, open = dlg.querySelector("#tellopen"), copy = dlg.querySelector("#tellcopy");
  issue = null; open.disabled = copy.disabled = true;
  for (const b of dlg.querySelectorAll("[data-result]")) b.setAttribute("aria-pressed", String(b.dataset.result === facts.result));
  let made;
  try { made = buildIssue(await scrubbed(facts)); } catch (e) { return say(`The text could not be made: ${e.message}`); }
  if (now !== turn) return;
  issue = made;
  dlg.querySelector("#telltext").textContent = made.text;
  open.disabled = !facts.result; copy.disabled = false;
  open.title = facts.result ? "" : "Pick Worked or Did not work first";
}
async function openIssue() {
  if (!issue || !facts.result) return;
  const d = desktopNow();
  if (d?.openIssue) { if (!(await d.openIssue(issue.url))) throw new Error("the program refused the address"); }
  else window.open(issue.url, "_blank", "noopener");
  say("Opened in your browser. Read it there and press Submit.");
}
// The long part, for the person to drag into the issue: what "Save a report"
// collects, plus this screen's facts
async function saveDetails() {
  const d = desktopNow(), info = (await page.info?.().catch(() => null)) || { notes: "" };
  const more = await page.details?.().catch(() => "") || "";
  const notes = clean([issue?.text, info.notes, more].filter(Boolean).join("\n\n"), 150000, { lines: true });
  if (d?.saveReport) return say(`Saved in ${await d.saveReport({ ...info, notes })}. Read it, then drag it into the issue.`);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([`Soul HE details\n\n${notes}\n`], { type: "text/plain" })); a.download = "soul-he-details.txt"; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  say("Saved as soul-he-details.txt. Read it, then drag it into the issue.");
}

// over: what the screen that asked knows better than the page (the wizard)
export function openFeedback(over) {
  if (!dlg) build();
  const own = {};
  for (const [k, v] of Object.entries(over || {})) if (v !== undefined && v !== null && v !== "") own[k] = v;
  facts = { ...(page.about?.() || {}), ...own, said: "" };
  dlg.querySelector("#tellkb").value = facts.keyboard || "";
  dlg.querySelector("#tellsaid").value = "";
  say("More to show? Save the file, read it, and drag it into the issue.");
  paint();
  if (!dlg.open) dlg.showModal();
}
