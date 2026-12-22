/*
 * The real Soul AT32 key finder code (src/soul_at32.c) on a pretend keyboard,
 * driven line by line over stdin / stdout, so the program's JavaScript key
 * finder (app/at32finder.mjs) can be tested against the firmware itself
 * (app/tests/at32_finder_check.mjs, app/tests/at32_ui.cjs).
 *
 *   M ry|v2|ml60      new pretend keyboard (blank wiring page)
 *   C <128 hex>       one 64-byte command -> R <128 hex> (byte 0 = 0xFF if refused)
 *   P <site> <pct>    press the key at a site to pct % (0 = let go)
 *   E <pin> <level>   something else drives a pin (-1 = nothing)
 *   B                 power cycle -> OK <block state>
 *   L                 the light chip (sa_fake_leds.h) -> L <resets> <PWM
 *                     frames> <faults> <432 hex: what each of its 216 LED
 *                     lines gets>
 *   X <led> <r> <g> <b>  what a lighting effect does -> OK
 *   A                 one scan -> V <value of key 0> ... <key 109>
 *   S                 -> S <times a driven pin was driven> <times a USB/SWD pin was touched> <commits>
 */
#include "sa_fake_board.h"
#include "sa_fake_leds.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int failures;
void analog_init(void);
void analog_task(void);
uint16_t analog_read(uint8_t key);
void sa_test_reload(void);

static int hexval(char c) {
  return c <= '9' ? c - '0' : (c | 32) - 'a' + 10;
}

int main(void) {
  char line[512];
  reset_chip(&board_ry);
  analog_init();
  setvbuf(stdout, NULL, _IOLBF, 0);
  while (fgets(line, sizeof(line), stdin)) {
    switch (line[0]) {
    case 'M':
      reset_chip(strncmp(line + 2, "v2", 2) == 0     ? &board_v2
                 : strncmp(line + 2, "ml60", 4) == 0 ? &board_ml60
                                                     : &board_ry);
      analog_init();
      printf("OK %s\n", model->name);
      break;
    case 'C': {
      uint8_t in[64] = {0}, out[64] = {0};
      for (int i = 0; i < 64 && line[2 + i * 2] && line[3 + i * 2]; i++)
        in[i] = (uint8_t)(hexval(line[2 + i * 2]) << 4 | hexval(line[3 + i * 2]));
      bool handled = false;
      const bool ok = sa_command(in, out, &handled);
      out[0] = ok && handled ? in[0] : 0xFF;
      // The main loop goes on between commands: the light chip's frames
      if (sl_pin_owned(AW_MOSI)) {
        now_us += 60000;
        rgb_driver_flush();
      }
      printf("R ");
      for (int i = 0; i < 64; i++)
        printf("%02x", out[i]);
      printf("\n");
      break;
    }
    case 'P': {
      int site = 0, pct = 0;
      sscanf(line + 2, "%d %d", &site, &pct);
      fake_press((uint16_t)site, pct);
      printf("OK\n");
      break;
    }
    case 'E': {
      int pin = 0, lv = -1;
      sscanf(line + 2, "%d %d", &pin, &lv);
      if (pin >= 0 && pin < 96)
        ext[pin] = lv;
      printf("OK\n");
      break;
    }
    case 'B':
      leds_power_cycle();
      sa_test_reload();
      rgb_driver_init();
      printf("OK %u\n", sa_block_state());
      break;
    case 'A':
      analog_task();
      printf("V");
      for (int k = 0; k < SA_MAX_KEYS; k++)
        printf(" %u", analog_read((uint8_t)k));
      printf("\n");
      break;
    case 'X': {
      unsigned led = 0, r = 0, g = 0, b = 0;
      sscanf(line + 2, "%u %u %u %u", &led, &r, &g, &b);
      rgb_driver_set((uint8_t)led, (uint8_t)r, (uint8_t)g, (uint8_t)b);
      now_us += 60000;
      rgb_driver_flush();
      printf("OK\n");
      break;
    }
    case 'L':
      printf("L %d %d %d ", aw_resets, aw_frames, aw_faults);
      for (int i = 0; i < 216; i++)
        printf("%02x", aw_level((uint8_t)i));
      printf("\n");
      break;
    case 'S':
      printf("S %d %d %d\n", contention, forbidden, commits);
      break;
    default:
      printf("ERR\n");
      break;
    }
  }
  return 0;
}
