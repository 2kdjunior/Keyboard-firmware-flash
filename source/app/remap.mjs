// The Keys page: change a key by pressing it and then the key it should be,
// see what is no longer as it came and put it back key by key, swap two keys,
// and the palette's groups.
import { esc, addStyle } from "./ui208.mjs";
import { keycodeOf, catchKeys } from "./keycode.mjs";

// The palette: tabs of groups of keycode names, so every key can be found by
// looking. What is on no list here comes last, under Special.
const abc = (s) => s.split("");
export const PALETTE = [
  { tab: "Keys", groups: [["Letters", abc("QWERTYUIOPASDFGHJKLZXCVBNM")], ["Numbers, signs", [...abc("1234567890"), "GRAVE", "MINUS", "EQUAL", "LEFT_BRACKET", "RIGHT_BRACKET", "BACKSLASH", "SEMICOLON", "QUOTE", "COMMA", "DOT", "SLASH"]],
    ["Modifiers", ["ESCAPE", "TAB", "CAPS_LOCK", "LEFT_SHIFT", "LEFT_CTRL", "LEFT_ALT", "LEFT_GUI", "SPACE", "ENTER", "BACKSPACE"]],
    ["Navigation", ["UP", "LEFT", "DOWN", "RIGHT", "INSERT", "DELETE", "HOME", "END", "PAGE_UP", "PAGE_DOWN"]]] },
  { tab: "F keys and more", groups: [["F keys", [...Array(12).keys()].map((i) => "F" + (i + 1))], ["Extra F keys", [...Array(12).keys()].map((i) => "F" + (i + 13))],
    ["Right side", ["RIGHT_SHIFT", "RIGHT_CTRL", "RIGHT_ALT", "RIGHT_GUI", "APPLICATION"]],
    ["System", ["PRINT_SCREEN", "SCROLL_LOCK", "PAUSE", "SYSTEM_SLEEP", "SYSTEM_POWER", "SYSTEM_WAKE"]]] },
  { tab: "Media and mouse", groups: [["Sound", ["AUDIO_MUTE", "AUDIO_VOL_DOWN", "AUDIO_VOL_UP"]],
    ["Player", ["MEDIA_PREV_TRACK", "MEDIA_PLAY_PAUSE", "MEDIA_NEXT_TRACK", "MEDIA_STOP"]],
    ["Mouse", ["MOUSE_BUTTON_1", "MOUSE_BUTTON_2", "MOUSE_BUTTON_3", "MOUSE_BUTTON_4", "MOUSE_BUTTON_5"]],
    ["Open", ["CALCULATOR", "MY_COMPUTER", "MAIL", "WWW_HOME", "WWW_SEARCH", "WWW_BACK", "WWW_FORWARD", "WWW_REFRESH"]],
    ["Screen", ["BRIGHTNESS_DOWN", "BRIGHTNESS_UP"]]] },
  { tab: "Number pad", groups: [["Numbers", [...abc("7894561230").map((d) => "KP_" + d), "KP_DOT"]], ["Signs", ["NUM_LOCK", "KP_SLASH", "KP_ASTERISK", "KP_MINUS", "KP_PLUS", "KP_ENTER"]]] },
  { tab: "Special", groups: [["Profiles", ["PROFILE_NEXT", "PROFILE_SWAP"]], ["Soul", ["MISCLICK", "MISSED", "ACTUATION_HIGHER", "ACTUATION_DEEPER", "RAPID_TRIGGER_MORE", "RAPID_TRIGGER_LESS"]],
    ["Lights", ["RGB_TOGGLE", "RGB_NEXT", "RGB_PREV", "RGB_VAL_UP", "RGB_VAL_DOWN", "RGB_HUE_UP", "RGB_SPEED_UP", "RGB_SPEED_DOWN"]], ["Everything else", null]] },
];
// all: [[code, short name]] this keyboard has. -> [{ tab, groups: [[title, [[code, name]]]] }]
export function paletteFor(all) {
  const by = new Map(all.map(([v, n]) => [n, v])), named = new Set(PALETTE.flatMap((t) => t.groups.flatMap(([, ns]) => ns || [])));
  const rest = all.filter(([v, n]) => !named.has(n) && v > 1);
  return PALETTE.map(({ tab, groups }) => ({ tab, groups: groups.map(([t, ns]) => [t, ns ? ns.filter((n) => by.has(n)).map((n) => [by.get(n), n]) : rest]).filter(([, l]) => l.length) }));
}

// The keys of a layer that are not as they came: [{ key, now, was }]
export function changesOf(now, def) {
  if (!now || !def) return [];
  return now.map((v, key) => ({ key, now: v, was: def[key] })).filter((c) => c.was !== undefined && c.now !== c.was);
}
// A live reading: the keys that went down since the last one. down (a Set) is
// kept up to date.
export function newPresses(live, down) {
  const out = [];
  live.forEach((s, k) => {
    if ((s.pressed || s.travel > 60) && !down.has(k)) { down.add(k); out.push(k); }
    else if (!s.pressed && s.travel < 30) down.delete(k);
  });
  return out;
}

addStyle("f8-remap", `
  #remapbar { display:flex; align-items:center; gap:8px 10px; flex-wrap:wrap; min-height:32px; margin:-4px 0 12px; font-size:13.5px; color:var(--dim); }
  #remapbar b { color:var(--text); font-weight:600; }
  #remapbar .rmchips { display:flex; flex-wrap:wrap; gap:6px; }
  #remapbar.asking { color:var(--text); }
  #kmpress[aria-pressed=true] { background:var(--accent); color:#0b0d12; }
  #kcpaltabs { margin-bottom:12px; flex-wrap:wrap; }
  #kcpal .eyebrow { white-space:nowrap; }
`);

