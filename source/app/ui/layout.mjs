// Where each key sits on the picture, from a board's layout (board.js, the
// key finder, ui/boards.mjs). Rows of { key, x, y, w, h } in key units: x is a
// gap before the key, y moves this key and the ones after it (as in Keyboard
// Layout Editor), w and h are its size. One place, so every picture of the
// keyboard (main, small, checks) agrees.
export function placeKeys(layout) {
  const keys = [];
  let y = 0, shift = 0, width = 0, height = 0, top = 0;
  for (const row of layout) {
    let x = 0;
    for (const k of row) {
      x += k.x || 0; shift += k.y || 0;
      const w = k.w || 1, h = k.h || 1;
      keys.push({ key: k.key, x, y: y + shift, w, h, knob: !!k.knob });
      x += w;
      width = Math.max(width, x); height = Math.max(height, y + shift + h); top = Math.min(top, y + shift);
    }
    y += 1;
  }
  if (top < 0) { for (const k of keys) k.y -= top; height -= top; }
  return { keys, width, height };
}

// A keyboard there is no picture of: its keys in plain rows, in their own
// order, named by what they send. keymap: its layers as they are now; codes:
// BOARD.keycodes. The number of keys never picks a picture by itself.
export function plainBoard(name, keymap, codes) {
  const main = keymap[0], at = (n) => main.indexOf(codes.find(([x]) => x === n)[1]), layout = [];
  main.forEach((_, key) => (layout[Math.floor(key / 15)] ||= []).push({ key }));
  return { name, numKeys: main.length, numLayers: keymap.length, layout, defaultKeymap: keymap, named: true,
    pairs: [["KC_A", "KC_D"], ["KC_W", "KC_S"]].map((p) => p.map(at)).filter((p) => !p.includes(-1)) };
}
