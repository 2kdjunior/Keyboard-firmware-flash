/*
 * The real Soul AT32 firmware code (src/soul_at32.c with the universal finder,
 * src/soul_finder.c + src/soul_wiring.c) on the universal finder's pretend
 * boards (sa_universal_board.c), driven line by line over stdin / stdout, so
 * the program's key finder (app/at32finder.mjs) can be tested against it
 * (app/tests/at32_finder_check.mjs, app/tests/at32_ui.cjs).
 *
 *   M <board>         new pretend keyboard, blank pages (ry v2 keychron v1
 *                     woot80 bank noreset nuphy he16 rypower
 *                     rydrive rydriveadc rymuxgnd rycountadc rysettle
 *                     ryrows) -> OK <name> <keys> <usb>
 *   C <128 hex>       one 64-byte command -> R <128 hex> (byte 0 = 0xFF if
 *                     refused); then the main loop runs once. A finder the
 *                     command started runs here, and while it runs every
 *                     line that comes in is answered from its poll, as the
 *                     firmware answers USB from it (status, INFO; the rest
 *                     refused as busy)
 *   K <key> <pct>     press physical key <key> to pct % (0 = let go)
 *   B                 power cycle (the board's own start-up state) -> OK <state>
 *   A                 one scan -> V <value of key 0> ... <key 109>
 *   S                 -> S <driven pin driven> <forbidden pin touched>
 *                        <commits> <finder polls> <brief fights>
 *                        <drive tests>
 *   F                 -> F <pins this board keeps off limits, ids < 64>
 *   N [ch ...]        these ADC channels move by themselves (another chip
 *                     drives their pins; on rydrive only with the sensor
 *                     power on); none = all quiet -> OK
 *   L                 the pretend LED chain on PA10 (a WS2812 chain, GRB on
 *                     the wire, as many LEDs as a frame carries) ->
 *                     L <frames> <n> <rrggbb> x n  (frames the chain took
 *                     since M; n LEDs in the last one, each as it shows; "L 0
 *                     0" before any frame). The lighting is the firmware's own
 *                     (src/soul_light.c, SCAN ops 13..19 via C)
 *                     Frames count only while the LED supply is on (see
 *                     LR); the supply going off clears the LEDs ("L <frames>
 *                     0")
 *   LP                -> LP <pin the LED output drives, 255 none> <faults:
 *                     frames sent with the pin not an output, bytes that are no
 *                     WS2812 bit, a latch gap under 280 us, a bit-bang bit
 *                     outside the WS2812B times> <PA10 mode> <light state,
 *                     SCAN op 13 out[10]> <LED supply on 0/1> <frames sent
 *                     at all, supply on or not> <1 = the bit-bang sender
 *                     drives the pin>
 *   LR <switch>       the LED supply's switch: <pin>:<mode> (pin id as in
 *                     SCAN, mode SA_MODE_*: the supply is on while that pin is
 *                     in that mode), "none" (always on) or "off" (never).
 *                     Default PB13 push-pull high (29:5), or the environment's
 *                     SA_FAKE_LIGHT_POWER at M -> OK
 *   T <ms>            let ms pass with the main loop running (the LED driver
 *                     sends what is due: the settle wait, resends) -> OK
 *   E <rrggbb>        what the lighting effects would do (src/rgb.c, solid
 *                     colour): every LED of the saved block set to this colour
 *                     through the LED driver (the block's brightness ceiling
 *                     applies), then sent -> OK
 *   H <pin> <level>   another chip holds this pin at 0 / 1 (-1 lets go; the
 *                     data pin's drive check then fails: SCAN op 14 status 2)
 *                     -> OK
 *
 * Between commands (C) 500 us pass on the board, as between USB commands.
 * After each command the main loop runs once: a finder the command started,
 * and the LED driver sends a frame if an LED changed or one is due again.
 * When the lights wait for their supply to settle (SL_SETTLE_MS after a
 * commit or op 15), the pretend time runs on to that point first (on a real
 * keyboard the program's next command comes later than that). M and B start
 * the lighting from the light page as the firmware does at power-up, then let
 * the settle time pass too, so a saved block's first frame has gone out;
 * resends after it need T.
 */
#include "sa_universal_board.h"
#include "sa_fake_leds.h"

#include <poll.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

void analog_init(void);
void analog_task(void);
uint16_t analog_read(uint8_t key);
void sa_test_reload(void);
void sa_test_task(void);

static int hexval(char c) {
  return c <= '9' ? c - '0' : (c | 32) - 'a' + 10;
}

// Lines from stdin without stdio's buffering, so the finder's poll can see
// whether one is waiting
static char rx[8192];
static size_t rx_n;

static bool next_line(char *line, size_t cap, bool wait) {
  for (;;) {
    char *nl = memchr(rx, '\n', rx_n);
    if (nl) {
      size_t len = (size_t)(nl - rx) + 1;
      size_t c = len < cap - 1 ? len : cap - 1;
      memcpy(line, rx, c);
      line[c] = 0;
      memmove(rx, rx + len, rx_n - len);
      rx_n -= len;
      return true;
    }
    if (!wait) {
      struct pollfd pf = {0, POLLIN, 0};
      if (poll(&pf, 1, 0) <= 0)
        return false;
    }
    const ssize_t r = read(0, rx + rx_n, sizeof(rx) - rx_n);
    if (r <= 0)
      return false;
    rx_n += (size_t)r;
  }
}