// ctx (ctx208) and: layer(), layerName(l), setKeys([[key, code]], what, together)
// (writes them on the layer shown (and other profiles: everyprofile.mjs), reads it back and paints), codeText(code)
export function createRemap(ctx) {
  const { $ } = ctx;
  let on = false, uncatch = null, poll = null, heldFrom = null;
  const def = (l) => ctx.BOARD.defaultKeymap[l];
  // a key by what it was sold as: "W" stays W when it sends B
  const plain = (k) => ctx.label((def(0) || [])[k]) || ctx.keyName(k);
  const text = ctx.codeText;

  function render() {
    const bar = $("remapbar");
    if (!bar) return;
    const L = ctx.layer(), picked = [...ctx.sel], ch = changesOf(ctx.keymap[L], def(L));
    $("kmpress").disabled = !ctx.kb;
    $("kmpress").setAttribute("aria-pressed", on);
    $("kmpress").textContent = on ? "Stop" : "Change by pressing";
    $("kmpress").title = on ? "Hold Esc for a second to stop" : "";
    bar.classList.toggle("asking", on);
    if (!ctx.kb) { bar.innerHTML = ""; return; }
    if (on) {
      bar.innerHTML = picked.length === 1
        ? `<span>Now press what <b>${esc(plain(picked[0]))}</b> should be. Fn, media and mouse keys: click them below. Hold Esc for a second to stop.</span>`
        : `<span><b>Press the key you want to change</b>, or click it on the picture. Hold Esc for a second to stop.</span>`;
      return;
    }
    if (picked.length === 1) {
      const k = picked[0], c = ch.find((x) => x.key === k), v = ctx.keymap[L]?.[k];
      bar.innerHTML = `<span><b>${esc(plain(k))}</b>: ${c ? `${esc(text(c.now))} (came as ${esc(text(c.was))})` : v === undefined ? "" : v === 1 ? "same as Main" : `${esc(text(v))}, as it came`}</span>
        ${c ? `<button class="small" data-rmback="${k}">Put back</button>` : ""}`;
    } else if (picked.length === 2) {
      bar.innerHTML = `<button class="small" id="rmswap">Swap ${esc(plain(picked[0]))} and ${esc(plain(picked[1]))}</button>`;
    } else if (ch.length) {
      bar.innerHTML = `<span>Changed here:</span><span class="rmchips">${ch.slice(0, 12).map((c) =>
        `<button class="small" data-rmback="${c.key}" title="Put ${esc(plain(c.key))} back to ${esc(text(c.was))}"><b>${esc(plain(c.key))}</b> → ${esc(text(c.now))} <span aria-hidden="true">×</span><span class="sr">, put back</span></button>`).join("")}</span>${ch.length > 12 ? `<span>and ${ch.length - 12} more</span>` : ""}`;
    } else bar.innerHTML = `<span>Every key here is as it came. A change is written at once.</span>`;
    bar.querySelectorAll("[data-rmback]").forEach((b) => b.addEventListener("click", () => {
      const k = +b.dataset.rmback, was = def(L)[k];
      ctx.setKeys([[k, was]], `${plain(k)} is back to ${text(was)}.`);
    }));
    $("rmswap")?.addEventListener("click", () => {
      const [a, b] = picked, m = ctx.keymap[L];
      ctx.setKeys([[a, m[b]], [b, m[a]]], `${plain(a)} and ${plain(b)} have swapped places.`, true);
    });
  }

  const one = () => (ctx.sel.size === 1 ? [...ctx.sel][0] : null);
  function start() {
    if (!ctx.kb || on) return;
    on = true; heldFrom = null;
    if (ctx.sel.size > 1) ctx.pickOnly(null);
    document.activeElement?.blur?.();
    let busy = false;
    uncatch = catchKeys({
      onDown: async (code) => {
        const k = one();
        // the press that picked the key is not the answer
        if (k === null || busy || heldFrom === k) return;
        const v = keycodeOf(code, ctx.BOARD.keycodes);
        if (v === null) return ctx.status("The keyboard has no code for that key. Pick one below.", "bad");
        busy = true;
        await ctx.setKeys([[k, v]], `${plain(k)} is now ${text(v)}.`).catch(() => {});
        busy = false;   // setKeys let go of the key: on to the next one, until you stop
      },
      onLost: stop,
    });
    if (!ctx.pretend) {
      const down = new Set();
      let first = true;
      const tick = async () => {
        if (!on || !ctx.kb) return stop();
        try {
          const fresh = newPresses(await ctx.kb.live(), down);
          if (!on) return;
          if (heldFrom !== null && !down.has(heldFrom)) heldFrom = null;
          if (!first && fresh.length && one() === null && !busy) { heldFrom = fresh[0]; ctx.pickOnly(fresh[0]); }
          first = false;
        } catch { return stop(); }
        poll = setTimeout(tick, 20);
      };
      tick();
    }
    render();
  }
  function stop() {
    if (!on) return;
    on = false; clearTimeout(poll); uncatch?.(); uncatch = null;
    render();
  }
  $("kmpress").addEventListener("click", () => (on ? stop() : start()));

  return { render, stop, plain, get on() { return on; } };
}
