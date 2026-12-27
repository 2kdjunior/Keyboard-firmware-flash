// 3.0: the Keys and Game keys pages' firmware side (keys_test.c includes it):
// SOCD under noise and fast alternation, advanced keys under a transparent
// layer, macros that play to the end, and a long random run that must never
// leave a key down.
#pragma once

static void setak(int i, advanced_key_t ak) {
  advanced_key_clear();
  EECONFIG_WRITE_N(profiles[0].advanced_keys[i], &ak, sizeof(ak));
  layout_load_advanced_keys();
}
static void setkml(int layer, int key, uint8_t kc) {
  EECONFIG_WRITE_N(profiles[0].keymap[layer][key], &kc, 1);
}
static void setnode(int i, uint8_t kc, int action, int delay, int next) {
  macro_node_t n = {.keycode = kc, .action = action, .delay = delay, .next = next};
  EECONFIG_WRITE_N(profiles[0].macros[i], &n, sizeof(n));
}
static bool pc_has(uint8_t kc) {
  if (kc >= KC_LEFT_CTRL && kc <= KC_RIGHT_GUI)
    return (fake_host_kb[0] >> (kc - KC_LEFT_CTRL)) & 1;
  const uint16_t h = keycode_to_hid[kc];
  return (fake_host_kb[8 + h / 8] >> (h & 7)) & 1;
}
// One main loop pass, 125 us apart (8000 Hz)
static void pass(void) {
  layout_task();
  hid_task();
  fake_usb_task();
  fake_us += 125;
}
static void hold(int k, bool down, uint8_t distance) {
#if defined(MATRIX_CHANGE_HOOK)
  layout_key_changed |= key_matrix[k].is_pressed != down;
#endif
  key_matrix[k].is_pressed = down;
  key_matrix[k].distance = distance;
}
static advanced_key_t pair(int a, int b, int behavior) {
  advanced_key_t ak = {.layer = 0, .key = a, .type = AK_TYPE_NULL_BIND};
  ak.null_bind.secondary_key = b;
  ak.null_bind.behavior = behavior;
  return ak;
}

// "Deeper key wins" with both keys held at the same depth: a sensor's last
// digit moves all the time, the game must not get A, D, A, D
static void test_30_deeper_noise(void) {
  boot();
  setkm(0, 1, KC_A), setkm(0, 2, KC_D);
  setak(0, pair(1, 2, NB_BEHAVIOR_DISTANCE));
  tick(3);
  hold(1, true, 180), pass();
  hold(2, true, 180), pass();
  int turns = 0;
  bool was = pc_has(KC_A);
  for (int i = 0; i < 4000; i++) {
    hold(1, true, 180 + (i * 7 % 3) - 1), hold(2, true, 180 + (i * 5 % 3) - 1);
    pass();
    CHECK(!(pc_has(KC_A) && pc_has(KC_D)), "3.0 deeper: A and D together");
    turns += pc_has(KC_A) != was;
    was = pc_has(KC_A);
  }
  CHECK(turns <= 1, "3.0 deeper wins, both held still: %d changes of side in half a second", turns);
  // ... and a real difference still counts at once, both ways
  hold(1, true, 190), hold(2, true, 180), pass(), pass();
  CHECK(pc_has(KC_A) && !pc_has(KC_D), "3.0 deeper: A 0.15 mm deeper wins");
  hold(1, true, 180), hold(2, true, 190), pass(), pass();
  CHECK(!pc_has(KC_A) && pc_has(KC_D), "3.0 deeper: then D");
  hold(1, false, 0), hold(2, false, 0), pass(), pass();
  CHECK(!host_any(), "3.0 deeper: all let go");
}

// Last key wins, a new press every 0.125 ms: the PC gets every one, in
// order, never both and never a hole while a key is down
static void test_30_fast_alternation(void) {
  boot();
  setkm(0, 1, KC_A), setkm(0, 2, KC_D);
  setak(0, pair(1, 2, NB_BEHAVIOR_LAST));
  tick(3);
  hold(1, true, 200), pass();
  int wrong = 0;
  for (int i = 0; i < 2000; i++) {
    const int on = i & 1 ? 1 : 2;
    // Rapid Trigger lets the other key go and presses it again
    if (i & 2)
      hold(on, false, 150), pass();
    hold(on, true, 200), pass();
    hold(3 - on, false, 150), pass();
    hold(3 - on, true, 200), pass();
    pass();
    wrong += !pc_has(on == 1 ? KC_D : KC_A) || (pc_has(KC_A) && pc_has(KC_D));
  }
  CHECK(!wrong, "3.0 last wins at 0.125 ms: %d of 2000 wrong", wrong);
  hold(1, false, 0), hold(2, false, 0), pass(), pass(), pass();
  CHECK(!host_any(), "3.0 last wins: all let go");
}

