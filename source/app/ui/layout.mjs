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
