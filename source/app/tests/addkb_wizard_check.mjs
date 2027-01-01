// Add-keyboard wizard checks that do not need a browser.
// The brand-box save button must stay usable while the stock copy is checked,
// and a keyboard choice that finishes late must not put the previous keyboard back.
// usage: node addkb_wizard_check.mjs
import { keyOf, sha256, b64 } from "../addkb/store.mjs";

let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log("FAIL", m); } else console.log("ok  ", m); };
const nap = (ms) => new Promise((r) => setTimeout(r, ms));

// A small document: enough of the wizard's screens, and no more.
function installDom() {
  const byId = new Map();
  class El {
    constructor(tag) {
      this.tagName = String(tag).toUpperCase();
      this.children = [];
      this.parent = null;
      this.attrs = {};
      this.dataset = {};
      this.style = {};
      this.className = "";
      this.disabled = false;
      this.onclick = null;
      this._html = "";
      this._text = "";
      this.listeners = {};
      const self = this;
      this.classList = {
        add: (...c) => { self.className = [...new Set([...self.className.split(/\s+/).filter(Boolean), ...c])].join(" "); },
        contains: (c) => self.className.split(/\s+/).includes(c),
        remove: (...c) => { self.className = self.className.split(/\s+/).filter((x) => x && !c.includes(x)).join(" "); },
      };
    }
    get id() { return this.attrs.id || ""; }
    set id(v) { this.attrs.id = v; byId.set(v, this); }
    get isConnected() { let e = this; while (e) { if (e === doc.body || e === doc.head || e === root) return true; e = e.parent; } return false; }
    get offsetParent() { return this.parent; }
    get textContent() {
      if (this.children.length) return this.children.map((c) => c.textContent).join("");
      return this._text;
    }
    set textContent(v) { this._text = String(v ?? ""); this.children = []; this._html = ""; }
    setAttribute(k, v) { this.attrs[k] = String(v); if (k === "id") this.id = v; if (k.startsWith("data-")) this.dataset[k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = String(v); }
    getAttribute(k) { return this.attrs[k] ?? null; }
    hasAttribute(k) { return k in this.attrs; }
    append(...nodes) { for (const n of nodes) { if (typeof n === "string") { const t = new El("#text"); t._text = n; n = t; } n.parent = this; this.children.push(n); } }
    appendChild(n) { this.append(n); return n; }
    before(n) { const p = this.parent; if (!p) return; const i = p.children.indexOf(this); n.parent = p; p.children.splice(i, 0, n); }
    replaceWith(n) { const p = this.parent; if (!p) return; const i = p.children.indexOf(this); n.parent = p; p.children[i] = n; this.parent = null; }
    get innerHTML() { return this._html; }
    set innerHTML(html) {
      this._html = String(html);
      this.children = [];
      parse(this._html, this);
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    querySelectorAll(sel) {
      const out = [];
      const walk = (e) => { for (const c of e.children) { if (match(c, sel)) out.push(c); walk(c); } };
      walk(this);
      return out;
    }
    closest(sel) { let e = this; while (e) { if (match(e, sel)) return e; e = e.parent; } return null; }
    addEventListener(t, f) { (this.listeners[t] ||= []).push(f); }
    removeEventListener() {}
    click() { this.onclick?.(); }
    focus() {}
    scrollIntoView() {}
    getBoundingClientRect() { return { top: 0 }; }
  }
  const match = (e, sel) => {
    if (sel.startsWith("#")) return e.id === sel.slice(1);
    if (sel.startsWith(".")) {
      const [cls, rest] = sel.slice(1).split(":");
      if (!e.classList.contains(cls)) return false;
      if (rest === "not([disabled])") return !e.disabled;
      return !rest;
    }
    const data = sel.match(/^\[data-([a-z-]+)(?:=['"]?([^'"\]]+)['"]?)?\]$/);
    if (data) {
      const key = data[1].replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      return data[2] == null ? key in e.dataset : e.dataset[key] === data[2];
    }
    return e.tagName === sel.toUpperCase();
  };
  const parse = (html, into) => {
    const re = /<!--[\s\S]*?-->|<\/?([a-zA-Z0-9]+)([^>]*)>|([^<]+)/g;
    const stack = [into];
    let m;
    while ((m = re.exec(html))) {
      if (m[0].startsWith("<!--")) continue;
      if (m[3] != null) { const t = new El("#text"); t._text = m[3]; stack.at(-1).append(t); continue; }
      const tag = m[1].toLowerCase();
      if (m[0][1] === "/") { if (stack.length > 1) stack.pop(); continue; }
      const el = new El(tag);
      for (const a of m[2].matchAll(/([^\s=]+)(?:=(?:"([^"]*)"|'([^']*)'|(\S+)))?/g)) {
        const v = a[2] ?? a[3] ?? a[4] ?? "";
        if (a[1] === "class") el.className = v;
        else if (a[1] === "disabled") el.disabled = true;
        else el.setAttribute(a[1], v);
      }
      stack.at(-1).append(el);
      if (!/^(br|img|input|hr|meta|link)$/.test(tag) && !m[0].endsWith("/>")) stack.push(el);
    }
  };
  const doc = {
    body: new El("body"),
    head: new El("head"),
    createElement: (t) => new El(t),
    createComment: () => new El("#comment"),
    getElementById: (id) => byId.get(id) || null,
    querySelector(sel) { return this.body.querySelector(sel) || root.querySelector(sel); },
  };
  const root = new El("section");
  root.id = "addkb";
  root.setAttribute("data-manual", "");
  doc.body.append(root);
  const store = new Map();
  globalThis.document = doc;
  globalThis.window = globalThis;
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
  };
  globalThis.MutationObserver = class { observe() {} disconnect() {} };
  globalThis.addEventListener = () => {};
  globalThis.removeEventListener = () => {};
  const hid = [];
  const listeners = { connect: [], disconnect: [] };
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: {
    hid: {
      getDevices: async () => [...hid],
      requestDevice: async () => [],
      addEventListener: (t, f) => listeners[t]?.push(f),
    },
    usb: undefined,
  } });
  return { root, hid, store, doc };
}

