// Game keys, SOCD: one-click pairs, a try-out that follows the real keys and
// shows what the game would get with the rule you picked (before saving), and
// which games allow it (games.mjs). fw/src/advanced_keys.c
// advanced_key_null_bind is the real thing; `socdNext` is the same rule here.
import { esc, addStyle } from "./ui208.mjs";
import { SOCD } from "./protocol.mjs";
import { ruledGames, SOCD_WORD, RULES_NOTE } from "./games.mjs";

// How much deeper the other key must be to take over (NB_DISTANCE_KEEP)
export const DEEPER_KEEP = 4;
// st: { down: [bool, bool], last: 0|1, out: [bool, bool] }; keys: the two
// live readings { pressed, travel }. The new state: out = what the game gets.
export function socdNext(st, keys, mode) {
  const down = keys.map((k) => !!k.pressed);
  let last = st.last;
  // both new in one look: the one further down came first
  const fresh = [0, 1].filter((i) => down[i] && !st.down[i]);
  if (fresh.length === 1) last = fresh[0];
  else if (fresh.length === 2) last = keys[0].travel > keys[1].travel ? 1 : 0;
  let out = [...down];
  if (down[0] && down[1]) {
    const o = last ^ 1, only = (i) => (i ? [false, true] : [true, false]);
    if (mode === SOCD.LAST) out = only(last);
    else if (mode === SOCD.DEEPER) out = only(keys[last].travel + (st.out[last] ? DEEPER_KEEP : 0) >= keys[o].travel ? last : o);
    else if (mode === SOCD.FIRST) out = only(0);
    else if (mode === SOCD.SECOND) out = only(1);
    else if (mode === SOCD.NEUTRAL) out = [false, false];
  }
  return { down, last, out };
}
export const sayOut = (st, names) => (st.out[0] && st.out[1] ? `${names[0]} and ${names[1]}` : st.out[0] ? names[0] : st.out[1] ? names[1] : st.down[0] && st.down[1] ? "neither, you stop" : "nothing");

addStyle("f8-socd", `
  #socdquick { display:flex; gap:8px; margin:0 0 14px; }
  #socdtry { display:grid; grid-template-columns:repeat(2, 86px) minmax(0, 1fr); gap:12px; align-items:center; margin:4px 0 16px; }
  #socdtry .tk { position:relative; height:64px; border-radius:8px; overflow:hidden; background:var(--key-side); display:grid; place-items:center; font-weight:600; font-size:15px; }
  #socdtry .tk i { position:absolute; inset:0; background:#4b5061; transform:scaleY(0); transform-origin:top; }
  #socdtry .tk.down i { background:#5f7fe0; }
  #socdtry .tk span { position:relative; } #socdtry .tk.lost i { background:#4b5061; } #socdtry .tk.lost span { text-decoration:line-through; }
  #socdtry p { margin:0; color:var(--dim); font-size:13.5px; } #socdtry p b { color:var(--text); font-size:17px; display:block; }
  #socdgames table { width:100%; margin:8px 0; } #socdgames td { font:inherit; font-size:13.5px; padding:6px 10px 6px 0; vertical-align:top; text-align:left; }
  #socdgames td.note { white-space:normal; } #socdgames td:nth-child(2) { white-space:nowrap; font-weight:600; } #socdgames .no { color:var(--bad, #ff8080); } #socdgames .risky { color:var(--warn, #f1c466); } #socdgames .yes { color:var(--ok, #5fd08a); }
`);

export function createSocdUi(ctx) {
  const { $ } = ctx;
  let timer = null, st = null, forPair = "";
  $("socdgames").innerHTML = `<summary>Which games allow it?</summary><table><tbody>${ruledGames().map((g) =>
    `<tr><td>${esc(g.name)}</td><td class="${g.socd}">${SOCD_WORD[g.socd]}</td><td class="note">${esc(g.rules)}</td></tr>`).join("")}</tbody></table>
    <p class="note">${esc(RULES_NOTE)} Playing on your own or offline, it is up to you.</p>`;

  const pair = () => (ctx.sel.size === 2 ? [...ctx.sel] : null);
  const mode = () => +(document.querySelector("input[name=prio]:checked")?.value || 1);

  function draw() {
    const p = pair(), pairs = (ctx.BOARD.pairs || []).filter(([a, b]) => a < ctx.N && b < ctx.N);
    $("socdquick").classList.toggle("hidden", !!p || !ctx.kb);
    $("socdquick").innerHTML = p ? "" : pairs.map(([a, b]) => `<button class="small" data-sq="${a},${b}">${esc(ctx.keyName(a))} + ${esc(ctx.keyName(b))}</button>`).join("");
    document.querySelectorAll("[data-sq]").forEach((b) => b.addEventListener("click", () => ctx.pickPair(...b.dataset.sq.split(",").map(Number))));
    $("socdtry").classList.toggle("hidden", !p || !ctx.kb);
    if (p && p.join() !== forPair) {
      forPair = p.join(); st = { down: [false, false], last: 0, out: [false, false] };
      $("socdtry").innerHTML = p.map((k) => `<div class="tk"><i></i><span>${esc(ctx.keyName(k))}</span></div>`).join("")
        + `<p>Try it: hold both keys. The game would get<b id="socdget">nothing</b></p>`;
    }
    if (!p) forPair = "";
    run();
  }
  const wanted = () => ctx.page() === "socd" && !!ctx.kb && !!pair() && !document.hidden;
  function run() {
    if (timer || !wanted()) return;
    timer = setTimeout(async () => {
      try {
        const p = pair(), l = p && await ctx.kb.live(), now = pair();
        if (l && now && now.join() === p.join()) {
          const keys = p.map((k) => l[k]);
          if (keys[0] && keys[1]) show(p, keys);
        }
      } catch { timer = null; return; }   // unplugged: the page says so itself
      timer = null; run();
    }, 25);
  }
  function show(p, keys) {
    st = socdNext(st, keys, mode());
    const el = $("socdtry").querySelectorAll(".tk");
    keys.forEach((k, i) => {
      el[i].querySelector("i").style.transform = `scaleY(${Math.min(1, k.travel / 255)})`;
      el[i].classList.toggle("down", k.pressed); el[i].classList.toggle("lost", k.pressed && !st.out[i]);
    });
    $("socdget").textContent = sayOut(st, p.map(ctx.keyName));
  }
  document.addEventListener("visibilitychange", run);
  return { draw };
}
