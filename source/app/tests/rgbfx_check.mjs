// The lights preview (app/rgbfx.mjs) against the firmware: fw/src/rgb.c is
// built for this computer and every effect is drawn by both, frame by frame,
// with the same key presses. Every light must come out the same.
// usage: node tests/rgbfx_check.mjs   (needs gcc)
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEffects, lightLayout } from "../rgbfx.mjs";
import { BOARD } from "../board.js";

const fw = new URL("../../fw/", import.meta.url).pathname;
const read = (f) => readFileSync(fw + f, "utf8");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };

// The MAD68 HE Limited's own light tables
const tables = read("keyboards/mad68he-limited/board_tables.h").replace(/\\\n/g, " ");
const table = (n) => JSON.parse(tables.match(new RegExp(`#define ${n}\\s+(\\{.*)`))[1].replace(/\{/g, "[").replace(/\}/g, "]"));
const real = { points: table("RGB_LED_POINTS"), flags: table("RGB_LED_FLAGS"), keyLed: table("RGB_KEY_LEDS"), matrix: table("RGB_MATRIX_LEDS") };

const guess = lightLayout(BOARD.layout);
const off = Math.max(...real.points.map((p, i) => Math.max(Math.abs(p[0] - guess.points[i][0]), Math.abs(p[1] - guess.points[i][1]))));
ok(off <= 1 && guess.keyLed.join() === real.keyLed.join(), `the picture puts every light where the MAD68's own table does (at most ${off} of 224 off)`);

const effects = read("include/eeconfig.h").match(/enum\s*\{\s*RGB_EFFECT_OFF[\s\S]*?\}|RGB_EFFECT_OFF = 0,[\s\S]*?RGB_EFFECT_COUNT/)[0].match(/RGB_EFFECT_\w+/g).filter((x, i, a) => a.indexOf(x) === i && x !== "RGB_EFFECT_COUNT");
ok(effects.join() === BOARD.effects.join(), `the program's list of ${effects.length} effects is the firmware's`);

const N = 68, FRAMES = 500;
const CASES = [[0, 255, 210, 70, 255], [170, 200, 255, 255, 255], [30, 120, 90, 160, 60], [85, 255, 40, 0, 0]];
const seeded = (s) => () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 2 ** 32;
const rand = seeded(7);
const colors = [...Array(N)].map(() => [0, 1, 2].map(() => Math.floor(rand() * 256)));
const presses = [...Array(FRAMES)].map(() => (rand() < 0.12 ? Math.floor(rand() * N) : -1));