const dev = (vid, pid, name) => ({
  vendorId: vid, productId: pid, productName: name, opened: false,
  collections: [{ usagePage: 1, usage: 6 }, { usagePage: 0xff00, usage: 1 }],
  async open() { this.opened = true; }, async close() { this.opened = false; },
  addEventListener() {}, removeEventListener() {},
});

const screen = (root) => root.querySelector(".akb")?.dataset.screen || "";
const goBtn = (root) => root.querySelector(".akb-go");

async function until(test, ms = 2000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (test()) return true; await nap(20); }
  return false;
}

const { root, hid, store } = installDom();
const { mountAddKb } = await import("../addkb/addkb.mjs");
const devs = document.createElement("div");
devs.id = "devs";
const saveBtn = document.createElement("button");
saveBtn.textContent = "Save the stock firmware";
devs.append(saveBtn);
document.body.append(devs);

const MAD = { vid: 0x373b, pid: 0x1123, name: "MADLIONS MAD68 HE V2" };
const OTHER = { vid: 0x373b, pid: 0x1124, name: "MADLIONS MAD68 HE V2 RGB" };
const key = keyOf(MAD.vid, MAD.pid);

// 1. A late stock check must not draw the keyboard that is no longer chosen.
// The wizard only looks again while it is still on the first step.
const bytes = new Uint8Array(64).fill(7);
store.set(`soulhe-addkb-stock-${key}`, JSON.stringify({ b64: b64(bytes), sha256: await sha256(bytes), size: bytes.length, base: 0 }));
let release;
const digest = crypto.subtle.digest.bind(crypto.subtle);
crypto.subtle.digest = (...args) => new Promise((resolve, reject) => {
  release = () => digest(...args).then(resolve, reject);
});
hid.push(dev(MAD.vid, MAD.pid, MAD.name));
const ui = mountAddKb(root, { hid: navigator.hid, usb: null, storage: localStorage, ms: { tick: 30, settle: 20, poll: 10 } });
ok(await until(() => typeof release === "function"), "the learned copy check starts");
// The cable comes out while that check is still waiting. The look that follows
// must stay on screen when the older choice finishes.
hid.length = 0;
await ui.refresh();
ok(screen(root) === "wait", "unplugged while the copy is checked: asks to plug in");
release();
crypto.subtle.digest = digest;
await nap(40);
ok(screen(root) === "wait", "the older choice does not put the previous keyboard back");
ok(ui.state.screen === "wait", "and the wizard stays where the newer look left it");

// 2. Brand-box save: the big button must become usable when nothing is saved yet.
store.delete(`soulhe-addkb-stock-${key}`);
hid.push(dev(OTHER.vid, OTHER.pid, OTHER.name));
await ui.refresh();
ok(await until(() => screen(root) === "found"), "the keyboard still on the cable is the one shown");
root.querySelector(".akb-go").click();
ok(await until(() => screen(root) === "save"), "Start opens the save screen");
ok(await until(() => { const b = goBtn(root); return b && !b.disabled && /Save my stock firmware/.test(b.textContent); }), "save button is enabled before the stock copy exists");
ok(screen(root) === "save", "and the wizard stays on save until the copy is kept");

console.log(bad ? `${bad} FAILED` : `all ${n} checks passed`);
process.exit(bad ? 1 : 0);
