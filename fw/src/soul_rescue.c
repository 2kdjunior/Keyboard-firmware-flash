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

#if defined(SOUL_AT32_VENDOR) || defined(SOUL_BYTECH) || defined(SA_HOST_TEST)
#include "soul_vendor.h"

soul_rescue_action_t soul_rescue_boot(soul_rescue_t *r, bool power_on, bool wdt,
                                      uint32_t max_failed) {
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
  if (request == SOUL_REQUEST_UPDATER || (valid && wdt) ||
      r->failed >= max_failed) {
    // Counting starts again with whatever gets installed next
    r->failed = 0;
    return SOUL_RESCUE_UPDATER;
  }
  r->failed++;
  return SOUL_RESCUE_RUN;
}

void soul_rescue_mounted(soul_rescue_t *r) { r->failed = 0; }

uint32_t soul_image_crc_sw(const uint32_t *words, uint32_t n_words,
                           uint32_t length_word, uint32_t crc_word) {
  uint32_t crc = 0xFFFFFFFFu;
  for (uint32_t i = 0; i < n_words; i++) {
    uint32_t w = (i == length_word || i == crc_word) ? 0 : words[i];
    crc ^= w;
    for (int b = 0; b < 32; b++)
      crc = (crc & 0x80000000u) ? (crc << 1) ^ 0x04C11DB7u : crc << 1;
  }
  return crc;
}
#endif
