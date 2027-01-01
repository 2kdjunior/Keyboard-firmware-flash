// The numbers on the Actuation page: distances in mm that say back what was
// typed, snapping to round steps, and changing a number by typing, with the
// arrow keys or the mouse wheel. A key's travel is 255 steps on the keyboard
// (0.016 mm each on 4 mm), so 1.20 mm is step 76 or 77, never exactly 1.20.
import { toMm, toUnits } from "./protocol.mjs";

// Steps -> "1.20". A round number (0.05 apart) is shown when no step is nearer
// to it: 1.50 typed is 1.50 shown, not 1.51.
export function mmText(units, travelUm) {
  const v = toMm(units, travelUm), r = Math.round(v / 0.05) * 0.05;
  return (toUnits(r, travelUm) === units ? r : v).toFixed(2);
}
// The nearest whole step of stepMm (0: every keyboard step)
export const snap = (units, stepMm, travelUm) => (stepMm ? toUnits(Math.round(toMm(units, travelUm) / stepMm + 1e-6) * stepMm, travelUm) : units);
// One step up or down from any value, always moving
export function nudge(units, dir, stepMm, travelUm) {
  if (!stepMm) return units + dir;
  const v = +mmText(units, travelUm) / stepMm, n = (dir > 0 ? Math.floor(v + 1e-6) + 1 : Math.ceil(v - 1e-6) - 1) * stepMm;
  const t = n <= 0 ? 0 : toUnits(n, travelUm);
  return t === units ? units + dir : t;
}
// "1,2 mm" -> 1.2; null when there is no number in it
export function readNumber(text) {
  const m = /-?\d+(?:[.,]\d+)?|-?[.,]\d+/.exec(String(text));
  return m ? parseFloat(m[0].replace(",", ".")) : null;
}
// Speed: steps a ms <-> mm a second
export const speedText = (u, travelUm) => `${Math.round(toMm(u, travelUm) * 1000)} mm/s`;

// fields: [{ slider, val, speed }] (elements); o: { travelUm(), stepMm() }
export function editNumbers(fields, o) {
  for (const { slider, val, speed } of fields) {
    const lo = () => +slider.min || 0, typeMax = () => Math.max(+slider.max, +slider.dataset.typemax || 0);
    const set = (u) => {   // exact: the page rounds a drag, not a number you gave
      const v = Math.max(lo(), Math.min(typeMax(), Math.round(u)));
      if (v > +slider.max) slider.max = v;
      if (v === +slider.value) return;
      slider.value = v;
      slider.dataset.exact = "1";
      try { slider.dispatchEvent(new Event("input", { bubbles: true })); } finally { delete slider.dataset.exact; }
    };
    const step = (dir, times = 1) => { let u = +slider.value; for (let i = 0; i < times; i++) u = nudge(u, dir, speed ? 0 : o.stepMm(), o.travelUm()); set(u); };
    const keys = (e) => {
      const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 5, PageDown: -5 }[e.key];
      if (!d || e.ctrlKey || e.metaKey || e.altKey) return false;
      e.preventDefault(); step(Math.sign(d), Math.abs(d));
      return true;
    };
    slider.addEventListener("keydown", keys);
    const wheel = (e) => { if (slider.disabled || !e.deltaY) return; e.preventDefault(); step(e.deltaY < 0 ? 1 : -1); };
    val.addEventListener("wheel", wheel, { passive: false });
    slider.addEventListener("wheel", (e) => { if (document.activeElement === slider) wheel(e); }, { passive: false });
    val.classList.add("edit");
    val.tabIndex = 0;
    val.setAttribute("role", "button");
    val.title = "Click to type. The arrow keys and the mouse wheel change it too.";
    const fieldName = () => (slider.labels?.[0]?.textContent || "").replace(/\s+/g, " ").trim() || "Number";
    const nameBtn = () => {
      if (val.querySelector("input")) return;
      const shown = val.textContent.replace(/\s+/g, " ").trim();
      val.setAttribute("aria-label", shown ? `${fieldName()}, ${shown}` : fieldName());
    };
    nameBtn();
    if (typeof MutationObserver === "function") {
      const watch = new MutationObserver(nameBtn);
      watch.observe(val, { childList: true, characterData: true, subtree: true });
      // Press mode and Rapid Trigger split rename the label and can leave the number as it is
      if (slider.labels?.[0]) watch.observe(slider.labels[0], { childList: true, characterData: true, subtree: true });
    }
    const edit = (first = "") => {
      if (slider.disabled || val.querySelector("input")) return;
      const box = document.createElement("input"), was = val.textContent;
      box.type = "text"; box.inputMode = "decimal"; box.className = "valbox";
      box.setAttribute("aria-label", `${slider.labels?.[0]?.textContent || "Number"} in ${speed ? "mm a second" : "mm"}`);
      box.value = first || String(readNumber(was) ?? "");
      val.textContent = ""; val.append(box);
      box.focus(); if (!first) box.select();
      let over = false;
      const close = (take) => {
        if (over) return;
        over = true;
        const n = take ? readNumber(box.value) : null;
        val.textContent = was;
        if (n !== null && n >= 0) set(toUnits(speed ? n / 1000 : n, o.travelUm()));
      };
      box.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter") { close(true); val.focus(); }
        else if (e.key === "Escape") { close(false); val.focus(); }
        else if (e.key === "ArrowUp" || e.key === "ArrowDown") { close(true); keys(e); val.focus(); }
      });
      box.addEventListener("blur", () => close(true));
    };
    val.addEventListener("click", () => edit());
    val.addEventListener("keydown", (e) => {
      if (e.target !== val || keys(e)) return;
      if (e.key === "Enter" || e.key === " " || e.key === "F2") { e.preventDefault(); edit(); }
      else if (/^[\d.,]$/.test(e.key) && !e.ctrlKey && !e.metaKey) { e.preventDefault(); edit(e.key); }
    });
  }
}