// A layer's transparent key does what the layer below does, its SOCD pair
// and tap-hold too (holding Fn switched SOCD off)
static void test_30_transparent(void) {
  boot();
  setkm(0, 1, KC_A), setkm(0, 2, KC_D), setkm(0, 3, MO(1)), setkm(0, 4, KC_CAPS_LOCK);
  setkml(1, 1, KC_TRANSPARENT), setkml(1, 2, KC_TRANSPARENT), setkml(1, 4, KC_TRANSPARENT);
  setak(0, pair(1, 2, NB_BEHAVIOR_LAST));
  advanced_key_t th = {.layer = 0, .key = 4, .type = AK_TYPE_TAP_HOLD};
  th.tap_hold = (tap_hold_t){KC_ESCAPE, KC_LEFT_CTRL, 200, false};
  setak(1, th);
  tick(3);
  press(3, 1), press(1, 1), press(2, 1);
  CHECK(!pc_has(KC_A) && pc_has(KC_D), "3.0 Fn held, A then D: SOCD still decides");
  press(2, 0);
  CHECK(pc_has(KC_A), "3.0 Fn held: back to A");
  press(1, 0);
  press(4, 1), tick(300);
  CHECK(pc_has(KC_LEFT_CTRL) && !pc_has(KC_CAPS_LOCK), "3.0 Fn held: tap-hold still works");
  press(3, 0), press(4, 0);
  CHECK(!host_any(), "3.0 Fn and transparent keys: all let go");
  // A key the layer does change is only that key
  setkml(1, 1, KC_F1);
  press(3, 1), press(1, 1), press(2, 1);
  CHECK(pc_has(KC_F1) && pc_has(KC_D), "3.0 Fn + A is F1: no SOCD with it");
  press(1, 0), press(2, 0), press(3, 0);
  CHECK(!host_any(), "3.0 Fn + F1: all let go");
}

// A recorded macro plays to its end after a tap, with its times, and what it
// still holds then goes up; a macro that ends on a press holds it with the key
static void test_30_macro(void) {
  boot();
  setkm(0, 1, KC_F13), setkm(0, 2, KC_W);
  setnode(0, KC_LEFT_SHIFT, MACRO_ACTION_PRESS, 30, 1);
  setnode(1, KC_H, MACRO_ACTION_PRESS, 40, 2);
  setnode(2, KC_H, MACRO_ACTION_RELEASE, 20, 3);
  setnode(3, KC_LEFT_SHIFT, MACRO_ACTION_RELEASE, 50, 4);
  setnode(4, KC_I, MACRO_ACTION_PRESS, 40, 255);
  setnode(5, KC_I, MACRO_ACTION_RELEASE, 0, 255);
  advanced_key_t ak = {.layer = 0, .key = 1, .type = AK_TYPE_MACRO};
  ak.macro.head = 0;
  setak(0, ak);
  tick(3);
  uint32_t at[4] = {0};
  hold(1, true, 200);
  const uint32_t t0 = fake_us;
  bool h = false, i = false;
  for (int n = 0; n < 8 * 400; n++) {
    if (n == 8 * 10)
      hold(1, false, 0); // a 10 ms tap
    pass();
    if (pc_has(KC_H) != h)
      at[h ? 1 : 0] = (fake_us - t0) / 1000, h = !h;
    if (pc_has(KC_I) != i)
      at[i ? 3 : 2] = (fake_us - t0) / 1000, i = !i;
  }
  CHECK(at[0] >= 29 && at[0] <= 32 && at[1] >= 69 && at[1] <= 73 && at[2] >= 139 && at[2] <= 145,
        "3.0 macro after a 10 ms tap: H down %u up %u, I down %u ms (30, 70, 140)", at[0], at[1], at[2]);
  CHECK(at[3] && !host_any(), "3.0 macro: over, nothing left down");
  // Held: the last press stays until the key is let go
  press(1, 1), tick(300);
  CHECK(pc_has(KC_I), "3.0 macro ending on a press: held with the key");
  press(1, 0);
  CHECK(!host_any(), "3.0 macro: and let go with it");
  // A profile change in the middle stops it
  press(1, 1);
  layout_select_profile(1), tick(3);
  CHECK(!host_any(), "3.0 macro: a profile change stops it");
  press(1, 0), layout_select_profile(0), tick(300);
  CHECK(!host_any(), "3.0 macro: and it stays stopped");
}

