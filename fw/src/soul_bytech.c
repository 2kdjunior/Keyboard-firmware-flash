/*
 * Soul on Bytech "BY" boards: the pure parts (the 7F AA 55 frame, finding
 * the trailer tag). See include/soul_bytech.h. Also built into the PC test
 * fw/keyboards/soul-bytech/tests/by_host_test.c.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#if defined(SOUL_BYTECH) || defined(SOUL_BY_HOST_TEST)

#include "soul_bytech.h"

#include <string.h>

bool soul_by_is_enter_frame(const uint8_t *buf, uint32_t len) {
  if (len != 64 || buf[0] != 0x09 || buf[1] != 0x7F || buf[2] != 0xAA ||
      buf[3] != 0x55)
    return false;
  uint32_t sum = 0;
  for (uint32_t i = 0; i < 64; i++)
    sum += buf[i];
  return (sum & 0xFFu) == 0xFFu;
}

uint32_t soul_by_find_trailer(const uint8_t *header, const uint8_t *mem,
                              uint32_t mem_base, uint32_t from, uint32_t to) {
  if (header[0] != 'K' || header[1] != 'B' ||
      (header[2] != 0x11 && header[2] != 0x12) || from < mem_base ||
      to < from + SOUL_BY_TAG_LEN)
    return 0;
  uint32_t found = 0;
  for (uint32_t a = from; a + SOUL_BY_TAG_LEN <= to; a++) {
    const uint8_t *p = mem + (a - mem_base);
    if (p[0] != 'K' || memcmp(p, header, SOUL_BY_TAG_LEN) != 0)
      continue;
    if (found)
      return 0; // twice: no way to tell which one the bootloader reads
    found = a;
  }
  return found;
}

#endif