const dir = mkdtempSync(join(tmpdir(), "rgbfx-"));
try {
  mkdirSync(join(dir, "hardware")); mkdirSync(join(dir, "lib"));
  for (const h of ["rgb.h", "commands.h", "eeconfig.h", "hardware/hardware.h", "hid.h", "keycodes.h", "layout.h", "matrix.h", "tusb.h"]) writeFileSync(join(dir, h), '#include "stub.h"\n');
  writeFileSync(join(dir, "lib/bitmap.h"), read("include/lib/bitmap.h"));
  writeFileSync(join(dir, "common.h"), '#include "stub.h"\n');
  writeFileSync(join(dir, "stub.h"), `#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <stdio.h>
#define M_MIN(a, b) ((a) < (b) ? (a) : (b))
#define M_MAX(a, b) ((a) > (b) ? (a) : (b))
#define M_DIV_CEIL(n, d) (((n) + (d) - 1) / (d))
#define M_ARRAY_SIZE(a) (sizeof(a) / sizeof(a[0]))
#define NUM_KEYS ${N}
#define NUM_ADVANCED_KEYS 1
#define RGB_MAX_BRIGHTNESS 255
${tables.split("\n").filter((l) => /RGB_(NUM_LEDS|MATRIX_ROWS|MATRIX_COLS|LED_|KEY_|MATRIX_LEDS)/.test(l)).join("\n")}
typedef enum { ${effects.join(", ")}, RGB_EFFECT_COUNT } rgb_effect_t;
typedef struct { uint8_t effect, hue, sat, val, speed, key_colors[NUM_KEYS][3], hue_range, caps_hue, caps_sat, caps_val, white_balance[3], layer_hsv[3][3]; } eeconfig_rgb_t;
typedef struct { uint8_t type, layer, key; } advanced_key_t;
typedef struct { uint8_t keymap[4][NUM_KEYS]; advanced_key_t advanced_keys[1]; } prof_t;
typedef struct { eeconfig_rgb_t rgb; uint8_t rgb_idle_minutes; struct { uint8_t layer_indicator_mode, layer_indicator_disabled, caps_indicator_disabled; } options; prof_t p; } cfg_t;
extern cfg_t *eeconfig;
#define CURRENT_PROFILE (eeconfig->p)
enum { KC_NO, KC_TRANSPARENT, AK_TYPE_NONE = 0, LAYER_INDICATOR_WHOLE_BOARD = 1, LAYER_INDICATOR_PASS_THROUGH, LAYER_INDICATOR_OFF };
typedef struct { bool is_pressed; } key_state_t;
extern key_state_t key_matrix[NUM_KEYS];
uint32_t timer_read(void); uint8_t layout_current_layer(void); uint8_t layout_current_keycode(uint8_t k); uint8_t hid_get_led_state(void); bool hid_caps_word_active(void);
static inline bool tud_mounted(void) { return true; } static inline bool tud_suspended(void) { return false; }
void rgb_driver_init(void); void rgb_driver_flush(void); void rgb_driver_set(uint8_t, uint8_t, uint8_t, uint8_t);
#include "lib/bitmap.h"
`);
  const src = read("src/rgb.c"), cut = src.indexOf("// Commands\n");
  writeFileSync(join(dir, "rgb_part.c"), src.slice(0, src.lastIndexOf("//----", cut)) + "\n#endif\n");
  writeFileSync(join(dir, "main.c"), `#include "stub.h"
void rgb_task(void);
static cfg_t c; cfg_t *eeconfig = &c; key_state_t key_matrix[NUM_KEYS]; static uint32_t t; static uint8_t led[${N}][3];
uint32_t timer_read(void) { return t; } uint8_t layout_current_layer(void) { return 0; } uint8_t layout_current_keycode(uint8_t k) { return k; }
uint8_t hid_get_led_state(void) { return 0; } bool hid_caps_word_active(void) { return false; }
void rgb_driver_init(void) {} void rgb_driver_flush(void) {}
void rgb_driver_set(uint8_t i, uint8_t r, uint8_t g, uint8_t b) { led[i][0] = r; led[i][1] = g; led[i][2] = b; }
static const uint8_t cases[][5] = {${CASES.map((x) => `{${x}}`)}};
static const uint8_t colors[NUM_KEYS][3] = {${colors.map((x) => `{${x}}`)}};
static const int16_t presses[] = {${presses}};
int main(void) {
  memset(c.rgb.white_balance, 255, 3); memcpy(c.rgb.key_colors, colors, sizeof(colors));
  for (unsigned s = 0; s < sizeof(cases) / 5; s++) for (int e = 0; e < RGB_EFFECT_COUNT; e++) {
    c.rgb.effect = e; c.rgb.hue = cases[s][0]; c.rgb.sat = cases[s][1]; c.rgb.val = cases[s][2]; c.rgb.speed = cases[s][3]; c.rgb.hue_range = cases[s][4];
    for (int f = 0; f < ${FRAMES}; f++) {
      t += 20; memset(key_matrix, 0, sizeof(key_matrix));
      if (presses[f] >= 0 && (!f || presses[f - 1] != presses[f])) key_matrix[presses[f]].is_pressed = true;
      rgb_task(); fwrite(led, 1, sizeof(led), stdout);
    }
  }
}`);
  execFileSync("gcc", ["-O1", "-w", "-iquote", dir, "-I", dir, "-o", join(dir, "fx"), join(dir, "main.c"), join(dir, "rgb_part.c")]);
  const out = execFileSync(join(dir, "fx"), { maxBuffer: 2 ** 28 });
  const js = createEffects(real);
  let at = 0, t = 0; const bad = new Map(), alive = new Set();
  for (const [hue, sat, val, speed, range] of CASES) for (const effect of effects) for (let f = 0; f < FRAMES; f++) {
    t += 20;
    if (presses[f] >= 0 && (!f || presses[f - 1] !== presses[f])) js.hit(presses[f], effect);
    const a = js.draw({ effect, hue, sat, val, speed, range, colors }, t);
    if (Buffer.compare(Buffer.from(a), out.subarray(at, at + N * 3)) && !bad.has(effect)) bad.set(effect, `speed ${speed}, frame ${f}`);
    if (a.some(Boolean)) alive.add(effect);
    at += N * 3;
  }
  ok(at === out.length && !bad.size, `${effects.length} effects x ${CASES.length} settings x ${FRAMES} frames: every light as the firmware draws it ${[...bad].map((x) => x.join(": ")).join("; ")}`);
  ok(alive.size === effects.length - 1, "every effect but Off lights something");
} finally { rmSync(dir, { recursive: true, force: true }); }
console.log(fails ? `${fails} FAILED` : "all ok");
process.exit(fails ? 1 : 0);