// Everything at once, at random: SOCD, tap-hold, toggle, full press, macro,
// tap dance, Fn, profile keys, settings written while keys are down. With
// every key up again (and the toggle off), the PC has nothing down
static uint32_t rnd_state;
static uint32_t rnd(uint32_t n) {
  rnd_state = rnd_state * 1664525u + 1013904223u;
  return (rnd_state >> 12) % n;
}
static void test_30_never_stuck(void) {
  static const uint8_t base[] = {KC_A, KC_D, KC_W, KC_S, KC_LEFT_SHIFT, KC_SPACE,
                                 KC_CAPS_LOCK, KC_E, KC_Q, KC_F13, KC_R, MO(1), PF(0), PF(1)};
  int stuck = 0, first = 0;
  for (int run = 0; run < 150; run++) {
    rnd_state = 77u + (uint32_t)run * 7919u;
    boot();
    for (int p = 0; p < 2; p++)
      for (int k = 0; k < (int)sizeof(base); k++)
        setkm(p, k, base[k]);
    for (int k = 0; k < 11; k++)
      setkml(1, k, rnd(3) ? KC_TRANSPARENT : KC_F1 + k);
    setkml(1, 11, KC_TRANSPARENT);
    advanced_key_t ak[7] = {pair(0, 1, run % 5), pair(2, 3, (run / 5) % 5)};
    ak[2] = (advanced_key_t){.key = 6, .type = AK_TYPE_TAP_HOLD};
    ak[2].tap_hold = (tap_hold_t){KC_ESCAPE, run & 1 ? KC_LEFT_CTRL : MO(1), 60, run & 2};
    ak[3] = (advanced_key_t){.key = 7, .type = AK_TYPE_DYNAMIC_KEYSTROKE};
    ak[3].dynamic_keystroke.keycodes[0] = KC_E, ak[3].dynamic_keystroke.keycodes[1] = KC_LEFT_ALT;
    ak[3].dynamic_keystroke.bitmap[0] = DKS_ACTION_PRESS | DKS_ACTION_RELEASE << 6;
    ak[3].dynamic_keystroke.bitmap[1] =
        DKS_ACTION_PRESS << 2 | DKS_ACTION_RELEASE << 4 | DKS_ACTION_RELEASE << 6;
    ak[3].dynamic_keystroke.bottom_out_point = 190;
    ak[4] = (advanced_key_t){.key = 9, .type = AK_TYPE_MACRO};
    ak[4].macro.head = 0;
    ak[5] = (advanced_key_t){.key = 10, .type = AK_TYPE_TAP_DANCE};
    ak[5].tap_dance = (tap_dance_t){{0, 2, 1, 255}, 40};
    setnode(0, KC_A, MACRO_ACTION_PRESS, 3, 1);
    setnode(1, KC_X, MACRO_ACTION_TAP, 5, 2);
    setnode(2, KC_A, MACRO_ACTION_RELEASE, 2, 3);
    setnode(3, KC_LEFT_SHIFT, MACRO_ACTION_PRESS, 1, 255);
    for (int i = 0; i < 6; i++)
      setak(i, ak[i]);
    tick(3);
    bool down[14] = {0};
    for (int n = 0; n < 600; n++) {
      const int k = (int)rnd(rnd(20) ? 12 : 14);
      down[k] = !down[k];
      hold(k, down[k], down[k] ? 120 + (uint8_t)rnd(120) : 0);
      for (uint32_t w = rnd(10) ? rnd(12) : rnd(900); w; w--)
        pass();
      if (!rnd(150))
        setak(0, pair(0, 1, (int)rnd(5)));
    }
    for (int k = 0; k < 14; k++)
      hold(k, false, 0), pass();
    tick(400);
    if (host_any() && !stuck++)
      first = run;
  }
  CHECK(!stuck, "3.0 random play: a key left down in %d of 150 runs (first: run %d)", stuck, first);
}