static void handle(char *line);
static int in_poll;

// ms milliseconds of main loop: the LED driver every millisecond
static void run_ms(uint32_t ms) {
  for (uint32_t i = 0; i < ms; i++) {
    now_us += 1000;
    rgb_driver_flush();
  }
}

// The finder's USB poll: answer what came in meanwhile
static void serve_while_finding(void) {
  static int calls;
  char line[512];
  if (in_poll)
    return;
  in_poll = 1;
  // On the host the finder takes milliseconds; every 25th poll waits a
  // little for the program's next status request, so it sees it running
  if (++calls % 25 == 0) {
    struct pollfd pf = {0, POLLIN, 0};
    if (!memchr(rx, '\n', rx_n))
      poll(&pf, 1, 20);
  }
  while (next_line(line, sizeof(line), false))
    handle(line);
  in_poll = 0;
}

int main(void) {
  char line[512];
  srand(5);
  ub_new(ub_board("keychron"));
  analog_init();
  sl_init();
  setvbuf(stdout, NULL, _IOLBF, 0);
  ub_poll_hook = serve_while_finding;
  while (next_line(line, sizeof(line), true))
    handle(line);
  return 0;
}

static void handle(char *line) {
  {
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
      ub_noisy = 0;
      analog_init();
      sl_init();
      run_ms(leds_settle_left_ms());
      rgb_driver_flush();
      printf("OK %s %d %u\n", b->name, b->nkeys, sa_hw_usb_port());
      break;
    }
    case 'C': {
      uint8_t in[64] = {0}, out[64] = {0};
      for (int i = 0; i < 64 && line[2 + i * 2] && line[3 + i * 2]; i++)
        in[i] = (uint8_t)(hexval(line[2 + i * 2]) << 4 | hexval(line[3 + i * 2]));
      bool handled = false;
      if (!in_poll)
        now_us += 500;
      const bool ok = sa_command(in, out, &handled);
      out[0] = ok && handled ? in[0] : 0xFF;
      printf("R ");
      for (int i = 0; i < 64; i++)
        printf("%02x", out[i]);
      printf("\n");
      fflush(stdout);
      if (!in_poll) {
        sa_test_task();
        // The lights wait for their supply (a commit, op 15): a real
        // keyboard's next command comes later than that
        run_ms(leds_settle_left_ms());
        rgb_driver_flush();
      }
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
      sl_init();
      run_ms(leds_settle_left_ms());
      rgb_driver_flush();
      printf("OK %u\n", sa_block_state());
      break;
    case 'L':
      if (line[1] == 'P') {
        uint8_t o[64] = {0}, i2[64] = {0xDE, SL_SCAN_OP};
        sl_command(0, i2, o);
        printf("LP %u %d %u %u %d %d %d\n", leds_pin(), led_faults,
               pin_mode[SA_PIN(0, 10)], o[10], leds_rail_on(), led_sent,
               leds_bitbang());
        break;
      }
      if (line[1] == 'R') {
        char sw[32] = {0};
        unsigned p = 0, m = 0;
        sscanf(line + 2, "%31s", sw);
        if (strcmp(sw, "none") == 0)
          leds_rail(LED_RAIL_ALWAYS, 0);
        else if (strcmp(sw, "off") == 0)
          leds_rail(LED_RAIL_NEVER, 0);
        else if (sscanf(sw, "%u:%u", &p, &m) == 2 && p < SW_MAX_PINS)
          leds_rail((uint8_t)p, (uint8_t)m);
        else {
          printf("ERR\n");
          break;
        }
        printf("OK\n");
        break;
      }
      printf("L %d %d", led_frames, led_n);
      for (int i = 0; i < led_n; i++)
        printf(" %02x%02x%02x", led_rgb[i][0], led_rgb[i][1], led_rgb[i][2]);
      printf("\n");
      break;
    case 'E': {
      unsigned c = 0;
      sscanf(line + 2, "%x", &c);
      for (int i = 0; i < SL_MAX_LEDS; i++)
        rgb_driver_set((uint8_t)i, (uint8_t)(c >> 16), (uint8_t)(c >> 8), (uint8_t)c);
      rgb_driver_flush();
      printf("OK\n");
      break;
    }
    case 'T': {
      int ms = 0;
      sscanf(line + 2, "%d", &ms);
      if (ms > 0 && ms <= 600000)
        run_ms((uint32_t)ms);
      printf("OK\n");
      break;
    }
    case 'H': {
      int pin = -1, lv = -1;
      sscanf(line + 2, "%d %d", &pin, &lv);
      if (pin >= 0 && pin < SW_MAX_PINS)
        ub_hold((uint8_t)pin, lv);
      printf("OK\n");
      break;
    }
    case 'A':
      analog_task();
      printf("V");
      for (int k = 0; k < SA_MAX_KEYS; k++)
        printf(" %u", analog_read((uint8_t)k));
      printf("\n");
      break;
    case 'S':
      printf("S %d %d %d %d %d %d\n", contention, forbidden, ub_commits,
             ub_polls, brief_fights, drive_tests);
      break;
    case 'N': {
      ub_noisy = 0;
      for (char *t = strtok(line + 1, " \n"); t; t = strtok(NULL, " \n"))
        ub_noisy |= (uint16_t)(1u << (atoi(t) & 15));
      printf("OK\n");
      break;
    }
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
  fflush(stdout);
}
