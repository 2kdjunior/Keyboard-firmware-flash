// "Your switches" (command 0xBD, fw/src/matrix.c matrix_travel_command): which
// magnetic switches are in the keyboard, so that the depths in mm are the real
// ones. The keyboard knows only the magnet's strength at the top and at the
// bottom; the way between them is a curve with one number, k, and the full
// travel, and both are the switch's own. They can't be measured from the
// keys (why: docs/PROTOCOL.md, "Travel curve"), so they are picked here.
//
// k comes from the magnet strength at the top and at the bottom that the maker
// or a shop publishes (core/bench/switch_curves.py), good to about 10 to 15 %
// between magnets. k 0 is the standard curve, libhmk's fit to GEON Raw HE
// (8.5; the same sum from its published numbers gives 6.4, up to 0.1 mm apart).
// Where no magnet numbers are published only the travel is known.
// Nothing here was measured on a keyboard.
export const CMD_TRAVEL = 0xbd;

// k in eighths and travel in 20 um, as the firmware takes them
export const SWITCHES = [
  { id: "std", name: "Standard (4.0 mm)", k8: 0, t20: 0, src: "" },
  { id: "geonraw", name: "GEON Raw HE", k8: 0, t20: 170, src: "3.4 mm: geon.works, divinikey.com. The standard curve was measured on these" },
  { id: "jade", name: "Gateron Magnetic Jade / Jade Pro (3.5 mm)", k8: 75, t20: 175, src: "120 to 700 gauss, 3.5 mm: us.maxgaming.com" },
  { id: "jade32", name: "Gateron Magnetic Jade (3.2 mm)", k8: 71, t20: 160, src: "125 to 700 gauss, 3.2 mm: us.maxgaming.com" },
  { id: "ks20", name: "Gateron KS-20 White", k8: 140, t20: 205, src: "102 to 905 gauss, 4.1 mm: gateron.com" },
  { id: "astroaim", name: "Akko AstroAim", k8: 85, t20: 175, src: "110 to 720 gauss, 3.5 mm: akkogear.eu" },
  { id: "raed", name: "AEBoards Raed", k8: 142, t20: 195, src: "100 to 900 gauss, 3.9 mm: mechanicalkeyboards.com" },
  { id: "ttckom", name: "TTC King of Magnetic", k8: 0, t20: 170, src: "3.4 mm: kbd.news. No magnet numbers published", travelOnly: true },
];

const parse = (r) => ({ k8: r[1], t20: r[2] });
export const readSwitch = (kb) => kb.cmd(CMD_TRAVEL, 0).then(parse);
// Every key keeps firing where the finger knows it ([4] = 1): its number in
// mm changes, not its place
export const writeSwitch = (kb, s) => kb.cmd(CMD_TRAVEL, 1, s.k8, s.t20, 1).then(parse);
// The one in the list, or null for a pair of numbers this list doesn't have
export const findSwitch = (now) => SWITCHES.find((s) => s.k8 === now.k8 && s.t20 === now.t20) || null;

// Travel in mm at a share x (0..1) of the way the reading goes from rest to
// bottom, as the keyboard works it out
export function depthMm(s, x) {
  const k = s.k8 ? s.k8 / 8 : 8.49;
  return ((s.t20 || 200) / 50) * Math.log1p(k * x) / Math.log1p(k);
}
// The number the program showed as mm before, now that s is picked
export function realMm(s, mm) {
  const k = 8.49;
  return depthMm(s, Math.expm1((mm / 4) * Math.log1p(k)) / k);
}

// A key's point (0..255 of its travel) at the same reading on another curve
const kOf = (k8) => (k8 ? k8 / 8 : 8.49);
export function movePoint(u, from, to) {
  if (!u || from === to) return u;
  const a = kOf(from), b = kOf(to);
  return Math.max(1, Math.round((255 * Math.log1p((b * Math.expm1((u / 255) * Math.log1p(a))) / a)) / Math.log1p(b)));
}
// A saved profile (share.mjs; sw = the curve it was made with, 0 or missing:
// the standard one) for a keyboard on curve sw: every key fires at the same
// place, as when the switch is picked
export function onCurve(o, sw) {
  const from = o.sw || 0, to = sw || 0;
  if (from === to) return o;
  const mv = (u) => movePoint(u, from, to);
  return { ...o, sw: to,
    act: o.act.map((a) => ({ ...a, point: Math.max(4, Math.min(250, mv(a.point))) })),
    soul: o.soul.map((s) => ({ ...s, topDz: Math.min(mv(s.topDz), 200 - s.bottomDz), itPoint: Math.max(4, mv(s.itPoint)),
      itSpeed: s.itPoint ? Math.max(3, Math.min(255, Math.round((s.itSpeed * mv(s.itPoint)) / s.itPoint))) : s.itSpeed })) };
}

// The box in Test, Check keys. ctx.setTravel(info) puts the new travel into
// the page and reads the keys again
export function createSwitchPick(ctx) {
  const { $ } = ctx;
  const box = $("switchbox");
  let now = null, busy = false;

  function render() {
    if (!box) return;
    box.classList.toggle("hidden", !now);
    if (!now) { box.innerHTML = ""; return; }
    const cur = findSwitch(now);
    box.innerHTML = `<div class="lrow"><div><b>Your switches</b><small>So the depths in mm are the real ones.</small></div>
      <select id="swpick" aria-label="Your switches">${cur ? "" : `<option value="" selected>Another switch</option>`}${SWITCHES.map((s) =>
        `<option value="${s.id}"${s === cur ? " selected" : ""}>${s.name}</option>`).join("")}</select></div>
      <details class="tuck"><summary>How it works</summary>
        <p class="note">Every key keeps firing at the same place. Only the numbers change, for example from 1.00 to ${realMm(SWITCHES[1], 1).toFixed(2)} mm with GEON Raw HE. Rapid Trigger distances keep their setting, so check them after you pick.</p>
        <p class="note">Not sure, or not in the list? Leave it on Standard. The keyboard can't tell which switch it has: pressing a key slowly shows it the top and the bottom, not what lies between.</p>
        <p class="note">${cur?.src ? `Worked out from published numbers (${cur.src}). ` : ""}Not measured on a keyboard. ${cur?.travelOnly ? "Only the full travel is known for this one." : "Expect about 0.1 mm either way."}</p>
      </details>`;
    $("swpick").disabled = busy;
    $("swpick").addEventListener("change", pick);
  }
  async function pick() {
    const s = SWITCHES.find((x) => x.id === $("swpick").value);
    if (!s || busy) return;
    busy = true; $("swpick").disabled = true;
    try {
      now = await writeSwitch(ctx.kb, s);
      await ctx.setTravel(now);
      ctx.status(`Switches set to ${s.name}. Your keys fire where they did; the numbers are new.`, "ok");
    } catch (e) { ctx.status("Could not set the switches: " + e.message, "bad"); }
    busy = false; render();
  }
  return {
    async connect() {
      now = null;
      const kb = ctx.kb;
      if (kb && (await kb.soulInfo()).switches) now = await readSwitch(kb).catch(() => null);
      ctx.useCurve(now?.k8 || 0);
      render();
    },
    refresh() { if (!ctx.kb && now) { now = null; render(); } },
  };
}