static void tests_30(void) {
  test_30_deeper_noise();
  test_30_fast_alternation();
  test_30_transparent();
  test_30_macro();
  test_30_never_stuck();
}

//--------------------------------------------------------------------+
// The audit of 3.1.1
//--------------------------------------------------------------------+

// F2: two keys with one keycode (two Fn keys, two Shifts, a spare A): it goes
// on until the last of them is let go, in either order
static void test_shared_keycode(void) {
  static const uint8_t kc[] = {KC_A, KC_LEFT_CTRL};
  for (int c = 0; c < 2; c++)
    for (int first = 1; first <= 2; first++) {
      boot();
      setkm(0, 1, kc[c]), setkm(0, 2, kc[c]);
      press(1, 1), press(2, 1);
      press(first, 0);
      CHECK(pc_has(kc[c]), "F2 two keys 0x%x: key %d let go, the other held", kc[c], first);
      press(3 - first, 0);
      CHECK(!host_any(), "F2 two keys 0x%x: both let go", kc[c]);
      // Both in one scan
      hold(1, true, 200), hold(2, true, 200), tick(2);
      hold(1, false, 0), hold(2, false, 0), tick(2);
      CHECK(!host_any(), "F2 two keys 0x%x: both let go at once", kc[c]);
    }
  static const uint8_t layer_kc[] = {MO(1), SP_TRI_LAYER_LOWER};
  for (int c = 0; c < 2; c++) {
    boot();
    setkm(0, 1, layer_kc[c]), setkm(0, 2, layer_kc[c]), setkml(1, 2, KC_TRANSPARENT);
    press(1, 1), press(2, 1), press(1, 0);
    CHECK(layout_current_layer() == 1, "F2 two layer keys 0x%x: one let go, on layer %d (1)",
          layer_kc[c], layout_current_layer());
    press(2, 0);
    CHECK(layout_current_layer() == 0, "F2 two layer keys 0x%x: both let go", layer_kc[c]);
  }
}

// F2: a key of a SOCD pair and a tap-hold count too, and the pair can still
// let go of its own key
static void test_shared_advanced(void) {
  boot();
  setkm(0, 1, KC_A), setkm(0, 2, KC_D), setkm(0, 3, KC_A);
  setak(0, pair(1, 2, NB_BEHAVIOR_LAST));
  tick(3);
  press(1, 1), press(2, 1);
  CHECK(!pc_has(KC_A) && pc_has(KC_D), "F2 SOCD: D takes over from A");
  press(2, 0), press(3, 1), press(3, 0);
  CHECK(pc_has(KC_A), "F2 SOCD holds A: a second A pressed and let go");
  press(3, 1), press(2, 1);
  CHECK(pc_has(KC_A) && pc_has(KC_D), "F2 SOCD lets go of A: the second A is still held");
  press(3, 0);
  CHECK(!pc_has(KC_A) && pc_has(KC_D), "F2 ... and let go: only D");
  // Settings written with everything held (the pair is cleared)
  press(3, 1), press(2, 0);
  setak(0, pair(1, 2, NB_BEHAVIOR_PRIMARY)), tick(3);
  CHECK(pc_has(KC_A), "F2 the pair written again: the second A is held");
  press(3, 0), press(1, 0);
  CHECK(!host_any(), "F2 SOCD: all let go");
  press(1, 1);
  layout_select_profile(1), tick(3);
  CHECK(!host_any(), "F2 SOCD: a profile change lets go of A");
  press(1, 0);

  for (int layer = 0; layer < 2; layer++)
    for (int first = 4; first <= 5; first++) {
      boot();
      const uint8_t kc = layer ? MO(1) : KC_LEFT_CTRL;
      setkm(0, 4, KC_CAPS_LOCK), setkm(0, 5, kc);
      setkml(1, 4, KC_TRANSPARENT), setkml(1, 5, KC_TRANSPARENT);
      advanced_key_t th = {.layer = 0, .key = 4, .type = AK_TYPE_TAP_HOLD};
      th.tap_hold = (tap_hold_t){KC_ESCAPE, kc, 50, false};
      setak(0, th);
      tick(3);
      press(4, 1), tick(60), press(5, 1), press(first, 0);
      CHECK(layer ? layout_current_layer() == 1 : pc_has(kc),
            "F2 tap-hold and a plain key 0x%x: key %d let go, the other held", kc, first);
      press(9 - first, 0);
      CHECK(!host_any() && layout_current_layer() == 0, "F2 tap-hold 0x%x: all let go", kc);
      press(4, 1), tick(60);
      setak(0, th), tick(3);
      CHECK(!host_any() && layout_current_layer() == 0, "F2 tap-hold 0x%x: written again while held", kc);
      press(4, 0);
    }
}

