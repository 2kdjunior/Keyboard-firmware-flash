/*
 * Soul AT32 behind a maker's updater: the start-up rescue decision and the
 * image CRC (see include/soul_vendor.h). Pure code, also built into the PC
 * tests (fw/keyboards/soul-at32/tests/sa_host_test.c).
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#if !defined(SA_HOST_TEST)
#include "common.h"
#endif

#if defined(SOUL_AT32_VENDOR) || defined(SOUL_BYTECH) || defined(SA_HOST_TEST) || \
    defined(SOUL_N32H) || defined(SOUL_ANY)
#include "soul_vendor.h"

// The watchdog's "still alive" register: the same place on the AT32F405,
// STM32F4, APM32F4, GD32F30x and N32G43x. Harmless when it does not run.
#if !defined(SA_HOST_TEST) && (defined(SOUL_AT32_VENDOR) || defined(SOUL_ANY) || defined(SOUL_BYTECH))
#define SOUL_WDT_KEY (*(volatile uint32_t *)0x40003000u)
#endif

soul_rescue_action_t soul_rescue_boot(soul_rescue_t *r, bool power_on, bool wdt,
                                      uint32_t max_failed) {
  return soul_rescue_boot_usb(r, power_on, wdt, max_failed, 0);
}

static bool soul_usb_request(uint32_t request) {
  return (request & 0xFFFFFF00u) == SOUL_REQUEST_USB;
}

soul_rescue_action_t soul_rescue_boot_usb(soul_rescue_t *r, bool power_on,
                                          bool wdt, uint32_t max_failed,
                                          uint32_t *usb) {
  if (usb)
    *usb = 0;
  // The registers hold whatever the last start left, or nothing after a
  // power-on. Only counters this firmware wrote are trusted (the reset flags
  // are sticky and the maker's firmware never clears them either).
  const bool valid = !power_on && r->magic == SOUL_RESCUE_MAGIC;
  if (!valid) {
    r->magic = SOUL_RESCUE_MAGIC;
    r->failed = 0;
    r->boots = 0;
    r->request = SOUL_REQUEST_NONE;
  }
  r->boots++;

  const uint32_t request = r->request;
  r->request = SOUL_REQUEST_NONE;
  if (request == SOUL_REQUEST_ROM)
    return SOUL_RESCUE_ROM;
  // A start Soul made itself to try the other USB port. A free one is part
  // of the start before it (whose count already went up): it neither counts
  // nor is held against the limit.
  const bool usb_try = soul_usb_request(request);
  const bool free_start = usb_try && (request & SOUL_USB_FREE);
  if (usb_try && usb)
    *usb = request;
  if (request == SOUL_REQUEST_UPDATER || (valid && wdt) ||
      (!free_start && r->failed >= max_failed)) {
    // Counting starts again with whatever gets installed next
    r->failed = 0;
    return SOUL_RESCUE_UPDATER;
  }
  if (!free_start)
    r->failed++;
  return SOUL_RESCUE_RUN;
}

void soul_rescue_mounted(soul_rescue_t *r) { r->failed = 0; }

uint32_t soul_usb_next(uint32_t taken, uint32_t port, bool host) {
  const uint32_t f = soul_usb_request(taken) ? taken & 0xFFu : 0;
  uint32_t rounds = f >> SOUL_USB_ROUNDS_SHIFT;
  const uint32_t next = SOUL_REQUEST_USB | ((port ^ 1u) & SOUL_USB_PORT);
  if (!(f & SOUL_USB_SECOND))
    // The first port of a round was silent: the other one, for free
    return next | SOUL_USB_SECOND | SOUL_USB_FREE | (host ? SOUL_USB_HOST : 0) |
           (rounds << SOUL_USB_ROUNDS_SHIFT);
  // Both ports silent. With no PC there (nothing pulls the lines down: a
  // charger, a PC that is off or still starting) this is no failure: keep
  // trying for as long as it takes.
  if (host || (f & SOUL_USB_HOST)) {
    if (++rounds >= SOUL_USB_ROUNDS)
      return next; // counts as a failed start
  }
  return next | SOUL_USB_FREE | (rounds << SOUL_USB_ROUNDS_SHIFT);
}

uint32_t soul_image_crc_sw(const uint32_t *words, uint32_t n_words,
                           uint32_t length_word, uint32_t crc_word) {
  uint32_t crc = 0xFFFFFFFFu;
  for (uint32_t i = 0; i < n_words; i++) {
#if defined(SOUL_WDT_KEY)
    // The maker's bootloader may have left its watchdog running: the check of
    // a whole image takes about a second at a chip's reset clock (calculated),
    // and a reset in the middle of it would start it all over for ever
    if ((i & 1023u) == 0)
      SOUL_WDT_KEY = 0xAAAAu;
#endif
    uint32_t w = (i == length_word || i == crc_word) ? 0 : words[i];
    crc ^= w;
    for (int b = 0; b < 32; b++)
      crc = (crc & 0x80000000u) ? (crc << 1) ^ 0x04C11DB7u : crc << 1;
  }
  return crc;
}
#endif
