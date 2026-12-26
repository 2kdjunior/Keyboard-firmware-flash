// The frame around the pages (3.0): the toast that says what just happened,
// the profile buttons, the "?" popovers and the keyboard menu, and the place
// where the add-a-keyboard wizard mounts. Nothing here talks to a keyboard.

// The add-a-keyboard wizard: app/addkb/index.mjs, export mountAddKb(el, ctx).
// It may take any maker's box (by id) out of #kbboxes. Without it the page
// shows #kbboxes as it is.
const ADDKB = "../addkb/index.mjs";

export function createShell({ $, goPage }) {
  // What just happened: an answer goes away by itself, a problem stays until
  // the next message or a click
  let timer = 0;
  function status(text, kind = "") {
    const s = $("status");
    clearTimeout(timer);
    s.textContent = text; s.className = kind;
    if (text && kind !== "bad") timer = setTimeout(() => s.classList.add("gone"), Math.max(4000, text.length * 65));
  }
  $("status").addEventListener("click", () => $("status").classList.add("gone"));

  // Popovers open under the button that opened them, inside the window
  document.querySelectorAll("[popover]").forEach((p) => {
    const by = document.querySelector(`[popovertarget="${p.id}"]`);
    const place = () => {
      const b = by.getBoundingClientRect(), w = p.offsetWidth, h = p.offsetHeight, menu = p.classList.contains("menu");
      const x = menu ? b.left : b.left + b.width / 2 - w / 2, below = b.bottom + 8;
      p.style.left = `${Math.max(12, Math.min(x, innerWidth - w - 12))}px`;
      p.style.top = `${below + h > innerHeight - 12 && b.top - h - 8 > 0 ? b.top - h - 8 : below}px`;
    };
    by.setAttribute("aria-expanded", "false");
    p.addEventListener("toggle", (e) => { const open = e.newState === "open"; by.setAttribute("aria-expanded", String(open)); if (open) place(); });
    addEventListener("resize", () => p.hidePopover());
  });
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

  // The wizard, loaded once
  let wizard = null;
  const addKb = () => (wizard ??= import(ADDKB).then(async (m) => { await m.mountAddKb($("addkb"), { boxes: $("kbboxes"), status, goPage }); return true; }).catch((e) => {
    if (!/fetch|import|find|resolve/i.test(e?.message || "")) console.error(e);
    $("addkb").innerHTML = "";
    return false;
  }));
  $("addother").addEventListener("click", async () => {
    goPage("home");
    document.body.classList.add("adding");
    const el = (await addKb()) ? $("addkb") : $("moreways");
    $("moreways").open = el === $("moreways");
    el.scrollIntoView({ block: "start" });
  });

  return { status, profiles, addKb };
}
