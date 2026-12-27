/* The readers' programmer: tries, status and the order of things. GPL-3.0-or-later. See instant_loader.h. */
#include "instant_loader.h"

#include "instant_pins.h"
#include "stm32g4_flash.h"
#include "swd.h"

static struct {
  uint8_t status, error, attempts, progress;
  uint32_t detail;
} rs[INSTANT_LOADER_READERS + 1];

/* half a clock period: 1 MHz, then slower in case the wires ring */
static const uint32_t speed_ns[INSTANT_LOADER_ATTEMPTS] = {500, 1000, 2500};

__attribute__((weak)) void instant_loader_idle_hook(void) {}

static void pause_ms(uint32_t ms) {
  while (ms--) {
    pins_delay_ns(1000000u);
    instant_loader_idle_hook();
  }
}

bool instant_loader_run(uint8_t mask) {
  bool good = true;
  mask &= 7u;
  if (!mask) return true;
  for (uint8_t r = 1; r <= INSTANT_LOADER_READERS; r++)
    if (mask & (1u << (r - 1))) {
      rs[r].status = INSTANT_LOADER_BUSY;
      rs[r].error = INSTANT_LOADER_OK;
      rs[r].attempts = rs[r].progress = 0;
      rs[r].detail = 0;
    }
  pins_begin();
  pins_reset_release(false);
  pins_power(true);
  pause_ms(5); /* supplies up, reset down */
  /* The talker may have been restarted in the middle of a transfer, with a reader still holding the shared data wire.
   * Let all three finish before driving it. */
  for (uint8_t r = 1; r <= INSTANT_LOADER_READERS; r++) {
    swd_select(r, speed_ns[1]);
    swd_drain(r);
  }
  for (uint8_t r = 1; r <= INSTANT_LOADER_READERS; r++) swd_park(r);
  for (uint8_t r = 1; r <= INSTANT_LOADER_READERS; r++) {
    if (!(mask & (1u << (r - 1)))) continue;
    bool wrote = false;
    instant_loader_error_t e = INSTANT_LOADER_ERR_IMAGE;
    for (uint8_t t = 0; t < INSTANT_LOADER_ATTEMPTS; t++) {
      rs[r].attempts = (uint8_t)(t + 1);
      if (t == 1) {
        /* Power off once: only that makes a chip forget that a debug part (we, before the talker was restarted) wanted
         * it to stop at every reset, and one that never starts its program may not be reachable (stm32g4_flash.c) */
        pins_reset_release(false);
        pins_power(false);
        pause_ms(100);
        pins_power(true);
        pause_ms(5);
      }
      swd_select(r, speed_ns[t]);
      e = g4_program(instant_reader_image, instant_reader_image_size, t != 1, &wrote, &rs[r].progress, &rs[r].detail);
      g4_let_go();
      swd_park(r); /* leave the wire quiet for the next reader */
      if (e == INSTANT_LOADER_OK || e == INSTANT_LOADER_ERR_IMAGE || e == INSTANT_LOADER_ERR_WRONG_CHIP || e == INSTANT_LOADER_ERR_LOCKED)
        break;
    }
    rs[r].error = e;
    rs[r].status = e ? INSTANT_LOADER_FAILED : wrote ? INSTANT_LOADER_WRITTEN : INSTANT_LOADER_SAME;
    if (e) good = false;
  }
  pins_reset_release(false); /* a clean start for all of them */
  pause_ms(5);
  pins_reset_release(true);
  pause_ms(1);
  pins_end();
  return good;
}

static uint8_t idx(uint8_t r) { return r >= 1 && r <= INSTANT_LOADER_READERS ? r : 0; }
instant_loader_status_t instant_loader_status(uint8_t r) { return (instant_loader_status_t)rs[idx(r)].status; }
instant_loader_error_t instant_loader_error(uint8_t r) { return (instant_loader_error_t)rs[idx(r)].error; }
uint32_t instant_loader_detail(uint8_t r) { return rs[idx(r)].detail; }
uint8_t instant_loader_attempts(uint8_t r) { return rs[idx(r)].attempts; }
uint8_t instant_loader_progress(uint8_t r) { return rs[idx(r)].progress; }

const char *instant_loader_error_text(instant_loader_error_t e) {
  static const char *const t[] = {"fine", "no answer on the debug wires", "the debug wires are unreliable", "debug part would not switch on",
                                  "did not stop at reset", "not an STM32G431", "program too big for the chip", "chip is read protected",
                                  "flash would not unlock", "flash error", "flash stayed busy", "read back different", "boot setting would not change",
                                  "no reader program carried"};
  return (uint32_t)e < sizeof t / sizeof t[0] ? t[e] : "unknown";
}