// F2 with everything that shares keycodes, at random: a plain key counts
// whatever the others do, and with every key up nothing stays, neither a key
// nor a layer
static void test_shared_never_stuck(void) {
  static const uint8_t base[] = {KC_A, KC_D, KC_A, KC_D, KC_LEFT_CTRL, KC_LEFT_CTRL, KC_CAPS_LOCK,
                                 KC_E, KC_E, KC_F13, MO(1), MO(1), OSM(0), OSM(0), OSL(1),
                                 OSL(1), SP_GRAVE_ESCAPE, SP_GRAVE_ESCAPE, SP_REPEAT_KEY,
                                 SP_REPEAT_KEY, SP_TRI_LAYER_LOWER, SP_TRI_LAYER_UPPER,
                                 KC_Q, KC_R, KC_T, KC_Y, PF(0), PF(1)};
  enum { KEYS = sizeof(base) };
  int stuck = 0, lost = 0, layers = 0;
  for (int run = 0; run < 200; run++) {
    rnd_state = 991u + (uint32_t)run * 6007u;
    const bool plain = run & 8;
    boot();
    eeconfig_options_t o = eeconfig->options;
    o.nkro_disabled = run & 1;
    EECONFIG_WRITE(options, &o);
    for (int p = 0; p < 2; p++)
      for (int k = 0; k < KEYS; k++) {
        // Half of the runs without the keys that let go of a layer or
        // a keycode in their own way (One Shot, Repeat, Tri Layer): only
        // there every held key can be told
        setkm(p, k, plain && k >= 12 && k <= 21 ? KC_NO : base[k]);
        for (int l = 1; l < 4; l++) {
          const uint8_t t = KC_TRANSPARENT;
          EECONFIG_WRITE_N(profiles[p].keymap[l][k], &t, 1);
        }
      }
    advanced_key_t th = {.key = 6, .type = AK_TYPE_TAP_HOLD};
    th.tap_hold = (tap_hold_t){KC_E, run & 2 ? KC_LEFT_CTRL : MO(1), 40, run & 4};
    advanced_key_t dks = {.key = 7, .type = AK_TYPE_DYNAMIC_KEYSTROKE};
    dks.dynamic_keystroke.keycodes[0] = KC_E;
    dks.dynamic_keystroke.bitmap[0] = DKS_ACTION_PRESS | DKS_ACTION_PRESS << 2 | DKS_ACTION_RELEASE << 6;
    dks.dynamic_keystroke.bottom_out_point = 190;
    advanced_key_t mac = {.key = 9, .type = AK_TYPE_MACRO};
    mac.macro.head = 0;
    setnode(0, KC_A, MACRO_ACTION_TAP, 3, 1);
    setnode(1, KC_LEFT_CTRL, MACRO_ACTION_PRESS, 3, 255);
    setak(0, pair(0, 1, run % 5)), setak(1, th), setak(2, dks), setak(3, mac);
    tick(3);
    bool down[KEYS] = {0};
    int prof = 0;
    bool fresh[KEYS] = {0}; // pressed in this profile
    for (int n = 0; n < 500; n++) {
      const int k = (int)rnd(rnd(25) ? KEYS - 2 : KEYS);
      fresh[k] = down[k] = !down[k];
      hold(k, down[k], down[k] ? 120 + (uint8_t)rnd(120) : 0);
      for (uint32_t w = 3 + (rnd(10) ? rnd(12) : rnd(700)); w; w--)
        pass();
      if (eeconfig->current_profile != prof) {
        prof = eeconfig->current_profile;
        memset(fresh, 0, sizeof(fresh));
      }
      if (!rnd(60))
        setak(0, pair(0, 1, (int)rnd(5)));
      if (!plain)
        continue;
      // (6KRO drops a 7th key, by design)
      lost += !(run & 1) && ((fresh[2] && !pc_has(KC_A)) || (fresh[3] && !pc_has(KC_D)));
      lost += (fresh[4] || fresh[5]) && !pc_has(KC_LEFT_CTRL);
      lost += (fresh[10] || fresh[11]) && layout_current_layer() == 0;
    }
    for (int k = 0; k < KEYS; k++)
      hold(k, false, 0), pass();
    tick(200);
    // What a One Shot key left armed goes with the next key
    press(22, 1), press(22, 0);
    stuck += !!host_any();
    layers += layout_current_layer() != 0;
  }
  CHECK(!stuck && !layers, "F2 random: a key left down in %d, a layer left on in %d of 200 runs", stuck, layers);
  CHECK(!lost, "F2 random: a held key missing on the PC %d times", lost);
}

