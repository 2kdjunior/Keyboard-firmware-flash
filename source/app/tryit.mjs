// "Try it" on the Actuation page, next to the sliders: the key you press, live.
// A bar from the top of the key (left) to the floor (right) fills as the key
// goes down, with a mark where a fast press fires, where a slow one fires and
// where it lets go. The marks are the numbers on the page (also before they are
// saved); pressed or not is what the keyboard itself says, so it follows the
// saved ones. It only reads (0xCA), and only while this page is in view.
// In words: was that a fast or a slow press, and did it press again without
// coming all the way up. The line under it asks for the kind you have not done
// yet. The pretend keyboard does all of them on one key, over and over.
import { addStyle, esc } from "./ui208.mjs";
import { mmText } from "./tune.mjs";

export const AWAKE = 6;     // travel (0-255) from which a key counts as moving
const FAST_MS = 33, IDLE_MS = 110, KEEP_MS = 4000;

// Where key settings { act, soul } fire and let go, in travel steps.
// peak: how deep this press went. fast null: only one point
export function pointsOf({ act, soul }, { lowest = null, ultraPoint = 6 } = {}, peak = 0) {
  const slow = lowest ? Math.min(lowest.firm, act.point) : act.point;
  const early = lowest ? lowest.point : soul.ultra ? ultraPoint : soul.intent ? soul.itPoint : null;
  const fast = early !== null && early < slow ? early : null;
  const lift = act.rtDown ? act.rtUp || act.rtDown : fast !== null ? soul.itLift : 0;
  const first = fast ?? slow;
  // Without Rapid Trigger a key lets go a little above where it fired
  const letgo = peak < first ? null : lift ? Math.max(0, peak - lift) : Math.max(0, first - Math.min(6, first >> 1));
  return { fast, slow, letgo };
}

// What one key does, in words. p: pointsOf, rt: Rapid Trigger on, mm(steps) -> "1.80"
export function createStory() {
  let fired = "", again = false, was = false, from = 0, n = 0, peak = 0, last = "";
  const did = new Set();
  return {
    did,
    step({ travel, pressed, byIntent }, p, rt, t, mm) {
      if (!pressed && travel <= AWAKE) {
        if (n) {
          // a quick tap can fall between two readings: only a press seen from start to end did not fire
          last = fired ? (p.fast === null ? `fired at ${mm(p.slow)} mm` : `${fired} press, fired at ${mm(fired === "fast" ? p.fast : p.slow)} mm`) + (again ? ", and pressed again" : "")
            : n >= 4 && t - from >= 150 && peak < p.slow - 2 ? "not deep enough, did not fire" : "let go";
          fired = ""; again = was = false; n = peak = 0;
        }
        return last;
      }
      if (!n++) from = t;
      peak = Math.max(peak, travel);
      if (pressed && !was) {
        if (fired) { again = true; did.add("again"); }
        else { fired = byIntent && p.fast !== null ? "fast" : "slow"; did.add(fired); }
      }
      was = pressed;
      if (pressed) return again ? "pressed again, without coming up" : p.fast === null ? `fired at ${mm(p.slow)} mm` : `${fired} press, fired at ${mm(fired === "fast" ? p.fast : p.slow)} mm`;
      if (fired) return rt ? "let go, and still half down" : "let go";
      return p.fast !== null && travel > p.fast + 4 && t - from >= 60 ? `slow, so it waits for ${mm(p.slow)} mm` : "going down, not fired yet";
    },
    // The next thing to try, until you did each once
    next: (p, rt) => (p.fast !== null && !did.has("slow") ? "Press a key slowly." : p.fast !== null && !did.has("fast") ? "Now press it fast." : rt && !did.has("again") ? "Now hold it, lift it a little and push it down again." : ""),
  };
}

