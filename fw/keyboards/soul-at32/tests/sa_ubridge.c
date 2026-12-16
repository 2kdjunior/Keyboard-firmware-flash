/*
 * The real Soul AT32 firmware code (src/soul_at32.c with the universal finder,
 * src/soul_finder.c + src/soul_wiring.c) on the universal finder's pretend
 * boards (sa_universal_board.c), driven line by line over stdin / stdout, so
 * the program's key finder (app/at32finder.mjs) can be tested against it
 * (app/tests/at32_finder_check.mjs, app/tests/at32_ui.cjs).
 *
 *   M <board>         new pretend keyboard, blank pages (ry v2 keychron v1
 *                     woot80 bank noreset nuphy he16) -> OK <name> <keys> <usb>
 *   C <128 hex>       one 64-byte command -> R <128 hex> (byte 0 = 0xFF if
 *                     refused); then the main loop runs once (a finder the
 *                     command started runs to the end here)
 *   K <key> <pct>     press physical key <key> to pct % (0 = let go)
 *   B                 power cycle (the board's own start-up state) -> OK <state>
 *   A                 one scan -> V <value of key 0> ... <key 109>
 *   S                 -> S <driven pin driven> <forbidden pin touched>
 *                        <commits> <finder polls>
 *   F                 -> F <pins this board keeps off limits, ids < 64>
 */
#include "sa_universal_board.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

void analog_init(void);
void analog_task(void);
uint16_t analog_read(uint8_t key);
void sa_test_reload(void);
void sa_test_task(void);

static int hexval(char c) {
  return c <= '9' ? c - '0' : (c | 32) - 'a' + 10;
}

int main(void) {
  char line[512];
  srand(5);
  ub_new(ub_board("keychron"));
  analog_init();
  setvbuf(stdout, NULL, _IOLBF, 0);
  while (fgets(line, sizeof(line), stdin)) {
    switch (line[0]) {
    case 'M': {
      char name[32] = {0};
      sscanf(line + 2, "%31s", name);
      const board_t *b = ub_board(name);
      if (!b) {
        printf("ERR no board %s\n", name);
        break;
      }
      ub_new(b);
      analog_init();
      printf("OK %s %d %u\n", b->name, b->nkeys, sa_hw_usb_port());
      break;
    }
    case 'C': {
      uint8_t in[64] = {0}, out[64] = {0};
      for (int i = 0; i < 64 && line[2 + i * 2] && line[3 + i * 2]; i++)
        in[i] = (uint8_t)(hexval(line[2 + i * 2]) << 4 | hexval(line[3 + i * 2]));
      bool handled = false;
      const bool ok = sa_command(in, out, &handled);
      out[0] = ok && handled ? in[0] : 0xFF;
      printf("R ");
      for (int i = 0; i < 64; i++)
        printf("%02x", out[i]);
      printf("\n");
      sa_test_task();
      break;
    }
    case 'K': {
      int key = 0, pct = 0;
      sscanf(line + 2, "%d %d", &key, &pct);
      if (key >= 0 && key < MAX_FAKE_KEYS)
        press[key] = pct;
      printf("OK\n");
      break;
    }
    case 'B':
      ub_power_cycle();
      sa_test_reload();
      printf("OK %u\n", sa_block_state());
      break;
    case 'A':
      analog_task();
      printf("V");
      for (int k = 0; k < SA_MAX_KEYS; k++)
        printf(" %u", analog_read((uint8_t)k));
      printf("\n");
      break;
    case 'S':
      printf("S %d %d %d %d\n", contention, forbidden, ub_commits, ub_polls);
      break;
    case 'F': {
      uint8_t m[14];
      ub_forbidden_mask(m);
      printf("F");
      for (int p = 0; p < 64; p++)
        if (m[p / 8] >> (p % 8) & 1)
          printf(" %d", p);
      printf("\n");
      break;
    }
    default:
      printf("ERR\n");
      break;
    }
  }
  return 0;
}
