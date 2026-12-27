// Controller page (padui.mjs): its maths against the firmware's own xinput.c
// compiled on the PC (skipped without gcc), the presets' bytes, Undo, and what
// a backup does with the controller switch.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { padState, applyCurve, curveFor, shapeOf, presetButtons, optionByte, OPTION, SHAPES, createPad } from "../padui.mjs";
import { Keyboard, OPT } from "../protocol.mjs";
import { fakeKeyboard } from "../fake.mjs";
import { createUndo } from "../undo.mjs";
import { describeKeyboard, collectKeyboard } from "../share.mjs";
import { BOARD } from "../board.js";

let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const fw = join(dirname(fileURLToPath(import.meta.url)), "../../fw");
const N = 68;

// ---- curve and presets ----
ok(String(curveFor(13, 230)) === "13,0,85,85,158,170,230,255", "Straight from 13 to 230: four points");
ok(Object.keys(SHAPES).every((s) => shapeOf(curveFor(5, 200, s)) === s), "each shape is read back");
ok(shapeOf([4, 20, 85, 95, 165, 170, 255, 255]) === null, "the firmware's own default matches none");
const c = curveFor(250, 10);
ok(c[0] < c[2] && c[2] < c[4] && c[4] < c[6] && c[6] <= 255, "sliders crossed over still give rising points");
ok(applyCurve(13, curveFor(13, 230)).v === 0 && applyCurve(230, curveFor(13, 230)).v === 255 && applyCurve(231, curveFor(13, 230)).end, "nothing at Starts at, full at Full at");

const drive = presetButtons("drive", BOARD, N), walk = presetButtons("walk", BOARD, N);
const at = (list) => list.map((j, k) => (j ? `${k}:${j}` : "")).filter(Boolean).join(" ");
ok(at(drive) === "17:25 31:18 32:24 33:19", `Driving: A/D steer, W gas, S brake (${at(drive)})`);
ok(at(walk) === "17:16 31:18 32:17 33:19", `Walking: W A S D are the left stick (${at(walk)})`);
ok(optionByte(OPTION.TYPE | OPTION.SNAPPY, false) === (OPTION.TYPE | OPTION.OVERRIDE), "snappy off, a key with a job stops typing");
ok(optionByte(OPTION.SNAPPY | OPTION.SQUARE, true) === (OPTION.TYPE | OPTION.SQUARE), "Keys still type too: override off, other bits kept");