// The pretend keyboard's example: slow, fast, then a lift and a push. ms -> a reading
const EXAMPLE = [[0, 0], [1500, 235, "slow"], [2100, 235], [2500, 0], [3700, 0], [3790, 235, "fast"], [4600, 235], [5000, 0], [6200, 0], [6290, 235, "fast"], [6900, 235], [7500, 130], [8100, 130], [8500, 235], [9000, 235], [9400, 0], [10600, 0]];
export function createExample() {
  let down = false, by = false, turn = 0, before = -1;
  return (ms, p, rt) => {
    const t = ms % EXAMPLE.at(-1)[0], i = Math.max(1, EXAMPLE.findIndex(([at]) => at > t)), [a, x] = EXAMPLE[i - 1], [b, y, how] = EXAMPLE[i];
    const travel = Math.round(x + ((y - x) * (t - a)) / (b - a)), first = how === "slow" || p.fast === null ? p.slow : p.fast;
    if (t < before) { down = false; turn = 0; } before = t;
    if (!travel) { down = false; turn = 0; }
    else if (down) { turn = Math.max(turn, travel); if (travel <= (rt.up ? turn - rt.up : first - Math.min(6, first >> 1))) { down = false; turn = travel; } }
    else if (turn && rt.down) { turn = Math.min(turn, travel); if (travel >= turn + rt.down) { down = true; turn = travel; } }
    else if (!turn && travel >= first) { down = true; by = how === "fast" && p.fast !== null; turn = travel; }
    return { travel, pressed: down, byIntent: down && by };
  };
}

addStyle("tune-tryit", `
  #tryit { margin-top:22px; padding-top:14px; border-top:1px solid var(--line); }
  #tryit .ti-head { display:flex; align-items:baseline; gap:10px; font-size:13.5px; min-height:22px; }
  #tryit .ti-head b { font-weight:600; } #tryit .ti-head span { color:var(--dim); } #tryit .ti-head .ti-now { margin-left:auto; font-size:15px; color:var(--text); font-variant-numeric:tabular-nums; }
  #tryit .ti-bar { position:relative; height:14px; margin:8px 0 4px; border-radius:7px; background:var(--side); overflow:hidden; }
  #tryit .ti-bar i { position:absolute; inset:0; transform-origin:left; transform:scaleX(0); background:#4b5061; }
  #tryit.down .ti-bar i { background:var(--accent); } #tryit.fast .ti-bar i { background:#8d68d6; }
  #tryit .ti-bar u { position:absolute; top:0; bottom:0; width:2px; margin-left:-1px; background:var(--text); }
  #tryit .ti-bar u.f { background:var(--d-intent); } #tryit .ti-bar u.l { background:var(--d-rt); }
  #tryit .ti-key { display:flex; flex-wrap:wrap; gap:2px 14px; color:var(--dim); font-size:12px; }
  #tryit .ti-key span::before { content:""; display:inline-block; width:3px; height:10px; border-radius:1px; margin-right:6px; vertical-align:-1px; background:var(--text); }
  #tryit .ti-key .f::before { background:var(--d-intent); } #tryit .ti-key .l::before { background:var(--d-rt); }
  #tryit .ti-next { margin:6px 0 0; min-height:20px; font-size:13px; color:var(--dim); }
  #kb .k.unsaved .sub, #kb .k.unsaved .sub2 { color:var(--warn); }
`);

