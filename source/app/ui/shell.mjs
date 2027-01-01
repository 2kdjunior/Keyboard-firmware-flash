// The frame around the pages (3.0): the toast that says what just happened,
// the profile buttons, the "?" popovers and the keyboard menu, and the place
// where the add-a-keyboard wizard mounts. Nothing here talks to a keyboard.

// The add-a-keyboard wizard: app/addkb/. It draws in <section id="addkb"> and
// may take any maker's box (by id) into itself while it needs it. Without it,
// or with ?boxes in the address (page tests), the page shows the boxes as they are.

// The keyboard picture is one Tab stop (on), or none where a key does nothing
export function pictureStop(el, on = !!el.dataset.stop) {
  if (on) el.dataset.stop = "1"; else delete el.dataset.stop;
  const keys = [...el.querySelectorAll(".k")], at = keys.find((d) => d.dataset.at) || keys[0];
  for (const d of keys) d.tabIndex = on && d === at ? 0 : -1;
}
// The arrow keys go to the nearest key that way
function arrows(el) {
  el.addEventListener("focusin", (e) => {
    const d = e.target.closest(".k"); if (!d) return;
    el.querySelectorAll(".k[data-at]").forEach((x) => { if (x !== d) delete x.dataset.at; });
    d.dataset.at = "1"; if (el.querySelector('.k[tabindex="0"]')) pictureStop(el, true);
  });
  el.addEventListener("keydown", (e) => {
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], from = e.target.closest(".k");
    if (!way || !from || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    const mid = (d) => { const r = d.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, r.width, r.height]; }, [x, y, , h] = mid(from);
    let best = null, least = Infinity;
    for (const d of el.querySelectorAll(".k")) {
      const [a, b, w] = mid(d), along = (a - x) * way[0] + (b - y) * way[1];
      if (d === from || along < h / 4) continue;
      // up and down: a wide key is as near as its nearest edge
      const across = way[0] ? Math.abs(b - y) : Math.max(0, Math.abs(a - x) - w / 2 + h / 2);
      if (way[0] && across > h * 0.6) continue;
      const far = way[0] ? along + across * 3 : along * 3 + across;
      if (far < least) { least = far; best = d; }
    }
    best?.focus();
  });
}
// A card that is drawn again keeps the focus on the same button
function keepFocus() {
  const sign = (e) => [e.tagName, ...[...e.attributes].filter((a) => /^data-(?!at$)|^(name|value|for|popovertarget)$/.test(a.name)).map((a) => `${a.name}=${a.value}`)].join("|") + (e.tagName === "SUMMARY" || !e.attributes.length ? e.textContent : "");
  let last = null;
  document.addEventListener("focusin", ({ target: e }) => {
    if (e.closest("#kb, dialog")) return void (last = null);
    const box = e.parentElement?.closest("[id]"), s = sign(e);
    last = { e, id: e.id, box: box?.id, s, n: box ? [...box.querySelectorAll(e.tagName)].filter((x) => sign(x) === s).indexOf(e) : 0 };
  });
  // left by itself or by a click: nothing to bring back
  document.addEventListener("focusout", ({ target: e }) => queueMicrotask(() => { if (last?.e === e && e.isConnected) last = null; }));
  document.addEventListener("pointerdown", (e) => { if (last && !last.e.contains(e.target)) last = null; }, true);
  new MutationObserver(() => {
    if (!last || last.e.isConnected) return;
    const { id, box, s, n } = last; last = null;
    if (document.activeElement && document.activeElement !== document.body) return;
    const e = id ? document.getElementById(id) : [...(document.getElementById(box)?.querySelectorAll(s.split("|")[0].replace(/[^A-Z0-9].*/, "")) || [])].filter((x) => sign(x) === s)[n];
    if (e && !e.disabled) e.focus({ preventScroll: true });
  }).observe(document.getElementById("pages"), { childList: true, subtree: true });
}

