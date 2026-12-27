// The frame around the pages (3.0): the toast that says what just happened,
// the profile buttons, the "?" popovers and the keyboard menu, and the place
// where the add-a-keyboard wizard mounts. Nothing here talks to a keyboard.

// The add-a-keyboard wizard: app/addkb/. It draws in <section id="addkb"> and
// may take any maker's box (by id) into itself while it needs it. Without it,
// or with ?boxes in the address (page tests), the page shows the boxes as they are.

export function createShell({ $, goPage }) {
  // What just happened: an answer goes away by itself, a problem stays until
  // the next message or a click
  let timer = 0;
  function status(text, kind = "") {
    const s = $("status");
    clearTimeout(timer);
    if (kind === "bad" && /null \(reading|undefined \(reading|Failed to (?:write|read|execute '\w+' on 'HIDDevice')/.test(text)) text = "The keyboard went away. Plug it in and try again.";   // a click after the cable came out
    s.textContent = text; s.className = kind;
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
    const x = p.classList.contains("menu") ? b.left : b.left + b.width / 2 - w / 2, below = b.bottom + 8;
    p.style.left = `${Math.max(12, Math.min(x, innerWidth - w - 12))}px`;
    p.style.top = `${below + h > innerHeight - 12 && b.top - h - 8 > 0 ? b.top - h - 8 : below}px`;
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

  return { status, profiles, addKb, wizardStays, guiding };
}