export function createTryIt(ctx) {
  const { $ } = ctx, box = $("tryit");
  // peak: the deepest of this press; turn: the deepest since it last fired (Rapid Trigger lets go from there)
  let key = -1, peak = 0, turn = 0, up = true, wasDown = false, seen = 0, timer = 0, gen = 0, drawn = "";
  let story = createStory(), example = createExample(), said = "", told = -1;
  const el = {};
  if (box) {
    box.innerHTML = `<div class="ti-head"><b>Try it</b><span id="tisay">Press a key.</span><span class="ti-now" id="tinow"></span></div>
      <div class="ti-bar" aria-hidden="true"><i></i><u class="f"></u><u class="s"></u><u class="l"></u></div>
      <div class="ti-key"><span class="f">Fast press fires</span><span class="s">Fires</span><span class="l">Lets go</span></div>
      <p class="ti-next" id="tinext"></p>`;
    for (const [n, q] of [["fill", "i"], ["f", "u.f"], ["s", "u.s"], ["l", "u.l"], ["kf", ".ti-key .f"], ["ks", ".ti-key .s"], ["kl", ".ti-key .l"]]) el[n] = box.querySelector(q);
  }
  const pct = (u) => (u / 255) * 100 + "%";
  const settingsOf = (k) => ctx.edits(k) || (ctx.act[k] && ctx.soul[k] ? { act: ctx.act[k], soul: ctx.soul[k] } : null);
  const lowestOf = (k) => (ctx.lowestOn() ? { point: ctx.lpPoint(k), firm: ctx.lp.keys[k]?.firm ?? 38 } : null);
  const rtOf = (a) => ({ down: a.rtDown, up: a.rtDown ? a.rtUp || a.rtDown : 0 });
  function draw(s) {
    const k = key >= 0 ? key : [...ctx.sel][0] ?? 0, set = settingsOf(k);
    if (!set) return;
    const p = pointsOf(set, { ultraPoint: ctx.ultraPoint, lowest: lowestOf(k) }, turn);
    const down = !!s?.pressed, t = s?.travel ?? 0, now = [k, key, t, down, s?.byIntent, peak, p.fast, p.slow, down && p.letgo, !!ctx.edits(k), said, set.act.rtDown].join();
    if (now === drawn) return;
    drawn = now;
    box.classList.toggle("down", down); box.classList.toggle("fast", down && !!s.byIntent);
    el.fill.style.transform = `scaleX(${Math.min(1, t / 255)})`;
    for (const [n, v] of [["f", p.fast], ["s", p.slow], ["l", down ? p.letgo : null]]) { el[n].style.display = v === null ? "none" : ""; if (v !== null) el[n].style.left = pct(v); }
    el.kf.style.display = p.fast === null ? "none" : ""; el.kl.style.display = down && p.letgo !== null ? "" : "none";
    el.ks.textContent = p.fast === null ? "Fires" : "Slow press fires";
    const wait = ctx.edits(k) && !ctx.pretend ? "Save to feel the change." : "";
    $("tisay").innerHTML = key < 0 ? "Press a key." : `<b>${esc(ctx.keyName(key))}</b>: ${said || "going down"}`;
    $("tinext").textContent = wait || (ctx.pretend ? "The pretend keyboard shows it by itself." : story.next(p, !!set.act.rtDown));
    $("tinow").textContent = key < 0 ? "" : `${mmText(t > AWAKE ? t : peak, ctx.travelUm)} mm${t > AWAKE ? "" : " deep"}`;
  }
  // A reading of every key: which one to show
  function feed(live, t = performance.now()) {
    const cur = key >= 0 ? live[key] : null;
    const take = (s) => {
      if (up) peak = 0;
      if (s.pressed && !wasDown) turn = 0;
      up = false; wasDown = s.pressed; seen = t;
      peak = Math.max(peak, s.travel); turn = Math.max(turn, s.travel);
    };
    if (cur && cur.travel > AWAKE) take(cur);
    else {
      up = true; wasDown = false;
      let best = -1;
      live.forEach((s, k) => { if (k < ctx.N && s.travel > AWAKE && (best < 0 || s.travel > live[best].travel)) best = k; });
      if (best >= 0) { key = best; take(live[best]); }
      else if (key >= 0 && t - seen > KEEP_MS) { key = -1; peak = 0; }
    }
    // The keyboard goes by what is saved
    if (key >= 0 && !live[key]) key = -1;
    if (key >= 0) {
      if (key !== told) { told = key; const d = story.did; story = createStory(); for (const x of d) story.did.add(x); }
      const a = (ctx.pretend && ctx.edits(key)) || { act: ctx.act[key], soul: ctx.soul[key] };
      if (a.act && a.soul) said = story.step(live[key], pointsOf(a, { ultraPoint: ctx.ultraPoint, lowest: lowestOf(key) }), !!a.act.rtDown, t, (u) => mmText(u, ctx.travelUm));
    } else told = -1;
    draw(key >= 0 ? live[key] : null);
    return ctx.pretend || t - seen < 1500;
  }
  // The pretend keyboard's keys go up and down by themselves, too many to follow: one key's example instead
  function pretended() {
    const k = ctx.sel.size ? Math.min(...ctx.sel) : ctx.exampleKey?.() ?? 0, set = settingsOf(k), out = [];
    if (set) out[k] = example(performance.now(), pointsOf(set, { ultraPoint: ctx.ultraPoint, lowest: lowestOf(k) }), rtOf(set.act));
    return out;
  }
  // Runs while this page is in view, and only then
  const wanted = () => !!box && ctx.page() === "keys" && !!ctx.kb && !document.hidden;
  function look() {
    clearTimeout(timer);
    const my = ++gen;
    const tick = async () => {
      if (my !== gen || !wanted()) return;
      if (document.querySelector("#calibbox[data-busy]")) { timer = setTimeout(tick, 500); return; }   // Check my keys is measuring
      let moving = false;
      try { const l = ctx.pretend ? pretended() : await ctx.kb.live(); if (my !== gen) return; moving = feed(l); } catch { timer = setTimeout(tick, 1000); return; }
      timer = setTimeout(tick, moving ? FAST_MS : IDLE_MS);
    };
    if (wanted()) tick();
  }
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", look);
  return { connect() { key = told = -1; peak = 0; drawn = said = ""; story = createStory(); look(); }, refresh() { drawn = ""; }, look, feed };
}