// F4: down to one profile and back up: the Profile Swap key has a profile to
// go to, after a restart too (0 may be stored from before)
static void test_swap_after_one_profile(void) {
  for (int restart = 0; restart < 2; restart++) {
    boot();
    setkm(0, 4, SP_PROFILE_SWAP), setkm(1, 4, SP_PROFILE_SWAP);
    CMD(COMMAND_SET_IN_USE, 1, 4);
    press(4, 1), press(4, 0);
    CHECK(eeconfig->current_profile == 0, "F4 one profile: Profile Swap stays");
    CMD(COMMAND_SET_IN_USE, 4, 4);
    setkm(1, 4, SP_PROFILE_SWAP);
    if (restart)
      wear_leveling_init(), eeconfig_init();
    press(4, 1), press(4, 0);
    CHECK(eeconfig->current_profile == 1, "F4 4 -> 1 -> 4 profiles, then Profile Swap: on %u (1)",
          eeconfig->current_profile);
    press(4, 1), press(4, 0);
    CHECK(eeconfig->current_profile == 0, "F4 and back: on %u (0)", eeconfig->current_profile);
  }
}

// F5: a One Shot key tapped before the program switches profile does not
// reach the new profile's next key
static void test_oneshot_profile_switch(void) {
  boot();
  setkm(0, 1, OSM(0)), setkm(0, 3, OSL(1)), setkm(1, 2, KC_A);
  const uint8_t b = KC_B;
  EECONFIG_WRITE_N(profiles[1].keymap[1][2], &b, 1);
  press(1, 1), press(1, 0);
  CHECK(pc_has(KC_LEFT_CTRL), "F5 One Shot Ctrl armed");
  CMD(0xB0, 1);
  tick(5);
  CHECK(eeconfig->current_profile == 1 && !host_any(), "F5 profile switch: Ctrl let go");
  press(2, 1);
  CHECK(pc_has(KC_A) && !pc_has(KC_LEFT_CTRL), "F5 then A alone");
  press(2, 0);
  CMD(0xB0, 0);
  tick(5);
  press(3, 1), press(3, 0);
  CHECK(layout_current_layer() == 1, "F5 One Shot layer armed");
  CMD(0xB0, 1);
  tick(5);
  press(2, 1);
  CHECK(layout_current_layer() == 0 && pc_has(KC_A) && !pc_has(KC_B), "F5 One Shot layer gone too");
  press(2, 0);
  // Held over the switch: nothing stays either, and it works again after
  CMD(0xB0, 0);
  tick(5);
  hold(1, true, 200), tick(5);
  layout_select_profile(1), tick(5);
  CHECK(!host_any(), "F5 One Shot Ctrl held over a switch: let go");
  hold(1, false, 0), tick(5);
  layout_select_profile(0), tick(5);
  press(1, 1), press(1, 0), setkm(0, 2, KC_A), press(2, 1);
  CHECK(pc_has(KC_A) && pc_has(KC_LEFT_CTRL), "F5 One Shot Ctrl + A still works");
  press(2, 0);
  CHECK(!host_any(), "F5 all let go");
}

// What the next start reads
static void power_cycle(void) {
  fake_flash_fail = fake_flash_off = fake_flash_ops = 0;
  wear_leveling_init();
  eeconfig_init();
}