// ---- against the firmware ----
function firmware() {
  if (spawnSync("gcc", ["--version"]).status !== 0) return console.log("skip the C comparison: no gcc here");
  const d = mkdtempSync(join(tmpdir(), "padc-"));
  const stub = (name, text) => { mkdirSync(dirname(join(d, name)), { recursive: true }); writeFileSync(join(d, name), "#pragma once\n" + text); };
  stub("xinput.h", `#include "common.h"
typedef struct { uint8_t report_id, report_size; uint16_t buttons; uint8_t lz, rz; int16_t joysticks[4]; uint8_t reserved[6]; } __attribute__((packed)) xinput_report_t;
#define XINPUT_SUBCLASS_DEFAULT 0x5D
#define XINPUT_PROTOCOL_DEFAULT 1
#define XINPUT_DESC_LEN 40
void xinput_task(void); void xinput_process(uint8_t key);
${["A", "B", "X", "Y", "UP", "DOWN", "LEFT", "RIGHT", "START", "BACK", "HOME", "LS", "RS", "LB", "RB"].map((n, i) => `#define XINPUT_BUTTON_${n} ${1 << i}`).join("\n")}`);
  stub("tusb.h", `#include <stdbool.h>
#include <stdint.h>
#define CFG_TUSB_MEM_SECTION
#define CFG_TUSB_MEM_ALIGN
#define TUSB_CLASS_VENDOR_SPECIFIC 0xFF
#define TUSB_XFER_INTERRUPT 3
typedef struct { uint8_t bInterfaceClass, bInterfaceSubClass, bInterfaceProtocol, bNumEndpoints; } tusb_desc_interface_t;
typedef struct { int x; } tusb_control_request_t; typedef int xfer_result_t;
static inline bool tud_ready(void) { return true; }
static inline const void *tu_desc_next(const void *p) { return p; }
#define TU_ASSERT(c, r) do { if (!(c)) return r; } while (0)`);
  stub("device/usbd_pvt.h", `#include "tusb.h"
typedef struct { void (*init)(void); void (*reset)(uint8_t); uint16_t (*open)(uint8_t, const tusb_desc_interface_t *, uint16_t);
  bool (*control_xfer_cb)(uint8_t, uint8_t, tusb_control_request_t const *); bool (*xfer_cb)(uint8_t, uint8_t, xfer_result_t, uint32_t); void *sof; } usbd_class_driver_t;
bool usbd_open_edpt_pair(uint8_t, const void *, uint8_t, uint8_t, uint8_t *, uint8_t *);
bool usbd_edpt_busy(uint8_t, uint8_t); bool usbd_edpt_claim(uint8_t, uint8_t); void usbd_edpt_release(uint8_t, uint8_t);
bool usbd_edpt_xfer(uint8_t, uint8_t, uint8_t *, uint16_t);`);
  stub("eeconfig.h", `#include "common.h"
typedef struct { uint8_t gamepad_buttons[NUM_KEYS]; gamepad_options_t gamepad_options; } profile_t;
typedef struct { struct { bool xinput_enabled; } options; uint8_t current_profile; profile_t profiles[1]; } eeconfig_t;
extern eeconfig_t conf; static eeconfig_t *const eeconfig = &conf;
#define CURRENT_PROFILE (conf.profiles[0])`);
  stub("matrix.h", `#include "common.h"
typedef struct { uint8_t distance; bool is_pressed; } key_state_t; extern key_state_t key_matrix[68];`);
  stub("usb_descriptors.h", "");
  stub("main.c", `#include <stdio.h>
#include "eeconfig.h"
#include "matrix.h"
#include "device/usbd_pvt.h"
#include "xinput.h"
eeconfig_t conf; key_state_t key_matrix[68];
static xinput_report_t got;
bool usbd_open_edpt_pair(uint8_t r, const void *p, uint8_t n, uint8_t t, uint8_t *o, uint8_t *i) { *o = 2; *i = 0x84; return true; }
bool usbd_edpt_busy(uint8_t r, uint8_t e) { return false; }
bool usbd_edpt_claim(uint8_t r, uint8_t e) { return true; }
void usbd_edpt_release(uint8_t r, uint8_t e) {}
bool usbd_edpt_xfer(uint8_t r, uint8_t e, uint8_t *b, uint16_t n) { got = *(xinput_report_t *)b; return true; }
const usbd_class_driver_t *usbd_app_driver_get_cb(uint8_t *n);
int main(void) {
  uint8_t count; const usbd_class_driver_t *drv = usbd_app_driver_get_cb(&count);
  tusb_desc_interface_t itf = {0xFF, 0x5D, 1, 2}; drv->open(0, &itf, 40);
  conf.options.xinput_enabled = true;
  for (;;) {
    uint8_t *o = (uint8_t *)&conf.profiles[0].gamepad_options; unsigned v, d;
    for (int i = 0; i < 9; i++) { if (scanf("%u", &v) != 1) return 0; o[i] = v; }
    for (int k = 0; k < 68; k++) { if (scanf("%u %u", &v, &d) != 2) return 1; conf.profiles[0].gamepad_buttons[k] = v; key_matrix[k].distance = d; key_matrix[k].is_pressed = false; }
    xinput_task(); // an unchanged report is not sent again: \`got\` stays
    for (int k = 0; k < 68; k++) xinput_process(k);
    xinput_task();
    printf("%d %d %d %d %d %d\\n", got.lz, got.rz, got.joysticks[0], got.joysticks[1], got.joysticks[2], got.joysticks[3]);
  }
}`);
  try {
    execFileSync("gcc", ["-O1", "-w", ...["NUM_PROFILES=4", "NUM_LAYERS=4", "NUM_KEYS=68", "NUM_ADVANCED_KEYS=32", "NUM_DYNAMIC_KEYSTROKE_MAX_BINDINGS=4", "NUM_MACRO_NODES=128"].map((x) => "-D" + x), "-I", d, "-I", join(fw, "include"), "-o", join(d, "pad"), join(d, "main.c"), join(fw, "src/xinput.c")]);
  } catch (e) { rmSync(d, { recursive: true, force: true }); return ok(false, "xinput.c compiles on the PC: " + String(e.stderr || e)); }
  let seed = 7;
  const rnd = (n) => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % n;
  const cases = [];
  for (let i = 0; i < 6000; i++) {
    const xs = [rnd(256), rnd(256), rnd(256), rnd(256)].sort((a, b) => a - b);
    const curve = i % 3 === 0 ? curveFor(rnd(120), 40 + rnd(216), Object.keys(SHAPES)[rnd(3)]) : i % 3 === 1 ? [4, 20, 85, 95, 165, 170, 255, 255] : xs.flatMap((x) => [x, rnd(256)]);
    const options = [...curve, rnd(16)], buttons = new Array(N).fill(0), dist = new Array(N).fill(0);
    // 1 to 6 keys on sticks and triggers, at depths that include the ends
    for (let n = 1 + rnd(6); n > 0; n--) { const k = rnd(N); buttons[k] = 16 + rnd(10); dist[k] = [0, 255, rnd(256), rnd(256)][rnd(4)]; }
    cases.push({ options, buttons, dist });
  }
  const out = execFileSync(join(d, "pad"), { input: cases.map((x) => [...x.options, ...x.buttons.flatMap((b, k) => [b, x.dist[k]])].join(" ")).join("\n"), maxBuffer: 1 << 24 }).toString().trim().split("\n");
  rmSync(d, { recursive: true, force: true });
  const bad = cases.filter((x, i) => { const s = padState(x.buttons, x.options, x.dist); return [s.lt, s.rt, s.lx, s.ly, s.rx, s.ry].join(" ") !== out[i]; });
  ok(out.length === cases.length && !bad.length, `${cases.length} random reports are the same as xinput.c's (${bad.length} differ)`);
}
firmware();

// ---- Undo and backup, with the pretend keyboard ----
const kb = new Keyboard(fakeKeyboard(), N);
const undo = createUndo({ kb, kbId: "x", profile: 0, gameKeys: true, v208: true });
const before = { b: await kb.gamepadButtons(0), o: await kb.gamepadOptions(0) };
await undo.begin("pad", "Driving");
await kb.setGamepadButtons(0, drive);
await kb.setGamepadOptions(0, [...curveFor(13, 230), OPTION.TYPE | OPTION.OVERRIDE]);
undo.done();
ok(String(await kb.gamepadButtons(0)) === String(drive), "the preset is on the keyboard");
await undo.undo("pad");
ok(String(await kb.gamepadButtons(0)) === String(before.b) && String(await kb.gamepadOptions(0)) === String(before.o), "Undo puts jobs and options back");
const caps = { N, layers: 4, gameKeys: true, v208: true, numProfiles: 4 };
const cur = await collectKeyboard(kb, caps), next = structuredClone(cur);
next.options |= OPT.XINPUT;
const lines = describeKeyboard(cur, next, { keyName: String, label: String, mm: String }).flatMap((g) => g.lines);
ok(lines.length === 1 && lines[0].startsWith("Controller on"), `a backup says it turns the controller on (${lines})`);

// ---- the restart ----
{
  const calls = [];
  globalThis.document = undefined;
  let gone = false;
  const ctx = { $: () => null, kb: { cmd: async () => { calls.push("reboot"); throw new Error("The keyboard did not answer"); } }, pretend: false,
    setBusy: (v) => calls.push("busy " + v), device: () => "dev", hidDevices: async () => (gone ? [] : ((gone = true), ["dev"])), sleepMs: async () => {}, reconnect: async () => calls.push("reconnect") };
  ok(await createPad(ctx).restart() && calls.join() === "busy true,reboot,reconnect,busy false", `restart: reboot without a reply, wait until gone, connect again (${calls})`);
}
process.exit(fails ? 1 : 0);