export function createShell({ $, goPage }) {
  arrows($("kb")); keepFocus();
  // The arrow keys go along the rail and the small tabs, Enter opens one
  document.querySelectorAll("[role=tablist]").forEach((list) => list.addEventListener("keydown", (e) => {
    const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key], all = [...list.querySelectorAll("[role=tab]:not(:disabled)")].filter((b) => b.checkVisibility());
    const i = all.indexOf(e.target);
    if (!d || i < 0 || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault(); all[(i + d + all.length) % all.length].focus();
  }));
  // What just happened: an answer goes away by itself, a problem stays until
  // the next message or a click
  let timer = 0;
  function status(text, kind = "") {
    const s = $("status");
    clearTimeout(timer);
    if (kind === "bad" && /null \(reading|undefined \(reading|Failed to (?:write|read|execute '\w+' on 'HIDDevice')/.test(text)) text = "The keyboard went away. Plug it in and try again.";   // a click after the cable came out
    s.textContent = text; s.className = kind;
    if (text) s.setAttribute("aria-label", kind === "bad" ? `${text} Click to dismiss.` : text);
    else s.removeAttribute("aria-label");
    if (text && kind !== "bad") timer = setTimeout(() => s.classList.add("gone"), Math.max(4000, text.length * 65));
  }
  $("status").addEventListener("click", () => $("status").classList.add("gone"));

  // Popovers open under the button that opened them, inside the window. One
  // listener for all of them, so one that is drawn later works too.
  const opener = (p) => document.querySelector(`[popovertarget="${p.id}"]`);
  document.addEventListener("toggle", (e) => {
    const p = e.target, by = p.popover ? opener(p) : null;
    if (!by) return;
    const open = e.newState === "open";
    by.setAttribute("aria-expanded", String(open));
    if (!open) return;
    const b = by.getBoundingClientRect(), w = p.offsetWidth, h = p.offsetHeight;
    const x = p.classList.contains("menu") ? b.left : b.left + b.width / 2 - w / 2, below = b.bottom + 8, above = b.top - h - 8;
    p.style.left = `${Math.max(12, Math.min(x, innerWidth - w - 12))}px`;
    // (above with less than 12 px to the window's top: at 12, as on every other
    // side; it slides in from 4 px higher, so nearer than that it started outside)
    p.style.top = `${below + h <= innerHeight - 12 ? below : above >= 12 ? above : above > 0 ? 12 : Math.max(12, innerHeight - h - 12)}px`;
  }, true);
  document.querySelectorAll("[popovertarget]").forEach((b) => b.setAttribute("aria-expanded", "false"));
  const closeAll = () => document.querySelectorAll(":popover-open").forEach((p) => p.hidePopover());
  addEventListener("resize", closeAll);
  document.querySelector(".app").addEventListener("scroll", closeAll, { passive: true });
  $("devmenu").addEventListener("click", (e) => { if (e.target.closest("button")) $("devmenu").hidePopover(); });
  document.querySelectorAll("[data-go]").forEach((b) => b.addEventListener("click", () => goPage(b.dataset.go)));

  // Profile: one button each; the select behind them is what the page reads
  function profiles() {
    const sel = $("profile"), seg = $("profseg");
    if (seg.childElementCount !== sel.options.length)
      seg.innerHTML = [...sel.options].map((o) => `<button type="button" data-prof="${o.value}" aria-label="Profile ${o.text}">${o.text}</button>`).join("");
    seg.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.prof === sel.value)));
  }
  $("profseg").addEventListener("click", (e) => {
    const b = e.target.closest("[data-prof]"), sel = $("profile");
    if (!b || sel.disabled || b.dataset.prof === sel.value) return;
    sel.value = b.dataset.prof; sel.dispatchEvent(new Event("change"));
  });

  // The wizard, loaded once. hooks: what it may ask of the page (scan,
  // connectSoul, link, soul, findAgain, done)
  let wizard = null, wiz = null, busy = false;
  async function load(hooks) {
    if (new URLSearchParams(location.search).has("boxes")) return false;
    for (const get of [() => import("../addkb/addkb.mjs")]) {
      let m = null;
      try { m = await get(); } catch (e) { if (!/fetch|resolve|import/i.test(e?.message || "")) console.error(e); continue; }
      if (m.setAddKbPage) wiz = m.setAddKbPage(hooks); else await m.mountAddKb($("addkb"), { page: hooks });
      document.body.classList.add("wizard");
      // Busy: past the point where the owner chose to put Soul on something
      const look = () => { const s = $("addkb").querySelector("[data-screen]")?.dataset.screen; if (s && !/^(wait|pick|found|never|settings|start|finder|keys|done)$/.test(s)) busy = true; };
      new MutationObserver(look).observe($("addkb"), { childList: true }); look();
      return true;
    }
    return false;
  }
  const leave = () => { busy = false; document.body.classList.remove("adding"); };
  const addKb = (hooks) => (wizard ??= load({ ...hooks, leave, done: () => { leave(); hooks.done(); } }));
  // The wizard is at work: what it saves on the way is not for the owner to look at
  const guiding = () => { const a = $("addkb"); return !!a.offsetParent && !!a.querySelector('[data-screen="save"], [data-screen="install"]'); };
  // The key finder just ended in the wizard: its last step, press every key, comes
  // next, also when Soul was put on another day
  function stay() { if ($("addkb").offsetParent) busy = true; }
  // The keyboard waits for its firmware: its card on the page says how to go on,
  // so the wizard lets go of it
  function letGo() { if (wiz?.leave) wiz.leave(); else leave(); }
  // A Soul keyboard connected: true when the wizard put it there and still has steps to show
  function wizardStays() { document.body.classList.toggle("adding", busy); return busy; }
  $("addother").addEventListener("click", async () => {
    document.body.classList.add("adding");
    goPage("home");
    const el = (await wizard) ? $("addkb") : $("moreways");
    await wiz?.add?.();
    $("moreways").open = el === $("moreways");
    el.scrollIntoView({ block: "start" });
  });

  return { status, profiles, addKb, stay, letGo, wizardStays, guiding };
}
