/* Host test: the floor verdict on made-up readings. Not a keyboard result. */
#include "soul_floor.h"

#include <stdio.h>
#include <stdlib.h>

static void fill(uint16_t *a, uint8_t n, uint16_t v) {
  for (uint8_t i = 0; i < n; i++)
    a[i] = (uint16_t)(v + (i & 1u));
}

static void expect(const char *name, uint8_t got, uint8_t want) {
  if (got != want) {
    fprintf(stderr, "%s: got %u want %u\n", name, got, want);
    exit(1);
  }
}

int main(void) {
  uint16_t up[16], light[16], normal[16], hard[16];
  fill(up, 16, 800);
  fill(light, 16, 1200);
  fill(normal, 16, 1224);
  fill(hard, 16, 1240);
  expect("well", soul_floor_verdict(up, 16, light, 16, normal, 16, hard, 16),
         SOUL_FLOOR_WELL);

  fill(normal, 16, 1208);
  fill(hard, 16, 1216);
  expect("works", soul_floor_verdict(up, 16, light, 16, normal, 16, hard, 16),
         SOUL_FLOOR_WORKS);

  fill(normal, 16, 1202);
  fill(hard, 16, 1212);
  expect("firm", soul_floor_verdict(up, 16, light, 16, normal, 16, hard, 16),
         SOUL_FLOOR_FIRM);

  fill(normal, 16, 1201);
  fill(hard, 16, 1202);
  expect("stiff", soul_floor_verdict(up, 16, light, 16, normal, 16, hard, 16),
         SOUL_FLOOR_STIFF);

  fill(light, 16, 1220);
  fill(normal, 16, 1200);
  fill(hard, 16, 1210);
  expect("again", soul_floor_verdict(up, 16, light, 16, normal, 16, hard, 16),
         SOUL_FLOOR_AGAIN);

  puts("floor verdict: well, works, firm, stiff, again");
  return 0;
}
