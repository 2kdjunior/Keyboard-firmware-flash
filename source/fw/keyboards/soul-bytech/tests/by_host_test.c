/*
 * The pure BY parts (src/soul_bytech.c) on the PC:
 *   cc -std=c11 -Wall -Wextra -Werror -DSOUL_BY_HOST_TEST -Ifw/include \
 *      fw/src/soul_bytech.c fw/keyboards/soul-bytech/tests/by_host_test.c \
 *      -o /tmp/by_host_test && /tmp/by_host_test
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "soul_bytech.h"

#include <stdio.h>
#include <string.h>

static int fails, checks;
#define CHECK(c, m)                                                            \
  do {                                                                         \
    checks++;                                                                  \
    if (!(c)) {                                                                \
      fails++;                                                                 \
      printf("FAIL %s\n", m);                                                  \
    }                                                                          \
  } while (0)

static void frame(uint8_t *f, uint8_t report) {
  memset(f, 0, 64);
  f[0] = report, f[1] = 0x7F, f[2] = 0xAA, f[3] = 0x55;
  unsigned s = 0;
  for (int i = 0; i < 63; i++)
    s += f[i];
  f[63] = (uint8_t)(0xFF - s);
}

#define BASE 0x08008000u
#define END 0x08040000u
static uint8_t mem[END - BASE];

int main(void) {
  uint8_t f[64];
  frame(f, 0x09);
  CHECK(soul_by_is_enter_frame(f, 64), "good frame");
  CHECK(!soul_by_is_enter_frame(f, 63), "63 bytes");
  f[63] ^= 1;
  CHECK(!soul_by_is_enter_frame(f, 64), "bad checksum");
  frame(f, 0x08);
  CHECK(!soul_by_is_enter_frame(f, 64), "report 08");
  frame(f, 0x09);
  f[2] = 0xAB, f[63] = (uint8_t)(f[63] - 1);
  CHECK(!soul_by_is_enter_frame(f, 64), "7F AB 55 with a right sum");
  frame(f, 0x09);
  f[10] = 0x40, f[11] = 0xC0; // other bytes may be anything with the sum kept
  CHECK(soul_by_is_enter_frame(f, 64), "payload bytes that keep the sum");

  static const uint8_t tag[8] = {'K', 'B', 0x11, 0, 0, 0, 0, 0x05};
  memset(mem, 0xFF, sizeof mem);
  memcpy(mem, tag, 8);
  const uint32_t trailer = 0x0802FFF1u, from = 0x08020144u;
  memcpy(mem + (trailer - BASE), tag, 8);
  CHECK(soul_by_find_trailer(mem, mem, BASE, from, END) == trailer, "trailer found");
  CHECK(soul_by_find_trailer(mem, mem, BASE, trailer, trailer + 8) == trailer, "exactly at the bounds");
  CHECK(soul_by_find_trailer(mem, mem, BASE, trailer + 1, END) == 0, "after it");
  CHECK(soul_by_find_trailer(mem, mem, BASE, from, trailer + 7) == 0, "window ends inside it");
  memcpy(mem + (0x08031000u - BASE), tag, 8);
  CHECK(soul_by_find_trailer(mem, mem, BASE, from, END) == 0, "two trailers");
  memset(mem + (0x08031000u - BASE), 0xFF, 8);
  mem[2] = 0x13;
  CHECK(soul_by_find_trailer(mem, mem, BASE, from, END) == 0, "UUID 0x13");
  mem[2] = 0x12;
  CHECK(soul_by_find_trailer(mem, mem, BASE, from, END) == 0, "header and trailer differ");
  mem[2] = 0x11;
  mem[0] = 'X';
  CHECK(soul_by_find_trailer(mem, mem, BASE, from, END) == 0, "no KB header");
  mem[0] = 'K';
  CHECK(soul_by_find_trailer(mem, mem, BASE, BASE - 4, END) == 0, "from below the memory");
  memset(mem + (trailer - BASE), 0, 8); // what soul_by_leave leaves behind
  CHECK(soul_by_find_trailer(mem, mem, BASE, from, END) == 0, "zeroed trailer");

  printf("%s (%d checks)\n", fails ? "FAILED" : "all ok", checks);
  return fails != 0;
}