// F1: a flash write that fails is saved another way at once, or while playing
// with the next clean-up; and a save that really failed never reads as done
static void test_failed_save(void) {
  const uint8_t v[] = {42, 43, 44, 45, 46, 47, 48};
  const unsigned at = WL_VIRTUAL_SIZE - 16;
  for (int busy = 0; busy < 2; busy++)
    for (int n = 1; n <= 4; n++) {
      boot();
      wear_leveling_write(at + 8, v, 1);
      fake_busy = busy;
      fake_flash_ops = 0, fake_flash_fail = n;
      const bool ok = wear_leveling_write(at, v, sizeof(v));
      const bool again = wear_leveling_write(at, v, sizeof(v));
      wear_leveling_write(at + 9, v, 1);
      fake_busy = false;
      wear_leveling_task(true); // idle
      power_cycle();
      CHECK(ok && again && !memcmp(&wl_cache[at], v, sizeof(v)) && wl_cache[at + 8] == 42 &&
                wl_cache[at + 9] == 42,
            "F1 write %d failed (%s): %d, again %d, after a restart %d %d %d", n,
            busy ? "playing" : "idle", ok, again, wl_cache[at], wl_cache[at + 6], wl_cache[at + 9]);
    }
  // The flash takes nothing at all, then it does
  boot();
  fake_flash_ops = 0, fake_flash_off = 1;
  CHECK(!wear_leveling_write(at, v, 1) && !wear_leveling_write(at, v, 1),
        "F1 nothing goes in: the retry fails too");
  fake_busy = true, wear_leveling_write(at, v, 1), fake_busy = false;
  wear_leveling_task(true); // does not stop the keyboard
  fake_flash_off = 0;
  CHECK(wear_leveling_write(at, v, 1), "F1 then the retry saves it");
  power_cycle();
  CHECK(wl_cache[at] == 42, "F1 and it is there after a restart");
  // What Lowest point mode learned, saved by itself, with a write failing
  boot();
  soul_lp_learned[5].speed ^= 1;
  const uint8_t learned = soul_lp_learned[5].speed;
  fake_flash_ops = 0, fake_flash_fail = 1;
  soul_lp_save();
  power_cycle();
  CHECK(soul_settings->learned[5].speed == learned, "F1 learned values after a failed write");
}

// F6: a factory reset with a write failing anywhere, and the power going off
// anywhere after it: the old settings or the defaults, never some of each
static void reset_setup(void) {
  boot();
  setkm(0, 1, KC_A), setkm(1, 1, KC_B), setkm(3, 60, KC_C);
  soul_key_t k = soul_settings->keys[0][1];
  k.top_dz = 33;
  for (int p = 0; p < NUM_PROFILES; p++)
    wear_leveling_write(SOUL_SETTINGS_OFFSET + offsetof(soul_settings_t, keys[p][1]), &k, sizeof(k));
}
static int reset_state(bool soul) {
  int old = 0;
  if (soul) {
    for (int p = 0; p < NUM_PROFILES; p++)
      old += soul_settings->keys[p][1].top_dz == 33;
    return old;
  }
  old += eeconfig->profiles[0].keymap[0][1] == KC_A;
  old += eeconfig->profiles[1].keymap[0][1] == KC_B;
  old += eeconfig->profiles[3].keymap[0][60] == KC_C;
  return old == 3 ? 4 : old;
}
static void test_failed_reset(void) {
  int mixed = 0, not_done = 0, runs = 0;
  for (int soul = 0; soul < 2; soul++)
    for (int fail = 0; fail < 14; fail++)
      for (int off = 0; off < 90; off++) {
        reset_setup();
        fake_flash_ops = 0, fake_flash_fail = fail, fake_flash_off = off;
        const bool ok = soul ? soul_reset() : eeconfig_reset();
        const bool cut = off && fake_flash_ops >= off;
        power_cycle();
        const int old = reset_state(soul);
        runs++;
        mixed += old != 0 && old != 4;
        not_done += (ok || !cut) && old != 0;
        if (off && !cut)
          break; // over before the power went
      }
  CHECK(!mixed, "F6 factory reset, a write failed or the power went: old and default settings "
        "mixed in %d of %d", mixed, runs);
  CHECK(!not_done, "F6 factory reset said done, or had its power, and was not: %d of %d", not_done, runs);
}

static void tests_audit(void) {
  test_shared_keycode();
  test_shared_advanced();
  test_shared_never_stuck();
  test_swap_after_one_profile();
  test_oneshot_profile_switch();
  test_failed_save();
  test_failed_reset();
}
