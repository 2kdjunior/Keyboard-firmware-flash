// The first minutes after an install, on the Actuation page: pick a setup,
// check the keys, done. The setup comes first because it sets every key; the
// check then only lifts the keys whose sensor needs more room. Uses the Quick
// setups that are already there and "Check my keys" itself (its box moves
// here while it is the step to do, and back to Settings after).
const CSS = `
  #firstrun { border:1px solid var(--line); border-radius:12px; padding:12px 16px; margin:0 0 12px; }
  #firstrun .stepline { margin:0; align-items:center; }
  #firstrun .stepline .was { opacity:.6; }
  #firstrun .stepline .grow { flex:1; }
  #firstrun #calibbox { margin:12px 0 0; }
`;

export function createFirstRun(ctx) {
  const { $ } = ctx, box = $("firstrun"), calib = $("calibbox");
  document.head.append(Object.assign(document.createElement("style"), { textContent: CSS }));
  const home = document.createComment("Check my keys goes back here");
  calib.before(home);
  let step = "";   // "", "setup", "check"

  const back = () => { if (box.contains(calib)) home.after(calib); };
  const setup = () => document.querySelector(".preset.on button")?.firstChild.textContent;   // the one that is on now
  function draw() {
    box.classList.toggle("hidden", !step);
    if (step !== "check") back();
    if (!step) { box.innerHTML = ""; return; }
    const cls = (s) => (s === step ? "now" : step === "check" ? "was" : "");
    if (!box.querySelector(".stepline")) box.innerHTML = `<div class="stepline"></div>`;
    box.querySelector(".stepline").innerHTML = `<span class="${cls("setup")}"><i>1</i>Pick a quick setup below</span>
      ${ctx.v208 ? `<span class="${cls("check")}"><i>2</i>Check my keys (20 seconds)</span>` : ""}<span class="grow"></span>
      <button class="small" id="firstskip" type="button">${step === "setup" && ctx.v208 ? `Keep ${setup() || "my settings"}, next` : "Done"}</button>`;
    $("firstskip").addEventListener("click", () => (step === "setup" ? next() : stop()));
    if (step === "check" && ctx.page() === "keys" && !box.contains(calib)) box.append(calib);
  }
  function next() { step = ctx.v208 ? "check" : ""; draw(); }
  function stop() { step = ""; draw(); }

  // A setup was put on every key: on to the check
  ctx.undoAll.onChange(() => { if (step === "setup" && (ctx.undoAll.of("quick") || ctx.undoAll.of("game"))) next(); });
  // The points of the check are on the keys: finished
  calib.addEventListener("calibused", stop);
  return {
    start() { step = "setup"; draw(); },
    page() { if (step) { if (ctx.page() !== "keys") back(); draw(); } },
    refresh() { if (step === "setup") draw(); }, connect() {},
    stop,
  };
}
